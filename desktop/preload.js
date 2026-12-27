/* 文章精读 · 点击查词 —— preload：只暴露最小必要的桌面能力给页面
 * · artDesktop.postJson(url, body, headers)：由主进程代发 JSON POST（给复盘提醒的 Webhook、大模型接口代理用，绕开跨域限制）
 * · artDesktop.mcpState() / mcpUpdate(patch) / mcpRegenToken()：本机 MCP 服务状态与设置
 * · artDesktop.webState() / webUpdate(patch)：内置 Web 界面服务（浏览器打开，与桌面端一致）状态与设置
 * · artDesktop.copyText(text)：把文本写入系统剪贴板
 * · artDesktop.qlState() / qlUpdate(patch)：全局划词翻译（Alt+空格）状态与开关
 * · artDesktop.onQlLookup(cb) / qlHide() / qlVocabChanged() / qlOpenSettings(pane)：划词卡片小窗口专用
 * · artDesktop.httpGet / httpPost / browserFetch / readLocalFile / pickFile：Agent 后台联网与本地文档读取
 */
const { contextBridge, ipcRenderer } = require("electron");

/* 划词卡片窗口：主进程可能在页面脚本注册回调之前就把待查文本发过来，先缓存一条 */
let qlCb = null;
let qlPending = null;
let qlModeCb = null;
let qlModePending = null;
ipcRenderer.on("art-ql-lookup", (e, payload) => {
  if (qlCb) { try { qlCb(payload); } catch (err) { } }
  else qlPending = payload;
});
ipcRenderer.on("art-ql-mode", (e, payload) => {
  if (qlModeCb) { try { qlModeCb(payload); } catch (err) { } }
  else qlModePending = payload;
});

contextBridge.exposeInMainWorld("artDesktop", {
  postJson: (url, body, headers) =>
    ipcRenderer.invoke("art-post-json", String(url || ""), typeof body === "string" ? body : JSON.stringify(body || {}),
      (headers && typeof headers === "object" && !Array.isArray(headers)) ? headers : null),
  mcpState: () => ipcRenderer.invoke("art-mcp-state"),
  mcpUpdate: (patch) => ipcRenderer.invoke("art-mcp-update", patch && typeof patch === "object" ? patch : {}),
  mcpRegenToken: () => ipcRenderer.invoke("art-mcp-regen-token"),
  webState: () => ipcRenderer.invoke("art-web-state"),
  webUpdate: (patch) => ipcRenderer.invoke("art-web-update", patch && typeof patch === "object" ? patch : {}),
  copyText: (text) => ipcRenderer.invoke("art-mcp-copy", String(text == null ? "" : text)),
  /* 全局划词翻译 */
  qlState: () => ipcRenderer.invoke("art-ql-state"),
  qlUpdate: (patch) => ipcRenderer.invoke("art-ql-update", patch && typeof patch === "object" ? patch : {}),
  onQlLookup: (cb) => {
    qlCb = typeof cb === "function" ? cb : null;
    if (qlCb && qlPending) { const p = qlPending; qlPending = null; try { qlCb(p); } catch (err) { } }
  },
  qlHide: () => ipcRenderer.send("art-ql-hide"),
  qlExpand: () => ipcRenderer.send("art-ql-expand"),
  qlFit: (h) => ipcRenderer.send("art-ql-fit", Number(h) || 0),
  onQlMode: (cb) => {
    qlModeCb = typeof cb === "function" ? cb : null;
    if (qlModeCb && qlModePending) { const p = qlModePending; qlModePending = null; try { qlModeCb(p); } catch (err) { } }
  },
  qlVocabChanged: () => ipcRenderer.send("art-ql-vocab-changed"),
  qlOpenSettings: (pane) => ipcRenderer.send("art-ql-open-settings", String(pane || "ai")),
  /* Agent 后台联网与本地文档读取 */
  httpGet: (url, opts) => ipcRenderer.invoke("art-http-get", String(url || ""), opts && typeof opts === "object" ? opts : {}),
  httpPost: (url, body, headers, timeout) => ipcRenderer.invoke("art-http-post", String(url || ""), body, headers || null, timeout),
  browserFetch: (url, opts) => ipcRenderer.invoke("art-browser-fetch", String(url || ""), opts && typeof opts === "object" ? opts : {}),
  readLocalFile: (filePath) => ipcRenderer.invoke("art-read-local-file", String(filePath || "")),
  pickFile: () => ipcRenderer.invoke("art-pick-file")
});
