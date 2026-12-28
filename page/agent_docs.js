/* =====================================================================
   文章精读 · Agent 文档能力（内联进主 IIFE，共享 aiCfgState / aiReq / AI_TOOLS 等）
   1) DocKit：纯前端解析 TXT / MD / CSV / JSON / DOCX / XLSX / PPTX / PDF / 图片 / ZIP
   2) 分层上限：小文件原生 API file 直传；大文件先预检、按需逐页解析、增量缓存
   3) 上下文保护：文件作为「外部挂载」，对话历史只留摘要引用 + 命中页，按需取页
   4) 独立视觉模型（Base URL / Key / 模型）与可选本地 OCR 兜底
   5) AI_TOOLS 追加 read_file（path / url / text / docId / page / query）
   ===================================================================== */
const AGENT_DIRECT_MAX = 8 * 1024 * 1024;        /* 原生 file 直传上限：8MB（避免 40MB base64 撑爆网关） */
const AGENT_PARSE_MAX = 100 * 1024 * 1024;       /* 桌面端本地解析上限：100MB */
const AGENT_BROWSER_MAX = 30 * 1024 * 1024;      /* 浏览器本地解析上限：30MB */
const AGENT_MAX_FILE = AGENT_PARSE_MAX;          /* 兼容旧引用 */
const AGENT_MAX_TEXT = 24000;                    /* 单次注入正文上限 */
const AGENT_TOOL_TEXT = 12000;                   /* 工具单次返回上限 */
const AGENT_CTX_BUDGET = 32000;                  /* 对话历史总字符预算 */
const AGENT_PAGE_SCALE = 2.78;                   /* 200 DPI，OCR 甜点区 */
const AGENT_THUMB_SCALE = 0.45;                  /* 缩略图墙 / 回跳预览 */
const AGENT_SCAN_MIN_WORDS = 20;                 /* 每页 ≥20 词视为有文本层 */
const AGENT_TEXT_MAX_PAGES = 200;                /* 文字型 PDF 单次最多 200 页 */
const AGENT_SCAN_MAX_PAGES = 30;                 /* 扫描型 PDF 单次默认最多 30 页 */
const AGENT_PAGE_MAX_BYTES = 400 * 1024;         /* 单页图像 ≤400KB */
const AGENT_PREVIEW_PAGES = 3;                   /* 预检抽样页数 */
const AGENT_ZIP_MAX_UNCOMP = 200 * 1024 * 1024;  /* zip 解压总大小上限 */
const AGENT_ZIP_MAX_FILES = 20;                  /* zip 单次最多解析文件数 */
const AGENT_ZIP_MAX_RATIO = 100;                 /* zip 压缩比上限，防 zip bomb */
const AGENT_OCR_TIMEOUT = 20000;                 /* 单页 OCR 超时 */
const AGENT_OCR_CONCURRENCY = 2;                 /* OCR 并发度 */
const AGENT_EXTS = {
  pdf: "PDF 文档", docx: "Word 文档", doc: "Word 文档", xlsx: "Excel 表格", xls: "Excel 表格",
  pptx: "PowerPoint", ppt: "PowerPoint", txt: "文本", md: "Markdown", csv: "CSV 表格",
  json: "JSON", log: "文本", xml: "文本", rtf: "富文本", zip: "ZIP 压缩包"
};
const AGENT_ZIP_ALLOW = /^(pdf|docx|xlsx|xlsm|pptx|txt|md|csv|tsv|json|log|xml|rtf|png|jpe?g|gif|webp|bmp)$/i;
function agentExt(name) {
  return String(name || "").split(".").pop().toLowerCase();
}
function agentFileKind(name, mime) {
  const e = agentExt(name);
  if (AGENT_EXTS[e]) return AGENT_EXTS[e];
  if (/^image\//.test(String(mime || ""))) return "图片";
  if (/^text\//.test(String(mime || ""))) return "文本";
  return e ? e.toUpperCase() + " 文件" : "文件";
}
function agentParseLimit() {
  return window.artDesktop ? AGENT_PARSE_MAX : AGENT_BROWSER_MAX;
}
function agentAb(buf) {
  if (buf instanceof ArrayBuffer) return buf;
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
}
function agentDecodeText(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
  let txt = "", enc = "utf-8";
  try { txt = new TextDecoder("utf-8", { fatal: false }).decode(u8); } catch (e) { txt = ""; }
  if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) txt = txt.slice(1);
  const bad = (txt.match(/\uFFFD/g) || []).length;
  if (bad > 2 && bad / Math.max(1, txt.length) > 0.002) {
    try { txt = new TextDecoder("gbk").decode(u8); enc = "gbk"; } catch (e) { }
  }
  return { text: txt, enc };
}
function agentClamp(t, max) {
  const s = String(t || "");
  const lim = max || AGENT_MAX_TEXT;
  return s.length > lim ? s.slice(0, lim) + "\n…（内容过长，已截断；可让我按页读取指定范围）" : s;
}
function agentWordCount(s) {
  const t = String(s || "");
  const en = (t.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  const zh = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  return en + zh;
}
function agentCsvToMd(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  const s = String(text || "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = x => String(x || "").replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
  const width = Math.max(0, ...rows.slice(0, 200).map(r => r.length));
  if (!width) return "";
  const out = [];
  rows.slice(0, 200).forEach((r, i) => {
    const cells = [];
    for (let k = 0; k < width; k++) cells.push(clean(r[k]));
    out.push("| " + cells.join(" | ") + " |");
    if (i === 0) out.push("| " + Array(width).fill("---").join(" | ") + " |");
  });
  return out.join("\n");
}

/* ===== 文档注册表与按页缓存（IndexedDB，不进启动恢复键，避免全量载入内存） ===== */
const agentDocStore = {};
let agentDocSeq = 0;
function agentDocId(name, size, pages) {
  const s = String(name || "") + "|" + (size || 0) + "|" + (pages || 0) + "|" + (++agentDocSeq);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "doc_" + (h >>> 0).toString(36) + "_" + Date.now().toString(36);
}
function agentDocCacheKey(id, page) { return "art_docpage_v1:" + id + ":" + page; }
function agentDocCacheGet(id, page) {
  if (typeof IDB === "undefined" || !id) return Promise.resolve(null);
  return IDB.get(agentDocCacheKey(id, page)).catch(() => null);
}
function agentDocCacheSet(id, page, val) {
  if (typeof IDB === "undefined" || !id) return Promise.resolve(false);
  return IDB.set(agentDocCacheKey(id, page), val).catch(() => false);
}
function agentDocSaveMeta(doc) {
  agentDocStore[doc.id] = doc;
  if (typeof IDB !== "undefined") IDB.set("art_docmeta_v1:" + doc.id, doc).catch(() => false);
}
function agentDocGet(id) {
  if (!id) return Promise.resolve(null);
  if (agentDocStore[id]) return Promise.resolve(agentDocStore[id]);
  if (typeof IDB === "undefined") return Promise.resolve(null);
  return IDB.get("art_docmeta_v1:" + id).then(d => { if (d) agentDocStore[id] = d; return d || null; }).catch(() => null);
}
function agentDocSummary(doc) {
  if (!doc) return "";
  const p = doc.pages || doc.totalPages || 0;
  return "【已挂载文档】" + (doc.name || "文件") + " · " + (doc.kind || "文档")
    + " · ID " + doc.id + " · 共 " + p + " 页（文本层 " + (doc.textPages || 0)
    + " 页 / 扫描页 " + (doc.scannedPages || 0) + " 页，本次解析 " + (doc.parsedPages || p) + " 页）"
    + "\n正文已建立按页索引，可直接问具体内容；需要逐页原文时请调用 read_file 并传 docId 与 page / from / to / query。";
}
function agentDocSearch(doc, query, limit) {
  const parts = String(query || "").toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fa5]{1,2}/g) || [];
  const detail = (doc && doc.pagesDetail) || [];
  if (!parts.length || !detail.length) return detail.slice(0, limit || 3);
  const scored = detail.map(d => {
    const low = String(d.text || "").toLowerCase();
    let score = 0;
    parts.forEach(k => { if (low.includes(k)) score += k.length > 2 ? 3 : 1; });
    return { d, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return (scored.length ? scored.slice(0, limit || 3).map(x => x.d) : detail.slice(0, limit || 3));
}

/* ===== 预检：只抽样少数页 + 生成缩略图墙，大文件不整份渲染 ===== */
function agentSamplePages(total, n) {
  const k = Math.min(total, Math.max(1, n));
  const out = [];
  for (let i = 0; i < k; i++) out.push(Math.max(1, Math.min(total, Math.round(1 + i * (total - 1) / Math.max(1, k - 1)))));
  return [...new Set(out)];
}
async function agentPrecheckFile(att) {
  const f = att.file;
  if (!f) return { type: "other", size: att.size || 0 };
  const name = att.name || f.name || "文件";
  const ext = agentExt(name);
  const ab = await f.arrayBuffer();
  att._ab = ab;
  if (ext === "pdf" || att.mime === "application/pdf") {
    const D = window.__DocLibs;
    if (!D || !D.pdfjs) return { type: "pdf", pages: 0, error: "PDF 解析库未加载" };
    D.ensurePdfWorker();
    const doc = await D.pdfjs.getDocument({ data: new Uint8Array(ab), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true }).promise;
    const total = doc.numPages || 0;
    if (total > 1000) { try { doc.destroy(); } catch (e) { } return { type: "pdf", pages: total, error: "PDF 超过 1000 页，请拆分为多个文件" }; }
    const sample = agentSamplePages(total, AGENT_PREVIEW_PAGES);
    const thumbs = [], words = [];
    try {
      for (const p of sample) {
        const pg = await doc.getPage(p);
        const tc = await pg.getTextContent();
        let line = "";
        (tc.items || []).forEach(it => { if (it && it.str) line += it.str + " "; });
        words.push(agentWordCount(line));
        try {
          thumbs.push({ page: p, dataUrl: await agentRenderPdfPage(pg, AGENT_THUMB_SCALE, 60 * 1024) });
        } catch (e) { }
        try { pg.cleanup(); } catch (e) { }
      }
    } finally { try { doc.destroy(); } catch (e) { } }
    const avg = words.reduce((a, b) => a + b, 0) / Math.max(1, words.length);
    const scannedEstimate = avg < AGENT_SCAN_MIN_WORDS ? total : Math.round(total * words.filter(w => w < AGENT_SCAN_MIN_WORDS).length / Math.max(1, words.length));
    return { type: "pdf", pages: total, samplePages: sample, sampleWords: words, avgWords: Math.round(avg),
      textEstimate: Math.max(0, total - scannedEstimate), scannedEstimate, thumbs, size: ab.byteLength,
      scanLimited: scannedEstimate > AGENT_SCAN_MAX_PAGES };
  }
  if (ext === "zip") {
    if (!DZip()) return { type: "zip", size: ab.byteLength, error: "ZIP 解析库未加载" };
    const z = await DZip().loadAsync(ab);
    const entries = [], names = Object.keys(z.files || {});
    let uncomp = 0;
    names.forEach(n => {
      const ent = z.files[n];
      if (!ent || ent.dir) return;
      const bad = /(^|\/)\.\.(\/|$)|^[A-Za-z]:/.test(n);
      const e = agentExt(n);
      const ok = !bad && AGENT_ZIP_ALLOW.test(e) && uncomp + (ent._data ? (ent._data.uncompressedSize || 0) : 0) <= AGENT_ZIP_MAX_UNCOMP;
      uncomp += ent._data ? (ent._data.uncompressedSize || 0) : 0;
      entries.push({ name: n, size: ent._data ? (ent._data.uncompressedSize || 0) : 0, ext: e,
        accepted: ok, reason: bad ? "路径不安全" : (!AGENT_ZIP_ALLOW.test(e) ? "不支持的格式" : (uncomp > AGENT_ZIP_MAX_UNCOMP ? "解压超限" : "")) });
    });
    return { type: "zip", size: ab.byteLength, entries, accepted: entries.filter(x => x.accepted).slice(0, AGENT_ZIP_MAX_FILES), totalEntries: entries.length };
  }
  return { type: "other", size: ab.byteLength };
}
function DZip() { return window.__DocLibs && window.__DocLibs.JSZip; }
async function agentRenderPdfPage(pg, scale, maxBytes) {
  const D = window.__DocLibs;
  const vp = pg.getViewport({ scale: scale || AGENT_PAGE_SCALE });
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
  const cx = cv.getContext("2d");
  cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
  await pg.render({ canvasContext: cx, viewport: vp }).promise;
  let q = 0.82, url = cv.toDataURL("image/jpeg", q);
  while (url.length > (maxBytes || AGENT_PAGE_MAX_BYTES) * 1.34 && q > 0.4) {
    q -= 0.14; url = cv.toDataURL("image/jpeg", q);
  }
  return url;
}
function agentDocEstimate(prep, selectedPages) {
  if (!prep) return "";
  if (prep.type === "pdf") {
    const n = selectedPages ? selectedPages.size : Math.min(prep.pages || 0, prep.scannedEstimate > AGENT_SCAN_MAX_PAGES ? AGENT_SCAN_MAX_PAGES : (prep.pages || 0));
    const scanN = selectedPages ? n : Math.min(prep.scannedEstimate || 0, prep.scanLimited ? AGENT_SCAN_MAX_PAGES : (prep.scannedEstimate || 0));
    const mins = Math.max(1, Math.ceil(scanN * 0.12 + (n - scanN) * 0.01));
    return "本次约解析 " + n + " 页（其中扫描页约 " + scanN + " 页，约 " + scanN + " 次视觉模型调用 · 预计 " + mins + " 分钟，会产生 API 费用）；已完成页会缓存，中断可续跑。";
  }
  if (prep.type === "zip") return "本次将解析勾选的 " + (prep.accepted || []).length + " 个文件（解压总量 ≤" + (AGENT_ZIP_MAX_UNCOMP / 1048576) + "MB，超过部分自动跳过）。";
  return "";
}

/* ===== 体检卡 UI：预检报告 + 缩略图选页 + 进度 + 取消 ===== */
let agentDocCancel = false;
function agentPrepEl() {
  let box = document.getElementById("aiDocPrep");
  if (!box) {
    box = document.createElement("div");
    box.id = "aiDocPrep"; box.className = "ai-doc-prep";
    const att = document.getElementById("aiAtt");
    if (att && att.parentNode) att.parentNode.insertBefore(box, att.nextSibling);
    else document.body.appendChild(box);
  }
  return box;
}
function agentDocProg(info) {
  const box = agentPrepEl();
  let p = box.querySelector(".ai-doc-prog");
  if (!info) { if (p) p.remove(); return; }
  if (!p) {
    box.innerHTML = "";
    p = document.createElement("div"); p.className = "ai-doc-prog";
    box.appendChild(p);
  }
  const pct = info.total ? Math.max(0, Math.min(100, Math.round(info.done * 100 / info.total))) : 0;
  p.innerHTML = '<div class="ai-doc-prog-t">' + esc(info.label || ("已解析 " + info.done + " / " + info.total + " 页")) + "</div>"
    + '<div class="ai-doc-prog-bar"><i style="width:' + pct + '%"></i></div>'
    + (info.active ? '<button type="button" class="ai-doc-stop" data-ai-doc-act="stop">停止解析</button>' : "");
}
function agentRenderPrep() {
  const box = agentPrepEl();
  const items = (aiAtt || []).filter(a => a.type === "file");
  if (!items.length) { box.innerHTML = ""; box.style.display = "none"; return; }
  const cur = items[items.length - 1];
  box.style.display = "";
  if (cur.status === "checking") {
    box.innerHTML = '<div class="ai-doc-prep-h">正在预检「' + esc(cur.name) + '」…</div><div class="ai-doc-prep-s">只抽样少数页判断文本层与清晰度，不整份渲染</div>';
    return;
  }
  if (cur.status === "error" || !cur.prep || cur.prep.error) {
    box.innerHTML = '<div class="ai-doc-prep-h">「' + esc(cur.name) + '」预检失败</div><div class="ai-doc-prep-s">' + esc((cur.prep && cur.prep.error) || cur.prepError || "无法读取") + "</div>";
    return;
  }
  const prep = cur.prep;
  let h = '<div class="ai-doc-prep-h">文档体检 · ' + esc(cur.name) + '</div>';
  if (prep.type === "pdf") {
    h += '<div class="ai-doc-prep-s">共 <b>' + prep.pages + '</b> 页 · 文本层约 <b>' + prep.textEstimate + '</b> 页 · 扫描页约 <b>' + prep.scannedEstimate + '</b> 页 · ' + (prep.size / 1048576).toFixed(1) + 'MB</div>';
    if (prep.scanLimited) h += '<div class="ai-doc-prep-warn">扫描页超过单次默认 ' + AGENT_SCAN_MAX_PAGES + ' 页；建议点下方缩略图只挑要问的页，或分多次解析。</div>';
    const thumbs = prep.thumbs || [];
    if (thumbs.length) {
      h += '<div class="ai-doc-thumbs-tip">点缩略图可只解析选中页（不选则按默认策略）：</div><div class="ai-doc-thumbs">'
        + thumbs.map(t => '<button type="button" class="ai-doc-thumb" data-ai-doc-page="' + t.page + '" title="第 ' + t.page + ' 页：约 ' + ((prep.sampleWords || [])[prep.samplePages.indexOf(t.page)] || 0) + ' 词"><img src="' + t.dataUrl + '" alt="第 ' + t.page + ' 页"><span>p.' + t.page + '</span></button>').join("")
        + "</div>";
    }
    h += '<div class="ai-doc-prep-est">' + esc(agentDocEstimate(prep, null)) + '</div>';
    h += '<div class="ai-doc-acts"><button type="button" class="ai-doc-act primary" data-ai-doc-act="all">按默认策略解析并提问</button><button type="button" class="ai-doc-act" data-ai-doc-act="selected">只解析选中页</button><button type="button" class="ai-doc-act ghost" data-ai-doc-act="cancel">稍后</button></div>';
  } else if (prep.type === "zip") {
    h += '<div class="ai-doc-prep-s">压缩包共 ' + prep.totalEntries + ' 个条目，可解析 ' + (prep.accepted || []).length + ' 个（限 ' + AGENT_ZIP_MAX_FILES + ' 个 / ' + (AGENT_ZIP_MAX_UNCOMP / 1048576) + 'MB）</div>';
    h += '<div class="ai-doc-zip-list">' + (prep.entries || []).slice(0, 80).map((e, i) =>
      '<label class="ai-doc-zip-row' + (e.accepted ? "" : " off") + '"><input type="checkbox" data-ai-doc-zip="' + esc(e.name) + '"' + (e.accepted ? " checked" : " disabled") + '><span>' + esc(e.name) + '</span><small>' + (e.accepted ? (e.size / 1024).toFixed(0) + 'KB' : esc(e.reason)) + '</small></label>').join("") + "</div>";
    h += '<div class="ai-doc-acts"><button type="button" class="ai-doc-act primary" data-ai-doc-act="zip">解析勾选文件并提问</button><button type="button" class="ai-doc-act ghost" data-ai-doc-act="cancel">稍后</button></div>';
  } else {
    h += '<div class="ai-doc-prep-s">' + (prep.size / 1048576).toFixed(2) + 'MB · 可直接发送</div>';
  }
  box.innerHTML = h;
}
function agentPrepSelection() {
  const box = document.getElementById("aiDocPrep");
  if (!box) return { pages: null, zip: null };
  const ps = [...box.querySelectorAll(".ai-doc-thumb.on")].map(b => parseInt(b.dataset.aiDocPage, 10)).filter(n => n > 0);
  const zs = [...box.querySelectorAll("[data-ai-doc-zip]:checked")].map(b => b.dataset.aiDocZip);
  return { pages: ps.length ? new Set(ps) : null, zip: zs.length ? zs : null };
}
function agentDocBindPrep() {
  const box = agentPrepEl();
  if (box._bound) return;
  box._bound = true;
  box.addEventListener("click", e => {
    const th = e.target && e.target.closest ? e.target.closest(".ai-doc-thumb") : null;
    if (th) { th.classList.toggle("on"); const est = box.querySelector(".ai-doc-prep-est"); if (est) est.textContent = agentDocEstimate((aiAtt.filter(a => a.type === "file").pop() || {}).prep, agentPrepSelection().pages); return; }
    const b = e.target && e.target.closest ? e.target.closest("[data-ai-doc-act]") : null;
    if (!b) return;
    const act = b.dataset.aiDocAct;
    if (act === "stop") { agentDocCancel = true; toast("正在停止解析，已完成页会保留缓存"); return; }
    if (act === "cancel") { box.style.display = "none"; return; }
    const sel = agentPrepSelection();
    if (act === "selected" && !sel.pages) { toast("请先点上方缩略图选择要解析的页"); return; }
    if (act === "zip" && !sel.zip) { toast("请至少勾选一个可解析的文件"); return; }
    const inp = document.getElementById("aiInput");
    const text = inp ? String(inp.value || "").trim() : "";
    if (!text) { toast("先输入你的问题，再点解析并提问"); if (inp) try { inp.focus(); } catch (er) { } return; }
    const files = (aiAtt || []).filter(a => a.type === "file").map(a => ({ name: a.name, size: a.size, mime: a.mime, dataUrl: a.dataUrl, file: a.file }));
    if (!files.length) return;
    box.style.display = "none";
    const quotes = (aiAtt || []).filter(a => a.type !== "image" && a.type !== "file");
    const imgs = (aiAtt || []).filter(a => a.type === "image").map(a => ({ name: a.name, dataUrl: a.dataUrl }));
    if (typeof agentSendFilesTurn === "function") agentSendFilesTurn(files, text, quotes, imgs, inp, { pages: sel.pages, zip: sel.zip });
  });
}

const DocKit = {
  /* 统一入口：接受 {name,mime,size,dataUrl,file,arrayBuffer,buffer} 或 File；opt：pages/onPage/signal/maxPages/keepImages */
  async parse(file, opt) {
    opt = opt || {};
    const name = String((file && file.name) || "未命名文件");
    const mime = String((file && file.mime) || (file && file.type) || "");
    const size = (file && file.size) || 0;
    try {
      const lim = agentParseLimit();
      if (size > lim) return { ok: false, name, error: "文件超过 " + Math.round(lim / 1048576) + "MB 上限" };
      let ab = null, dataUrl = file && file.dataUrl || "";
      if (file && typeof file.arrayBuffer === "function") {
        ab = file._ab || (opt.ab || await file.arrayBuffer());
      } else if (opt.ab) {
        ab = opt.ab;
      } else if (dataUrl) {
        ab = agentDataUrlToAb(dataUrl);
      } else if (file && file.buffer) {
        ab = agentAb(file.buffer);
      } else {
        return { ok: false, name, error: "无法读取文件内容" };
      }
      const ext = agentExt(name);
      const kind = agentFileKind(name, mime);
      const base = { ok: true, name, kind, ext, mime, size: ab.byteLength, images: [], scannedPages: 0, meta: {} };
      if (/^image\//.test(mime) || /^(png|jpe?g|gif|webp|bmp)$/.test(ext)) {
        if (!dataUrl) dataUrl = agentAbToDataUrl(ab, mime || ("image/" + (ext === "jpg" ? "jpeg" : ext)));
        return Object.assign(base, { text: "", images: [{ page: 1, dataUrl }], meta: { image: true } });
      }
      if (ext === "pdf" || mime === "application/pdf") return Object.assign(base, await this.parsePdf(ab, opt));
      if (ext === "docx" || mime.includes("wordprocessingml")) return Object.assign(base, await this.parseDocx(ab));
      if (ext === "doc") return { ok: false, name, kind, error: "旧版 .doc 请先另存为 .docx 或 PDF 后上传" };
      if (ext === "xlsx" || ext === "xlsm" || mime.includes("spreadsheetml")) return Object.assign(base, await this.parseXlsx(ab));
      if (ext === "xls") return { ok: false, name, kind, error: "旧版 .xls 请先另存为 .xlsx 或 CSV 后上传" };
      if (ext === "pptx" || mime.includes("presentationml")) return Object.assign(base, await this.parsePptx(ab));
      if (ext === "csv" || ext === "tsv") {
        const d = agentDecodeText(new Uint8Array(ab));
        const text = ext === "tsv" ? d.text.replace(/\t/g, ",") : d.text;
        return Object.assign(base, { text: agentClamp(agentCsvToMd(text)), meta: { enc: d.enc, table: true } });
      }
      if (ext === "json") {
        const d = agentDecodeText(new Uint8Array(ab));
        let pretty = d.text;
        try { pretty = JSON.stringify(JSON.parse(d.text), null, 2); } catch (e) { }
        return Object.assign(base, { text: agentClamp(pretty), meta: { enc: d.enc } });
      }
      const d = agentDecodeText(new Uint8Array(ab));
      return Object.assign(base, { text: agentClamp(d.text), meta: { enc: d.enc } });
    } catch (e) {
      return { ok: false, name, error: String((e && e.message) || e) };
    }
  },
  /* 逐页流式解析：不设 60 页 / 8 张图上限；每页回调后可立即释放图像 */
  async parsePdf(ab, opt) {
    opt = opt || {};
    const D = window.__DocLibs;
    if (!D || !D.pdfjs) return { ok: false, error: "PDF 解析库未加载" };
    D.ensurePdfWorker();
    const doc = await D.pdfjs.getDocument({ data: new Uint8Array(ab), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true }).promise;
    const total = doc.numPages || 0;
    const pagesSet = opt.pages instanceof Set ? opt.pages : (Array.isArray(opt.pages) ? new Set(opt.pages.map(Number)) : null);
    const pageTexts = [], pagesDetail = [], thumbs = [];
    let scanned = 0, parsed = 0;
    try {
      for (let i = 1; i <= total; i++) {
        if (opt.signal && opt.signal.aborted) break;
        if (agentDocCancel) break;
        if (pagesSet && !pagesSet.has(i)) continue;
        if (opt.maxPages && parsed >= opt.maxPages) break;
        const pg = await doc.getPage(i);
        const tc = await pg.getTextContent();
        let line = "", lastY = null;
        (tc.items || []).forEach(it => {
          if (!it || !it.str) return;
          const y = (it.transform && it.transform[5]) || 0;
          if (lastY !== null && Math.abs(y - lastY) > 3) line += "\n";
          line += it.str; lastY = y;
        });
        const t = String(line).replace(/[ \t]+/g, " ").trim();
        const words = agentWordCount(t);
        const isScan = words < AGENT_SCAN_MIN_WORDS;
        let image = null, thumb = null;
        if (isScan || opt.thumbnails) {
          try { thumb = await agentRenderPdfPage(pg, AGENT_THUMB_SCALE, 60 * 1024); thumbs.push({ page: i, dataUrl: thumb }); } catch (e) { }
        }
        if (isScan) {
          scanned++;
          try { image = await agentRenderPdfPage(pg, opt.scale || AGENT_PAGE_SCALE, AGENT_PAGE_MAX_BYTES); } catch (e) { }
        }
        const item = { page: i, text: isScan ? "" : t, scanned: isScan, words, image, thumb };
        if (opt.onPage) await opt.onPage(item);
        if (!isScan) pageTexts.push("【第 " + i + " 页】\n" + t);
        pagesDetail.push({ page: i, text: isScan ? "" : t, scanned: isScan, words, thumb });
        parsed++;
        try { pg.cleanup(); } catch (e) { }
      }
    } finally { try { doc.destroy(); } catch (e) { } }
    return { text: agentClamp(pageTexts.join("\n\n")), images: [], scannedPages: scanned,
      meta: { pages: total, textPages: pageTexts.length, scannedPages: scanned, parsedPages: parsed },
      pagesDetail, thumbs };
  },
  async parseDocx(ab) {
    const D = window.__DocLibs;
    if (!D || !D.mammoth) return { ok: false, error: "DOCX 解析库未加载" };
    const r = await D.mammoth.convertToHtml({ arrayBuffer: ab });
    const td = new D.TurndownService({ headingStyle: "atx" });
    const md = td.turndown(String(r.value || ""));
    return { text: agentClamp(md), meta: { converter: "mammoth" } };
  },
  async parseXlsx(ab) {
    const D = window.__DocLibs;
    if (!D || !D.ExcelJS) return { ok: false, error: "Excel 解析库未加载" };
    const wb = new D.ExcelJS.Workbook();
    await wb.xlsx.load(ab);
    const out = [];
    (wb.worksheets || []).slice(0, 12).forEach(ws => {
      const rows = [];
      ws.eachRow({ includeEmpty: false }, (r, i) => {
        if (rows.length >= 200) return;
        const vals = [];
        for (let c = 1; c <= Math.min(30, r.cellCount); c++) {
          const v = r.getCell(c).value;
          let s = "";
          if (v && typeof v === "object") {
            if (v.result !== undefined) s = String(v.result);
            else if (v.text !== undefined) s = String(v.text);
            else if (v.richText) s = (v.richText || []).map(x => x.text).join("");
            else if (v.date) s = String(v.date);
            else s = "";
          } else s = v == null ? "" : String(v);
          vals.push(s.replace(/\|/g, "\\|").replace(/\n/g, " ").trim());
        }
        rows.push("| " + vals.join(" | ") + " |");
        if (rows.length === 1) rows.push("| " + Array(vals.length).fill("---").join(" | ") + " |");
      });
      if (rows.length) out.push("## Sheet：" + String(ws.name || "Sheet1") + "\n" + rows.join("\n"));
    });
    return { text: agentClamp(out.join("\n\n")), meta: { sheets: (wb.worksheets || []).length } };
  },
  async parsePptx(ab) {
    const D = window.__DocLibs;
    if (!D || !D.JSZip) return { ok: false, error: "PPTX 解析库未加载" };
    const z = await D.JSZip.loadAsync(ab);
    const files = Object.keys(z.files || {}).filter(n => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => (parseInt(a.match(/slide(\d+)/)[1], 10) || 0) - (parseInt(b.match(/slide(\d+)/)[1], 10) || 0));
    const out = [];
    for (let i = 0; i < Math.min(files.length, 80); i++) {
      const xml = await z.file(files[i]).async("string");
      let doc = null;
      try { doc = new DOMParser().parseFromString(xml, "application/xml"); } catch (e) { }
      const ns = "http://schemas.openxmlformats.org/drawingml/2006/main";
      const nodes = doc ? doc.getElementsByTagNameNS(ns, "t") : [];
      const lines = [];
      for (let k = 0; k < nodes.length; k++) { const t = String(nodes[k].textContent || "").trim(); if (t) lines.push(t); }
      if (lines.length) out.push("## 第 " + (i + 1) + " 页\n" + lines.join("\n"));
    }
    return { text: agentClamp(out.join("\n\n")), meta: { slides: files.length } };
  }
};
function agentAbToDataUrl(ab, mime) {
  const u8 = new Uint8Array(ab || []);
  let bin = "";
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return "data:" + (mime || "application/octet-stream") + ";base64," + btoa(bin);
}
function agentDataUrlToAb(dataUrl) {
  const m = /^data:([^;]*);base64,([\s\S]*)$/.exec(String(dataUrl || ""));
  if (!m) return new ArrayBuffer(0);
  const raw = atob(m[2]), u = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
  return u.buffer;
}
function agentReadAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result || ""));
    rd.onerror = () => reject(new Error("文件读取失败"));
    rd.readAsDataURL(file);
  });
}

