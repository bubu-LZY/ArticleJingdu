# 文章精读 · 点击查词（v1.2.0）

> **在线体验（GitHub Pages）**：<https://bubu-lzy.github.io/ArticleJingdu/>
>
> 在线版是纯静态单文件页面，文章、生词、复习进度、备注、AI 配置等**全部只保存在当前浏览器本地（localStorage / IndexedDB）**，不上传任何服务器、无需注册登录；清理浏览器站点数据即清除。查词 / 翻译 / AI 请求由浏览器直接发往对应公开服务或你自行填写的模型接口。
>
> **Windows 桌面版下载**：GitHub 仓库 [Releases](https://github.com/bubu-LZY/ArticleJingdu/releases) 提供 `ArticleJingdu-Setup-1.2.0.exe`（安装版）、`ArticleJingdu-Portable-1.2.0.exe`（便携版）与 `article-jingdu-1.2.0-source.zip`（完整源码）。

## 界面预览

| 主界面：左输入右精读 + 文章备注 | 框选查词 / 整句：顶部置顶译文 + 左目录右详情 |
| --- | --- |
| ![主界面](docs/screenshots/01-main.png) | ![框选整句弹窗](docs/screenshots/02-popup.png) |

| 生词积累：会看 / 会写 + 日期复习 | 快速复习：人工判定 + 正确答案卡（英美发音） |
| --- | --- |
| ![生词积累](docs/screenshots/03-vocab.png) | ![快速复习](docs/screenshots/04-quick-review.png) |

| 临时翻译模式：左原文 / 中语言栏 / 右译文（微软官方免费接口） |
| --- |
| ![临时翻译模式](docs/screenshots/05-temp-translate.png) |

| 生词表例句：AI 生成高质量例句 + 中文译文 + 生词高亮 |
| --- |
| ![AI 生成例句](docs/screenshots/06-ai-examples.png) |

单文件文章精读页（左侧输入文章，右侧按段显示原文；单击单词查词、框选短语/句子看释义与翻译、在线数据源可切换、在线发音、生词积累双标签「会看/会写」、导出/导入/复制），外加一层 Electron 桌面壳：关闭窗口最小化到右下角托盘、托盘右键退出、退出前若生词未导出会提醒并可一键导出备份。

v1.1.0 在 1.0.0 之上新增：**长期化（历史文章 / 复习排期 / 已完成表 / Webhook 提醒）**、**大模型接入与右侧 AI 智能体侧边栏**、**生词批量添加（一行一个：单词原文,词性,翻译）**，并按 `ui-ux-pro-max` 设计规范整体重做了界面。

v1.1.1 新增：**历史文章可管理、可删除**（阅读区顶部「历史文章」右侧的「管理」浮层），并处理了删除后的全部联动逻辑（切换 / 空白页 / 重启不复活 / 跨窗口同步 / 生词与备份不受影响）。

v1.1.1 同时改进了 AI 与生词体验：生词表界面不再异常拉高、可点击译文 / 例句直接行内修改、已有生词自动从原文回填例句、AI 添加生词必带例句与译文并支持混合「会看 / 会写」、大模型默认关闭思考模式（可按供应商勾选开启）、移除连不上的 Google 翻译 / Lingva 镜像、顶部快速查询也支持 AI 翻译 / 释义 / 例句。

v1.1.2 新增：**本机 MCP 服务**——桌面版内置与本机 AI 助手完全同一套工具（20 个）的 MCP 服务，外部客户端可通过本机、局域网、EasyTier、Tailscale 组网调用（Bearer Token 保护，设置弹窗可启停 / 改端口 / 复制 MCP JSON）；并把**翻译数据源切换从顶栏移到查词 / 查句卡片内**（卡片顶部 tab 切换、只展示所选来源）。

v1.1.3 新增：**内置 Web 界面服务（默认端口 8791）**——浏览器打开 `http://<本机或局域网 / EasyTier / Tailscale 地址>:8791/` 得到的就是桌面端同一份界面，数据（生词、历史文章、复习进度、AI 设置、对话记录）与桌面端实时双向同步，AI 接口 / Webhook 由主进程代理、`window.artDesktop` 能力与桌面版完全一致；**后续复习安排日历**（v1.1.7 已移除）与**后续轮次只读预览**；日期复习新增**遮英文 / 遮中文**模式切换（遮挡时备注、例句一起隐藏）；**AI 查询新增「AI 意群 / 词块」**（以所查单词为核心的常用小词组 5~8 个，带中文意思与例句，可单个加入或「＋ 全部加入（会看）」，整块背短语）；以及 AI JSON 容错重试、句子卡片去掉有道并显示真实失败原因、AI 查询带词性 / 音标 / 用法 / 参考例句（例句短语与整句可加入生词）、AI 对话图片点击查看大图等改进。

v1.1.4 新增：**国内外免费翻译源扩展**（卡片内「翻译源」tab 现有 6 个来源：有道词典、B站 Index-Translate、MyMemory、维基词典 FreeDictionaryAPI、Google 翻译网页端点、AI 大模型）；**MyMemory HTTP 429 限流治理**（请求排队串行 + 320ms 间隔、429 自动重试一次、仍限流进入 20 秒冷却、显示真实原因与剩余秒数、一键切换其它可用数据源）；「模型设置」弹窗新增 **MyMemory 邮箱** 配置项（以 `de` 参数把每日免费额度从约 5000 提到 50000 字符）；桌面版 Web 代理白名单放行 B站免费翻译接口，自动回退保持国内优先、不盲连国外接口。

v1.1.5 新增：**升级后配置防丢失**（IndexedDB 镜像兜底恢复 + 独立 AI 配置备份键 + 远程 KV 防空值覆盖，升级 / LevelDB 重建后自动恢复 API 配置与偏好）；**文章备注栏**（右侧窄栏，与当前文章绑定、输入即自动保存、独立滚动、切换历史文章自动加载对应备注）；**历史文章自定义重命名**（「管理」浮层点铅笔行内改名，留空恢复默认标题）；**日期复习每日期独立三模式按钮**（全部显示 / 隐藏中文和其他信息 / 隐藏英文和其他信息），全局模式按钮移到「全部 / 会看 / 会写」同一顶部冻结行；**「看答案 / 隐藏答案」唯一显隐开关**（点击遮挡区域不再切换）。并修复 AI 思考模式吃光 tokens 导致「不是有效 JSON」的误导提示（自动发顶层 `enable_thinking:false`、严格重试、显示真实原因）；实验性翻译源（B站 / 维基 / Google）改为模型设置里可开启，默认不出现、避免网络不通时报错；「收起 / 展开输入」移到左侧边框常驻按钮；AI 助手改为挤出布局，与备注栏同时打开时自动隐藏左侧输入栏。

v1.1.6 新增：**快速复习模式**（生词积累标题栏 / 日期复习每天标题栏「快速复习」）——每条生词 / 短语 / 整句一张卡，先看英文写中文、再看中文写英文；输入正确自动进入下一步，答错按回车或点「忘记了」展示**标准答案卡（顶部正确答案 → 词性 → 美式 / 英式英文发音按钮）**；错误 / 忘记的词条按易错流程顺延 1 天并**自动排到本轮最后重来**，同一张无论错几次都只按一次易错流程处理（不重复延期、统计只算一次），全部通过后显示本轮总结。

v1.1.6 新增：**临时翻译模式**（顶栏「临时翻译」开关）——左侧输入任意语言原文（整篇文章 / 句子 / 短语 / 单词），中间语言栏自动识别源语言并选择目标语言与翻译引擎，右侧显示译文文章；临时模式**不保存文章 / 历史 / 备注**，退出后恢复之前的文章，但**生词积累、查词、AI 助手与 AI 工具栏照常可用**；内置**微软官方免费翻译接口**（Edge 翻译端点，自动识别、批量分段、CORS 直连 + 桌面代理兜底）与 **AI 大模型翻译引擎**可选。同时：下线不可用的 **B站翻译与 Google 翻译**（翻译源保留 MyMemory / 有道词典 / AI 大模型 / 维基词典（实验性，默认关闭））；**AI 意群 / 词块质量提升**（提示词要求宁缺毋滥 + 程序过滤普通基础组合 like look at / go to / a lot of / very good / I think，过滤无中文释义、重复、原句中没有的编造内容，精读每组最多 3 条）；**意群新增「会看 / 会写」双按钮**与「全部加入（会看 / 会写）」；**弹出卡片改为顶部置顶 + 左右结构**：模型 / 翻译源切换与整句翻译固定在卡片最上方，左侧为简短目录（点击快速定位并高亮），右侧为具体释义 / 例句 / 意群 / AI 精读 / 手动组合等分区，单词、短语、句子卡片均适用，窄屏自适应。

v1.1.7 调整：**移除日期复习里的「后续复习安排」日历区块**——日期复习页现在只保留顶部日期条（今天 / 明天 / 后天 / 未来 14 天），要看后面某天直接点对应日期条即可；不再在页面下方铺开未来 14 天的安排列表。其余功能不变。

v1.1.8 调整：**复习判定改为人工判定（不再机械比对）**——日期复习卡片与快速复习都改为：输入答案后按 Enter / 点 ✓（或「核对答案」/「看答案」）只显示参考答案（快速复习同时展示你的答案、正确答案、词性和英美发音），由你自己点「我答对了 / 我答错了」判定对错；**判成易错后可当场点「不需要加入易错」撤销**（日期复习改为达标 / 不延后；快速复习还原排期并继续）；生词积累新增 **「易错管理」** 面板，统一查看所有易错单词（当前轮次、顺延日期、易错轮次），可逐个或全部「移出易错」，进行中的词会恢复为原计划复习日期。

v1.1.9 调整：**公开发布整理**——移除页面里的第三方统计脚本；构建脚本改为相对路径（不写本机路径）；文档中的示例内网地址与模型网关信息脱敏；新增 GitHub Pages 在线版与本软件介绍页（在线版数据仅保存在当前浏览器本地）。

v1.2.0 新增：**生词表「例句」列 AI 生成 + 生词高亮**——配置大模型后，生词积累的例句列出现「AI 生成」（已有例句时为「AI 重新生成」）按钮；AI 按单词 / 短语生成 2~3 条 12~26 词的高质量地道英文例句，每条下方带简体中文译文并写回该词条（仍可点击行内修改）；例句中当前生词及其常见变形（含不规则变形）自动主色高亮，短语按词组匹配并允许首尾实词变形（如 engage in → engaged in）。未配置大模型时不显示该按钮；生成失败时行内显示真实错误原因并可重试。

## 目录结构

```
article-jingdu-1.2.0/
├─ README.md
├─ CHANGELOG.md                 1.0.0 → 1.2.0 变更说明
├─ LICENSE                      MIT 许可
├─ docs/screenshots/            界面预览截图（README 引用）
├─ desktop/                     ← Electron 桌面壳（可直接打包）
│  ├─ main.js                   主进程：窗口 / 托盘 / 退出前提醒 / 导出备份 / 清空生词 / Webhook 代发
│  ├─ mcp.js                    本机 MCP 服务（Streamable HTTP · JSON-RPC 2.0 · Bearer Token · 组网访问门禁与地址列表）
│  ├─ web.js                    内置 Web 界面服务（默认端口 8791：同界面注入同步 shim、/api/kv 双向同步、/api/proxy/post-json 白名单代理、MCP/Web 状态转发）
│  ├─ preload.js                暴露 window.artDesktop.postJson / mcpState / mcpUpdate / mcpRegenToken / webState / webUpdate / copyText
│  ├─ package.json              依赖与 electron-builder 配置（portable + nsis 两个目标）
│  ├─ package-lock.json
│  ├─ gen_icon.py               用 Pillow 生成 icon.png / icon.ico / tray.png（可选）
│  ├─ assets/                   icon.ico、icon.png、tray.png、tray16.png
│  └─ app/index.html            内嵌页面（= page/ 构建出的 article.html）
├─ page/                        ← 网页版「文章精读」源码（纯静态单文件）
│  ├─ article.source.html       页面源码（HTML / CSS / JS；含批量添加、长期化、AI 模块）
│  ├─ build_article.py          把 dict.js 内联进 article.source.html → article.html
│  ├─ dict.js                   本地离线词典数据
│  └─ _patch/                   样式与 AI 模块的补丁源文件 + 重拼脚本
│     ├─ design.css             设计系统落地样式（由 splice_css.py 写入 <style>）
│     ├─ aiBlock.js             大模型 / AI 侧栏 / AI 精读 / 智能体工具模块（由 resplice_ai.py 写入）
│     ├─ splice_css.py          用 design.css 替换 article.source.html 的 <style> 内容
│     └─ resplice_ai.py         用 aiBlock.js 替换 article.source.html 中的 AI 模块段
└─ design-system/
   └─ article-jingdu/           设计规范（MASTER.md 全局真相源 + tokens.css）
```

## 构建与运行

需要 Node.js 18+，在 `desktop/` 目录下执行：

```bash
npm install

npm start                 # 开发运行（直接开窗口）

npm run dist:portable     # 便携版 exe（单文件，无需安装） → dist/ArticleJingdu-Portable-1.2.0.exe
npm run dist:nsis         # 安装版（NSIS，可选安装目录、建桌面/开始菜单快捷方式） → dist/ArticleJingdu-Setup-1.2.0.exe
npm run dist              # 两个一起打
```

打包小贴士（本机遇到过的坑）：

- 如果系统环境变量里有 `ELECTRON_RUN_AS_NODE=1`，执行 electron / electron-builder 前先取消它（PowerShell：`$env:ELECTRON_RUN_AS_NODE=$null`；Git Bash：`unset ELECTRON_RUN_AS_NODE`），否则 electron 会以纯 Node 模式运行、版本号也会显示成 Node 的。
- 访问 GitHub 不便时，可给 electron-builder 指定镜像环境变量：
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`
  `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`
- 未配置代码签名证书时 electron-builder 会自动跳过签名，产物为未签名 exe；首次运行 SmartScreen 可能提示，点「更多信息 → 仍要运行」。
- 打包前先删掉旧的 `dist/`（`Remove-Item dist -Recurse -Force`）；若上一次打包中途被打断，残留的 `ArticleJingdu-Setup-*.exe` 可能被占用导致 NSIS 报 `Can't open output file`。

## 修改页面后重新打包

页面源码在 `page/article.source.html`。改完后：

```bash
cd page
python _patch/splice_css.py       # 可选：若改了 _patch/design.css，先写回 <style>
python _patch/resplice_ai.py      # 可选：若改了 _patch/aiBlock.js，先写回 AI 模块段
python build_article.py           # 生成 page/article.html（内联 dict.js 后的单文件）
cp article.html ../desktop/app/index.html   # 用新页面覆盖桌面壳里的页面
cd ../desktop
npm run dist
```

`build_article.py` 会把 `dict.js` 内联进 `article.source.html` 里的 `<script src="dict.js"></script>` 处，输出同目录的 `article.html`。

## 生词批量添加（v1.1.0）

入口：**生词积累 → 手动添加 → 顶部切换到「批量添加（一行一个）」**。

格式：**一行一个，英文逗号分隔：`单词原文,词性,翻译`**

```
hesitate,v.,犹豫；踌躇
look forward to,短语,期待；盼望
Practice makes perfect.,句子,熟能生巧。
```

规则：

- 每行必须包含「单词原文」和「翻译」，两者之间用英文逗号 `,` 分隔；词性可留空，写成 `单词原文,翻译`。
- 翻译里若含英文逗号，会把第 3 段及之后的片段用 `, ` 重新拼回翻译（如 `wise,adj.,智慧, 明智` → 翻译 `智慧, 明智`）。
- 也可以直接粘贴 Excel / 表格里的三列（单词、词性、翻译），自动按 Tab 分隔识别。
- 行首的 `1.`、`1)`、`1、`、`- `、`* `、`• ` 等序号 / 项目符号会自动剥离。
- 重复词条自动跳过（批内重复或生词本里已有都跳过，不覆盖原有记录）。
- 输入时实时统计：`共 N 行：可添加 X 条 · 重复跳过 Y 条 · 格式有误 Z 行（前 3 条原因）`。
- 部分出错时：合法的行照常入库，错误行的原文回填到输入框里保留，弹窗不关闭，方便改完再点一次。
- 批量添加的词条与单个添加同构：分类（会看 / 会写）沿用弹窗里选中的分类，备注记为「批量添加」，首次复习按当天计入 D+1/3/7/14 排期。

AI 智能体同样支持这种格式：工具 `add_vocab` 新增 `lines` 参数（与 `items` 等价，批量时更省 token），直接传多行文本即可，例如：

```json
{ "lines": "hesitate,v.,犹豫；踌躇\nlook forward to,短语,期待；盼望" }
```

解析共用同一个 `parseVocabBatch()`；有格式错误的行会在工具结果里回报「格式有误 N 行」。

## 生词表编辑与例句（v1.1.1，v1.2.0 新增 AI 生成）

- 行内编辑：生词表里点任意**译文**即可直接改（Enter 保存、Esc 取消、Shift+Enter 换行），点已有**例句**也能直接改；空例句行提供「＋ 添加例句」按钮。
- 原文回填：打开生词表 / 解析新文章后，会自动用当前（或历史）文章中包含该词 / 短语的原句 + 中文译文补上还空着的例句；原句已翻译直接带上译文，没译文时后台用在线翻译补。
- 批量添加可混合分类：每行行首加 `[会看]` / `[会写]`（例：`[会写] hesitate,v.,犹豫；踌躇`），也可以点「从原文补例句」手动触发。
- **AI 生成例句（v1.2.0）**：配置大模型后，例句列出现 **「AI 生成」**（已有例句时为 **「AI 重新生成」**）按钮；AI 根据单词 / 短语生成 2~3 条（整句 1~2 条）12~26 词的高质量地道英文例句，每条下方带简体中文译文并写回该词条（英文例句 + 中文译文各占一行，多条目空行分隔），仍可点击行内修改；程序侧校验例句必须真实包含该词或其常见变形，剔除非 JSON / 无译文 / 重复项。例句中当前生词及常见变形（规则与常见不规则变形）自动用主色高亮，短语按完整词组匹配并允许首尾实词变形（如 `engage in` → `engaged in` / `engages in`）。未配置大模型时不显示该按钮；生成中按钮禁用并显示「生成中…」，失败时在按钮旁以红色显示真实错误原因，可再次点击重试。

## 大模型与 AI 智能体（v1.1.0）

- 入口：顶栏「AI 助手」打开右侧侧边栏；侧边栏头部「设置」或设置弹窗里填写 **Base URL / 模型名 / API Key**（OpenAI Chat Completions 兼容接口，如 OpenAI、DeepSeek、通义、Kimi、Ollama、vLLM 等），可「测试连接」。
- 翻译数据源（v1.1.9 共 4 个，实验性源默认隐藏）：**有道词典**（国内，仅词/短语）、**MyMemory**（国内直连，可填邮箱提额）、**维基词典 FreeDictionaryAPI**（国外免费，实验性、默认关闭，仅词/短语）、**AI 大模型**（需配置）。**在文章里点词 / 框选句子弹出的卡片最顶部「翻译源」tab 切换**；卡片只显示所选来源的结果，每个 tab 带状态点；按「单词 / 整句」分别记住上次所选来源，并按查询类型隐藏不支持的来源（查整句不显示有道 / 维基词典）。自动回退保持国内优先、不盲连国外接口；MyMemory 被 429 限流时显示真实原因、冷却秒数，并提供「改用 XX」一键切换按钮。**B站翻译与 Google 翻译因可用性差已下线。**

## 翻译源、临时翻译模式与 MyMemory 限流（v1.1.4 / v1.1.6）

- **MyMemory 429 治理**：同一时间只发一个请求、相邻间隔 ≥320ms；HTTP 429 后等 1.2 秒自动重试一次，仍被限流才进入 20 秒冷却（冷却期内排队请求直接失败、不再撞接口）；卡片显示限流 / 额度耗尽的真实原因与剩余秒数，并提供最多 4 个「改用 XX」按钮（按国内优先、排除不支持当前查询类型的源）。
- **MyMemory 邮箱提额**：「AI 助手 → 模型设置」弹窗底部的「MyMemory 邮箱」可填常用邮箱，请求时以 `de=` 参数发送，把免费额度从约 5000 字符/天提升到约 50000 字符/天；邮箱只发给 MyMemory，本机保存并做格式校验。
- **临时翻译模式（v1.1.6）**：顶栏点「临时翻译」开启；左侧输入任意语言原文（整篇 / 句子 / 短语 / 单词），中间语言栏自动识别源语言并选择目标语言与引擎，右侧显示译文文章。默认引擎为**微软官方免费翻译接口**（Edge `edge.microsoft.com/translate/translatetext`，`from=` 自动识别、支持 20+ 语言、批量分段；CORS 直连失败时桌面版经主进程代理兜底，Web 代理白名单已放行 `edge.microsoft.com`），也可切换 **AI 大模型**。临时模式不保存文章 / 历史 / 备注，退出恢复之前的文章；生词积累、查词、AI 助手照常使用。
- **国外免费源**：维基词典 `freedictionaryapi.com`（1000 次/小时，带词性，仅词/短语），只在手动点选时调用，失败时说明真实原因并可切回国内源。
- **实验性源开关**：维基词典在当前网络可能连不上，默认不在卡片 tab 显示；如需要，在「模型设置 → 实验性翻译源」勾选开启即可。未开启时卡片只显示 MyMemory / 有道 / AI；B站与 Google 翻译源已移除。
- 思考模式：默认**关闭**（在「模型设置」里可勾选开启；会按供应商自动带对应参数：OpenAI 推理模型 `reasoning_effort`、Qwen / DashScope `enable_thinking`、DeepSeek / GLM / Kimi / 豆包等 `thinking:{type}`、Ollama `think`；通用兼容网关同时带顶层 `enable_thinking:false` 与 `thinking:{type:"disabled"}`，避免网关忽略 `thinking` 让思考吃光输出 tokens；接口不认识该字段返回 400 时自动去掉重发一次）。
- 句子弹窗内 AI 精读：选中句子后自动分析「短语搭配 / 优秀短语 / 谚语 · 习语 / 语法亮点」，词条芯片可点选切换 会看 → 会写 → 移除，支持「＋ 全部加入」。
- 弹窗 / 选区「加入 AI 对话」：把当前词 / 句作为上下文附到侧边栏输入框。
- 智能体工具（function calling，单次对话最多 12 步循环）：批量或单个加入生词、识别短语搭配、生成 / 补全例句、把图片 OCR 后直接解析显示到主界面、顺延复习 / 勾选复习状态 / 修改提醒设置等。
  - `add_vocab`：加入前先确认「会看 / 会写」（用户没说时先问），支持一次混合两类（`items[].tag` 或 `lines` 行首 `[会看]` / `[会写]`）；每个词条必带译文 `mean` 与例句 `ex`（优先当前文章原句 + 译文，没有则生成 1~2 条）；参数为空 / 别名（word、zh、examples 等）/ 字符串都会尽量纠正，缺例句会在结果里点名让你补写。
  - `fill_vocab_examples`：从当前文章（找不到再看历史文章）为生词表里缺例句的词条补「原句 + 中文译文」；`update_vocab` 支持用 `ex` 或 `examples` 改写例句、译文。
- 配置与对话记录保存在本机 localStorage（`art_ai_cfg_v1` / `art_ai_chat_v1`），API Key 只存在本机，不经任何第三方。

## 本机 MCP 服务（v1.1.2，仅桌面版）

桌面版启动时会在本机开启一个 MCP 服务（Streamable HTTP，JSON-RPC 2.0，无状态 JSON 响应），外部 MCP 客户端可以直接调用与本机右侧 AI 助手**完全相同的 20 个工具**（工具清单和执行都转发到同一套 `AI_TOOLS` / `runAiTool`）。

### 入口与设置

- 入口：顶栏「AI 助手」打开侧边栏 → 头部**插头图标**（本机 MCP 服务）；或「模型设置」弹窗底部「本机 MCP 服务…」按钮；托盘右键菜单也有「复制 MCP 配置（本机地址）」。
- 弹窗内可：启用 / 停用服务、开关「允许局域网与 EasyTier / Tailscale 组网访问」、改监听端口（1024–65535，保存后自动重启监听）、显示 / 复制 Bearer Token、重新生成 Token、查看运行状态（监听地址、请求数、工具调用数、最近工具）、复制各网卡地址与 MCP JSON、查看 20 个工具清单。v1.1.3 起同一弹窗底部还有「Web 界面」配置区（见下节，Web 端口不能与 MCP 端口相同）。
- 配置保存在桌面端数据目录的 `mcp-config.json`：
  - 便携版：`文章精读数据\mcp-config.json`
  - 安装版：`%APPDATA%\文章精读\mcp-config.json`
  - 字段：`{"enabled":true,"allowLan":true,"port":8790,"token":"ajm_…"}`（首次启动自动生成 Token）。

### 访问地址与组网

| 场景 | 监听 | 地址示例（端口按设置） | 说明 |
| --- | --- | --- | --- |
| 本机 | 始终可访问 | `http://127.0.0.1:8790/mcp` | 只在本机用，不需要开启组网访问 |
| 局域网 | 需开启「组网访问」（监听 `0.0.0.0`） | `http://192.168.1.100:8790/mcp`、`http://10.x.x.x:8790/mcp` | 同一 Wi-Fi / 路由器下的电脑、手机可访问；Windows 防火墙首次会询问，需允许专用网络（或手动放行端口） |
| EasyTier 组网 | 同上 | `http://10.0.0.1:8790/mcp`（示例） | 先加入同一个 EasyTier 虚拟网络；弹窗会按网卡自动识别并标注为「局域网 / EasyTier 组网」 |
| Tailscale 组网 | 同上 | `http://100.x.y.z:8790/mcp`（示例） | 双方登录同一 Tailscale 账号 / 网络；`100.64.0.0/10` 网段自动标注为「Tailscale 组网」 |

- 关闭「允许局域网与 EasyTier / Tailscale 组网访问」后只监听 `127.0.0.1`，远程连不上；即使有非回环来源请求也会返回 `403 network_disabled`（双重保险）。
- 关闭「启用本机 MCP 服务」后仍监听端口，但业务请求返回 `403 mcp_disabled`。
- 弹窗里的地址列表按「本机 → Tailscale 组网 → 局域网 / EasyTier 组网 → 其他网卡」排序；未开启组网访问时远程地址会标灰并提示「需先开启组网访问」。
- 防火墙：Windows Defender 防火墙需放行所选 TCP 端口（默认 8790），或允许应用通过专用网络。

### 客户端配置（MCP JSON）

在弹窗里点对应地址的「复制 JSON」，直接粘贴进 MCP 客户端配置即可（以 `mcpServers` 格式为例）：

```json
{
  "mcpServers": {
    "article-jingdu": {
      "type": "http",
      "url": "http://127.0.0.1:8790/mcp",
      "headers": {
        "Authorization": "Bearer ajm_你的Token"
      }
    }
  }
}
```

把 `url` 换成局域网 / EasyTier / Tailscale 地址即可远程调用；Token 在弹窗里复制（Bearer Token 栏「复制」或 JSON 里自带）。

### curl 示例

```bash
TOKEN=ajm_你的Token
URL=http://127.0.0.1:8790/mcp

# 健康检查（无需 Token）
curl http://127.0.0.1:8790/health

# 初始化
curl -s -X POST "$URL" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0"}}}'

# 查看工具清单
curl -s -X POST "$URL" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 添加一个生词（会写；带译文与例句）
curl -s -X POST "$URL" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"add_vocab","arguments":{"items":[{"head":"hesitate","pos":"v.","mean":"犹豫；踌躇","ex":"We should not hesitate to ask for help.\n需要帮助时，我们不应犹豫开口求助。","tag":"write"}]}}}'
```

- 客户端发 `notifications/initialized` 等通知（无 `id`）返回 `202` 空响应。
- `tools/call` 的业务错误（如缺参数）以正常 200 结果返回，`isError: true` 且 `structuredContent.error` 写明原因；未知工具返回 JSON-RPC 错误 `-32602`。
- 其他：`GET /mcp` → 405、`OPTIONS /mcp` → 204、未知路径 → 404、非 `Bearer` 或错误 Token → 401（`WWW-Authenticate: Bearer realm="article-jingdu"`）、请求体超过 8 MB → 413、非法 JSON → 400 `-32700`、未知方法 → `-32601`。

### 可用工具（20 个，与 AI 助手同一套）

`get_app_state`（只读）· `add_vocab` · `update_vocab` · `add_examples` · `list_vocab`（只读）· `fill_vocab_examples`（从原文补全缺例句的词条）· `find_collocations`（只读）· `analyze_sentence`（只读，需已配置 AI 模型）· `get_article`（只读）· `search_article`（只读）· `set_article_text` · `translate_article` · `translate_text`（只读，会消耗翻译接口 / AI）· `get_review_plan`（只读）· `update_review` · `get_reminder`（只读）· `set_reminder` · `test_webhook` · `ocr_image`（需已配置视觉模型）· `open_vocab_panel`

> `translate_text` 虽不改数据但会发起输入文本，因此额外标了只读提示以便客户端提示；其余只读工具带 `annotations.readOnlyHint: true`。

### 安全提示

- MCP 工具可以读写生词、替换主界面文章、改复习与提醒，**请把 Token 当作密码保管**；怀疑泄露时在弹窗里点「重新生成 Token」。
- 只在可信网络（家里 / 自己的局域网、EasyTier / Tailscale 私有组网）开启「组网访问」；公共 Wi-Fi 下建议关闭。
- 服务仅在本应用运行期间可用（关闭到托盘仍可用；真正退出后端口释放）。

## Web 界面服务（v1.1.3，仅桌面版）

桌面版启动时除了 MCP 服务，还会在本机开启一个 **Web 界面服务（默认端口 8791）**：在电脑、手机或另一台组网设备的浏览器里打开 `http://<地址>:8791/`，看到的就是桌面端**同一份界面**（同一个 `app/index.html`），数据实时同步、能力完全一致，适合通过局域网 / EasyTier / Tailscale 组网访问。

### 入口与设置

- 入口：顶栏「AI 助手」→ 侧栏头部插头图标（本机 MCP 服务）→ 弹窗内向下的「Web 界面」配置区；或「模型设置」→「本机 MCP 服务…」。托盘右键也可复制 MCP 地址。
- 弹窗内可：启用 / 停用 Web 界面服务、开关「允许局域网与 EasyTier / Tailscale 组网访问」、改 Web 端口（1024–65535，不能与 MCP 端口相同）、查看运行状态（监听地址、已访问次数、数据同步次数、代理请求次数）、按网卡列出可访问网址（本机 / Tailscale 组网 / 局域网 · EasyTier 组网）并「复制网址 / 打开」。
- 配置保存在桌面端数据目录的 `web-config.json`：
  - 便携版：`文章精读数据\web-config.json`
  - 安装版：`%APPDATA%\文章精读\web-config.json`
  - 字段：`{"enabled":true,"allowLan":true,"port":8791}`。
- 关闭「允许局域网与 EasyTier / Tailscale 组网访问」后只监听 `127.0.0.1`（仅本机浏览器可开）；关闭「启用 Web 界面服务」后页面与所有 `/api/*` 请求返回 `403 web_disabled`（`/api/health` 仍返回 200 并显示 `enabled:false`）；若从浏览器里停用了 Web 界面服务，需要在运行本应用的电脑上重新启用。
- 浏览器版（非桌面版）打开该弹窗：Web 区显示「不可用：Web 界面服务仅在桌面版中可用」，控件禁用、地址为空。

### 访问地址与组网

| 场景 | 监听 | 地址示例（端口按设置） | 说明 |
| --- | --- | --- | --- |
| 本机 | 始终可访问 | `http://127.0.0.1:8791/` | 本机浏览器打开，与桌面端同一界面 |
| 局域网 | 需开启「组网访问」（监听 `0.0.0.0`） | `http://192.168.1.100:8791/`、`http://10.x.x.x:8791/` | 同一 Wi-Fi / 路由器下的电脑、手机浏览器可打开；Windows 防火墙首次会询问，需允许专用网络（或手动放行端口） |
| EasyTier 组网 | 同上 | `http://10.0.0.1:8791/`（示例） | 先加入同一个 EasyTier 虚拟网络 |
| Tailscale 组网 | 同上 | `http://100.x.y.z:8791/`（示例） | 双方登录同一 Tailscale 账号 / 网络；`100.64.0.0/10` 网段自动标注为「Tailscale 组网」 |

### 同界面 / 同数据 / 同能力是怎么实现的

- **同一份界面**：Web 服务直接返回桌面壳里的 `app/index.html`，只在 `<head>` 最前面注入一小段同步 shim（`<script id="artWebShim">`），不改任何页面逻辑。
- **数据实时同步**：桌面端主窗口的 `localStorage`（所有 `art_*` 键：生词、历史文章、复习进度、AI 配置与对话、提醒设置、偏好等）是唯一数据源。浏览器页面加载前同步拉取全量状态；之后页面每次写入 `art_*` 都会写透传到桌面端主窗口（并调用 `__artRemoteSync` 刷新桌面端界面）；桌面端的改动也会在约 4 秒内（或页面重新获得焦点时立即）轮询同步到浏览器页面并刷新界面；`localStorage.clear()` 只清空 `art_*` 键。
- **同能力**：浏览器页面里同样有与 preload 同名同语义的 `window.artDesktop`（`postJson` / `mcpState` / `mcpUpdate` / `mcpRegenToken` / `webState` / `webUpdate` / `copyText`），全部转给桌面端主进程执行——所以 AI 对话 / 翻译 / 智能体工具调用、Webhook 提醒、MCP 与 Web 设置等能力与桌面版完全一致；发往大模型的请求由主进程代发，不受浏览器跨域（CORS）限制。
- **代理白名单**：`/api/proxy/post-json` 只代理「当前大模型 Base URL 同源地址」与提醒 Webhook 域名（企业微信 / 飞书 / Lark），不会变成开放代理。
- **安全提示**：Web 界面与 MCP 是同一套「局域网 / 私有组网即用」定位，**没有登录鉴权**（MCP 有 Bearer Token，Web 页面没有）——只在可信网络（家里 / 自己的局域网、EasyTier / Tailscale 私有组网）开启组网访问；公共 Wi-Fi 下建议关闭，或只留「仅本机」。任何能打开该地址的人都能读写你的生词、历史文章、AI 设置并发起 AI 请求。
- 服务仅在本应用运行期间可用（关闭到托盘仍可用；真正退出后端口释放）；页面内打开其他网址仍走系统浏览器。

### 服务端 HTTP 接口一览（端口默认 8791）

| 方法与路径 | 说明 |
| --- | --- |
| `GET /`、`GET /index.html` | 返回注入 shim 的桌面端页面（HTML） |
| `GET /api/health` | 健康检查：`ok`、`app`、`version`、`web:{enabled,allow_lan,running,host,port,ui}` |
| `GET /api/kv` | 读取桌面端主窗口 `localStorage` 中全部 `art_*` 键：`{ok:true,kv:{...}}` |
| `POST /api/kv` | 写入 / 删除单个键：`{k:"art_vocab_v1",v:"...",del:false}`；`k:"*"` 清空全部 `art_*`；非 `art_` 键返回 400 |
| `POST /api/proxy/post-json` | 主进程代发 JSON POST：`{url,body,headers}`（仅白名单地址，否则返回 `{error:"该地址不在允许列表…"}`） |
| `GET /api/web/state`、`POST /api/web/update` | 读取 / 修改 Web 服务配置（`enabled` / `allowLan` / `port`），与桌面端设置弹窗等价 |
| `GET /api/mcp/state`、`POST /api/mcp/update`、`POST /api/mcp/regen` | 读取 / 修改 MCP 服务配置、轮换 Token（等价于桌面端 MCP 设置弹窗） |

- 停用状态下页面与业务接口返回 `403 web_disabled`；未开启组网访问时非回环来源返回 `403 network_disabled`；未知路径 `404 not_found`；请求体过大 `413`；非法 JSON `400`。

## 日期复习模式（v1.1.3 起，v1.1.7 / v1.1.8 调整）

- 顶部日期条：今天 / 明天 / 后天 / 未来 14 天，点某天直达当天清单；v1.1.7 起已移除页面下方铺开的「后续复习安排」日历区块。
- 模式切换：日期复习面板顶部可选 **遮英文**（看中文写英文）或 **遮中文**（看英文写中文），每个日期也有独立的三模式按钮（全部显示 / 隐藏中文和其他信息 / 隐藏英文和其他信息）。遮挡时卡片里的备注、原句例句、短语例句等一起被模糊隐藏；**「看答案 / 隐藏答案」是唯一显隐开关**（点击遮挡区域不再切换）。
- 人工判定（v1.1.8）：输入后按 Enter / 点 ✓ 只显示参考答案，由你自己点「我答对了 / 我答错了」；判错后可当场点「不需要加入易错」撤销。
- 后续轮次只读预览：进入未来日期时，**当前轮次**的单词正常可作答；属于**后续轮次**的卡片（还没到该轮次）带「后续轮次」标记并呈只读预览——输入框、✓ 与改标按钮禁用，点改标会提示需先完成前置轮次；但可按「看答案」提前查看答案与遮挡内容。排序上当前轮次在前、后续轮次在后。

## AI 意群 / 词块（v1.1.3）

- 点词 / 框选短语后，在卡片最顶部「翻译源」切到 **AI 大模型**：除释义、词性 / 音标 / 用法提示与参考例句外，新增 **「AI 意群 / 词块」** 区块——以所查单词 / 短语为核心的高质量固定搭配 / 词块（v1.1.6 宁缺毋滥，典型 3~5 个，例如查 `hesitate` 保留 `hesitate to do sth`、`hesitate about / over sth`、`without hesitation`、`hesitate before doing sth`，过滤 `look at`、`go to`、`a lot of`、`very good`、`I think` 这类普通基础组合），每个带中文意思和一句简短英文例句 + 中文翻译。每条同时有「＋ 会看」「＋ 会写」两个按钮，也可「全部加入（会看）/（会写）」，方便整块背短语而不是只背单词。
- **弹出卡片布局（v1.1.6）**：顶部置顶显示模型 / 翻译源切换与整句翻译；下方左右结构——左侧简短目录（词头 / 释义，或 短语搭配 / AI 精读 / 难词释义 / 手动组合）点击快速定位并高亮，右侧为可滚动的具体释义 / 例句 / 意群 / AI 精读 / 手动组合。
- 每条意群右侧有按钮，点一下加入生词：「＋ 加入」→「✓ 会看」（黄）→「✓ 会写」（红）→ 再点移除；加入时按短语保存（`kind: "phrase"`，词性「短语」，备注「AI 意群 · 词块」），例句与译文一并存入该词条的例句 / 上下文（`ctxEn` / `ctxZh`），可在生词表里继续编辑、复习。
- 区块标题行右侧有 **「＋ 全部加入（会看）」**：一键把还没加入的意群全部按「会看」加入生词积累（已存在的跳过；全部加入后按钮变为「✓ 意群已全部加入」并禁用，部分加入后提示「还剩 N」）。查句子时同样会给句中 2~4 个值得整块积累的意群 / 固定表达。
- 右侧 AI 助手也同步升级系统提示：解释单词 / 短语时会多给意群 / 词块；批量背短语时可用 `add_vocab` 以 `kind=phrase` 加入生词积累（仍遵守先确认「会看 / 会写」的规则）。

## 长期化功能（v1.1.0）

- 历史文章：自动保存最近的文章与进度（最多 120 篇），可从阅读区顶部历史下拉切回。
- 历史文章管理 / 删除：阅读区顶部「历史文章」右侧的「管理」打开浮层，列出全部历史（标题 + 时间，当前阅读的一行高亮）。点标题切换，点垃圾桶删除（有确认提示）。
  - 删除**当前正在读**的文章：自动切到最新的一篇剩余历史；一篇都不剩则回到空白页并清空输入框。
  - 已加入的生词积累**不受影响**；若该词的「查看原文」原本指向被删文章，会退化为在当前文章 / 其它历史里按文本查找，找不到时提示「未找到该词对应的原文位置（可能文章历史已被清理）」。
  - 删空后重启不会复活：`KV_ART` 会同步改写 / 清空，IndexedDB 旧镜像在本地历史明确为空时不再回填；在另一个窗口删掉当前文章，本窗口也会同步让位。
  - 注意：导入旧备份时，备份里的历史文章会按 id 去重后补回（备份恢复的预期行为）。
- 复习排期：D+1 / D+3 / D+7 / D+14；v1.1.8 起由用户人工判定对错（不再机械比对），判错则标记「易错」并顺延 1 天，可在「易错管理」面板统一移出。
- 分类与筛选：会看（黄）/ 会写（红）双标签、按日期维度查看、列隐藏。
- 已完成表：已掌握的词条单独归档，可恢复。
- 提醒：复习到期提醒 / 未完成提醒，支持企业微信与飞书 Webhook（桌面版由主进程代发 POST，绕开跨域限制），可设免打扰时段与最大条数。
- 顶部快速查询：输入单词 / 短语 / 句子回车即查（单次最多识别一个词 / 短语或整句），使用最近一次在卡片里选中的翻译源（整句优先 MyMemory / AI）；已配置大模型时会同时用 AI 补充翻译、释义、用法提示与 1~3 条例句示例（可朗读），点「＋ 会看 / ＋ 会写」加入生词时自动带上 AI 例句。
- 导入导出：生词备份 JSON（v2，含复习进度、分类、备注、例句等），兼容旧版备份。

## 桌面版行为说明

- **关闭不退出**：点窗口右上角 × 只是隐藏到右下角托盘（首次隐藏会弹一次气泡提示）；单击托盘图标（或再次双击 exe）恢复窗口。常驻托盘时页面里的 Webhook 提醒定时器照常运行（`backgroundThrottling:false`）。
- **真正退出**：托盘右键 →「退出（真正退出）」（菜单还有「显示主窗口」「导出当前生词…」）。
- **退出前提醒**：退出时若 `art_vocab_v1` 非空，且与上次导出记录 `art_vocab_exported_v1` 不一致（从未导出或有新增/修改），弹窗提醒「当前生词积累有 N 条，尚未导出，退出后会完全清除」，按钮为「导出并退出 / 直接退出（清除生词）/ 取消」。
- **生词存放位置**：
  - 便携版：exe 同级目录 `文章精读数据\`（把 exe 单独拷走则是一份全新状态）；由 `PORTABLE_EXECUTABLE_DIR` 设置 userData。
  - 安装版：`%APPDATA%\文章精读\`（卸载默认保留数据）。
- **快捷键**：F12 / Ctrl+Shift+I 开发者工具，Ctrl+R / F5 刷新，Ctrl+加号/减号/0 缩放；外部链接用系统浏览器打开。
- **自动化/排障用的环境变量**（平时不设即不生效）：`ART_DEBUG=1` 把流程日志写到 `%TEMP%\art_desktop_debug.log`；`ART_TEST_USERDATA` 指定 userData 目录；`ART_TEST_HIDE_AFTER` / `ART_TEST_QUIT_AFTER`（毫秒）定时触发隐藏 / 退出流程。

## 在线接口说明

页面内查词/翻译/发音为公开免费接口（有道 suggest 词典、MyMemory、FreeDictionaryAPI.com 维基英汉词典；临时翻译模式的微软 Edge 翻译接口；有道/百度发音，以及已配置的 AI 大模型），需要联网；接口不可用时自动回退或在卡片上显示真实失败原因与一键切换按钮。B站翻译与 Google 翻译源已下线。

## GitHub Pages 在线版（v1.1.9，v1.2.0 同步更新）

- 地址：<https://bubu-lzy.github.io/ArticleJingdu/>（仓库根目录 `index.html`，与本项目的 `article.html` 完全一致，纯静态单文件，含离线词典）。
- **数据只留在你自己的浏览器**：历史文章、文章备注、生词积累、复习进度、易错记录、AI 配置、对话记录全部保存在当前浏览器的 `localStorage`（并有 `IndexedDB` 镜像兜底），不经过任何自有服务器、不上传、不跨设备同步；没有账号体系，也不加载第三方统计脚本。换浏览器 / 换设备 / 清理站点数据后数据不会跟随，请用页面内的「导出备份」JSON 迁移。
- 仅在你主动查词、翻译或启用 AI 时，浏览器才会直接向对应公开接口 / 你填写的 OpenAI 兼容接口发起请求；API Key 只保存在本机浏览器，不发往本项目任何服务器。
- 与桌面版的差异：在线版不含 Electron 托盘、本机 MCP 服务（8790）、内置 Web 界面服务（8791）与 Webhook 代发；其余阅读、查词、临时翻译、生词、复习、快速复习、易错管理、AI 精读与 AI 助手功能均可直接使用。
- v1.2.0 同步更新在线版页面（含生词表「AI 生成例句」+ 生词高亮）：AI 请求由浏览器直接发往你自己配置的 OpenAI 兼容接口，API Key 只保存在本机浏览器。
