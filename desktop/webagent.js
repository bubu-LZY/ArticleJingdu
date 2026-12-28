/* 文章精读 · Agent 后台联网与本地文件读取（Electron 主进程）
 *
 * · httpGet / httpPost：Node 原生 HTTP(S) 请求，支持重定向、gzip/deflate/br、超时与体积上限
 * · browserFetch：内置无界面「智能体浏览器」——隐藏 BrowserWindow（show:false，独立 partition，
 *   不弹前台界面、不阻塞用户操作、不加载图片/字体/媒体），拿到 JS 渲染后的完整 HTML
 * · readLocalFile / pickFile：给 read_file 工具读取本机文件（仅桌面端主窗口可用，Web 界面不开放）
 */
"use strict";

const http = require("http");
const https = require("https");
const zlib = require("zlib");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");
const { app, BrowserWindow, session, dialog } = require("electron");

const MAX_RESP = 6 * 1024 * 1024;
const MAX_FILE = 30 * 1024 * 1024;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MIME = {
  ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".csv": "text/csv; charset=utf-8",
  ".json": "application/json", ".log": "text/plain; charset=utf-8", ".xml": "application/xml",
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".tsv": "text/tab-separated-values; charset=utf-8",
  ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"
};

function mimeOf(file) { return MIME[path.extname(String(file || "")).toLowerCase()] || "application/octet-stream"; }

function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let u;
    try { u = new URL(String(url || "")); } catch (e) { return resolve({ error: "地址格式不正确" }); }
    if (u.protocol !== "http:" && u.protocol !== "https:") return resolve({ error: "仅支持 http/https" });
    const mod = u.protocol === "https:" ? https : http;
    const method = String(opts.method || "GET").toUpperCase();
    const body = opts.body == null ? null : (typeof opts.body === "string" ? Buffer.from(opts.body, "utf8") : opts.body);
    const headers = Object.assign({ "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8,*/*;q=0.5" }, opts.headers || {});
    if (body && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) headers["Content-Length"] = body.length;
    if (method === "GET" && !headers["Accept-Encoding"]) headers["Accept-Encoding"] = "gzip, deflate";
    const timeout = Math.max(1000, Math.min(180000, Number(opts.timeout) || 20000));
    let done = false;
    const fin = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    const req = mod.request(u, { method, headers }, (res) => {
      const status = res.statusCode || 0;
      const loc = res.headers && res.headers.location;
      if (status >= 300 && status < 400 && loc && (opts.redirects == null ? 5 : opts.redirects) > 0) {
        res.resume();
        let next;
        try { next = new URL(loc, u).toString(); } catch (e) { return fin({ error: "重定向地址不正确" }); }
        return fin(request(next, Object.assign({}, opts, { redirects: (opts.redirects == null ? 5 : opts.redirects) - 1 })));
      }
      const enc = String((res.headers && res.headers["content-encoding"]) || "").toLowerCase();
      let stream = res;
      if (enc === "gzip") stream = res.pipe(zlib.createGunzip());
      else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
      else if (enc === "br") { try { stream = res.pipe(zlib.createBrotliDecompress()); } catch (e) { } }
      const chunks = [];
      let len = 0;
      stream.on("data", (c) => {
        len += c.length;
        if (len > MAX_RESP) { res.destroy(); return fin({ error: "响应内容超过 6MB 上限", status, url: u.toString() }); }
        chunks.push(c);
      });
      stream.on("end", () => {
        const buf = Buffer.concat(chunks);
        const isText = !/^image\/|application\/octet-stream|application\/pdf|application\/zip/i.test(String((res.headers && res.headers["content-type"]) || ""));
        fin({ ok: status >= 200 && status < 300, status, url: u.toString(),
          contentType: String((res.headers && res.headers["content-type"]) || ""),
          text: isText ? buf.toString("utf8") : "", body: buf.toString("utf8"), bytes: buf.length });
      });
      stream.on("error", (e) => fin({ error: String((e && e.message) || e), status }));
    });
    const timer = setTimeout(() => { try { req.destroy(); } catch (e) { } fin({ error: "请求超时（" + Math.round(timeout / 1000) + " 秒）" }); }, timeout);
    req.on("error", (e) => fin({ error: String((e && e.message) || e) }));
    if (body) req.write(body);
    req.end();
  });
}
function httpGet(url, opts) { return request(url, Object.assign({}, opts || {}, { method: "GET" })); }
function httpPost(url, body, headers, timeout) {
  return request(url, { method: "POST", body, headers: headers || {}, timeout: timeout || 120000 });
}

