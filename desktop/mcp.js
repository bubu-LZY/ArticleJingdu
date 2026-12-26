/* 文章精读 · 点击查词 —— 本机 MCP 服务（Streamable HTTP · 无状态 JSON 响应 · Bearer Token）
 *
 * 设计要点（与外部参考的组网方案一致，但工具全部复用本应用 AI 助手的同一套）：
 * · 协议：JSON-RPC 2.0 over HTTP POST <地址>/mcp；支持 initialize / ping / tools/list / tools/call /
 *   resources/list / resources/read / prompts/list / prompts/get；通知类请求返回 202；GET /mcp 返回 405。
 * · 工具：tools/list 与 tools/call 通过 getTools / callTool 回调转发给渲染进程里的
 *   window.__artMcpBridge（其内部就是 AI_TOOLS + 整机智能体入口 agent_chat 与 runAiTool），
 *   与本机右侧 AI 助手调用的接口完全一致；agent_chat 可由 agentEnabled 单独开关。
 * · 监听：allowLan=true 时监听 0.0.0.0（局域网 + EasyTier / Tailscale 组网均可访问）；
 *         allowLan=false 时仅监听 127.0.0.1。enabled=false 时仍可监听但业务请求返回 403 mcp_disabled。
 * · 鉴权：Authorization: Bearer <token>（token 首次运行自动生成，保存在数据目录 mcp-config.json）。
 * · 网络门禁：非回环地址访问且未开启 allowLan 时返回 403 network_disabled（绑定回环时远程也连不上，双保险）。
 */
"use strict";