/* ===== 本地 OCR 兜底（按需加载 Tesseract.js，不进单文件主包） ===== */
let _tessPromise = null;
function agentLoadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (_tessPromise) return _tessPromise;
  _tessPromise = new Promise((resolve, reject) => {
    try {
      const sc = document.createElement("script");
      sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js";
      sc.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error("本地 OCR 未就绪"));
      sc.onerror = () => reject(new Error("本地 OCR 脚本加载失败（首次使用需联网下载）"));
      document.head.appendChild(sc);
    } catch (e) { reject(e); }
  });
  return _tessPromise;
}
async function agentLocalOcr(dataUrl, lang) {
  const T = await agentLoadTesseract();
  const r = await T.recognize(dataUrl, lang || "chi_sim+eng");
  return String((r && r.data && r.data.text) || "").trim();
}
async function agentOcrOne(dataUrl, pageNo, signal) {
  const to = (p, ms) => Promise.race([p, new Promise((_, rej) => {
    const t = setTimeout(() => rej(new Error("单页 OCR 超时")), ms || AGENT_OCR_TIMEOUT);
    if (signal && signal.addEventListener) signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("已停止")); }, { once: true });
  })]);
  let err = "";
  if (aiReady()) {
    try {
      const r = await to(aiOcrImage(dataUrl, "请识别这一页的全部文字，保留段落与换行，只输出原文。"));
      if (r && r.ok) return { ok: true, text: r.text, engine: "vision:" + aiVisionName(), lowConf: agentWordCount(r.text) < 8 };
      err = String((r && r.error) || "视觉模型识别失败");
    } catch (e) { err = String((e && e.message) || e); }
  }
  if (aiCfgState.ocrLocal) {
    try {
      const t = await to(agentLocalOcr(dataUrl));
      if (t) return { ok: true, text: t, engine: "tesseract", lowConf: agentWordCount(t) < 8 };
      err = "本地 OCR 未识别出文字";
    } catch (e) { err = String((e && e.message) || e); }
  }
  try { appLog("文档解析", "OCR 失败：" + err + (pageNo ? "（第 " + pageNo + " 页）" : ""), { source: "OCR", code: "ocr-fail" }); } catch (e) { }
  return { ok: false, error: err || "未配置视觉模型 / 本地 OCR" };
}

