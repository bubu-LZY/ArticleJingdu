/* 文章精读 · 点击查词 —— Electron 桌面版（便携 exe / 安装版）
 * · 点窗口右上角关闭不会退出，而是最小化到右下角托盘；托盘图标点击唤回窗口，右键菜单可导出或真正退出。
 * · 生词积累、历史文章、复习排期、提醒设置都会长期保存在本机（exe 同级「文章精读数据」目录），退出不会清除。
 * · 真正退出前：数据均自动保存，直接退出（不再弹退出前备份提醒）。
 * · 常驻托盘时页面里的 Webhook 提醒定时器照常运行（backgroundThrottling:false），到点会自动推送企业微信 / 飞书。
 * · 渲染进程通过 preload 暴露的 window.artDesktop.postJson 走主进程发 Webhook，不受浏览器跨域（CORS）限制。
 * · 本机 MCP 服务（mcp.js）：Streamable HTTP + Bearer Token，监听 0.0.0.0（局域网 / EasyTier / Tailscale 组网）或仅 127.0.0.1；
 *   工具清单与执行全部通过 window.__artMcpBridge 转发到渲染进程里 AI 助手使用的同一套 AI_TOOLS / runAiTool。
 * · 全局划词翻译（quicklook.js）：任意软件里选中英文后按 Alt+空格（被占用自动回退备用键）→ 读取选中文字 →
 *   弹出无边框翻译卡片小窗口（加载 app/index.html?quicklook=1），卡片里可直接「＋ 会看 / ＋ 会写」加入生词并同步回主窗口。
 */
const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, shell, ipcMain, clipboard } = require("electron");
const mcpLib = require("./mcp.js");
const webLib = require("./web.js");
const quicklookLib = require("./quicklook.js");
const webagentLib = require("./webagent.js");
const http = require("http");
const https = require("https");
const { URL } = require("url");
const path = require("path");
const fs = require("fs");

/* 激活 Chromium 渲染无障碍树：selection-hook 优先走 Windows UI Automation 读取选中文本，
   不污染剪贴板；实测开启该开关后 UIA 取词稳定可用（关闭时 Chromium 精简树会返回空选区）。 */
try { app.commandLine.appendSwitch("force-renderer-accessibility"); } catch (e) { }

const APP_TITLE = "文章精读 · 点击查词";
let dbgFile = "";
const dbg = (...a) => {
  if (!process.env.ART_DEBUG) return;
  try {
    const line = `[${new Date().toISOString()}] ` + a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n";
    if (!dbgFile) dbgFile = path.join(require("os").tmpdir(), "art_desktop_debug.log");
    fs.appendFileSync(dbgFile, line);
  } catch (e) { }
};
const KV_VOCAB = "art_vocab_v1";
const KV_EXPORTED = "art_vocab_exported_v1";

/* 便携化：生词/偏好/缓存的浏览器存储放到 exe 同级的「文章精读数据」文件夹；
   开发模式（未打包）沿用默认 userData，避免写进 node_modules 里的 electron 目录 */
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const dir = path.join(process.env.PORTABLE_EXECUTABLE_DIR, "文章精读数据");
    fs.mkdirSync(dir, { recursive: true });
    app.setPath("userData", dir);
  } catch (e) { /* 无法写入就退回默认位置 */ }
}
if (process.env.ART_TEST_USERDATA) {
  try {
    fs.mkdirSync(process.env.ART_TEST_USERDATA, { recursive: true });
    app.setPath("userData", process.env.ART_TEST_USERDATA);
  } catch (e) { }
}

let win = null;
let tray = null;
let mcpService = null;   /* 本机 MCP 服务（mcp.js） */
let webService = null;   /* 内置 Web 界面服务（web.js）：浏览器打开与桌面端一致的界面 */
let quickLook = null;    /* 全局划词翻译（quicklook.js）：Alt+空格 唤起翻译卡片 */
let isQuitting = false;   // 真正要退出时为 true，close 事件不再拦截
let quitting = false;     // 退出流程正在进行，避免重复弹窗
let trayHintShown = false;