const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const APP_NAME = "article-jingdu";
const APP_TITLE = "文章精读 · 点击查词";
const SERVER_NAME = "article-jingdu";
const DEFAULT_PORT = 8790;
const MAX_BODY = 8 * 1024 * 1024;
const TOOL_TIMEOUT_MS = 180000;
const AGENT_TIMEOUT_MS = 300000;
const AGENT_TOOL = "agent_chat";
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL = "2025-06-18";
const READONLY_TOOLS = new Set([
  "get_app_state", "list_vocab", "get_article", "search_article", "find_collocations",
  "get_review_plan", "get_reminder", "translate_text", "analyze_sentence",
  "read_file", "web_search", "web_open"
]);
const RESOURCES = [
  { uri: "app://state", name: "应用实时状态", description: "日期、文章、生词统计、翻译源、提醒与 AI 配置摘要", tool: "get_app_state", args: {} },
  { uri: "article://current", name: "当前文章", description: "当前文章标题、句子列表与已有中文译文（单次最多 40 句，需要更多请用 get_article 的 from/to 参数）", tool: "get_article", args: { with_zh: true } },
  { uri: "vocab://active", name: "生词积累（进行中）", description: "进行中的生词列表（含释义、例句与独立保存的原文）", tool: "list_vocab", args: { filter: "active", limit: 80 } },
  { uri: "review://today", name: "今日复习计划", description: "今天及之前待复习词条与未来排期", tool: "get_review_plan", args: { days: 7 } }
];
const PROMPTS = [
  {
    name: "article_deep_read",
    description: "读取当前文章并做精读：固定搭配、值得积累的短语与语法亮点",
    arguments: [],
    text: "请先调用 get_article 读取当前文章，再挑出高频固定搭配、值得积累的短语 / 句型与语法亮点，用简洁中文分点说明并给出原文依据。不要直接加入生词，先问我需要加入哪些以及「会看 / 会写」。"
  },
  {
    name: "today_review",
    description: "汇总今天及逾期要复习的单词，给出复习建议",
    arguments: [],
    text: "请调用 get_review_plan 与 list_vocab，用简洁中文汇总今天与逾期要复习的词条数量、易错项，并给出复习顺序建议；不要擅自修改复习状态。"
  },
  {
    name: "agent_research",
    description: "让本机智能体联网调研一个主题，并与当前文章关联",
    needsAgent: true,
    arguments: [{ name: "topic", description: "调研主题或问题", required: true }],
    text: (a) => "请调用 agent_chat 完成以下调研任务，并给出来源链接：「" + String(a && a.topic || "").trim() + "」。若当前文章有相关内容，请一并指出关联。"
  }
];
const INSTRUCTIONS = (
  "「文章精读 · 点击查词」是一个本机英语精读与生词复习工具：主界面有英文文章（句子可带中文译文）与长期保存的「生词积累」" +
  "（会看 rec / 会写 write 两类，加入当天为首次学习，之后按 D+1 / D+3 / D+7 / D+14 四轮复习，四轮达标移入已完成）。" +
  "本 MCP 暴露的工具与本机右侧 AI 助手的智能体工具完全一致，并额外提供整机智能体入口 agent_chat：" +
  "get_app_state / list_vocab / add_vocab / update_vocab / add_examples / fill_vocab_examples / get_article / search_article / " +
  "set_article_text / translate_article / translate_text / get_review_plan / update_review / get_reminder / set_reminder / test_webhook / " +
  "analyze_sentence / find_collocations / ocr_image / open_vocab_panel / read_file / web_search / web_open / agent_chat。" +
  "【何时用 agent_chat】需要多步推理、阅读本机文档（PDF / 表格 / Word / TXT / 图片）、联网搜索并抓取网页正文、扫描件 OCR，" +
  "或一次性完成「查背景 → 总结 → 加生词 / 改文章」等复合任务时，优先把完整任务交给 agent_chat（参数 task），它会在本机自主多轮调用全部工具，返回 answer 与 steps 执行轨迹；" +
  "简单的单步读写直接用上面的原子工具即可。agent_chat 未出现在 tools/list 时表示本机已关闭外部智能体调用。" +
  "【文档与联网】read_file 支持 path（本机绝对路径）、url（网页）与 text（内联文本），可解析 PDF / Word / Excel / CSV / PPT / TXT / 图片（必要时走视觉模型或本地 OCR）；" +
  "web_search 搜索资料，web_open 用后台无界面浏览器读取正文。所有操作结果实时同步到本机界面与 Web 界面。" +
  "操作前先用 get_app_state / list_vocab / get_article 了解现状，不要凭空编造文章里没有的句子；" +
  "用户提到「这句话 / 这个单词」时需要原文就调用 get_article / search_article 读取。加入生词前先确认「会看 / 会写」：" +
  "用户没有说明时先询问，不要直接调用 add_vocab；用户明确说了（会写 / 默写 / 拼写 → write；会看 / 认识即可 / 看懂 → rec）就按对应分类写入。" +
  "一次调用可以混合两类：items 里每条带 tag=rec|write；lines 每行前加 [会看]/[会写] 前缀（未加的行用外层 tag，缺省 rec）。" +
  "加入生词必须同时带中文译文 mean 与例句 ex：原句由程序独立保存到词条的 ctxEn / ctxZh（不再定位到文章位置），ex 只写 AI 编写的 1~2 条例句并翻译；" +
  "工具返回 missingEx / missingMean 时立刻用 update_vocab / add_examples 补写（或补进 add_vocab）。" +
  "复习操作：update_review 的 action=postpone（head 传「*」表示今天及之前所有未完成词条）/ done / error / clear_error。" +
  "工具返回 error 时如实告诉用户原因和下一步建议，不要假装成功。日期使用 YYYY-MM-DD。"
);

function genToken() {
  return "ajm_" + crypto.randomBytes(24).toString("base64url");
}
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
    agentEnabled: raw.agentEnabled !== false,
    port: normalizePort(raw.port),
    token: (typeof raw.token === "string" && raw.token.trim().length >= 16) ? raw.token.trim() : genToken()
  };
}
function saveConfig(file, cfg) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      enabled: !!cfg.enabled, allowLan: !!cfg.allowLan, agentEnabled: !!cfg.agentEnabled,
      port: cfg.port, token: cfg.token
    }, null, 2), "utf8");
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
  const out = [{ ip: "127.0.0.1", iface: "本机", kind: "local", label: "本机", url: `http://127.0.0.1:${p}/mcp`, usable: true }];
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
      if (/^169\.254\./.test(ip)) return; /* 链路本地地址，组网几乎用不到 */
      seen.add(ip);
      const c = classifyIp(ip);
      rest.push({ ip, iface: name, kind: c.kind, label: c.label, url: `http://${ip}:${p}/mcp`, usable: !!allowLan });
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

