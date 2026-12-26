/* 文章精读 · 点击查词 —— 内置 Web 界面服务（浏览器打开，界面 / 数据 / 能力与桌面端完全一致）
 *
 * 设计要点：
 * · 直接在桌面版主进程里起一个 HTTP 服务（默认端口 8791；可与 MCP 端口分开配置），
 *   浏览器打开 http://<本机或局域网/组网 IP>:<端口>/ 得到的就是桌面端同一份 app/index.html。
 * · 页面加载前注入一段很小的预置脚本（shim）：
 *     1) 同步从桌面端主窗口 localStorage 拉取全部 art_* 状态（生词、历史文章、复习进度、AI 设置、聊天记录、提醒设置…）；
 *     2) 之后页面对 localStorage 的每次写入都会写透传到桌面端主窗口（主进程 executeJavaScript），并触发主窗口刷新；
 *     3) 定时轮询桌面端 KV，桌面端的改动也会同步到浏览器页面（单向权威：桌面端主窗口 = 唯一数据源）；
 *     4) 暴露与 Electron preload 完全同名的 window.artDesktop（postJson / mcpState / mcpUpdate / mcpRegenToken / webState / webUpdate / copyText），
 *        请求全部转给桌面端主进程执行 —— 所以 AI 接口调用（绕开浏览器 CORS）、Webhook、MCP 设置等能力与桌面版完全一致。
 * · 鉴权：无登录（与「局域网 / EasyTier / Tailscale 组网即可用」的定位一致）；allowLan=false 时仅监听 127.0.0.1。
 * · /api/proxy/post-json 只代理「当前大模型 Base URL 同源地址 + 提醒 Webhook 域名 + 微软免费翻译接口」，避免被当成开放代理。
 */
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { URL } = require("url");

const APP_NAME = "article-jingdu";
const APP_TITLE = "文章精读 · 点击查词";
const DEFAULT_PORT = 8791;
const MAX_BODY = 4 * 1024 * 1024;
const MAX_PROXY_RESP = 8 * 1024 * 1024;
const KV_RE = /^art_/;

function normalizePort(v) {
  const n = parseInt(v, 10);
  return n >= 1024 && n <= 65535 ? n : DEFAULT_PORT;
}
function loadConfig(file) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch (e) { raw = {}; }
  if (!raw || typeof raw !== "object") raw = {};
  return {
    enabled: raw.enabled !== false,
    allowLan: raw.allowLan !== false,
    port: normalizePort(raw.port)
  };
}
function saveConfig(file, cfg) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ enabled: !!cfg.enabled, allowLan: !!cfg.allowLan, port: cfg.port }, null, 2), "utf8");
    return true;
  } catch (e) { return false; }
}

function classifyIp(ip) {
  const p = String(ip || "").split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return { kind: "other", label: "其他网络接口" };
  if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return { kind: "tailscale", label: "Tailscale 组网" };
  if (p[0] === 10 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)) {
    return { kind: "lan", label: "局域网 / EasyTier 组网" };
  }
  return { kind: "other", label: "其他网络接口" };
}
function listAddresses(port, allowLan) {
  const p = normalizePort(port);
  const out = [{ ip: "127.0.0.1", iface: "本机", kind: "local", label: "本机浏览器", url: `http://127.0.0.1:${p}/`, usable: true }];
  const seen = new Set(["127.0.0.1"]);
  let ifs = {};
  try { ifs = os.networkInterfaces() || {}; } catch (e) { ifs = {}; }
  const rest = [];
  Object.keys(ifs).forEach((name) => {
    (ifs[name] || []).forEach((a) => {
      if (!a) return;
      const fam = a.family;
      if (fam !== "IPv4" && fam !== 4) return;
      if (a.internal) return;
      const ip = String(a.address || "");
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip) || seen.has(ip)) return;
      if (/^169\.254\./.test(ip)) return;
      seen.add(ip);
      const c = classifyIp(ip);
      rest.push({ ip, iface: name, kind: c.kind, label: c.label, url: `http://${ip}:${p}/`, usable: !!allowLan });
    });
  });
  const rank = { tailscale: 0, lan: 1, other: 2 };
  rest.sort((a, b) => (rank[a.kind] - rank[b.kind]) || a.ip.localeCompare(b.ip));
  return out.concat(rest);
}
function normRemote(addr) {
  let a = String(addr || "").trim();
  if (a.startsWith("::ffff:")) a = a.slice(7);
  return a;
}
function isLocalAddr(a) {
  const r = normRemote(a);
  return r === "127.0.0.1" || r === "::1" || /^127\./.test(r);
}

