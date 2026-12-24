# 文章精读 · 设计系统（MASTER）

> 依据 `ui-ux-pro-max`（nextlevelbuilder/ui-ux-pro-max-skill）技能规范生成并落地。
> 生成命令：`python scripts/search.py "book reading tracker library vocabulary notes study" --design-system -p "Article Jingdu" --density 7 --motion 3 --variance 3`
> 本文是全局真相源（Master）；页面级覆盖另存 `pages/`。

## 1. 匹配结论（来自技能数据库）

| 维度 | 结果 |
|---|---|
| Product Type | Book & Reading Tracker / Bookmark & Read-Later（阅读 + 笔记 + 生词） |
| PATTERN | **App Shell**：侧栏 / 顶栏 + 工具条 + 主内容 + 抽屉式详情面板（弹窗 / 右侧 AI 侧栏） |
| STYLE | **Minimalism & Swiss Style**（等宽网格、高对比、留白、无多余装饰；Light ✓ / Dark ✓） |
| COLOR MOOD | Warm paper white + ink + reading progress green（暖纸白 + 墨色 + 阅读进度绿）+ 单一锈红强调 |
| EFFECTS | 轻阴影分层（1 卡片 / 2 浮层 / 3 弹窗 / 4 侧栏）、150–250ms 过渡、清晰字阶 |
| AVOID | 过多装饰、渐变喧宾夺主、只靠颜色表达状态、emoji 当图标 |

## 2. 语义色（全部按 WCAG 对比度校准）

| Token | 值 | 用途 | 对比度 |
|---|---|---|---|
| `--bg` | `#f4f1ea` | 页面底色（暖纸） | — |
| `--surface` | `#fffdf9` | 卡片 / 面板 | — |
| `--surface-2` | `#faf7f1` | 次级表面（表头 / 表尾 / AI 气泡） | — |
| `--surface-3` | `#efeae0` | 分段控件底槽 / 悬停底 | — |
| `--ink` | `#1f1d19` | 主文字 | 16.6:1 on surface |
| `--ink-2` | `#3d3830` | 正文次级 | 11.4:1 |
| `--muted` | `#6b6457` | 说明 / 标签文字 | 5.76:1 |
| `--line` | `#e3ddd1` | 分割线 / 边框 | 非文本 |
| `--line-2` | `#cfc7b8` | 输入框边框 / 强分割 | 非文本 |
| `--accent` | `#a8412c` | 主 CTA / 链接 / 关键标签 | 白字 6.07:1 |
| `--accent-hover` | `#8d3523` | CTA 悬停 | — |
| `--accent-soft` | `#f7e9e3` | CTA 浅底（悬停 / 用户气泡 / 选中日期） | — |
| `--ok` / `--ok-bg` | `#1f6b2c` / `#edf7ea` | 达标 / 正确 / 已完成 | 6.03:1 |
| `--warn` / `--warn-bg` | `#8a5a00` / `#fdf1d8` | 今日到期 / 提醒 | 5.29:1 |
| `--danger` / `--danger-bg` | `#a3140b` / `#ffe9e6` | 错误 / 易错 / 删除 | 6.64:1 |
| `--sel` / `--sel-line` | `#b8f0b0` / `#2f9e44` | 选区高亮 / 当前词（绿色圆角框，用户指定） | 深字 12:1+ |
| `--tag-rec-*` | `#ffe58a` / `#6b4e00` / `#e6b800` | 会看（仅识别）黄色高亮 | 6.20:1 |
| `--tag-write-*` | `#ffb3aa` / `#5c0f09` / `#d92d20` | 会写 红色高亮 | 8.04:1 |
| `--ring` | `#a8412c` | 键盘焦点环（2px solid + 2px offset） | 5.43:1 on bg |

**状态不只用颜色**：会看 / 会写同时带文字标签（`会看`/`会写`）与下划线粗细差异；易错带 `易错` 字样；接口可用性带 `ok / bad` 圆点 + 文案。

## 3. 字体与字阶

- 界面：`"Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif`（离线可用，Electron 不依赖外网字体）
- 原文 / 例句：`"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Times New Roman",serif`（阅读衬线，行高 1.95）
- 字阶：`--fs-xs 12` / `--fs-sm 13` / `--fs-md 14`（正文基准）/ `--fs-lg 16` / `--fs-xl 20`；**最小字号 12px**，不再出现 10–11px 的说明文字。
- 行高：紧凑 1.35 / 正文 1.6 / 阅读 1.9；标题加粗 600–700，字距 0.2px。
- 长标题：`text-overflow: ellipsis` + `max-width`，`title` 属性提供完整值；芯片 / 标签集合 `flex-wrap`，不 `nowrap` 截断内容。

## 4. 间距 / 圆角 / 阴影 / 动效