function rpcOk(id, result) {
  return { jsonrpc: "2.0", id: id === undefined ? null : id, result };
}
function rpcErr(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id === undefined ? null : id, error: err };
}

function toMcpTool(t) {
  if (!t || typeof t !== "object") return null;
  const f = (t.function && typeof t.function === "object") ? t.function : null;
  const name = String((f && f.name) || t.name || "").trim();
  if (!name) return null;
  const description = String((f && f.description) || t.description || "");
  const inputSchema = (f && f.parameters) || t.inputSchema || t.parameters || { type: "object", properties: {} };
  const tool = { name, description, inputSchema };
  if (READONLY_TOOLS.has(name)) tool.annotations = { readOnlyHint: true };
  return tool;
}

function createMcpService(opts) {
  opts = opts || {};
  const configFile = opts.configFile || path.join(os.tmpdir(), "article-jingdu-mcp-config.json");
  const getVersion = typeof opts.getVersion === "function" ? opts.getVersion : () => "1.0.0";
  const getToolsProvider = typeof opts.getTools === "function" ? opts.getTools : async () => [];
  const callToolProvider = typeof opts.callTool === "function" ? opts.callTool : async () => ({ error: "未接入工具执行器" });
  const log = typeof opts.log === "function" ? opts.log : () => {};
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : TOOL_TIMEOUT_MS;

  let cfg = loadConfig(configFile);
  saveConfig(configFile, cfg);

  let server = null;
  let sockets = new Set();
  let listenHost = "";
  let listenPort = 0;
  let startedAt = 0;
  let listenErr = "";
  let toolCache = [];
  const stats = { requests: 0, toolCalls: 0, lastTool: "", lastCallAt: 0, lastCallError: "" };
  let chain = Promise.resolve();
  const enqueue = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => { }); return p; };

  function checkAuth(req) {
    const h = String((req.headers && req.headers.authorization) || "").trim();
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m) return false;
    const a = Buffer.from(m[1].trim(), "utf8");
    const b = Buffer.from(cfg.token, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function visibleTools(list) {
    return list.filter((t) => cfg.agentEnabled !== false || t.name !== AGENT_TOOL);
  }
  async function freshTools() {
    try {
      const list = await getToolsProvider();
      if (Array.isArray(list) && list.length) {
        const mapped = visibleTools(list.map(toMcpTool).filter(Boolean));
        if (mapped.length) { toolCache = mapped; return mapped; }
      }
    } catch (e) { log("mcp getTools error", e && e.message ? e.message : String(e)); }
    if (toolCache.length) return visibleTools(toolCache);
    throw new Error("暂时无法读取工具清单（应用主窗口可能尚未就绪，请稍后重试）");
  }

  function withTimeout(p, ms, label) {
    let timer = null;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error((label || "工具执行") + "超时（" + Math.round(ms / 1000) + " 秒）")), ms); });
    return Promise.race([p, t]).finally(() => { if (timer) clearTimeout(timer); });
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      const id = (msg && typeof msg === "object" && !Array.isArray(msg) && msg.id !== undefined) ? msg.id : null;
      return rpcErr(id, -32600, "Invalid Request");
    }
    const id = msg.id;
    const isNotif = !("id" in msg);
    const method = msg.method;
    const params = msg.params;
    if (params !== undefined && params !== null && (typeof params !== "object" || Array.isArray(params))) {
      return isNotif ? null : rpcErr(id, -32602, "Invalid params");
    }
    if (isNotif || method === "notifications/initialized" || method === "notifications/cancelled") return null;
    if (method === "initialize") {
      const p = (params && typeof params === "object" && !Array.isArray(params)) ? params : {};
      const requested = p.protocolVersion;
      const version = SUPPORTED_PROTOCOLS.indexOf(requested) >= 0 ? requested : LATEST_PROTOCOL;
      return rpcOk(id, {
        protocolVersion: version,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
          prompts: { listChanged: false }
        },
        serverInfo: { name: SERVER_NAME, title: APP_TITLE, version: String(getVersion() || "1.0.0") },
        instructions: INSTRUCTIONS
      });
    }
    if (method === "ping") return rpcOk(id, {});
    if (method === "tools/list") {
      try {
        const tools = await freshTools();
        return rpcOk(id, { tools });
      } catch (e) {
        return rpcErr(id, -32603, "Internal error", { message: String(e && e.message || e) });
      }
    }
    if (method === "tools/call") {
      if (!params || typeof params !== "object" || Array.isArray(params) || typeof params.name !== "string" || !params.name.trim()) {
        return rpcErr(id, -32602, "Invalid params: tools/call requires name");
      }
      const name = params.name.trim();
      const rawArgs = params.arguments;
      if (rawArgs !== undefined && rawArgs !== null && (typeof rawArgs !== "object" || Array.isArray(rawArgs))) {
        return rpcErr(id, -32602, "Invalid params: arguments must be an object");
      }
      const args = (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) ? rawArgs : {};
      let tools;
      try { tools = await freshTools(); } catch (e) {
        const errObj = { error: String(e && e.message || e) };
        return rpcOk(id, { content: [{ type: "text", text: JSON.stringify(errObj) }], structuredContent: errObj, isError: true });
      }
      if (!tools.some((t) => t.name === name)) return rpcErr(id, -32602, "Unknown tool: " + name);
      stats.toolCalls++;
      stats.lastTool = name;
      stats.lastCallAt = Date.now();
      try {
        const ms = name === AGENT_TOOL ? Math.max(timeoutMs, AGENT_TIMEOUT_MS) : timeoutMs;
        const result = await withTimeout(Promise.resolve().then(() => callToolProvider(name, args)), ms, "工具执行");
        const obj = (result && typeof result === "object" && !Array.isArray(result)) ? result : { result: result === undefined ? null : result };
        const isErr = !!obj.error;
        if (isErr) stats.lastCallError = String(obj.error).slice(0, 200); else stats.lastCallError = "";
        const text = JSON.stringify(obj);
        return rpcOk(id, { content: [{ type: "text", text }], structuredContent: obj, isError: isErr });
      } catch (e) {
        const em = String(e && e.message || e);
        stats.lastCallError = em.slice(0, 200);
        log("mcp tool error", name, em);
        const errObj = { error: "工具执行失败：" + em };
        return rpcOk(id, { content: [{ type: "text", text: JSON.stringify(errObj) }], structuredContent: errObj, isError: true });
      }
    }
    if (method === "resources/list") {
      return rpcOk(id, { resources: RESOURCES.map((r) => ({ uri: r.uri, name: r.name, description: r.description, mimeType: "application/json" })) });
    }
    if (method === "resources/read") {
      const uri = params && typeof params.uri === "string" ? params.uri.trim() : "";
      const r = RESOURCES.find((x) => x.uri === uri);
      if (!r) return rpcErr(id, -32602, "Unknown resource: " + uri);
      try {
        const obj = await withTimeout(Promise.resolve().then(() => callToolProvider(r.tool, r.args)), timeoutMs, "资源读取");
        const text = JSON.stringify(obj && typeof obj === "object" ? obj : { result: obj === undefined ? null : obj });
        return rpcOk(id, { contents: [{ uri, mimeType: "application/json", text }] });
      } catch (e) {
        return rpcErr(id, -32603, "资源读取失败：" + String(e && e.message || e));
      }
    }
    if (method === "prompts/list") {
      return rpcOk(id, {
        prompts: PROMPTS.filter((p) => cfg.agentEnabled !== false || !p.needsAgent)
          .map((p) => ({ name: p.name, description: p.description, arguments: p.arguments }))
      });
    }
    if (method === "prompts/get") {
      const name = params && typeof params.name === "string" ? params.name.trim() : "";
      const p = PROMPTS.find((x) => x.name === name && (cfg.agentEnabled !== false || !x.needsAgent));
      if (!p) return rpcErr(id, -32602, "Unknown prompt: " + name);
      const args = (params && params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)) ? params.arguments : {};
      for (const a of p.arguments) {
        if (a.required && !String(args[a.name] || "").trim()) return rpcErr(id, -32602, "Missing required prompt argument: " + a.name);
      }
      const text = typeof p.text === "function" ? p.text(args) : p.text;
      return rpcOk(id, { description: p.description, messages: [{ role: "user", content: { type: "text", text } }] });
    }
    return rpcErr(id, -32601, "Method not found: " + method);
  }

  async function handlePayload(payload) {
    if (Array.isArray(payload)) {
      if (!payload.length) return rpcErr(null, -32600, "Invalid Request");
      const out = [];
      for (const m of payload) {
        const r = await handleMessage(m);
        if (r) out.push(r);
      }
      return out.length ? out : null;
    }
    return handleMessage(payload);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let done = false;
      const fail = (e) => { if (!done) { done = true; reject(e); } };
      req.on("data", (c) => {
        if (done) return;
        size += c.length;
        if (size > MAX_BODY) { fail(Object.assign(new Error("请求体过大"), { code: "TOO_LARGE" })); try { req.destroy(); } catch (e) { } return; }
        chunks.push(c);
      });
      req.on("end", () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString("utf8")); } });
      req.on("error", fail);
      req.on("aborted", () => fail(new Error("请求已中断")));
    });
  }

  function onRequest(req, res) {
    let pathname = "/";
    try { pathname = new URL(req.url || "/", "http://localhost").pathname || "/"; } catch (e) { pathname = "/"; }
    pathname = pathname.replace(/\/+$/, "") || "/";
    const method = String(req.method || "GET").toUpperCase();
    const remote = normRemote(req.socket && req.socket.remoteAddress);
    const local = isLocalAddr(remote);

    const send = (status, bodyBuf, headers) => {
      const h = Object.assign({
        "Cache-Control": "no-store",
        "Content-Length": bodyBuf ? bodyBuf.length : 0
      }, headers || {});
      try { res.writeHead(status, h); } catch (e) { return; }
      try { if (method === "HEAD" || !bodyBuf) res.end(); else res.end(bodyBuf); } catch (e) { }
    };
    const sendJson = (status, obj, headers) => {
      const buf = Buffer.from(JSON.stringify(obj), "utf8");
      send(status, buf, Object.assign({ "Content-Type": "application/json; charset=utf-8" }, headers || {}));
    };

    if (!local && !cfg.allowLan) {
      sendJson(403, {
        ok: false, error: "network_disabled",
        message: "当前未允许局域网与 EasyTier / Tailscale 组网访问：请在运行本应用的电脑上打开「MCP 设置」勾选「允许局域网与 EasyTier / Tailscale 组网访问」并保存"
      });
      return;
    }

    if (pathname === "/health" || pathname === "/") {
      if (method !== "GET" && method !== "HEAD") {
        sendJson(405, { ok: false, error: "method_not_allowed", message: "仅支持 GET" }, { Allow: "GET, HEAD" });
        return;
      }
      sendJson(200, {
        ok: true,
        app: APP_NAME,
        title: APP_TITLE,
        version: String(getVersion() || ""),
        mcp: {
          endpoint: "http://" + (local ? "127.0.0.1" : remote) + ":" + cfg.port + "/mcp",
          enabled: !!cfg.enabled,
          allow_lan: !!cfg.allowLan,
          agent_enabled: !!cfg.agentEnabled,
          running: !!(server && server.listening),
          protocol_versions: SUPPORTED_PROTOCOLS,
          capabilities: ["tools", "resources", "prompts"],
          auth: "Bearer token (see MCP 设置 / mcp-config.json)"
        }
      });
      return;
    }

    if (pathname !== "/mcp") {
      sendJson(404, { ok: false, error: "not_found", message: "未知路径，MCP 端点为 /mcp" });
      return;
    }

    if (method === "OPTIONS") {
      send(204, null, { Allow: "POST, OPTIONS" });
      return;
    }
    if (method !== "POST") {
      sendJson(405, { ok: false, error: "method_not_allowed", message: "MCP 端点只接受 POST（Streamable HTTP，无状态 JSON 响应）" }, { Allow: "POST" });
      return;
    }

    stats.requests++;
    if (!checkAuth(req)) {
      sendJson(401, { ok: false, error: "mcp_unauthorized", message: "缺少或错误的 Bearer Token：请在应用「MCP 设置」里复制最新的 MCP JSON 并更新客户端配置" }, { "WWW-Authenticate": "Bearer realm=\"article-jingdu\"" });
      return;
    }
    if (!cfg.enabled) {
      sendJson(403, { ok: false, error: "mcp_disabled", message: "MCP 服务已在应用「MCP 设置」中关闭，请启用后再试" });
      return;
    }
    readBody(req).then(async (raw) => {
      let payload;
      try { payload = JSON.parse(raw); } catch (e) {
        sendJson(400, rpcErr(null, -32700, "Parse error"));
        return;
      }
      let out;
      try { out = await handlePayload(payload); } catch (e) {
        log("mcp handler error", e && e.stack ? e.stack : String(e));
        sendJson(500, rpcErr(payload && typeof payload === "object" && !Array.isArray(payload) && payload.id !== undefined ? payload.id : null, -32603, "Internal error"));
        return;
      }
      if (out === null) { send(202, null, {}); return; }
      sendJson(200, out);
    }).catch((e) => {
      if (e && e.code === "TOO_LARGE") { sendJson(413, { ok: false, error: "payload_too_large", message: "请求体超过 8 MB 上限" }); return; }
      sendJson(400, { ok: false, error: "bad_request", message: String(e && e.message || e) });
    });
  }

  function startServer(host, port) {
    return new Promise((resolve, reject) => {
      const srv = http.createServer(onRequest);
      srv.requestTimeout = Math.max(240000, AGENT_TIMEOUT_MS + 30000);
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
    server = null;
    listenHost = "";
    listenPort = 0;
    if (!srv) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      try { srv.close(fin); } catch (e) { fin(); }
      for (const s of sockets) { try { s.destroy(); } catch (e) { } }
      sockets.clear();
      setTimeout(fin, 800);
    });
  }

  async function apply() {
    const host = cfg.allowLan ? "0.0.0.0" : "127.0.0.1";
    const port = cfg.port;
    if (server && listenHost === host && listenPort === port) return;
    await closeServer();
    try {
      await startServer(host, port);
      log("mcp listening", host + ":" + port);
    } catch (e) {
      const code = e && e.code;
      listenErr = code === "EADDRINUSE" ? `端口 ${port} 已被其他程序占用，请在 MCP 设置里换一个端口`
        : code === "EACCES" ? `没有权限监听端口 ${port}，请换一个大于 1024 的端口`
          : String((e && e.message) || e);
      server = null;
      listenHost = "";
      listenPort = 0;
      log("mcp listen failed", listenErr);
    }
  }

  function getState() {
    return {
      available: true,
      config: { enabled: !!cfg.enabled, allowLan: !!cfg.allowLan, agentEnabled: !!cfg.agentEnabled, port: cfg.port, token: cfg.token },
      status: {
        running: !!(server && server.listening),
        host: listenHost,
        port: listenPort,
        error: listenErr,
        startedAt: startedAt,
        requests: stats.requests,
        toolCalls: stats.toolCalls,
        lastTool: stats.lastTool,
        lastCallAt: stats.lastCallAt,
        lastCallError: stats.lastCallError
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
        if (!(p >= 1024 && p <= 65535)) return Object.assign({ ok: false, error: "端口需为 1024–65535 之间的整数" }, getState());
        cfg.port = p;
      }
      if (patch.enabled !== undefined) cfg.enabled = !!patch.enabled;
      if (patch.allowLan !== undefined) cfg.allowLan = !!patch.allowLan;
      if (patch.agentEnabled !== undefined) {
        cfg.agentEnabled = !!patch.agentEnabled;
        toolCache = [];
      }
      if (!saveConfig(configFile, cfg)) log("mcp save config failed", configFile);
      await apply();
      return Object.assign({ ok: true }, getState());
    });
  }
  function regenerateToken() {
    return enqueue(async () => {
      cfg.token = genToken();
      saveConfig(configFile, cfg);
      return Object.assign({ ok: true }, getState());
    });
  }

  return {
    start, stop, getState, updateConfig, regenerateToken,
    getConfig: () => Object.assign({}, cfg),
    getAddresses: () => listAddresses(cfg.port, cfg.allowLan),
    getInstructions: () => INSTRUCTIONS
  };
}

module.exports = {
  createMcpService, loadConfig, saveConfig, listAddresses, classifyIp,
  genToken, normalizePort, toMcpTool,
  APP_NAME, APP_TITLE, SERVER_NAME, DEFAULT_PORT, SUPPORTED_PROTOCOLS, LATEST_PROTOCOL, INSTRUCTIONS,
  AGENT_TOOL, AGENT_TIMEOUT_MS, RESOURCES, PROMPTS
};
