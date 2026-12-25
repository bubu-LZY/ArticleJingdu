/* =====================================================================
   ===== 大模型（OpenAI Chat Completions 兼容）+ 右侧 AI 助手（智能体） =====
   · 模型配置：Base URL / API Key / 模型 / 视觉模型 / 温度 / 最大 tokens / 流式 / 系统提示词 / 工具调用开关
   · 翻译数据源「AI 大模型」：整句 / 单词 / 短语都可用自定义大模型翻译
   · 右侧 AI 对话侧边栏：对话（流式）、引用选中词句、发送图片、持久化到本机
   · 智能体（Function Calling / tools）：加生词、改生词、写例句、识别短语搭配、AI 精读句子、
     翻译文章、替换主界面文章、识别图片文字并显示、查看 / 顺延复习计划、改 Webhook 提醒设置 等
   · 弹窗内 AI 精读：框选句子 → 自动识别 短语搭配 / 优秀短语 / 谚语·习语 / 语法亮点 → 一键加入生词
   ===================================================================== */
const KV_AI="art_ai_cfg_v1",KV_AICHAT="art_ai_chat_v1",KV_AIINS="art_ai_insight_v1",KV_AI_BAK="art_ai_cfg_backup_v1";
const AI_CFG_DEF={baseUrl:"https://api.openai.com/v1",apiKey:"",model:"",vision:"",visionSend:true,temp:0.3,maxTokens:1600,stream:true,system:"",tools:true,autoInsight:true,thinking:false};
/* 有效配置判定：至少有自定义模型名或 API Key（默认占位 Base URL 不算） */
function aiCfgHasContent(o){
  if(!o||typeof o!=="object"||Array.isArray(o))return false;
  const b=String(o.baseUrl||"").trim(),k=String(o.apiKey||"").trim(),m=String(o.model||"").trim();
  return !!(k||(m&&b&&b!==AI_CFG_DEF.baseUrl));
}
let aiCfgState=(function(){
  const c=Object.assign({},AI_CFG_DEF);
  try{const o=JSON.parse(localStorage.getItem(KV_AI)||"{}")||{};Object.keys(AI_CFG_DEF).forEach(k=>{if(o[k]!==undefined)c[k]=o[k];});}catch(e){}
  return c;
})();
/* 双保险：localStorage 为主，IndexedDB 镜像 + 独立备份键；只有「有效配置」才写备份，空配置绝不冲掉备份 */
function saveAiCfg(){
  try{localStorage.setItem(KV_AI,JSON.stringify(aiCfgState));}catch(e){}
  IDB.set(KV_AI,aiCfgState);
  if(aiCfgHasContent(aiCfgState))IDB.set(KV_AI_BAK,aiCfgState);
}
function aiReady(){return !!(String(aiCfgState.baseUrl||"").trim()&&String(aiCfgState.model||"").trim());}
function aiModelName(){return String(aiCfgState.model||"").trim()||"未配置模型";}
function aiVisionName(){return String(aiCfgState.vision||aiCfgState.model||"").trim();}
function aiEndpoint(){
  let b=String(aiCfgState.baseUrl||"").trim().replace(/\/+$/,"");
  if(!b)b="https://api.openai.com/v1";
  if(/\/chat\/completions$/i.test(b))return b;
  return b+"/chat/completions";
}
function aiHeaders(){const h={"Content-Type":"application/json"};const k=String(aiCfgState.apiKey||"").trim();if(k)h.Authorization="Bearer "+k;return h;}
/* ===== 思考模式（默认关闭，可在「模型设置」勾选开启）=====
   各供应商的开关字段不同：OpenAI/GPT 推理模型用 reasoning_effort；Qwen/DashScope/硅基用 enable_thinking；
   DeepSeek / GLM / Kimi / 豆包方舟 / 通用 OpenAI 兼容网关用 thinking:{type:"enabled"|"disabled"}；Ollama 用 think。
   若接口不识别这些扩展字段（HTTP 400），aiReq / aiReqStream 会自动去掉重发一次，不影响正常使用。 */
function aiThinkOn(){return aiCfgState.thinking===true;}
function aiThinkFields(model,forceOff){
  const on=forceOff?false:aiThinkOn(),m=String(model||aiCfgState.model||"").trim().toLowerCase();
  const u=String(aiCfgState.baseUrl||"").trim().toLowerCase();
  if(/11434/.test(u)||/ollama/.test(u))return {think:on};
  if(/openai\.com|azure\.com/.test(u)||/^(o\d|gpt-5|gpt-6)/.test(m)){
    /* GPT-4o 等非推理模型没有思考开关，不发送未知参数，避免 400 */
    return /^(o\d|gpt-5|gpt-6)/.test(m)?{reasoning_effort:on?"medium":"none"}:{};
  }
  if(/dashscope|aliyuncs|siliconflow|modelscope|qwen/.test(u+" "+m))return {enable_thinking:on};
  /* 通用 OpenAI 兼容网关（含 hy4 / 自建中转）：同时带 enable_thinking 与 thinking，
     不少网关只认顶层 enable_thinking，忽略 thinking:{type:"disabled"} 导致思考吃光输出 tokens */
  return {enable_thinking:on,thinking:{type:on?"enabled":"disabled"}};
}
function aiApplyThink(body,forceOff){
  const f=aiThinkFields(body&&body.model,forceOff);const ks=Object.keys(f);
  ks.forEach(k=>{body[k]=f[k];});
  return ks.length>0;
}
function aiThinkDesc(){
  const f=aiThinkFields(aiCfgState.model);
  const keys=Object.keys(f);
  if(!keys.length)return "当前模型不发送思考参数";
  return keys.map(k=>k+"="+JSON.stringify(f[k])).join("、");
}
/* 密钥脱敏：服务端报错可能回显用户 API Key（如 "Incorrect API key provided: xxxxxx"），
   任何展示给界面的错误文本都必须先过这里，绝不把密钥原文或片段输出到页面 */
function aiScrubSecrets(s){
  let t=String(s||"");
  const keys=[];
  try{
    const k=String(aiCfgState&&aiCfgState.apiKey||"").trim();
    if(k.length>=4)keys.push(k);
    if(k.length>=6){
      if(k.length>=8)keys.push(k.slice(0,Math.min(12,k.length)),k.slice(-6));
      keys.push(k.slice(0,6));
    }
  }catch(e){}
  keys.sort((a,b)=>b.length-a.length);
  keys.forEach(k=>{if(k.length>=4)t=t.split(k).join("***");});
  t=t.replace(/Bearer\s+[A-Za-z0-9_\-.+/=]{4,}/gi,"Bearer ***");
  t=t.replace(/\b(?:sk|rk|pk|api[-_]?key)[-_][A-Za-z0-9_\-.+/=]{4,}/gi,"***");
  t=t.replace(/(Incorrect API key provided|invalid api key|invalid authorization|API\s*Key[^\s，。；;：:]{0,12})\s*[:：]?\s*[^\s，。；;）)]+/gi,"$1：***");
  t=t.replace(/[?&](api[-_]?key|key|token|access_token)=[^&\s"']+/gi,"?$1=***");
  return t;
}
function aiErrText(status,body){
  let msg=String(body||"");
  try{const j=JSON.parse(msg);msg=(j&&j.error&&(j.error.message||j.error.code||j.error.type))||(j&&j.message)||msg;}catch(e){}
  msg=aiScrubSecrets(msg).replace(/\s+/g," ").slice(0,300);
  if(status===401||status===403)return `鉴权失败（HTTP ${status}）：API Key 不正确或没有权限，请在「AI 助手 → 模型设置」检查后重试。`;
  if(status===404)return `接口不存在（HTTP 404）：请检查 Base URL 是否正确（一般以 /v1 结尾，OpenAI 兼容地址）。${msg?" — "+msg:""}`;
  if(status===429)return `请求过于频繁或额度不足（HTTP 429）。${msg?" — "+msg:""}`;
  if(status===400)return `请求被接口拒绝（HTTP 400）：${msg||"参数不被支持（可能是该模型不支持 tools / 图片输入）"}`;
  return `请求失败（HTTP ${status}）${msg?"："+msg:""}`;
}
/* 通用 JSON POST：优先浏览器 fetch（支持中断与超时）；跨域 / 网络失败且处于桌面版时，改由主进程代发 */
function aiHttpPost(url,body,extSignal,timeout){
  if(typeof fetch!=="function")return aiIpcPost(url,body);
  return new Promise(resolve=>{
    let ac=null;try{ac=new AbortController();}catch(e){}
    let done=false,abortedByUser=false;
    const onAb=()=>{abortedByUser=true;try{ac&&ac.abort();}catch(e){}};
    const fin=r=>{if(done)return;done=true;clearTimeout(tm);if(extSignal&&onAb){try{extSignal.removeEventListener("abort",onAb);}catch(e){}}resolve(r);};
    const tm=setTimeout(()=>{try{ac&&ac.abort();}catch(e){}},timeout||120000);
    if(extSignal){if(extSignal.aborted){fin({aborted:true});return;}try{extSignal.addEventListener("abort",onAb);}catch(e){}}
    fetch(url,{method:"POST",headers:aiHeaders(),body:JSON.stringify(body),signal:ac?ac.signal:undefined}).then(res=>res.text().then(txt=>fin({status:res.status,body:txt}))).catch(err=>{
      if(abortedByUser)return fin({aborted:true});
      if(ac&&ac.signal&&ac.signal.aborted)return fin({error:"请求超时（"+(Math.round((timeout||120000)/1000))+" 秒内没有返回）。请检查网络 / Base URL，或在「模型设置」里调小「最大输出 tokens」后重试。"});
      if(window.artDesktop&&typeof window.artDesktop.postJson==="function"){
        window.artDesktop.postJson(url,JSON.stringify(body),aiHeaders()).then(r=>fin(r&&r.error?{error:"网络请求失败："+r.error}:{status:r&&r.status,body:r&&r.body})).catch(e=>fin({error:"网络请求失败："+String(e&&e.message||e)+"（常见原因：Base URL 写错、无法联网，或该接口不允许跨域 CORS）"}));
      }else{
        fin({error:"网络请求失败："+String(err&&err.message||err)+"。常见原因：Base URL 写错、无法联网，或该接口不允许浏览器跨域（CORS）；可改用桌面版（由主进程代发），或换支持跨域的接口 / 本地 Ollama。"});
      }
    });
  });
}
function aiIpcPost(url,body){if(window.artDesktop&&typeof window.artDesktop.postJson==="function")return window.artDesktop.postJson(url,JSON.stringify(body),aiHeaders()).then(r=>r&&r.error?{error:r.error}:{status:r&&r.status,body:r&&r.body});return Promise.resolve({error:"当前环境不支持网络请求"});}
/* 非流式 Chat Completions：返回 {ok, content, toolCalls:[{id,name,args,argsRaw}], model, error, aborted} */
function aiReq(messages,opts){
  opts=opts||{};
  const body={model:opts.model||aiCfgState.model||"gpt-4o-mini",messages:Array.isArray(messages)?messages:[{role:"user",content:String(messages)}],temperature:opts.temperature!=null?Number(opts.temperature):Number(aiCfgState.temp),max_tokens:Math.max(64,Math.min(32000,parseInt(opts.maxTokens||aiCfgState.maxTokens,10)||1600))};
  if(opts.tools&&opts.tools.length&&!opts.noTools){body.tools=opts.tools;body.tool_choice=opts.tool_choice||"auto";}
  const hadThink=opts.noThink?false:aiApplyThink(body,!!opts.forceNoThink);
  return aiHttpPost(aiEndpoint(),body,opts.signal,opts.timeout||120000).then(res=>{
    if(res.aborted)return {ok:false,aborted:true,error:"已停止"};
    if(res.error)return {ok:false,error:res.error};
    if(!res.status||res.status<200||res.status>=300){
      /* 接口不认识思考开关字段 → 去掉后自动重发一次 */
      if(res.status===400&&hadThink&&!opts._retried)return aiReq(messages,Object.assign({},opts,{noThink:true,_retried:true}));
      return {ok:false,error:aiErrText(res.status,res.body),status:res.status};
    }
    let j=null;try{j=JSON.parse(res.body);}catch(e){return {ok:false,error:"接口返回的不是合法 JSON（请检查 Base URL 是否为 OpenAI 兼容的 chat/completions 接口）"};}
    if(j&&j.error)return {ok:false,error:"接口返回错误："+aiScrubSecrets(j.error.message||j.error.code||JSON.stringify(j.error)).slice(0,300)};
    const ch=j&&j.choices&&j.choices[0],msg=(ch&&ch.message)||{};
    let content=msg.content;if(Array.isArray(content))content=content.map(p=>typeof p==="string"?p:(p&&p.text)||"").join("");
    const tcs=Array.isArray(msg.tool_calls)?msg.tool_calls.map((tc,i)=>{
      const fn=(tc&&tc.function)||{};let args={},argsRaw="{}";
      if(typeof fn.arguments==="string"){argsRaw=fn.arguments;try{args=JSON.parse(fn.arguments)||{};}catch(e){args={};}}
      else if(fn.arguments&&typeof fn.arguments==="object"){args=fn.arguments;argsRaw=JSON.stringify(fn.arguments);}
      return {id:(tc&&tc.id)||("call_"+Date.now().toString(36)+"_"+i),name:String(fn.name||""),args:args&&typeof args==="object"?args:{},argsRaw};
    }):[];
    return {ok:true,content:String(content||""),toolCalls:tcs,model:j.model||body.model,usage:j.usage||null,finishReason:ch&&ch.finish_reason||""};
  });
}
/* 流式 Chat Completions（打字机）：onDelta(piece)；流式不可用时自动退回非流式 */
async function aiReqStream(messages,onDelta,opts){
  opts=opts||{};
  const body={model:opts.model||aiCfgState.model||"gpt-4o-mini",messages,stream:true,temperature:opts.temperature!=null?Number(opts.temperature):Number(aiCfgState.temp),max_tokens:Math.max(64,Math.min(32000,parseInt(opts.maxTokens||aiCfgState.maxTokens,10)||1600))};
  const hadThink=opts.noThink?false:aiApplyThink(body,!!opts.forceNoThink);
  const url=aiEndpoint(),signal=opts.signal;
  if(typeof fetch!=="function"){
    const r=await aiReq(messages,{stream:false,signal,maxTokens:opts.maxTokens,temperature:opts.temperature,noThink:opts.noThink});
    if(r.ok){onDelta(r.content||"");return {ok:true,content:r.content||""};}return r;
  }
  let res=null;
  try{res=await fetch(url,{method:"POST",headers:aiHeaders(),body:JSON.stringify(body),signal});}
  catch(err){
    if(signal&&signal.aborted)return {ok:false,aborted:true};
    const r=await aiReq(messages,{stream:false,signal,maxTokens:opts.maxTokens,temperature:opts.temperature,noThink:opts.noThink});
    if(r.ok){onDelta(r.content||"");return {ok:true,content:r.content||""};}return r;
  }
  if(!res.ok){
    const t=await res.text().catch(()=>"");
    if(res.status===400&&hadThink&&!opts._retried){
      const r=await aiReq(messages,{stream:false,signal,maxTokens:opts.maxTokens,temperature:opts.temperature,noThink:true,_retried:true});
      if(r.ok){onDelta(r.content||"");return {ok:true,content:r.content||""};}
      return r;
    }
    return {ok:false,error:aiErrText(res.status,t),status:res.status};
  }
  const ct=String((res.headers&&res.headers.get&&res.headers.get("content-type"))||"");
  if(/application\/json/i.test(ct)||!res.body||typeof res.body.getReader!=="function"){
    const t=await res.text().catch(()=>"");let txt="";
    try{const j=JSON.parse(t);const m=j.choices&&j.choices[0]&&j.choices[0].message;txt=(m&&(typeof m.content==="string"?m.content:""))||"";}catch(e){}
    if(txt)onDelta(txt);
    return {ok:true,content:txt,nostream:true};
  }
  const reader=res.body.getReader(),dec=new TextDecoder("utf-8");let buf="",out="";
  try{
    while(true){
      const r=await reader.read();if(r.done)break;
      buf+=dec.decode(r.value,{stream:true});
      let idx;
      while((idx=buf.indexOf("\n"))>=0){
        const line=buf.slice(0,idx).replace(/\r$/,"");buf=buf.slice(idx+1);
        if(line.indexOf("data:")!==0)continue;
        const data=line.slice(5).trim();
        if(!data||data==="[DONE]")continue;
        try{
          const j=JSON.parse(data);
          if(j&&j.error)return {ok:false,error:"接口返回错误："+aiScrubSecrets(j.error.message||j.error.code||"").slice(0,300)};
          const c0=j.choices&&j.choices[0],d=(c0&&(c0.delta||c0.message))||{};
          const piece=d&&typeof d.content==="string"?d.content:"";
          if(piece){out+=piece;onDelta(piece);}
        }catch(e){}
      }
    }
  }catch(e){
    if(signal&&signal.aborted)return {ok:false,aborted:true,content:out};
    if(out)return {ok:true,content:out};
    return {ok:false,error:"读取流式响应失败："+String(e&&e.message||e)};
  }
  return {ok:true,content:out};
}
/* ===== 翻译数据源：AI 大模型 ===== */
function aiTranslate(text){
  if(!aiReady())return Promise.resolve(null);
  const raw=olClean(text);if(!raw)return Promise.resolve(null);
  return aiReq([{role:"system",content:"你是专业的英汉翻译引擎。把用户给出的英文翻译成准确、自然、地道的简体中文。只输出译文本身，不要解释、不要引号、不要任何前缀。"},{role:"user",content:raw}],{temperature:0.2,maxTokens:1600,noTools:true}).then(r=>{
    if(!r.ok)return null;
    const t=String(r.content||"").trim().replace(/^["“「『]+|["”」』]+$/g,"").trim();
    return t&&/[\u4e00-\u9fa5]/.test(t)?olClean(t):null;
  }).catch(()=>null);
}
/* ===== JSON 容错解析 =====
   模型实际输出常常不是「干净 JSON」：包在 ```json 代码块里、前面带解释文字、带  thinking 思考块、
   末尾多逗号、被截断，甚至返回 {"data":{…}} 包装。这里用多级策略尽量把需要的内容取出来。 */
function aiJsonStripThink(s){
  return String(s||"").replace(/\r\n?/g,"\n")
    .replace(/<\s*(thinking|think|reasoning|thought)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,"")
    .replace(/<\s*\/?\s*(thinking|think|reasoning|thought)[^>]*>/gi,"")
    .trim();
}
function aiJsonFix(s){return String(s||"").replace(/^\uFEFF/,"").replace(/,\s*([}\]])/g,"$1").trim();}
/* 字符串 / 转义感知的括号配对：抽出所有从起始括号开始的完整片段 */
function aiJsonSpans(s,o,c){
  const out=[];s=String(s||"");
  for(let i=0;i<s.length;i++){
    if(s[i]!==o)continue;
    let dep=0,inStr=false,esc=false;
    for(let j=i;j<s.length;j++){
      const ch=s[j];
      if(inStr){if(esc)esc=false;else if(ch==="\\")esc=true;else if(ch==="\"")inStr=false;continue;}
      if(ch==="\""){inStr=true;continue;}
      if(ch===o)dep++;
      else if(ch===c){dep--;if(dep===0){out.push(s.slice(i,j+1));i=j;break;}}
    }
  }
  return out;
}
function aiJsonCands(text){
  const src=String(text||"").replace(/\r\n?/g,"\n");
  const body=aiJsonStripThink(src);
  const list=[];
  const push=s=>{const t=String(s||"").trim();if(t&&!list.includes(t))list.push(t);};
  push(body);push(src);
  const re=/```[ \t]*[A-Za-z0-9_+-]*[ \t]*\r?\n?([\s\S]*?)```/g;
  let m;while((m=re.exec(body)))push(m[1]);
  re.lastIndex=0;while((m=re.exec(src)))push(m[1]);
  return {body,src,list};
}
function aiJsonTry(s){
  const t=aiJsonFix(s);if(!t)return null;
  try{const o=JSON.parse(t);return o&&typeof o==="object"?o:null;}catch(e){return null;}
}
/* 抽出任意 JSON 对象：整段 / 代码块 / 去首尾杂字 / 括号配对扫描，优先含 preferKeys 且体量最大的对象 */
function aiJsonExtract(text,preferKeys){
  const keys=Array.isArray(preferKeys)?preferKeys:[];
  const {list}=aiJsonCands(text);
  const score=o=>{if(!o||typeof o!=="object"||Array.isArray(o))return -1;let n=0;keys.forEach(k=>{if(Object.prototype.hasOwnProperty.call(o,k))n+=2;const v=o[k];if(Array.isArray(v)&&v.length)n+=1;});return n;};
  const unwrap=o=>{
    if(!o||typeof o!=="object"||Array.isArray(o))return o;
    if(keys.length&&!keys.some(k=>Object.prototype.hasOwnProperty.call(o,k))){
      const w=o.data||o.result||o.analysis||o.output||o.json||o.response;
      if(w&&typeof w==="object"&&!Array.isArray(w)&&keys.some(k=>Object.prototype.hasOwnProperty.call(w,k)))return w;
    }
    return o;
  };
  /* 1) 整段 / 代码块 / 去掉前后杂字后直接解析 */
  for(const s of list){
    const a=aiJsonTry(s);if(a){const o=unwrap(a);if(!keys.length||score(o)>0)return o;}
    const i=s.indexOf("{"),j=s.lastIndexOf("}");
    if(i>=0&&j>i){const b=aiJsonTry(s.slice(i,j+1));if(b){const o=unwrap(b);if(!keys.length||score(o)>0)return o;}}
  }
  /* 2) 括号配对扫描：正文里夹着多个对象 / 被解释文字包围时逐个尝试 */
  let best=null,bestScore=-1;
  list.forEach(s=>aiJsonSpans(s,"{","}").forEach(sp=>{
    const a=aiJsonTry(sp);if(!a)return;
    const o=unwrap(a);if(!o||typeof o!=="object"||Array.isArray(o))return;
    const sc=(keys.length?score(o):0)*100000+sp.length;
    if(sc>bestScore){bestScore=sc;best=o;}
  }));
  return best;
}
function aiJsonParse(text,keys){
  const want=Array.isArray(keys)?keys:[];
  const norm=o=>{
    if(!o||typeof o!=="object"||Array.isArray(o))return null;
    if(!want.some(k=>Object.prototype.hasOwnProperty.call(o,k)))return null;
    const out={};
    want.forEach(k=>{
      const v=o[k];
      if(Array.isArray(v))out[k]=v.filter(x=>x&&typeof x==="object"&&!Array.isArray(x));
      else if(v&&typeof v==="object")out[k]=[v];
      else out[k]=[];
    });
    return out;
  };
  const got=norm(aiJsonExtract(text,want));
  if(got)return got;
  /* 兜底：对象被截断 / 字段不全时，按 "key": [...] 逐个抓还能解析的数组 */
  const {body,src}=aiJsonCands(text);
  const safe=k=>k.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const out={};let any=false;
  want.forEach(k=>{
    out[k]=[];
    const re=new RegExp('["\']?'+safe(k)+'["\']?\\s*:\\s*\\[');
    let seg="";
    const m1=re.exec(body);
    if(m1)seg=body.slice(m1.index+m1[0].length-1);
    else{const m2=re.exec(src);if(m2)seg=src.slice(m2.index+m2[0].length-1);}
    if(!seg)return;
    const arr=aiJsonSpans(seg,"[","]")[0];
    const v=arr?aiJsonTry(arr):null;
    if(Array.isArray(v)){
      out[k]=v.filter(x=>x&&typeof x==="object"&&!Array.isArray(x));
    }else{
      /* 数组被截断：逐个对象抢救 */
      aiJsonSpans(seg,"{","}").slice(0,10).forEach(sp=>{const it=aiJsonTry(sp);if(it&&typeof it==="object"&&!Array.isArray(it))out[k].push(it);});
    }
    if(out[k].length)any=true;
  });
  return any?out:null;
}
/* ===== 让模型输出 JSON：先声明格式，解析失败时自动追加严格提示 + 禁思考 + 提高输出额度重试 =====
   部分推理网关即使关闭思考仍会先输出很长的思维链，max_tokens 被思考吃光时 content 为空，
   这不是「JSON 格式错误」，而是「正文还没开始生成」。错误提示必须区分这两种情况，并给出真实可操作建议。 */
