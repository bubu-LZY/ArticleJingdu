# 翻译 / 查词 / 双语阅读类开源项目调研（2026-12-26）

> 目的：盘点 GitHub 上能支撑「文章精读」翻译能力（整句翻译、查词、划词卡片、译文对照、生词、搭配）的开源项目与数据源，明确可直接复用的代码 / 数据，以及可借鉴的实现逻辑，避免重复造轮子。
> 星标 / 许可证为 2026-12-26 通过 GitHub API 实测值；许可证结论为工程参考，不构成法律意见。

## 一、我们当前的翻译需求拆解

| 需求点 | 现状实现 |
| --- | --- |
| 整句 / 分段英译中 | 微软 Edge 免费翻译（`edge.microsoft.com/translate/translatetext`）、有道、AI 大模型，多数据源回退 |
| 查词（单词 / 短语） | 微软、有道、维基词典 FreeDictionaryAPI、本地 `dict.js` 离线词典、AI 补充释义 / 例句 |
| 划词翻译卡片（全局 Alt+空格 或选词） | 桌面版 `quicklook.js` 全局热键 + 模拟 Ctrl+C + 无边框卡片窗口 |
| 译文对照 | 左右按句对齐，点句联动高亮 |
| 短语搭配识别 | 本地短语词典 `find_collocations` + AI 精读 `analyze_sentence` |
| 生词与复习 | 会看 / 会写双标签、D+1/3/7/14 四轮复习、易错标记、Webhook 提醒 |
| 英文考试试卷翻译对照 | 独立页面 `index.html` 双栏对照 |

## 二、候选开源项目对比

### A. 划词 / 桌面翻译客户端（最直接可借鉴）

