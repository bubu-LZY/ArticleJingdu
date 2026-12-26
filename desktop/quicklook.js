/* 文章精读 · 全局划词翻译（Electron 主进程模块）
 * · 全局快捷键（默认 Alt+空格，被占用时自动改用备用快捷键）：在任意软件里选中英文后按下，
 *   主进程临时模拟一次 Ctrl+C 读取选中文字（随后恢复原剪贴板内容），再弹出无边框翻译卡片小窗口。
 * · 卡片窗口加载的就是 app/index.html?quicklook=1（与主窗口同一份页面、同一个 localStorage），
 *   页面进入「划词卡片模式」后复用快速查询的卡片（释义 / 整句翻译 / AI 补充 / ＋ 会看 / ＋ 会写）。
 * · 卡片里加入生词后通过 onVocabChanged 通知主窗口重新读取生词（window.__artRemoteSync），
 *   避免主窗口内存里的旧生词列表把新加入的词条覆盖掉。
 * · 窗口失焦 / Esc / 点 × 自动隐藏（不销毁，下次秒开）；配置保存在 userData/quicklook-config.json。
 */
const { BrowserWindow, clipboard, globalShortcut, screen, shell, ipcMain, app } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const IS_WIN = process.platform === "win32";
/* Windows 把 Alt+Space 保留给窗口系统菜单，RegisterHotKey 必然失败（实测返回 false），
   所以 Windows 默认改用 Ctrl+Alt+Space；其它平台仍用 Alt+Space */
const DEFAULT_HOTKEY = IS_WIN ? "Ctrl+Alt+Space" : "Alt+Space";
const FALLBACK_HOTKEYS = ["Ctrl+Alt+Space", "Alt+Shift+Space", "Ctrl+Shift+Space"];
const WIN_RESERVED = new Set(["Alt+Space"]);
const WIN_W = 470;
const WIN_H = 540;

const MOD_NAMES = {
  ctrl: "Ctrl", control: "Ctrl", alt: "Alt", shift: "Shift",
  commandorcontrol: "CommandOrControl", cmdorctrl: "CommandOrControl",
  command: "Command", cmd: "Command", super: "Super", meta: "Super"
};
const KEY_RE = /^(?:[A-Za-z0-9]|Space|Enter|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|F(?:[1-9]|1[0-2])|Plus|Minus|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backslash|Backquote)$/;