- 间距（4/8 节奏，密度 7/10 标准密度）：`4 / 8 / 12 / 16 / 20 / 24 / 32`
- 圆角：`6`（小按钮/标签）`8–10`（输入框/按钮）`12`（卡片/浮层）`16`（弹窗）`999`（药丸/徽标）
- 阴影：1 卡片 `0 1px 2px + 0 1px 3px`；2 浮层 `0 4px 10px + 0 12px 28px`；3 弹窗 `0 10px 24px + 0 28px 64px`；4 右侧抽屉 `-12px 0 32px`
- 动效：`--dur-1 120ms`（按压/悬停反馈）、`--dur-2 180ms`（状态切换）、`--dur-3 240ms`（弹窗 / 抽屉滑入），统一 `cubic-bezier(.2,.8,.2,1)`；只对 1–2 个元素做入场，不做全屏炫技；`prefers-reduced-motion: reduce` 下所有动画/过渡降为 0.01ms。

## 5. 布局（App Shell）

- 顶栏 64px：品牌（图标 + 标题 + 实时状态）→ 快速查询（可伸缩，最大 440px）→ 动作区（收起输入 / 生词积累 / AI 助手 CTA）。**v1.1.2 起顶栏不再放翻译数据源切换**，改为在查词 / 查句卡片顶部用 `role="tablist"` 的「翻译源」tab 切换。
- 主体三栏：左侧文章输入 344px（可收起）→ 中间阅读区（`max-width 1440px` 居中，段卡 12px 圆角）→ 右侧 AI 抽屉 404px
- AI 抽屉开合策略：**仅 ≥1600px 时 `body.ai-open` 挤压主区**（`#app{padding-right:var(--w-ai)}`）；<1600px 一律为覆盖层，不挤压正文。关闭态用 `opacity:0 + visibility:hidden + pointer-events:none`（子元素 `translateX(20px)` 由面板 `overflow:hidden` 裁剪），**禁止用 `translateX(100%)` 之类离屏位移**——否则移动端会把布局视口撑宽（`innerWidth` 被撑到 413 而非 375）
- 浮层层级：`#pop 50 < #aiPanel 55 < #vocabPanel 60 < #vEdit/#aiCfg/#mcpCfg 70 < #toast 99`
- 断点：**1440 / 1280 / 1240 / 1100 / 900 / 768 / 600 / 375**：
  - ≤1280 隐藏快速查询前缀标签、品牌标题限宽 150px、左栏收窄到 316px
  - ≤1240 顶栏折成多行（`flex-wrap:wrap`，行高自动）：品牌 + 动作区一行，快速查询独占一行
  - ≤1100 隐藏品牌标题、AI 抽屉宽 `min(420px,100vw)`
  - ≤900 左栏 264px；`.hist-wrap` / `#histSel` 加 `min-width:0` 防止把阅读区撑宽（手机端单列时尤其重要）
  - ≤768 左侧输入栏默认让位（可点「收起输入」切换）
  - ≤600 隐藏品牌文字（只留图标）、表单网格改单列、弹窗全宽

## 6. 组件规范

- **按钮**：`primary`（锈红实底，高 38）、`ghost`（描边，高 32–34）、`head-btn`（顶栏 36）、图标按钮 34×34 带 `aria-label` + `title`；悬停变色 120ms；`disabled` 降不透明度并 `cursor:not-allowed`。
- **分段控件**（数据源 tab、生词表 tab、会看/会写筛选）：底槽 `--surface-3`，选中项 `--surface` 白底 + 轻阴影 + 强调色文字；带 `aria-pressed` / `aria-selected`。
- **输入框**：高 34–38，圆角 8–10，`--line-2` 描边；聚焦：`border-color: --accent` + 3px 柔光环；占位符用 `--muted-2`（≥ 4.5:1）。
- **弹窗**（生词积累 / 手动添加 / 大模型设置）：`role="dialog" aria-modal="true"`，打开时焦点移入、Esc 关闭、点遮罩关闭、关闭后还原焦点。
- **气泡卡片 `#pop`**：宽 340 / 宽版 440，正文 13px，内容区可滚动（≤72vh），`max-width: calc(100vw - 24px)`；按钮 `data-act` 排列换行不裁切。
- **AI 侧栏**：头部（图标 + 标题 + 副标题 + 设置 / 新对话 / 关闭）→ 模型标签 → 消息流（用户右侧浅红气泡、助手左侧纸白卡片、工具调用条目、Markdown 排版）→ 附件条 → 输入区（textarea 可拉伸 + 图片 / 提示 / 停止 / 发送）。
- **AI 精读区**（句子弹窗内）：短语搭配 / 优秀短语 / 谚语 · 习语 / 语法亮点四组，词条芯片点按切换 会看（黄）→ 会写（红）→ 移除，「＋ 全部加入」一键入库。
- **历史文章管理浮层（`#histPop`）**：阅读区顶栏 `.hist-wrap` 内「历史文章」下拉 + 「管理」按钮（`aria-haspopup` + `aria-expanded`）；浮层 `position:absolute; top:calc(100%+8px); right:0; z-index:62`，宽 `min(380px, calc(100vw - 24px))`，高 `min(56vh,440px)` 可滚，`--surface` + `--sh-3` + 12px 圆角。每行：左侧两行按钮（标题 13px 粗体单行省略 + 时间 12px 次要色），当前阅读行 `.on` 用 `--accent-soft` 底 + 强调色时间；右侧 34×34 垃圾桶图标按钮，悬停 `--danger` / `--danger-bg`。点标题切换、点垃圾桶删除（确认后执行），Esc / 点外部关闭并还原焦点到「管理」；无历史时按钮与下拉均禁用。删除类操作只删历史本身，不联动删除生词。
- **生词手动添加弹窗（单个 / 批量）**：顶部 `role="tablist"` 分段控件切换「单个添加 / 批量添加（一行一个）」，编辑已有词条时隐藏该切换。批量态为等宽字体 textarea（`white-space:pre`、`tab-size:4`、行高 1.8、`spellcheck="false"`），提示条说明格式 `单词原文,词性,翻译`（英文逗号，一行一个；词性可留空；支持直接粘贴 Excel 三列即 Tab 分隔）。输入即实时统计（`aria-live="polite"`）：「共 N 行：可添加 X 条 · 重复跳过 Y 条 · 格式有误 Z 行（前 3 条原因）」；部分出错时合法行入库、错误行原文回填输入框并保持弹窗打开；无新增用中性信息样式 `.ve-msg.info`（不用绿色成功样式）。
- **工具函数约定**：`parseVocabBatch(text)` 为唯一解析入口（界面批量添加与 AI 工具 `add_vocab` 的 `lines` 参数共用），行首序号/项目符号自动剥离，2 段式「单词原文,翻译」词性留空，>2 段时第 2 段为词性、其余合并为翻译（保留英文逗号后的空格）。