/* 注入到页面 <head> 开头的预置脚本：状态同步 + window.artDesktop 远程桥 */
const SHIM_JS = `
(function(){
  if(location.protocol!=="http:"&&location.protocol!=="https:")return;
  var proto=Storage.prototype, oSet=proto.setItem, oRem=proto.removeItem, oClr=proto.clear;
  var KEYS={}, ready=false;
  /* 1) 页面脚本执行前，同步拉取桌面端共享状态 */
  try{
    var x=new XMLHttpRequest();x.open("GET","/api/kv",false);x.send();
    if(x.status===200){var d=JSON.parse(x.responseText||"{}");var src=(d&&d.kv)||{};Object.keys(src).forEach(function(k){KEYS[k]=src[k];try{oSet.call(localStorage,k,src[k]);}catch(e){}});ready=true;}
  }catch(e){}
  window.__ART_WEB__={host:location.host,remote:true,kvSynced:ready};
  function callSync(k){try{if(typeof window.__artRemoteSync==="function")window.__artRemoteSync(k);}catch(e){}}
  /* 2) localStorage 写透传到桌面端主窗口（按顺序串行，失败忽略） */
  var q=Promise.resolve();
  function push(k,v,del){
    if(k!=="*"&&!/^art_/.test(k))return;
    if(k==="*")KEYS={};else if(del)delete KEYS[k];else KEYS[k]=v;
    q=q.then(function(){
      return fetch("/api/kv",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({k:k,v:v==null?"":String(v),del:!!del})}).catch(function(){});
    });
  }
  proto.setItem=function(k,v){oSet.call(this,k,v);if(this===window.localStorage&&/^art_/.test(String(k)))push(String(k),String(v),false);};
  proto.removeItem=function(k){oRem.call(this,k);if(this===window.localStorage&&/^art_/.test(String(k)))push(String(k),"",true);};
  proto.clear=function(){oClr.call(this);if(this===window.localStorage){push("*","",false);callSync("*");}};
  /* 3) 轮询桌面端 KV：桌面端的改动同步到浏览器页面（只覆盖本页未改动的键） */
  var polling=false;
  function poll(){
    if(polling||document.hidden)return;polling=true;
    fetch("/api/kv",{cache:"no-store"}).then(function(r){return r.ok?r.json():null;}).then(function(d){
      polling=false;if(!d||!d.kv)return;
      var src=d.kv,changed=[];
      Object.keys(src).forEach(function(k){
        if(!/^art_/.test(k))return;
        if(!(k in KEYS)){KEYS[k]=src[k];try{oSet.call(localStorage,k,src[k]);}catch(e){}changed.push(k);return;}
        if(src[k]!==KEYS[k]){
          var now=null;try{now=localStorage.getItem(k);}catch(e){}
          if(now===KEYS[k]){KEYS[k]=src[k];try{oSet.call(localStorage,k,src[k]);}catch(e){}changed.push(k);}
        }
      });
      Object.keys(KEYS).forEach(function(k){
        if(!(k in src)){
          var now=null;try{now=localStorage.getItem(k);}catch(e){}
          if(now===KEYS[k]){delete KEYS[k];try{oRem.call(localStorage,k);}catch(e){}changed.push(k);}
        }
      });
      changed.forEach(function(k){callSync(k);});
      if(changed.length&&window.__ART_WEB__)window.__ART_WEB__.lastSync=Date.now();
    }).catch(function(){polling=false;});
  }
  try{setInterval(poll,4000);window.addEventListener("focus",poll);}catch(e){}
  /* 4) 与桌面端 preload 同名同语义的 window.artDesktop（全部转给桌面端主进程执行） */
  function jpost(p,b){return fetch(p,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})}).then(function(r){return r.json();});}
  function jget(p){return fetch(p,{cache:"no-store"}).then(function(r){return r.json();});}
  window.artDesktop={
    postJson:function(url,body,headers){
      return jpost("/api/proxy/post-json",{url:String(url||""),body:typeof body==="string"?body:JSON.stringify(body||{}),headers:headers||null})
        .then(function(r){return r&&r.error?{error:r.error}:{status:r&&r.status,body:r&&r.body};})
        .catch(function(e){return {error:String(e&&e.message||e)};});
    },
    mcpState:function(){return jget("/api/mcp/state").catch(function(e){return {available:false,error:String(e&&e.message||e)};});},
    mcpUpdate:function(patch){return jpost("/api/mcp/update",patch).catch(function(e){return {ok:false,error:String(e&&e.message||e)};});},
    mcpRegenToken:function(){return jpost("/api/mcp/regen",{}).catch(function(e){return {ok:false,error:String(e&&e.message||e)};});},
    webState:function(){return jget("/api/web/state").catch(function(e){return {available:false,error:String(e&&e.message||e)};});},
    webUpdate:function(patch){return jpost("/api/web/update",patch).catch(function(e){return {ok:false,error:String(e&&e.message||e)};});},
    copyText:function(text){
      var txt=String(text==null?"":text);
      try{
        if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).catch(function(){});}
        else{var ta=document.createElement("textarea");ta.value=txt;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();try{document.execCommand("copy");}catch(e){}ta.remove();}
      }catch(e){}
      return Promise.resolve({ok:true});
    },
    httpGet:function(url,opts){return jpost("/api/proxy/http-get",{url:String(url||""),opts:opts||{}}).catch(function(e){return {error:String(e&&e.message||e)};});},
    httpPost:function(url,body,headers,timeout){return jpost("/api/proxy/http-post",{url:String(url||""),body:body,headers:headers||null,timeout:timeout}).catch(function(e){return {error:String(e&&e.message||e)};});},
    browserFetch:function(url,opts){return jpost("/api/proxy/browser-fetch",{url:String(url||""),opts:opts||{}}).catch(function(e){return {error:String(e&&e.message||e)};});}
  };
})();
`;