let blockerReady = false;
function agentSession() {
  const part = "art-webagent";
  let ses = null;
  try { ses = session.fromPartition(part); } catch (e) { ses = session.defaultSession; }
  if (!blockerReady && ses && ses.webRequest) {
    blockerReady = true;
    try {
      ses.webRequest.onBeforeRequest({ urls: ["*://*/*"] }, (details, cb) => {
        const t = String(details.resourceType || "");
        cb({ cancel: t === "image" || t === "font" || t === "media" });
      });
    } catch (e) { }
  }
  return ses;
}
function browserFetch(url, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    const u = String(url || "").trim();
    if (!/^https?:\/\//i.test(u)) return resolve({ error: "仅支持 http/https 地址" });
    if (!app.isReady()) return resolve({ error: "应用尚未就绪，请稍后再试" });
    let win = null, done = false, timer = null, settle = null;
    const finish = (r) => {
      if (done) return; done = true;
      clearTimeout(timer); clearTimeout(settle);
      try { if (win && !win.isDestroyed()) win.destroy(); } catch (e) { }
      resolve(r);
    };
    try {
      const ses = agentSession();
      win = new BrowserWindow({
        show: false, skipTaskbar: true, width: 1280, height: 900,
        webPreferences: {
          partition: ses ? "art-webagent" : undefined,
          nodeIntegration: false, contextIsolation: true, sandbox: true,
          javascript: true, images: false, webSecurity: true
        }
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      const timeout = Math.max(3000, Math.min(60000, Number(opts.timeout) || 22000));
      timer = setTimeout(() => finish({ error: "后台浏览器抓取超时（" + Math.round(timeout / 1000) + " 秒）" }), timeout);
      win.webContents.on("did-finish-load", () => {
        settle = setTimeout(() => {
          if (done) return;
          win.webContents.executeJavaScript("({url:location.href,title:document.title,html:document.documentElement?document.documentElement.outerHTML:''})", true)
            .then((r) => finish({ ok: true, status: 200, url: (r && r.url) || u, title: String((r && r.title) || ""), html: String((r && r.html) || "").slice(0, MAX_RESP) }))
            .catch((e) => finish({ error: "读取渲染结果失败：" + String((e && e.message) || e) }));
        }, Math.max(0, Math.min(5000, Number(opts.wait) || 900)));
      });
      win.webContents.on("did-fail-load", (e, code, desc, validated) => {
        if (!validated) finish({ error: "页面加载失败：" + String(desc || code) });
      });
      win.loadURL(u, { userAgent: UA }).catch((e) => finish({ error: String((e && e.message) || e) }));
    } catch (e) {
      finish({ error: String((e && e.message) || e) });
    }
  });
}
function readLocalFile(filePath) {
  const p = String(filePath || "").trim();
  if (!p) return { error: "文件路径为空" };
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return { error: "不是文件：" + p };
    if (st.size > MAX_FILE) return { error: "路径读取上限 30MB；更大文件请点输入框下方「文件」按钮添加（桌面端支持最高 100MB 预检与逐页解析）" };
    const buf = fs.readFileSync(p);
    const mime = mimeOf(p);
    return { ok: true, name: path.basename(p), size: buf.length, mime,
      dataUrl: "data:" + mime + ";base64," + buf.toString("base64") };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}
async function pickFile() {
  try {
    const r = await dialog.showOpenDialog({ title: "选择要交给 AI 分析的文件", properties: ["openFile", "multiSelections"] });
    if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
    return { ok: true, files: r.filePaths.map(readLocalFile) };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}

module.exports = { request, httpGet, httpPost, browserFetch, readLocalFile, pickFile, mimeOf };