## 7. 可访问性（CRITICAL）

- [x] 全部可点击元素 `cursor:pointer`，禁用态 `cursor:not-allowed`
- [x] `:focus-visible` 2px 焦点环（`--ring`）+ 2px offset，键盘可完整操作
- [x] 所有图标按钮有 `aria-label` / `title`；装饰性 SVG 加 `aria-hidden="true"`
- [x] 不用 emoji 当图标：品牌、查询、AI、设置、新建、关闭、图片均为内联 SVG（Lucide 风格线性图标，1.8 描边）
- [x] Tab 切换用 `role="tablist"/"tab"` + `aria-selected`；弹窗 `role="dialog" aria-modal="true"`；消息区 `aria-live="polite"`
- [x] 文本对比度 ≥ 4.5:1（见上表）；占位符 ≥ 4.5:1
- [x] `prefers-reduced-motion` 生效
- [x] 状态不只依赖颜色（文字标签 / 图标形状）
- [x] 弹窗 Esc 关闭 + 打开时焦点进入 + 关闭还原焦点

## 8. 反模式（本项目明确禁止）

- 不用 emoji 作为界面图标（✓/⚠ 仅作为工具执行结果的文本符号保留其语义，同时配文字）
- 不随意混用平铺与拟物阴影；阴影只用 4 级 token
- 不写死零散 px：间距 / 圆角 / 颜色 / 动效一律走 token
- 不在窄屏出现横向滚动；芯片 / 标签换行不截断
- 不用渐变紫 / 粉作为主色，不堆砌装饰动画

## 9. 交付前检查清单

> 验证方式：真实 Chrome（headless + CDP）在 1440 / 1280 / 1024 / 768 / 375 视口逐项实测 + jsdom 冒烟回归；`document.documentElement.scrollWidth <= innerWidth` 判定无横向溢出，扫描全部文本节点判定最小字号。

- [x] 375 / 768 / 1024 / 1440 均无横向滚动与内容裁切（1280 亦通过；375 下顶栏 145px，输入抽屉与批量弹窗无溢出）
- [x] 输入 / 按钮 / 弹窗激活态、禁用态、错误态齐全
- [x] 键盘 Tab 顺序 = 视觉顺序；Esc 关弹窗；焦点可见
- [x] 开启「减弱动态效果」后界面正常
- [x] 生词黄 / 红高亮、绿色选区在浅底上清晰且不被其他高亮覆盖
- [x] 未出现 < 12px 的文字（真实 Chrome 扫描 `smallFonts: []`）

## 10. v1.1.1 生词表与快速查询 AI（补充规范）