/* ===== 逐页解析 + OCR + 按页缓存 + 进度 ===== */
async function agentParseOnePage(item, ctx) {
  const { docId, name, prefix, notes, signal } = ctx;
  const cacheId = ctx.cacheId || docId;
  if (!item.scanned) {
    await agentDocCacheSet(cacheId, item.page, { page: item.page, text: item.text, scanned: false, engine: "text" });
    return "【第 " + item.page + " 页】\n" + item.text;
  }
  const cached = await agentDocCacheGet(cacheId, item.page);
  if (cached && cached.text) {
    const mark = cached.lowConf ? "\n⚠ 置信度低，请核对原页" : "";
    return "【第 " + item.page + " 页 OCR · 缓存】【p." + item.page + "】\n" + cached.text + mark;
  }
  const r = await agentOcrOne(item.image, item.page, signal);
  if (!r.ok) {
    notes.push((prefix || name) + " 第 " + item.page + " 页 OCR 未成功：" + r.error);
    return "";
  }
  const mark = r.lowConf ? "\n⚠ 置信度低，请核对原页" : "";
  await agentDocCacheSet(cacheId, item.page, { page: item.page, text: r.text, scanned: true, engine: r.engine, lowConf: r.lowConf });
  return "【第 " + item.page + " 页 OCR】【p." + item.page + "】\n" + r.text + mark;
}
async function agentParseZipEntries(z, selected, ctx) {
  const names = selected && selected.length ? selected : (ctx.prepAccepted || []);
  const blocks = [], notes = [], pagesDetail = [], thumbs = [];
  let total = 0, uncomp = 0;
  for (const n of names) {
    if (ctx.signal && ctx.signal.aborted) break;
    if (total >= AGENT_ZIP_MAX_FILES) { notes.push("压缩包文件数超过 " + AGENT_ZIP_MAX_FILES + " 个，其余已跳过"); break; }
    const ent = z.file(n);
    if (!ent) continue;
    const buf = await ent.async("arraybuffer");
    uncomp += buf.byteLength;
    if (uncomp > AGENT_ZIP_MAX_UNCOMP || buf.byteLength > AGENT_PARSE_MAX) { notes.push("「" + n + "」解压后超限，已跳过"); continue; }
    const sub = { name: n.split("/").pop(), size: buf.byteLength, mime: "", _ab: buf };
    const subParts = [];
    const p = await DocKit.parse(sub, { ab: buf, signal: ctx.signal, onPage: ctx.onPage ? async item => {
      const t = await ctx.onPage(item, n);
      if (t) subParts.push(t);
      item.image = null; item.thumb = null;
    } : undefined });
    if (!p.ok) { notes.push("「" + n + "」解析失败：" + p.error); continue; }
    if (p.text) subParts.unshift(String(p.text).trim());
    if (p.images && p.images.length) {
      for (const im of p.images) {
        const r = await agentOcrOne(im.dataUrl, im.page, ctx.signal);
        if (r.ok) subParts.push("【第 " + im.page + " 页 OCR】\n" + r.text);
        else notes.push("「" + n + "」第 " + im.page + " 页 OCR 未成功：" + r.error);
      }
    }
    if (subParts.length) {
      blocks.push("--- 压缩包内：" + n + " ---\n" + agentClamp(subParts.join("\n\n"), AGENT_MAX_TEXT));
      (p.pagesDetail || []).forEach(d => pagesDetail.push({ page: pagesDetail.length + 1,
        text: "【" + n + " · p." + d.page + "】\n" + (d.text || ""), scanned: !!d.scanned, words: d.words,
        thumb: d.thumb || "", origin: n, originPage: d.page }));
      (p.thumbs || []).forEach(t => thumbs.push({ page: t.page, dataUrl: t.dataUrl, origin: n }));
      total++;
    }
  }
  return { blocks, notes, count: total, pagesDetail, thumbs };
}
async function agentParseAndOcrFiles(files, opt) {
  opt = opt || {};
  const blocks = [], notes = [], docs = [];
  const docId = opt.docId || agentDocId((files[0] && files[0].name) || "文档", (files[0] && files[0].size) || 0, 0);
  const signal = opt.signal || null;
  const pagesSet = opt.pages instanceof Set ? opt.pages : null;
  let progressDone = 0, progressTotal = 0;
  const prog = (label) => { try { if (opt.onProgress) opt.onProgress({ done: progressDone, total: progressTotal, label }); } catch (e) { } };
  for (const f of files) {
    if (signal && signal.aborted) break;
    const name = (f && f.name) || "文件";
    const ext = agentExt(name);
    const ab = (f && f._ab) || (f && typeof f.arrayBuffer === "function" ? await f.arrayBuffer() : null);
    if (ext === "zip") {
      const Z = DZip();
      if (!Z || !ab) { notes.push("「" + name + "」ZIP 解析库未加载"); continue; }
      const z = await Z.loadAsync(ab);
      const prep = (f && f.prep) || null;
      const r = await agentParseZipEntries(z, opt.zip, {
        prepAccepted: prep ? (prep.accepted || []).map(x => x.name) : [], signal,
        onPage: async (item, subName) => {
          progressTotal++;
          const t = await agentParseOnePage(item, { docId, cacheId: docId + "@" + subName, name: name + " / " + subName,
            prefix: name + " / " + subName, notes, signal });
          progressDone++; prog();
          return t ? "【" + subName + "】" + t : "";
        }
      });
      notes.push(...r.notes);
      if (r.blocks.length) {
        blocks.push("--- 文件：" + name + "（ZIP 压缩包，" + r.count + " 个文件）---\n" + agentClamp(r.blocks.join("\n\n"), AGENT_MAX_TEXT));
        docs.push({ docId, name, kind: "ZIP 压缩包", size: ab.byteLength, pages: r.pagesDetail.length,
          totalPages: r.pagesDetail.length, textPages: r.pagesDetail.filter(d => !d.scanned).length,
          scannedPages: r.pagesDetail.filter(d => d.scanned).length, parsedPages: r.count,
          pagesDetail: r.pagesDetail, thumbs: r.thumbs });
      }
      continue;
    }
    const parts = [];
    const p = await DocKit.parse(f, { ab, pages: pagesSet, maxPages: opt.maxPages, signal, onPage: async (item) => {
      progressTotal++;
      const t = await agentParseOnePage(item, { docId, name, prefix: name, notes, signal });
      if (t) parts.push(t);
      progressDone++; prog();
      item.image = null; item.thumb = null;
    } });
    if (!p.ok) { notes.push("「" + name + "」本地解析失败：" + (p.error || "未知原因")); continue; }
    if (p.images && p.images.length) {
      for (const im of p.images) {
        progressTotal++;
        const r = await agentOcrOne(im.dataUrl, im.page, signal);
        if (r.ok) parts.push("【第 " + im.page + " 页 OCR】\n" + r.text);
        else notes.push(name + (im.page ? " 第 " + im.page + " 页" : "") + " OCR 未成功：" + r.error);
        progressDone++; prog();
      }
    }
    /* PDF 逐页回调时已产出全部正文，这里只对非 PDF（文本/Office/CSV 等）补一次 unshift，避免重复 */
    if (p.text && !(p.meta && p.meta.parsedPages)) parts.unshift(String(p.text).trim());
    if (parts.length) {
      const body = agentClamp(parts.join("\n\n"), AGENT_MAX_TEXT);
      blocks.push("--- 文件：" + p.name + "（" + p.kind + "，" + body.length + " 字符）---\n" + body);
      const meta = p.meta || {};
      const detail = (p.pagesDetail && p.pagesDetail.length) ? p.pagesDetail
        : [{ page: 1, text: body, scanned: false, words: agentWordCount(body), thumb: "" }];
      docs.push({ docId, name: p.name, kind: p.kind, size: p.size || 0, pages: meta.pages || detail.length,
        totalPages: meta.pages || detail.length, textPages: meta.textPages || detail.length, scannedPages: meta.scannedPages || 0,
        parsedPages: meta.parsedPages || detail.length, pagesDetail: detail, thumbs: p.thumbs || [] });
    } else notes.push("「" + p.name + "」没有可提取的文字内容");
  }
  if (notes.length) {
    try { appLog("文档解析", notes.join("；"), { source: "文档解析", code: "parse-note" }); } catch (e) { }
  }
  return { blocks, notes, docs, docId };
}