/* ============ 窗口 ============ */
function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 640,
    title: APP_TITLE,
    backgroundColor: "#f4f2ec",
    icon: path.join(__dirname, "assets", "icon.ico"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.once("ready-to-show", () => win.show());
  win.on("page-title-updated", (e) => e.preventDefault());

  /* 常用快捷键（菜单已隐藏）：F12 / Ctrl+Shift+I 开发者工具；Ctrl+R / F5 刷新；Ctrl+加减0 缩放 */
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    const k = input.key;
    if (k === "F12" || (input.control && input.shift && (k === "I" || k === "i"))) {
      win.webContents.toggleDevTools(); e.preventDefault();
    } else if ((input.control && (k === "r" || k === "R")) || k === "F5") {
      win.webContents.reload(); e.preventDefault();
    } else if (input.control && (k === "=" || k === "+")) {
      win.webContents.setZoomLevel(Math.min(3, win.webContents.getZoomLevel() + 0.5)); e.preventDefault();
    } else if (input.control && k === "-") {
      win.webContents.setZoomLevel(Math.max(-2, win.webContents.getZoomLevel() - 0.5)); e.preventDefault();
    } else if (input.control && k === "0") {
      win.webContents.setZoomLevel(0); e.preventDefault();
    }
  });

  /* 外部链接交给系统浏览器打开，不在应用里跳走 */
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file:")) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  /* 点关闭按钮：不退出，隐藏到托盘 */
  win.on("close", (e) => {
    dbg("win close", isQuitting);
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
      showTrayHint();
    }
  });
  win.on("closed", () => dbg("win closed"));
  win.webContents.on("render-process-gone", (e, d) => dbg("render-process-gone", d));
}

function showWin() {
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function showTrayHint() {
  if (trayHintShown || !tray) return;
  trayHintShown = true;
  try {
    tray.displayBalloon({
      title: APP_TITLE,
      content: "窗口已最小化到右下角托盘。点击托盘图标可重新打开；右键托盘图标选择「退出」才会真正退出。",
      iconType: "info"
    });
  } catch (e) { /* 某些系统不支持气泡提示，忽略 */ }
}

/* ============ 托盘 ============ */
function trayBalloon(title, content) {
  try { if (tray) tray.displayBalloon({ title: title || APP_TITLE, content: String(content || ""), iconType: "info" }); } catch (e) { }
}
function openSettingsFromMain(pane) {
  showWin();
  const run = () => { try { win.webContents.executeJavaScript("try{window.__artOpenSettings&&window.__artOpenSettings(" + JSON.stringify(String(pane || "")) + ")}catch(e){}", true).catch(() => { }); } catch (e) { } };
  try { if (win && !win.isDestroyed() && !win.webContents.isLoading()) setTimeout(run, 80); else if (win) win.webContents.once("did-finish-load", () => setTimeout(run, 120)); } catch (e) { }
}
function buildTrayMenu() {
  if (!tray) return;
  const ql = quickLook ? quickLook.state() : null;
  const qlMode = ql && ql.triggerMode !== "hotkey" ? " · 划词即弹出已开启" : "";
  const qlLab = "全局划词翻译（" + (ql && ql.activeHotkey ? quicklookLib.hotkeyLabel(ql.activeHotkey) : "快捷键未注册，请到设置里修改") + "）" + qlMode;
  tray.setToolTip(APP_TITLE + "（点击打开，右键菜单可退出）" + (ql && ql.enabled && ql.activeHotkey ? " · 划词快捷键 " + quicklookLib.hotkeyLabel(ql.activeHotkey) : ""));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示主窗口", click: () => showWin() },
    { label: "设置…", click: () => openSettingsFromMain("") },
    { type: "separator" },
    {
      label: qlLab, type: "checkbox", checked: !!(ql && ql.enabled),
      click: (mi) => {
        if (!quickLook) return;
        const st = quickLook.update({ enabled: !!mi.checked });
        buildTrayMenu();
        if (st.enabled && st.activeHotkey) trayBalloon(APP_TITLE, "全局划词翻译已开启：" + quicklookLib.hotkeyLabel(st.activeHotkey) + "。在任意软件里选中英文后按下即可弹出翻译卡片。");
        else if (st.enabled) trayBalloon(APP_TITLE, "全局划词翻译没能开启：" + (st.error || "快捷键注册失败"));
      }
    },
    {
      label: "立即划词翻译（读取当前选中文字）",
      click: () => { if (quickLook) quickLook.trigger(); }
    },
    { type: "separator" },
    { label: "导出当前生词…", click: () => trayExport() },
    { label: "复制 MCP 配置（本机地址）", click: () => trayCopyMcp() },
    { type: "separator" },
    { label: "退出（真正退出）", click: () => requestQuit() }
  ]));
}
function createTray() {
  let img = nativeImage.createFromPath(path.join(__dirname, "assets", "tray.png"));
  if (img.isEmpty()) img = nativeImage.createFromPath(path.join(__dirname, "assets", "icon.ico"));
  tray = new Tray(img);
  buildTrayMenu();
  tray.on("click", () => showWin());
  tray.on("double-click", () => showWin());
}

