/* 文章精读 · 点击查词 —— preload：只暴露最小必要的桌面能力给页面
 * · artDesktop.postJson(url, body, headers)：由主进程代发 JSON POST（给复盘提醒的 Webhook、大模型接口代理用，绕开跨域限制）
 * · artDesktop.mcpState() / mcpUpdate(patch) / mcpRegenToken()：本机 MCP 服务状态与设置
 * · artDesktop.webState() / webUpdate(patch)：内置 Web 界面服务（浏览器打开，与桌面端一致）状态与设置
 * · artDesktop.copyText(text)：把文本写入系统剪贴板
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("artDesktop", {
  postJson: (url, body, headers) =>
    ipcRenderer.invoke("art-post-json", String(url || ""), typeof body === "string" ? body : JSON.stringify(body || {}),
      (headers && typeof headers === "object" && !Array.isArray(headers)) ? headers : null),
  mcpState: () => ipcRenderer.invoke("art-mcp-state"),
  mcpUpdate: (patch) => ipcRenderer.invoke("art-mcp-update", patch && typeof patch === "object" ? patch : {}),
  mcpRegenToken: () => ipcRenderer.invoke("art-mcp-regen-token"),
  webState: () => ipcRenderer.invoke("art-web-state"),
  webUpdate: (patch) => ipcRenderer.invoke("art-web-update", patch && typeof patch === "object" ? patch : {}),
  copyText: (text) => ipcRenderer.invoke("art-mcp-copy", String(text == null ? "" : text))
});