function injectShim(html) {
  const tag = "<script id=\"artWebShim\">" + SHIM_JS + "<\/script>";
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + tag);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => m + "<head>" + tag + "</head>");
  return tag + html;
}

function createWebService(opts) {
  opts = opts || {};
  const configFile = opts.configFile || path.join(os.tmpdir(), "article-jingdu-web-config.json");
  const htmlFile = opts.htmlFile || path.join(__dirname, "app", "index.html");
  const getVersion = typeof opts.getVersion === "function" ? opts.getVersion : () => "1.0.0";
  const getKv = typeof opts.getKv === "function" ? opts.getKv : async () => ({});
  const setKv = typeof opts.setKv === "function" ? opts.setKv : async () => ({ ok: false, error: "未接入状态写入" });
  const proxyAllowed = typeof opts.proxyAllowed === "function" ? opts.proxyAllowed : async () => false;
  const postJsonFn = typeof opts.postJson === "function" ? opts.postJson : null;
  const agent = opts.agent || null;
  const mcpCtl = opts.mcp || null;
  const log = typeof opts.log === "function" ? opts.log : () => {};

  let cfg = loadConfig(configFile);
  saveConfig(configFile, cfg);

  let server = null, sockets = new Set();
  let listenHost = "", listenPort = 0, startedAt = 0, listenErr = "";
  const stats = { requests: 0, kvReads: 0, kvWrites: 0, proxies: 0, lastProxyErr: "" };
  let chain = Promise.resolve();
  const enqueue = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => { }); return p; };

  /* 读取并注入 shim 的 HTML；文件变化时自动刷新缓存 */
  let htmlCache = "", htmlMtime = 0;
  function pageHtml() {
    let st = null;
    try { st = fs.statSync(htmlFile); } catch (e) { st = null; }
    if (st && (st.mtimeMs !== htmlMtime || !htmlCache)) {
      htmlCache = injectShim(fs.readFileSync(htmlFile, "utf8"));
      htmlMtime = st.mtimeMs;
    }
    return htmlCache;
  }

  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0, done = false;
      const lim = max || MAX_BODY;
      const fail = (e) => { if (!done) { done = true; reject(e); } };
      req.on("data", (c) => {
        if (done) return;
        size += c.length;
        if (size > lim) { fail(Object.assign(new Error("请求体过大"), { code: "TOO_LARGE" })); try { req.destroy(); } catch (e) { } return; }
        chunks.push(c);
      });
      req.on("end", () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString("utf8")); } });
      req.on("error", fail);
      req.on("aborted", () => fail(new Error("请求已中断")));
    });
  }
  async function readJson(req, max) {
    const raw = await readBody(req, max);
    if (!raw) return {};
    try { const o = JSON.parse(raw); return (o && typeof o === "object") ? o : {}; } catch (e) { throw Object.assign(new Error("请求体不是合法 JSON"), { code: "BAD_JSON" }); }
  }

  async function proxyPostJson(body) {
    const target = String(body.url || "").trim();
    if (!/^https?:\/\//i.test(target)) return { error: "仅支持 http:// 或 https:// 地址" };
    let ok = false;
    try { ok = !!(await proxyAllowed(target)); } catch (e) { ok = false; }
    if (!ok) return { error: "该地址不在允许列表：只允许代理当前「大模型 Base URL」同源地址与提醒 Webhook 地址" };
    if (!postJsonFn) return { error: "主进程未提供网络代理" };
    const payload = typeof body.body === "string" ? body.body : JSON.stringify(body.body == null ? {} : body.body);
    const hdr = (body.headers && typeof body.headers === "object" && !Array.isArray(body.headers)) ? body.headers : {};
    stats.proxies++;
    try {
      const r = await postJsonFn(target, payload, 120000, hdr);
      if (r && r.error) stats.lastProxyErr = String(r.error).slice(0, 160);
      return r || { error: "代理请求失败" };
    } catch (e) {
      const em = String((e && e.message) || e);
      stats.lastProxyErr = em.slice(0, 160);
      return { error: em };
    }
  }

  function onRequest(req, res) {
    let pathname = "/";
    try { pathname = new URL(req.url || "/", "http://localhost").pathname || "/"; } catch (e) { pathname = "/"; }
    const method = String(req.method || "GET").toUpperCase();
    const remote = normRemote(req.socket && req.socket.remoteAddress);
    const local = isLocalAddr(remote);
    const send = (status, bodyBuf, headers) => {
      const h = Object.assign({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": bodyBuf ? bodyBuf.length : 0
      }, headers || {});
      try { res.writeHead(status, h); } catch (e) { return; }
      try { if (method === "HEAD" || !bodyBuf) res.end(); else res.end(bodyBuf); } catch (e) { }
    };
    const sendJson = (status, obj, headers) => {
      send(status, Buffer.from(JSON.stringify(obj), "utf8"), Object.assign({ "Content-Type": "application/json; charset=utf-8" }, headers || {}));
    };
    const sendHtml = (status, html) => {
      send(status, Buffer.from(String(html), "utf8"), { "Content-Type": "text/html; charset=utf-8" });
    };

    if (!local && !cfg.allowLan) {
      sendJson(403, { ok: false, error: "network_disabled", message: "当前未允许局域网 / 组网访问：请在运行本应用的电脑上打开「本机 MCP 服务 → Web 界面」勾选「允许局域网与 EasyTier / Tailscale 组网访问」并保存" });
      return;
    }
    stats.requests++;

    if (pathname === "/favicon.ico") { send(204, null, {}); return; }
    if (method === "OPTIONS") { send(204, null, { Allow: "GET, POST, HEAD, OPTIONS" }); return; }

    const isApi = pathname.startsWith("/api/");
    const disabledReply = () => {
      if (isApi) sendJson(403, { ok: false, error: "web_disabled", message: "Web 界面服务已在桌面端「MCP 设置 → Web 界面」中关闭，请启用后再试" });
      else sendHtml(403, "<!doctype html><meta charset=\"utf-8\"><title>Web 界面服务已停用</title><body style=\"font-family:system-ui,sans-serif;padding:40px;line-height:1.8\"><h2>Web 界面服务已停用</h2><p>请在运行本应用的电脑上打开「本机 MCP 服务 → Web 界面」，勾选「启用 Web 界面服务」并保存后再刷新本页。</p></body>");
    };

    /* ---- 页面：与桌面端同一份 app/index.html（已注入状态同步 + 远程桥 shim） ---- */
    if ((pathname === "/" || pathname === "/index.html") && (method === "GET" || method === "HEAD")) {
      if (!cfg.enabled) { disabledReply(); return; }
      let html = "";
      try { html = pageHtml(); } catch (e) {
        sendHtml(500, "<!doctype html><meta charset=\"utf-8\"><body style=\"font-family:system-ui,sans-serif;padding:40px\"><h2>页面文件读取失败</h2><p>" + String((e && e.message) || e).replace(/[<>&]/g, "") + "</p></body>");
        return;
      }
      sendHtml(200, html);
      return;
    }

    if (!isApi) { sendJson(404, { ok: false, error: "not_found", message: "未知路径；界面入口为 / ，MCP 端点为 MCP 服务端口（默认 8790）的 /mcp" }); return; }

    if (pathname === "/api/health" && (method === "GET" || method === "HEAD")) {
      sendJson(200, {
        ok: true, app: APP_NAME, title: APP_TITLE, version: String(getVersion() || ""),
        web: {
          enabled: !!cfg.enabled, allow_lan: !!cfg.allowLan, running: !!(server && server.listening),
          host: listenHost, port: listenPort,
          ui: "http://" + (local ? "127.0.0.1" : remote) + ":" + cfg.port + "/",
          shared_state: "desktop-main-window localStorage (art_*)"
        }
      });
      return;
    }

    if (!cfg.enabled) { disabledReply(); return; }

    /* ---- 共享状态（桌面端主窗口 localStorage 的 art_* 键） ---- */
    if (pathname === "/api/kv" && method === "GET") {
      stats.kvReads++;
      Promise.resolve().then(() => getKv()).then((kv) => {
        sendJson(200, { ok: true, kv: (kv && typeof kv === "object") ? kv : {} });
      }).catch((e) => sendJson(503, { ok: false, error: String((e && e.message) || e) }));
      return;
    }
    if (pathname === "/api/kv" && method === "POST") {
      readJson(req, MAX_BODY).then(async (b) => {
        const k = String(b.k || "");
        if (k === "*") {
          /* 页面 localStorage.clear()：只清空 art_* 键 */
          try { const r = (typeof opts.clearKv === "function") ? await opts.clearKv() : { ok: true }; stats.kvWrites++; sendJson(200, Object.assign({ ok: true }, r || {})); }
          catch (e) { sendJson(500, { ok: false, error: String((e && e.message) || e) }); }
          return;
        }
        if (!KV_RE.test(k)) { sendJson(400, { ok: false, error: "只同步 art_ 开头的键" }); return; }
        stats.kvWrites++;
        const r = await setKv(k, b.del ? "" : String(b.v == null ? "" : b.v), !!b.del);
        if (r && r.ok === false) { sendJson(500, { ok: false, error: String(r.error || "写入失败") }); return; }
        sendJson(200, { ok: true });
      }).catch((e) => {
        if (e && e.code === "TOO_LARGE") sendJson(413, { ok: false, error: "请求体过大" });
        else if (e && e.code === "BAD_JSON") sendJson(400, { ok: false, error: "请求体不是合法 JSON" });
        else sendJson(500, { ok: false, error: String((e && e.message) || e) });
      });
      return;
    }

    /* ---- 主进程网络代理（AI 接口 / Webhook；仅允许当前配置的大模型与 Webhook 地址） ---- */
    if (pathname === "/api/proxy/post-json" && method === "POST") {
      readJson(req, MAX_BODY).then((b) => proxyPostJson(b)).then((r) => sendJson(200, r))
        .catch((e) => sendJson(400, { error: String((e && e.message) || e) }));
      return;
    }
    /* ---- Agent 后台联网代理（远程 Web 界面复用桌面端隐藏浏览器与 HTTP 能力） ---- */
    if ((pathname === "/api/proxy/http-get" || pathname === "/api/proxy/http-post" || pathname === "/api/proxy/browser-fetch") && method === "POST") {
      readJson(req, MAX_BODY).then((b) => {
        if (!agent) return { error: "主进程未提供 Agent 联网能力" };
        const u = String(b.url || "");
        if (!/^https?:\/\//i.test(u)) return { error: "仅支持 http/https 地址" };
        if (pathname === "/api/proxy/http-get") return agent.httpGet(u, b.opts || {});
        if (pathname === "/api/proxy/http-post") return agent.httpPost(u, b.body, b.headers || null, b.timeout);
        return agent.browserFetch(u, b.opts || {});
      }).then((r) => sendJson(200, r))
        .catch((e) => sendJson(400, { error: String((e && e.message) || e) }));
      return;
    }

    /* ---- Web 服务自身状态 / 配置（远程页面也能看到并调整，与桌面端一致） ---- */
    if (pathname === "/api/web/state" && method === "GET") { sendJson(200, getState()); return; }
    if (pathname === "/api/web/update" && method === "POST") {
      readJson(req, 16384).then((p) => updateConfig(p)).then((r) => sendJson(200, r))
        .catch((e) => sendJson(400, { ok: false, error: String((e && e.message) || e) }));
      return;
    }

    /* ---- MCP 服务状态 / 配置转发（远程页面的「本机 MCP 服务」弹窗与桌面版一致可用） ---- */
    if (pathname === "/api/mcp/state" && method === "GET") {
      if (!mcpCtl) { sendJson(200, { available: false, error: "MCP 服务尚未初始化" }); return; }
      Promise.resolve().then(() => mcpCtl.state()).then((s) => sendJson(200, s)).catch((e) => sendJson(200, { available: false, error: String((e && e.message) || e) }));
      return;
    }
    if (pathname === "/api/mcp/update" && method === "POST") {
      readJson(req, 16384).then((p) => {
        if (!mcpCtl) return { ok: false, error: "MCP 服务尚未初始化" };
        return mcpCtl.update(p);
      }).then((r) => sendJson(200, r)).catch((e) => sendJson(200, { ok: false, error: String((e && e.message) || e) }));
      return;
    }
    if (pathname === "/api/mcp/regen" && method === "POST") {
      if (!mcpCtl) { sendJson(200, { ok: false, error: "MCP 服务尚未初始化" }); return; }
      Promise.resolve().then(() => mcpCtl.regen()).then((r) => sendJson(200, r)).catch((e) => sendJson(200, { ok: false, error: String((e && e.message) || e) }));
      return;
    }

    sendJson(404, { ok: false, error: "not_found", message: "未知接口：" + pathname });
  }

  function startServer(host, port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer(onRequest);
      srv.requestTimeout = 240000;
      srv.headersTimeout = 30000;
      srv.keepAliveTimeout = 65000;
      srv.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
      const onErr = (e) => { srv.removeListener("listening", onOk); reject(e); };
      const onOk = () => { srv.removeListener("error", onErr); server = srv; listenHost = host; listenPort = port; startedAt = Date.now(); listenErr = ""; resolve(); };
      srv.once("error", onErr);
      srv.once("listening", onOk);
      try { srv.listen(port, host); } catch (e) { srv.removeListener("error", onErr); reject(e); }
    });
  }
  function closeServer() {
    const srv = server;
    server = null; listenHost = ""; listenPort = 0;
    if (!srv) return Promise.resolve();
    /* srv.close() 立即停止接受新连接；已建立的连接保留一小段时间再销毁，
       这样正在写响应的请求（例如远程页面调 /api/web/update 改端口 / 切组网）能先把响应发完 */
    try { srv.close(); } catch (e) { }
    const old = Array.from(sockets);
    setTimeout(() => {
      for (const s of old) { try { s.destroy(); } catch (e) { } try { sockets.delete(s); } catch (e) { } }
    }, 600);
    return Promise.resolve();
  }
  async function apply() {
    const host = cfg.allowLan ? "0.0.0.0" : "127.0.0.1";
    const port = cfg.port;
    if (server && listenHost === host && listenPort === port) return;
    await closeServer();
    try {
      await startServer(host, port);
      log("web listening", host + ":" + port);
    } catch (e) {
      const code = e && e.code;
      listenErr = code === "EADDRINUSE" ? `端口 ${port} 已被其他程序占用（也可能与 MCP 端口相同），请在「MCP 设置 → Web 界面」里换一个端口`
        : code === "EACCES" ? `没有权限监听端口 ${port}，请换一个大于 1024 的端口`
          : String((e && e.message) || e);
      server = null; listenHost = ""; listenPort = 0;
      log("web listen failed", listenErr);
    }
  }

  function getState() {
    return {
      available: true,
      config: { enabled: !!cfg.enabled, allowLan: !!cfg.allowLan, port: cfg.port },
      status: {
        running: !!(server && server.listening),
        host: listenHost, port: listenPort,
        error: listenErr, startedAt: startedAt,
        requests: stats.requests, kvReads: stats.kvReads, kvWrites: stats.kvWrites,
        proxies: stats.proxies, lastProxyErr: stats.lastProxyErr
      },
      addresses: listAddresses(cfg.port, cfg.allowLan),
      configFile: configFile
    };
  }

  function start() { return enqueue(async () => { await apply(); return getState(); }); }
  function stop() { return enqueue(async () => { await closeServer(); }); }
  function updateConfig(patch) {
    return enqueue(async () => {
      patch = patch && typeof patch === "object" ? patch : {};
      if (patch.port !== undefined) {
        const p = parseInt(patch.port, 10);
        if (!(p >= 1024 && p <= 65535)) return Object.assign({ ok: false, error: "Web 端口需为 1024–65535 之间的整数" }, getState());
        const mcpCfg = opts.mcp && typeof opts.mcp.config === "function" ? opts.mcp.config() : null;
        if (mcpCfg && mcpCfg.port && p === mcpCfg.port) return Object.assign({ ok: false, error: "Web 端口不能与 MCP 端口相同（当前 MCP 端口为 " + mcpCfg.port + "）" }, getState());
        cfg.port = p;
      }
      if (patch.enabled !== undefined) cfg.enabled = !!patch.enabled;
      if (patch.allowLan !== undefined) cfg.allowLan = !!patch.allowLan;
      if (!saveConfig(configFile, cfg)) log("web save config failed", configFile);
      await apply();
      return Object.assign({ ok: true }, getState());
    });
  }

  return { start, stop, getState, updateConfig, getConfig: () => Object.assign({}, cfg), getAddresses: () => listAddresses(cfg.port, cfg.allowLan) };
}

module.exports = { createWebService, loadConfig, saveConfig, listAddresses, classifyIp, normalizePort, injectShim, APP_NAME, APP_TITLE, DEFAULT_PORT, SHIM_JS };