/* ============ 生词读取 / 导出 ============ */
async function readState() {
  try {
    const js = `(()=>{try{
      const v=JSON.parse(localStorage.getItem(${JSON.stringify(KV_VOCAB)})||"[]");
      let hist=[];try{const h=JSON.parse(localStorage.getItem("art_article_hist_v1")||"[]");if(Array.isArray(h))hist=h;}catch(e){}
      let rem={enabled:false};try{
        const r=JSON.parse(localStorage.getItem("art_reminder_v1")||"{}")||{};
        rem={enabled:!!r.enabled,review_on:!!r.review_on,review_time:r.review_time,incomplete_on:!!r.incomplete_on,incomplete_time:r.incomplete_time,days:r.days,max_items:r.max_items,quiet_on:!!r.quiet_on,quiet_start:r.quiet_start,quiet_end:r.quiet_end,webhook_wecom:r.webhook_wecom||"",webhook_feishu:r.webhook_feishu||""};
        if(r.webhook_feishu_secret)rem.webhook_feishu_secret=r.webhook_feishu_secret;
      }catch(e){}
      return {vocab:Array.isArray(v)?v:[],exported:localStorage.getItem(${JSON.stringify(KV_EXPORTED)})||"",hist,reminder:rem};
    }catch(e){return {vocab:[],exported:"",hist:[],reminder:{enabled:false}};}})()`;
    const r = await win.webContents.executeJavaScript(js, true);
    return r && Array.isArray(r.vocab) ? r : { vocab: [], exported: "", hist: [], reminder: { enabled: false } };
  } catch (e) { dbg("readState err", e && e.message); return null; }
}

/* 最近一次改动时间：任一 surviving 词条的 u / ts 变化都算「改过」（与页面里 markVocabExported 写入的时间戳比较） */
function lastChangeTs(vocab) {
  let m = 0;
  (vocab || []).forEach((v) => { const t = Number(v.u || v.ts || 0); if (t > m) m = t; });
  return m;
}

function revBriefMain(v) {
  if (v.doneAt) return "已完成";
  const rs = Array.isArray(v.revs) ? v.revs : [];
  if (!rs.length) return "";
  const done = rs.filter((x) => x && x.st === "done").length;
  const nx = rs.find((x) => x && x.st !== "done");
  return `${done}/${rs.length} 已完成` + (nx ? `，下次 ${nx.due}（${nx.d}）` : "");
}

