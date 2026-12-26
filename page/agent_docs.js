/* =====================================================================
   文章精读 · Agent 文档能力（内联进主 IIFE，共享 aiCfgState / aiReq / AI_TOOLS 等）
   1) DocKit：纯前端解析 TXT / MD / CSV / JSON / DOCX / XLSX / PPTX / PDF / 图片
   2) 原生 API file 上传优先：OpenAI 兼容 chat/completions content[type=file]
      （filename + file_data base64）；模型不支持时自动探测并降级本地解析 + 视觉模型 OCR
   3) 独立视觉模型（Base URL / Key / 模型）与可选本地 OCR 兜底
   4) AI_TOOLS 追加 read_file；设置弹窗「文档解析」页
   ===================================================================== */
const AGENT_MAX_FILE = 30 * 1024 * 1024;
const AGENT_MAX_TEXT = 120000;
const AGENT_TOOL_TEXT = 26000;
const AGENT_EXTS = {
  pdf: "PDF 文档", docx: "Word 文档", doc: "Word 文档", xlsx: "Excel 表格", xls: "Excel 表格",
  pptx: "PowerPoint", ppt: "PowerPoint", txt: "文本", md: "Markdown", csv: "CSV 表格",
  json: "JSON", log: "文本", xml: "文本", rtf: "富文本"
};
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
  return s.length > lim ? s.slice(0, lim) + "\n…（内容过长，已截断）" : s;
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

