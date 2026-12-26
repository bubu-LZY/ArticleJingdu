/* =====================================================================
   文章精读 · Agent 后台联网（内联进主 IIFE）
   1) web_search：SearXNG / Tavily / Firecrawl / DuckDuckGo HTML，失败自动兜底
   2) web_open / agentWebFetch：桌面版隐藏 BrowserWindow（无界面浏览器）+ HTTP 直连兜底
      → @mozilla/readability 抽正文 → turndown 转 Markdown
   3) 设置弹窗「联网搜索」页
   ===================================================================== */
const AGENT_WEB_MAX = 24000;
function agentDesktop() { return window.artDesktop || null; }
function agentHtmlToMd(html, url) {
  const D = window.__DocLibs;
  let title = "", text = "";
  try {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    title = String((doc.querySelector("title") && doc.querySelector("title").textContent) || "").trim();
    if (D && D.Readability) {
      try {
        const r = new D.Readability(doc).parse();
        if (r && r.textContent && r.textContent.trim().length > 60) {
          title = r.title || title;
          const td = new D.TurndownService({ headingStyle: "atx" });
          text = td.turndown(String(r.content || ""));
        }
      } catch (e) { }
    }
    if (!text.trim()) {
      ["script", "style", "noscript", "svg", "nav", "footer", "header"].forEach(t => {
        try { (doc.body || doc.documentElement).querySelectorAll(t).forEach(n => n.remove()); } catch (e) { }
      });
      text = String(((doc.body || doc.documentElement).textContent || "")).replace(/\n{3,}/g, "\n\n").replace(/[ \t]+/g, " ");
    }
    if (url) {
      try {
        const base = new URL(url);
        text = text.replace(/href="\/([^"]*)"/g, 'href="' + base.origin + '/$1"');
      } catch (e) { }
    }
  } catch (e) { text = String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); }
  return { title, text: agentClamp(text.trim(), AGENT_WEB_MAX) };
}
/* 统一抓取：desktop 走隐藏浏览器 / HTTP 代理，浏览器页面走 fetch */
async function agentHttpGet(url, timeout) {
  const u = String(url || "").trim();
  if (!/^https?:\/\//i.test(u)) return { error: "仅支持 http/https 地址" };
  const d = agentDesktop();
  if (d && typeof d.httpGet === "function") return await Promise.resolve().then(() => d.httpGet(u, { timeout: timeout || 18000 }));
  try {
    const r = await fetch(u, { signal: (typeof AbortController === "function" ? (() => { const c = new AbortController(); setTimeout(() => c.abort(), timeout || 18000); return c.signal; })() : undefined) });
    const text = await r.text();
    return { status: r.status, url: r.url || u, contentType: String((r.headers && r.headers.get && r.headers.get("content-type")) || ""), text };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}
async function agentHttpPostJson(url, body, headers, timeout) {
  const u = String(url || "").trim();
  const hdrs = Object.assign({ "Content-Type": "application/json" }, headers || {});
  const d = agentDesktop();
  if (d && typeof d.postJson === "function") {
    const r = await Promise.resolve().then(() => d.postJson(u, typeof body === "string" ? body : JSON.stringify(body), hdrs));
    return r && r.error ? { error: r.error } : { status: r && r.status, body: r && r.body };
  }
  try {
    const r = await fetch(u, { method: "POST", headers: hdrs, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: await r.text() };
  } catch (e) { return { error: String((e && e.message) || e) }; }
}
async function agentBrowserFetch(url, timeout) {
  const d = agentDesktop();
  if (d && typeof d.browserFetch === "function") return await Promise.resolve().then(() => d.browserFetch(String(url || ""), { timeout: timeout || 22000 }));
  return { error: "当前是浏览器页面：后台无界面浏览器仅在桌面版可用（可尝试 HTTP 直连）" };
}
async function agentWebFetch(url, opts) {
  opts = opts || {};
  const u = String(url || "").trim();
  if (!/^https?:\/\//i.test(u)) return { error: "仅支持 http/https 网页地址" };
  const mode = String(aiCfgState.fetchMode || "auto");
  let html = "", used = "", finalUrl = u, err = "";
  if (mode !== "browser") {
    const r = await agentHttpGet(u, opts.timeout || 18000);
    if (r && !r.error && r.status >= 200 && r.status < 300 && String(r.text || "").length > 200) {
      html = String(r.text || ""); finalUrl = r.url || u; used = "http";
    } else err = String((r && r.error) || ("HTTP " + (r && r.status)));
  }
  if (!html && mode !== "http") {
    const r = await agentBrowserFetch(u, opts.timeout || 22000);
    if (r && !r.error && r.html) {
      html = String(r.html); finalUrl = r.url || u; used = "hidden-browser";
      const conv = agentHtmlToMd(html, finalUrl);
      if (r.title && !conv.title) conv.title = r.title;
      const txt = agentClamp(conv.text, opts.maxChars || AGENT_WEB_MAX);
      return { ok: true, url: finalUrl, title: conv.title, text: txt, chars: txt.length, truncated: conv.text.length > txt.length, mode: used };
    }
    err = String((r && r.error) || err || "后台浏览器抓取失败");
  }
  if (!html) return { error: err || "无法读取网页" };
  const conv = agentHtmlToMd(html, finalUrl);
  const txt = agentClamp(conv.text, opts.maxChars || AGENT_WEB_MAX);
  return { ok: true, url: finalUrl, title: conv.title, text: txt, chars: txt.length, truncated: conv.text.length > txt.length, mode: used };
}
function agentParseDdgHtml(html) {
  const out = [];
  try {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const links = doc.querySelectorAll("a.result__a, .result__a");
    links.forEach(a => {
      const href = String(a.getAttribute("href") || "");
      let url = href;
      try { const m = /uddg=([^&]+)/.exec(href); if (m) url = decodeURIComponent(m[1]); } catch (e) { }
      const box = a.closest(".result") || a.parentElement;
      const sn = box && box.querySelector(".result__snippet, .result__body");
      out.push({ title: String(a.textContent || "").replace(/\s+/g, " ").trim(), url, snippet: String((sn && sn.textContent) || "").replace(/\s+/g, " ").trim() });
    });
  } catch (e) { }
  return out.filter(x => x.title && /^https?:\/\//.test(x.url));
}
function agentParseSearxngHtml(html) {
  const out = [];
  try {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    doc.querySelectorAll("article.result, .result").forEach(art => {
      const a = art.querySelector("a.result__url, a.result-link, h3 a, a[href^='http']");
      if (!a) return;
      const sn = art.querySelector(".result__content, .content, p");
      out.push({ title: String((art.querySelector("h3") || a).textContent || "").replace(/\s+/g, " ").trim(), url: String(a.getAttribute("href") || ""), snippet: String((sn && sn.textContent) || "").replace(/\s+/g, " ").trim() });
    });
  } catch (e) { }
  return out.filter(x => x.title && /^https?:\/\//.test(x.url));
}
async function agentSearchDdg(query, limit) {
  const u = "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query);
  const r = await agentHttpGet(u, 18000);
  if (r && !r.error && r.status >= 200 && r.status < 300) {
    const arr = agentParseDdgHtml(r.text);
    if (arr.length) return { ok: true, engine: "ddg", query, results: arr.slice(0, limit || 8) };
  }
  return { error: String((r && r.error) || "DuckDuckGo 没有返回结果") };
}
async function agentSearchSearxng(query, limit) {
  const base = String(aiCfgState.searchUrl || "https://searx.be").trim().replace(/\/+$/, "");
  const u = base + "/search?q=" + encodeURIComponent(query) + "&format=json&language=zh-CN";
  const r = await agentHttpGet(u, 18000);
  if (r && !r.error && r.status >= 200 && r.status < 300) {
    try {
      const j = JSON.parse(String(r.text || "{}"));
      const arr = Array.isArray(j.results) ? j.results.map(x => ({ title: String(x.title || ""), url: String(x.url || ""), snippet: String(x.content || x.snippet || "") })).filter(x => x.title && /^https?:\/\//.test(x.url)) : [];
      if (arr.length) return { ok: true, engine: "searxng", query, results: arr.slice(0, limit || 8) };
    } catch (e) {
      const arr2 = agentParseSearxngHtml(r.text);
      if (arr2.length) return { ok: true, engine: "searxng", query, results: arr2.slice(0, limit || 8) };
    }
  }
  throw new Error(String((r && r.error) || ("SearXNG 返回 HTTP " + (r && r.status))));
}
async function agentSearchTavily(query, limit) {
  const key = String(aiCfgState.searchKey || "").trim();
  if (!key) throw new Error("尚未填写 Tavily API Key");
  const r = await agentHttpPostJson("https://api.tavily.com/search", { api_key: key, query, max_results: limit || 8, search_depth: "basic" }, null, 20000);
  if (r && !r.error && r.status >= 200 && r.status < 300) {
    const j = JSON.parse(String(r.body || "{}"));
    const arr = (j.results || []).map(x => ({ title: String(x.title || ""), url: String(x.url || ""), snippet: String(x.content || "") }));
    if (arr.length) return { ok: true, engine: "tavily", query, results: arr };
  }
  throw new Error(String((r && r.error) || ("Tavily 返回 HTTP " + (r && r.status))));
}
async function agentSearchFirecrawl(query, limit) {
  const key = String(aiCfgState.searchKey || "").trim();
  if (!key) throw new Error("尚未填写 Firecrawl API Key");
  const base = String(aiCfgState.searchUrl || "https://api.firecrawl.dev/v1").trim().replace(/\/+$/, "");
  const u = /\/v1$/i.test(base) ? base + "/search" : base + "/v1/search";
  const r = await agentHttpPostJson(u, { query, limit: limit || 8 }, { Authorization: "Bearer " + key }, 20000);
  if (r && !r.error && r.status >= 200 && r.status < 300) {
    const j = JSON.parse(String(r.body || "{}"));
    const arr = (j.data || j.results || []).map(x => ({ title: String(x.title || ""), url: String(x.url || ""), snippet: String(x.description || x.content || "") }));
    if (arr.length) return { ok: true, engine: "firecrawl", query, results: arr };
  }
  throw new Error(String((r && r.error) || ("Firecrawl 返回 HTTP " + (r && r.status))));
}
async function agentWebSearch(query, opts) {
  opts = opts || {};
  const q = String(query || "").trim();
  if (!q) return { error: "搜索关键词不能为空" };
  const prov = String(aiCfgState.searchProvider || "searxng");
  const fn = { searxng: agentSearchSearxng, tavily: agentSearchTavily, firecrawl: agentSearchFirecrawl, ddg: agentSearchDdg }[prov] || agentSearchDdg;
  let err = "";
  try {
    const r = await fn(q, opts.limit || 8);
    if (r && r.ok) return r;
    err = String((r && r.error) || "没有搜索结果");
  } catch (e) { err = String((e && e.message) || e); }
  try { appLog("联网搜索", "搜索后端 " + prov + " 失败：" + err.slice(0, 180) + "（已尝试 DuckDuckGo 兜底）", { source: "联网搜索", code: "search-fail" }); } catch (e) { }
  if (prov !== "ddg") {
    try { return await agentSearchDdg(q, opts.limit || 8); } catch (e2) { }
  }
  return { error: "联网搜索暂时不可用（详细原因已记录到「日志」）" };
}
async function agentWebTool(name, args) {
  args = args && typeof args === "object" ? args : {};
  if (name === "web_search") return agentWebSearch(args.query, { limit: Math.max(1, Math.min(12, parseInt(args.limit, 10) || 8)) });
  if (name === "web_open") {
    const r = await agentWebFetch(args.url, { maxChars: Math.max(1000, Math.min(AGENT_WEB_MAX, parseInt(args.max_chars, 10) || AGENT_WEB_MAX)) });
    if (r.error) return { error: r.error };
    return { ok: true, url: r.url, title: r.title, chars: r.chars, truncated: r.truncated, mode: r.mode, text: r.text };
  }
  return undefined;
}
AI_TOOLS.push({
  type: "function",
  function: {
    name: "web_search",
    description: "通过后台联网搜索查询资料（可配置 SearXNG / Tavily / Firecrawl / DuckDuckGo），返回标题、链接与摘要。用户问最新信息、不会的知识点、文章背景、外部资料时调用；搜到后用 web_open 读正文。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词（中英文均可，尽量具体）" },
        limit: { type: "integer", description: "最多返回几条，默认 8，最大 12" }
      },
      required: ["query"]
    }
  }
});
AI_TOOLS.push({
  type: "function",
  function: {
    name: "web_open",
    description: "在后台无界面浏览器（隐藏窗口，不弹前台界面）里打开网页并提取正文，转成干净的 Markdown 文本；适合读取 web_search 找到的链接或用户给出的网页地址。",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "要打开的 http/https 网页地址" },
        max_chars: { type: "integer", description: "最多返回多少字符，默认 24000" }
      },
      required: ["url"]
    }
  }
});

/* ===== 设置弹窗「联网搜索」页 ===== */
function renderSetWeb() {
  const sp = $("#setSearchProvider"); if (sp && document.activeElement !== sp) sp.value = aiCfgState.searchProvider || "searxng";
  const su = $("#setSearchUrl"); if (su && document.activeElement !== su) su.value = aiCfgState.searchUrl || "";
  const sk = $("#setSearchKey"); if (sk && document.activeElement !== sk) sk.value = aiCfgState.searchKey || "";
  const fm = $("#setFetchMode"); if (fm && document.activeElement !== fm) fm.value = aiCfgState.fetchMode || "auto";
  const st = $("#setWebState");
  if (st) {
    const d = agentDesktop();
    const hasBrowser = !!(d && typeof d.browserFetch === "function");
    st.innerHTML = (hasBrowser
      ? '<span class="ql-dot on"></span><span>后台无界面浏览器已就绪（桌面版内置 Chromium 隐藏窗口，不弹前台界面）。</span>'
      : '<span class="ql-dot off"></span><span>当前是浏览器页面：后台隐藏浏览器仅在桌面版可用，联网搜索由桌面端代发。</span>')
      + '<br><span class="set-hint">当前搜索后端：<b>' + esc(String(aiCfgState.searchProvider || "searxng")) + '</b>；抓取模式：<b>' + esc(String(aiCfgState.fetchMode || "auto")) + '</b></span>';
  }
}
function agentWebBind() {
  const cancel = $("#setWebCancel"); if (cancel) cancel.onclick = () => closeSettings();
  const save = $("#setWebSave");
  if (save) save.onclick = () => {
    aiCfgFromUi(); saveAiCfg(); renderSetWeb();
    closeSettings();
    toast("联网搜索设置已保存（" + aiCfgState.searchProvider + "）");
  };
  const test = $("#setWebTest");
  if (test) test.onclick = async () => {
    aiCfgFromUi(); saveAiCfg();
    test.disabled = true;
    const st = $("#setWebState");
    if (st) st.innerHTML = '<span class="ql-dot off"></span><span>正在测试联网搜索…</span>';
    const r = await agentWebSearch("OpenAI API documentation", { limit: 3 });
    test.disabled = false;
    if (r && r.ok) {
      if (st) st.innerHTML = '<span class="ql-dot on"></span><span>✓ 搜索成功（' + esc(r.engine) + '）：' + esc(r.results.slice(0, 2).map(x => x.title).join(" / ").slice(0, 90)) + '</span>';
    } else {
      if (st) st.innerHTML = '<span class="ql-dot off"></span><span>✗ 搜索失败（详细原因已写入「日志」）；可换 SearXNG 实例或配置 Tavily / Firecrawl Key。</span>';
    }
  };
}