function csvFor(vocab) {
  const q = (s) => '"' + String(s == null ? "" : s).replace(/"/g, '""') + '"';
  const rows = [["英文（单词/短语/句子）", "词性", "译文", "备注 / 例句", "分类", "复习"]];
  vocab.forEach((v) => {
    const tag = v.tag === "write" ? "会写" : "会看";
    const pos = v.pos || (v.kind === "sentence" ? "句子" : "");
    rows.push([v.head || "", pos, v.mean || "", v.ex || "", tag, revBriefMain(v)]);
  });
  return rows.map((r) => r.map(q).join(",")).join("\r\n");
}

/* 弹出保存框，把生词（+ 历史文章 + 提醒设置）导出为 JSON 备份（可再导入）或 CSV 表格；成功后记录「已导出」时间戳 */
async function doExportVocab(st, parentWin) {
  const vocab = (st && st.vocab) || [];
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
  dbg("saveDialog open", "documents=" + app.getPath("documents"));
  let res;
  try {
    res = await dialog.showSaveDialog(parentWin || win, {
      title: "导出备份（生词积累 / 历史文章 / 提醒设置）",
      defaultPath: path.join(app.getPath("documents"), `文章精读备份-${stamp}.json`),
      filters: [
        { name: "文章精读备份（JSON，可重新导入）", extensions: ["json"] },
        { name: "生词表格（CSV，可用 Excel / WPS 打开）", extensions: ["csv"] }
      ],
      properties: ["createDirectory"]
    });
  } catch (e) {
    dbg("saveDialog error", e && e.message);
    return false;
  }
  dbg("saveDialog result", res && res.canceled, res && res.filePath);
  if (res.canceled || !res.filePath) return false;
  const file = /\.csv$/i.test(res.filePath) ? res.filePath : (/\.[a-z0-9]+$/i.test(res.filePath) ? res.filePath : res.filePath + ".json");
  let content;
  if (/\.csv$/i.test(file)) content = "\ufeff" + csvFor(vocab);
  else content = JSON.stringify({
    app: "article-vocab", version: 2, exportedAt: d.toISOString(),
    vocab, articles: (st && Array.isArray(st.hist)) ? st.hist : [], reminder: (st && st.reminder) || { enabled: false }
  }, null, 2);
  try {
    fs.writeFileSync(file, content, "utf8");
    dbg("wrote", file, content.length);
  } catch (e) {
    dbg("write error", e && e.message);
    dialog.showErrorBox("导出失败", "写入文件失败：" + (e && e.message ? e.message : String(e)));
    return false;
  }
  try {
    await win.webContents.executeJavaScript(
      `localStorage.setItem(${JSON.stringify(KV_EXPORTED)},String(Date.now()))`, true
    );
  } catch (e) { /* 标记失败不影响已导出的文件 */ }
  return true;
}

async function trayExport() {
  const st = await readState();
  const vocab = st ? st.vocab : [];
  if (!vocab.length) {
    dialog.showMessageBox(win, { type: "info", title: APP_TITLE, message: "当前还没有生词积累，无需导出。", buttons: ["知道了"], noLink: true });
    return;
  }
  const ok = await doExportVocab(st, win);
  if (ok) {
    dialog.showMessageBox(win, {
      type: "info", title: APP_TITLE,
      message: `已导出 ${vocab.length} 条生词（含历史文章 ${st.hist ? st.hist.length : 0} 篇、提醒设置）。`,
      detail: "之后可在文章页「生词积累 → 导入备份」里恢复（选 JSON 备份文件）；选 CSV 则可用 Excel / WPS 打开生词表格。",
      buttons: ["好的"], noLink: true
    });
  }
}

function finishQuit() {
  dbg("finishQuit");
  isQuitting = true;
  try { if (quickLook) quickLook.stop(); } catch (e) { }
  try { if (mcpService) mcpService.stop(); } catch (e) { }
  try { if (webService) webService.stop(); } catch (e) { }
  try { if (tray) tray.destroy(); } catch (e) { }
  app.quit();
}

/* 退出流程：生词、历史文章、复习进度与设置都自动保存在本机（返回前页面已落盘、主进程亦有状态快照），
   直接退出即可，不再弹出「退出前提醒 · 备份建议」干扰；需要导出备份时可在生词积累里手动导出 */
async function requestQuit() {
  if (quitting || isQuitting) return;
  quitting = true;
  finishQuit();
}

/* ============ Webhook / AI 接口代理（主进程发 POST，绕过渲染进程跨域限制） ============
   extraHeaders：仅透传白名单里的鉴权 / 接口相关请求头（如 AI 接口的 Authorization），其余忽略 */
const PROXY_HEADER_ALLOW = {
  authorization: 1, "x-api-key": 1, "api-key": 1, "x-goog-api-key": 1, accept: 1,
  "anthropic-version": 1, "anthropic-beta": 1, "anthropic-dangerous-direct-browser-access": 1,
  "http-referer": 1, "x-title": 1, "openai-organization": 1, "openai-project": 1
};
function postJson(url, body, timeoutMs, extraHeaders) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(String(url || "")); } catch (e) { resolve({ error: "Webhook 地址格式不正确" }); return; }
    if (u.protocol !== "http:" && u.protocol !== "https:") { resolve({ error: "仅支持 http:// 或 https:// 地址" }); return; }
    const data = Buffer.from(typeof body === "string" ? body : JSON.stringify(body || {}), "utf8");
    const mod = u.protocol === "https:" ? https : http;
    let done = false;
    const fin = (r) => { if (!done) { done = true; resolve(r); } };
    const hdrs = {
      "Content-Type": "application/json;charset=utf-8",
      "Content-Length": data.length,
      "User-Agent": u.hostname === "edge.microsoft.com"
        ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        : "ArticleJingdu/Desktop"
    };
    if (extraHeaders && typeof extraHeaders === "object" && !Array.isArray(extraHeaders)) {
      Object.keys(extraHeaders).forEach((k) => {
        const lk = String(k).toLowerCase();
        if (!PROXY_HEADER_ALLOW[lk] || Object.keys(hdrs).some((h) => h.toLowerCase() === lk)) return;
        if (typeof extraHeaders[k] === "string") hdrs[k] = extraHeaders[k];
      });
    }
    let req;
    try {
      req = mod.request({
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || undefined,
        path: (u.pathname || "/") + (u.search || ""),
        method: "POST",
        headers: hdrs,
        timeout: timeoutMs || 15000
      }, (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (c) => { size += c.length; if (size <= 8 * 1024 * 1024) chunks.push(c); });
        res.on("end", () => fin({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", (e) => fin({ error: String((e && e.message) || e) }));
      });
    } catch (e) { resolve({ error: String((e && e.message) || e) }); return; }
    req.on("timeout", () => { try { req.destroy(new Error("请求超时（" + Math.round((timeoutMs || 15000) / 1000) + " 秒）")); } catch (e) { } });
    req.on("error", (e) => fin({ error: String((e && e.message) || e) }));
    try { req.write(data); req.end(); } catch (e) { fin({ error: String((e && e.message) || e) }); }
  });
}

