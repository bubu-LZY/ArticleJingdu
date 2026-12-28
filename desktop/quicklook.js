/* 文章精读 · 全局划词翻译（Electron 主进程模块）
 * · 默认按「Alt+Q」触发（仅快捷键，不划词即弹出）：优先用系统无障碍 API 直接读取选中文本（不污染剪贴板），
 *   失败时才回退到模拟复制；热键采用「RegisterHotKey + 低级键盘钩子」双通道，
 *   即使 Alt+Q 被其它程序注册占用，低级钩子仍能捕获并触发。
 * · 弹出很迷你的小悬浮窗，默认只显示中文意思；点右下角「完整精读」才展开完整卡片窗口
 *   （释义 / 整句翻译 / AI 补充 / ＋ 会看 / ＋ 会写），与文章精读主程序逻辑一致。
 * · 卡片里加入生词后通过 onVocabChanged 通知主窗口重新读取生词（window.__artRemoteSync），
 *   避免主窗口内存里的旧生词列表把新加入的词条覆盖掉。
 * · 悬浮条锚定在框选区域下方，不随鼠标位置漂移，也不设定时自动消失；
 *   滚动页面 / 点击别处 / 失焦（退出选中）/ Esc / 点 × 时收起（不销毁，下次秒开）；配置保存在 userData/quicklook-config.json。
 * · state() 暴露诊断计数（触发次数、取词成功/空/异常、取词方式、最近错误），
 *   让「快捷键是否真的到达」可观测，而不是只看 register() 的返回值。
 */
const { BrowserWindow, clipboard, globalShortcut, screen, shell, ipcMain, app } = require("electron");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

let SelectionHookLib = null;
try { SelectionHookLib = require("selection-hook"); } catch (e) { SelectionHookLib = null; }
let sharedHook = null;

const IS_WIN = process.platform === "win32";
/* Windows 把 Alt+Space 保留给窗口系统菜单，RegisterHotKey 必然失败（实测返回 false）；
   默认使用 Alt+Q（若被占用，低级键盘钩子仍可捕获） */
const DEFAULT_HOTKEY = IS_WIN ? "Alt+Q" : "Alt+Space";
const FALLBACK_HOTKEYS = ["Alt+Q", "Alt+Shift+Q", "Ctrl+Alt+Space", "Ctrl+Alt+Q"];
const WIN_RESERVED = new Set(["Alt+Space"]);
/* 迷你圆角悬浮解释条：只显示中文意思；点「完整精读」才展开完整卡片窗口
   高度弹性：最小 68px（两行 13px/1.4 中文释义），按正文实际高度最多长到 116px（约 5 行），
   超过上限由页面内 .qk-res 纵向滚动，不会把窗口撑到遮住屏幕 */
const MINI_W = 246;
const MINI_H = 68;
const MINI_H_MAX = 116;
/* 交互时序：按 Alt+Q（或自动划词）立即弹出占位迷你条并锚定到选区（showInactive 不抢焦点），
   取词 / 查询完成后原地回填结果；像飞书悬浮条一样常驻，直到用户主动按 Esc 或点 × 关闭 */
const CAPTURE_TIMEOUT_MS = 6000;
const WIN_W = 470;
const WIN_H = 540;
  // 低级键盘钩子上报的是左右变体 vk（如 Alt=0xA4/0xA5），需与通用键一同映射
  const VK_MOD = {
    0x10: "Shift", 0xA0: "Shift", 0xA1: "Shift",
    0x11: "Ctrl", 0xA2: "Ctrl", 0xA3: "Ctrl",
    0x12: "Alt", 0xA4: "Alt", 0xA5: "Alt",
    0x5B: "Super", 0x5C: "Super",
  };