| 项目 | Stars | 许可 | 语言 | 活跃度（最后推送） | 与我们最相关的点 |
| --- | ---: | --- | --- | --- | --- |
| [pot-app/pot-desktop](https://github.com/pot-app/pot-desktop) | 19.3k | GPL-3.0 | JS / Rust(Tauri) | 2026-07-04（已归档） | 划词翻译 + 截图 OCR + **多翻译服务并行聚合** + 插件系统 + 本地 HTTP 外部调用（`/translate`、`/selection_translate`、`/ocr_translate`） |
| [copytranslator/CopyTranslator](https://github.com/copytranslator/CopyTranslator) | 18.2k | GPL-2.0 | TypeScript | 2026-02-23 | **剪贴板监听翻译**、**自动净化**（去掉 PDF 断行/多余换行）、多源结果对比、专注 / 对照双模式、智能互译 |
| [crimx/ext-saladict](https://github.com/crimx/ext-saladict) | 13.5k | MIT | TypeScript | 2026-12-06 | 划词词典弹窗、**多词典并行聚合**、例句 / 搭配面板、**Anki 生词导出**、用户脚本 / 词典适配层 |
| [tisfeng/Easydict](https://github.com/tisfeng/Easydict) | 15.8k | GPL-3.0 | Swift (macOS) | 2026-12-25 | 聚合系统词典 / MDict / DeepL / Google / OpenAI / 有道等；**服务注册表 + 并行结果流式回填**、划词与 OCR 快捷键设计 |
| [yetone/openai-translator](https://github.com/yetone/openai-translator) | 25.1k | AGPL-3.0 | TypeScript | 2026-12-23 | AI 翻译 / 润色 / 总结的 prompt 组织、流式输出、多模型切换（浏览器扩展 + 桌面端） |
| [fishjar/kiss-translator](https://github.com/fishjar/kiss-translator) | 13.9k | GPL-3.0 | JavaScript | 2026-12-24 | 极简**双语对照**（网页 / 字幕 / EPUB）按段落 / 句子切分、请求并发控制、结果缓存与去重 |
| [xushengfeng/eSearch](https://github.com/xushengfeng/eSearch) | 7.7k | GPL-3.0 | TypeScript (Electron) | 2026-12-25 | **Electron 同栈**：截屏、离线 OCR、屏幕翻译、贴图；可借鉴截屏选区、OCR 管线与快捷键实现 |
| [yetone/bob-plugin-openai-translator](https://github.com/yetone/bob-plugin-openai-translator) | 5.7k | 自定义 | TypeScript | 2026-12-25 | 翻译 / 润色 / 纠错三种 prompt 模板与模型参数组织 |

### B. 词典 / 例句 / 语言数据（可直接复用数据或接口）

| 项目 / 数据 | Stars | 许可 | 说明 |
| --- | ---: | --- | --- |
| [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) | 8.8k | MIT | **英汉双解词典数据库**（约 340 万词条）：音标、中英释义、柯林斯星级、牛津 3000、四六级 / 考研 / GRE 标签、BNC / COCA 词频、`exchange` 词形变化（时态 / 复数 / 比较级 / 原型）。可离线内置或按词频裁剪成精简版 |
| [meetDeveloper/freeDictionaryAPI](https://github.com/meetDeveloper/freeDictionaryAPI) | 3.6k | GPL-3.0（服务端） | 我们已接入的 `dictionaryapi.dev` 公共接口；GPL 约束只作用于其服务端代码，调用公共 API 不受影响 |
| [tatoeba/tatoeba2](https://github.com/tatoeba/tatoeba2) | 909 | AGPL-3.0（平台） | 多语种例句库；例句数据为 CC-BY 2.0 FR，可做**例句 / 双语例句**补充（需署名） |
| [spencermountain/compromise](https://github.com/spencermountain/compromise) | 12.2k | MIT | 英文 NLP（分词、词性、词形还原、短语识别），可辅助短语匹配、词形归并、句子切分 |
| [languagetool-org/languagetool](https://github.com/languagetool-org/languagetool) | 15.4k | LGPL-2.1 | 语法 / 拼写检查（25+ 语言），后续可做「写作纠错」 |
| [LuteOrg/lute-v3](https://github.com/LuteOrg/lute-v3) | 1.7k | MIT | 阅读式语言学习（点词、生词状态、文本导入），与我们的精读 + 生词模型相近 |

### C. 双语对照 / 文档翻译（可借鉴分句与对齐策略）

| 项目 | Stars | 许可 | 说明 |
| --- | ---: | --- | --- |
| [Byaidu/PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate) | 39.3k | AGPL-3.0 | 保留排版的 PDF 全文双语翻译；可借鉴 PDF 文本块 → 段落/句子合并 → 译文回填的管线 |
| [yihong0618/bilingual_book_maker](https://github.com/yihong0618/bilingual_book_maker) | 10.0k | MIT | AI 制作双语 EPUB：段落 / 句子切分、批量并发、失败重试、缓存、术语表；**MIT 可参考实现** |
| [immersive-translate/old-immersive-translate](https://github.com/immersive-translate/old-immersive-translate) | 914 | MPL-2.0 | 沉浸式翻译旧版（新版已闭源）：按段落提取正文、双语样式注入思路 |

> 说明：新版沉浸式翻译（19.5k stars）仓库只发布构建产物、**不含源码**且已非开源，不作为代码复用来源。

## 三、能直接借鉴 / 复用的具体做法

### 1. 「多数据源并行 + 渐进回填」替代串行回退（借鉴 Pot / Easydict / 沙拉查词）
- 现状：查词 / 翻译按优先级串行尝试（微软 → 有道 → 维基 → AI），失败才换下一个，首屏等待偏长。
- 借鉴：建立「服务注册表」`{ id, name, kind:dict|sent|phrase, enabled, run(text), timeoutMs }`，一次请求**并行发出 2~3 个可用服务**，谁先返回有效结果就先显示，其余结果补进「其它来源」折叠区；每个服务独立超时与熔断（连续失败 N 次暂时降级）。
- 落地位置：`article.source.html` 的 `OL_SOURCES` 与查词 / 翻译函数。已有 `OL_SOURCES` 抽象，只需把串行循环改为 `Promise.any` 风格聚合，并保留现有回退链作为兜底。

### 2. 「自动净化」处理 PDF 复制文本（借鉴 CopyTranslator）
- 现状：粘贴 PDF 文章时常出现断行、连字符断词（`exam-\nple`）、多余空格，导致分句错乱、查词失败。
- 借鉴：`autoFormat(text)`：合并段内换行、修复 `-\n` 断词、压缩多余空格、保护段间空行；放进 `normArtText` 之前的预处理，文章输入与查词输入都能受益。

### 3. ECDICT 离线词典 + 词形变化（可直接采用，MIT）
- 价值：离线可用、毫秒级响应、含词形变化（`exchange`）与考纲 / 词频标签，可解决：
  - 网络不通 / 在线词典限流时查词兜底；
  - 单词变形（`hesitated` → `hesitate`）自动归并到原形，与现有 `lookupWord` 词形还原互补；
  - 按四六级 / 考研 / 雅思托福标签提示「是否考纲词」，助力生词分级。
- 做法：从 ECDICT 生成精简版（如保留词频前 3~5 万，约 5~10 MB）随单文件或桌面端分发，查词时「本地优先、在线补充例句 / 发音」。保留 MIT 许可声明。

### 4. 例句 / 搭配数据（借鉴沙拉查词 + Tatoeba）
- 沙拉查词（MIT）的词典聚合与例句 / 搭配面板结构可直接参考 UI 信息层次；
- Tatoeba 的英汉双语例句（CC-BY 2.0 FR）可作离线例句库，补足目前「例句主要靠 AI 生成」的空白，AI 只负责挑选用法最贴切的一两句，降低 token 消耗。

### 5. 请求并发 / 缓存 / 限流（借鉴 kiss-translator、bilingual_book_maker）
- 翻译整篇文章时：按句切分 → 控制并发（3~4 路）→ 单句失败重试 → 结果按原文哈希缓存在本地（已翻译句不再重复请求）；相同句命中缓存直接复用，滚动阅读或重新对照时即时呈现。
- 术语表（glossary）：文章专有名词 / 人名 / 学科术语在翻译前注入 AI prompt 或替换占位，避免全篇译名不一致。

### 6. 划词与 OCR 入口设计（借鉴 Pot / eSearch）
- 除全局快捷键选词外，可增加「截图翻译 / 截图 OCR」入口（eSearch 的 Electron 截屏选区方案可参考；桌面版已有隐藏 `BrowserWindow`，可复用同一套窗口机制）；
- 我们的全局热键当前固定 `Alt+空格` 且无自定义；Pot / Easydict 都支持自定义快捷键与「划词后浮标」模式，可借鉴做成设置项（本次已加入自定义快捷键）。

### 7. AI 翻译 prompt 模板（借鉴 openai-translator / bob-plugin）
- 区分「整句翻译 / 查词释义 / 精读分析 / 润色」四类任务模板，输出严格 JSON；
- 保留上下文窗口（前后各 1~2 句）提升指代与术语一致性；
- 翻译结果附带「术语 / 搭配」结构化字段，便于一键加入生词。

## 四、推荐落地优先级

| 优先级 | 事项 | 来源 | 收益 | 工作量 |
| --- | --- | --- | --- | --- |
| P0 | 文本自动净化（PDF 断行 / 断词修复） | CopyTranslator | 直接改善粘贴文章与分句质量 | 小 |
| P0 | 自定义全局快捷键 + 系统占用迁移提示 | Pot / Easydict 思路 | 解决 Alt+空格 无法注册的体验问题（本次已做） | 小 |
| P1 | 多数据源并行聚合 + 局部超时 + 熔断 | Pot / Easydict / 沙拉查词 | 首屏更快、单源故障无感 | 中 |
| P1 | 本地翻译缓存（按原文哈希）+ 术语表 | kiss-translator / bilingual_book_maker | 省请求、对照稳定、译名统一 | 中 |
| P1 | ECDICT 精简离线词典 + 词形归并 | ECDICT (MIT) | 离线兜底、词形准确、考纲分级 | 中 |
| P2 | Tatoeba 双语例句库 | Tatoeba (CC-BY) | 例句更真实、减少 AI 依赖 | 中 |
| P2 | 截图 OCR / 屏幕翻译入口 | eSearch / Pot | 拓展非文本场景 | 大 |
| P2 | 语法 / 拼写检查 | LanguageTool (LGPL) | 写作反馈 | 中 |

## 五、许可证提醒

- **MIT**（沙拉查词、ECDICT、bilingual_book_maker、compromise、Lute）：可复用代码 / 数据，保留版权与许可声明即可。
- **GPL-2.0 / GPL-3.0**（Pot、CopyTranslator、Easydict、kiss-translator、eSearch）：不能把代码直接拷贝进当前 MIT 项目；**只借鉴交互与架构思路**，或做独立进程 / 独立许可模块并评估合规。
- **AGPL-3.0**（openai-translator、PDFMathTranslate）：网络服务也会触发开源义务，不复制代码。
- **MPL-2.0**（旧版沉浸式翻译）：文件级 copyleft，若要复用需保留该文件许可。
- **数据许可**：ECDICT 为 MIT；Tatoeba 例句为 CC-BY 2.0 FR（需署名）；FreeDictionaryAPI 公共接口可直接调用。

## 六、与现有代码的衔接点（速查）

| 需求 | 位置 |
| --- | --- |
| 数据源注册与回退链 | `article.source.html`：`OL_SOURCES`、`olDefaultSrc`、`olSrcUsable`、查词 / 翻译函数 |
| 文章规范化与分句 | `article.source.html`：`normArtText`、分句逻辑（自动净化可放在其前） |
| 划词卡片与全局热键 | `electron/quicklook.js`、`electron/main.js` `initQuickLook()`、`article.source.html` 设置页 `ql` 面板 |
| 本地词典 | `dict/`、`dict.js`（可并入 ECDICT 精简数据） |
| 生词与复习 | `article.source.html` 生词模块（可参考 Lute / 沙拉查词 Anki 导出字段） |
| 短语搭配 | `find_collocations` 本地短语词典 + `analyze_sentence` AI 精读 |