const DocKit = {
  /* 统一入口：接受 {name,mime,size,dataUrl} 或 File */
  async parse(file) {
    const name = String((file && file.name) || "未命名文件");
    const mime = String((file && file.mime) || (file && file.type) || "");
    const size = (file && file.size) || 0;
    try {
      if (size > AGENT_MAX_FILE) return { ok: false, name, error: "文件超过 30MB 上限" };
      let ab = null, dataUrl = file && file.dataUrl || "";
      if (file && typeof file.arrayBuffer === "function") {
        ab = await file.arrayBuffer();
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
      if (ext === "pdf" || mime === "application/pdf") return Object.assign(base, await this.parsePdf(ab));
      if (ext === "docx" || mime.includes("wordprocessingml")) return Object.assign(base, await this.parseDocx(ab));
      if (ext === "doc") return { ok: false, name, kind, error: "旧版 .doc 请先另存为 .docx 或 PDF 后上传" };
      if (ext === "xlsx" || ext === "xlsm" || mime.includes("spreadsheetml")) return Object.assign(base, await this.parseXlsx(ab));
      if (ext === "xls") return { ok: false, name, kind, error: "旧版 .xls 请先另存为 .xlsx 或 CSV 后上传" };
      if (ext === "pptx" || mime.includes("presentationml")) return Object.assign(base, await this.parsePptx(ab));
      if (ext === "csv" || ext === "tsv") {
        const d = agentDecodeText(new Uint8Array(ab));
        const sep = ext === "tsv" ? "\t" : ",";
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
  async parsePdf(ab) {
    const D = window.__DocLibs;
    if (!D || !D.pdfjs) return { ok: false, error: "PDF 解析库未加载" };
    D.ensurePdfWorker();
    const doc = await D.pdfjs.getDocument({ data: new Uint8Array(ab), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true }).promise;
    const pages = [], images = [];
    let scanned = 0;
    const total = Math.min(doc.numPages || 0, 60);
    for (let i = 1; i <= total; i++) {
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
      if (t.length >= 8) {
        pages.push("【第 " + i + " 页】\n" + t);
      } else if (images.length < 8) {
        try {
          const vp = pg.getViewport({ scale: 1.5 });
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
          const cx = cv.getContext("2d");
          cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
          await pg.render({ canvasContext: cx, viewport: vp }).promise;
          images.push({ page: i, dataUrl: cv.toDataURL("image/jpeg", 0.85) });
          scanned++;
        } catch (e) { }
      }
      try { pg.cleanup(); } catch (e) { }
    }
    try { doc.destroy(); } catch (e) { }
    return { text: agentClamp(pages.join("\n\n")), images, scannedPages: scanned, meta: { pages: doc.numPages, textPages: pages.length, scannedPages: scanned } };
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
async function agentOcrOne(dataUrl, pageNo) {
  let err = "";
  if (aiReady()) {
    const r = await aiOcrImage(dataUrl, "请识别这一页的全部文字，保留段落与换行，只输出原文。");
    if (r && r.ok) return { ok: true, text: r.text, engine: "vision:" + aiVisionName() };
    err = String((r && r.error) || "视觉模型识别失败");
  }
  if (aiCfgState.ocrLocal) {
    try {
      const t = await agentLocalOcr(dataUrl);
      if (t) return { ok: true, text: t, engine: "tesseract" };
      err = "本地 OCR 未识别出文字";
    } catch (e) { err = String((e && e.message) || e); }
  }
  try { appLog("文档解析", "OCR 失败：" + err + (pageNo ? "（第 " + pageNo + " 页）" : ""), { source: "OCR", code: "ocr-fail" }); } catch (e) { }
  return { ok: false, error: err || "未配置视觉模型 / 本地 OCR" };
}
async function agentParseAndOcrFiles(files) {
  const blocks = [], notes = [];
  for (const f of files) {
    const p = await DocKit.parse(f);
    if (!p.ok) { notes.push("「" + (f.name || "文件") + "」本地解析失败：" + (p.error || "未知原因")); continue; }
    let body = String(p.text || "").trim();
    if (p.images && p.images.length) {
      const ocrParts = [];
      for (let i = 0; i < p.images.length; i++) {
        const im = p.images[i];
        const r = await agentOcrOne(im.dataUrl, im.page);
        if (r.ok) ocrParts.push((im.page ? "【第 " + im.page + " 页 OCR】\n" : "【图片 OCR】\n") + r.text);
        else notes.push((f.name || "文件") + (im.page ? " 第 " + im.page + " 页" : "") + " OCR 未成功：" + r.error);
      }
      if (ocrParts.length) body = (body ? body + "\n\n" : "") + ocrParts.join("\n\n");
    }
    if (body) blocks.push("--- 文件：" + p.name + "（" + p.kind + "，" + body.length + " 字符）---\n" + body);
    else notes.push("「" + p.name + "」没有可提取的文字内容");
  }
  if (notes.length) {
    try { appLog("文档解析", notes.join("；"), { source: "文档解析", code: "parse-note" }); } catch (e) { }
  }
  return { blocks, notes };
}

/* ===== 原生 API file 上传（优先）与不支持时的自动降级 ===== */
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
  let left = arr.length, added = 0;
  const fin = () => {
    if (--left > 0) return;
    if (added) {
      aiRenderAtt();
      if (!aiOpen) aiToggle(true);
      toast("已添加 " + added + " 个文件：发送后优先走大模型原生 file 接口，不支持则自动本地解析");
      setTimeout(() => { const i = $("#aiInput"); if (i) try { i.focus(); } catch (e) { } }, 60);
    }
  };
  arr.forEach(f => {
    if (f.size > AGENT_MAX_FILE) { toast("「" + (f.name || "文件") + "」超过 30MB，已跳过"); fin(); return; }
    agentReadAsDataUrl(f).then(url => {
      aiAtt.push({ type: "file", name: f.name || "文件", size: f.size || 0, mime: f.type || "", dataUrl: url });
      added++; fin();
    }).catch(() => { toast("「" + (f.name || "文件") + "」读取失败"); fin(); });
  });
}
async function agentSendFilesTurn(files, text, quotes, imgs, inp) {
  const metas = files.map(f => ({ name: f.name || "文件", size: f.size || 0, mime: f.mime || "", kind: agentFileKind(f.name, f.mime), dataUrl: f.dataUrl }));
  const prompt = text || (imgs.length ? "（请识别图片里的文字并显示到主界面）" : "（请阅读我上传的文件并回答）");
  const msg = {
    role: "user", content: prompt,
    ctx: quotes && quotes.length ? quotes.map(q => ({ type: q.type, text: q.text, mean: q.mean || "", en: q.en || "", zh: q.zh || "" })) : undefined,
    imgs: imgs && imgs.length ? imgs : undefined,
    files: metas.map(m => ({ name: m.name, size: m.size, kind: m.kind })),
    t: Date.now()
  };
  aiMsgs.push(msg); if (imgs && imgs.length) aiLastImgs = imgs;
  aiAtt = []; aiRenderAtt(); if (inp) inp.value = ""; aiRender();
  const asst = { role: "assistant", content: "", tools: [], pending: true, t: Date.now() };
  aiMsgs.push(asst); aiRender();
  aiSetBusyUi(true); aiAbort = new AbortController();
  const ctrl = aiAbort;
  try {
    const useNative = aiCfgState.fileApi !== false && !aiCfgState.fileApiUnsupported && !String(aiCfgState.extDocUrl || "").trim();
    if (useNative) {
      const msgs = aiApiHistory();
      let last = null;
      for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === "user") { last = msgs[i]; break; }
      if (last) {
        const t = typeof last.content === "string" ? last.content : "";
        const parts = [{ type: "text", text: t || "（请阅读附件）" }].concat(agentNativeFileParts(files));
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
    const parsed = await agentParseAndOcrFiles(files);
    const extDoc = String(aiCfgState.extDocUrl || "").trim();
    if (extDoc && parsed.blocks.length) {
      /* 可选：外部解析服务增强（docling-serve / MinerU） */
      try { appLog("文档解析", "已配置外部解析服务：" + extDoc.slice(0, 80), { source: "文档解析", code: "ext-doc" }); } catch (e) { }
    }
    const block = parsed.blocks.length ? "\n\n【上传的文件内容】\n" + parsed.blocks.join("\n\n") : "";
    msg.content = prompt + block;
    if (parsed.notes.length) msg.content += "\n\n【解析提示】\n" + parsed.notes.join("；");
    const msgs2 = aiApiHistory();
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
  } catch (e) {
    try { appLog("文档解析", String((e && e.stack) || e), { source: "文档解析", code: "exception" }); } catch (e2) { }
    asst.err = AI_GENERIC_ERR;
  } finally {
    asst.pending = false; aiAbort = null; aiSetBusyUi(false); aiSaveChat(); aiRender();
  }
}

/* ===== 设置弹窗「文档解析」页 ===== */
function agentFileApiStateText() {
  if (aiCfgState.fileApi === false) return '<span class="ql-dot off"></span><span>已关闭：始终使用本地解析 + 视觉模型 OCR。</span>';
  if (aiCfgState.fileApiUnsupported) return '<span class="ql-dot off"></span><span>当前模型已探测为<b>不支持原生 file 上传</b>，自动使用本地解析 + 视觉模型 OCR。更换支持 file 的模型后可点下方按钮重新探测。</span>';
  return '<span class="ql-dot on"></span><span>原生文件上传已启用：发送时优先以 <code>content[type=file]</code> 直传原文件；若接口不支持会自动降级，无需手动切换。</span>';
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
    toast("已恢复原生文件上传探测：下次发文件时先尝试 API file 接口");
  };
  const cancel = $("#setDocCancel"); if (cancel) cancel.onclick = () => closeSettings();
  const save = $("#setDocSave");
  if (save) save.onclick = () => {
    aiCfgFromUi();
    saveAiCfg();
    if (typeof renderSetAiForm === "function") renderSetAiForm();
    renderSetDoc();
    closeSettings();
    toast("文档解析设置已保存（视觉模型：" + aiVisionName() + " · 原生上传：" + (aiCfgState.fileApi === false ? "关闭" : (aiCfgState.fileApiUnsupported ? "自动降级" : "优先")) + "）");
  };
}

/* ===== AI_TOOLS 追加：read_file（本地路径 / URL / 内联文本） ===== */
AI_TOOLS.push({
  type: "function",
  function: {
    name: "read_file",
    description: "读取并解析文档内容：支持本地绝对路径（path，仅桌面版）、网页地址（url）或直接给出的文本（text）。可处理 PDF（文字型 / 图片扫描型）、DOCX、XLSX、PPTX、TXT、CSV、MD、JSON 与图片；扫描页会调用视觉模型或本地 OCR 识别。用户说『读一下这个 PDF / 表格 / 文档 / 文件 / 识别这段文本』时调用，不要只回答『我看不到文件』。",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "本机文件绝对路径（仅桌面版可用），如 C:\\Users\\me\\Desktop\\notes.pdf" },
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
    return { ok: true, name: fd.name || p, kind: agentFileKind(fd.name, fd.mime), chars: text.length, text: agentClamp(text, AGENT_TOOL_TEXT), notes: parsed.notes };
  }
  return { error: "请提供 path（本地文件路径）、url（网页地址）或 text（文本内容）；也可以直接在对话里点「文件」上传。" };
}
function agentRunTool(name, args) {
  if (name === "read_file") return agentToolReadFile(args);
  if (name === "web_search" || name === "web_open") return agentWebTool(name, args);
  return undefined;
}
function agentToolMeta(name, args, out) {
  const err = out && out.error;
  if (name === "read_file") return { label: "读取文档", brief: err ? String(err).slice(0, 70) : String((out && out.name) || "文件") + " · " + ((out && out.chars) || 0) + " 字" };
  if (name === "web_search") return { label: "联网搜索", brief: err ? String(err).slice(0, 70) : "「" + String((args && args.query) || "").slice(0, 30) + "」找到 " + ((out && out.results || []).length) + " 条" };
  if (name === "web_open") return { label: "后台浏览器抓取", brief: err ? String(err).slice(0, 70) : String((out && out.url) || "").slice(0, 50) + " · " + ((out && out.chars) || 0) + " 字" };
  return null;
}
function agentSysPrompt() {
  return "\n9. 文档与联网能力：用户发来文件（PDF / 表格 / Word / PPT / TXT / 图片）或给出本地路径 / 网页地址 / 一段文本时，优先使用 read_file 读取实际内容再回答，不要凭空猜测；图片型 PDF 与扫描件可通过独立视觉模型或本地 OCR 识别。需要查最新资料、教程、词典或文章背景时，调用 web_search 搜索，再用 web_open 打开最相关的页面读取正文（后台无界面浏览器，不会弹出窗口），并在回答里给出来源链接。"
    + "\n10. 原生文件上传：对话附件优先由程序通过大模型原生 API file 接口直传；若当前模型不支持，程序会自动降级为本地解析 + 视觉模型 OCR 并把解析出的内容放进对话，你直接基于内容回答即可。";
}
function agentInit() {
  window.__artAgentKit = {
    DocKit, AI_TOOLS,
    agentParseAndOcrFiles, agentNativeFileParts, agentFileUnsupported,
    agentWebSearch, agentWebFetch, agentHtmlToMd, agentFileKind,
    aiVisionCfg, aiCfgState, aiOcrImage, agentToolMeta, agentRunTool,
    sendFiles: agentSendFilesTurn, sendNow: aiSendNow,
    setAtt: (x) => { aiAtt = x; aiRenderAtt(); }, getAtt: () => aiAtt,
    getMsgs: () => aiMsgs
  };
  try { agentDocBind(); } catch (e) { }
  try { if (typeof agentWebInit === "function") agentWebInit(); } catch (e) { }
}