function hotkeyLabel(hk) {
  const map = { Space: "空格", Enter: "回车", Tab: "Tab", Control: "Ctrl", Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift", CommandOrControl: "Ctrl", CmdOrCtrl: "Ctrl", Command: "Win", Cmd: "Win", Super: "Win" };
  return String(hk || "").split("+").map((x) => map[x] || x).join("+");
}
/* 规范并校验快捷键：至少一个修饰键 + 一个主键；非法返回 "" */
function normalizeHotkey(hk) {
  const raw = String(hk || "").trim();
  if (!raw) return "";
  const parts = raw.split("+").map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return "";
  const key = parts.pop();
  if (!KEY_RE.test(key)) return "";
  const keyNorm = /^[a-z]$/.test(key) ? key.toUpperCase() : key;
  const mods = [];
  for (const m of parts) {
    const n = MOD_NAMES[m.toLowerCase()];
    if (!n) return "";
    if (!mods.includes(n)) mods.push(n);
  }
  if (!mods.length) return "";
  return mods.join("+") + "+" + keyNorm;
}
function isReservedOnWin(hk) {
  return IS_WIN && WIN_RESERVED.has(String(hk || "").trim());
}

function createQuickLook(opts) {
  const o = opts || {};
  const appDir = o.appDir || __dirname;
  const htmlFile = o.htmlFile || path.join(appDir, "app", "index.html");
  const preloadFile = o.preloadFile || path.join(appDir, "preload.js");
  const iconFile = o.iconFile || path.join(appDir, "assets", "icon.ico");
  const cfgFile = o.cfgFile || path.join(app.getPath("userData"), "quicklook-config.json");
  const log = (...a) => { try { if (typeof o.log === "function") o.log(...a); } catch (e) { } };
  const isQuitting = () => { try { return typeof o.isQuitting === "function" ? !!o.isQuitting() : false; } catch (e) { return false; } };

  let win = null;
  let cfg = null;
  let activeHotkey = "";
  let lastErr = "";
  let busy = false;
  let migratedFrom = "";

  /* ============ 配置 ============ */
  function loadCfg() {
    if (cfg) return cfg;
    cfg = { enabled: true, hotkey: DEFAULT_HOTKEY };
    let dirty = false;
    try {
      const raw = fs.readFileSync(cfgFile, "utf8");
      const j = JSON.parse(raw || "{}");
      if (j && typeof j === "object") {
        if (typeof j.enabled === "boolean") cfg.enabled = j.enabled;
        if (typeof j.hotkey === "string" && j.hotkey.trim()) {
          const nk = normalizeHotkey(j.hotkey);
          if (nk) cfg.hotkey = nk;
        }
      }
    } catch (e) { /* 首次运行没有配置文件 */ }
    /* Windows 把 Alt+Space 保留给窗口系统菜单，无法注册：旧配置自动迁移为 Ctrl+Alt+Space 并持久化 */
    if (isReservedOnWin(cfg.hotkey)) {
      migratedFrom = cfg.hotkey;
      cfg.hotkey = DEFAULT_HOTKEY;
      dirty = true;
    }
    if (dirty) saveCfg();
    return cfg;
  }
  function saveCfg() {
    try {
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
      fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2), "utf8");
    } catch (e) { log("save cfg error", e && e.message); }
  }
  function state() {
    const c = loadCfg();
    const fallback = !!(activeHotkey && activeHotkey !== c.hotkey);
    let note = "";
    if (migratedFrom) note = "Windows 系统占用了 " + hotkeyLabel(migratedFrom) + "，已自动改用 " + hotkeyLabel(activeHotkey || c.hotkey);
    else if (fallback) note = hotkeyLabel(c.hotkey) + " 被其它程序占用或系统保留，已自动改用 " + hotkeyLabel(activeHotkey);
    return {
      available: true,
      enabled: !!c.enabled,
      platform: process.platform,
      hotkey: c.hotkey,
      activeHotkey: activeHotkey,
      fallback: fallback,
      migratedFrom: migratedFrom,
      defaultHotkey: DEFAULT_HOTKEY,
      note: note,
      error: lastErr,
      hotkeyLabel: hotkeyLabel(activeHotkey || c.hotkey)
    };
  }

  /* ============ 全局快捷键 ============ */
  function register() {
    const c = loadCfg();
    if (activeHotkey) { try { globalShortcut.unregister(activeHotkey); } catch (e) { } activeHotkey = ""; }
    lastErr = "";
    if (!c.enabled) { log("hotkey disabled"); return false; }
    const seen = {};
    const cands = [c.hotkey].concat(FALLBACK_HOTKEYS, [DEFAULT_HOTKEY]).map((h) => normalizeHotkey(h)).filter((h) => h && !seen[h] && (seen[h] = true));
    let firstErr = "";
    for (const hk of cands) {
      let ok = false;
      try { ok = globalShortcut.register(hk, () => { trigger(); }); }
      catch (e) { firstErr = String((e && e.message) || e); }
      if (ok) {
        activeHotkey = hk;
        /* 主键注册失败属于降级而不是服务不可用，提示放在 note，error 只记录真正的注册异常 */
        log("hotkey registered", hk, hk === c.hotkey ? "" : "(fallback)");
        return true;
      }
    }
    if (!firstErr) firstErr = "快捷键被其它程序占用";
    lastErr = firstErr;
    log("hotkey register failed", c.hotkey, lastErr);
    return false;
  }
  function update(patch) {
    const c = loadCfg();
    let wantHotkey = "";
    if (patch && typeof patch === "object") {
      if (typeof patch.enabled === "boolean") c.enabled = patch.enabled;
      if (typeof patch.hotkey === "string" && patch.hotkey.trim()) {
        const nk = normalizeHotkey(patch.hotkey);
        if (!nk) return Object.assign(state(), { ok: false, error: "快捷键格式无效：请用「修饰键 + 主键」，例如 Ctrl+Alt+Space、Alt+Q、Ctrl+Shift+T" });
        if (isReservedOnWin(nk)) return Object.assign(state(), { ok: false, error: "Alt+空格 被 Windows 系统占用，无法注册；请改用 Ctrl+Alt+空格、Alt+Q 或 Ctrl+Shift+空格" });
        c.hotkey = nk;
        wantHotkey = nk;
        migratedFrom = "";
      }
    }
    saveCfg();
    register();
    try { if (typeof o.onStateChanged === "function") o.onStateChanged(state()); } catch (e) { }
    const st = state();
    const res = Object.assign({ ok: true }, st);
    if (wantHotkey && st.activeHotkey && st.activeHotkey !== wantHotkey) res.warning = hotkeyLabel(wantHotkey) + " 被其它程序占用，已自动改用 " + hotkeyLabel(st.activeHotkey);
    else if (wantHotkey && !st.activeHotkey) res.warning = "快捷键注册失败：" + (st.error || "请换一个快捷键");
    return res;
  }

  /* ============ 读取选中文字（模拟 Ctrl+C） ============ */
  function psCandidates() {
    const list = ["powershell.exe"];
    try {
      const root = process.env.SystemRoot || "C:\\Windows";
      list.push(path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
    } catch (e) { }
    return list;
  }
  function sendCopyKey() {
    return new Promise((resolve) => {
      let done = false;
      const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
      const args = [
        "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^c')"
      ];
      const cands = psCandidates();
      const trySpawn = (i) => {
        if (i >= cands.length) { fin(false); return; }
        let ps;
        try {
          ps = spawn(cands[i], args, { windowsHide: true, stdio: "ignore" });
        } catch (e) { trySpawn(i + 1); return; }
        let spawned = false;
        ps.on("spawn", () => { spawned = true; });
        ps.on("error", () => { if (!spawned) trySpawn(i + 1); else fin(false); });
        ps.on("exit", () => fin(true));
        setTimeout(() => { try { ps.kill(); } catch (e) { } fin(true); }, 3000);
      };
      trySpawn(0);
    });
  }
  async function capture() {
    let prev = "";
    let otherFormats = false;
    try { prev = clipboard.readText() || ""; } catch (e) { }
    try { otherFormats = !prev && (clipboard.availableFormats() || []).length > 0; } catch (e) { }
    /* 剪贴板里有图片 / 文件等非文字内容时不清空，避免破坏用户原有剪贴板 */
    const cleared = !otherFormats;
    if (cleared) { try { clipboard.writeText(""); } catch (e) { } }
    const psDone = sendCopyKey();
    let text = "";
    for (let i = 0; i < 44; i++) {
      await new Promise((r) => setTimeout(r, 45));
      let cur = "";
      try { cur = clipboard.readText() || ""; } catch (e) { }
      if (cur && cur.trim()) { text = cur.trim(); break; }
    }
    /* 等 PowerShell 结束（最多再等 400ms），避免残留进程抢剪贴板 */
    await Promise.race([psDone, new Promise((r) => setTimeout(r, 400))]);
    if (text) {
      /* 恢复用户原来的剪贴板（原来为空则保留刚复制到的文字，方便用户继续粘贴） */
      if (prev && prev !== text) { try { clipboard.writeText(prev); } catch (e) { } }
    } else if (prev && cleared) {
      try { clipboard.writeText(prev); } catch (e) { }
    }
    log("capture", text ? ("ok len=" + text.length) : "empty");
    return text;
  }

  /* ============ 卡片窗口 ============ */
  function ensureWin() {
    if (win && !win.isDestroyed()) return win;
    win = new BrowserWindow({
      width: WIN_W,
      height: WIN_H,
      show: false,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      backgroundColor: "#f4f1ea",
      icon: fs.existsSync(iconFile) ? iconFile : undefined,
      title: "划词翻译",
      webPreferences: {
        preload: preloadFile,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    });
    try { win.setAlwaysOnTop(true, "floating"); } catch (e) { }
    win.loadFile(htmlFile, { query: { quicklook: "1" } });
    /* 点击别处（失焦）自动收起；真正退出时才销毁 */
    win.on("blur", () => {
      try { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); } catch (e) { }
    });
    win.on("close", (e) => {
      if (!isQuitting()) { e.preventDefault(); try { win.hide(); } catch (er) { } }
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (e, url) => {
      if (!url.startsWith("file:")) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
    });
    win.webContents.on("before-input-event", (e, input) => {
      if (input.type === "keyDown" && input.key === "Escape") { try { win.hide(); } catch (er) { } }
    });
    return win;
  }
  function send(payload) {
    if (!win || win.isDestroyed()) return;
    const wc = win.webContents;
    const go = () => { try { wc.send("art-ql-lookup", payload); } catch (e) { log("send err", e && e.message); } };
    if (wc.isLoading()) wc.once("did-finish-load", () => setTimeout(go, 80));
    else go();
  }
  function openPopup(text) {
    try {
      ensureWin();
      const pt = screen.getCursorScreenPoint();
      const disp = screen.getDisplayNearestPoint(pt);
      const wa = disp.workArea || { x: 0, y: 0, width: 1280, height: 800 };
      const w = Math.min(WIN_W, Math.max(320, wa.width - 16));
      const h = Math.min(WIN_H, Math.max(320, wa.height - 16));
      let x = Math.round(pt.x - w / 2);
      let y = Math.round(pt.y + 16);
      if (x < wa.x + 8) x = wa.x + 8;
      if (x + w > wa.x + wa.width - 8) x = wa.x + wa.width - 8 - w;
      if (y + h > wa.y + wa.height - 8) y = Math.max(wa.y + 8, pt.y - h - 12);
      try { win.setBounds({ x: x, y: y, width: w, height: h }); } catch (e) { }
      try { win.show(); win.focus(); } catch (e) { }
      send({ text: String(text == null ? "" : text), at: Date.now() });
    } catch (e) { log("openPopup err", e && e.message); }
  }
  function hide() {
    try { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); } catch (e) { }
  }
  async function trigger() {
    if (busy) return;
    busy = true;
    try {
      log("trigger");
      const text = await capture();
      openPopup(text || "");
    } catch (e) { log("trigger err", e && e.message); }
    finally { busy = false; }
  }

  /* ============ IPC（与 preload.js / 页面配合） ============ */
  let ipcBound = false;
  function bindIpc() {
    if (ipcBound) return;
    ipcBound = true;
    ipcMain.handle("art-ql-state", () => state());
    ipcMain.handle("art-ql-update", (e, patch) => update(patch && typeof patch === "object" ? patch : {}));
    ipcMain.on("art-ql-hide", () => hide());
    ipcMain.on("art-ql-vocab-changed", () => {
      try { if (typeof o.onVocabChanged === "function") o.onVocabChanged(); } catch (e) { log("onVocabChanged err", e && e.message); }
    });
    ipcMain.on("art-ql-open-settings", (e, pane) => {
      hide();
      try { if (typeof o.onOpenSettings === "function") o.onOpenSettings(String(pane || "ai")); } catch (er) { log("onOpenSettings err", er && er.message); }
    });
  }
  function stop() {
    if (activeHotkey) { try { globalShortcut.unregister(activeHotkey); } catch (e) { } activeHotkey = ""; }
    try { if (win && !win.isDestroyed()) { win.destroy(); } } catch (e) { }
    win = null;
  }

  return {
    loadCfg, register, state, update, trigger, openPopup, hide, capture, send, bindIpc, stop,
    getWin: () => win,
    getActiveHotkey: () => activeHotkey
  };
}

module.exports = { createQuickLook, DEFAULT_HOTKEY, hotkeyLabel, normalizeHotkey, isReservedOnWin, FALLBACK_HOTKEYS };