- 空状态类名隔离：全局 `.empty` 仅作用于 `#content>.empty`（文章空状态）；面板内的 `.vocab-ex.empty` / `.vocab-empty` 必须单独定样式，禁止再全局写 `.empty`，避免 padding 撑高列表行。
- 生词表行（桌面）：6 列 `minmax(190px,238px) 64px 1.1fr 1.05fr 116px 32px`，行内边距 `10px 16px`；首列放「词头 + 会看/会写标签 + 操作按钮（▶美 ▶英 查看原文 编辑）」，4 个按钮允许换行但默认一行；无例句行实测 73px、有例句行 90px（修复前 209px / 110px）；≤768px 折叠为单列卡片。
- 空例句按钮 `.ex-add`：虚线描边、12px、最小高度 24px，hover 用 `--accent` + `--accent-soft`；已有例句整块可点（`role="button"` + `title`），hover 用 `--accent-soft` + 1px 内描边表达「可编辑」。
- 行内编辑 `.vm-edit`：强调色 1px 边框 + `rgba(168,65,44,.14)` 3px 光环；下方 12px 灰色提示「Enter 保存 · Esc 取消（Shift+Enter 换行）」；译文必填、例句可清空。
- 快速查询 AI 区块 `.qk-ai`：与上方释义以 1px `--line` 分隔；标题「AI 大模型」用 `--accent-soft` 底 + `--accent` 字；释义 14px，用法 12px 灰色，例句列表编号圆点 16px（11px 数字）+ 英文 13px + 中文 12.5px 灰色，朗读按钮沿用发音绿 `--ok / --ok-bg / --ok-line`。
- 思考模式勾选框沿用 `.ac-checks` 网格；默认不勾选，提示文字里加粗「默认关闭」。

## 11. v1.1.2 卡片翻译源 tab 与本机 MCP 设置（补充规范）

### 查词 / 查句卡片内的翻译源 tab

- 位置：`#pop` 内 `.ol-box` 顶部，紧贴查询原文下方；结构 `.ol-srcs[role=tablist]` > `.ol-srcs-lab`（「翻译源」小字）+ `button.ol-src[data-olsrc][role=tab][aria-selected]`（MyMemory / 有道词典 / AI 大模型）。
- 外观：整条 tab 栏底槽 `--surface-3` + 1px `--line` 边框、圆角 9、内边距 3；每个 tab 高 26、圆角 7、12px/600；选中态 `.on` 白底 `--surface` + `--line` 边 + `--accent` 字 + `--sh-1`；未选中 `--muted`，hover 变 `--ink`。
- 状态点 `.dot` 6px 圆点：默认 `--line-2`、可用 `.ok` `--sel-line`、失败 `.bad` `--danger-line`；选中态失败用 `--danger`。
- 交互：点击只切换当前卡片所选源（不关闭卡片），按查询类型写入 `prefs.olSrcByKind={dict,sent}` 并同步 `prefs.transSrc`；卡片只渲染所选单个源的结果（`.ol-res`），不再同时铺开所有来源；失败时给出针对该源的说明，AI 未配置给「打开模型设置」按钮（`.ol-cfg`，强调色实底 28 高）。
- 尺寸：≤420px 隐藏 `.ol-srcs-lab`，tab 内边距 0 7px、字号 11.5px、高 25px；任何宽度下 tab 栏可换行（`flex-wrap:wrap`），不横向溢出。

### 本机 MCP 服务设置弹窗（`#mcpCfg`）

- 入口：AI 侧栏头部 `.ai-head-acts` 新增插头图标按钮 `#aiMcpBtn`（34×34，`.ai-ico`，与设置 / 新对话 / 关闭同组，位于 `#aiCfgBtn` 之前）；大模型设置弹窗底部 `#acMcp`（ghost 按钮「本机 MCP 服务…」，点击关闭 `#aiCfg` 并打开 `#mcpCfg`）；托盘右键「复制 MCP 配置（本机地址）」。
- 结构：复用 `.ac-box / .ac-head / .ac-body / .ac-foot`，宽度 `min(760px,100%)`（`.mc-box`）；正文自上而下：
  1. 状态横幅 `.mc-banner`（圆点 + 文字）：`.on` 绿色（运行中 · 监听地址 · 请求数 / 工具调用数 / 最近工具）、`.off` 红色（停用 / 未运行 / 原因）、默认中性（读取中）。地址用等宽字体 `.mc-url`。
  2. 开关组 `.mc-opts`：`--surface-2` 底 + 1px 边框、圆角 10；两个 `.ac-chk` 复选：「启用本机 MCP 服务」「允许局域网与 EasyTier / Tailscale 组网访问」，每项带 12px 灰字说明；不可用时整组 `.dim`（opacity .55 + 禁点）。
  3. 端口与 Token 两列 `.ac-grid`：端口 `input[type=number]`（1024–65535）；Token 只读输入 + 「显示 / 隐藏」+「复制」ghost 按钮（`.ac-inline`）。
  4. 访问地址列表 `.mc-urls`：每行 `.mc-url`（1px 边框、圆角 10、内边距 8 10、`flex-wrap:wrap`）= 类型药丸 `.mc-tag.local/.tailscale/.lan`（本机绿 / Tailscale 蓝 `#eef2ff/#3349a8` / 局域网·EasyTier 琥珀 `#fff5e2/#8a5410`）+ 等宽地址 `.mc-url-t`（可断行）+ 不可用提示 `.mc-url-warn`（红字「需先开启『组网访问』」）+ 右侧 `.mc-url-acts`（`.mc-mini` 高 28 的 ghost 按钮「复制地址」「复制 JSON」）。不可用行 `.off` 降透明。
  5. 工具清单 `.mc-tools`：2 列网格（≤600px 单列），`--surface-2` 底、圆角 10、最大高 170 可滚；每项 `.mc-tool` = 等宽工具名 `code` + 只读药丸 `.ro`（绿描边小字）+ 一行省略描述（完整描述在 `title`）。标题右侧 `.mc-sec-h` 显示「共 N 个 · 与本机 AI 助手同一套」。
  6. 说明文字 `.mc-note`（请求方式 / 请求头 / 防火墙 / 虚拟网络提示，行内 `code` 代码片）。
  7. 消息区 `.ac-msg`（成功 `.ok` 绿 / 失败 `.bad` 红）。