async function aiAskJson(sys,user,opts,extract){
  opts=opts||{};
  const baseTokens=Math.max(4096,Number(opts.maxTokens)||0);
  const strictTip="\n\n【重要】上一次的输出不是合法 JSON，无法解析。这一次必须只输出一个合法的 JSON 对象：第一个字符就是 {，最后一个字符就是 }，不要 Markdown 代码块、不要任何解释文字、不要思考过程。";
  const req=(strict,extra)=>aiReq([{role:"system",content:sys+(strict?strictTip:"")},{role:"user",content:user}],
    Object.assign({},opts,{noTools:true,maxTokens:baseTokens,forceNoThink:!!strict},extra||{},strict?{temperature:0,maxTokens:Math.max(baseTokens,Number((extra&&extra.maxTokens)||0))}:{}));
  const run=async(strict,extra)=>{
    const r=await req(strict,extra);
    if(!r||!r.ok)return {error:(r&&r.error)||"AI 请求失败"};
    const raw=String(r.content||""),body=aiJsonStripThink(raw);
    let d=null;try{d=extract(body);}catch(e){d=null;}
    if(d)return {data:d};
    const usedThink=Number((r.usage&&(r.usage.completion_thinking_tokens||(r.usage.completion_tokens_details&&r.usage.completion_tokens_details.reasoning_tokens)))||0);
    return {retry:true,content:raw,body,finishReason:r.finishReason||"",usedThink,limit:Math.max(baseTokens,Number((extra&&extra.maxTokens)||0))};
  };
  const emptyReason=a=>{
    if(a.finishReason==="length"&&!a.body&&a.usedThink>0)
      return `模型的思考过程占满了最大输出 tokens（约 ${a.usedThink} tokens），正文还没有开始生成，不是 JSON 格式问题。建议在「AI 助手 → 模型设置」把「最大输出 tokens」调到 4096 以上，或换用非思考模型后重试`;
    if(!a.body)return "模型没有输出正文（可能思考过程占满了输出额度，或该模型不兼容当前接口）";
    return "";
  };
  const a=await run(false);
  if(a.data||a.error)return a;
  const b=await run(true);
  if(b.data||b.error)return b;
  /* 第三次：仍被思考吃光时，进一步放大输出额度并强制关闭思考参数 */
  if(!b.body&&(!a.body||a.finishReason==="length")){
    const c=await run(true,{maxTokens:6144,forceNoThink:true});
    if(c.data||c.error)return c;
    const why=emptyReason(c)||emptyReason(b)||emptyReason(a);
    return {error:"AI 没能返回可解析的 JSON："+why};
  }
  const last=b.body?b:a;
  const tip=aiJsonStripThink(last.content||"").replace(/\s+/g," ").trim().slice(0,80);
  return {error:"AI 返回的内容不是有效 JSON，请重试"+(tip?`（实际返回：${tip}…）`:"（已按 JSON 格式声明输出，仍未得到合法对象）")};
}
/* ===== AI 查询（卡片里的「AI 大模型」翻译源）：词性 / 音标 / 释义 / 用法 / 参考例句（含重点短语） ===== */
let aiLookLastErr="";
/* ===== 意群 / 词块质量门槛：宁缺毋滥，过滤普通基础组合与低质量条目 ===== */
const AI_BASIC_WORDS=new Set("a an the and or but if so because as of to in on at for with from by about into onto over under through up down out off again back then than that this these those it its is am are was were be been being have has had do does did doing done can could will would shall should may might must not no yes very really quite too also only just even still ever never always often sometimes now here there i me my mine you your yours he him his she her hers we us our ours they them their theirs who whom whose what which when where why how one ones some any all both each every few little lot lots many much more most other another such same own good bad big small nice fine great new old young long short high low right wrong true false sure okay ok well make makes made making get gets got getting go goes went gone going come comes came coming take takes took taken taking give gives gave given giving put puts look looks looked looking see sees saw seen seeing say says said saying tell tells told telling ask asks asked asking want wants wanted wanting need needs needed needing like likes liked liking love loves loved think thinks thought thinking know knows knew known knowing feel feels felt find finds found use uses used using work works worked working play plays played playing run runs ran running read reads reading write writes wrote written writing speak speaks spoke spoken speaking turn turns turned turning keep keeps kept keeping let lets letting begin begins began begun beginning start starts started starting try tries tried trying call calls called calling move moves moved moving live lives lived living believe believes believed bring brings brought happen happens happened happening sit sits sat sitting stand stands stood standing lose loses lost losing pay pays paid paying meet meets met meeting include includes included continue continues continued set sets setting learn learns learned learning change changes changed lead leads led lead understand understands understood watch watches watched watching follow follows followed stop stops stopped stopping create creates created open opens opened walk walks walked walking win wins won winning offer offers offered remember remembers remembered consider considers considered appear appears appeared buy buys bought wait waits waited serve serves served die dies died send sends sent expect expects expected build builds built stay stays stayed fall falls fell cut cuts cutting reach reaches reached remain remains remained suggest suggests suggested raise raises raised pass passes passed sell sells sold require requires required report reports reported decide decides decided pull pulls pulled return returns returned explain explains explained hope hopes hoped develop develops developed carry carries carried break breaks broke broken receive receives received agree agrees agreed support supports supported hit hits hitting produce produces produced eat eats ate eaten cover covers covered catch catches caught draw draws drew drawn choose chooses chose chosen cause causes caused point points pointed listen listens listened realize realizes realized place places placed close closes closed involve involves involved increase increases increased reduce reduces reduced school class classroom bed breakfast lunch dinner bus car bike bicycle train plane foot feet home house room family friend friends teacher student students book books pen pencil desk chair table door window water food milk bread egg eggs rice meat fruit apple apples orange banana weather sunny rainy windy cloudy cold hot warm cool morning afternoon evening night today tomorrow yesterday week month year years hour minute money price shop store park zoo hospital library restaurant city country world china chinese english math music art sport sports game games movie movies film tv phone computer internet email letter picture photo photos clothes shirt shoes hat color red blue green yellow black white".split(" "));
const AI_GENERIC_CHUNKS=new Set(("a lot of|lots of|look at|look for|go to|come from|get up|wake up|very good|very nice|i think|in the morning|in the afternoon|in the evening|at night|at home|at school|at work|on time|all day|every day|a kind of|kind of|sort of|a few|a little|as well|so that|because of|in order to|at last|in the end|right now|just now|more and more|as soon as|as if|as well as|such as|for example|of course|in fact|at least|at first|by the way|on the way|in front of|next to|close to|far from|turn on|turn off|put on|take off|have fun|have a rest|have a look|make friends|make sure|take care|take part in|save time|spend time|go home|come home|watch tv|play games|do homework|thank you|excuse me|good morning|good night|good afternoon|how are you|nice to meet you|see you|see you later|let me see|i see|you know|have a good time|take a walk|go out|go back|go on|come back|come true|get on|get off|look after|look up|look out|look around|keep on|give up|put off|turn up|turn down|try on|find out|hand in|hand out|put out|carry on|work out|point out|set up|pick up|dress up|stay up|cheer up|hurry up|walk on|move on|hold on|pass on|come in|come on|go away|run away|throw away|put away|take away|give back|call back|get back|pay back|come out|go up|go down|slow down|calm down|sit down|stand up|lie down|fall down|write down|cut down|put down|turn around|look through|go through|check in|check out|take in|fill in|join in|arrive at|arrive in|get to|reply to|listen to|belong to|lead to|refer to|talk about|think about|think of|care about|hear about|hear from|learn from|learn about|worry about|agree with|argue with|be angry with|be good at|be interested in|be afraid of|be proud of|be full of|be famous for|be late for|be ready for|be busy with|be different from|be similar to|be friendly to|be kind to|be polite to|be responsible for|be used to|used to|according to|instead of|apart from|except for|along with|together with|due to|thanks to|up to|out of|rather than|more than|less than|other than|as long as|as far as|as much as|as many as|no longer|no more|at once|at present|at the moment|for a while|after all|above all|first of all|in short|in a word|in general|in common|in public|in private|in person|in need|in trouble|in danger|in peace|in silence|in surprise|in addition|in conclusion|in total|in detail|in advance|in return|in practice|in theory|in reality|in the world|around the world|all over the world|all the time|from time to time|once upon a time|side by side|step by step|face to face|hand in hand|heart to heart|day by day|year by year|little by little|one by one|last but not least|by accident|by chance|by mistake|by hand|by heart|by the end of|at the end of|in the middle of|in the front of|at the back of|on the left|on the right|in the center of|on the top of|at the top of|at the bottom of").split("|"));
function aiChunkNorm(s){
  return String(s||"").toLowerCase().replace(/[’]/g,"'").replace(/[^a-z0-9' ]+/g," ").replace(/\s+/g," ").trim();
}
function aiChunkWords(t){return String(t||"").toLowerCase().replace(/[’]/g,"'").match(/[a-z][a-z'\-]*/g)||[];}
function aiChunkQualityOk(text,mean,head,opts){
  opts=opts||{};
  const t=String(text||"").replace(/\s+/g," ").trim();
  if(!t||t.length<4||t.length>(opts.idiom?110:90))return false;
  const words=aiChunkWords(t);
  const maxW=opts.idiom?14:9;
  if(words.length<2||words.length>maxW)return false;
  const low=t.toLowerCase().replace(/\s+/g," ");
  const base=low.replace(/[.!?…]+$/,"").trim();
  if(AI_GENERIC_CHUNKS.has(base))return false;
  const headLow=String(head||"").trim().toLowerCase();
  if(headLow&&base===headLow)return false;
  if(!mean||!/[\u4e00-\u9fa5]/.test(String(mean)))return false;
  if(opts.sentence){
    if(/\b(sth|sb|somebody|something|one's)\b/i.test(t))return false;
    const src=aiChunkNorm(opts.sentence),needle=aiChunkNorm(t);
    if(!needle||(" "+src+" ").indexOf(" "+needle+" ")<0)return false;
  }
  const content=words.filter(w=>!AI_BASIC_WORDS.has(w)&&w.length>=3);
  if(!content.length)return false;
  if(opts.idiom&&content.length<2)return false;
  return true;
}
function aiInsightClean(d,raw){
  d=d&&typeof d==="object"?d:{};
  const out={};
  [["collocations","phrase",3],["phrases","phrase",3],["proverbs","sentence",2]].forEach(([k,kind,cap])=>{
    const arr=Array.isArray(d[k])?d[k]:[];
    const seen=new Set(),list=[];
    arr.forEach(it=>{
      if(!it)return;
      const head=String((k==="collocations"?it.phrase:it.text)||"").replace(/\s+/g," ").trim();
      const mean=String(it.mean||"").trim(),why=String(it.note||it.why||"").trim();
      if(!head||seen.has(head.toLowerCase()))return;
      if(!aiChunkQualityOk(head,mean,"",{sentence:raw,idiom:kind==="sentence"}))return;
      seen.add(head.toLowerCase());
      const o=Object.assign({},it);if(k==="collocations")o.phrase=head;else o.text=head;
      list.push(o);
    });
    out[k]=list.slice(0,cap);
  });
  out.grammar=(Array.isArray(d.grammar)?d.grammar:[]).filter(x=>x&&(String(x.point||"").trim()||String(x.explain||"").trim())).slice(0,3);
  return out;
}
function aiLookupParse(text){
  const j=aiJsonExtract(text,["mean","examples","pos","translation","trans"]);
  if(!j||typeof j!=="object"||Array.isArray(j))return null;
  const mean=olClean(String(j.mean||j.translation||j.trans||"")).slice(0,600);
  const pos=String(j.pos||"").trim().slice(0,24);
  const usage=String(j.usage||j.note||"").trim().slice(0,220);
  const exs=[];
  const arr=Array.isArray(j.examples)?j.examples:(Array.isArray(j.ex)?j.ex:(typeof j.examples==="string"?j.examples.split(/\n+/):[]));
  arr.forEach(x=>{
    let en="",zh="",phs=[];
    if(typeof x==="string"){const p=x.split(/\s*(?:\n|\|\||\t|\s+[-—–]\s+)\s*/);en=p[0]||"";zh=p.slice(1).join(" ");}
    else if(x&&typeof x==="object"){
      en=String(x.en||x.eg||x.sentence||x.text||"");zh=String(x.zh||x.cn||x.translation||x.meaning||"");
      const pa=Array.isArray(x.phrases)?x.phrases:(Array.isArray(x.phrase)?x.phrase:[]);
      pa.forEach(p=>{
        let t="",m="";
        if(typeof p==="string")t=p;
        else if(p&&typeof p==="object"){t=String(p.text||p.phrase||p.en||"");m=String(p.mean||p.zh||p.cn||p.meaning||"");}
        t=t.replace(/\s+/g," ").trim();m=m.trim();
        if(t&&t.length<=80&&!phs.some(q=>q.text.toLowerCase()===t.toLowerCase()))phs.push({text:t,mean:m});
      });
    }
    en=en.replace(/\s+/g," ").trim();zh=zh.trim();
    if(en&&en.length<=280&&!exs.some(e=>e.en.toLowerCase()===en.toLowerCase()))exs.push({en,zh,phrases:phs.slice(0,3)});
  });
  /* 意群 / 词块（chunks）：以所查单词 / 短语为核心的常用组合，例如 hesitate to do sth、without hesitation、do not hesitate to do sth */
  const headVal=String(j.head||"").trim().slice(0,80);
  /* 原形 / 其他词性类型（表格展示）：变形词给原形与变化说明；forms 列出其它词性用法 / 词形变化 / 同根派生词 */
  const base=String(j.base||j.root||j.lemma||"").replace(/\s+/g," ").trim().slice(0,60);
  const formNote=String(j.formNote||j.form_note||j.form||"").replace(/\s+/g," ").trim().slice(0,120);
  const forms=[];
  (Array.isArray(j.forms)?j.forms:[]).forEach(f=>{
    let w="",fp="",fm="",fn="";
    if(typeof f==="string"){
      const sp=f.split(/\s*(?:\||\t|——|—|：|:)\s*/);
      w=sp[0]||"";fp=sp[1]||"";fm=sp.slice(2).join("：");
    }else if(f&&typeof f==="object"){
      w=String(f.word||f.form||f.text||f.head||"");
      fp=String(f.pos||f.type||"");
      fm=String(f.mean||f.zh||f.cn||f.meaning||f.translation||"");
      fn=String(f.note||f.usage||f.why||"");
    }
    w=w.replace(/\s+/g," ").trim();fp=fp.replace(/\s+/g," ").trim();fm=fm.replace(/\s+/g," ").trim();fn=fn.replace(/\s+/g," ").trim();
    if(!w||w.length>60||forms.some(x=>x.word.toLowerCase()===w.toLowerCase()&&x.pos===fp.slice(0,24)))return;
    forms.push({word:w,pos:fp.slice(0,24),mean:fm.slice(0,120),note:fn.slice(0,80)});
  });
  const chunks=[];
  const carr=Array.isArray(j.chunks)?j.chunks:(Array.isArray(j.chunk)?j.chunk:[]);
  carr.forEach(p=>{
    let t="",m="",eg="",egZh="";
    if(typeof p==="string"){
      const sp=p.split(/\s*(?:\||\t|——|—|--|：|:)\s*/);
      t=sp[0]||"";m=sp.slice(1).join("：");
    }else if(p&&typeof p==="object"){
      t=String(p.text||p.chunk||p.phrase||p.head||"");
      m=String(p.mean||p.zh||p.cn||p.meaning||p.translation||"");
      eg=String(p.eg||p.example||p.sentence||"");
      egZh=String(p.egZh||p.exampleZh||p.example_zh||"");
      if(!t&&p.en){t=String(p.en);}
      if(String(eg).replace(/\s+/g," ").trim().toLowerCase()===t.replace(/\s+/g," ").trim().toLowerCase())eg="";
    }
    t=t.replace(/\s+/g," ").trim();m=m.trim();eg=String(eg||"").replace(/\s+/g," ").trim();egZh=String(egZh||"").trim();
    if(t&&t.length<=120&&!chunks.some(q=>q.text.toLowerCase()===t.toLowerCase())&&aiChunkQualityOk(t,m,headVal))chunks.push({text:t,mean:m,eg:eg.length<=240?eg:"",egZh:egZh.slice(0,200)});
  });
  if(!mean&&!exs.length&&!base&&!forms.length)return null;
  return {head:headVal,phonetic:String(j.phonetic||"").trim().replace(/^\/|\/$/g,"").slice(0,40),pos,mean,usage,examples:exs.slice(0,3),chunks:chunks.slice(0,8),base,formNote,forms:forms.slice(0,10)};
}
/* 拆分调用：译文 / 解释（用法、意群、例句）/ AI 精读彼此独立并发，谁先返回谁先显示，
   不再把全部上下文塞进一个大模型请求里导致「全都出不来、一直干等」 */
function aiLookupTrans(raw,kind){
  const kd=kind==="dict"?"dict":"sent";
  const lab=kd==="sent"?"英文句子":"英文单词或短语";
  const sys="你是英汉翻译助手。把用户给出的"+lab+"译成准确、自然、地道的简体中文，只输出严格 JSON（不要代码块、不要任何解释、不要例句）："
    +'{"head":"'+(kd==="sent"?"留空":"单词给原形，短语原样")+'","phonetic":"'+(kd==="sent"?"留空":"音标，没有就留空")+'","pos":"'+(kd==="sent"?"留空":"词性，如 n. / v. / adj.，短语可留空")+'","mean":"中文释义：单词给简明释义（多个义项用；分隔）；短语给中文意思；句子给准确自然的中文翻译"}';
  return aiAskJson(sys,raw,{temperature:0.2,maxTokens:800,timeout:45000},c=>{
    /* 注意：head/phonetic/pos/mean 都是字符串字段，必须用 aiJsonExtract 取原始对象；
       aiJsonParse 只用于「数组 + 对象」结构（如 insight 的 collocations/phrases/grammar），
       把标量字段当数组处理会得到空数组，导致永远提示「AI 大模型没有返回中文释义」 */
    const j=aiJsonExtract(c,["head","phonetic","pos","mean"])||{};
    const mean=String(j.mean||"").replace(/\s+/g," ").trim();
    if(!mean)return null;
    return {
      head:String(j.head||"").trim(),
      phonetic:String(j.phonetic||"").trim().replace(/^\/|\/$/g,"").slice(0,40),
      pos:String(j.pos||"").trim(),
      mean
    };
  }).then(r=>(r&&r.data)?r.data:null);
}
function aiLookupDetail(raw,kind){
  const kd=kind==="dict"?"dict":"sent";
  const lab=kd==="sent"?"英文句子":"英文单词或短语";
  const isSent=kd==="sent";
  const sys="你是英语精读词典助手。只输出严格 JSON（不要 Markdown 代码块、不要多余文字），结构为："
    +'{"base":"'+(isSent?"留空":"该词的原形（原形：如 went→go、women→woman；本身是原形可留空）")+'","formNote":"'+(isSent?"留空":"词形说明，如“过去式 / 复数 / 比较级 / 动词第三人称单数”，原形可留空")+'",'
    +'"forms":['+(isSent?"":"{\"word\":\"其它词性用法 / 词形变化 / 同根派生词，如 beauty→beautiful / beautifully；record 的名词与动词\",\"pos\":\"n. / v. / adj. / adv. / 短语\",\"mean\":\"简体中文释义\",\"note\":\"用法或关系说明，可留空\"}")+'],'
    +'"usage":"一句用法或搭配提示（可留空）","chunks":[{"text":"以所查内容为核心的固定意群（词块 / 搭配框架，可整块背诵）","mean":"简体中文意思","eg":"该意群的简短英文例句","egZh":"中文翻译"}],"examples":[{"en":"英文参考例句","zh":"中文翻译","phrases":[{"text":"例句中真实连续出现的重点短语","mean":"中文意思"}]}]}'
    +"。要求：单词 / 短语给 2~3 条例句，句子给 1~2 条；单词 / 短语的例句必须包含该词或其常见变形；每条例句给 1~3 个值得积累的短语，没有就给空数组；"
    +"forms 只收录该词值得了解的其它词性用法（同拼写不同词性，如 record n. 记录 / v. 录制）、不规则或常用词形变化、以及与它紧密相关的同根派生词（如 beauty 的 beautiful / beautifully / beautify），最多 6 条，每条给出词、词性、简体中文释义与简要说明，不要收录不相关的词；句子查询时 forms 给空数组；"
    +"chunks 重质不重量，只收录 3~5 个真正固定、高频、值得整块背诵的搭配 / 动词短语 / 介词框架 / 习语（如 hesitate to do sth、without hesitation、take pride in），宁缺毋滥，最多 6 个；"
    +"不要收录 look at、go to、a lot of、very good、I think、in the morning、have a good time 这类过于普通的组合，也不要输出 mean / 译文字段；每个意群必须带中文意思和 1 条简短英文例句 + 中文翻译。";
  return aiAskJson(sys,`请解析这个${lab}的用法提示、意群词块与参考例句：${raw}`,{temperature:0.3,maxTokens:3600,timeout:70000},c=>{
    const j=aiJsonExtract(c,["usage","chunks","examples","base","forms"])||{};
    const parsed=aiLookupParse(JSON.stringify(Object.assign({},j,{head:"",mean:"",phonetic:"",pos:""})));
    return parsed?{usage:parsed.usage||"",chunks:parsed.chunks||[],examples:parsed.examples||[],base:parsed.base||"",formNote:parsed.formNote||"",forms:parsed.forms||[]}:{usage:"",chunks:[],examples:[],base:"",formNote:"",forms:[]};
  }).then(r=>(r&&r.data)?r.data:null);
}
function aiLookupAsk(raw,kind,onPart){
  if(!aiReady()){aiLookLastErr="AI 未配置";return Promise.resolve(null);}
  const kd=kind==="dict"?"dict":"sent";
  const lab=kd==="sent"?"句子":"单词 / 短语";
  /* 译文单独一次调用，解释单独一次调用，并发执行、独立回调返回 */
  const detailP=aiLookupDetail(raw,kind).then(d=>{
    if(d&&typeof onPart==="function"){try{onPart({type:"detail",data:d});}catch(e){}}
    return d;
  }).catch(()=>null);
  const transP=aiLookupTrans(raw,kind);
  return transP.then(t=>{
    if(!t||!t.mean){aiLookLastErr="AI 大模型没有返回中文释义";return null;}
    return {head:t.head||raw,phonetic:t.phonetic||"",pos:t.pos||"",mean:t.mean,usage:"",examples:[],chunks:[]};
  }).catch(e=>{aiLookLastErr="AI 请求失败："+String(e&&e.message||e);return null;});
}
/* ===== AI 精读：识别句子里的 短语搭配 / 优秀短语 / 谚语·习语 / 语法亮点 ===== */
let aiInsCache={};
try{const o=JSON.parse(localStorage.getItem(KV_AIINS)||"{}");if(o&&typeof o==="object"&&!Array.isArray(o))aiInsCache=o;}catch(e){aiInsCache={};}
let aiInsDirty=false,aiInsTok=0;
function aiInsSave(){
  if(!aiInsDirty)return;aiInsDirty=false;
  try{
    const ks=Object.keys(aiInsCache);
    if(ks.length>240){ks.sort((a,b)=>(aiInsCache[a].t||0)-(aiInsCache[b].t||0));ks.slice(0,ks.length-240).forEach(k=>delete aiInsCache[k]);}
    localStorage.setItem(KV_AIINS,JSON.stringify(aiInsCache));
  }catch(e){}
}
const aiInsPending={};
function aiInsight(text){
  const raw=olClean(text);
  if(!raw)return Promise.resolve({ok:false,error:"没有句子内容"});
  if(!aiReady())return Promise.resolve({ok:false,error:"AI 未配置"});
  const ck=aiModelName()+"::"+raw.toLowerCase();
  if(aiInsCache[ck]&&aiInsCache[ck].d)return Promise.resolve({ok:true,data:aiInsightClean(aiInsCache[ck].d,raw),cached:true});
  if(aiInsPending[ck])return aiInsPending[ck];
  const sys="你是资深的英语精读老师，擅长从英文句子里挑出最值得背记的重点内容。请只输出一个 JSON 对象（不要 Markdown 代码块、不要任何多余文字），结构为："
    +"{\"collocations\":[{\"phrase\":\"原句中的固定短语或搭配\",\"mean\":\"简体中文释义\",\"note\":\"用法要点，不超过 20 字\"}],"
    +"\"phrases\":[{\"text\":\"原句中写得好的短语或句型片段\",\"mean\":\"中文意思\",\"why\":\"为什么值得积累，不超过 24 字\"}],"
    +"\"proverbs\":[{\"text\":\"原句中的谚语或习语或格言（没有就空数组）\",\"mean\":\"中文意思\",\"why\":\"说明，不超过 24 字\"}],"
    +"\"grammar\":[{\"point\":\"原句中的语法或句型亮点\",\"explain\":\"简要说明，不超过 40 字\"}]}。"
    +"要求：宁缺毋滥，每类最多 3 条（proverbs 最多 2 条），没有就给空数组；phrase / text 必须是原句中真实连续出现的英文片段（可含变形，如 looked forward to）；"
    +"collocations 只放固定搭配、动词短语与介词搭配；phrases 只放地道、值得整块背诵的句型或写作可复用表达；proverbs 只放真正的谚语、习语、格言；不要列普通主谓宾、字面组合或基础短语（如 look at、go to、a lot of、very good、I think、in the morning、have a good time 等），也不要把整句普通句子当短语；释义用简体中文。";
  const p=aiAskJson(sys,raw,{temperature:0.2,maxTokens:4096,timeout:90000},c=>aiJsonParse(c,["collocations","phrases","proverbs","grammar"])).then(res=>{
    if(res.error)return {ok:false,error:res.error};
    const cleaned=aiInsightClean(res.data,raw);
    aiInsCache[ck]={d:cleaned,t:Date.now()};aiInsDirty=true;aiInsSave();
    return {ok:true,data:cleaned};
  });
  aiInsPending[ck]=p;
  const fin=()=>{delete aiInsPending[ck];};
  p.then(fin,fin);
  return p;
}
/* 语法亮点单独一次调用，与重点词块 / 精读并发，先出先渲染 */
function aiGrammar(text){
  const raw=olClean(text);
  if(!raw)return Promise.resolve({ok:false,error:"没有句子内容"});
  if(!aiReady())return Promise.resolve({ok:false,error:"AI 未配置"});
  const sys="你是英语语法老师。只输出严格 JSON（不要代码块、不要多余文字）："
    +'{"grammar":[{"point":"原句中的语法或句型亮点","explain":"简要说明，不超过 40 字"}]}'
    +"。要求：最多 4 条，没有就给空数组，说明用简体中文。";
  return aiAskJson(sys,raw,{temperature:0.2,maxTokens:1200,timeout:45000},c=>aiJsonParse(c,["grammar"])).then(res=>{
    if(res.error)return {ok:false,error:res.error};
    return {ok:true,data:{grammar:Array.isArray(res.data&&res.data.grammar)?res.data.grammar:[]}};
  });
}
const AI_INS_GROUPS=[
  {k:"collocations",t:"短语搭配",kind:"phrase"},
  {k:"phrases",t:"优秀短语 / 句型",kind:"phrase"},
  {k:"proverbs",t:"谚语 · 习语",kind:"sentence"}
];
function aiInsHeadHtml(){return `<div class="sec-h ai-ins-h"><span>AI 精读 · 重点识别</span><button class="ai-ins-re" data-aiins-re="1" title="重新让 AI 识别这句话的重点（短语搭配 / 优秀短语 / 谚语）">重新识别</button></div>`;}
function aiInsightRender(pop,box,raw,r){
  if(!r||!r.ok){
    const failTxt=aiReady()?((r&&r.error)||"AI 识别失败"):"AI 未配置";
    box.innerHTML=aiInsHeadHtml()+`<div class="ai-ins-fail">${esc(failTxt)}${aiReady()?` <button class="ai-ins-link" data-aiins-re="1">重试</button>`:` <button class="ai-ins-link" data-aiins-cfg="1">去配置</button>`}</div>`;
    return;
  }
  const d=aiInsightClean(r.data||{},raw);let h=aiInsHeadHtml(),any=false;
  AI_INS_GROUPS.forEach(g=>{
    const items=Array.isArray(d[g.k])?d[g.k]:[];
    if(!items.length)return;
    const seen={};let chips="";
    items.slice(0,5).forEach(it=>{
      const head=String((g.k==="collocations"?it.phrase:it.text)||"").replace(/\s+/g," ").trim();
      if(!head||seen[head.toLowerCase()])return;seen[head.toLowerCase()]=1;
      const mean=String(it.mean||"").trim(),why=String(it.note||it.why||"").trim();
      const cur=findByKey(vocabKey(head));
      chips+=`<span class="chip ai-chip${cur?" "+vTagClass(cur):""}" data-ins="1" data-ins-kind="${g.kind}" data-head="${esc(head)}" data-mean="${esc(mean)}" data-note="${esc(why)}" title="${esc(head+"："+(mean||"")+(why?"（"+why+"）":""))}"><span class="ai-chip-t"><b>${esc(head)}</b>${esc(shortMean(mean))}</span>`
        +tagBtnsHtml({head,mean,kind:g.kind,pos:g.kind==="sentence"?"句子":"短语",note:why,pid:"ai",origin:"insight",q:head})
        +`</span>`;
    });
    if(!chips)return;any=true;
    h+=`<div class="ai-ins-grp" data-ins-grp="${g.k}"><div class="ai-ins-sh"><em>${esc(g.t)}</em><button class="ai-ins-all" data-aiins-all="${g.k}" data-aiins-tag="rec" title="把这一组全部加入「会看」（黄色高亮）">＋ 全部会看</button><button class="ai-ins-all" data-aiins-all="${g.k}" data-aiins-tag="write" title="把这一组全部加入「会写」（红色高亮）">＋ 全部会写</button></div><div class="chips">${chips}</div></div>`;
  });
  const gr=Array.isArray(d.grammar)?d.grammar:[];
  if(gr.length){
    let li="";gr.slice(0,4).forEach(x=>{const p=String(x.point||"").trim(),e2=String(x.explain||"").trim();if(p||e2)li+=`<li><b>${esc(p)}</b>${e2?" — "+esc(e2):""}</li>`;});
    if(li){any=true;h+=`<div class="ai-ins-grp ai-ins-gram"><div class="ai-ins-sh"><em>语法 · 句型亮点</em></div><ul class="ai-ins-ul">${li}</ul></div>`;}
  }
  h+=`<div class="ai-ins-tip">${any?"每条重点直接点「会看」或「会写」；谚语 / 整句按「句子」保存；删除请到生词表最后一列点「删除」":"AI 没有识别出明显重点，可点「重新识别」或把句子加入 AI 对话提问"}${r.partial?" · 其余内容仍在识别中…":""}</div>`;
  box.innerHTML=h;
}
function aiInsightBind(pop,box,raw){
  box.onclick=e=>{
    const t=e.target;if(!t||!t.closest)return;
    /* 「会看 / 会写」双按钮由 popBind 的 [data-vtag] 统一处理，此处不拦截 */
    if(t.closest("[data-vtag]"))return;
    if(t.closest("[data-aiins-re]")){e.stopPropagation();aiInsightRun(pop,raw,true);return;}
    if(t.closest("[data-aiins-cfg]")){e.stopPropagation();openAiCfg();return;}
    const all=t.closest("[data-aiins-all]");
    if(all){e.stopPropagation();aiInsAddGroup(pop,box,raw,all.dataset.aiinsAll,all.dataset.aiinsTag);return;}
  };
}
function aiInsAddOne(pop,head,kind,mean,why,ctxEn,tag){
  const key=vocabKey(head);if(!key)return "skip";
  const want=tag==="write"?"write":"rec";
  const cur=findByKey(key);
  if(cur){
    if(vTagOf(cur)===want)return "exists";
    cur.tag=want;cur.u=Date.now();
    return "changed";
  }
  const en=mkVocabItem({key,head,phonetic:"",mean:mean||"",note:why?("AI 精读 · "+why):"AI 精读重点",kind:kind==="sentence"?"sentence":"phrase",pos:kind==="sentence"?"句子":"短语",online:mean?1:0,tag:want,ctxEn:ctxEn||"",ctxZh:"",pid:"ai",uid:"",aid:(art&&art.id)||"",ex:"",ts:Date.now()});
  en.u=Date.now();vocab.unshift(en);
  if(!mean||!/[\u4e00-\u9fa5]/.test(mean)){en.online=0;fillVocabOnline(en);}
  return "added";
}
function aiInsSyncChips(box){
  if(!box)return;
  box.querySelectorAll(".ai-chip").forEach(c=>{
    const key=vocabKey(c.dataset.head||""),v=findByKey(key);
    c.classList.remove("tg-rec","tg-write");if(v)c.classList.add(vTagClass(v));
    syncTagBtns(c,key);
  });
}
function aiInsAddGroup(pop,box,raw,gk,tag){
  const g=AI_INS_GROUPS.find(x=>x.k===gk);if(!g)return;
  const chips=[...box.querySelectorAll('[data-ins-grp="'+gk+'"] .ai-chip')];
  let added=0,changed=0,has=0;
  chips.forEach(c=>{
    const head=c.dataset.head||"";if(!head)return;
    const r=aiInsAddOne(pop,head,g.kind,c.dataset.mean||"",c.dataset.note||"",(pop&&pop._ctx&&pop._ctx.speakText)||raw||"",tag);
    if(r==="added")added++;else if(r==="changed")changed++;else if(r==="exists")has++;
  });
  if(added||changed){saveVocab();afterVocabChanged();}
  aiInsSyncChips(box);
  const lab=tag==="write"?"会写":"会看";
  toast(added||changed?`已加入「${lab}」${added} 个${changed?`，${changed} 个已改为「${lab}」`:""}${has?`（另有 ${has} 个已在该分类）`:""}`:`这一组都已在「${lab}」里（${has} 个）`);
}
/* 在弹窗的 AI 精读区里并发运行 / 重跑识别：重点词块与语法亮点分两次独立调用，先出先渲染 */
function aiInsightRun(pop,text,force){
  const box=pop&&pop.querySelector?pop.querySelector("[data-aiins]"):null;if(!box)return;
  const raw=olClean(text);if(!raw){box.innerHTML="";return;}
  if(!aiReady()){
    box.innerHTML=aiInsHeadHtml()+`<div class="ai-ins-fail">AI 未配置：配置大模型后，选中句子会自动识别 <b>短语搭配 / 优秀短语 / 谚语 / 语法亮点</b>，并可一键加入生词。<button class="ai-ins-link" data-aiins-cfg="1">去配置</button></div>`;
    aiInsightBind(pop,box,raw);return;
  }
  if(!aiCfgState.autoInsight&&!force){
    box.innerHTML=aiInsHeadHtml()+`<div class="ai-ins-fail">已关闭自动识别。<button class="ai-ins-link" data-aiins-re="1">AI 识别重点</button></div>`;
    aiInsightBind(pop,box,raw);return;
  }
  if(force){try{delete aiInsCache[aiModelName()+"::"+raw.toLowerCase()];}catch(e){}}
  const tok=++aiInsTok;box._tok=tok;box._insData={};
  box.innerHTML=aiInsHeadHtml()+`<div class="ai-ins-load"><span class="ld"></span>AI 正在精读这句话（短语搭配 · 优秀表达 · 谚语 · 语法亮点）…</div>`;
  aiInsightBind(pop,box,raw);
  let pending=2;
  const finish=r=>{
    if(!box.isConnected||box._tok!==tok)return;
    pending--;
    if(r&&r.ok&&r.data){box._insData=Object.assign({},box._insData,r.data);}
    aiInsightRender(pop,box,raw,{ok:true,data:box._insData,partial:pending>0});
    if(pop&&pop.style.display!=="none"&&pop._rect)positionPop(pop,pop._rect);
  };
  aiInsight(raw).then(finish);
  aiGrammar(raw).then(finish);
}
/* 把弹窗里的选中内容加入右侧 AI 对话（作为提问的上下文） */
function aiAttachFromPop(pop){
  const ctx=(pop&&pop._ctx)||{},en=(pop&&pop._entry)||null;
  const kind=en&&en.kind?en.kind:"word";
  const text=(en&&en.head)||ctx.speakText||"";
  const units=ctx.units||[];
  const zh=units.map(u=>zhOf(u)).filter(Boolean).join(" ");
  const mean=(en&&en.mean)||(ctx.termHit&&ctx.termHit.mean)||zh||"";
  aiAttach({type:kind==="phrase"?"phrase":kind==="sentence"?"sentence":"word",text,mean,en:(units[0]&&units[0].en)||text,zh});
  try{stopSay();pop.style.display="none";clearMarks();}catch(e){}
}
function aiAttach(item){
  if(!item||!item.text)return;
  const text=String(item.text).replace(/\s+/g," ").trim();if(!text)return;
  const type=item.type||"sentence";
  if(!aiAtt.some(a=>a.type===type&&a.text===text))aiAtt.push({type,text,mean:item.mean||"",en:item.en||"",zh:item.zh||""});
  aiRenderAtt();
  if(!aiOpen)aiToggle(true);
  setTimeout(()=>{const i=$("#aiInput");if(i)try{i.focus();}catch(e){}},60);
  toast("已加入 AI 对话上下文，输入问题后回车发送");
}

/* =====================================================================
   ===== 智能体工具（OpenAI Function Calling / tools） =====
   ===================================================================== */
const AI_TOOLS=[
  {type:"function",function:{name:"get_app_state",description:"查看当前应用状态：今天日期、当前文章标题与句子数、生词统计（进行中 / 已完成 / 今天待复习 / 逾期 / 易错）、翻译数据源、提醒是否开启、视觉模型。用户问『今天要复习什么』或需要上下文时先调用。",parameters:{type:"object",properties:{},required:[]}}},
  {type:"function",function:{name:"add_vocab",description:"把一个或多个单词 / 短语 / 句子加入「生词积累」，自动排好复习计划（D+1 / D+3 / D+7 / D+14）。【必须先确认分类】如果用户没说明要「会看」还是「会写」，不要直接调用本工具，先问用户选哪种，等用户回答后再调用；用户明确说了（会写 / 默写 / 拼写 → write；会看 / 认识即可 / 看懂 → rec）就按对应分类写入。一次调用可以同时混合加入会看与会写：items 里每条带自己的 tag（rec / write）；lines 每行前可加 [会看] 或 [会写] 前缀（没加的行用外层 tag，外层 tag 缺省为 rec）。【字段语义必须分清】原文（文章里含该词的句子及译文）由程序自动写入「原文」并关联 aid/uid，以支持「查看原文」跳转，不要自己把文章原句塞进 ex；ex 只填写 AI 编写的高质量英文例句 + 中文翻译（1~2 条，英文占一行、中文另起一行，多条之间空一行），没有合适例句可留空，之后可用「换例句」按钮生成。两种传参方式可任选其一或同时用：① items 数组（结构化，可带 kind / pos / note / ex，每条可带 tag）；② lines 多行文本，一行一个，英文逗号分隔「单词原文,词性,翻译」，行首可加 [会看]/[会写]（例：[会写] hesitate,v.,犹豫；踌躇\\n[会看] look forward to,短语,期待；盼望）。",parameters:{type:"object",properties:{tag:{type:"string",enum:["rec","write"],description:"外层默认分类，也是 lines 中未加 [会看]/[会写] 标记的行的分类：rec=会看（看到能认出即可，黄色高亮）；write=会写（需能拼写默写，红色高亮）。缺省 rec。"},lines:{type:"string",description:"批量添加文本：一行一个，英文逗号分隔「单词原文,词性,翻译」；行首可加 [会写] 或 [会看] 指定该行分类（可混合）。例：[会写] hesitate,v.,犹豫；踌躇\\n[会看] look forward to,短语,期待；盼望\\n[会看] Practice makes perfect.,句子,熟能生巧。词性可留空写成「单词原文,翻译」。与 items 等价，批量时优先用 lines 更省 token。"},items:{type:"array",items:{type:"object",properties:{head:{type:"string",description:"要背的英文：单词用原形；短语如 look forward to；整句 / 谚语写完整英文句子"},mean:{type:"string",description:"简体中文译文 / 释义（必填，不能为空）"},pos:{type:"string",description:"词性，如 n. / v. / adj. / 短语 / 句子，可省略"},kind:{type:"string",enum:["word","phrase","sentence"],description:"word 单词 / phrase 短语搭配 / sentence 整句、谚语、例句"},tag:{type:"string",enum:["rec","write"],description:"该条分类（会看 rec / 会写 write），可逐条不同，缺省用外层 tag"},note:{type:"string",description:"用法提示或备注（用户自定义说明），可省略"},ex:{type:"string",description:"例句（不是文章原句）：AI 编写的 1~2 条英文例句 + 中文翻译，英文与中文各占一行，多条之间空一行；可省略"}},required:["head","mean"]}}},required:[]}}},
  {type:"function",function:{name:"update_vocab",description:"批量修改或删除生词积累里已有的一条或多条内容（改译文 / 词性 / 分类 / 备注 / 例句，或删除）。一次改多条时用 items 数组，每条带 head 及要修改的字段，避免逐条调用。",parameters:{type:"object",properties:{head:{type:"string",description:"要修改的词条英文（单词 / 短语 / 句子）；用 items 批量时可省略"},tag:{type:"string",enum:["rec","write"],description:"改为 会看 / 会写"},mean:{type:"string",description:"新的中文释义或译文"},pos:{type:"string",description:"新的词性"},note:{type:"string",description:"新的备注 / 用法提示"},ex:{type:"string",description:"新的例句（英文、换行、中文翻译；不是文章原句）"},remove:{type:"boolean",description:"true=从生词积累删除该条"},items:{type:"array",description:"批量修改：每项含 head 及上述要改的字段（tag / mean / pos / note / ex / remove）",items:{type:"object",properties:{head:{type:"string"},tag:{type:"string",enum:["rec","write"]},mean:{type:"string"},pos:{type:"string"},note:{type:"string"},ex:{type:"string"},remove:{type:"boolean"}},required:["head"]}}},required:[]}}},
  {type:"function",function:{name:"add_examples",description:"给生词积累里已有的一条或多条单词 / 短语批量追加『英文例句 + 中文翻译』到例句列（不是原文列）。支持 items 数组一次给多个词添加例句，避免逐条调用；先自己编写 1~3 条高质量例句，再调用本工具写入。",parameters:{type:"object",properties:{head:{type:"string",description:"单个词条英文（须与列表中的 head 一致；单词用原形）；批量时用 items 可省略"},examples:{type:"array",items:{type:"object",properties:{en:{type:"string",description:"英文例句"},zh:{type:"string",description:"中文翻译"}},required:["en","zh"]},description:"1~3 个例句（与 head 搭配使用）"},items:{type:"array",description:"批量添加例句：每项含 head 和 examples",items:{type:"object",properties:{head:{type:"string"},examples:{type:"array",items:{type:"object",properties:{en:{type:"string"},zh:{type:"string"}},required:["en","zh"]}}},required:["head","examples"]}}},required:[]}}},
  {type:"function",function:{name:"list_vocab",description:"查看生词积累列表（可按分类 / 关键词 / 是否今天要复习筛选）。",parameters:{type:"object",properties:{filter:{type:"string",enum:["all","rec","write","active","done","due"],description:"all 全部；rec 会看；write 会写；active 进行中；done 已完成；due 今天及之前要复习"},query:{type:"string",description:"按英文或译文模糊筛选，可省略"},limit:{type:"integer",description:"最多返回多少条，默认 30，最大 80"}},required:[]}}},
  {type:"function",function:{name:"fill_vocab_examples",description:"从当前文章（找不到再看历史文章）中为生词积累里已有但缺「原文」的词条自动补全文章原句 + 中文译文，写入原文字段并关联 aid/uid（以支持「查看原文」跳转，绝不写入例句列）。用户说『补原文 / 把原文里的句子写进去 / 查看原文跳转不准』时调用。",parameters:{type:"object",properties:{head:{type:"string",description:"只补某一个词条（单词 / 短语 / 句子），省略则补全所有缺原文的词条"},online:{type:"boolean",description:"true=文章里找不到的单词再尝试在线词典例句；默认 true"}},required:[]}}},
  {type:"function",function:{name:"find_collocations",description:"用程序内置的短语词典分析一段英文（一个句子或整段），找出其中的短语搭配 / 固定词组及其释义。用户问『这句话有哪些短语搭配 / 固定搭配』时调用，之后可把结果用 add_vocab 加入生词。",parameters:{type:"object",properties:{text:{type:"string",description:"要分析的英文句子或段落"}},required:["text"]}}},
  {type:"function",function:{name:"analyze_sentence",description:"AI 精读一句英文：识别其中的固定短语搭配（collocations）、值得积累的优秀短语 / 句型（phrases）、谚语 / 习语（proverbs）以及语法亮点（grammar），返回 JSON。用户想精读某句、找重点或找谚语时调用，之后可用 add_vocab 把其中条目加入生词。",parameters:{type:"object",properties:{text:{type:"string",description:"要精读的英文句子"}},required:["text"]}}},
  {type:"function",function:{name:"get_article",description:"读取主界面当前文章：标题与句子列表（可带每句译文）。用户问文章内容、让你根据文章回答问题或找句子时调用。",parameters:{type:"object",properties:{from:{type:"integer",description:"起始句序号（从 1 开始），默认 1"},to:{type:"integer",description:"结束句序号（含），默认全部；一次最多 40 句"},with_zh:{type:"boolean",description:"是否附带已生成的句子译文"}},required:[]}}},
  {type:"function",function:{name:"search_article",description:"在当前文章中按关键词（英文或中文译文）搜索句子，返回句序号、原文与译文。",parameters:{type:"object",properties:{query:{type:"string",description:"关键词"}},required:["query"]}}},
  {type:"function",function:{name:"set_article_text",description:"把一段英文文本放到主界面左侧输入框并立即解析显示成文章（覆盖或追加）。用户在对话里直接给出一篇英文、或你识别出图片文字后，用它更新主界面。",parameters:{type:"object",properties:{text:{type:"string",description:"完整英文文章（段落之间空一行）"},append:{type:"boolean",description:"true=追加到现有文章末尾；默认 false=覆盖"}},required:["text"]}}},
  {type:"function",function:{name:"translate_article",description:"把当前文章里还没有译文的句子自动翻译并显示（用当前选中的翻译数据源；每句 1 次请求，limit 不要太大）。",parameters:{type:"object",properties:{limit:{type:"integer",description:"本次最多翻译多少句，默认 6，最大 30"}},required:[]}}},
  {type:"function",function:{name:"translate_text",description:"把一段英文翻译成简体中文（用户问『这句话 / 这个单词是什么意思』但没有选中内容可引用时用）。",parameters:{type:"object",properties:{text:{type:"string",description:"要翻译的英文"}},required:["text"]}}},
  {type:"function",function:{name:"get_review_plan",description:"查看复习计划：今天要复习（含逾期）的单词清单，以及未来几天的排期。用户问『今天复习什么 / 明天要复习哪些』或要调整复习时先调用。",parameters:{type:"object",properties:{days:{type:"integer",description:"向后看多少天的排期，默认 7，最大 14"}},required:[]}}},
  {type:"function",function:{name:"update_review",description:"调整复习状态：postpone 延后本次复习 N 天（head 传「*」表示今天及之前所有未完成的词条）；done 本次达标；error 标为易错；clear_error 人工改标为达标（撤销易错并让本次通过）。",parameters:{type:"object",properties:{head:{type:"string",description:"词条英文（单词 / 短语 / 句子）；「*」代表今天及之前所有未完成的词条（用于批量延后）"},action:{type:"string",enum:["postpone","done","error","clear_error"],description:"动作"},days:{type:"integer",description:"postpone 时顺延的天数，默认 1，最大 60"}},required:["action"]}}},
  {type:"function",function:{name:"get_reminder",description:"查看每日复习提醒（Webhook）设置：是否开启、复习 / 未完成提醒时间、星期规则、静默时段、企业微信 / 飞书是否已配置。",parameters:{type:"object",properties:{},required:[]}}},
  {type:"function",function:{name:"set_reminder",description:"修改每日复习提醒（Webhook）设置，只修改传入的字段。",parameters:{type:"object",properties:{enabled:{type:"boolean"},review_on:{type:"boolean"},review_time:{type:"string",description:"复习提醒时间 HH:MM，如 08:00"},incomplete_on:{type:"boolean"},incomplete_time:{type:"string",description:"未完成再提醒时间 HH:MM，如 20:00"},days:{type:"string",enum:["all","weekdays"]},max_items:{type:"integer",description:"每条消息最多列出多少个词条（3~50）"},quiet_on:{type:"boolean"},quiet_start:{type:"string",description:"静默开始 HH:MM"},quiet_end:{type:"string",description:"静默结束 HH:MM"},webhook_wecom:{type:"string",description:"企业微信机器人 Webhook 地址（传空字符串清空）"},webhook_feishu:{type:"string",description:"飞书机器人 Webhook 地址（传空字符串清空）"},webhook_feishu_secret:{type:"string",description:"飞书机器人签名密钥（可选）"}},required:[]}}},
  {type:"function",function:{name:"test_webhook",description:"向已配置的企业微信 / 飞书 Webhook 发送一条测试消息，确认提醒能否送达。",parameters:{type:"object",properties:{channel:{type:"string",enum:["wecom","feishu"],description:"缺省时用已配置的渠道"}},required:[]}}},
  {type:"function",function:{name:"ocr_image",description:"识别用户刚发来的图片中的文字（调用视觉模型）。默认识别后直接替换主界面文章并解析显示。",parameters:{type:"object",properties:{index:{type:"integer",description:"第几张图片（从 1 开始），默认最后一张"},instruction:{type:"string",description:"额外识别要求，可省略"},apply:{type:"boolean",description:"是否把识别结果直接显示到主界面，默认 true"}},required:[]}}},
  {type:"function",function:{name:"open_vocab_panel",description:"打开「生词积累」面板并切到指定标签页。",parameters:{type:"object",properties:{tab:{type:"string",enum:["list","rev","done","remind"],description:"list 生词表 / rev 日期复习 / done 已完成 / remind 提醒设置"}},required:["tab"]}}}
];
function aiExText(ex){
  if(!ex)return "";
  if(typeof ex==="string")return ex.trim();
  if(Array.isArray(ex))return ex.map(x=>typeof x==="string"?x.trim():(x&&x.en?String(x.en).trim()+(x.zh?"\n"+String(x.zh).trim():""):"")).filter(Boolean).join("\n\n");
  if(typeof ex==="object"&&ex.en)return String(ex.en).trim()+(ex.zh?"\n"+String(ex.zh).trim():"");
  return String(ex);
}
/* ===== AI 生成 / 换一个例句：核心生成函数（生词表、复习表格、添加/编辑弹窗共用） =====
   opt={kind,mean,pos,avoid}；avoid 传已有例句，要求 AI 换一批不重复的新例句 */
async function aiMakeExamples(head,opt){
  opt=opt||{};
  head=String(head||"").replace(/\s+/g," ").trim();
  const kind=opt.kind==="sentence"?"sentence":(opt.kind==="phrase"?"phrase":"word");
  const mean=String(opt.mean||"").trim(),pos=String(opt.pos||"").trim();
  const unit=kind==="sentence"?"句子":kind==="phrase"?"短语":"单词";
  const sys="你是资深的英语写作与考研英语老师，擅长为单词、短语编写高质量、地道、可直接积累复用的英文例句。请只输出一个 JSON 对象（不要 Markdown 代码块，不要任何多余解释），结构为："
    +'{"examples":[{"en":"英文例句","zh":"简体中文译文"}]}。'
    +"要求：1）"+(kind==="sentence"?"给出 1~2 条与原句意思相近、表达更地道的同义改写例句":"给出 2~3 条例句")+"；"
    +(kind==="sentence"?"":"2）每条例句必须真实、连续地包含该"+unit+"本身或其常见变形（时态、单复数、比较级、副词形式），不得用其他词替换；")
    +"3）每条例句 12~26 个单词，语境具体、信息完整、自然地道，体现真实用法；不同例句尽量覆盖不同义项或不同搭配，不要重复同一句型；"
    +"4）每条英文例句配准确、通顺的简体中文译文，译文只翻译例句本身，不要解释或标注；"
    +"5）英文例句用常规大小写与标点，不要编号、不要加引号。";
  const oldEx=String(opt.avoid||"").trim();
  const user="请为下面这个英文"+unit+"生成高质量例句：\n"+head+(kind!=="sentence"&&pos?"（"+pos+"）":"")+(kind!=="sentence"&&mean?"\n中文释义："+mean:"")
    +(oldEx?"\n\n请换一批与下列已有例句完全不同的新例句（不要重复句型和用词）：\n"+oldEx.slice(0,600):"");
  let r=null;
  try{r=await aiAskJson(sys,user,{temperature:0.85,maxTokens:1600,timeout:90000},c=>aiJsonParse(c,["examples"]));}
  catch(e){r={error:String((e&&e.message)||e)};}
  if(!r||r.error)return {items:[],error:String((r&&r.error)||"AI 请求失败").slice(0,160)};
  const arr=r.data&&Array.isArray(r.data.examples)?r.data.examples:[];
  const re=kind==="sentence"?null:exMatchRe(head,kind);
  const items=[],loose=[],seen={};
  arr.forEach(x=>{
    if(!x||typeof x!=="object")return;
    let en=String(x.en||x.eg||x.sentence||x.text||"").replace(/\s+/g," ").trim();
    const zh=String(x.zh||x.cn||x.translation||x.mean||"").replace(/\s+/g," ").trim();
    en=en.replace(/^[\s"'\u201c\u201d]+|[\s"'\u201c\u201d]+$/g,"").trim();
    if(!en||!/[A-Za-z]/.test(en)||en.length>320)return;
    if(!zh||!/[\u4e00-\u9fa5]/.test(zh))return;
    if(seen[en.toLowerCase()])return;
    seen[en.toLowerCase()]=1;
    let hit=true;
    if(re){re.lastIndex=0;hit=re.test(en);}
    (hit?items:loose).push({en,zh});
  });
  if(!items.length&&loose.length)loose.slice(0,2).forEach(x=>items.push(x));
  if(!items.length)return {items:[],error:(kind==="sentence"||!re)?"AI 没有返回可用例句，请重试":"AI 返回的例句没有包含「"+head+"」或缺少中文译文，请重试"};
  return {items:items.slice(0,3)};
}
function aiExTextOf(items){return items.map(x=>x.en+"\n"+x.zh).join("\n\n").slice(0,4000);}
/* 按词条生成新例句并替换 v.ex（供生词表 / 复习模式 / 快速复习的「换例句」按钮调用） */
async function aiGenExamples(key,opts){
  opts=opts||{};
  const v=findByKey(key);
  if(!v)return;
  if(!aiReady()){toast("请先在「AI 助手 → 模型设置」里配置大模型");return;}
  if(exAiBusy[key])return;
  exAiBusy[key]=true;delete exAiErr[key];
  const refresh=()=>{try{if(typeof aiRefreshExViews==="function")aiRefreshExViews();}catch(e){}};
  refresh();
  const res=await aiMakeExamples(v.head,{kind:v.kind,mean:v.mean,pos:posOf(v),avoid:opts.avoid||v.ex});
  delete exAiBusy[key];
  if(res.error||!res.items.length){
    exAiErr[key]=res.error||"AI 生成例句失败";
    refresh();toast("AI 生成例句失败："+exAiErr[key]);
    return;
  }
  const v2=findByKey(key)||v;
  v2.ex=aiExTextOf(res.items);
  v2.u=Date.now();
  saveVocab();refresh();
  /* 若添加/编辑弹窗正打开且编辑的是同一词条，同步例句输入框 */
  try{
    const ve=$("#vEdit");
    if(ve&&ve.classList.contains("open")&&typeof veOldKey!=="undefined"&&veOldKey===key&&$("#veEx")){
      $("#veEx").value=v2.ex;
      if($("#veExSt"))$("#veExSt").textContent="AI 已换一批新例句，可继续编辑或保存";
    }
  }catch(e){}
  toast("AI 已换 "+res.items.length+" 条新例句");
}
function aiRefreshExViews(){
  try{if(typeof renderVocab==="function")renderVocab();}catch(e){}
  try{if(typeof renderRev==="function")renderRev();}catch(e){}
  try{if(typeof renderDone==="function")renderDone();}catch(e){}
  try{if(typeof qrOpen!=="undefined"&&qrOpen&&typeof qrRenderCard==="function")qrRenderCard();}catch(e){}
}
function aiRefreshVocabPanel(){aiRefreshExViews();}
function aiNormKind(k,head){
  if(k==="sentence"||k==="phrase"||k==="word")return k;
  const s=String(head||""),tk=s.split(/\s+/).filter(Boolean);
  if(/[.!?;:]$/.test(s.trim())||tk.length>8||s.length>56)return "sentence";
  return tk.length>1?"phrase":"word";
}
function aiVocabLine(v){
  const n=curNode(v),t=todayStr();
  const state=v.doneAt?"已完成":("进行中"+(n?(" "+n.d+" 下次 "+n.due+(n.due<t?"（逾期）":n.due===t?"（今天）":"")):""));
  return `${v.head}｜${posOf(v)}｜${String(v.mean||"").slice(0,60)}｜${vTagLabel(v)}${v.err?"｜易错":""}｜${state}${v.ex?"｜有例句":""}`;
}
function aiFindVocab(head){
  const k=vocabKey(head||"");if(!k)return null;
  let v=findByKey(k);
  if(!v){const w=lookupWord(String(head||"").trim());if(w&&w.head)v=findByKey(vocabKey(w.head));}
  return v||null;
}
function aiAddOne(it,defTag){
  if(!it||!it.head)return null;
  let head=String(it.head).replace(/[’]/g,"'").replace(/\s+/g," ").trim();
  if(!head||!/[A-Za-z]/.test(head))return {head:head||"(空)",status:"skipped",why:"不含英文"};
  if(head.length>400)head=head.slice(0,400);
  const kind=aiNormKind(it.kind,head);
  const rawTag=String(it.tag===undefined||it.tag===null?"":it.tag).trim().toLowerCase()||String(defTag||"").toLowerCase();
  const tag=(rawTag==="write"||rawTag==="会写"||rawTag==="写")?"write":"rec";
  if(kind==="word"){
    const w=lookupWord(head);
    if(w&&w.head)head=w.head;else if(/^[A-Za-z][A-Za-z'\-]*$/.test(head))head=head.toLowerCase();
  }
  const key=vocabKey(head);if(!key)return {head,status:"skipped",why:"无效"};
  const cur=findByKey(key);
  if(cur){
    if(vTagOf(cur)!==tag){cur.tag=tag;cur.u=Date.now();return {head,key,status:"updated",tagLabel:VTAG_LABEL[tag]};}
    return {head,key,status:"skipped",why:"已在生词本（"+VTAG_LABEL[vTagOf(cur)]+"）"};
  }
  const w=kind==="word"?lookupWord(head):(kind==="phrase"?lookupPhrase(head):null);
  const mean=String(it.mean||(w&&w.mean)||"").trim();
  const note=String(it.note||((w&&w.mean)?(w.note||""):"")).trim();
  const pos=String(it.pos||extractPos(mean,kind)||(kind==="sentence"?"句子":kind==="phrase"?"短语":"")).trim();
  const en=mkVocabItem({key,head,phonetic:kind==="word"&&w?w.phonetic||"":"",mean,note,kind,pos,online:mean?1:0,tag,ctxEn:"",ctxZh:"",pid:"ai",uid:"",aid:(art&&art.id)||"",ex:"",ts:Date.now()});
  en.u=Date.now();
  /* 原文由程序按 head 从当前 / 历史文章匹配并写入 ctxEn/ctxZh + aid/uid（供「查看原文」跳转）；
     ex 只放 AI 给的例句，绝不把文章原句写进 ex */
  let exTxt=aiExText(it.ex);
  if(exTxt)en.ex=exTxt;
  if(typeof findExInArt==="function"){
    try{
      const ax=findExInArt(en);
      if(ax){
        en.ctxEn=en.ctxEn||ax.en;
        en.ctxZh=en.ctxZh||ax.zh||"";
        en.aid=en.aid||ax.artId||"";
        en.uid=en.uid||ax.uid||"";
      }
    }catch(e){}
  }
  vocab.unshift(en);
  return {head,key,status:"added",needFill:!mean||!/[\u4e00-\u9fa5]/.test(mean),needMean:!mean||!/[\u4e00-\u9fa5]/.test(mean),needEx:!en.ex};
}
function aiToolAppState(){
  const t=todayStr(),act=activeVocab();
  const due=act.filter(v=>{const n=curNode(v);return n&&n.due===t;}).length;
  const over=act.filter(v=>{const n=curNode(v);return n&&n.due<t;}).length;
  const S=remCfg();
  return {
    date:t,weekday:WEEK_CN[parseDay(t).getDay()],
    article:art?{title:art.title,sentences:art.sents.length,translated:art.sents.filter(s=>s.zh).length}:null,
    vocab:{active:act.length,done:gradVocab().length,due_today:due,overdue:over,error:act.filter(v=>v.err).length},
    trans_source:OL_SOURCES[curTransSrc()]?OL_SOURCES[curTransSrc()].name:curTransSrc(),
    ai:{model:aiModelName(),vision:aiVisionName(),tools:aiCfgState.tools!==false,thinking:aiThinkOn()},
    reminder:{enabled:!!S.enabled,channels:remChannels(S).map(remChanName),review_time:S.review_time,incomplete_time:S.incomplete_time}
  };
}
function aiToolAddVocab(args){
  /* 容错：模型可能把参数传成字符串 / 数组 / 其它字段名，统一整理成词条列表 */
  if(typeof args==="string"){const s=args.trim();try{const p=JSON.parse(s);args=p&&typeof p==="object"?p:{lines:s};}catch(e){args={lines:s};}}
  if(Array.isArray(args))args={items:args};
  if(!args||typeof args!=="object")args={};
  const defTag=args.tag==="write"?"write":"rec";
  const list=[],lineErrs=[];
  const takeLines=a=>{
    if(Array.isArray(a))a=a.join("\n");
    if(typeof a!=="string"||!a.trim())return;
    if(typeof parseVocabBatch==="function"){
      parseVocabBatch(a).forEach(r=>{
        if(r.err){lineErrs.push("第 "+r.no+" 行："+r.err);return;}
        list.push({head:r.head,pos:r.pos,mean:r.mean,kind:r.kind,tag:r.tag||defTag});
      });
    }else{
      String(a).split(/\r?\n/).forEach((ln,i)=>{
        const raw=String(ln||"").trim();if(!raw)return;
        const p=(raw.indexOf("\t")>=0?raw.split("\t"):raw.split(",")).map(x=>x.trim());
        if(p.length<2||!/[A-Za-z]/.test(p[0]||"")){lineErrs.push("第 "+(i+1)+" 行：格式应为 单词原文,词性,翻译");return;}
        const kd=typeof kindOfText==="function"?kindOfText(p[0]):"word";
        if(p.length===2)list.push({head:p[0],mean:p[1],kind:kd,tag:defTag});
        else list.push({head:p[0],pos:p[1],mean:p.slice(2).filter(x=>x!=="").join(", "),kind:kd,tag:defTag});
      });
    }
  };
  const pushObj=it=>{
    if(it===undefined||it===null)return;
    if(typeof it==="string"){
      const t=it.trim();if(!t)return;
      if(t[0]==="{"||t[0]==="["){try{const p=JSON.parse(t);if(Array.isArray(p)){p.forEach(pushObj);return;}if(p&&typeof p==="object"){if(p.head||p.word||p.en||p.phrase||p.text){pushObj(p);return;}}}catch(e){}}
      takeLines(t);return;
    }
    if(typeof it!=="object")return;
    const head=it.head||it.word||it.en||it.phrase||it.text||it.w||"";
    if(!String(head).trim())return;
    let mean=it.mean||it.zh||it.trans||it.translation||it.meaning||it.def||"";
    if(typeof mean!=="string")mean=String(mean||"");
    let ex=it.ex!==undefined?it.ex:(it.examples!==undefined?it.examples:(it.example!==undefined?it.example:""));
    if(Array.isArray(ex))ex=ex.map(x=>typeof x==="string"?x:(x&&x.en?String(x.en)+(x.zh?"\n"+String(x.zh):""):"")).filter(Boolean).join("\n\n");
    else if(ex&&typeof ex==="object")ex=String(ex.en||"")+(ex.zh?"\n"+String(ex.zh):"");
    if(!ex&&it.note&&/[\u4e00-\u9fa5]/.test(String(it.note))&&/\n/.test(String(it.note)))ex=String(it.note);
    const tag=it.tag!==undefined?it.tag:(it.type!==undefined?it.type:(it.category!==undefined?it.category:undefined));
    if(typeof mean!=="string")mean=String(mean||"");
    list.push(Object.assign({},it,{head:String(head),mean:String(mean),ex:ex===undefined||ex===null?"":ex,tag:tag===undefined?defTag:tag}));
  };
  const takeItems=a=>{
    if(a===undefined||a===null)return;
    if(Array.isArray(a)){a.forEach(pushObj);return;}
    if(typeof a==="string"){const t=a.trim();if(!t)return;if(t[0]==="{"){pushObj(t);return;}takeLines(t);return;}
    if(typeof a==="object")pushObj(a);
  };
  if(args.items!==undefined)takeItems(args.items);
  if(args.lines!==undefined){
    if(Array.isArray(args.lines))args.lines.forEach(x=>{if(x&&typeof x==="object")pushObj(x);else takeLines(String(x||""));});
    else takeLines(args.lines);
  }
  if(!list.length&&!lineErrs.length){
    ["words","entries","vocab","data","list","text","content"].forEach(k=>{if(args[k]!==undefined&&!list.length)takeItems(args[k]);});
  }
  if(!list.length){
    if(lineErrs.length)return {error:"lines 格式有误："+lineErrs.slice(0,4).join("；")+(lineErrs.length>4?"…":"")+"。正确格式：一行一个，英文逗号分隔「单词原文,词性,翻译」，行首可加 [会看] / [会写]，例：[会写] hesitate,v.,犹豫；踌躇"};
    const ks=Object.keys(args).filter(k=>args[k]!==undefined&&args[k]!==null&&args[k]!=="");
    return {error:"没有收到要添加的词条（收到的参数："+(ks.length?ks.map(k=>k+"="+JSON.stringify(args[k]).slice(0,24)).join("、"):"无")+"）。请二选一传参：① items 数组，每条含 head、mean、ex，可带 tag:\"rec\"|\"write\"；② lines 多行文本，一行一个「单词原文,词性,翻译」，行首可加 [会看]/[会写]，例：[会写] hesitate,v.,犹豫；踌躇。不要传空数组 / 空字符串。"};
  }
  const added=[],updated=[],skipped=[],fill=[],missingEx=[],missingMean=[];
  list.slice(0,60).forEach(it=>{
    const r=aiAddOne(it,defTag);if(!r)return;
    if(r.status==="added"){added.push(r.head);if(r.needFill)fill.push(r.key);if(r.needEx)missingEx.push(r.head);if(r.needMean)missingMean.push(r.head);}
    else if(r.status==="updated")updated.push(r.head+" → "+r.tagLabel);
    else skipped.push(r.head+(r.why?"（"+r.why+"）":""));
  });
  if(added.length||updated.length){saveVocab();afterVocabChanged();}
  fill.forEach(k=>{const v=findByKey(k);if(v)fillVocabOnline(v);});
  /* 没给例句的单词：后台用公开词典例句兜底（AI 补写前的临时保障） */
  if(typeof fetchExamples==="function"){
    missingEx.slice(0,8).forEach(h=>{
      const k=vocabKey(h),v=findByKey(k);if(!v||v.ex||v.kind!=="word")return;
      fetchExamples(v.head).then(r=>{
        if(!r||!r.list||!r.list.length)return;
        const cur=findByKey(k);if(!cur||cur.ex)return;
        cur.ex=r.list.slice(0,2).map(x=>x.en+(x.zh?"\n"+x.zh:"")).join("\n\n");cur.u=Date.now();saveVocab();afterVocabChanged();
      }).catch(()=>{});
    });
  }
  const out={ok:true,added,updated,skipped,total:vocab.length};
  let note="新加入的按「首次学习="+todayStr()+"」自动排期 D+1 / D+3 / D+7 / D+14，首次复习 "+addDays(todayStr(),1);
  if(missingEx.length){out.missingEx=missingEx;note+="；以下词条还缺例句："+missingEx.join("、")+"——可在生词表点例句旁的「换例句」按钮用 AI 生成，或自己编写 1~2 条英文例句 + 简体中文翻译后调用 update_vocab（head + ex）补写";}
  if(missingMean.length){out.missingMean=missingMean;note+="；以下词条还缺中文译文："+missingMean.join("、")+"——请调用 update_vocab（head + mean）补上译文";}
  out.note=note;
  if(lineErrs.length)out.lineErrs=lineErrs;
  return out;
}
function aiUpdateOne(args){
  const v=aiFindVocab(args.head);
  if(!v)return {error:"生词积累里没有「"+args.head+"」（可先用 list_vocab 查看现有词条）"};
  if(args.remove){
    vocab=vocab.filter(x=>x.key!==v.key);saveVocab();afterVocabChanged();
    return {ok:true,removed:v.head,total:vocab.length};
  }
  const ch=[];
  if(args.tag==="rec"||args.tag==="write"){v.tag=args.tag;ch.push("分类="+VTAG_LABEL[args.tag]);}
  if(typeof args.mean==="string"&&args.mean.trim()){v.mean=args.mean.trim();v.online=1;ch.push("译文");}
  if(typeof args.pos==="string"){v.pos=args.pos.trim();ch.push("词性");}
  if(typeof args.note==="string"){v.note=args.note.trim();ch.push("备注");}
  if(typeof args.ex==="string"||args.examples!==undefined){v.ex=aiExText(args.ex!==undefined?args.ex:args.examples);ch.push("例句");}
  if(!ch.length)return {error:"没有要修改的字段（可传 tag / mean / pos / note / ex / remove）"};
  v.u=Date.now();saveVocab();afterVocabChanged();
  return {ok:true,head:v.head,changed:ch,mean:v.mean,note:v.note,ex:String(v.ex||"").slice(0,200)};
}
function aiToolUpdateVocab(args){
  const items=Array.isArray(args.items)&&args.items.length?args.items:(args.head?[args]:null);
  if(!items)return {error:"缺少 head 或 items"};
  const done=[],errors=[];
  items.forEach(it=>{
    if(!it||!String(it.head||"").trim()){errors.push("缺少 head");return;}
    const r=aiUpdateOne(it);
    if(r.error)errors.push(r.error);else done.push(r);
  });
  return {ok:true,updated:done.length,failed:errors.length?errors:undefined,items:done,total:vocab.length};
}
function aiToolAddExamples(args){
  const items=Array.isArray(args.items)&&args.items.length?args.items:(String(args.head||"").trim()?[{head:args.head,examples:args.examples}]:null);
  if(!items)return {error:"缺少 head 或 items"};
  const done=[],errors=[];
  items.forEach(it=>{
    const head=String((it&&it.head)||"").trim();
    if(!head){errors.push("缺少 head");return;}
    const v=aiFindVocab(head);
    if(!v){errors.push("生词积累里还没有「"+head+"」，请先调用 add_vocab 把它加入");return;}
    const ex=aiExText(it&&it.examples);
    if(!ex){errors.push("「"+head+"」的 examples 不能为空");return;}
    v.ex=(v.ex?v.ex.replace(/\s+$/,"")+"\n\n":"")+ex;
    if(v.ex.length>4000)v.ex=v.ex.slice(0,4000);
    v.u=Date.now();saveVocab();afterVocabChanged();
    done.push({head:v.head,excerpt:String(v.ex).slice(-400)});
  });
  return {ok:true,added:done.length,failed:errors.length?errors:undefined,items:done};
}
function aiToolFillVocabExamples(args){
  if(typeof backfillVocabExFromArticle!=="function")return {error:"当前版本不支持从原文补原文"};
  if(typeof art==="undefined"||(!art&&!(typeof hist!=="undefined"&&hist&&hist.length)))return {error:"当前还没有文章（也没有历史文章），无法从原文找例句；请先用 set_article_text 放入文章，或让用户先解析一篇文章"};
  const only=String(args.head||"").trim();
  if(only&&!aiFindVocab(only))return {error:"生词积累里没有「"+only+"」（可先用 list_vocab 查看）"};
  const r=backfillVocabExFromArticle({head:only||"",online:args.online!==false});
  const filled=r.filled||[],still=r.stillMissing||[],needZh=r.needZh||[];
  let note=filled.length?("已从原文为 "+filled.length+" 个词条补上「原文」（原句 + 中文译文，并关联文章与句子 ID）"+(needZh.length?"，其中 "+needZh.length+" 条的原文暂无译文，正在后台在线翻译补中文":"")):"没有补到新原文";
  if(still.length)note+="；以下 "+still.length+" 个在文章里没找到对应原句："+still.slice(0,12).join("、")+"，可自己编写 1~2 条英文例句+中文翻译后用 update_vocab（head + ex）写入例句列";
  return {ok:true,filled,stillMissing:still,needZh,note};
}
function aiToolListVocab(args){
  const f=args.filter||"all",q=String(args.query||"").trim().toLowerCase();
  const lim=Math.max(1,Math.min(80,parseInt(args.limit,10)||30));
  let arr=vocab.slice();
  if(f==="rec")arr=arr.filter(v=>vTagOf(v)==="rec");
  else if(f==="write")arr=arr.filter(v=>vTagOf(v)==="write");
  else if(f==="active")arr=arr.filter(v=>!revDone(v));
  else if(f==="done")arr=arr.filter(v=>revDone(v));
  else if(f==="due")arr=arr.filter(v=>{const n=curNode(v);return n&&n.due<=todayStr();});
  if(q)arr=arr.filter(v=>String(v.head||"").toLowerCase().indexOf(q)>=0||String(v.mean||"").toLowerCase().indexOf(q)>=0);
  const noEx=arr.filter(v=>!v.ex).map(v=>v.head);
  return {total:arr.length,shown:Math.min(lim,arr.length),items:arr.slice(0,lim).map(aiVocabLine),missingEx:noEx.length?noEx.slice(0,20):undefined,missingExCount:noEx.length||undefined};
}
function aiToolFindColloc(args){
  const text=String(args.text||"").trim();if(!text)return {error:"缺少 text"};
  const list=collocationsOf(text).map(c=>({phrase:c.phrase,mean:c.mean}));
  return {count:list.length,collocations:list,note:list.length?"可把需要的条目用 add_vocab（kind=phrase）加入生词积累":"内置短语词典没有匹配到，可用 analyze_sentence 让 AI 精读识别"};
}
function aiToolGetArticle(args){
  if(!art)return {error:"当前还没有文章（可用 set_article_text 放一篇，或用 ocr_image 识别图片文字）"};
  const from=Math.max(1,parseInt(args.from,10)||1),to=Math.min(art.sents.length,parseInt(args.to,10)||art.sents.length);
  const lim=Math.min(40,Math.max(0,to-from+1)),out=[];
  for(let i=from-1;i<from-1+lim;i++){const s=art.sents[i];if(!s)break;out.push((i+1)+". "+s.en+(args.with_zh&&s.zh?"\n   译："+s.zh:""));}
  return {title:art.title,total:art.sents.length,translated:art.sents.filter(s=>s.zh).length,range:from+"-"+(from+out.length-1),sentences:out};
}
function aiToolSearchArticle(args){
  if(!art)return {error:"当前还没有文章"};
  const q=String(args.query||"").trim().toLowerCase();if(!q)return {error:"缺少 query"};
  const res=[];
  art.sents.forEach((s,i)=>{if(res.length<12&&(String(s.en).toLowerCase().indexOf(q)>=0||String(s.zh||"").toLowerCase().indexOf(q)>=0))res.push({no:i+1,en:s.en,zh:s.zh||""});});
  return {query:q,count:res.length,matches:res};
}
function aiToolSetArticle(args){
  let text=String(args.text||"").replace(/\r\n?/g,"\n").trim();
  if(!text)return {error:"text 不能为空"};
  if(text.length>60000)text=text.slice(0,60000);
  const ta=$("#srcText");
  /* 临时翻译模式：不保存文章，直接把文本放进左侧原文并触发翻译 */
  if(typeof tempMode!=="undefined"&&tempMode){
    if(args.append&&ta&&ta.value.trim())text=ta.value.replace(/\s+$/,"")+"\n\n"+text;
    if(ta)ta.value=text;
    if(typeof tempUpdateDetect==="function")tempUpdateDetect();
    if(typeof tempTranslateRun==="function")tempTranslateRun();
    return {ok:true,note:"已在临时翻译左侧输入框显示并开始翻译（临时模式不保存文章）"};
  }
  if(!/[A-Za-z]/.test(text))return {error:"text 需要是非空的英文文本"};
  if(args.append&&ta&&ta.value.trim())text=ta.value.replace(/\s+$/,"")+"\n\n"+text;
  if(ta)ta.value=text;
  const ok=parseAndRender(text);
  if(!ok)return {error:"解析失败：没有识别到英文句子"};
  return {ok:true,sentences:art?art.sents.length:0,title:art?art.title:"",chars:text.length,note:"已在主界面左侧输入框显示并解析"};
}
async function aiToolTranslateArticle(args){
  if(!art)return {error:"当前还没有文章"};
  const lim=Math.max(1,Math.min(30,parseInt(args.limit,10)||6));
  const todo=art.sents.filter(s=>!String(s.zh||"").trim()).slice(0,lim);
  if(!todo.length)return {ok:true,translated:0,remaining:0,total:art.sents.length,note:"所有句子都已有译文"};
  let ok=0;
  for(const u of todo){try{const r=await onlineLookup(u.en);if(r&&r.mean){u.zh=r.mean;u.st="ok";u.src=r.src||"";u.fb=r.fb||"";ok++;}}catch(e){}}
  if(ok){saveArt();renderArt();}
  return {ok:true,translated:ok,remaining:art.sents.filter(s=>!String(s.zh||"").trim()).length,total:art.sents.length};
}
async function aiToolTranslateText(args){
  const text=String(args.text||"").trim();if(!text)return {error:"缺少 text"};
  const m=await aiTranslate(text);
  return m?{ok:true,translation:m}:{error:"翻译失败：请确认已设置大模型的 Base URL 与模型名称，且网络可用"};
}
function aiToolReviewPlan(args){
  const t=todayStr(),days=Math.max(1,Math.min(14,parseInt(args.days,10)||7));
  const over=[],today=[],byDay={};
  activeVocab().forEach(v=>{
    const n=curNode(v);if(!n)return;
    const item=aiVocabLine(v);
    if(n.due<t)over.push(item);else if(n.due===t)today.push(item);else{(byDay[n.due]=byDay[n.due]||[]).push(item);}
  });
  const upcoming=[];
  for(let i=1;i<=days;i++){const d=addDays(t,i);if(byDay[d])upcoming.push({date:d,label:dayLabel(d),items:byDay[d]});}
  return {today:t,overdue_count:over.length,overdue:over.slice(0,40),today_count:today.length,today:today.slice(0,40),upcoming,completed:gradVocab().length,note:"update_review 的 postpone 可把今天及之前未完成的顺延 N 天；调整后会自动重新排期"};
}
function aiToolUpdateReview(args){
  const action=["postpone","done","error","clear_error"].indexOf(args.action)>=0?args.action:null;
  if(!action)return {error:"action 必须是 postpone / done / error / clear_error"};
  const t=todayStr(),head=String(args.head||"").trim()||"*";
  let targets=[];
  if(head==="*"){
    targets=activeVocab().filter(v=>{const n=curNode(v);return n&&n.due<=t;});
    if(!targets.length)return {ok:true,affected:0,note:"今天及之前没有待复习的词条"};
  }else{
    const v=aiFindVocab(head);
    if(!v)return {error:"生词积累里没有「"+head+"」（可先用 list_vocab 或 get_review_plan 查看）"};
    if(revDone(v)&&action!=="clear_error")return {error:"「"+v.head+"」四轮复习已全部完成（在「已完成」表），不能再调整复习状态"};
    targets=[v];
  }
  const nDays=Math.max(1,Math.min(60,parseInt(args.days,10)||1)),done=[];
  targets.forEach(v=>{
    const node=curNode(v);
    if(action==="postpone"){
      if(!node){done.push(v.head+"：已完成，无需延后");return;}
      const base=node.due>t?node.due:t;node.due=addDays(base,nDays);v.u=Date.now();done.push(v.head+" → "+node.due);
    }else if(action==="done"){
      if(!node){done.push(v.head+"：已完成");return;}
      gradeNode(v,node,true,true);done.push(v.head+(revDone(v)?" → 四轮完成，已移入已完成表":" → 本次达标"));
    }else if(action==="error"){
      if(!node){done.push(v.head+"：已完成");return;}
      node.err=true;v.err=true;v.u=Date.now();done.push(v.head+" → 易错");
    }else{
      if(node&&node.err){gradeNode(v,node,true,true);done.push(v.head+(revDone(v)?" → 已移入已完成表":" → 达标（撤销易错）"));}
      else if(v.err){v.err=false;v.u=Date.now();done.push(v.head+" → 取消易错标记");}
      else done.push(v.head+"：当前没有易错标记");
    }
  });
  saveVocab();afterVocabChanged();
  return {ok:true,action,days:action==="postpone"?nDays:undefined,affected:done.length,detail:done.slice(0,40)};
}
function aiRemSummary(){
  const S=remCfg();
  return {enabled:!!S.enabled,review_on:!!S.review_on,review_time:S.review_time,incomplete_on:!!S.incomplete_on,incomplete_time:S.incomplete_time,days:S.days==="weekdays"?"weekdays":"all",max_items:S.max_items,quiet_on:!!S.quiet_on,quiet_start:S.quiet_start,quiet_end:S.quiet_end,webhook_wecom:S.webhook_wecom?"已配置":"未配置",webhook_feishu:S.webhook_feishu?"已配置":"未配置",webhook_feishu_secret:S.webhook_feishu_secret?"已配置":"未配置",last_result:S.last_result||""};
}
function aiToolSetReminder(args){
  const S=remCfg(),ch=[];
  const isTime=v=>/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v||"").trim());
  ["enabled","review_on","incomplete_on","quiet_on"].forEach(k=>{if(args[k]!==undefined){S[k]=!!args[k];ch.push(k+"="+S[k]);}});
  ["review_time","incomplete_time","quiet_start","quiet_end"].forEach(k=>{
    if(args[k]===undefined)return;
    if(!isTime(args[k])){ch.push(k+"（时间格式应为 HH:MM，已忽略）");return;}
    let v=String(args[k]).trim();if(v.length===4)v="0"+v;
    S[k]=v;ch.push(k+"="+v);
  });
  if(args.days==="all"||args.days==="weekdays"){S.days=args.days;ch.push("days="+S.days);}
  if(args.max_items!==undefined){S.max_items=Math.max(3,Math.min(50,parseInt(args.max_items,10)||12));ch.push("max_items="+S.max_items);}
  ["webhook_wecom","webhook_feishu","webhook_feishu_secret"].forEach(k=>{
    if(args[k]===undefined)return;
    const v=String(args[k]||"").trim();
    if(k!=="webhook_feishu_secret"&&v&&!/^https?:\/\//i.test(v)){ch.push(k+"（地址需以 http:// 或 https:// 开头，已忽略）");return;}
    S[k]=v;ch.push(k+(v?"=已更新":"=已清空"));
  });
  saveRemCfg();
  if($("#vocabPanel").classList.contains("open")&&vTab==="remind")renderRemind();
  return Object.assign({ok:true,changed:ch},aiRemSummary());
}
function aiToolTestWebhook(args){
  const S=remCfg(),chans=remChannels(S);
  const ch=args.channel==="feishu"?"feishu":args.channel==="wecom"?"wecom":(chans[0]||null);
  if(!ch)return Promise.resolve({error:"还没有配置企业微信或飞书 Webhook 地址，请先用 set_reminder 设置"});
  if(!S["webhook_"+ch])return Promise.resolve({error:"未配置"+(ch==="wecom"?"企业微信":"飞书")+" Webhook 地址"});
  return remSend(ch,S,"【文章精读】Webhook 测试消息：连接正常。之后会按设定时间（复习 "+S.review_time+" / 未完成 "+S.incomplete_time+"）推送复习提醒。").then(r=>r.ok?{ok:true,channel:remChanName(ch),note:"已发送，请到群里查看"}:{error:r.error||"发送失败"});
}
async function aiOcrImage(dataUrl,instruction){
  if(!aiReady())return {ok:false,error:"AI 未配置"};
  const model=aiVisionName();
  const msgs=[
    {role:"system",content:"你是精准的 OCR 文字识别引擎。只输出图片里识别出的原文文字，保留段落与换行（段落之间空一行），不要翻译、不要解释、不要加代码块或引号。"},
    {role:"user",content:[{type:"text",text:String(instruction||"").trim()||"请识别这张图片中的全部文字，按原文顺序输出。"},{type:"image_url",image_url:{url:dataUrl}}]}
  ];
  const r=await aiReq(msgs,{model,temperature:0,maxTokens:3000,noTools:true,timeout:120000});
  if(!r.ok)return {ok:false,error:r.error||"识别失败"};
  const t=String(r.content||"").trim().replace(/^```[a-zA-Z]*\n?/,"").replace(/```$/,"").trim();
  return t?{ok:true,text:t}:{ok:false,error:"图片里没有识别到文字"};
}
async function aiToolOcrImage(args){
  const imgs=(aiLastImgs&&aiLastImgs.length)?aiLastImgs:[];
  if(!imgs.length)return {error:"当前对话里还没有图片。请让用户点输入框下方「图片」上传，或直接粘贴截图后再试。"};
  const idx=Math.max(1,Math.min(imgs.length,parseInt(args.index,10)||imgs.length))-1;
  const r=await aiOcrImage(imgs[idx].dataUrl,args.instruction);
  if(!r.ok)return {error:r.error};
  if(args.apply===false)return {ok:true,applied:false,chars:r.text.length,text:r.text.slice(0,6000)};
  const out=aiToolSetArticle({text:r.text});
  if(out.error)return {error:out.error,text:r.text.slice(0,3000)};
  return {ok:true,applied:true,chars:r.text.length,sentences:out.sentences,title:out.title,preview:r.text.slice(0,200),note:"识别完成并已替换主界面文章、解析成句子"};
}
async function runAiTool(name,args){
  args=args&&typeof args==="object"?args:{};
  try{
    switch(name){
      case "get_app_state":return aiToolAppState();
      case "add_vocab":return aiToolAddVocab(args);
      case "update_vocab":return aiToolUpdateVocab(args);
      case "add_examples":return aiToolAddExamples(args);
      case "fill_vocab_examples":return aiToolFillVocabExamples(args);
      case "list_vocab":return aiToolListVocab(args);
      case "find_collocations":return aiToolFindColloc(args);
      case "analyze_sentence":{const r=await aiInsight(args.text);return r.ok?{ok:true,insight:r.data,cached:!!r.cached}:{error:r.error};}
      case "get_article":return aiToolGetArticle(args);
      case "search_article":return aiToolSearchArticle(args);
      case "set_article_text":return aiToolSetArticle(args);
      case "translate_article":return await aiToolTranslateArticle(args);
      case "translate_text":return await aiToolTranslateText(args);
      case "get_review_plan":return aiToolReviewPlan(args);
      case "update_review":return aiToolUpdateReview(args);
      case "get_reminder":return Object.assign({ok:true},aiRemSummary());
      case "set_reminder":return aiToolSetReminder(args);
      case "test_webhook":return await aiToolTestWebhook(args);
      case "ocr_image":return await aiToolOcrImage(args);
      case "open_vocab_panel":{const tb=["list","rev","done","remind"].indexOf(args.tab)>=0?args.tab:"list";openVocab(tb);return {ok:true,tab:tb};}
      default:return {error:"未知工具："+name};
    }
  }catch(e){return {error:String(e&&e.message||e)};}
}
function aiToolMeta(name,args,out){
  const err=(out&&out.error)||"";
  const br=s=>String(s==null?"":s).slice(0,70);
  switch(name){
    case "get_app_state":return {label:"查看应用状态",brief:"日期 / 生词 / 提醒"};
    case "add_vocab":return {label:"加入生词积累",brief:err?br(err):(((out.added&&out.added.length?"新增 "+out.added.length+" 个："+br(out.added.join("、")):"")+((out.updated&&out.updated.length)?" 改标 "+out.updated.length+" 个":""))||"无新增")+((out.missingEx&&out.missingEx.length)?" · 缺例句 "+out.missingEx.length+" 个":"")+((out.lineErrs&&out.lineErrs.length)?" · 格式有误 "+out.lineErrs.length+" 行":"")};
    case "update_vocab":return {label:"修改生词",brief:err?br(err):(args.remove?("删除 "+args.head):(args.head+"："+((out.changed||[]).join("、"))))};
    case "add_examples":return {label:"写入例句",brief:err?br(err):(args.head+"（"+((args.examples||[]).length)+" 条例句）")};
    case "fill_vocab_examples":return {label:"从原文补全例句",brief:err?br(err):("补上 "+((out.filled||[]).length)+" 条"+((out.stillMissing||[]).length?" · 未找到 "+out.stillMissing.length+" 条":""))};
    case "list_vocab":return {label:"查看生词列表",brief:err?br(err):("共 "+(out.total||0)+" 条，返回 "+((out.items||[]).length)+" 条")};
    case "find_collocations":return {label:"识别短语搭配（本地词典）",brief:err?br(err):("找到 "+(out.count||0)+" 个："+((out.collocations||[]).slice(0,4).map(c=>c.phrase).join("、")))};
    case "analyze_sentence":return {label:"AI 精读句子",brief:err?br(err):("短语搭配 "+(((out.insight||{}).collocations||[]).length)+" · 优秀短语 "+(((out.insight||{}).phrases||[]).length)+" · 谚语 "+(((out.insight||{}).proverbs||[]).length))};
    case "get_article":return {label:"读取当前文章",brief:err?br(err):(br(out.title)+" · "+((out.sentences||[]).length)+" 句")};
    case "search_article":return {label:"搜索文章",brief:err?br(err):("「"+br(args.query)+"」命中 "+(out.count||0)+" 句")};
    case "set_article_text":return {label:"更新主界面文章",brief:err?br(err):(br(out.title)+" · "+out.sentences+" 句 · "+out.chars+" 字符")};
    case "translate_article":return {label:"翻译文章句子",brief:err?br(err):("已译 "+out.translated+" 句，剩余 "+out.remaining+" 句")};
    case "translate_text":return {label:"AI 翻译",brief:err?br(err):("「"+br(args.text)+"」→ "+br(out.translation))};
    case "get_review_plan":return {label:"查看复习计划",brief:err?br(err):("今天 "+out.today_count+" 个 · 逾期 "+out.overdue_count+" 个")};
    case "update_review":return {label:"调整复习计划",brief:err?br(err):(({postpone:"延后 "+(out.days||1)+" 天",done:"本次达标",error:"标为易错",clear_error:"改标达标"})[args.action]||args.action)+" · "+out.affected+" 个"+(out.detail&&out.detail.length?"："+br(out.detail[0]):"")};
    case "get_reminder":return {label:"查看提醒设置",brief:err?br(err):((out.enabled?"已开启":"未开启")+" · 复习 "+out.review_time+" / 未完成 "+out.incomplete_time)};
    case "set_reminder":return {label:"修改提醒设置",brief:err?br(err):br((out.changed||[]).join("、")||"无变化")};
    case "test_webhook":return {label:"发送 Webhook 测试",brief:err?br(err):("已发送到 "+out.channel)};
    case "ocr_image":return {label:"识别图片文字 → 显示到主界面",brief:err?br(err):(out.applied?("识别 "+out.chars+" 字 → "+out.sentences+" 句"):("识别 "+out.chars+" 字"))};
    case "open_vocab_panel":return {label:"打开生词面板",brief:"标签页："+(args.tab||"list")};
    default:return {label:name,brief:""};
  }
}

/* =====================================================================
   ===== 右侧 AI 对话侧边栏 =====
   ===================================================================== */
let aiOpen=false,aiMsgs=[],aiAtt=[],aiLastImgs=[],aiBusy=false,aiAbort=null,aiBound=false;
function aiUsesTools(){return aiCfgState.tools!==false;}
function aiSysPrompt(){
  const t=todayStr(),act=activeVocab();
  const due=act.filter(v=>{const n=curNode(v);return n&&n.due<=t;}).length;
  const over=act.filter(v=>{const n=curNode(v);return n&&n.due<t;}).length;
  const S=remCfg();
  const dyn=["今天："+t+"（"+WEEK_CN[parseDay(t).getDay()]+"）",
    "当前文章："+(art?("《"+art.title+"》共 "+art.sents.length+" 句，已有译文 "+art.sents.filter(s=>s.zh).length+" 句"):"（还没有文章）"),
    "生词积累：进行中 "+act.length+" 个（今天及之前待复习 "+due+" 个、逾期 "+over+" 个、易错 "+act.filter(v=>v.err).length+" 个），已完成 "+gradVocab().length+" 个",
    "翻译数据源："+(OL_SOURCES[curTransSrc()]?OL_SOURCES[curTransSrc()].name:curTransSrc()),
    "提醒："+(S.enabled?"已开启":"未开启")+"，渠道 "+(remChannels(S).length?remChannels(S).map(remChanName).join("、"):"未配置")+"；视觉模型："+aiVisionName(),
    "工具调用："+(aiUsesTools()?"已开启":"已关闭（纯对话）")].join("\n");
  const base="你是「文章精读 · 点击查词」应用内置的 AI 助手兼智能体，精通英语精读、词汇教学、翻译与复习规划。你的回答使用简体中文，简洁、准确、可执行，可用 Markdown 排版（短段落、列表、加粗关键词，不要长篇大论）。\n"
    +"【工作规则】\n"
    +"1. 只要用户想让你「操作应用」（加生词、改生词、生成 / 写入例句、识别短语搭配、精读句子、翻译文章、替换主界面文章、识别图片文字并显示、查看或调整复习计划与提醒），你必须调用提供的工具真正完成，而不是只在文字里说已做；可以连续调用多个工具。\n"
    +"2. 加生词前先确认「会看 / 会写」：用户要求把词句加入生词积累，但没说明要「会看」还是「会写」时，先不要调用 add_vocab，先用一句话问用户「这些要加入『会看（看到能认出即可，黄色高亮）』还是『会写（需要能拼写默写，红色高亮）』？可同时选两类」，等用户回答后再写入；用户已经明确说明（会写 / 默写 / 拼写 → write；会看 / 认识即可 / 看懂 → rec），就按对应分类直接写入，不要再追问。一次调用可同时混合两类：items 里每条单独带 tag:\"rec\"|\"write\"；lines 每行前加 [会看] 或 [会写] 前缀（未加的行用外层 tag，缺省 rec），例：[会写] hesitate,v.,犹豫；踌躇\\n[会看] look forward to,短语,期待；盼望。单词用原形作 head；固定搭配用 kind=phrase；整句、谚语用 kind=sentence；批量添加用 lines（一行一个，英文逗号分隔「单词原文,词性,翻译」），需要同时带例句用 items。\n"
    +"3. 字段语义必须分清：「原文」= 文章里含该词的句子 + 译文（由程序自动匹配写入 ctxEn/ctxZh 并关联 aid/uid，支持「查看原文」跳转，不要自己把文章原句写进 ex）；「例句」= 你自己编写的英文例句 + 中文翻译（英文一行、中文另起一行，多条空行分隔，写入 ex）；「备注」= 简短用法提示（note）。加入生词必须带中文译文 mean；ex 请自己编写 1~2 条贴合语境、英语自考与日常的高质量英文例句并配简体中文翻译，不要把文章原句写进 ex。工具返回 missingEx / missingMean 时，必须一次批量补写：用 update_vocab 的 items 数组（或 add_examples 的 items 数组）一次给多个词条补上，不要逐条调用；尚未加入的词条补进 add_vocab 的 items。用户说「补原文 / 让查看原文能跳转」→ 调用 fill_vocab_examples 从当前 / 历史文章自动补全原文字段；用户说「换例句 / 生成新例句」→ 在生词表点例句旁的「换例句」按钮让 AI 生成。\n"
    +"4. 复习规则：加入当天为首次学习，之后按 D+1 / D+3 / D+7 / D+14 四轮复习；答错本次延后 1 天并标易错；四轮全部达标移入「已完成」。用户说「延后 / 推迟」→ update_review action=postpone（「今天没复习完的都延后」用 head=「*」）；说「这个已经会了 / 算通过」→ done；说「这个还是错的」→ error；说「判错了 / 改成达标」→ clear_error。\n"
    +"5. 用户发来图片时：若要求把图片内容显示到主界面 / 转成文章，调用 ocr_image（默认直接替换主界面文章并解析）；若只是问图片里的问题，直接根据图片回答；也可以先 ocr_image 取文字再处理。\n"
    +"6. 需要了解当前文章内容时调用 get_article / search_article，不要凭空编造文章里没有的句子。用户提到「这句话 / 这个单词」而上下文里附带了引用的单词、短语或句子时，以附带的引用为准。解释某个单词 / 短语时，除了释义，只给真正固定、高频、值得整块背的「意群 / 词块」（如 hesitate to do sth、take pride in、without hesitation，一次 3~5 个即可，宁缺毋滥；不要给 look at、go to、a lot of、very good、I think 这类普通基础组合；每个带中文意思和一句简短例句；用户想批量背短语时用 add_vocab 以 kind=phrase 加入生词积累，按规则 2 先确认会看 / 会写）。\n"
    +"7. 工具返回 error 时，如实告诉用户原因并给出下一步建议（例如去「模型设置」检查配置），不要假装成功。\n"
    +"8. 回复保持简洁；执行完操作后用一两句话总结做了什么（例如加入了几条、分别是什么、下次复习日期）。"
    +(aiCfgState.system?"\n\n【用户自定义补充设定】\n"+aiCfgState.system:"");
  return base+"\n\n【应用实时状态】\n"+dyn;
}
function aiApiHistory(){
  const out=[{role:"system",content:aiSysPrompt()}];
  let lastU=-1;for(let i=aiMsgs.length-1;i>=0;i--){if(aiMsgs[i].role==="user"){lastU=i;break;}}
  aiMsgs.forEach((m,i)=>{
    if(m.role==="user"){
      let t=String(m.content||"");
      if(m.ctx&&m.ctx.length){
        t="【用户附带的上下文】\n"+m.ctx.map(c=>"- "+(({word:"单词",phrase:"短语",sentence:"句子"})[c.type]||"内容")+"："+c.text+(c.mean?"（释义 / 译文："+c.mean+"）":"")).join("\n")+"\n\n【用户的问题】\n"+t;
      }
      const imgN=(m.imgs&&m.imgs.length)||0;
      let parts=null;
      if(imgN){
        if(i===lastU&&aiCfgState.visionSend!==false){
          parts=[{type:"text",text:t}];
          m.imgs.forEach(im=>parts.push({type:"image_url",image_url:{url:im.dataUrl}}));
        }else{
          t+="\n（用户此前发送了 "+imgN+" 张图片，为节省请求已省略图片本身；如需识别其中文字可调用 ocr_image。若需重新识别请让用户再发一次图片。）";
        }
      }
      out.push(parts?{role:"user",content:parts}:{role:"user",content:t});
    }else if(m.role==="assistant"&&m.content){
      let a=String(m.content);
      if(m.tools&&m.tools.length)a="（此前执行过的操作："+m.tools.map(x=>x.label||x.name).join("、")+"）\n"+a;
      out.push({role:"assistant",content:a});
    }
  });
  return out;
}
function aiBuildMsgs(msgs,from,to){return msgs.map((m,i)=>i>=from&&i<=to?m:null).filter(Boolean);}
function aiSaveChat(){
  try{
    const list=aiMsgs.slice(-80).map(m=>({role:m.role,content:m.content||"",ctx:m.ctx||undefined,tools:(m.tools||[]).map(t=>({name:t.name,label:t.label,brief:t.brief,ok:t.ok})),err:m.err||"",imgN:m.imgs?m.imgs.length:(m.imgN||0),t:m.t||Date.now()}));
    const payload={v:1,msgs:list};
    localStorage.setItem(KV_AICHAT,JSON.stringify(payload));IDB.set(KV_AICHAT,payload);
  }catch(e){}
}
function aiMd(src){
  let s=String(src==null?"":src).replace(/\r\n?/g,"\n");
  const blocks=[];
  s=s.replace(/```([A-Za-z0-9_+-]*)\n?([\s\S]*?)```/g,(m,lang,code)=>{blocks.push('<pre class="ai-code"><code>'+esc(code.replace(/\n$/,""))+"</code></pre>");return "\u0000B"+(blocks.length-1)+"\u0000";});
  const inline=t=>{
    let x=esc(t);
    x=x.replace(/`([^`\n]+)`/g,"<code>$1</code>");
    x=x.replace(/\*\*([^*\n]+)\*\*/g,"<strong>$1</strong>");
    x=x.replace(/(^|[^*])\*([^*\n]+)\*/g,"$1<em>$2</em>");
    x=x.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener">$1</a>');
    return x;
  };
  const lines=s.split("\n"),out=[];let list=null;
  const closeList=()=>{if(list){out.push(list==="ul"?"</ul>":"</ol>");list=null;}};
  lines.forEach(ln=>{
    const bm=/^\u0000B(\d+)\u0000$/.exec(ln.trim());
    if(bm){closeList();out.push(blocks[+bm[1]]);return;}
    if(!ln.trim()){closeList();return;}
    let m;
    if((m=/^(#{1,4})\s+(.+)$/.exec(ln))){closeList();const lv=Math.min(6,m[1].length+2);out.push("<h"+lv+' class="ai-h">'+inline(m[2])+"</h"+lv+">");return;}
    if(/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(ln)){closeList();out.push('<hr class="ai-hr">');return;}
    if((m=/^\s*[-*•]\s+(.+)$/.exec(ln))){if(list!=="ul"){closeList();out.push("<ul>");list="ul";}out.push("<li>"+inline(m[1])+"</li>");return;}
    if((m=/^\s*\d+[.)]\s+(.+)$/.exec(ln))){if(list!=="ol"){closeList();out.push("<ol>");list="ol";}out.push("<li>"+inline(m[1])+"</li>");return;}
    if((m=/^\s*&gt;\s?(.*)$/.exec(ln))||(m=/^\s*>\s?(.*)$/.exec(ln))){closeList();out.push("<blockquote>"+inline(m[1])+"</blockquote>");return;}
    closeList();out.push("<p>"+inline(ln)+"</p>");
  });
  closeList();
  return out.join("");
}
function aiToolsHtml(tools){
  return '<div class="ai-tools">'+tools.map(t=>'<div class="ai-tool '+(t.ok===false?"bad":"ok")+'" title="'+esc(t.detail||t.brief||"")+'"><span class="ai-tool-ic">'+(t.ok===false?"⚠":"✓")+'</span><b>'+esc(t.label||t.name)+'</b><span>'+esc(t.brief||"")+'</span></div>').join("")+"</div>";
}
function aiMsgHtml(m,i){
  if(m.role==="user"){
    let h='<div class="ai-msg me"><div class="ai-bubble">';
    if(m.ctx&&m.ctx.length)h+='<div class="ai-quotes">'+m.ctx.map(c=>'<span class="ai-quote" title="'+esc(c.text)+'"><b>'+esc(({word:"单词",phrase:"短语",sentence:"句子"})[c.type]||"引用")+"</b>"+esc(String(c.text).slice(0,60))+"</span>").join("")+"</div>";
    if(m.imgs&&m.imgs.length)h+='<div class="ai-imgs">'+m.imgs.map(im=>'<img src="'+im.dataUrl+'" alt="'+esc(im.name||"图片")+'" title="点击查看大图" loading="lazy">').join("")+"</div>";
    else if(m.imgN)h+='<div class="ai-img-gone">（'+m.imgN+' 张图片仅在当次会话可见，已不保留预览）</div>';
    if(m.content)h+='<div class="ai-txt">'+esc(m.content).replace(/\n/g,"<br>")+"</div>";
    h+="</div></div>";return h;
  }
  let h='<div class="ai-msg ai"><div class="ai-bubble">';
  if(m.tools&&m.tools.length)h+=aiToolsHtml(m.tools);
  if(m.err)h+='<div class="ai-msg-err">⚠ '+esc(m.err)+"</div>";
  if(m.content)h+='<div class="ai-md">'+aiMd(m.content)+(m.pending?'<span class="ai-cur"></span>':"")+"</div>";
  if(!m.content&&m.pending)h+='<div class="ai-typing"><span></span><span></span><span></span>'+((m.tools&&m.tools.length)?" 正在继续处理…":" 正在思考…")+"</div>";
  h+='</div><div class="ai-mmsg-acts"><button class="ai-mini" data-ai-copy="'+i+'" title="复制这条回复">复制</button></div></div>';
  return h;
}
function aiEmptyHtml(){
  if(!aiReady()){
    return '<div class="ai-empty"><div class="ai-empty-t">AI 助手 · 智能体</div><p>还没有配置大模型。配置任意 <b>OpenAI Chat Completions 兼容</b>的接口后，就可以：</p><ul><li>在右侧直接对话，翻译单词 / 句子，或把顶部「翻译数据源」切换为「AI 大模型」</li><li>让我把单词、短语、谚语、整句加入生词积累，并生成英文例句 + 中文翻译</li><li>框选句子时自动做 AI 精读：识别短语搭配 / 优秀表达 / 谚语，一键加入生词</li><li>直接把图片发给我，识别成文字并显示到主界面</li><li>查看 / 顺延复习计划，修改 Webhook 提醒设置</li></ul><p>API Key 只保存在本机（浏览器或桌面版数据目录），不会上传到别处。</p><button class="primary-btn ai-empty-btn" data-ai-cfg="1">配置大模型…</button></div>';
  }
  const ex=["用一句话总结这篇文章，并列出 3 个最值得背的表达","把这句话里的短语搭配识别出来并加入会看：There's something about French women.","给今天要复习的单词各生成一个英文例句 + 中文翻译","把今天没复习完的单词都顺延 2 天","（先点下方「图片」上传）把图片里的文字识别出来并显示到主界面"];
  return '<div class="ai-empty"><div class="ai-empty-t">AI 助手 · 智能体</div><p class="ai-empty-sub">当前模型：<b>'+esc(aiModelName())+"</b>"+(aiUsesTools()?" · 已开启工具调用（可直接操作生词 / 复习 / 提醒 / 识图）":" · 纯对话模式（未开启工具调用）")+'</p><div class="ai-sugs">'+ex.map(t=>'<button class="ai-sug" data-ai-fill="'+esc(t)+'">'+esc(t)+"</button>").join("")+'</div><p class="ai-empty-tip">也可以框选任意单词 / 句子 → 弹窗里点「加入 AI 对话」把内容带进来提问；或点顶部「快速查询」查词。</p></div>';
}
function aiRender(){
  const box=$("#aiMsgs");if(!box)return;
  box.innerHTML=aiMsgs.length?aiMsgs.map((m,i)=>aiMsgHtml(m,i)).join(""):aiEmptyHtml();
  box.scrollTop=box.scrollHeight;
}
function aiRenderAtt(){
  const box=$("#aiAtt");if(!box)return;
  if(!aiAtt.length){box.innerHTML="";box.style.display="none";return;}
  box.style.display="flex";
  box.innerHTML=aiAtt.map((a,i)=>{
    if(a.type==="image")return '<span class="ai-att-chip img" title="'+esc(a.name||"图片")+'"><img src="'+a.dataUrl+'" alt="'+esc(a.name||"图片")+'" title="点击查看大图"><b>'+esc(String(a.name||"图片").slice(0,14))+'</b><button data-ai-att-x="'+i+'" title="移除">×</button></span>';
    return '<span class="ai-att-chip '+esc(a.type)+'" title="'+esc(a.text)+'"><b>'+esc(({word:"单词",phrase:"短语",sentence:"句子"})[a.type]||"引用")+"</b>"+esc(String(a.text).slice(0,44))+'<button data-ai-att-x="'+i+'" title="移除">×</button></span>';
  }).join("");
}
/* ===== AI 对话图片点击查看大图（灯箱）：消息里的图片 / 待发送的图片附件都能点开放大 ===== */
function aiImgViewBindUi(v){
  if(!v)return v;
  if(v._uiBound)return v;
  v._uiBound=true;
  const x=v.querySelector("#aiImgViewX");
  if(x)x.onclick=ev=>{ev.stopPropagation();aiCloseImgView();};
  if(!v._clickBound){
    v._clickBound=true;
    v.addEventListener("click",ev=>{
      const img=v.querySelector("#aiImgViewImg");
      if(img&&ev.target===img)return;
      ev.preventDefault();
      aiCloseImgView();
    });
  }
  return v;
}
function aiImgViewEl(){
  let v=document.getElementById("aiImgView");
  if(v)return aiImgViewBindUi(v);
  v=document.createElement("div");
  v.id="aiImgView";v.setAttribute("role","dialog");v.setAttribute("aria-modal","true");v.setAttribute("aria-label","查看图片");
  v.innerHTML='<button type="button" class="ai-iv-x" id="aiImgViewX" title="关闭（Esc）" aria-label="关闭">×</button><img id="aiImgViewImg" alt=""><div class="ai-iv-cap" id="aiImgViewCap"></div><div class="ai-iv-hint">点击空白处或按 Esc 关闭</div>';
  document.body.appendChild(v);
  return aiImgViewBindUi(v);
}
function aiOpenImgView(src,cap){
  if(!src)return;
  const v=aiImgViewEl();
  const img=v.querySelector("#aiImgViewImg"),c=v.querySelector("#aiImgViewCap");
  img.src=src;img.alt=cap||"图片";
  if(c)c.textContent=cap||"";
  v.classList.add("open");
}
function aiCloseImgView(){
  const v=document.getElementById("aiImgView");if(!v||!v.classList.contains("open"))return;
  v.classList.remove("open");
  const img=v.querySelector("#aiImgViewImg");if(img)img.removeAttribute("src");
}
function aiBindImgView(){
  const v=aiImgViewEl();
  if(!v||v._keyBound)return;
  v._keyBound=true;
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&v.classList.contains("open")){e.preventDefault();e.stopPropagation();aiCloseImgView();}
  },true);
}
function aiUpdateHead(){
  const t=$("#aiModelTag");if(t){t.textContent=aiReady()?("模型："+aiModelName()+(aiUsesTools()?" · 智能体":" · 对话")):"未配置模型 · 点「模型设置」";t.classList.toggle("bad",!aiReady());}
  const b=$("#aiBtn");if(b){b.classList.toggle("on",aiOpen);b.setAttribute("aria-pressed",aiOpen?"true":"false");}
  const s=$("#aiSend");if(s)s.disabled=aiBusy;
}
function aiSetBusyUi(b){
  aiBusy=!!b;
  const s=$("#aiSend");if(s){s.disabled=aiBusy;s.textContent=aiBusy?"处理中…":"发送";}
  const st=$("#aiStop");if(st)st.style.display=aiBusy?"":"none";
  const ib=$("#aiImgBtn");if(ib)ib.disabled=aiBusy;
}
function aiToggle(force){
  const nv=force!=null?!!force:!aiOpen;
  aiOpen=nv;
  document.body.classList.toggle("ai-open",nv);
  const p=$("#aiPanel");if(p)p.classList.toggle("open",nv);
  aiUpdateHead();
  try{syncLayoutAutoCollapse();}catch(e){}
  if(nv){aiRender();setTimeout(()=>{const i=$("#aiInput");if(i&&!aiAtt.length)try{i.focus();}catch(e){}},60);}
  else{try{const bb=$("#aiBtn");if(bb&&bb.focus)bb.focus();}catch(e){}}
}
function aiLiveStream(asst){
  const box=$("#aiMsgs");if(!box)return;
  const bs=box.querySelectorAll(".ai-msg.ai .ai-bubble");const el=bs[bs.length-1];if(!el)return;
  el.innerHTML='<div class="ai-md">'+aiMd(asst.content)+'<span class="ai-cur"></span></div>';
  box.scrollTop=box.scrollHeight;
}
function aiLiveTools(asst){
  const box=$("#aiMsgs");if(!box)return;
  const ms=box.querySelectorAll(".ai-msg.ai .ai-bubble");const el=ms[ms.length-1];if(!el)return;
  const old=el.querySelector(".ai-tools");const html=aiToolsHtml(asst.tools||[]);
  if(old)old.outerHTML=html;else el.insertAdjacentHTML("afterbegin",html);
  box.scrollTop=box.scrollHeight;
}
function aiAddImageFiles(files){
  const arr=[...files].filter(f=>f&&/^image\//.test(f.type||"")).slice(0,4);
  if(!arr.length){toast("没有可添加的图片");return;}
  let left=arr.length,added=0;
  const fin=()=>{if(--left>0)return;if(added){aiRenderAtt();if(!aiOpen)aiToggle(true);toast("图片已添加：发送后我就能识别文字 / 回答图片相关问题");setTimeout(()=>{const i=$("#aiInput");if(i)try{i.focus();}catch(e){}},60);}};
  arr.forEach(f=>{
    if(f.size>12*1024*1024){toast("「"+(f.name||"图片")+"」超过 12MB，已跳过");fin();return;}
    const rd=new FileReader();
    rd.onload=()=>{
      const push=url=>{aiAtt.push({type:"image",name:f.name||"图片.png",dataUrl:url});added++;fin();};
      aiShrinkImg(String(rd.result||"")).then(push).catch(()=>push(String(rd.result||"")));
    };
    rd.onerror=()=>{toast("图片读取失败");fin();};
    rd.readAsDataURL(f);
  });
}
function aiShrinkImg(dataUrl,maxSide){
  return new Promise(resolve=>{
    try{
      if(typeof Image==="undefined"){resolve(dataUrl);return;}
      const img=new Image();
      img.onload=()=>{
        try{
          const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,mx=maxSide||1600,sc=Math.min(1,mx/Math.max(w,h));
          if(sc>=1&&dataUrl.length<600000){resolve(dataUrl);return;}
          const cw=Math.max(1,Math.round(w*sc)),ch=Math.max(1,Math.round(h*sc));
          const cv=document.createElement("canvas");cv.width=cw;cv.height=ch;
          const cx=cv.getContext&&cv.getContext("2d");if(!cx){resolve(dataUrl);return;}
          cx.fillStyle="#fff";cx.fillRect(0,0,cw,ch);cx.drawImage(img,0,0,cw,ch);
          const out=cv.toDataURL("image/jpeg",0.86);
          resolve(out&&out.length<dataUrl.length?out:dataUrl);
        }catch(e){resolve(dataUrl);}
      };
      img.onerror=()=>resolve(dataUrl);
      img.src=dataUrl;
    }catch(e){resolve(dataUrl);}
  });
}
async function aiRunTurn(){
  aiSetBusyUi(true);aiAbort=new AbortController();
  const asst={role:"assistant",content:"",tools:[],pending:true,t:Date.now()};
  aiMsgs.push(asst);aiRender();
  const ctrl=aiAbort;
  try{
    if(aiUsesTools()){
      const r=await aiAgentLoop(asst,ctrl.signal);
      if(r.content)asst.content=r.content;
      if(r.error&&!asst.content)asst.err=r.error;
      else if(r.error&&asst.content)asst.err="（注意："+r.error+"）";
    }else{
      const msgs=aiApiHistory();
      const r=await aiReqStream(msgs,d=>{asst.content+=d;aiLiveStream(asst);},{signal:ctrl.signal,maxTokens:aiCfgState.maxTokens,temperature:aiCfgState.temp});
      if(r.ok){if(!asst.content&&r.content)asst.content=r.content;}
      else if(r.aborted){asst.content=asst.content||"（已停止）";}
      else{asst.err=r.error||"请求失败";}
    }
    if(!asst.content&&!asst.err)asst.content=asst.tools.length?"（操作已完成）":"（模型没有返回内容）";
  }catch(e){
    asst.err=String(e&&e.message||e);
  }finally{
    asst.pending=false;aiAbort=null;aiSetBusyUi(false);
    aiSaveChat();aiRender();
  }
}
async function aiAgentLoop(asst,signal){
  const msgs=aiApiHistory();
  let final="";
  for(let step=0;step<12;step++){
    if(signal.aborted)return {content:final||asst.content||"（已停止）",aborted:true};
    let r=await aiReq(msgs,{tools:AI_TOOLS,tool_choice:"auto",signal,maxTokens:aiCfgState.maxTokens,temperature:aiCfgState.temp});
    /* 接口不支持 tools 参数 → 本次退回纯对话 */
    if(!r.ok&&!r.aborted&&step===0&&/tool|function/i.test(String(r.error||""))&&!(r.toolCalls&&r.toolCalls.length)){
      const r2=await aiReq(msgs,{noTools:true,signal,maxTokens:aiCfgState.maxTokens,temperature:aiCfgState.temp});
      if(r2.ok)return {content:String(r2.content||"").trim()};
    }
    if(!r.ok){
      if(r.aborted)return {content:final||asst.content,aborted:true};
      return {content:final,error:r.error||"请求失败"};
    }
    if(r.toolCalls&&r.toolCalls.length){
      if(r.content&&r.content.trim())final=r.content.trim();
      msgs.push({role:"assistant",content:r.content||"",tool_calls:r.toolCalls.map(tc=>({id:tc.id,type:"function",function:{name:tc.name,arguments:tc.argsRaw||"{}"}}))});
      for(const tc of r.toolCalls){
        if(signal.aborted)return {content:final||asst.content||"（已停止）",aborted:true};
        let out=null;
        try{out=await runAiTool(tc.name,tc.args||{});}catch(e){out={error:String(e&&e.message||e)};}
        const ok=!(out&&out.error);
        const meta=aiToolMeta(tc.name,tc.args||{},out||{});
        asst.tools.push({name:tc.name,ok,label:meta.label,brief:meta.brief,detail:out&&out.error?out.error:""});
        aiLiveTools(asst);
        let rs="";try{rs=JSON.stringify(out);}catch(e){rs=String(out);}
        if(rs.length>7000)rs=rs.slice(0,7000)+"…（已截断）";
        msgs.push({role:"tool",tool_call_id:tc.id,content:rs});
      }
      continue;
    }
    final=String(r.content||"").trim();
    return {content:final};
  }
  return {content:final||"（单次对话最多连续执行 12 步操作，先停在这里；可以继续说「继续」让我接着做）"};
}
async function aiSendNow(){
  if(aiBusy){toast("AI 正在回复中，请稍候（可点「停止」中断）");return;}
  const inp=$("#aiInput");const text=String(inp?inp.value:"").trim();
  const quotes=aiAtt.filter(a=>a.type!=="image");
  const imgs=aiAtt.filter(a=>a.type==="image").map(a=>({name:a.name,dataUrl:a.dataUrl}));
  if(!text&&!imgs.length){toast("先输入问题，或把选中的词句 / 图片添加进来");if(inp)try{inp.focus();}catch(e){}return;}
  if(!aiReady()){toast("请先配置大模型：Base URL 与模型名称");openAiCfg();return;}
  const msg={role:"user",content:text||"（请识别图片里的文字并显示到主界面）",ctx:quotes.length?quotes.map(q=>({type:q.type,text:q.text,mean:q.mean||"",en:q.en||"",zh:q.zh||""})):undefined,imgs:imgs.length?imgs:undefined,t:Date.now()};
  aiMsgs.push(msg);
  if(imgs.length)aiLastImgs=imgs;
  aiAtt=[];aiRenderAtt();
  if(inp)inp.value="";
  aiRender();
  await aiRunTurn();
}
/* ===== 模型设置弹窗 ===== */
function aiCfgMsg(t,cls){const m=$("#acMsg");if(!m)return;m.textContent=t||"";m.className="ac-msg"+(cls?" "+cls:"");}
function openAiCfg(){
  if(!aiCfgState.baseUrl)aiCfgState.baseUrl=AI_CFG_DEF.baseUrl;
  $("#acBase").value=aiCfgState.baseUrl||"";
  $("#acKey").value=aiCfgState.apiKey||"";
  $("#acKey").type="password";if($("#acKeyEye"))$("#acKeyEye").textContent="显示";
  $("#acModel").value=aiCfgState.model||"";
  $("#acVision").value=aiCfgState.vision||"";
  $("#acTemp").value=aiCfgState.temp;
  $("#acMax").value=aiCfgState.maxTokens;
  $("#acStream").checked=aiCfgState.stream!==false;
  $("#acSys").value=aiCfgState.system||"";
  $("#acTools").checked=aiCfgState.tools!==false;
  $("#acVisionSend").checked=aiCfgState.visionSend!==false;
  $("#acAuto").checked=aiCfgState.autoInsight!==false;
  if($("#acThink"))$("#acThink").checked=aiCfgState.thinking===true;
  if($("#acExpSrc"))$("#acExpSrc").checked=!!(prefs&&prefs.olExpSrc);
  aiCfgMsg("","");
  $("#aiCfg").classList.add("open");
}
function closeAiCfg(){const m=$("#aiCfg");if(m)m.classList.remove("open");}
function aiCfgFromUi(){
  aiCfgState.baseUrl=String($("#acBase").value||"").trim()||AI_CFG_DEF.baseUrl;
  aiCfgState.apiKey=String($("#acKey").value||"").trim();
  aiCfgState.model=String($("#acModel").value||"").trim();
  aiCfgState.vision=String($("#acVision").value||"").trim();
  aiCfgState.temp=Math.max(0,Math.min(2,Number($("#acTemp").value)||0.3));
  aiCfgState.maxTokens=Math.max(64,Math.min(32000,parseInt($("#acMax").value,10)||1600));
  aiCfgState.stream=!!$("#acStream").checked;
  aiCfgState.system=String($("#acSys").value||"").trim();
  aiCfgState.tools=!!$("#acTools").checked;
  aiCfgState.visionSend=!!$("#acVisionSend").checked;
  aiCfgState.autoInsight=!!$("#acAuto").checked;
  aiCfgState.thinking=!!($("#acThink")&&$("#acThink").checked);
  if($("#acExpSrc"))prefs.olExpSrc=!!$("#acExpSrc").checked;
  savePrefs();
  if(typeof renderSrcTabs==="function")renderSrcTabs();
  return true;
}
/* ===== 初始化与事件绑定 ===== */
function aiBindUi(){
  if(aiBound)return;aiBound=true;
  const btn=$("#aiBtn");if(btn)btn.onclick=()=>aiToggle();
  const c=$("#aiClose");if(c)c.onclick=()=>aiToggle(false);
  const cfgB=$("#aiCfgBtn");if(cfgB)cfgB.onclick=()=>openAiCfg();
  const nw=$("#aiNew");if(nw)nw.onclick=()=>{
    if(!aiMsgs.length){toast("当前已经是新对话");return;}
    if(typeof window.confirm==="function"&&!window.confirm("清空当前 AI 对话（"+aiMsgs.length+" 条消息）并开始新对话？"))return;
    aiMsgs=[];aiAtt=[];aiSaveChat();aiRenderAtt();aiRender();toast("已开始新对话");
  };
  const inp=$("#aiInput");
  if(inp){
    inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();aiSendNow();}});
    inp.addEventListener("paste",e=>{
      try{
        const cd=e.clipboardData;if(!cd)return;
        const files=[];const items=cd.items||[];
        for(let i=0;i<items.length;i++){const it=items[i];if(it&&it.kind==="file"&&/^image\//.test(it.type)){const f=it.getAsFile();if(f)files.push(f);}}
        if(files.length){e.preventDefault();aiAddImageFiles(files);}
      }catch(err){}
    });
  }
  const send=$("#aiSend");if(send)send.onclick=()=>aiSendNow();
  const stop=$("#aiStop");if(stop)stop.onclick=()=>{if(aiAbort){try{aiAbort.abort();}catch(e){}toast("已停止生成");}};
  const imgB=$("#aiImgBtn"),file=$("#aiFile");
  if(imgB&&file){imgB.onclick=()=>file.click();file.onchange=()=>{if(file.files&&file.files.length)aiAddImageFiles([...file.files]);file.value="";};}
  const attBox=$("#aiAtt");if(attBox)attBox.onclick=e=>{
    const aimg=e.target&&e.target.closest?e.target.closest(".ai-att-chip.img img"):null;
    if(aimg){e.preventDefault();e.stopPropagation();const chip=aimg.closest(".ai-att-chip");aiOpenImgView(aimg.getAttribute("src"),chip?(chip.getAttribute("title")||""):(aimg.getAttribute("alt")||""));return;}
    const b=e.target&&e.target.closest?e.target.closest("[data-ai-att-x]"):null;if(!b)return;
    const i=parseInt(b.dataset.aiAttX,10);if(i>=0&&i<aiAtt.length){aiAtt.splice(i,1);aiRenderAtt();}
  };
  aiBindImgView();
  const msgs=$("#aiMsgs");if(msgs)msgs.addEventListener("click",e=>{
    const t=e.target;if(!t||!t.closest)return;
    const im=t.closest(".ai-imgs img");
    if(im){e.preventDefault();e.stopPropagation();aiOpenImgView(im.getAttribute("src"),im.getAttribute("alt")||"图片");return;}
    const cp=t.closest("[data-ai-copy]");
    if(cp){const i=parseInt(cp.dataset.aiCopy,10),m=aiMsgs[i];if(m){const txt=m.role==="assistant"?m.content:(m.content+"\n"+(m.ctx||[]).map(c=>c.text).join("\n"));clipCopy(txt,()=>toast("已复制"));}return;}
    const q=t.closest("[data-ai-fill]");
    if(q){const i2=$("#aiInput");if(i2){i2.value=q.dataset.aiFill||"";try{i2.focus();}catch(er){}}return;}
    if(t.closest("[data-ai-cfg]")){openAiCfg();return;}
  });
  const mc=$("#aiCfg");
  if(mc){
    mc.addEventListener("click",e=>{if(e.target===mc)closeAiCfg();});
    const x=$("#acX");if(x)x.onclick=()=>closeAiCfg();
    const cancel=$("#acCancel");if(cancel)cancel.onclick=()=>closeAiCfg();
    const eye=$("#acKeyEye");if(eye)eye.onclick=()=>{const k=$("#acKey");const show=k.type==="password";k.type=show?"text":"password";eye.textContent=show?"隐藏":"显示";};
    const save=$("#acSave");if(save)save.onclick=()=>{
      if(!aiCfgFromUi())return;
      if(!aiCfgState.model){aiCfgMsg("请填写「对话模型」名称，例如 gpt-4o-mini / deepseek-chat / qwen-plus","bad");return;}
      if(!/^https?:\/\//i.test(aiCfgState.baseUrl)){aiCfgMsg("API Base URL 需以 http:// 或 https:// 开头","bad");return;}
      saveAiCfg();closeAiCfg();aiUpdateHead();aiRender();aiRefreshVocabPanel();toast(`大模型设置已保存（思考模式：${aiCfgState.thinking?"开启":"关闭"} · ${aiThinkDesc()}）`);
    };
    const test=$("#acTest");if(test)test.onclick=()=>{
      if(!aiCfgFromUi())return;
      if(!aiCfgState.model){aiCfgMsg("请先填写「对话模型」名称","bad");return;}
      if(!/^https?:\/\//i.test(aiCfgState.baseUrl)){aiCfgMsg("API Base URL 需以 http:// 或 https:// 开头","bad");return;}
      aiCfgMsg("正在测试连接（约 1~30 秒）…","");
      const t0=Date.now();
      aiReq([{role:"user",content:"请只回复：OK"}],{maxTokens:16,temperature:0,noTools:true,timeout:30000}).then(r=>{
        if(r.ok){aiCfgMsg("✓ 连接成功 · 模型 "+aiModelName()+" · "+(Date.now()-t0)+" ms · 回复「"+String(r.content||"").trim().slice(0,20)+"」 · 思考模式："+(aiCfgState.thinking?"开启":"关闭")+"（"+aiThinkDesc()+"）","ok");saveAiCfg();aiUpdateHead();aiRender();aiRefreshVocabPanel();}
        else aiCfgMsg("✗ "+(r.error||"连接失败"),"bad");
      });
    };
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&mc.classList.contains("open"))closeAiCfg();});
  }
  /* 点击外部关闭 AI 精读 / 其他弹窗时不受影响；这里只做数据源页签刷新 */
  renderSrcTabs();
}
/* ===== 本机 MCP 服务设置（仅桌面版可用；服务端见 electron/mcp.js，工具桥见文件末尾 __artMcpBridge） ===== */
const MCP_RO_TOOLS=["get_app_state","list_vocab","get_article","search_article","find_collocations","get_review_plan","get_reminder","translate_text","analyze_sentence"];
let mcpUiState=null,mcpBound=false,webUiState=null;
function mcpEsc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function mcpDesktop(){return !!(typeof window!=="undefined"&&window.artDesktop&&typeof window.artDesktop.mcpState==="function");}
function mcpMsg(t,cls){const m=$("#mcMsg");if(!m)return;m.textContent=t||"";m.className="ac-msg"+(cls?" "+cls:"");}
function mcpJsonText(url,token){
  return JSON.stringify({mcpServers:{"article-jingdu":{type:"http",url:String(url||""),headers:{Authorization:"Bearer "+String(token||"")}}}},null,2);
}
function mcpCopyText(t,okMsg){
  const txt=String(t==null?"":t);
  try{
    if(mcpDesktop()&&typeof window.artDesktop.copyText==="function"){const p=window.artDesktop.copyText(txt);if(p&&p.catch)p.catch(()=>{});}
    else clipCopy(txt,()=>{});
  }catch(e){}
  toast(okMsg||"已复制");
}
function mcpToolsList(){
  try{const b=window.__artMcpBridge;if(b&&typeof b.tools==="function"){const a=b.tools();if(Array.isArray(a))return a;}}catch(e){}
  return [];
}
function mcpRenderTools(){
  const box=$("#mcTools");if(!box)return;
  const arr=mcpToolsList().map(t=>{const f=(t&&t.function&&typeof t.function==="object")?t.function:(t||{});return {name:String(f.name||""),desc:String(f.description||"")};}).filter(x=>x.name);
  box.innerHTML=arr.map(x=>'<div class="mc-tool" title="'+mcpEsc(x.desc)+'"><code>'+mcpEsc(x.name)+'</code>'+(MCP_RO_TOOLS.indexOf(x.name)>=0?'<span class="ro">只读</span>':'')+'<span>'+mcpEsc(x.desc)+'</span></div>').join("")||'<div class="mc-note">工具清单暂不可用</div>';
  const c=$("#mcToolCount");if(c)c.textContent="共 "+arr.length+" 个 · 与本机 AI 助手同一套（AI_TOOLS / runAiTool）";
}
function mcpRender(st){
  const ban=$("#mcBanner"),bt=$("#mcBannerT"),opts=$("#mcOpts"),urls=$("#mcUrls");
  const dis=["#mcPort","#mcToken","#mcTokenEye","#mcTokenCopy","#mcSave","#mcRegen"];
  if(!st||st.available===false){
    if(ban)ban.className="mc-banner off";
    if(bt)bt.innerHTML='<b>不可用</b>：'+mcpEsc((st&&st.error)||"桌面版 MCP 服务尚未初始化");
    if(opts)opts.classList.add("dim");
    dis.forEach(id=>{const el=$(id);if(el)el.disabled=true;});
    if(urls)urls.innerHTML="";
    mcpRenderTools();
    return;
  }
  mcpUiState=st;
  const cfg=st.config||{},sd=st.status||{};
  if(ban&&bt){
    if(!cfg.enabled){ban.className="mc-banner off";bt.innerHTML="<b>服务已停用</b>：所有请求会返回 403（mcp_disabled）。勾选下方「启用本机 MCP 服务」并保存后生效。";}
    else if(sd.running){ban.className="mc-banner on";bt.innerHTML="<b>运行中</b> · 监听 <span class=\"mc-url\">"+mcpEsc(sd.host==="0.0.0.0"?"0.0.0.0（所有网卡）":(sd.host||"127.0.0.1"))+":"+mcpEsc(sd.port)+"</span> · 已处理请求 "+mcpEsc(sd.requests||0)+" 次 · 工具调用 "+mcpEsc(sd.toolCalls||0)+" 次"+(sd.lastTool?" · 最近："+mcpEsc(sd.lastTool):"");}
    else{ban.className="mc-banner off";bt.innerHTML="<b>未运行</b>"+(sd.error?"："+mcpEsc(sd.error):"：请检查端口是否被占用，或稍后重试");}
  }
  if(opts)opts.classList.remove("dim");
  const en=$("#mcEnabled");if(en)en.checked=!!cfg.enabled;
  const lan=$("#mcLan");if(lan)lan.checked=!!cfg.allowLan;
  const port=$("#mcPort");if(port&&document.activeElement!==port)port.value=cfg.port||8790;
  const tk=$("#mcToken");if(tk){tk.value=cfg.token||"";tk.type="password";const eye=$("#mcTokenEye");if(eye)eye.textContent="显示";}
  dis.forEach(id=>{const el=$(id);if(el)el.disabled=false;});
  if(urls){
    const arr=Array.isArray(st.addresses)?st.addresses:[];
    urls.innerHTML=arr.map(a=>{
      const kind=String(a.kind||"other");
      const cls=kind==="local"?"local":kind==="tailscale"?"tailscale":kind==="lan"?"lan":"other";
      const usable=a.usable!==false;
      const lab=String(a.label||"网络地址");
      const u=String(a.url||"");
      return '<div class="mc-url'+(usable?'':' off')+'">'
        +'<span class="mc-tag '+cls+'">'+mcpEsc(lab)+'</span>'
        +'<code class="mc-url-t">'+mcpEsc(u)+'</code>'
        +(usable?'':'<span class="mc-url-warn">需先开启「组网访问」</span>')
        +'<span class="mc-url-acts"><button class="ghost-btn mc-mini" type="button" data-mc-copyurl="'+mcpEsc(u)+'" title="复制访问地址">复制地址</button>'
        +'<button class="ghost-btn mc-mini" type="button" data-mc-copyjson="'+mcpEsc(u)+'" title="复制可直接粘贴到 MCP 客户端的 JSON 配置">复制 JSON</button></span>'
        +'</div>';
    }).join("")||'<div class="mc-note">未检测到可用的网卡地址</div>';
  }
  mcpRenderTools();
}
/* ===== Web 界面服务（浏览器打开与桌面端一致的界面；服务端见 electron/web.js） ===== */
function webRender(ws){
  const bt=$("#webBannerT"),opts=$("#webOpts"),urls=$("#webUrls");
  const dis=["#webPort","#webEnabled","#webLan"];
  if(!ws||ws.available===false){
    webUiState=null;
    if(bt)bt.innerHTML='<b>不可用</b>：'+mcpEsc((ws&&ws.error)||"Web 界面服务仅在桌面版中可用");
    if(opts)opts.classList.add("dim");
    dis.forEach(id=>{const el=$(id);if(el)el.disabled=true;});
    if(urls)urls.innerHTML="";
    return;
  }
  webUiState=ws;
  const cfg=ws.config||{},sd=ws.status||{};
  if(opts)opts.classList.remove("dim");
  dis.forEach(id=>{const el=$(id);if(el)el.disabled=false;});
  const en=$("#webEnabled");if(en)en.checked=!!cfg.enabled;
  const lan=$("#webLan");if(lan)lan.checked=!!cfg.allowLan;
  const port=$("#webPort");if(port&&document.activeElement!==port)port.value=cfg.port||8791;
  if(bt){
    if(!cfg.enabled)bt.innerHTML="<b>已停用</b>：浏览器访问会返回 403（web_disabled）。勾选下方「启用 Web 界面服务」并保存后生效。";
    else if(sd.running)bt.innerHTML="<b>运行中</b> · 监听 <span class=\"mc-url\">"+mcpEsc(sd.host==="0.0.0.0"?"0.0.0.0（所有网卡）":(sd.host||"127.0.0.1"))+":"+mcpEsc(sd.port)+"</span> · 已访问 "+mcpEsc(sd.requests||0)+" 次"+(sd.kvWrites?" · 数据同步 "+mcpEsc(sd.kvWrites)+" 次":"")+(sd.proxies?" · 代理请求 "+mcpEsc(sd.proxies)+" 次":"");
    else bt.innerHTML="<b>未运行</b>"+(sd.error?"："+mcpEsc(sd.error):"：请检查端口是否被占用");
  }
  if(urls){
    const arr=Array.isArray(ws.addresses)?ws.addresses:[];
    urls.innerHTML=arr.map(a=>{
      const kind=String(a.kind||"other");
      const cls=kind==="local"?"local":kind==="tailscale"?"tailscale":kind==="lan"?"lan":"other";
      const usable=a.usable!==false;
      const lab=String(a.label||"网络地址");
      const u=String(a.url||"");
      return '<div class="mc-url'+(usable?'':' off')+'">'
        +'<span class="mc-tag '+cls+'">'+mcpEsc(lab)+'</span>'
        +'<code class="mc-url-t">'+mcpEsc(u)+'</code>'
        +(usable?'':'<span class="mc-url-warn">需先开启「组网访问」</span>')
        +'<span class="mc-url-acts"><button class="ghost-btn mc-mini" type="button" data-web-copyurl="'+mcpEsc(u)+'" title="复制 Web 界面地址">复制网址</button>'
        +'<a class="ghost-btn mc-mini" href="'+mcpEsc(u)+'" target="_blank" rel="noopener" title="在新窗口打开 Web 界面">打开</a></span>'
        +'</div>';
    }).join("")||'<div class="mc-note">未检测到可用的网卡地址</div>';
  }
}
function mcpNeedWeb(){return !!(typeof window!=="undefined"&&window.artDesktop&&typeof window.artDesktop.webState==="function");}
function openMcpCfg(){
  const m=$("#mcpCfg");if(!m)return;
  mcpMsg("","");
  m.classList.add("open");
  mcpRenderTools();
  if(!mcpDesktop()){
    mcpRender({available:false,error:"本机 MCP 服务仅在桌面版（安装版 / 便携版 exe）中可用；当前浏览器页面无法监听本机端口，请用桌面版打开本页后再配置。"});
    webRender({available:false,error:"Web 界面服务仅在桌面版中可用"});
    return;
  }
  const ban=$("#mcBanner"),bt=$("#mcBannerT");
  if(ban)ban.className="mc-banner";if(bt)bt.textContent="正在读取本机 MCP 服务状态…";
  const wbt=$("#webBannerT");if(wbt)wbt.textContent="正在读取 Web 界面服务状态…";
  const pMcp=Promise.resolve().then(()=>window.artDesktop.mcpState()).catch(e=>({available:false,error:String((e&&e.message)||e)}));
  const pWeb=mcpNeedWeb()?Promise.resolve().then(()=>window.artDesktop.webState()).catch(e=>({available:false,error:String((e&&e.message)||e)})):Promise.resolve({available:false,error:"Web 界面服务仅在桌面版中可用"});
  Promise.all([pMcp,pWeb]).then(([st,ws])=>{
    if(st&&st.ok===false&&st.error)mcpRender({available:false,error:st.error});else mcpRender(st);
    webRender(ws);
  }).catch(e=>{mcpRender({available:false,error:String((e&&e.message)||e)});webRender({available:false,error:String((e&&e.message)||e)});});
}
function closeMcpCfg(){const m=$("#mcpCfg");if(m)m.classList.remove("open");}
function mcpBindUi(){
  if(mcpBound)return;mcpBound=true;
  const btn=$("#aiMcpBtn");if(btn)btn.onclick=()=>openMcpCfg();
  const acMcp=$("#acMcp");if(acMcp)acMcp.onclick=()=>{closeAiCfg();openMcpCfg();};
  const m=$("#mcpCfg");if(!m)return;
  m.addEventListener("click",e=>{if(e.target===m)closeMcpCfg();});
  const x=$("#mcX");if(x)x.onclick=()=>closeMcpCfg();
  const c=$("#mcCancel");if(c)c.onclick=()=>closeMcpCfg();
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&m.classList.contains("open"))closeMcpCfg();});
  const eye=$("#mcTokenEye");if(eye)eye.onclick=()=>{const k=$("#mcToken");if(!k)return;const show=k.type==="password";k.type=show?"text":"password";eye.textContent=show?"隐藏":"显示";};
  const cp=$("#mcTokenCopy");if(cp)cp.onclick=()=>{const k=$("#mcToken");mcpCopyText(k?k.value:"","已复制 Bearer Token");};
  const urls=$("#mcUrls");if(urls)urls.addEventListener("click",e=>{
    const t=e.target&&e.target.closest?e.target.closest("[data-mc-copyurl],[data-mc-copyjson]"):null;if(!t)return;
    const tk=(mcpUiState&&mcpUiState.config&&mcpUiState.config.token)||(($("#mcToken")||{}).value)||"";
    if(t.dataset.mcCopyjson!==undefined)mcpCopyText(mcpJsonText(t.dataset.mcCopyjson,tk),"已复制 MCP JSON 配置");
    else mcpCopyText(t.dataset.mcCopyurl,"已复制访问地址");
  });
  const wUrls=$("#webUrls");if(wUrls)wUrls.addEventListener("click",e=>{
    const t=e.target&&e.target.closest?e.target.closest("[data-web-copyurl]"):null;if(!t)return;
    mcpCopyText(t.dataset.webCopyurl,"已复制 Web 界面地址");
  });
  const save=$("#mcSave");if(save)save.onclick=async()=>{
    if(!mcpDesktop()){mcpMsg("仅桌面版可用","bad");return;}
    const portV=parseInt(($("#mcPort")||{}).value,10);
    if(!(portV>=1024&&portV<=65535)){mcpMsg("端口需为 1024–65535 之间的整数","bad");return;}
    /* Web 界面服务（若当前环境提供）：一并校验与保存 */
    const webOn=mcpNeedWeb()&&webUiState&&webUiState.available!==false;
    let wPort=0;
    if(webOn){
      wPort=parseInt(($("#webPort")||{}).value,10);
      if(!(wPort>=1024&&wPort<=65535)){mcpMsg("Web 端口需为 1024–65535 之间的整数","bad");return;}
      if(wPort===portV){mcpMsg("Web 端口不能与 MCP 端口相同，请改一个端口","bad");return;}
    }
    const patch={enabled:!!($("#mcEnabled")||{}).checked,allowLan:!!($("#mcLan")||{}).checked,port:portV};
    save.disabled=true;mcpMsg("正在应用并重启监听…","");
    try{
      const r=await window.artDesktop.mcpUpdate(patch);
      if(r&&r.ok){
        mcpRender(r);
        let webTxt="";
        if(webOn){
          const wpatch={enabled:!!($("#webEnabled")||{}).checked,allowLan:!!($("#webLan")||{}).checked,port:wPort};
          try{
            const wr=await window.artDesktop.webUpdate(wpatch);
            if(wr&&wr.available)webRender(wr);
            if(wr&&wr.ok){
              const wsd=wr.status||{};
              webTxt=wsd.running?`；Web 界面监听 ${wsd.host==="0.0.0.0"?"0.0.0.0（所有网卡）":wsd.host}:${wsd.port}${(wr.config&&!wr.config.enabled)?"（当前为停用状态）":""}`:`；Web 界面未运行：${wsd.error||"未知错误"}`;
            }else webTxt="；Web 界面："+((wr&&wr.error)||"保存失败");
          }catch(e){webTxt="；Web 界面："+String((e&&e.message)||e);}
        }
        const sd=r.status||{};
        const okMsg=(sd.running?(sd.host==="0.0.0.0"?"0.0.0.0（所有网卡）":sd.host)+":"+sd.port+"（当前为运行中"+(r.config&&!r.config.enabled?"，但服务已停用，外部请求会返回 403）":"）"):"未运行（"+((sd.error)||"未知错误")+"）");
        if(sd.running)mcpMsg("✓ 已保存并生效：MCP 监听 "+okMsg+webTxt,"ok");
        else mcpMsg("已保存，但 MCP 监听失败："+(sd.error||"未知错误")+webTxt,"bad");
        toast("MCP / Web 设置已保存并应用");
      }else{
        const msg=(r&&r.error)||"保存失败";
        mcpMsg("✗ "+msg,"bad");
        if(r&&r.available)mcpRender(r);
      }
    }catch(e){mcpMsg("✗ "+String((e&&e.message)||e),"bad");}
    finally{save.disabled=false;}
  };
  const regen=$("#mcRegen");if(regen)regen.onclick=async()=>{
    if(!mcpDesktop()){mcpMsg("仅桌面版可用","bad");return;}
    if(typeof window.confirm==="function"&&!window.confirm("重新生成 Bearer Token 后，旧 Token 立即失效，已配置的 MCP 客户端需要更新 Token。继续？"))return;
    regen.disabled=true;
    try{
      const r=await window.artDesktop.mcpRegenToken();
      if(r&&r.ok){mcpRender(r);mcpMsg("✓ 已生成新 Token，旧 Token 已失效，请复制新的 MCP JSON 到客户端","ok");toast("已重新生成 Token");}
      else mcpMsg("✗ "+((r&&r.error)||"生成失败"),"bad");
    }catch(e){mcpMsg("✗ "+String((e&&e.message)||e),"bad");}
    finally{regen.disabled=false;}
  };
}
function aiInit(){
  try{
    const o=JSON.parse(localStorage.getItem(KV_AICHAT)||"{}")||{};
    if(Array.isArray(o.msgs))aiMsgs=o.msgs.filter(m=>m&&(m.role==="user"||m.role==="assistant")).map(m=>({role:m.role,content:String(m.content||""),ctx:Array.isArray(m.ctx)?m.ctx:[],tools:Array.isArray(m.tools)?m.tools:[],imgs:Array.isArray(m.imgs)?m.imgs:undefined,err:m.err||"",imgN:m.imgN||0,t:m.t||Date.now()}));
  }catch(e){aiMsgs=[];}
  aiBindUi();aiRenderAtt();aiUpdateHead();aiRender();mcpBindUi();
}
/* 外部 MCP 工具桥：主进程通过 executeJavaScript 调用这里的 tools() / call()，执行的正是本机 AI 助手的 AI_TOOLS 与 runAiTool */
window.__artMcpBridge={tools:()=>AI_TOOLS,call:(name,args)=>Promise.resolve().then(()=>runAiTool(name,args))};
/* 远程同步：桌面端主进程把浏览器页面写入的状态落到本窗口 localStorage 后，由主进程 / 远程页面调用这里刷新界面（保持浏览器与桌面端一致） */
window.__artRemoteSync=function(k){
  try{
    const K=String(k||"*");
    if(K===KV_VOCAB||K==="*"){
      try{vocab=JSON.parse(localStorage.getItem(KV_VOCAB)||"[]")||[];if(!Array.isArray(vocab))vocab=[];}catch(e){vocab=[];}
      migrateVocab();updateVocabBadge();
      if($("#vocabPanel")&&$("#vocabPanel").classList.contains("open")){if(vTab==="rev")renderRev();else if(vTab==="done")renderDone();else renderVocab();}
      applyVocabMarks();
    }
    if(K===KV_HIST||K==="*"){
      try{const h=JSON.parse(localStorage.getItem(KV_HIST)||"[]");if(Array.isArray(h))hist=h;}catch(e){}
      histHasLS=true;
      try{if(art&&art.id&&!hist.some(x=>x.id===art.id))detachDeletedCurrent(art.id);}catch(e){}
      renderHistSel();
    }
    if(K===KV_PREFS||K==="*"){try{prefs=JSON.parse(localStorage.getItem(KV_PREFS)||"{}")||{};}catch(e){prefs={};}try{applyPrefs();}catch(e){}}
    if(K===KV_AI||K==="*"){
      /* 防止远程空配置覆盖本机已有的有效 AI 配置（升级 / 浏览器首次同步时的保护） */
      let o={};try{o=JSON.parse(localStorage.getItem(KV_AI)||"{}")||{};}catch(e){o={};}
      if(!aiCfgHasContent(o)&&aiCfgHasContent(aiCfgState)){
        try{localStorage.setItem(KV_AI,JSON.stringify(aiCfgState));}catch(e){}
        IDB.set(KV_AI,aiCfgState);
      }else{
        Object.keys(AI_CFG_DEF).forEach(kk=>{if(o[kk]!==undefined)aiCfgState[kk]=o[kk];});
        if(aiCfgHasContent(aiCfgState))IDB.set(KV_AI_BAK,aiCfgState);
      }
      try{aiUpdateHead();aiRender();}catch(e){}
      aiRefreshVocabPanel();
    }
    if(K===KV_ART||K==="*"){try{loadArticle();}catch(e){}}
    if(K===OL_CACHE_KEY||K==="*"){try{const o=JSON.parse(localStorage.getItem(OL_CACHE_KEY)||"{}");if(o&&typeof o==="object")Object.keys(o).forEach(kk=>{olCache[kk]=o[kk];});}catch(e){}}
    if(K===KV_AICHAT||K==="*"){
      if(!aiBusy){
        try{
          const o=JSON.parse(localStorage.getItem(KV_AICHAT)||"{}")||{};
          aiMsgs=Array.isArray(o.msgs)?o.msgs.filter(m=>m&&(m.role==="user"||m.role==="assistant")).map(m=>({role:m.role,content:String(m.content||""),ctx:Array.isArray(m.ctx)?m.ctx:[],tools:Array.isArray(m.tools)?m.tools:[],imgs:Array.isArray(m.imgs)?m.imgs:undefined,err:m.err||"",imgN:m.imgN||0,t:m.t||Date.now()})):[];
        }catch(e){}
        try{aiRender();}catch(e){}
      }
    }
    if(K===KV_AIINS||K==="*"){try{const o=JSON.parse(localStorage.getItem(KV_AIINS)||"{}");if(o&&typeof o==="object"&&!Array.isArray(o))aiInsCache=o;}catch(e){}}
    if(K===KV_REM||K==="*"){
      try{remState=null;}catch(e){}
      try{if(typeof vTab!=="undefined"&&vTab==="remind"&&$("#vocabPanel")&&$("#vocabPanel").classList.contains("open")&&typeof renderRemind==="function")renderRemind();}catch(e){}
    }
  }catch(e){}
};