/* ===== 原生 API file 上传（仅小文件）与不支持时的自动降级 ===== */
function agentNativeFileParts(files) {
  return (files || []).map(f => ({
    type: "file",
    file: { filename: String(f.name || "document"), file_data: String(f.dataUrl || "") }
  }));
}
function agentFileUnsupported(r) {
  const st = r && r.status;
  if (!st || (st !== 400 && st !== 404 && st !== 413 && st !== 415 && st !== 422)) return false;
  const msg = String((r && r.error) || "");
  if (st === 413) return true;
  return /file|content[_ ]?type|multimodal|unsupported|not supported|invalid.*content|attachment|media|document|pdf|part|too large/i.test(msg);
}
function agentAddDocFiles(files) {
  const arr = [...files].filter(f => f && !/^image\//.test(f.type || "")).slice(0, 6);
  if (!arr.length) return;
  const lim = agentParseLimit();
  let added = 0;
  arr.forEach(f => {
    const name = f.name || "文件";
    if (f.size > lim) { toast("「" + name + "」超过 " + Math.round(lim / 1048576) + "MB 上限，已跳过；可先拆分或只挑需要的页"); return; }
    const att = { type: "file", name, size: f.size || 0, mime: f.type || "", file: f, status: "checking", prep: null };
    aiAtt.push(att); added++;
    Promise.resolve().then(() => agentPrecheckFile(att)).then(prep => {
      att.prep = prep; att.status = prep && prep.error ? "error" : "ready";
      aiRenderAtt(); agentRenderPrep();
    }).catch(e => {
      att.status = "error"; att.prepError = String((e && e.message) || e);
      aiRenderAtt(); agentRenderPrep();
    });
  });
  if (added) {
    aiRenderAtt(); agentRenderPrep(); agentDocBindPrep();
    if (!aiOpen) aiToggle(true);
    toast("已添加 " + added + " 个文件，正在预检（不上传、不占上下文）");
    setTimeout(() => { const i = $("#aiInput"); if (i) try { i.focus(); } catch (e) { } }, 60);
  }
}
async function agentSendFilesTurn(files, text, quotes, imgs, inp, opt) {
  opt = opt || {};
  const metas = files.map(f => ({ name: f.name || "文件", size: f.size || 0, mime: f.mime || "", kind: agentFileKind(f.name, f.mime),
    dataUrl: f.dataUrl, file: f.file, prep: f.prep, _ab: f._ab }));
  const prompt = text || (imgs.length ? "（请识别图片里的文字并显示到主界面）" : "（请阅读我上传的文件并回答）");
  const msg = {
    role: "user", content: prompt,
    ctx: quotes && quotes.length ? quotes.map(q => ({ type: q.type, text: q.text, mean: q.mean || "", en: q.en || "", zh: q.zh || "" })) : undefined,
    imgs: imgs && imgs.length ? imgs : undefined,
    files: metas.map(m => ({ name: m.name, size: m.size, kind: m.kind })),
    t: Date.now()
  };
  aiMsgs.push(msg); if (imgs && imgs.length) aiLastImgs = imgs;
  aiAtt = []; aiRenderAtt(); agentRenderPrep(); if (inp) inp.value = ""; aiRender();
  const asst = { role: "assistant", content: "", tools: [], pending: true, t: Date.now() };
  aiMsgs.push(asst); aiRender();
  aiSetBusyUi(true); aiAbort = new AbortController();
  const ctrl = aiAbort;
  agentDocCancel = false;
  try {
    const canDirect = aiCfgState.fileApi !== false && !aiCfgState.fileApiUnsupported && !String(aiCfgState.extDocUrl || "").trim()
      && metas.length === 1 && metas[0].size <= AGENT_DIRECT_MAX && agentExt(metas[0].name) !== "zip"
      && !(metas[0].prep && metas[0].prep.scannedEstimate > 0);
    if (canDirect) {
      if (!metas[0].dataUrl) metas[0].dataUrl = await agentReadAsDataUrl(metas[0].file || metas[0]);
      const msgs = aiApiHistory();
      let last = null;
      for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === "user") { last = msgs[i]; break; }
      if (last) {
        const t = typeof last.content === "string" ? last.content : "";
        const parts = [{ type: "text", text: t || "（请阅读附件）" }].concat(agentNativeFileParts([metas[0]]));
        if (imgs && imgs.length && aiCfgState.visionSend !== false) {
          imgs.forEach(im => parts.push({ type: "image_url", image_url: { url: im.dataUrl } }));
        }
        last.content = parts;
      }
      const r = await aiReq(msgs, { tools: aiUsesTools() ? AI_TOOLS : undefined, tool_choice: "auto", signal: ctrl.signal });
      if (r.ok) {
        if (r.toolCalls && r.toolCalls.length) {
          msgs.push({ role: "assistant", content: r.content || "", tool_calls: r.toolCalls.map(tc => ({ id: tc.id, type: "function", function: { name: tc.name, arguments: tc.argsRaw || "{}" } })) });
          const loop = await aiAgentLoop(asst, ctrl.signal, msgs);
          if (loop.content) asst.content = loop.content;
          if (loop.error && !asst.content) asst.err = AI_GENERIC_ERR;
        } else {
          asst.content = String(r.content || "").trim();
        }
        return;
      }
      if (agentFileUnsupported(r)) {
        aiCfgState.fileApiUnsupported = true;
        saveAiCfg();
        try { appLog("文档解析", "当前模型不支持原生 file 上传（" + String(r.error || "").slice(0, 160) + "），已自动改用本地解析", { source: "文档解析", code: "file-api-unsupported" }); } catch (e) { }
        toast("当前模型不支持原生文件上传，已自动改用本地解析");
      } else {
        if (r.aborted) { asst.content = asst.content || "（已停止）"; return; }
        asst.err = AI_GENERIC_ERR;
        return;
      }
    }
    /* 本地解析：预检 → 估算 → 逐页流式 OCR + 缓存 → 外部挂载 + 命中页注入 */
    const prep = metas[0] && metas[0].prep;
    const est = agentDocEstimate(prep, opt.pages);
    if (est) agentDocProg({ done: 0, total: prep && prep.type === "pdf" ? (opt.pages ? opt.pages.size : Math.min(prep.pages || 0, prep.scanLimited ? AGENT_SCAN_MAX_PAGES : (prep.pages || 0))) : 0, label: est, active: true });
    agentDocBindPrep();
    const defaultMaxPages = (!opt.pages && prep && prep.type === "pdf" && prep.scanLimited) ? AGENT_SCAN_MAX_PAGES : undefined;
    const parsed = await agentParseAndOcrFiles(metas, {
      pages: opt.pages, zip: opt.zip, maxPages: defaultMaxPages, signal: ctrl.signal,
      onProgress: info => { if (info.total) agentDocProg({ done: info.done, total: info.total, label: info.label || ("已解析 " + info.done + " / " + info.total + " 页 · 进度自动缓存"), active: true }); else if (info.label) agentDocProg({ done: 0, total: 0, label: info.label, active: true }); }
    });
    agentDocProg(null);
    const d0 = parsed.docs[0] || null;
    const docId = d0 ? d0.docId : parsed.docId;
    let doc = d0 ? Object.assign({}, d0, { docId }) : { docId, name: (metas[0] && metas[0].name) || "文件", kind: (metas[0] && metas[0].kind) || "文档", pages: 1, textPages: parsed.blocks.length ? 1 : 0, scannedPages: 0, parsedPages: 1, pagesDetail: [], thumbs: [] };
    if (parsed.docs.length > 1) {
      const detail = [], thumbs = [];
      parsed.docs.forEach((d, k) => {
        (d.pagesDetail || []).forEach(p => detail.push({ page: detail.length + 1, text: "【" + d.name + " · p." + p.page + "】\n" + (p.text || ""), scanned: !!p.scanned, words: p.words, thumb: p.thumb || "" }));
        (d.thumbs || []).forEach(t => thumbs.push({ page: t.page, dataUrl: t.dataUrl }));
      });
      doc = Object.assign({}, doc, { name: (metas[0] && metas[0].name) + " 等 " + metas.length + " 个文件",
        pages: detail.length, totalPages: detail.length, parsedPages: detail.length, pagesDetail: detail, thumbs });
    }
    agentDocSaveMeta(doc);
    if (parsed.blocks.length) {
      const summary = agentDocSummary(doc);
      msg.content = prompt + "\n\n" + summary;
      msg.docId = docId; msg.docName = doc.name;
      /* 只注入目录 + 命中页（≤8000 字），全文留在文档存储里由 read_file 按需取页 */
      const block = "\n\n【本次文档上下文（仅命中页，全文已挂载，可用 read_file 按页读取）】\n"
        + agentClamp(parsed.blocks.join("\n\n"), 8000);
      if (parsed.notes.length) msg.content += "\n\n【解析提示】\n" + parsed.notes.join("；");
      aiRender();
      const msgs2 = aiApiHistory({ extraDocText: block });
      if (aiUsesTools()) {
        const r = await aiAgentLoop(asst, ctrl.signal, msgs2);
        if (r.content) asst.content = r.content;
        if (r.error && !asst.content) asst.err = AI_GENERIC_ERR;
      } else {
        const r = await aiReqStream(msgs2, d => { asst.content += d; aiLiveStream(asst); }, { signal: ctrl.signal });
        if (r.ok) { if (!asst.content && r.content) asst.content = r.content; }
        else if (r.aborted) asst.content = asst.content || "（已停止）";
        else asst.err = AI_GENERIC_ERR;
      }
    } else {
      msg.content = prompt + "\n\n【解析提示】未提取到可用文字：" + (parsed.notes.join("；") || "空文件");
      const msgs2 = aiApiHistory();
      const r = await aiReq(msgs2, { signal: ctrl.signal });
      if (r.ok) asst.content = String(r.content || "").trim();
      else if (r.aborted) asst.content = "（已停止）";
      else asst.err = AI_GENERIC_ERR;
    }
  } catch (e) {
    try { appLog("文档解析", String((e && e.stack) || e), { source: "文档解析", code: "exception" }); } catch (e2) { }
    asst.err = AI_GENERIC_ERR;
  } finally {
    agentDocProg(null);
    (aiAtt || []).forEach(a => { if (a && a._ab) a._ab = null; });
    asst.pending = false; aiAbort = null; aiSetBusyUi(false); aiSaveChat(); aiRender();
  }
}