- 底部 `.ac-foot`：提示文字 + 「重新生成 Token」（确认对话框）·「关闭」· 主按钮「保存并应用」；保存中禁用按钮并显示「正在应用并重启监听…」。
- 窄屏：≤600px `.mc-tools` 改单列、`.mc-url-acts` 占满一行右对齐；375 实测无横向溢出（卡片宽 351px，地址可断行）。
- 非桌面版（浏览器打开）：横幅 `.off` 显示「仅在桌面版（安装版 / 便携版 exe）中可用」，开关组 `.dim`，所有按钮与输入禁用，地址列表为空，工具清单仍显示 20 个工具。

## 12. v1.1.3 日期复习增强 / Web 界面服务 / AI 意群词块（补充规范）

### 日期复习：遮罩模式与后续复习安排
- 模式切换 `.rv-mode` 分段控件：`遮英文`（看中文写英文）/ `遮中文`（看英文写中文）。遮挡时卡片里整块 `.rv-extras`（备注、原句例句、短语例句、翻译等）一并 `blur(7px)` 隐藏；点「看答案」临时显示，再点恢复遮挡。正文遮挡同样统一 `filter: blur(7px)`，保持可选中复制但不可读。
- 「后续复习安排」日历 `<details class="rv-cal">`（默认展开；`<summary class="rv-cal-sum">` 摘要「未来 14 天共 N 次复习（M 个单词）」，折叠状态保存在会话级变量 `rvCalOpen`，重渲染不丢）：
  - 内部 `.rv-cal-grid` 每天一格 `.rv-cal-d`：日期/相对日 `.rv-cal-h`、计数 `.rv-cal-n`（`N 个单词`，同日多轮次时加 `· 其中后续轮次 K`）、预览 `.rv-cal-p`（最多 10 个词头 chip `.rv-cal-w`，超出显示 `.rv-cal-more`「+N」）；空日 `.zero` 显示「这天没有安排复习」。
  - 统计口径：未来一天按「所有未完成轮次（`r.st!=="done" && r.due>t`）」收集 `{v,node:r,later:r!==cur}`；同一天同一词多次出现合并计数、只算 1 个单词；当天/逾期按 `curNode(v)` 归入今天。
  - 点击某天 → 进入该日清单（该行 `.rv-cal-d.on` 高亮）：清单头 `.rv-day-h` 显示「N 个单词」及「含后续轮次 K 次」提示。
- 未来日视图：当前轮次卡片正常可作答；**后续轮次**卡片（`node!==curNode(v)`）加 `.rv-card.later[data-later="1"]`、虚线边框、标题行加 `.rv-laterb` 药丸「后续轮次」；输入 `.rv-in:disabled`、✓ 按钮 `.rv-btn.check:disabled`、改标按钮禁用（tooltip 说明需完成前置轮次）；点击改标有 toast 拦截不改数据；「看答案」仍可提前查看答案与遮挡内容。排序：当前轮次在前，后续轮次在后（易错优先、词头字典序）。
- 窄屏（375）：日历行与卡片均不横向溢出（`.rv-cal-d` 允许换行）。

### Web 界面设置区（`#webSec`，`#mcpCfg` 内 MCP 区之后）
- 结构：`.mc-sec` 容器 + 标题 `.mc-sec-t`（「Web 界面（浏览器打开 · 与桌面端界面和能力完全一致）」+ 状态内联 `.mc-sec-h` `#webBannerT`）；其后复用 MCP 区的 `.mc-opts#webOpts`（两个 `.ac-chk`：「启用 Web 界面服务」「允许局域网与 EasyTier / Tailscale 组网访问」）、`#webPort` 输入、地址列表 `#webUrls`、说明 `.mc-note`。
- 状态文案：`.on` 绿色「运行中 · 监听 0.0.0.0（所有网卡）:8791 · 已访问 N 次 · 数据同步 N 次 · 代理请求 N 次」；停用「已停用：浏览器访问会返回 403（web_disabled）…」；未运行显示原因。
- 地址行复用 `.mc-url`：类型药丸 `.mc-tag.local/.tailscale/.lan` + 等宽 URL `.mc-url-t` + `.mc-url-acts` 内 ghost 按钮「复制网址」与 `<a class="ghost-btn mc-mini" target="_blank">打开</a>`；未开启组网时远程地址 `.off` + 「需先开启『组网访问』」。
- 校验与联动：保存时一并校验 Web 端口（1024–65535，且不得等于当前 MCP 端口；错误显示在 `#mcMsg.bad` 并中止保存）；成功时 `#mcMsg.ok` 附带「Web 界面监听 host:port」。
- 非桌面版（浏览器打开静态页）：`#webBannerT` 显示「不可用：Web 界面服务仅在桌面版中可用」，`#webOpts.dim`、控件全部禁用、地址列表为空。