/* ============ 本机 MCP 服务（外部客户端调用与 AI 助手完全相同的工具） ============ */
function buildMcpJson(ip, port, token) {
  return JSON.stringify({
    mcpServers: {
      "article-jingdu": {
        type: "http",
        url: "http://" + ip + ":" + port + "/mcp",
        headers: { Authorization: "Bearer " + token }
      }
    }
  }, null, 2);
}
async function mcpBridgeReady() {
  /* 等页面加载完成且 __artMcpBridge 就绪（最多约 12 秒，覆盖冷启动 / 刷新中） */
  for (let i = 0; i < 60; i++) {
    try {
      if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
        const ok = await win.webContents.executeJavaScript("!!(window.__artMcpBridge&&typeof window.__artMcpBridge.tools==='function')", true);
        if (ok === true) return true;
      }
    } catch (e) { /* 页面加载中 executeJavaScript 可能失败，继续重试 */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}
function initMcp() {
  if (mcpService) return mcpService.start();
  const cfgFile = path.join(app.getPath("userData"), "mcp-config.json");
  mcpService = mcpLib.createMcpService({
    configFile: cfgFile,
    getVersion: () => { try { return app.getVersion(); } catch (e) { return "1.0.0"; } },
    log: (...a) => dbg("mcp", ...a),
    getTools: async () => {
      if (!(await mcpBridgeReady())) throw new Error("应用主窗口尚未就绪，请稍后重试");
      const r = await win.webContents.executeJavaScript("window.__artMcpBridge.tools()", true);
      return Array.isArray(r) ? r : [];
    },
    callTool: async (name, args) => {
      if (!(await mcpBridgeReady())) return { error: "应用主窗口尚未就绪，请稍后重试" };
      const expr = "(async()=>{try{const b=window.__artMcpBridge;if(!b||typeof b.call!=='function')return {error:'页面尚未提供 MCP 工具桥（请刷新或重启应用）'};return await b.call(" +
        JSON.stringify(String(name || "")) + "," + JSON.stringify(args && typeof args === "object" && !Array.isArray(args) ? args : {}) + ");}catch(e){return {error:String(e&&e.message||e)};}})()";
      try {
        const r = await win.webContents.executeJavaScript(expr, true);
        return (r && typeof r === "object") ? r : { result: r === undefined ? null : r };
      } catch (e) {
        return { error: "无法在页面中执行工具：" + String((e && e.message) || e) };
      }
    }
  });
  return mcpService.start().then((st) => {
    dbg("mcp started", st && st.status && (st.status.running ? (st.status.host + ":" + st.status.port) : st.status.error));
    return st;
  }).catch((e) => { dbg("mcp start error", e && e.message ? e.message : String(e)); return null; });
}
function trayCopyMcp() {
  if (!mcpService) return;
  const st = mcpService.getState();
  const cfg = st.config || {};
  try {
    clipboard.writeText(buildMcpJson("127.0.0.1", cfg.port || mcpLib.DEFAULT_PORT, cfg.token || ""));
    try { tray.displayBalloon({ title: APP_TITLE, content: "已复制 MCP JSON（本机 127.0.0.1 地址 + Bearer Token）。局域网 / EasyTier / Tailscale 地址可在「MCP 设置」里切换复制。", iconType: "info" }); } catch (e) { }
  } catch (e) { dbg("trayCopyMcp err", e && e.message); }
}

/* ============ 内置 Web 界面服务（浏览器打开 = 桌面端同一份界面；数据走桌面端主窗口 localStorage；能力走主进程代理） ============ */
async function webKvReady(maxMs) {
  const loops = Math.ceil((maxMs || 8000) / 200);
  for (let i = 0; i < loops; i++) {
    try { if (win && !win.isDestroyed() && !win.webContents.isLoading()) return true; } catch (e) { }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}
async function webReadKv() {
  if (!(await webKvReady(8000))) throw new Error("应用主窗口尚未就绪，请稍后重试");
  const js = `(()=>{const o={};try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.indexOf("art_")===0)o[k]=localStorage.getItem(k);}}catch(e){}return o;})()`;
  const r = await win.webContents.executeJavaScript(js, true);
  return (r && typeof r === "object") ? r : {};
}
async function webSetKv(k, v, del) {
  if (!(await webKvReady(8000))) return { ok: false, error: "应用主窗口尚未就绪" };
  k = String(k);
  /* 升级 / 远程浏览器首次同步保护：拒绝用空值或默认占位配置覆盖桌面端已有的有效 AI 配置 */
  if (k === "art_ai_cfg_v1") {
    let cur = null;
    try {
      cur = await win.webContents.executeJavaScript(`(()=>{try{return JSON.parse(localStorage.getItem("art_ai_cfg_v1")||"null");}catch(e){return null;}})()`, true);
    } catch (e) { cur = null; }
    const hasContent = o => !!(o && typeof o === "object" && (String(o.apiKey || "").trim() || (String(o.model || "").trim() && String(o.baseUrl || "").trim() && String(o.baseUrl || "").trim() !== "https://api.openai.com/v1")));
    let incoming = null;
    try { incoming = JSON.parse(String(v || "{}")); } catch (e) { incoming = null; }
    if (hasContent(cur) && !hasContent(incoming)) return { ok: true, skipped: true, reason: "已保留桌面端有效 AI 配置" };
  }
  const expr = "(()=>{try{const k=" + JSON.stringify(k) + ";" +
    (del ? "localStorage.removeItem(k);" : "localStorage.setItem(k," + JSON.stringify(String(v)) + ");") +
    "try{if(typeof window.__artRemoteSync==='function')window.__artRemoteSync(k);}catch(e){}return {ok:true};}catch(e){return {ok:false,error:String(e&&e.message||e)};}})()";
  try {
    const r = await win.webContents.executeJavaScript(expr, true);
    return (r && typeof r === "object") ? r : { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
async function webClearKv() {
  if (!(await webKvReady(8000))) return { ok: false, error: "应用主窗口尚未就绪" };
  const expr = "(()=>{try{const ks=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.indexOf('art_')===0)ks.push(k);}ks.forEach(k=>localStorage.removeItem(k));try{if(typeof window.__artRemoteSync==='function')window.__artRemoteSync('*');}catch(e){}return {ok:true,removed:ks.length};}catch(e){return {ok:false,error:String(e&&e.message||e)};}})()";
  try {
    const r = await win.webContents.executeJavaScript(expr, true);
    return (r && typeof r === "object") ? r : { ok: true };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
/* 代理白名单：只允许当前「大模型 Base URL」同源地址 + 提醒 Webhook 域名 + 微软免费翻译接口（避免 Web 端口被当成开放代理） */
async function webProxyAllowed(url) {
  let u;
  try { u = new URL(String(url || "")); } catch (e) { return false; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  let info = null;
  try {
    const js = `(()=>{let ai={},rm={};try{ai=JSON.parse(localStorage.getItem("art_ai_cfg_v1")||"{}")||{};}catch(e){}try{rm=JSON.parse(localStorage.getItem("art_reminder_v1")||"{}")||{};}catch(e){}return {ai:String(ai.baseUrl||""),hooks:[String(rm.webhook_wecom||""),String(rm.webhook_feishu||"")]};})()`;
    info = await win.webContents.executeJavaScript(js, true);
  } catch (e) { info = null; }
  const base = String((info && info.ai) || "").trim();
  if (base) {
    try {
      const b = new URL(base);
      if (b.protocol === u.protocol && b.host === u.host) return true;
      if (base.replace(/\/+$/, "").toLowerCase() === String(url).replace(/\/+$/, "").toLowerCase()) return true;
    } catch (e) { }
  }
  const hosts = new Set(["qyapi.weixin.qq.com", "open.feishu.cn", "open.larksuite.com", "edge.microsoft.com"]);
  ((info && info.hooks) || []).forEach((h) => { try { const hu = new URL(String(h)); if (hu.host) hosts.add(hu.host); } catch (e) { } });
  return hosts.has(u.host);
}
function mcpCtl() {
  const na = { available: false, error: "MCP 服务尚未初始化" };
  return {
    state: () => (mcpService ? mcpService.getState() : na),
    update: (p) => (mcpService ? mcpService.updateConfig(p) : { ok: false, error: "MCP 服务尚未初始化" }),
    regen: () => (mcpService ? mcpService.regenerateToken() : { ok: false, error: "MCP 服务尚未初始化" }),
    config: () => (mcpService ? mcpService.getConfig() : null)
  };
}
function initWeb() {
  if (webService) return webService.start();
  const cfgFile = path.join(app.getPath("userData"), "web-config.json");
  webService = webLib.createWebService({
    configFile: cfgFile,
    htmlFile: path.join(__dirname, "app", "index.html"),
    getVersion: () => { try { return app.getVersion(); } catch (e) { return "1.0.0"; } },
    log: (...a) => dbg("web", ...a),
    getKv: webReadKv,
    setKv: webSetKv,
    clearKv: webClearKv,
    proxyAllowed: webProxyAllowed,
    postJson: postJson,
    agent: webagentLib,
    mcp: mcpCtl()
  });
  return webService.start().then((st) => {
    dbg("web started", st && st.status && (st.status.running ? (st.status.host + ":" + st.status.port) : st.status.error));
    return st;
  }).catch((e) => { dbg("web start error", e && e.message ? e.message : String(e)); return null; });
}

/* ============ 全局划词翻译（quicklook.js）：默认 Ctrl+Alt+空格 在任意软件里唤起翻译卡片（Windows 占用 Alt+空格） ============ */
function initQuickLook() {
  quickLook = quicklookLib.createQuickLook({
    appDir: __dirname,
    htmlFile: path.join(__dirname, "app", "index.html"),
    cfgFile: path.join(app.getPath("userData"), "quicklook-config.json"),
    isQuitting: () => isQuitting,
    log: (...a) => dbg("ql", ...a),
    onVocabChanged: () => {
      /* 卡片里加入 / 修改了生词：让主窗口重新读取 localStorage 里的生词，避免主窗口内存里的旧列表把它覆盖掉 */
      try {
        if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
          win.webContents.executeJavaScript("try{window.__artRemoteSync&&window.__artRemoteSync('art_vocab_v1');}catch(e){}", true).catch(() => { });
        }
      } catch (e) { }
    },
    onOpenSettings: (pane) => openSettingsFromMain(pane || "ai"),
    onStateChanged: () => { try { buildTrayMenu(); } catch (e) { } }
  });
  quickLook.bindIpc();
  const ok = quickLook.register();
  const st = quickLook.state();
  dbg("quicklook init", ok, st.activeHotkey, st.triggerMode, "engine=" + st.engine, "hook=" + st.hookStarted, st.hookError, st.migratedFrom, st.error);
  if (st.enabled && st.activeHotkey && (st.fallback || st.migratedFrom)) {
    trayBalloon(APP_TITLE, "全局划词翻译已开启：" + quicklookLib.hotkeyLabel(st.activeHotkey) + "（" + (st.note || "原快捷键不可用，已自动改用备用快捷键") + "；可在「设置 → 全局划词翻译」里修改）");
  } else if (st.enabled && !st.activeHotkey) {
    trayBalloon(APP_TITLE, "全局划词翻译快捷键注册失败：" + (st.error || "可能被其它程序占用") + "；可在「设置 → 全局划词翻译」里换一个快捷键");
  }
  /* 仅自动化测试用（平时不设这些环境变量）：直接打开划词卡片，不走模拟 Ctrl+C */
  if (process.env.ART_TEST_QL_TEXT) setTimeout(() => { try { quickLook.openPopup(process.env.ART_TEST_QL_TEXT); } catch (e) { } }, 1800);
}

function registerIpc() {
  ipcMain.handle("art-post-json", async (e, url, body, headers) => {
    try {
      const r = await postJson(url, body, 25000, headers);
      dbg("art-post-json", String(url || "").slice(0, 80), r && r.status, r && r.error ? r.error : "");
      return r;
    } catch (e) { return { error: String((e && e.message) || e) }; }
  });
  ipcMain.handle("art-web-state", () => {
    if (!webService) return { available: false, error: "Web 界面服务尚未初始化" };
    try { return webService.getState(); } catch (e) { return { available: false, error: String((e && e.message) || e) }; }
  });
  ipcMain.handle("art-web-update", async (e, patch) => {
    if (!webService) return { ok: false, error: "Web 界面服务尚未初始化" };
    try { return await webService.updateConfig(patch && typeof patch === "object" ? patch : {}); }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-mcp-state", () => {
    if (!mcpService) return { available: false, error: "MCP 服务尚未初始化" };
    try { return mcpService.getState(); } catch (e) { return { available: false, error: String((e && e.message) || e) }; }
  });
  ipcMain.handle("art-mcp-update", async (e, patch) => {
    if (!mcpService) return { ok: false, error: "MCP 服务尚未初始化" };
    try { return await mcpService.updateConfig(patch && typeof patch === "object" ? patch : {}); }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-mcp-regen-token", async () => {
    if (!mcpService) return { ok: false, error: "MCP 服务尚未初始化" };
    try { return await mcpService.regenerateToken(); }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-mcp-copy", (e, text) => {
    try { clipboard.writeText(String(text || "")); return { ok: true }; }
    catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  });
  /* Agent 后台联网与本地文档读取 */
  ipcMain.handle("art-http-get", async (e, url, opts) => {
    try { return await webagentLib.httpGet(String(url || ""), opts && typeof opts === "object" ? opts : {}); }
    catch (err) { return { error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-http-post", async (e, url, body, headers, timeout) => {
    try { return await webagentLib.httpPost(String(url || ""), body, headers, timeout); }
    catch (err) { return { error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-browser-fetch", async (e, url, opts) => {
    try { return await webagentLib.browserFetch(String(url || ""), opts && typeof opts === "object" ? opts : {}); }
    catch (err) { return { error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-read-local-file", (e, filePath) => {
    try { return webagentLib.readLocalFile(String(filePath || "")); }
    catch (err) { return { error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("art-pick-file", () => webagentLib.pickFile());
}

/* ============ 应用生命周期 ============ */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  process.on("uncaughtException", (e) => dbg("uncaughtException", e && e.stack ? e.stack : String(e)));
  process.on("unhandledRejection", (e) => dbg("unhandledRejection", e && e.stack ? e.stack : String(e)));
  app.on("child-process-gone", (e, d) => dbg("child-process-gone", d));
  app.on("will-quit", () => { dbg("will-quit"); try { if (mcpService) mcpService.stop(); } catch (e) { } try { if (webService) webService.stop(); } catch (e) { } });
  app.on("second-instance", () => showWin());
  app.on("before-quit", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      requestQuit();
    }
  });
  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    createTray();
    initQuickLook();
    initMcp();
    initWeb();
    app.on("activate", () => showWin());
    /* 仅自动化测试用（平时不设这些环境变量，不影响正常使用） */
    if (process.env.ART_TEST_HIDE_AFTER) setTimeout(() => { try { if (win) win.close(); } catch (e) { } }, Math.max(500, parseInt(process.env.ART_TEST_HIDE_AFTER, 10) || 0));
    if (process.env.ART_TEST_QUIT_AFTER) setTimeout(() => { requestQuit(); }, Math.max(500, parseInt(process.env.ART_TEST_QUIT_AFTER, 10) || 0));
  });
  /* 窗口被隐藏到托盘时不算退出 */
  app.on("window-all-closed", () => { /* 保持托盘常驻，真正退出走托盘菜单 / requestQuit */ });
}