const HOTKEY_DEDUP_MS = 450;
const TRIGGER_MODES = ["both", "hotkey", "auto"];
const AUTO_DEBOUNCE_MS = 300;
const METHOD_NAME = { 0: "none", 1: "UIA", 2: "FocusCtl", 3: "IAccessible", 11: "AXAPI", 21: "ATSPI", 22: "Primary", 99: "Clipboard" };
const asText = (v) => (typeof v === "string" ? v : (v == null ? "" : String(v)));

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

/* 模块级触发互斥：无论多少个调用入口，同一时刻只取一次词、只弹一个悬浮窗 */
let globalTriggerBusy = false;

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
  let migratedFrom = "";
  let hook = null;
  let hookStarted = false;
  let hookErr = "";
  const stats = { triggers: 0, ok: 0, empty: 0, errors: 0, lastMethod: "", lastErr: "", lastAt: 0, lastTextLen: 0 };
  let lastAutoAt = 0;

  /* ============ 配置 ============ */
  function loadCfg() {
    if (cfg) return cfg;
    cfg = { enabled: true, hotkey: DEFAULT_HOTKEY, triggerMode: "hotkey" };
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
        if (TRIGGER_MODES.includes(j.triggerMode)) cfg.triggerMode = j.triggerMode;
        else if (j.triggerMode === "selection") cfg.triggerMode = "auto";
        else if (j.triggerMode === "shortcut") cfg.triggerMode = "hotkey";
      }
    } catch (e) { /* 首次运行没有配置文件 */ }
    /* Windows 把 Alt+Space 保留给窗口系统菜单；旧默认的 Ctrl+Alt+Space 统一迁移到 Alt+Q */
    if (isReservedOnWin(cfg.hotkey)) {
      migratedFrom = cfg.hotkey;
      cfg.hotkey = DEFAULT_HOTKEY;
      dirty = true;
    } else if (IS_WIN && cfg.hotkey === "Ctrl+Alt+Space") {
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
  let nativeRegistered = false;
  let lastFireAt = 0;
  const downMods = new Set();
  function state() {
    const c = loadCfg();
    const fallback = !!(activeHotkey && activeHotkey !== c.hotkey);
    let note = "";
    if (migratedFrom) note = "快捷键已从 " + hotkeyLabel(migratedFrom) + " 更新为 " + hotkeyLabel(activeHotkey || c.hotkey);
    else if (!nativeRegistered && activeHotkey) note = hotkeyLabel(activeHotkey) + " 被其它程序占用，已由低级键盘钩子接管（仍按 " + hotkeyLabel(activeHotkey) + " 触发）";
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
      triggerMode: c.triggerMode,
      note: note,
      error: lastErr,
      hotkeyLabel: hotkeyLabel(activeHotkey || c.hotkey),
      nativeRegistered: nativeRegistered,
      /* 运行诊断：让「按键是否到达 / 取词是否成功」可见 */
      engine: hookStarted ? "selection-hook" : "clipboard",
      hookAvailable: !!SelectionHookLib,
      hookStarted: hookStarted,
      hookError: hookErr,
      stats: Object.assign({}, stats)
    };
  }

  function parseHotkey(hk) {
    const n = normalizeHotkey(hk);
    if (!n) return null;
    const parts = n.split("+");
    const key = parts.pop().toLowerCase();
    const mods = new Set(parts.map((x) => x === "CommandOrControl" ? "Ctrl" : (x === "Super" ? "Super" : x)));
    return { key, mods };
  }
  function fireHotkey(via) {
    const now = Date.now();
    if (now - lastFireAt < HOTKEY_DEDUP_MS) return;
    lastFireAt = now;
    stats.hotkeyHits = (stats.hotkeyHits || 0) + 1;
    log("hotkey fire", via, hotkeyLabel(loadCfg().hotkey));
    trigger();
  }

  /* ============ 原生划词 / 键盘引擎（selection-hook，进程级共享单实例） ============ */
  let onAutoSelection = null;
  let onKeyDown = null;
  let onKeyUp = null;
  let onMouseDown = null;
  let onMouseUp = null;
  let onMouseWheel = null;
  /* 鼠标状态：拖拽选词中不弹窗（松开才算选完）；悬浮条锚定选区，滚动/点别处/失焦即收起 */
  let mouseDownNow = false;
  function evPoint(d) {
    const p = (d && (d.endBottom || d.mousePosEnd))
      || (d && Number.isFinite(d.x) && Number.isFinite(d.y) ? { x: d.x, y: d.y } : null);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x === -99999 || p.y === -99999) return null;
    try { return screen.screenToDipPoint ? screen.screenToDipPoint({ x: p.x, y: p.y }) : p; } catch (e) { return p; }
  }
  /* 迷你态判定：完整卡片宽 470，迷你条 246 —— 用窗口宽度区分 */
  function isMiniWin() {
    try { const b = win.getBounds(); return b.width <= MINI_W + 4; } catch (e) { return true; }
  }
  function hideMiniOnOutside(d) {
    try {
      if (!win || win.isDestroyed() || !win.isVisible() || !isMiniWin()) return;
      const p = evPoint(d);
      if (!p) return;
      const b = win.getBounds();
      const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
      if (!inside) hide();
    } catch (e) { }
  }
  function hideMiniOnWheel(d) {
    try {
      if (!win || win.isDestroyed() || !win.isVisible() || !isMiniWin()) return;
      /* 在悬浮小窗内部滚动是在看下方释义，不应收起；只有滚动页面其它位置才收起 */
      const p = evPoint(d);
      if (p) {
        const b = win.getBounds();
        if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) return;
      }
      hide();
    } catch (e) { }
  }
  function syncHook() {
    const c = loadCfg();
    const wantHook = !!c.enabled && o.allowNativeHook !== false && !!SelectionHookLib;
    if (wantHook && !sharedHook) {
      try {
        const h = new SelectionHookLib();
        /* 快捷键模式下用被动模式：不监听 text-selection 自动弹窗，
           只在按 Alt+Q 时通过 getCurrentSelection() 毫秒级读取选区；
           同时低级键盘钩子负责捕获 Alt+Q（即使 RegisterHotKey 被占用） */
        const started = h.start({ enableClipboard: true, selectionPassiveMode: c.triggerMode === "hotkey" });
        if (!started) throw new Error("start() 返回 false");
        sharedHook = h;
        hookErr = "";
        log("selection-hook started passive=" + (c.triggerMode === "hotkey"));
      } catch (e) {
        hookErr = String((e && e.message) || e);
        log("selection-hook start error", hookErr);
        sharedHook = null;
      }
    }
    hook = sharedHook;
    hookStarted = !!sharedHook;
    if (hookStarted) {
      try { sharedHook.setSelectionPassiveMode(c.triggerMode === "hotkey"); } catch (e) { }
      const wantAuto = !!c.enabled && c.triggerMode !== "hotkey";
      if (wantAuto && !onAutoSelection) {
        onAutoSelection = (data) => {
          const c2 = loadCfg();
          if (!c2.enabled || c2.triggerMode === "hotkey") return;
          if (mouseDownNow || globalTriggerBusy) return; /* 拖拽选词中或已有悬浮窗在取词，不重复弹窗 */
          const t = asText(data && data.text).trim();
          if (!t) return;
          const now = Date.now();
          if (now - lastAutoAt < AUTO_DEBOUNCE_MS) return;
          lastAutoAt = now;
          stats.triggers++;
          stats.lastMethod = METHOD_NAME[data && data.method] || ("hook:" + (data && data.method));
          log("auto selection", "method=" + stats.lastMethod, "len=" + t.length);
          try { openPopupAt(t, data); } catch (e) { stats.errors++; stats.lastErr = String((e && e.message) || e); }
        };
        try { sharedHook.on("text-selection", onAutoSelection); } catch (e) { }
      } else if (!wantAuto && onAutoSelection) {
        try { sharedHook.off("text-selection", onAutoSelection); } catch (e) { }
        onAutoSelection = null;
      }
      const wantKeyHook = !!c.enabled && c.triggerMode !== "auto";
      if (wantKeyHook && !onKeyDown) {
        onKeyDown = (d) => {
          const vk = d && d.vkCode;
          if (VK_MOD[vk]) { downMods.add(VK_MOD[vk]); return; }
          const c2 = loadCfg();
          if (!c2.enabled || c2.triggerMode === "auto") return;
          const target = parseHotkey(c2.hotkey);
          if (!target) return;
          const uni = String((d && d.uniKey) || "").toLowerCase();
          const vkLetter = vk >= 65 && vk <= 90 ? String.fromCharCode(vk).toLowerCase() : "";
          if (uni !== target.key && vkLetter !== target.key) return;
          if (downMods.size !== target.mods.size) return;
          for (const m of target.mods) if (!downMods.has(m)) return;
          downMods.clear();
          fireHotkey("keyboard-hook");
        };
        onKeyUp = (d) => { const vk = d && d.vkCode; if (VK_MOD[vk]) downMods.delete(VK_MOD[vk]); };
        try { sharedHook.on("key-down", onKeyDown); sharedHook.on("key-up", onKeyUp); } catch (e) { }
      } else if (!wantKeyHook && onKeyDown) {
        try { sharedHook.off("key-down", onKeyDown); sharedHook.off("key-up", onKeyUp); } catch (e) { }
        onKeyDown = null; onKeyUp = null; downMods.clear();
      }
      /* 全局鼠标：点别处 / 滚动页面时收起未获焦点的迷你条（退出选中即收起） */
      if (!onMouseDown) {
        onMouseDown = (d) => { mouseDownNow = true; hideMiniOnOutside(d); };
        onMouseUp = () => { mouseDownNow = false; };
        onMouseWheel = (d) => { hideMiniOnWheel(d); };
        try {
          sharedHook.on("mouse-down", onMouseDown);
          sharedHook.on("mouse-up", onMouseUp);
          sharedHook.on("mouse-wheel", onMouseWheel);
        } catch (e) { }
      }
    }
  }
  function releaseHook() {
    if (onAutoSelection && sharedHook) { try { sharedHook.off("text-selection", onAutoSelection); } catch (e) { } }
    if (onKeyDown && sharedHook) {
      try { sharedHook.off("key-down", onKeyDown); sharedHook.off("key-up", onKeyUp); } catch (e) { }
    }
    if (onMouseDown && sharedHook) {
      try {
        sharedHook.off("mouse-down", onMouseDown);
        sharedHook.off("mouse-up", onMouseUp);
        sharedHook.off("mouse-wheel", onMouseWheel);
      } catch (e) { }
    }
    onAutoSelection = null; onKeyDown = null; onKeyUp = null;
    onMouseDown = null; onMouseUp = null; onMouseWheel = null;
    mouseDownNow = false; downMods.clear();
    if (sharedHook) {
      const h = sharedHook;
      sharedHook = null;
      try { h.stop(); } catch (e) { }
      /* 原生 MTA worker 停止需要短暂时间；紧接着 cleanup 在实测中偶发
         napi_call_threadsafe_function(func==nullptr) 断言失败，因此延迟释放 */
      const timer = setTimeout(() => { try { h.cleanup(); } catch (e) { } }, 300);
      if (timer && typeof timer.unref === "function") timer.unref();
    }
    hook = null;
    hookStarted = false;
  }

  /* ============ 全局快捷键 ============ */
  function register() {
    const c = loadCfg();
    if (activeHotkey) { try { globalShortcut.unregister(activeHotkey); } catch (e) { } activeHotkey = ""; }
    lastErr = "";
    nativeRegistered = false;
    syncHook();
    if (!c.enabled) { log("hotkey disabled"); return false; }
    let ok = false;
    try { ok = !!globalShortcut.register(c.hotkey, () => { fireHotkey("globalShortcut"); }); }
    catch (e) { lastErr = String((e && e.message) || e); }
    if (ok) {
      activeHotkey = c.hotkey;
      nativeRegistered = true;
      log("hotkey registered", c.hotkey);
      return true;
    }
    /* Alt+Q 在本机实测可能被其它程序注册占用，但 selection-hook 的低级键盘钩子仍能捕获，
       因此不擅自改用户的快捷键；仅当原生钩子也不可用时才尝试备用键 */
    if (hookStarted && o.allowNativeHook !== false) {
      activeHotkey = c.hotkey;
      log("hotkey taken over by keyboard hook", c.hotkey);
      return true;
    }
    const seen = {};
    const cands = FALLBACK_HOTKEYS.concat([DEFAULT_HOTKEY]).map((h) => normalizeHotkey(h)).filter((h) => h && h !== c.hotkey && !seen[h] && (seen[h] = true));
    for (const hk of cands) {
      try { ok = !!globalShortcut.register(hk, () => { fireHotkey("globalShortcut-fallback"); }); }
      catch (e) { lastErr = String((e && e.message) || e); }
      if (ok) {
        activeHotkey = hk;
        nativeRegistered = true;
        log("hotkey registered fallback", hk);
        return true;
      }
    }
    if (!lastErr) lastErr = "快捷键被其它程序占用";
    log("hotkey register failed", c.hotkey, lastErr);
    return false;
  }
  function update(patch) {
    const c = loadCfg();
    let wantHotkey = "";
    let wantMode = "";
    if (patch && typeof patch === "object") {
      if (typeof patch.enabled === "boolean") c.enabled = patch.enabled;
      if (typeof patch.triggerMode === "string" && TRIGGER_MODES.includes(patch.triggerMode)) {
        c.triggerMode = patch.triggerMode;
        wantMode = c.triggerMode;
      }
      if (typeof patch.hotkey === "string" && patch.hotkey.trim()) {
        const nk = normalizeHotkey(patch.hotkey);
        if (!nk) return Object.assign(state(), { ok: false, error: "快捷键格式无效：请用「修饰键 + 主键」，例如 Alt+Q、Ctrl+Alt+Space、Ctrl+Shift+T" });
        if (isReservedOnWin(nk)) return Object.assign(state(), { ok: false, error: "Alt+空格 被 Windows 系统占用，无法注册；请改用 Alt+Q、Ctrl+Alt+Space 或 Alt+Shift+Q" });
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
    else if (wantHotkey && st.activeHotkey && !st.nativeRegistered) res.warning = hotkeyLabel(wantHotkey) + " 被其它程序占用，已由低级键盘钩子接管，仍按 " + hotkeyLabel(wantHotkey) + " 触发";
    else if (wantHotkey && !st.activeHotkey) res.warning = "快捷键注册失败：" + (st.error || "请换一个快捷键");
    return res;
  }

  /* ============ 读取选中文字（分级回退：UIA/IAccessible → 剪贴板） ============ */
  let lastSel = null; /* 最近一次取词的原始选区数据（含 endBottom 坐标），用于把悬浮窗锚定到选区 */
  function psCandidates() {
    const list = ["powershell.exe"];
    try {
      const root = process.env.SystemRoot || "C:\\Windows";
      list.push(path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
    } catch (e) { }
    return list;
  }
  function sendCopyKey(keys) {
    return new Promise((resolve) => {
      let done = false;
      const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
      const args = [
        "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command",
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('" + (keys || "^c") + "')"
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
        setTimeout(() => { try { ps.kill(); } catch (e) { } fin(true); }, 1200);
      };
      trySpawn(0);
    });
  }
  function waitClipboardChange(prev, ticks, interval) {
    return new Promise((resolve) => {
      let i = 0;
      const step = () => {
        if (i++ >= ticks) { resolve(""); return; }
        setTimeout(() => {
          let cur = "";
          try { cur = asText(clipboard.readText()).trim(); } catch (e) { }
          if (cur && cur !== prev) { resolve(cur); return; }
          step();
        }, interval);
      };
      step();
    });
  }
  async function captureClipboard() {
    let prev = "";
    let otherFormats = false;
    try { prev = asText(clipboard.readText()); } catch (e) { }
    try { otherFormats = !prev && (clipboard.availableFormats() || []).length > 0; } catch (e) { }
    /* 剪贴板里有图片 / 文件等非文字内容时不清空，避免破坏用户原有剪贴板 */
    const cleared = !otherFormats;
    if (cleared) { try { clipboard.writeText(""); } catch (e) { } }
    /* 先模拟 Ctrl+Insert（比 Ctrl+C 更少与程序快捷键冲突，终端里也不会发中断信号），
       无变化再模拟 Ctrl+C，与 selection-hook 的 Windows 剪贴板回退策略一致 */
    const p1 = sendCopyKey("^{INSERT}");
    let text = await waitClipboardChange(prev, 6, 40);
    if (!text) {
      const p2 = sendCopyKey("^c");
      text = await waitClipboardChange(prev, 12, 45);
      await Promise.race([p2, new Promise((r) => setTimeout(r, 300))]);
    }
    await Promise.race([p1, new Promise((r) => setTimeout(r, 300))]);
    if (text) {
      /* 恢复用户原来的剪贴板（原来为空则保留刚复制到的文字，方便用户继续粘贴） */
      if (prev && prev !== text) { try { clipboard.writeText(prev); } catch (e) { } }
    } else if (prev && cleared) {
      try { clipboard.writeText(prev); } catch (e) { }
    }
    return text;
  }
  async function capture() {
    let text = "";
    let method = "none";
    lastSel = null;
    /* 第一级：selection-hook（Windows UIA → IAccessible → 剪贴板回退，独立 MTA worker 线程） */
    if (hook && hookStarted) {
      try {
        const sel = hook.getCurrentSelection();
        text = asText(sel && sel.text).trim();
        if (text) method = METHOD_NAME[sel && sel.method] || ("hook:" + (sel && sel.method));
        if (text) lastSel = sel;
      } catch (e) {
        log("capture hook err", e && e.message);
      }
    }
    /* 第二级：模拟复制 + 剪贴板轮询（Hook 不可用或当前窗口未暴露无障碍选区时） */
    if (!text) {
      try { text = await captureClipboard(); } catch (e) { log("capture clipboard err", e && e.message); }
      method = text ? "Clipboard" : "none";
    }
    stats.lastMethod = method;
    stats.lastTextLen = text ? text.length : 0;
    log("capture", text ? ("ok len=" + text.length + " method=" + method) : "empty");
    return text;
  }

  /* ============ 卡片窗口 ============ */
  function ensureWin() {
    if (win && !win.isDestroyed()) return win;
    /* 兜底：扫描全进程，确保至多存在一个 quicklook 悬浮窗，多余的立即销毁 */
    try {
      const others = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()
        && String((w.webContents && w.webContents.getURL()) || "").includes("quicklook=1"));
      if (others.length) {
        win = others[0];
        others.slice(1).forEach(w => { try { w.destroy(); } catch (e) { } });
        return win;
      }
    } catch (e) { }
    win = new BrowserWindow({
      width: MINI_W,
      height: MINI_H,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      /* 透明窗口上系统阴影会画成一个矩形框（圆角外露灰底），改用 CSS 阴影 */
      hasShadow: false,
      backgroundColor: "#00000000",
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
    /* 悬浮条不设定时自动隐藏；滚动 / 点击别处 / 失焦（退出选中）时收起 */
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
  const validPt = p => !!(p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x !== -99999 && p.y !== -99999);
  const toDip = p => {
    try { return screen.screenToDipPoint ? screen.screenToDipPoint({ x: p.x, y: p.y }) : { x: p.x, y: p.y }; }
    catch (e) { return { x: p.x, y: p.y }; }
  };
  /* 选区锚点：严格按「框选区域」定位（左上角 x、末段底边 y），绝不跟随鼠标当前位置 */
  function anchorFromSel(sel) {
    const s = sel || lastSel;
    if (!s) return null;
    const st = validPt(s.startTop) ? toDip(s.startTop) : null;
    const eb = validPt(s.endBottom) ? toDip(s.endBottom) : null;
    const ms = validPt(s.mousePosStart) ? toDip(s.mousePosStart) : null;
    const me = validPt(s.mousePosEnd) ? toDip(s.mousePosEnd) : null;
    if (st && eb) return { x: Math.min(st.x, eb.x), y: Math.max(st.y, eb.y), anchored: true };
    if (st) return { x: st.x, y: st.y + 20, anchored: true };
    if (ms && me) return { x: Math.min(ms.x, me.x), y: Math.max(ms.y, me.y) + 18, anchored: true };
    if (me) return { x: me.x, y: me.y + 18, anchored: true };
    return null;
  }
  function boundsFor(pt, w, h, wa, mini, anchored) {
    const base = wa || { x: 0, y: 0, width: 1280, height: 800 };
    const cw = Math.min(w, Math.max(200, base.width - 16));
    const ch = Math.min(h, Math.max(64, base.height - 16));
    let x = mini ? Math.round(pt.x + (anchored ? 0 : 14)) : Math.round(pt.x - cw / 2);
    let y = Math.round(pt.y + (anchored ? 6 : 16));
    if (x < base.x + 8) x = base.x + 8;
    if (x + cw > base.x + base.width - 8) x = base.x + base.width - 8 - cw;
    if (y + ch > base.y + base.height - 8) y = Math.max(base.y + 8, pt.y - ch - 12);
    return { x, y, width: cw, height: ch };
  }
  function setMode(mode) {
    if (!win || win.isDestroyed()) return;
    try { win.webContents.send("art-ql-mode", { mode: mode }); } catch (e) { }
  }
  function expand() {
    try {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      const disp = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
      const nb = boundsFor({ x: b.x, y: b.y }, WIN_W, WIN_H, disp.workArea, false);
      win.setBounds(nb);
      setMode("full");
      log("expanded to full card");
    } catch (e) { log("expand err", e && e.message); }
  }
  /* 迷你条高度弹性：渲染侧量出正文高度后，在 MINI_H ~ MINI_H_MAX 之间伸缩窗口，
     超出上限仍保持 MINI_H_MAX，由页面内 .qk-res 自己纵向滚动；伸缩时保持已锚定的 x/y 不漂移 */
  function fitMini(contentH) {
    try {
      if (!win || win.isDestroyed() || !win.isVisible()) return;
      const b = win.getBounds();
      if (b.width > MINI_W + 4) return; /* 已展开完整卡片，不改它的尺寸 */
      const need = Math.max(0, Math.round(Number(contentH) || 0));
      const targetH = Math.max(MINI_H, Math.min(MINI_H_MAX, need + 27)); /* 2px 边框 + 6px 上边距 + 19px 下边距（含按钮） */
      if (Math.abs(targetH - b.height) < 2) return;
      const disp = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
      let y = b.y;
      if (y + targetH > disp.workArea.y + disp.workArea.height - 8) {
        y = Math.max(disp.workArea.y + 8, b.y - (targetH - b.height) - 12);
      }
      win.setBounds({ x: b.x, y, width: MINI_W, height: targetH });
    } catch (e) { log("fitMini err", e && e.message); }
  }
  function showPopup(text, pt, mini, inactive, pending, anchored) {
    try {
      ensureWin();
      const isMini = mini !== false;
      const disp = screen.getDisplayNearestPoint(pt);
      const b = boundsFor(pt, isMini ? MINI_W : WIN_W, isMini ? MINI_H : WIN_H, disp.workArea, isMini, !!anchored);
      try { win.setBounds(b); } catch (e) { }
      try {
        /* 迷你条不抢焦点（showInactive）：源窗口焦点不被移走，UIA 才能读到选区；
           展开完整卡片 / 手动 openPopup 时才需要真焦点；不设自动隐藏计时器 */
        if (inactive) win.showInactive();
        else { win.show(); win.focus(); }
      } catch (e) { }
      setMode(isMini ? "mini" : "full");
      send({ text: String(text == null ? "" : text), mode: isMini ? "mini" : "full", at: Date.now(), pending: !!pending, final: !pending });
    } catch (e) { log("openPopup err", e && e.message); }
  }
  function openPopup(text) {
    showPopup(text, screen.getCursorScreenPoint(), true);
  }
  function openPopupAt(text, data) {
    const anchor = anchorFromSel(data);
    showPopup(text, anchor || screen.getCursorScreenPoint(), true, undefined, false, !!anchor);
  }
  function hide() {
    try { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); } catch (e) { }
  }
  /* 带硬超时的取词：任何一级回退卡住都不会把 busy 卡死 */
  function captureGuarded() {
    return Promise.race([
      capture(),
      new Promise((res) => setTimeout(() => res(""), CAPTURE_TIMEOUT_MS))
    ]);
  }
  async function trigger() {
    /* 取词中重复触发直接忽略，保证同一时刻只弹一个悬浮窗、只跑一次取词 */
    if (globalTriggerBusy) return;
    globalTriggerBusy = true;
    /* 先秒弹占位迷你条（不抢焦点），再后台取词回填 —— 锚定到框选区域，不跟鼠标跑 */
    const cursorPt = screen.getCursorScreenPoint();
    stats.triggers++;
    stats.lastAt = Date.now();
    try {
      log("trigger");
      /* 占位前先同步读一次选区，避免先弹在鼠标处再跳到选区 */
      if (hook && hookStarted) {
        try {
          const preSel = hook.getCurrentSelection();
          if (preSel && asText(preSel.text).trim()) lastSel = preSel;
        } catch (e) { }
      }
      const preAnchor = anchorFromSel();
      showPopup("", preAnchor || cursorPt, true, true, true, !!preAnchor);
      const text = await captureGuarded();
      if (text) stats.ok++; else stats.empty++;
      const anchor = anchorFromSel();
      showPopup(text || "", anchor || preAnchor || cursorPt, true, true, false, !!(anchor || preAnchor));
      log("trigger popup", text ? "ok len=" + text.length : "empty");
    } catch (e) {
      stats.errors++;
      stats.lastErr = String((e && e.message) || e);
      log("trigger err", stats.lastErr);
      try { const anchor = anchorFromSel(); showPopup("", anchor || cursorPt, true, true, false, !!anchor); } catch (er) { }
    } finally {
      globalTriggerBusy = false;
    }
  }

  /* ============ IPC（与 preload.js / 页面配合） ============ */
  let ipcBound = false;
  function bindIpc() {
    if (ipcBound) return;
    ipcBound = true;
    ipcMain.handle("art-ql-state", () => state());
    ipcMain.handle("art-ql-update", (e, patch) => update(patch && typeof patch === "object" ? patch : {}));
    ipcMain.on("art-ql-hide", () => hide());
    ipcMain.on("art-ql-expand", () => expand());
    ipcMain.on("art-ql-fit", (e, h) => fitMini(h));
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
    releaseHook();
    try { if (win && !win.isDestroyed()) { win.destroy(); } } catch (e) { }
    win = null;
    globalTriggerBusy = false;
  }

  return {
    loadCfg, register, state, update, trigger, openPopup, openPopupAt, expand, hide, capture, send, bindIpc, stop,
    getWin: () => win,
    getActiveHotkey: () => activeHotkey
  };
}

module.exports = { createQuickLook, DEFAULT_HOTKEY, hotkeyLabel, normalizeHotkey, isReservedOnWin, FALLBACK_HOTKEYS, TRIGGER_MODES };