### AI 意群 / 词块（`ai-look-chunks`）
- 位置：查词卡片「AI 大模型」结果里，紧跟 `.ai-look-meta`（词性 / 音标 / 用法）之后、`AI 参考例句` 之前。
- 结构：`.ai-look-chunks` > 标题行 `.ai-look-exh`（「AI 意群 / 词块」+ 说明小字「以 <b>词头</b> 为核心的常用组合，整块背比单背单词更高效 · 点一下加入（会看 → 会写 → 移除）」+ 右侧一键按钮 `.chk-all`「＋ 全部加入（会看）」）+ `.chk-list` 内一组 `.ai-chunk[data-aiex-chunk]` 卡片。
- 每张 `.ai-chunk`：第一行 `.ai-chunk-t`（加粗词块 `<b>` + 灰色中文 `.ai-chunk-m`）；第二行 `.ai-chunk-ex`（斜体英文例句 `<i>` + 灰色中文译文 `<span>`，无例句不占位）；右/下方 `.chk-add` 小按钮，状态文案「＋ 加入」→「✓ 会看」→「✓ 会写」→（再次点击移除回「＋ 加入」）。
- 状态类：已加入且有会看标签 `.tg-rec`（黄边 + 淡黄底，按钮文字 `--tag-rec-ink`）、会写 `.tg-write`（红边 + 淡红底）；容器 hover 只改边框为 `--line-2`，不位移。
- 一键全部加入：`[data-aiex-allchunk]` 点击把未存在的意群全部按 `kind:"phrase"`、`tag:"rec"`、`note:"AI 意群 · 词块"` 加入（已存在的跳过）；全部已加入后按钮文案变「✓ 意群已全部加入」并 `disabled`；部分加入后文案变「＋ 全部加入（会看 · 还剩 N）」。
- 文案层级：注释 `note:"AI 意群 · 词块"`，toast「已加入「会看」（黄色高亮）· 意群」/「已加入 N 个意群 / 词块到「会看」…」；例句与该意群一起存入 `ctxEn` / `ctxZh`。

## 13. v1.1.4 多免费翻译源 / 限流快捷切换 / MyMemory 邮箱（补充规范）

### 卡片内「翻译源」tab 扩展
- 数据源共 6 个：`mymemory`（MyMemory）、`youdao`（有道词典）、`ai`（AI 大模型）、`bili`（B站 Index-Translate，`desktop:1`）、`freedict`（维基词典 `foreign:1`）、`google`（Google 网页端点 `foreign:1`）。
- `.ol-srcs` 沿用 `flex-wrap:wrap`，375 窄屏自动换两行；tab 按 `olSrcUsable(id,kind)` 过滤（能力 `dict`/`sent` + `desktop` + `aiReady`），每条带 hover `title` 说明适用场景与网络要求。
- 自动回退不碰 `desktop` / `foreign` 源；`curTransSrc()` 在纯网页版忽略 `desktop` 源；非 AI 源的 `res.pos` 也在 `.ol-mean` 前以 `.ai-pos` 药丸展示。

### 限流失败与一键切换
- `.ol-alts`（`<div class="ol-alts">`）：仅在 `rate` / `quota` 时渲染，按钮复用 `.ol-cfg`，蓝字描边、hover 反白；顺序 `OL_ALT_ORDER=["youdao","bili","ai","mymemory","freedict","google"]`，最多 4 个，按当前 `kind` 与桌面环境过滤。
- 失败原因 `.ol-st.fail` 文案包含真实原因、HTTP 429 与剩余冷却秒数；同时保留本地离线释义与所在句译文。

### 模型设置弹窗的 MyMemory 邮箱
- `#aiCfg` 自定义系统提示词之后新增 `.ac-row`：`#acMmEmail`（`type=email`，占位 `you@example.com`）+ `.ac-hint` 说明匿名 5000 → 填邮箱 50000 字符/天、仅作为 `de` 参数发送。
- `openAiCfg` 回填 `prefs.mmEmail`；`aiCfgFromUi` 做格式校验（失败写 `#acMsg.bad` 并中止保存），保存至 `prefs.mmEmail`；`olMmEmail()` 在 MyMemory URL 后追加 `&de=`。

## 14. v1.1.5 配置防丢失 / 文章备注 / 历史重命名 / 布局联动（补充规范）