/* ===== 设置弹窗「文档解析」页 ===== */
function agentFileApiStateText() {
  if (aiCfgState.fileApi === false) return '<span class="ql-dot off"></span><span>已关闭：始终使用本地解析 + 视觉模型 OCR。</span>';
  if (aiCfgState.fileApiUnsupported) return '<span class="ql-dot off"></span><span>当前模型已探测为<b>不支持原生 file 上传</b>，自动使用本地解析 + 视觉模型 OCR。更换支持 file 的模型后可点下方按钮重新探测。</span>';
  return '<span class="ql-dot on"></span><span>原生文件上传已启用：<b>≤8MB 且非扫描 PDF / ZIP</b> 时直传原文件；大文件自动走预检 + 逐页解析 + 按页缓存，不撑爆上下文。</span>';
}
function renderSetDoc() {
  const f = $("#setFileApi"); if (f) f.checked = aiCfgState.fileApi !== false;
  const o = $("#setOcrLocal"); if (o) o.checked = !!aiCfgState.ocrLocal;
  const vb = $("#setVisionBase"); if (vb && document.activeElement !== vb) vb.value = aiCfgState.visionBase || "";
  const vk = $("#setVisionKey"); if (vk && document.activeElement !== vk) { vk.value = aiCfgState.visionKey || ""; vk.type = "password"; }
  const vke = $("#setVisionKeyEye"); if (vke) vke.textContent = "显示";
  const vm = $("#setVisionModel"); if (vm && document.activeElement !== vm) vm.value = aiCfgState.vision || "";
  const eu = $("#setExtDocUrl"); if (eu && document.activeElement !== eu) eu.value = aiCfgState.extDocUrl || "";
  const ek = $("#setExtDocKey"); if (ek && document.activeElement !== ek) ek.value = aiCfgState.extDocKey || "";
  const st = $("#setFileApiState"); if (st) st.innerHTML = agentFileApiStateText();
}
function agentDocBind() {
  const eye = $("#setVisionKeyEye");
  if (eye) eye.onclick = () => {
    const k = $("#setVisionKey"); if (!k) return;
    const show = k.type === "password"; k.type = show ? "text" : "password"; eye.textContent = show ? "隐藏" : "显示";
  };
  const rst = $("#setFileApiReset");
  if (rst) rst.onclick = () => {
    aiCfgState.fileApiUnsupported = false; aiCfgState.fileApi = true; saveAiCfg(); renderSetDoc();
    toast("已恢复原生文件上传探测：小文件（≤8MB）会先尝试 API file 接口");
  };
  const cancel = $("#setDocCancel"); if (cancel) cancel.onclick = () => closeSettings();
  const save = $("#setDocSave");
  if (save) save.onclick = () => {
    aiCfgFromUi();
    saveAiCfg();
    if (typeof renderSetAiForm === "function") renderSetAiForm();
    renderSetDoc();
    closeSettings();
    toast("文档解析设置已保存（视觉模型：" + aiVisionName() + " · 原生上传：" + (aiCfgState.fileApi === false ? "关闭" : (aiCfgState.fileApiUnsupported ? "自动降级" : "小文件优先")) + "）");
  };
}