### 配置防丢失
- `aiCfgState` 启动三级兜底：`localStorage[art_ai_cfg_v1]` → IndexedDB `kv.art_ai_cfg_v1` → 独立备份 `art_ai_cfg_backup_v1`；只在读到有效内容（含非空 apiKey / baseUrl）时回写 `localStorage` 与备份。
- `saveAiCfg()` 双写 `localStorage` + IndexedDB + 备份键；`webSetKv()` 拒绝远程空值覆盖桌面有效配置。

### 左侧边框输入栏开关与文章备注栏
- `#inputRail` 常驻窗口最左侧（`position:fixed;left:0;top:50%`，竖排文字「收起输入 / 展开输入」+ 箭头伪元素），宽约 26px；展开态给 `#main>aside:first-child` 加 `padding-left:22px` 避让；窄屏隐藏改用顶栏 `#toggleInput`。
- `#notePanel` 为 `#main` 第三列（`--w-note:268px`），`body.note-open` 显示；独立 flex 滚动区 `#noteText`，不随 `#content` 滚动。输入防抖写 `art.note` 并调用 `saveArt()`；`syncNotePanel(true)` 在文章切换 / 解析时强制刷新 textarea（即使仍聚焦）。
- `body.ai-open #app{padding-right:var(--w-ai)}`（≥721px）把主界面挤出位置；`syncLayoutAutoCollapse()` 在「AI 助手 + 文章备注」双开时自动收起左侧输入栏，关闭任一时恢复（用户手动展开则不再自动收）。

### 日期复习与历史管理
- 全局三模式按钮在 `#vocabTools` 内的 `#rvTopModes`（与 `#vpSeg`「全部 / 会看 / 会写」同一冻结行），`syncTopRvModes()` 同步高亮；每个日期块内 `.rv-day-modes` 保留按日期独立三模式。
- `.rv-maskable.blur` 不再可点击；显隐唯一入口是 `[data-act="peek"]`（「看答案」↔「隐藏答案」+ `.answer-on` + `aria-pressed`）。
- 历史管理浮层每行新增 `.hp-ren`（铅笔）与 `.hp-edit` 行内编辑（`.hp-ren-input` / `.hp-ren-ok` / `.hp-ren-cancel`）；`renameHistory()` 更新历史、当前文章、KV_ART、标题与备注栏标题，留空恢复 `makeArtTitle(src)`。


## 15. v1.1.6 临时翻译模式 / 弹窗左右目录 / 意群质量与会写

### 临时翻译模式（不保存文章）
- 顶栏 `#tempModeBtn` 开关 `body.temp-mode`；`#main` 在临时模式变为「左侧原文 → 中间 `#langBar`（源语言自动识别 / 目标语言 / 引擎 / 翻译按钮）→ 右侧译文」三栏，隐藏 `#notePanel`、`#noteToggle`、`#histWrap`；400 宽度以下语言栏移到译文上方。
- 不写入 `KV_ART` / `KV_HIST` / 备注；`saveArt()` / `saveArtNow()` 在临时模式直接跳过，`setTempMode(false)` 重新 `loadArticle()` 恢复原文章并清理临时文章在生词里的 aid/uid。
- 微软免费翻译：`tempMsTranslate()` 调用 `edge.microsoft.com/translate/translatetext?from=&to=<code>&isEnterpriseClient=false`，body 必须为 JSON 字符串数组；CORS 直连失败时经 `window.artDesktop.postJson` 代理兜底（白名单含 `edge.microsoft.com`，主进程对该域名使用浏览器 UA）。AI 引擎走 `aiReq()` 分块翻译。
- 源语言识别 `tempDetectLang()`（脚本 + 拉丁特征词打分）与 `tempDetectLang` 结果联动目标语言；手动选目标语言后不再自动覆盖。

### 弹出卡片：顶部译文 / 模型切换 + 左目录 / 右详情
- `.pop-top` 固定在 `.pop-main` 之上：`[data-oltabs]` 收纳 `olSrcTabsHtml()` 的模型 / 翻译源 tab，`[data-senttop]` 或 `[data-ol]` 容纳整句翻译与已生成译文；`olFill()` 优先渲染到 `[data-oltabs]`。
- `.pop-main` 左右两栏：`.pop-toc`（宽 68px，`[data-tocnav]`）由 `popBuildToc()` 按 `.pbody [data-toc]` 自动生成；点击 `body.scrollTo` 定位并切换 `.on`，滚动时同步高亮。`.pbody` 设 `position:relative`，右侧详情保留全部旧类名与事件。
- 弹窗宽度：普通 468px、`.wide` 660px；520 以下 `.pop-toc` 收窄至 56px，弹窗不横向溢出。

### 意群 / 词块质量与「会看 / 会写」
- `_patch/aiBlock.js`：`AI_BASIC_WORDS` 基础词表 + `AI_GENERIC_CHUNKS` 普通组合表 + `aiChunkQualityOk()` / `aiInsightClean()`；要求中文释义、多词、含实义词，精读条目必须真实出现在原句且无 sth/sb 占位符；collocations/phrases ≤3、proverbs ≤2、grammar ≤3。`aiLookupParse()` 与 `aiInsight()` / `aiInsightRender()` 均应用过滤。
- 意群卡片每条两个 `.chk-add` 按钮（`data-chk-tag="rec|write"`）：未加入时分别「＋ 会看 / ＋ 会写」，已加入时显示「✓」或「改为…」，再次点击当前分类移出；批量按钮 `data-aiex-allchunk="rec|write"` 对应「全部加入（会看）/（全部加入（会写））」。整卡点击仍保留 会看→会写→移除 循环。
- 翻译源列表移除 B站 Index-Translate 与 Google 翻译；仅保留 MyMemory / 有道词典 / AI 大模型 / 维基词典（实验性默认关闭）。

## 16. v1.1.6 快速复习模式（卡片式）

- 入口：`#quickRevBtn`（生词积累 .vocab-tools）与日期复习 `.rv-day-h [data-rvquick]`；调用 `openQuickRev(scope)`（today / overdue / YYYY-MM-DD，只取当前 `curNode` 轮次并遵循会看 / 会写筛选）。
- 覆盖层 `#quickRev`（z-index 66）内 `.qr-box`：顶部进度 / 计数、`#qrStage` 卡片、底部 `#qrNote` + `#qrPeek`（「忘记了」）+ `#qrSubmit`（校验 / 下一步 / 下一个）。
- 卡片模型：`qrDeck` 为可增长的队列，`qrIdx` 指向当前；每张卡阶段由 `qrPhasesFor(v)` 生成（有中文释义时为 `en2zh → zh2en`）。输入事件自动识别正确 (`qrIsCorrect`)；Enter / 校验按钮按 `qrCheck()` 处理。
- 答错 / 忘记了：`qrOnWrong()` 首次调用 `gradeNode(v,node,false,false)`，并 `qrDeck.push({v,node,isRetry:true})` 排到队尾；`qrErrSet` 保证同一张卡多次答错不再调用 `gradeNode`、不增加 `qrStats.bad`。重来通过递增 `qrStats.retryOk`，不改排期。
- 正确答案卡 `.qr-reveal`：`.qr-reveal-top`（正确答案英文 + 中文）→ `.qr-reveal-pos`（词性）→ `.qr-reveal-say`（`data-qr-say="us|uk"`，`data-qr-word` 固定为英文 `v.head`，复用 `say()`）；展示答案后 `qrAfter = qrNextCard`、不设定时器，等「下一个（Enter）」或点击推进。
- 总结 `.qr-summary`：一次通过 `qrStats.ok`、易错 `qrStats.bad`（唯一计数）、重来通过 `qrStats.retryOk`；关闭时 `qrRefreshPanel()` 同步 `renderRev()` / `renderVocab()` / 原文高亮。

## 17. v1.1.7 日期复习移除后续复习安排

- 删除 `revCalHtml()`、`rvCalOpen`、`rvCalSave()` 及 `.rv-cal*` / `.rv-calbar` 样式与 `[data-rvcal-toggle]` / `toggle` 事件监听。
- 日期复习顶部只保留 `.rv-sum` + `.rv-dates` 日期条（今天 / 逾期 / 明天 / 后天 / 未来 14 天），点击 `[data-rvday]` 切换查看对应日期清单。

## 18. v1.1.8 复习人工判定 / 当场撤销易错 / 易错管理

- `checkAnswer()` 不再比对 `normAns` / `cnAnswerMatch`：只解锁遮挡（`revRevealMasks`）并调用 `showRevJudge()`；`[data-rvjudge]` 中按钮 `data-act="judge" data-judge="1|0"` 由用户确定达标 / 易错。`showRevUndo()` 在判错后给出「不需要加入易错（改为达标）」；`applyCardResult` 改为口头描述人工判定结果。
- 快速复习删除 `qrOnInput` / `qrIsCorrect` / `qrCnMatch` 自动识别；`qrCheck()` 调用 `qrAskJudge()` 渲染核对卡（你的答案 + 正确答案 + 词性 + 发音 + `data-qr-judge` 按钮）。`qrOnWrong()` 首次判错保存 `snap`（node 深拷贝 + v.err/doneAt/u）；`qrUndoError()` 还原快照、移除 push 的重来卡、统计回退并继续（非最后一步进下一步，最后一步 `gradeNode(true)` 通过）。
- 易错管理：`#errPane` + tab `[data-vtab="err"]` + `#vpErrN`；`isErrVocab` / `errVocabList` / `clearErrVocab` / `renderErrManage`。`clearErrVocab` 清 `v.err` 与全部 `r.err`、`tries=0`，当前轮若被顺延则 `due=learned+step.off`；支持逐个与 `[data-eact="clearall"]` 全部移出。