/* ===== AI_TOOLS 追加：read_file（本地路径 / URL / 内联文本 / 已挂载文档按页取） ===== */
AI_TOOLS.push({
  type: "function",
  function: {
    name: "read_file",
    description: "读取并解析文档内容：支持已挂载文档的按页/关键词读取（docId + page / from / to / query）、本地绝对路径（path，仅桌面版）、网页地址（url）或直接给出的文本（text）。可处理 PDF（文字型 / 图片扫描型）、DOCX、XLSX、PPTX、TXT、CSV、MD、JSON、ZIP 与图片；扫描页会调用视觉模型或本地 OCR 识别并缓存。用户说『读一下这个 PDF / 表格 / 文档 / 文件 / 第几页 / 识别这段文本』时调用，不要只回答『我看不到文件』。",
    parameters: {
      type: "object",
      properties: {
        docId: { type: "string", description: "已挂载文档的 ID，形如 doc_xxx；由上传文件时的【已挂载文档】提供" },
        page: { type: "integer", description: "读取指定页码（从 1 开始）" },
        from: { type: "integer", description: "起始页码，与 to 合用读取连续范围" },
        to: { type: "integer", description: "结束页码，与 from 合用" },
        query: { type: "string", description: "关键词检索：返回最相关的 3~5 页原文，适合大文档精准定位" },
        path: { type: "string", description: "本机文件绝对路径（仅桌面版可用，≤30MB），如 C:\\Users\\me\\Desktop\\notes.pdf" },
        url: { type: "string", description: "http/https 文件地址或网页地址" },
        text: { type: "string", description: "用户直接粘贴的文本内容（各种文本识别，无需文件）" },
        prompt: { type: "string", description: "可选：读完后的处理要求，如『总结要点并加入生词』" }
      },
      required: []
    }
  }
});
async function agentToolReadFile(args) {
  args = args && typeof args === "object" ? args : {};
  if (args.text) {
    const t = String(args.text);
    return { ok: true, name: "内联文本", kind: "文本", chars: t.length, text: agentClamp(t, AGENT_TOOL_TEXT) };
  }
  if (args.docId) {
    const doc = await agentDocGet(String(args.docId));
    if (!doc) return { error: "未找到该文档（ID " + args.docId + "）；请重新上传文件" };
    const detail = (doc.pagesDetail || []).slice();
    if (!detail.length) {
      const cached = await agentDocCacheGet(doc.docId, parseInt(args.page, 10) || 1);
      if (cached && cached.text) return { ok: true, docId: doc.docId, name: doc.name, page: cached.page, chars: cached.text.length, text: agentClamp(cached.text, AGENT_TOOL_TEXT) };
      return { error: "该文档没有按页索引，请重新上传并解析" };
    }
    const q = String(args.query || "").trim();
    let picked;
    if (q) picked = agentDocSearch(doc, q, 5);
    else if (args.page) picked = detail.filter(d => d.page === parseInt(args.page, 10));
    else if (args.from || args.to) {
      const a = Math.max(1, parseInt(args.from, 10) || 1), b = Math.min(detail.length, parseInt(args.to, 10) || a);
      picked = detail.filter(d => d.page >= a && d.page <= b);
    } else picked = detail.slice(0, 3);
    if (!picked.length) return { error: "没有匹配的页面（共 " + detail.length + " 页）" };
    const body = picked.map(d => "【第 " + d.page + " 页】【p." + d.page + "】\n" + (d.text || "（扫描页，需重新 OCR 或查看原图）")).join("\n\n");
    return { ok: true, docId: doc.docId, name: doc.name, pages: picked.map(d => d.page), chars: body.length,
      text: agentClamp(body, AGENT_TOOL_TEXT), totalPages: doc.totalPages || detail.length };
  }
  if (args.url) {
    const r = await agentWebFetch(String(args.url), { maxChars: AGENT_TOOL_TEXT });
    if (r && r.error) return { error: r.error };
    return { ok: true, name: r.title || args.url, kind: "网页", url: r.url, chars: r.chars, text: r.text };
  }
  if (args.path) {
    const p = String(args.path);
    const d = window.artDesktop;
    if (!d || typeof d.readLocalFile !== "function") return { error: "当前是浏览器页面，不能读取本机绝对路径；请点输入框下方「文件」按钮上传，或把内容直接粘贴到对话里。" };
    const fd = await Promise.resolve().then(() => d.readLocalFile(p));
    if (!fd || fd.error) return { error: String((fd && fd.error) || "读取本地文件失败") };
    const parsed = await agentParseAndOcrFiles([fd]);
    if (!parsed.blocks.length) return { error: "未能从文件中提取文字：" + (parsed.notes.join("；") || "空文件") };
    const text = parsed.blocks.join("\n\n");
    const docId = agentDocId(fd.name, fd.size, 0);
    if (parsed.docs && parsed.docs[0]) { const dd = Object.assign({}, parsed.docs[0], { docId }); agentDocSaveMeta(dd); }
    return { ok: true, docId, name: fd.name || p, kind: agentFileKind(fd.name, fd.mime), chars: text.length, text: agentClamp(text, AGENT_TOOL_TEXT), notes: parsed.notes };
  }
  return { error: "请提供 docId（已挂载文档）、path（本地文件路径）、url（网页地址）或 text（文本内容）；也可以直接在对话里点「文件」上传。" };
}
function agentRunTool(name, args) {
  if (name === "read_file") return agentToolReadFile(args);
  if (name === "web_search" || name === "web_open") return agentWebTool(name, args);
  return undefined;
}
function agentToolMeta(name, args, out) {
  const err = out && out.error;
  if (name === "read_file") return { label: "读取文档", brief: err ? String(err).slice(0, 70) : String((out && out.name) || "文件") + " · " + ((out && out.chars) || 0) + " 字" + (out && out.pages ? "（p." + out.pages.join(",") + "）" : "") };
  if (name === "web_search") return { label: "联网搜索", brief: err ? String(err).slice(0, 70) : "「" + String((args && args.query) || "").slice(0, 30) + "」找到 " + ((out && out.results || []).length) + " 条" };
  if (name === "web_open") return { label: "后台浏览器抓取", brief: err ? String(err).slice(0, 70) : String((out && out.url) || "").slice(0, 50) + " · " + ((out && out.chars) || 0) + " 字" };
  return null;
}
function agentSysPrompt() {
  return "\n9. 文件与联网：用户发来文件（PDF/表格/Word/PPT/TXT/ZIP/图片）或给出路径/网址/文本时，先用 read_file 读实际内容再答，勿猜测（扫描件可走视觉模型或本地 OCR）；查最新资料用 web_search，再用 web_open 读正文并附来源链接。"
    + "\n10. 大文件以【已挂载文档】形式提供，对话里只放摘要与命中页；回答具体问题时务必用 read_file(docId, query/page/from/to) 核对原文，并附【p.页码】出处。找不到证据就明确说未找到并说明已查页码，不要编造。";
}
function agentInit() {
  window.__artAgentKit = {
    DocKit, AI_TOOLS,
    agentParseAndOcrFiles, agentNativeFileParts, agentFileUnsupported,
    agentWebSearch, agentWebFetch, agentHtmlToMd, agentFileKind,
    aiVisionCfg, aiCfgState, aiOcrImage, agentToolMeta, agentRunTool,
    sendFiles: agentSendFilesTurn, sendNow: aiSendNow,
    setAtt: (x) => { aiAtt = x; aiRenderAtt(); agentRenderPrep(); }, getAtt: () => aiAtt,
    getMsgs: () => aiMsgs, agentDocStore, agentDocGet, agentDocSearch
  };
  try { agentDocBind(); agentDocBindPrep(); } catch (e) { }
  try { if (typeof agentWebInit === "function") agentWebInit(); } catch (e) { }
}
