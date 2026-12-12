# 路由页与看板 UI 规范（专题）

> 本文是 [AGENTS.md](../../AGENTS.md) 的专题延伸。改 `rack/DeviceRack`、`ProgramRail`、`Toast`、`SettingsPage`、舞台行与行内数值、组色带布局之前先读这里；每条 ⚠️ 都是踩过的坑。
> **最新口径在最上面**；2026-11-20 之前的小节按轮次倒序记录——交互被改写时旧小节就地作废，留着是为了不把删过的东西再拿回来。

---

## ⚠️ 2026-11-23：左栏单行、去掉诊断浮层与向导（现行）

- **左栏一行只留两件事**：程序名（窗口名优先，exe 仅在未路由且与名字不同时以 mono 小字跟在后面）与去处（主输出名；未路由时只在「不在默认设备上」时才写）。**PID、输出计数、送入计数、`+n` 全部删掉**——它们在舞台上各有完整表达。行高 40px，勾选框与行尾 ✕ 常驻（触屏没有 hover），行宽 320px。
- **诊断浮层已删**（`DiagnosticsSheet` + store 的 `diagnosticsOpen/diagnosticsPid` + 错误卡「为什么」+ 记录页「诊断」）。失败原因与后端原话仍在错误卡和记录里；后端 `diagnose_path` / `export_diagnosis` 命令保留备用，前端不再调用。
- **向导只剩升级的两问**：继承设置 + （旧版可能留下固定端点时）清理；**全新安装没有向导**，`start-run` 通知静默 ack，直接进舞台。「来自规则」仍是唯一保留的层词。
- **说明文字纪律再收紧**：列头 / 控件 / 芯片的 hover 解释句全部删除（`title` 只留「被截断内容的全文」与实测读数）；同步入口收成图标；`Ring`、`.engrave`、`.jack-lit` 随各自的最后调用点删除。空态只留一句状态词 + 失败原因与一个重试。

---

## ⚠️ 2026-11-22：路由规则分区与「来自规则」层词（现行）

- **规则 Block 在设置页 → 路由**，紧跟「已记忆的路由」之后：规则的语义就是记忆的泛化，读者心智同处，
  **不新增第六个 Rail 分区**（那要同时动 `SettingsSection` 类型、`SECTION_ICONS`、`SECTIONS`、`useSectionLabel`
  四处 + Icon 一枚，成本不成比例）。Block 内每条规则一行组（`RouteRuleRow`）：启用 `Switch` + 模式输入
  （dotted underline，Enter 落库 / Escape 弃稿还焦点——**延迟字段那套键位法，不是 Select 那套**）+
  「文字/正则」`SegmentedControl`（独立 `layoutId`）+ 行尾 ✕；设备是**芯片勾选**（选中带序号 = 路由顺序，
  首位即主输出；再点移出；离开的设备保留芯片并写 `deviceGone`）。全部字段改动即存，与载体下拉同一条纪律。
  - ⚠️ 每条规则的 `SegmentedControl` **必须带按规则 id 的独立 `layoutId`**——多条规则共用一个 id 会让滑动键
    飞到别的行去。零设备时一行状态词（`settings.ruleNoDevices`），`autoRemember` 关着时 Block 顶部一行状态词
    （`settings.rulesGateOff`）——两者都是状态词，不是引导句。
  - e2e 钩子：`data-rule-row={id}` / `data-rule-pattern` / `data-rule-device={id}` / `data-rule-delete` / `data-add-rule`。
- **「来自规则」层词在色带（`ProgramBand`）**，`rack.fromRule`，muted `text-xs`，跟在名字后面——层词是
  「值/状态来自哪一层」的合法说明文字，与份额的 `rack.layerRoute|layerDevice` 同一家。落位的证据：组头已是
  程序级事实的容纳处（feedsCount 先例），而"来自规则"描述整条路由的来源，不是某行输出的属性；
  **别把它塞进输出行的角色格**——那格是 Main/Copy/System 的。
  - ⚠️ 词的存废由**模型算**（`buildStageModel` 的 `fromRule`）：`ruleAppliedExes[exe]` 命中、规则还在、且
    路由列表仍与规则 `device_ids` 逐位相等。任何手动改动（插上/拔出/换主/停止）改变列表、删除规则丢掉条目，
    词自己消失——**不要**在各动作里手写"清层词"的调用点，那是第二份真相。

---

## ⚠️ 2026-11-21：延迟只有一个数，路由页与设置页共用一枚步进器（现行）

- **延迟是设备属性，不是路由属性**：`deviceDelays` 是唯一的一层（Rust 的 `config/delays.rs` 也只存
  `delays`）。路由页副本行与设置页「延迟补偿」行读写的是同一个值，**不存在"这条路由自己的覆盖"**。
  ⚠️ 按路由覆盖层（`routeDelays` / `set_route_delay` / `get_route_delays`）已整条删除：它让校准写进设备的值
  被一条静默的旧覆盖打败，页面上也永远有两个数字。旧 `device-delays.json` 里的 `overrides` 字段在加载时忽略
  （`DelayMap` 不再有该字段），不要再加回来。份额不受影响——音量仍可按路由覆盖（见下）。
- **一枚 `DelayStepper`，两种密度**（`ui/DelayStepper.tsx`）：`page` 是设置页原有的「− / 值 / +」三件套
  （24px `.plate` + `ms` 在框内）；`row` 是舞台副本行——24px 幽灵 ±（`.hit` 给 32px 命中区）、
  中间 48px 可键入字段、**行内不印 `ms`**（列头印「延迟 (ms)」/「Delay (ms)」）。两边同一个 `useDelayValue`，
  同一套 Enter 写入 / Escape 弃稿 / ↑↓ 步进 / Shift 十步。
  ⚠️ **± 在按下（pointerdown）时步进，不等 click**：24px 的目标紧挨着 48px 输入框，按下后手指/触控板
  移动几像素、松开时落在输入框里，click 就落到共同祖先上——表现就是「按了左键没反应」。按下即动作才是意图；
  随后的 pointer click（detail 1）必须忽略，否则会走两步；键盘/读屏的 click（detail 0）仍负责激活。
  也别把 `↑/↓` 偷偷改成 `←/→`：输入框里的左右键归光标。
  ⚠️ **别再退回拖拽读数**（旧 `ScrubReadout` 挂在延迟上）：拖拽是只有作者知道的手势，触屏和鼠标都不提示；
  这里要的是看得见的 −/+ 和一条点线。份额**继续**用 `ScrubReadout`（5% 一步，± 会点二十下，旧结论仍然成立）。
  ⚠️ 字段显示带符号的 `+140` / `−30`，解析走 `parseDelay`（U+2212、全角连字符、千分位逗号都归一）——
  显示什么就必须能原样写回去，否则「看着 −250、按回车却没动」。
- **延迟列宽 84 → 112px**，`ROUTE_GRID` 随之改；列头在控制组上方**居中**（不是右对齐——数字不在列右缘）。
- **份额下方的 3px gauge 已删**：设定值已经是一个数字，再画一条同义的条是重复；层语义仍由
  accent/灰 + 圆点 + `rack.layerRoute|layerDevice` 承担。别再给任何数值列加第二条"可视化"。
- **测试钩子**：延迟步进器带 `data-delay-step="down|up"`（按钮）与 `data-delay-ms`（宿主，当前值），外层仍是
  `data-row-value="delay"`（`title` = 实测）；e2e 用它们，别再用 `role="slider"` 找延迟（那是份额/主音量的形状）。
- **设置页的 `DelayRow` 不再印「N 条路由在覆盖」**（没有覆盖层了）：设备名 + 同一枚步进器，别的都不加；
  实测延迟仍是舞台副本行 `data-row-value="delay"` 的 `title`，不是设置页的一行字。

---

## ⚠️ 2026-11-20：一块舞台 + 分段色带 + 角色词表格（现行）

三轮走查把「一列程序卡」重排成**一张表**：整个路由页是一块 `.plate` 舞台，每个程序是舞台的一段。
交互模型（三动词、即插即用、动作二分、撤销快照）一个未动，变的仍是表达。

- **一块舞台，不是一列卡片**（38da032）：架子从「每程序一张 `.plate` 卡」变成**一块 `cc plate rounded-card` 舞台**，
  每个程序是里面的一段：**40px 色带**（`bg-bg-primary` + 图标 + 名字 + `groove-b` 收尾）+ 它的输出行。
  组之间没有第二条边框也没有 gap——**色带本身就是分隔**（换组 = 换底色 + 一条线）。
  别给组包第二张卡：那是「四个圆角说『另一件事』」，而读者在读同一列数字。
- **色带是组头**（`ProgramBand`，路由组与预览组共用）：图标 16 + 名字（`text-sm font-medium`）；
  **选中组**（插头所指的那组）多两样——发声灯（`data-sounding-lamp`，`led-accent`）与**源增益**
  （`ScrubReadout`，每程序唯一的又一杠杆）；送入数 > 0 时色带右端写 `feeds n`。
  ⚠️ 「源增益住在选中条上」的旧口径作废——它现在住在色带上。
- **角色词表格化**（b6aa1eb）：`ROUTE_GRID` 五列 `64px 角色 / 1fr 输出 / 84px 延迟 / 88px 份额 / 64px 动作`
  （`rack/grid.ts`，列头、路由行、预览行三方共用——数值对齐是承诺）。
  ⚠️ 2026-11-21 起延迟列是 **112px** 且装步进器（列头带单位、居中），见上一节。第一列是**角色词**
  （Main / Copy / System，muted `text-xs`）——不再是插孔座、不再是彩色点、不再是「Main」mono 徽章；
  「为什么这一行的方块不一样」这个问题再也没有人问。**行尾动作列**：副本行 ⇄（`data-make-main`，换主输出）
  + ✕（`data-unplug`）；主输出行只有 ✕；**单输出路由的 ✕ 是 `ConfirmButton`**（先问，它是整条路由唯一的出口）。
  ⚠️ 「换主输出在副本行首的开座上」的旧口径作废——⇄ 现在在行尾。
- **列头印在地上**：Role / Output / Delay / Volume 一行 sticky 列头（`sticky top-0 z-10`），
  **必须 `bg-bg-primary`**——`bg-primary` 不是有效类，透明列头会把滑过去的行漏出来。
  只在有路由组时渲染（纯预览的舞台没有数字，不需要图例）；`rack.noDevices` 判的是整机（含载体占用的情况），
  不是列表空。
- **加输出芯片在组内**（`OutputAddRow`）：选中组的最后一行是 `Add an output` + 每台可插设备一枚芯片
  （`.plate rounded-ctl` + `PlugJack`，`data-device-card` 从此只在芯片上）。**托盘芯片货架与选中卡的
  picker 菜单都已删**（`AddOutput` 已删，别复活）：一个独立块让读者自己算「这些芯片会落在谁身上」，
  一个菜单则把动作藏进一层。⚠️ 芯片**只排除选中程序路由里已有的设备**——「已经在」只有路由说了算。
  **未路由程序被听到的那台不算**：`heardDevices` 是读数不是去处（Windows 在替它放音，插上去正是
  `plugDevice` 那条「点一下 = 把它钉在这里」的语义）；把它当成已有目标曾把整排芯片过滤光——音频服务把
  一个程序列在两个端点上时（放音的那台 + 旁边一条残留会话），这个程序在舞台上就**无路可插**（没有路由、
  没有芯片、没有可点的东西）。芯片只出现在 `selectedPids[0]` 的那组（`subjectKey`），其余组全是只读。
- **预览组**（abacca7）：选中的未路由程序不是空缺——Windows 已经在某个地方放它——所以它以
  **角色 System** 站在同一张表上：色带 + 一行（System + 它此刻在的输出设备名，`heardDevices` 优先、
  系统默认兜底、都没有才写 `rack.systemDefault`），**整行没有控件**（没有数字、没有 ✕、没有 ⇄——
  那些属于还不存在的路由）；下面的芯片才是「可以去的别处」。页面顺序固定为**舞台 → Program inputs**；
  「Pick a programme」只在既无可显示对象又无选择时出现。
- **选中条只说组说不了的事**：单选由它的组命名（色带 + 源增益都在组上），`SelectionStrip` 只在
  **多选**（或选中的会话已消失）时出现：一句 `selectedMany` + 清空按钮。⚠️ 它不再带源增益、
  不再带「全部回默认」——「全部回默认」在**左栏底部**（`routedCount > 0` 时一条 h-12 带子上的
  `ConfirmButton`，`stopAllRail` 按 role+name 定位）。⚠️ 架根仍有一枚常驻 sr-only `role="status"`
  报选中（跨选择变化持久，live region 才播报得出）。
- **左栏**：搜索是**一条 hairline 行**（f0c0d61：无输入框、无凹坑——下边线说「type here」，
  聚焦升 accent），`/` 全局聚焦（带 kbd 提示，editable target 让路），过滤支持 **PID**
  （记录行印着 PID，就要能按它搜；`useDeferredValue` 键入先落地）。记录行（42732b9）=
  主输出名 + 「+n」+ mono micro **PID 在截断域之外**（名字先裁、分隔符不陪葬）；未路由行只在
  「非默认」时写设备名（GitHub #2 口径）；送入数照写。**Ring 是行尾状态列**（12px，tone 随有无路由），
  **停止槽位固定**（h-6 w-6 常驻占位，无路由时空着——列不因一行拿到路由而左右移）。
  行首勾选框（`order-first`）视觉行首、名字按钮仍是 DOM 第一个（`appRow` 靠它）。
- **设置页没有返回按钮**（bc56783）：它是标题栏里的一个位置，离开 = 点别的位置；`Escape` 仍离开
  （App 的 `backTo` 记着来时的视图，不回到写死的页面）。Rail 190px：五个分区 + 版本号，
  选中分区是**静默中性填充**（`bg-surface-hover`——accent 不花在「你在这里」）、**无滑动 pane**、
  行 `whileTap` 下压。内容区 `max-w-[640px]` 居中，h1 随行一起入场（只入场，无 `mode="wait"`）。
- **主题切换交叉过渡**（38c2eb8）：`useTheme` 挂 `theme-fade`，全窗口颜色 260ms 交叉
  （见 [theme.md](./theme.md)）；reduced-motion 跳过。
- **滑动键的分层**（c2ed793）：`layoutId` 的实底键在被选中按钮**内部**滑行（TitleBar 导航、
  SegmentedControl），⚠️ **未选中项 `z-20`、选中项 `z-10`**——否则白底在滑行路上压过相邻标签的字。
  左栏选择面板是反的（subject 行 `z-0`、其余 `z-10`）：那里的 pane 在最底层滑。
- **窗口 1120×720**（5d32bc9）：默认 **1120×720**、最小 **880×600**（`tauri.conf.json` 唯一来源，
  `layout.spec.ts` 直接读它，截图脚本 `e2e/screenshots.spec.ts` 用同一尺寸 @2x）。
  别再改回 1280×820：那个尺寸下两三个程序也填不满，页面底部一直空着。
- **e2e 钩子表变更**：

  | 钩子 | 现在落在哪 |
  | --- | --- |
  | `data-program-card={exe}` | 舞台上的一个路由组 |
  | `data-program-preview={exe}` | 选中的未路由程序的预览组（新） |
  | `data-device-card={id}` | **只**是组内加输出行的芯片 |
  | `data-add-output` | 选中组内的加输出行 |
  | `data-pair` / `data-row-value` / `data-make-main` / `data-unplug` / `data-plug` / `data-feed-*` | 原样 |
  | `data-sounding-lamp` | 选中组色带上的发声灯 |

---

## ⚠️ 2026-11-15（第五轮）：critique 修复——诚实度、钢青蓝落地、送入动线（已被 2026-11-20 轮覆盖的部分见上）

评估（impeccable critique，31/40）定的五条修复一次落地；交互模型与三动词一个未动。

- **单设备路由的停止按钮可见**：`ProgramCard` 单设备分支的 `ConfirmButton` 此前没传 `icon`——行尾渲染 24px 空圆按钮（整条路由唯一的撤销出口不可见）。现在穿与左栏 ✕ 同形的字形；两段确认语义不变（拔唯一一台 = 整条停，依旧先问）。
- **无载体送入不再假成功**：`Toast` 的 feed 分支按 `feedCarrier` 分叉——无载体时发 `toast.feededNoCarrier` / `feededManyNoCarrier`（「已记下规则；还没接通——去设置」），不再用进行时成功句；`FeedTargets` 卡头下常驻一枚无载体提示行（warn LED + `rack.feedNoCarrierNotice` + 「去设置」跳 `setView('settings')`）。英文 `rack.feedState.no-carrier` 由 "No carrier" 改 "Not connected"（去行话）；`feeds.spec` 的文本钉同步。
- **钢青蓝落地（角色色三枚全部画出来了）**：make-main 座（副本行首）静息 `border-type-mirror/50 text-type-mirror`，hover/focus 仍 accent——「交互语义只归 accent」的红线不动，座边与 ⇄ 画的是副本的**身份**。`Ring` 的 `copy` 音保留为通用 API（暂无调用点）。
- **覆盖值有形状记号**（2026-11-21 起只对份额——延迟没有覆盖层）：延迟/份额被路由覆盖时数值旁挂一枚 accent 星标（`OverrideMark`，aria-hidden）——层语义不再只靠色相（检测器证据：色相曾是唯一可见区分）；层词同时拼进 `ScrubReadout` 的 `label`（无障碍名），title 照旧。份额 gauge 未填充轨 0.18 → 0.30（旧值在卡底上几乎不可见）。
- **送入动线**：`FeedTargets` 整卡提到托盘**之前**（送入是旗舰动词；本节「架尾」旧口径就此改写）；送入插孔静息字形由「+」改为「→|」（arrow-into）——它是唯一指向**输入**的动词，与设备插座的「+」可区分；选中集非空时预亮 `border-type-feed/50 text-type-feed`（与托盘插孔的 accent 预亮同一礼遇）。托盘标题随选中切换：`rack.otherOutputs`（无选中 = 未占用硬件）/ `rack.otherOutputsSelected`（有选中 = 选中集尚未覆盖的输出，含被别人占用的）。
- **键盘/读屏**：左栏名字按钮挂 `aria-current`（subject 行）——选中 pane 是 aria-hidden 装饰，这里是选中态进无障碍树的门；`SelectionStrip` 三分支各带一枚常驻 sr-only `role="status"`（内容 = 当前选中句，跨分支持久才播报得出）；rail 第二行改 flex，PID 移出截断区（设备名截断时 PID 不再陪葬）。
- zh `rack.sourceGainHint` 的「会话语义音量」改「会话音量」。

## ⚠️ 2026-11-15（第四轮）：冷静的工具感——排版去机印、左栏行重排、看板封顶

交互模型与三动词一个没动；这一轮只动表达层，起因是用户口径：「界面不够专业，要专业易用」。

### 调色板：亮色「暖纸 → 冷纸」

- 亮色地台 `#f4f2ee` → `#f5f6f7`；文字、发丝线、阴影随之转中性冷灰。唯一事实来源仍是
  `index.css`，同步三处：`:root`、`index.html` 首帧内联、`AppearanceSection` 的 `THEME_PREVIEW`。
  **暗色一字未动**；accent 琥珀橙与三枚角色色不动——信号色是身份。

### 排版：engrave 收缩为「标识符印刷」

- **栏头、列头、组头、状态词不再是机印**（纪律详见 [theme.md](./theme.md) 的 `.engrave` 段）：
  组头（Apps / Other outputs / Program inputs / Source gain）改 `text-xs font-medium text-text-muted`
  句子式；列头（Device / Delay / Volume）同式，`en.json` 的 `colProgram/colDelay/colShare` 从
  全大写改回句子式大小写；状态词（feeding n、Feeding/Broken/No carrier、Already plugged、向导示意卡
  标签）改 `text-xs`。**别把大写 mono 标签请回来**——那是「仪器面板」味的来源，用户点名要去。
- 引导卡步骤号 01–03 与 MAIN 徽章**保持机印**——它们是记号，不是句子。

### 左栏行（`ProgramRail`） anatomy 重排

- 新 anatomy：**勾选框视觉行首**（`order-first`，静息全不透明——`well` 底不变，不再 `opacity-60`）；
  **Ring 灯移到行尾**（状态列语义，不再是「行首的假单选钮」；tone/live/title/`useLiveness` 闸门原样）；
  行高 56 → 52；第二行 meta 容器改 sans `text-xs text-text-muted`，exe 名与 PID 保留
  `font-mono tabular-nums`。
- ⚠️ **DOM 顺序不许动**：名字按钮仍是行内第一个 `<button>`——`appRow` 的 `.first()`
  （`e2e/fixtures.ts:98`，49 处 spec 全是 click）靠它命中「打开这个程序」而不是勾选框。
  勾选框的行首是**视觉位**（flex `order`），要改成 DOM 行首必须连同 fixtures 一起改。

### 看板封顶

- 架子滚动内容（列头 + 程序卡 + 托盘 + 送入卡）与选中条内容包 `mx-auto w-full max-w-[960px]`
  ——宽窗口不再把每行拉伸到整幅、数值不再飘到最远端。sticky 列头在普通 wrapper 内照常生效；
  `layout.spec` 的 rail 304 / rack ≥520 / 无横向溢出不受影响。

### 页头删除（本轮追加，用户指令）

- **路由页头整条删除**（`RoutingHeader` 组件与文件一并删除：h1「Routing」+ 计数副题 + 右侧动作）——
  标题栏的导航键已经说了「在这里」，其下再来一条大标题是同一句话说两遍。`PageHeader` 组件保留，
  只剩活动页在用（All|Failures 段落选择 + Diagnose + Copy，那是功能行不是页头）。
- **「全部回默认」落到选中条右端**（`SelectionStrip` 三分支各挂一枚，`routedCount > 0` 才显示）：
  页头没了之后，路由域唯一的常驻条就是架子顶部这条；页头第三轮的迁移理由（它作用于路由、不属于程序清单）
  依旧成立——架子正是路由面，选中条是它的头。⚠️ 三分支**都要**渲染：`routing.spec` 的 stop-all 一条
  在 `landRoute`（选中态）之后即期待可见；`stopAllRail` 按 role+name 全局定位，位置无关。
- 左栏头部 h-11 → h-12：与选中条同高，两列从标题栏下开始的第一条发丝线对齐。
- `header.routingCount` / `header.routingIdle` 两枚键随页头删除（两语言同步删，对称测试仍绿）。

### 其余页面的顺手修正

- `ScrubReadout` 的可编辑提示线 1px 实线 → **1px 点线**（读作「可编辑值」而非超链接）；
  常驻不撤（非 hover-only 的既定决定不变），hover/focus 仍升 accent。
- 记录页 success 行文字中性化（`text-text-secondary`，绿只留给灯珠），error 行保持红。
- `DelayRow` 的 `border-line` → `groove-b`，与 Row/Block 同一条发丝线。

---

## ⚠️ 2026-11-15（第三轮）：程序主视角——架子按程序分组 + 页面头体系（交互基线，表达层已被 11-20 轮重排）

全应用大改的三件事一次落定：**外壳与页面头**、**字阶上调**、**路由页分组轴反转**。前两件不动模型；第三件把本文最重的红线改写。

### 分组轴反转：程序卡（B）

- **新口径**：**程序卡是路由的唯一编辑面**。一张卡 = 一个被路由的程序；卡头 = 程序（图标 + 名字 + feeding n；gone 的程序以 PID 落款），卡内行 = 它的设备，**主位在前**。行内结构（角色座 / 设备名列 / 延迟 / 份额 + meter / 拔出）与三动词、`data-pair="{device.id}:{exe}"`、`data-row-value`、`data-make-main`、`data-unplug` **全部原样**——变的只是行按谁归档。
- 「路由只由设备架表达」的旧红线就此**改写而非放松**：设备卡不再存在。旧红线防的是“同一批设备讲两遍”；现在每根线仍只画一遍，只是按程序归档。列头由 PROGRAM 改印 DEVICE（`rack.colProgram`）。
- **排序**：选中程序的卡最前（`isSubject`），其余按枚举稳定序。
- **托盘语义（跟手）**：无选中 = 未被占用的硬件；有选中 = **选中集尚未覆盖的输出**——包括被别的程序占用的（两个程序共享一台设备就是这么接的）。选中集全覆盖的设备不出 chip。chip 是唯一常驻插孔；`data-device-card` 从此只在 chip 上。
- **添加输出 picker**：选中程序卡尾一行「Add an output」（`data-add-output`），**只在 `isSubject` 卡出现**——动作二分保持：菜单行调 `plugDevice`，仍作用于**选中集**；菜单行对「选中集全覆盖」的设备显示 `rack.plugConnected` 并禁用。焦点规矩照旧：开→焦点进首行，Escape 还给触发钮，外部按下不还。`PlugJack` 简化回两态（✓ 态移进 picker 行）。
- **行内 sr-only exe**：每行带一个隐形 exe——读屏走进行里仍能听到这对（设备，程序）的两端；pairRow fixture 因此改为「按程序卡定位 + 行内设备名过滤」，40+ 调用点零改。

### 外壳与页面头（A）

- 导航三键从右上移到**左上**（品牌之后），键内加 13px 图标；`data-view` / `aria-current` 原样。窗口键留在右上（`ml-auto`）。**不建左导航栏**——2026-11-07 删过的“两根竖栏”不许回来。
- `PageHeader`（新组件）：h1（`text-lg`）+ 计数副题 + 右侧动作。路由页头副题**只写计数**（`header.routingCount`「n programmes on m devices」），永不列名单——副题一旦点名行就成了第二份路由摘要；「全部回默认」ConfirmButton 从左栏头部迁来（`stopAllRail` 助手按 role+name 定位，不受影响）。
- 活动页头 = All|Failures `SegmentedControl`（`layoutId="log-filter"`）+ Diagnose + Copy；日志行升级：时间戳 mono 右对齐定宽列、消息 `text-sm` sans、行高加大；空态给图标锚。日志容器仍 `tabIndex={0}`、仍无 live region。
- **空态引导卡**：`routedPids` 为空时三步卡（`rack.guideTitle/guideStep1-3`）替代孤立列头；列头只在有程序卡时渲染。

### 字阶与图形（C）

- `xs 12→13`、`sm 13→14`、`base 14→15`、`lg 20→24`；`micro 10` 不动（改的是 `tailwind.config.ts` 令牌，不是调用点）。
- `DeviceGlyph`（`lib/deviceIcon.tsx`）：按设备名启发式给硬件一枚 14px glyph（耳机/音箱/显示器/同轴/通用），托盘 chip、程序卡行、设置页 DelayRow 三处共用。
- 份额行加 3px meter（设定值可视化，不是电平表；颜色随层：橙 = 路由覆盖、灰 = 设备层）。延迟是带符号值，不画。**⚠️ 2026-11-21 已删：设定值已经是一个数字，第二条同义的条是重复。**

### e2e 钩子表变更

| 钩子 | 现在落在哪 |
| --- | --- |
| `data-program-card={exe}` | 一张程序卡（新） |
| `data-device-card={id}` | **只**是托盘 chip |
| `data-add-output` | 选中程序卡尾的添加输出行 |
| `data-pair` / `data-row-value` / `data-make-main` / `data-unplug` / `data-plug` / `data-feed-*` | 原样 |

向导的 `BoardSketch` 与 `wizard.boardBody/boardPoint1` 同步改为程序卡叙事。

---

## ⚠️ 2026-11-15（第二轮）：表达层补课——看得见的多选、可发现的换主输出、送入的撤销卡

交互模型一个没动（三个动词、即插即用、单槽撤销快照）；这一轮把上一轮留在 title / aria 里的语义搬回明面：

- **选中状态可见**：左栏勾选框静息 `opacity-30` → **`opacity-60`**（旧值曾被写成"常驻"，但 30% 在墨底上等于没有）；
  批量加入的行 wash `bg-accent/[0.07]` → **`[0.14]`**（仍低于 subject 的实底 pane）。选中条多选分支句尾有一枚
  **「清空选择」**按钮（新 store 动作 `clearSelection`）——批量需要一枚一次全撤的门。
- **空选中不再是一块死区**：选中条空分支升级为 `text-text-secondary` + 一枚 accent 左向箭头（静态路标，不是循环）；
  `PlugJack` 禁用时 `title` 换 `rack.plugIdle`——禁用的原因对鼠标用户可见。
- **换主输出的座有了动词的脸**：副本行开座里 6px 灰点换成 **11px ⇄ 交换箭头**（currentColor，hover/focus 升 accent），
  并补上 focus ring。`data-make-main` / title / aria 原样。
- **插孔会报告「已连接」**：选中集**全部**已插在本设备时，`+` 变 **✓**（`rack.plugConnected`），仍可点击——点击是 no-op，
  store 写一条 `log.plugNoop`（`patch.ts` 的静默 return 退役）。
- **送入有了撤销卡**（推翻 state.md 的旧决定）：`addFeedsToTarget` 把一次手势成功落地的全部线缆收进一枚
  `offer: 'feed'` 快照（`UndoSnapshot.feed`），Undo 走 `removeFeed` 整批放下；线上的 ✕ 立即断开并丢弃 standing 快照。
  `Toast` 的句子映射加了 feed 分支（`toast.feeded` / `toast.feededMany`）。
- **左栏第二行写设备名**：已路由行 `out ×{{n}}` → 设备名（route 顺序主位在前，最多 2 个，更多 `+n`；名字查不到逐个跳过，
  全查不到回退 `outputsCount`）。`feeding n` 与 PID 后缀**保留**（PID 常驻是文档化决定，见 [state.md](./state.md)）。
  e2e 的 `out ×1` 钉已改为设备名钉。
- **数值的层语义有了词**（2026-11-21 起只对 share——延迟没有路由层）：delay / share 的 ScrubReadout `hint` 前拼 `rack.layerRoute` / `rack.layerDevice`
  （色仍是编码，词是解释）；DELAY / VOLUME 列头、`SOURCE GAIN` 标签各挂一句 title。
- **ScrubReadout 的编辑提示线常驻**：`bg-text-muted/25` 静息、hover/focus 升 accent——hover-only 的 affordance
  对别的手不存在。
- **列头粘住**：架顶 PROGRAM / DELAY / VOLUME 行 `sticky top-0 z-10 bg-primary groove-b`——卡片从下面滑过时列头不走。
- **送入卡封顶**：候选列表 `max-h-[224px] overflow-y-auto`——卡片不再无限生长，把折叠线下的工作顶走
  （本轮走查的原话：第二主角被排成了脚注）。
- **`Ring` 接受可选 `title`**：左栏行首的环挂着 `rail.ringSounding` / `rail.ringSilent`——它长得像 radio 但它是灯，
  pointer 用户现在能被告知这一点。环的形状语言（正圆家族）不动。
- **导航键帽 24 → 28px**（`h-7`）。

---

## ⚠️ 2026-11-15：「Signal Ink」重制——架子从「一块大井」变成「墨面 + 卡片 + 托盘」（视觉已被 2026-11-20 轮与 theme.md 现稿覆盖）

交互模型与 [2026-11-14](#️-2026-11-14路由页换成设备架交互即插即用现行) 的三条动词完全一致；这一轮只重做表达：

- **架根不再是一块大 `.well`**：右栏就是墨色地台本身（`data-rack` 在普通 `div` 上），有配对的设备是
  **浮在地台上的 `.plate` 卡**（`rounded-card` 10px、卡头 `head-wash` 分区、`h-11` 卡带 + `h-12` 配对行）。
  层级靠明度分层，不靠把整个架子凹进去。
- **空设备收进「其他输出」托盘**（`rack.otherOutputs`）：不再各占一条 36px 带把路由内容挤出屏幕。
  托盘里每台空设备是**一枚胶囊 chip（h-9、`rounded-full`），同样带 `data-device-card={id}` 与 `data-plug`**——
  e2e 的 `deviceCard()` / `plugButton()` 定位对 chip 照样命中。插上的瞬间设备从 chip「晋升」为卡（普通 mount/unmount，
  没有过渡动画——落位闪光已经报告了这件事）；拔光则降回 chip。
- **插孔按钮抽出为 `rack/PlugJack`**：设备卡卡脚与托盘 chip 共用同一枚按钮（同一 aria、同一禁用逻辑），
  外加一条诚实状态：**选中集非空时插孔预亮**（border-accent/40）——那是所有被选程序正在等的动作。
- **列头只说一次**：PROGRAM / DELAY / VOLUME（`rack.colShare` 的英文值由 "SHARE" 改为 "VOLUME"——
  该列既装副本份额也装主输出行的程序音量）。**配对行内不再印 "PROGRAM VOLUME" 之类的 engrave 标签**；
  engrave 的用量纪律见 [theme.md](./theme.md)：一组说一次，不许每行重复。
- **主输出徽章**：routeLength > 1 时主配对行名字旁挂一枚 mono 微章「Main」（`rack.mainBadge`）——
  亮核插孔说给已经学会的眼睛，徽章说给其他所有人。
- **实测延迟上卡头**：`deviceLatencyMs` 有读数时卡带显示 `{ms}ms` 微字（mono muted，title 是完整句子）——
  诚实数据，不是装饰。
- **落位闪光**：新配对行一次性橙洗淡出（`DeviceCard` 的 `landed` state，0.9s，卸载）。它是 one-shot，
  不是循环；首帧 mount 不闪（`knownPids` ref 首过不报）。
- **grid 列宽** `[28px_1fr_92px_88px_52px]`，卡头、列头、配对行三方共用 `ROUTE_GRID`，数值对齐是承诺
  （右缘 `pr-1` 对齐，别让主输出行的 `col-span-2` 单独走 pr-3）。
- **SegmentedControl 换语言**：设置页的段落选择从「下划线 tab」改为**凹槽轨道 + 滑动键帽**（`.well` 轨 +
  `layoutId` 滑 `.plate` 键），与标题栏三枚视图键同一句话；radiogroup/`data-segment`/roving tabindex 原样。
- **浮层才有影子**：Toast 两张卡、Select 菜单、SyncAssistant 叠 `.float`
  （`--shadow-pop`）；版面内仍然无影。标题栏导航键帽与左栏选中 pane 叠 `shadow-card`。
- **选中条三态不变**（`data-selection-strip` 三分支都在），只是空/多选两句从 engrave 换成普通
  `text-xs`——句子不该用机器印刷体喊。
- **浅色主题是暖纸**：`#f4f2ee` 地台 + 白卡（旧的米灰 `#eae8e3` 退役）。README 两张截图
  （`CAPTURE_SCREENSHOTS=1`）已按新设计重拍。

---

## ⚠️ 2026-11-14：路由页换成「设备架」，交互即插即用（交互基线）

输出分配表与它的两段式（计划 → 生效）整体退役。现在的形状：

- **一条栏 + 一列设备卡**。`ProgramRail`（304 px）是程序清单：单击 = 单选（插孔动作只作用于它），行首勾选框 / Ctrl+点击 = 加入多选；行内第二行是轻量摘要（`out ×n` / `送入 m` / PID；未路由的行仍按 GitHub #2 口径点名它实际在响的设备）。右边是 `rack/DeviceRack`——**每台输出设备一张 `.plate` 卡，插着的程序一行一对**。导航三枚键（路由 / 记录 / 设置）；已路由胶囊已删（架子的总览就是它的答案），「现状」页已删。
- **三个动词，全部立即落地**（`slices/patch.ts`，共享 `applying` 单飞 + 撤销快照）：
  - **插上**（`data-plug`，每张卡脚上一枚）：作用于**选中集**——每个选中程序接到该设备尾部；程序本没有路由时也**追加**，主位留给它会话报出的那台（系统默认只是行上的兜底读数，不是主位；没有任何端点读数时仍以点的这台开路由），点在那台上则只是把它钉住。⚠️ 主位还要过一道延迟账：`orderSeat` 会把组里延迟值最小的那台（= 最慢的那台，只有它坐得住）换到第一位——主位是 Windows 直播、没有可加延迟的路，反向坐就会出现永远对不齐的一组。已插上的程序被跳过。这是唯一读选中集的动作。⚠️ 别把它改成「无路由则把主位让给点的这台」：主位是 Windows 直播、没有我们可延迟的分支，把正在响的那台挤到副本位，蓝牙那种硬件延迟就只能靠「让它早一点」补偿——软件只能加不能减，那台永远对不齐。
  - **拔出**（`data-unplug`，每条插孔对行尾）：只作用于那一对。拔掉程序最后一台 = 整条路由停止（ConfirmButton 两段确认；走 `stopRoute` 释放固定端点），撤销可整条放回。
  - **换主输出**（副本行首那枚**开着的插孔座** `data-make-main`）：重排路由让 Windows 直放那台；主输出的座是亮核（`.jack-lit`），不是按钮。
- **数值住在对行上**：主输出行 = 程序音量（`data-row-value="primary"`）；副本行 = 延迟 + 份额（`data-row-value="delay|share"`），**只在程序 ≥2 路输出时出现**。延迟是设备自己的数（`DelayStepper`，无层）；份额的字色仍是层（灰 = 设备层，accent = 路由覆盖，`ScrubReadout` 的 `neutral`）。实测延迟仍是副本行延迟的 `title` 读数。
- **选中条**（架顶）：无选中 = 引导句；单选 = 程序名 + `.led` + **源增益**（每程序唯一的又一杠杆）；多选 = 「n 个程序——插上动作作用于全部」。
- **程序输入组**（架尾）：候选目标程序一行一个（会话池 ∪ 窗口池，排除选中集），线（来源 + 三态词 + ✕）挂在行下；送入插孔作用于选中集，错误卡由 `beginErrorBatch` 合流。搜索框进窗口池，Escape 先清查询。
- **载体不是输出**：其播放侧不出现在任何设备卡上（store 在 `plugDevice` 里同样拒绝）——它只以「程序输入组」的形式存在。
- **每个动作一枚撤销卡**（`offer: plug | unplug | stop` 三种句子），8 秒、悬停停住、Escape 一起关——它取代了旧两段式的全部安全论证。
- 左栏行尾 ✕（停止并回默认）与表头「全部回默认」保留：它们是「整条归零」的快捷门，仍走两段确认。

**已不再成立**：`BOARD_W` 几何、连线、编号座调音、底部调音条、`BriefingPage`、`DiagnosticsPage`（整页）、`LevelsSection`、`OutputTable` 与 `applyRoute`、`RoutedCapsule`、`MiniToggle`、两段式的 `selectedDeviceIds` / `alreadyApplied` / `replacesGuess`。`alreadyApplied` 随两段式删除；`effectiveFallback` 一并删除（左栏的「跟随默认」直接读 `defaultDeviceId`）。

**文件位置**：`OutputTable.tsx`、`RoutedCapsule.tsx` 与 `components/routing/*`（PickerMenu / usePickers / useFeedCandidates / useFeedPlan / pickerKeys / shared）已从磁盘删除；新家是 `components/rack/*`（DeviceRack / DeviceCard / SelectionStrip / FeedTargets）。`useProgramRoutes` 仍在 `hooks/`。

**测试钩子**（`e2e/fixtures.ts` 全按这些定位，改名要两边一起改）：

| 钩子                              | 落在哪                                   |
| --------------------------------- | ---------------------------------------- |
| `data-rack`                       | 架根                                     |
| `data-selection-strip`            | 选中条                                   |
| `data-device-card={id}`           | 一张设备卡**或托盘里的一枚空设备 chip**   |
| `data-plug={id}`                  | `PlugJack` 渲染的插上按钮（卡脚与 chip 共用） |
| `data-pair="{id}:{exe}"`          | 一条插孔对行                             |
| `data-unplug={id}`                | 对行的拔出（最后一台是 ConfirmButton）   |
| `data-make-main={id}`             | 副本行首的开座（换主输出）               |
| `data-row-value="delay|share|primary"` | 对行里那个 `ScrubReadout` 的宿主    |
| `data-feed-target={exe}`          | 程序输入组的一行                         |
| `data-feed-plug={exe}` / `data-feed-cut={exe}` | 送入插孔 / 一条线的 ✕       |
| `data-select-toggle`              | 左栏行的多选勾选框                       |

> 以下为节点看板时期的记录，留着是为了不把删过的东西再拿回来。

---

路由页是一张**节点看板**：**左中是当前程序**（hub 卡），**右上是它的主设备**、**右下是它的复制设备与应用输入**——
去向被分成两块**虚线圆角矩形（panel）**，hub 的**出脚**到那一行的**入脚**之间那根线**就是**路由的这一段。
这一屏回答的是「**这个程序的声音正往哪儿去**」——线连着谁，声音就去哪儿，眼睛不必先读完一行列头。

视觉语言是**实底面板 + 1px 细线 + 同心圆**（`Ring`），外加一件新东西：**编号角标**（`.no`，01/02/03…）。
**编号就是路由顺序**——01 永远是主输出（由 Windows 直接播放的那台），之后是副本，再之后是送入的程序输入。
颜色长在角标与角色词上，**不在线上**：这是这一版从达芬奇调色页借来的那一条，也是它不乱的原因。

## 为什么是这个形状

历次改版各有各的复活风险，逐条写明，别把删过的东西再拿回来：

| 版本                                                               | 内容                                                                                                                                             | 现状                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ① 液态玻璃 + 同心圆舞台 + 胶囊节点                                 | `ConcentricRouter` / `DeviceAnnotation` / `OutputStatusBar` / `useFitScale` / `useDecorativeMotion`                                              | 已删                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ② 路由树                                                           | `RouteFlow` / `RouteSubject`                                                                                                                     | 已删，不要复活：同一批设备讲两遍，两遍的排序依据还不同                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ③ 扁平编辑器式 + 设备表格                                          | `DeviceTable`                                                                                                                                    | 已删：表格说得出路由由什么组成，说不出「流向」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ④ 节点画布（自由布局）                                             | `RouteCanvas` / `EdgeLayer` / `SourceNode` / `DeviceNode` / `RouteConfirmCapsule` / `lib/canvas.ts` / `--canvas-grid*`                           | 已删，**不要以"自由画布"的形式复活**：可拖摆的画布 = 可以被摆乱，还要平移缩放、ResizeObserver 与"动画期间钉住被测那一帧"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ⑤ 同心圆舞台（圆环 + 圆盘 + 辐条）                                 | `ConcentricStage.tsx`                                                                                                                            | **2.3.0 已删**：一个程序的去向只有一列时环形毫无用处，而"程序 → 程序"进来之后路由不再是一颗星，环形撑不住                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ⑥ 节点看板（当前）                                                 | `NodeStage.tsx` + `lib/stage.ts`                                                                                                                 | 是**固定布局**的节点图：位置由路由顺序算出来，没有拖动、没有平移缩放、没有画布管理——节点是系统的（程序、设备、程序输入都是枚举出来的），用户永远不需要"创建"任何东西                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ⑦ 去向分两块面板（2026-10-10）                                     | `Panel`（`nodeStage/Panel.tsx`）、`GROUP_X/GROUP_W/PANEL_BORDER`、`panelColumn`                                                                  | 在 ⑥ 之上只做了一件事：把右侧一列**按角色装进两个圆角矩形**——主设备一块、复制设备与送入一块。曾经用虚线表达「装了卡片的矩形不是卡片」（2026-10-10 ~ 2026-11-06）；2026-11-07 起改为**实线细边 + 沉底色**：分组的语义由「比行深一档的底色 + 标题行」承担，虚线从此一处都不许再有。两块面板合成**一列、在 hub 上居中**，所以线从 hub 出脚同时向上（主设备）和向下（其余）伸                                                                                                                                                                                                                                       |
| ⑨ 一句菜单问两件事、角色词回归标签、调音条换成 scrub（2026-10-24） | `stage.pickSwitch` / `stage.pickCopy`、`DeviceRow` 的 ⇄、`StripValue`（`ScrubReadout`）、`stage.singleNote`                                      | 「＋」菜单分两段——**改到这台播放**（`setPrimaryDevice`）与**同时输出到这台**（`appendDeviceTarget`）：同一个设备出现在两段里，所以每段有 `data-picker-section` 钩子；副本身份词回到纯标签，换主位是它旁边那枚 ⇄；去向行的名字打开这一行（主设备行开选择器、副本行开调音条），✕ 才是移出方案；调音条的三个数字是 `ScrubReadout`（拖 / 滚轮 / 方向键 / 键入），不再是 ± 两枚 16px 按钮；单设备路由在调音条那条带子上说明音量归 Windows——**角标仍然是 `span`**，这条规则没动                                                                                                                                       |
| ⑧ 主设备可换、复制面板半行收尾、调音条按需、现状成页（2026-10-11） | `setPrimaryDevice` / `appendDeviceTarget`、`peekBodyHeight`、`Inspector` 的按需挂载、`BriefingPage`                                              | 主设备行不再是死标签（点它弹出换主设备选择器）；「＋ 添加去向」**只追加副本**（不再替换预填的猜测）；复制面板装不下时**以半行收尾**并加一层背景渐隐；调音条只在点了某一行编号时存在（底部不再常驻 status bar）；「直说」从浮层变成**路由与活动记录之间的「现状」页**                                                                                                                                                                                                                                                                                                                                            |
| ⑩ 2.4.0 外壳分流（2026-11）                                        | `shell/Sidebar`、`HomePage`、`AuroraSky`、`DiagnosticsPage`、两层调音                                                                            | 2.4.0 的界面重构**没有动看板**：新外壳是侧栏六面 + 行星 home 面（选定过程的记录在 [roadmap.md](../roadmap.md) §7 的追记——Halo/Console/Ledger 都没按原样选，走查把答案带到了第四种）。看板保住 ⑥⑦⑧⑨ 的全部形状；这一版长在看板上的是**两层调音**（副本行的延迟/份额各带「路由/设备」层词，写的是路由覆盖层）与送入选择器里的「替换」说明                                                                                                                                                                                                                                                                         |
| ⑪ 工作台外壳（2026-11-07）                                         | `AuroraSky`（已删）、`.aar-sky` / 霜化 `.aar-glass`（已删）、`font-display` didone（已删）、`Halo`（已删）、`HomePage` / `UnderlineTabs`（已删） | aurora 外壳整体退役：行星天幕、奶玻璃霜化、didone 字标、hub 后的同心 Halo 一并删除，**都不要复活**。首页也在这轮删掉——**前门就是看板本身，别再建营销式落地页**（启动视图 `view: 'router'`，`WorkView` 里没有 `home`）。界面回到「实底 + 细线」的工作台语言（近中性黑 / 冷纸，见 [theme.md](./theme.md)），hub 后**只有导线**是线稿。看板几何随之重排（`BOARD_W` 700 / hub 200×88 / 面板 248 宽、行 56 高），面板改实线（见 ⑦）；**两段式落地、编号徽标、调音条、半行收尾 + 渐隐、`useBoardWires` 单一窗口这些机制一个都没动**。最小窗宽 1140 跟着看板宽度走（`tauri.conf.json`，`layout.spec.ts` 钉着这笔预算） |

⑥ 保留下来的旧资产：**`Ring` 同心圆**（卡片上的状态标记）、**点按生效**（计划/事实两段式）、
**调音条**（角色决定有哪些杠杆）、**流动虚线**（正在出声）。⑥ 新增的词汇只有两个：**编号**（顺序）与**琥珀色**（程序输入）。

## 计划与事实（`drawn` / `live`）

- `drawn = selectedDeviceIds` 是**计划**，`live = routedPids[pid]` 是**事实**。选中一个程序时，store 用事实（无路由时用系统默认设备）预填计划，
  所以刚选中时屏幕上出现的是现实；动过手之后出现的是待办的改动。
- ⚠️ **看板画的顺序就是 `selectedDeviceIds` 原序，也是落地时采用的顺序**（2026-10-11 起：延迟序强排已删）——
  计划顺序即主位，首位是用户指定的主输出，延迟值是副本的补偿、不反过来决定座位；预览不许说谎，而这里的预览与事实是同一份顺序。
  hub 的 `aria-label`（`stage.applyAria*`）与 `alreadyApplied`（`lib/stage.ts`，有单测）读的是同一份顺序。
- ⚠️ **hub 不许自称计划是事实**：待生效时它是一枚按钮（带「点按生效」胶囊与 accent 描边），
  已经是事实时它 `disabled`、退回一块普通面板——"你正在看着答案，不该再问你一遍"。
  程序自己的摘要**不在看板上常驻**：去向与送入数由 hub 卡自己带着（状态词 + `stage.feedCount`），
  全图的去向归「现状」页；调音条只在点了某一行编号时存在（见「编号与调音条」）。

## 看板几何（`lib/stage.ts`）

`BOARD_W(640)` / `BOARD_H(470)` / `HUB_W(190)` / `HUB_H(84)` / `HUB_X(160)` / `GROUP_X(398)` / `GROUP_W(212)` /
`GROUP_PAD(6)` / `GROUP_HEADER_H(24)` / `PANEL_BORDER(1)` / `ROW_X` / `ROW_W` / `ROW_H(52)` / `ROW_GAP(6)` /
`MINI_W(120)` / `MINI_H(52)` / `FEEDER_X(12)` / `PIN_D(11)` 是**唯一的**尺寸来源，由 `panelColumn()`、`panelBodyHeight()`、
`primaryPanelHeight()`、`rowContentY()`、`rowPortY()`、`rowInPort()`、`rowVisible()`、
`feederPitch()`、`feedersFitting()`、`feederColumn()`、`feederY()`、`hubOutPort()`、`hubInPort()`、`feederOutPort()`、
`nodePath()`、`orderLabel()`、`boardCentre()` 算出位置、线两端与角标的编号。
组件用 `style` 从这些常量取宽高与坐标，**不要**改成 Tailwind 的 `w-[…]`：尺寸在两处各写一份，线迟早会离开卡片。

⚠️ **尺寸唯一的度量是井的高度**：`BOARD_H` 只在第一帧（井还没报高度时）顶一下，此后板子**正好等于井的高度**
（`useElementHeight`，全项目唯一一处 ResizeObserver）。**舞台区永不滚动**（`overflow-y-hidden`）。
⚠️ **两块面板是列，不是两块独立的东西**：`panelColumn(height, rows)` 一次给出整列的四个数——
主设备面板固定一行高，复制面板取**内容**高度（空面板与一行高的面板一样高，免得第一台副本到场时整列跳一下），
整列**在 hub 的横线上居中**。这就是「排布平衡」的全部机制：线从 hub 的出脚同时向上（主设备）和向下（其余）走。
⚠️ **不要把它改成「复制面板吃掉剩余高度」**（2026-10-11 之前是这样）：那会让少设备时右下方空出一大块虚线框、
整列偏左上，看着不平衡。行装不下时**复制面板自己滚**（`overflow-y-auto`），板子仍然不长高。
⚠️ **装不下时面板以「半行」收尾**（2026-10-11）：`panelColumn` 走 `peekBodyHeight`，面板高度取「装得下的整行 +
下一行的中点」——底边正好落在某一行的中心，于是**半张卡片露在裁切线以上**，这行本身就在说「下面还有」。配合
`Panel` 里那两层 `bg-gradient-to-* from-surface-sunken` 的**背景渐隐**（只在对应方向还有内容时淡入，`opacity` 过渡）：
半行 + 渐隐一起构成「底部有东西在拉」的滚动提示。⚠️ 渐隐是**背景色渐变**不是 blur/黑罩，别把它做成遮罩层或加 `backdrop-filter`。
⚠️ **半行收尾 + 背景渐隐是整块板的规矩，不是复制面板一家的**：来源卡那一列没有可滚的容器（井不滚、列自己也不滚），
装不下时**裁两端**——`feedersFitting(height)` 说这块井在最紧间距（`FEEDER_MIN_PITCH` = 一张卡 + 6px）下**坐得下几张卡**，
`feederColumn(count, height)` 说**哪几张**坐得下：`{ first, seated, cutAbove, cutBelow }`，`seated` 自 `first` 起算、永不超过前者，
判据 `feederSeated` 量的是卡的**中心**还在板内（`lib/stage.ts` 的 `feederSeated`～`feederColumn` 一段；间距先由 `feederPitch` 压，压到底才裁）。
卡、线、两端渐隐都由这**同一个连续窗**决定（`nodeStage/hooks/useBoardWires.ts` 算一次，`nodeStage/FeederColumn.tsx` 用同一份），画法与禁令见「三类卡」的来源卡。
**别在别处另算一遍来源卡的可见性**：卡与线一旦分两头算，就有一头指着一张不在板上的卡——只裁卡不裁线，「这里还有」会读成「这里断了」。
⚠️ 面板那 1px 描边也算进几何（`PANEL_BORDER`）：行是在**边框之内**再加内边距的，
少算这一像素，每根线都会停在它那一行的左边一像素（这条踩过，`rowPortY` / `ROW_X` 里都写死着它）。

⚠️ **线跟着行滚**：去线的端点由 `rowPortY(panelY, index, scrollTop)` 给出，`copyScroll` 是复制面板的滚动量。
滚出面板的行**不画线**（`rowVisible`）——画了它会跑到面板外面，指着一行看不见的东西。
线在面板**左侧描边上结束**，行内那只 `pin-in` 的中心正好也在那儿（`.pin-in` 是 `left:-5.5px`，即居中在边上），
所以线是插在描边上、不是插在行里。

同一条理由决定了这里**没有拖动、没有平移、没有缩放**：位置仍由路由顺序决定 → 几何是算术。
唯一的度量是**井的一个高度数字**，整块板子都由它算出来，所以行和线仍在同一帧里对齐；
`getBoundingClientRect` 在这里会让每根线比每段弹簧晚一帧。

## 三类卡（hub / 去向 / 来源）

- **hub**：当前程序。名字、图标、`Ring`（有计划时 main）、状态词（正在播放/未在播放）、`stage.feedCount`（送入几个）。
  待生效时它是按钮（点它 = `applyRoute`），已生效时 `disabled`。多设备路由时电平环挂在它下面（`drawn.length > 1`）。
- **去向面板（右侧两块虚线矩形）**：上块只装**主设备**（编号 01，`drawn[0]`），下块装**其余全部**——副本在前、送入的程序在后。
  面板本身不是卡片（它装卡片），所以画成**虚线**；标题行常驻，不随行滚动。
  ⚠️ 下块的滚动条只属于下块（`overflow-y-auto`），**永远不要**把它挪到井上：舞台一滚，
  「板子正好等于井的高度」这条前提就没了，线也不再跟得上行。
  ⚠️ **主设备那一行不是死标签**（2026-10-11）：点它（名字按钮或角色词）弹出**换主设备选择器**
  （`setPrimaryDevice`，标题行里没有按钮，选择器挂在主设备面板下方）。选一台**已在计划里**的设备 = 两者角色对调
  （老主设备降为副本，计划成员一个不少）；选一台**计划外**的设备 = 它接任主位，副本原样留下。
  选择器里的每一行都可选——**带着延迟补偿的设备也可以坐主位**（补偿值是副本的对齐数字，不是座位门槛）。
  ⚠️ **角色词是标签，动作是它旁边的控件**（2026-10-24）：主设备行的名字后面带一枚 `⌄`（点名字开换主设备选择器），
  副本行在「副本」后面常驻一枚 ⇄（`stage.promote`）。以前角色词本身就是按钮、悬停才把词换成动作——
  触屏没有悬停，点一个状态词会静默改掉主输出，键盘也要等焦点到了才知道它是能按的。别再让状态词兼作动作。
  每行都是**行**而不是卡：编号角标（`.no`，现在领在行首而非压在角上）、名字按钮、角色词/控件、行尾 ✕。
  名字按钮**打开这一行**（主设备行开选择器，副本行开调音条），**不是**移出方案——"改计划"这件事只有 ✕ 做，且它会说自己做什么。
  最后一个设备不可移除（"路由不可能被点空"的守卫在 `NodeStage` 的 `toggleTarget`，不在 store）。
  送入行（琥珀）是计划的一部分：未落地的行写「送入」（提案词），落地后写「送入 / 已断开 / 未接通」三态之一；
  ✕ 把行撤出计划，由 hub 落地断开（没有当场断，也没有 Toast 撤销）。
  「＋ 添加去向」是下块标题行里的一枚小虚线圆钮（`stage.addTarget` 仍是它的无障碍名），选择器挂在它下面；
  它从原来那张虚线卡片搬到这里，是为了**无论行有多少都够得着**。
  ⚠️ **两把选择器（添加去向、换主输出）打开时把焦点放进菜单第一行，关闭时还给打开它的那枚按钮**（`nodeStage/hooks/usePickers.ts` 的
  `closePicker(toTrigger)` + 一个跟可见性走的 focus effect）。方向键 walker 挂在菜单自己的 `onKeyDown` 上，
  焦点不进菜单它就一次都不开火；而菜单在 DOM 里排在整块面板**之后**，Tab 得走完所有设备行才够到第一行。
  `Escape` 归还焦点，**外部按下不还**——那一下点在哪里，焦点就该去哪里。这套与 `Select` 的 combobox（焦点留在触发器、
  靠 `aria-activedescendant` 指高亮行）是两回事，别互相搬。
  ⚠️ 选择器里的设备行走 `appendDeviceTarget`（**只追加到计划尾部，永不替换**），**不要**改回 `toggleDeviceSelection`：
  后者带着 `replacesGuess` 语义，在计划还只有预填的一台设备时会把那台**替换掉**——用户想「加一台」，结果原来的没了。
  ⚠️ 追加**不等于**"一定落在副本位"之外的东西：追加永远把新设备放在计划尾部；**主位只随用户换主设备的动作动**，
  不因延迟值自动变动。
- **来源卡（左侧一列）**：谁把声音送进了当前程序。点它**切到那个程序的看板**——图一次讲一个程序，这是两个程序之间的门。
  这一列**和复制面板同一套装不下的办法**：`feederPitch` 先压缩间距，压到最紧（`FEEDER_MIN_PITCH`）还装不下就按
  `feederColumn` 给的座位窗把两端切在板外；**露出一半以上的卡保留座位也保留线**（半张卡就是"这里还有"的提示，而那根线是唯一说清它往哪儿去的），
  一点没露出的卡**卡片与线都不画**（`feederHasSeat` 同时闸这两处——一个谁也够不到的按钮不该在看板上，可聚焦却不可达等于骗读屏），
  两端各有一层 `from-surface-sunken` 的**背景渐隐**按 `cutAbove` / `cutBelow` 淡入淡出——与复制面板的半行收尾是同一条规矩，别只裁卡不裁线。

## 编号与调音条（`Inspector`）

- **角标即调音入口**：点去向卡的编号，底部调音条切到那张卡的杠杆——主输出=会话音量一行，副本=延迟 + 份额两行。
  三行都是 `StripValue`，也就是全项目那枚 `ScrubReadout`：拖、滚轮、方向键、点击键入，一次手势一次写入。
  ⚠️ 别再退回 "− / 值 / +" 三件套：份额一步 5%，从 100 到 0 要二十次点击，而且和设置页、电平环不是一套手感。
- **单设备路由那一带**：路由真的只有一台去向时（`answered && drawn.length === 1`），调音条的位置由一段说明占着——
  系统直放、没有可补偿的延迟，这一路的音量属于程序自己的会话音量，归 Windows 音量合成器（`stage.singleNote`）。
  它只在**已落地**的单设备路由上出现；计划还没按下去时不出现，否则它就是在跟一份提案说话。
  ⚠️ **单设备路由没有编号按钮**（那是 `span`，不是按钮）：一个设备的路由由系统直放，没有引擎，也就没有可调的杠杆——
  与旧舞台同一条规则。`drawn.length > 1` 是唯一条件，别为单设备路由特例盖章。
  ⚠️ **送入那一行的编号永远是 `span`**（`FeedRow` 根本没有 inspect 入口，`InspectorKey` 只有 `dev:${string}` 一种）：
  两端都被钉死的关系没有中间量可调，那行只有琥珀色三态词与行尾 ✕。**不要**为它加第三种调音条——`BoardRole` 是
  `primary | mirror | feed`（`lib/stage.ts`），能挂杠杆的角色只有前两个。
- ⚠️ **调音条按需出现，底部没有常驻 status bar**（2026-10-11）：`Inspector` 只在 `inspectorKey !== null` 时**挂载**
  （外层 `AnimatePresence` + `height: auto` 让它自占地、离开时把空间还回去）。曾经它常驻在底部、没选中时显示一句提示语——
  那是一条谁都不会读的状态栏。被检查的那台设备**离开计划**（被移除，或计划降到一台、不再有引擎）时，
  `nodeStage/hooks/useBoardTransients.ts` 里的 effect 会把 `inspectorKey` 清空，所以 `Inspector` 可以假定自己指的那一行一定在计划里；
  它也因此**不再有 hub 摘要分支**（'hub' 这个 key 已随常驻形态一起删掉，别再搬回来）。
  ⚠️ 条子自己的 ✕ **把焦点还给打开它的那枚编号**（`inspectorReturnRef`，`nodeStage/hooks/useBoardTransients.ts` 持有、`nodeStage/DestinationPanels.tsx` 交给编号、`nodeStage/Inspector.tsx` 关掉时用它）：它整个子树正在卸载，
  焦点留在死掉的子树里等于把 Tab 走回窗口顶部。换程序、被检查的设备离开计划这两条关法**不还**——那两下本来就把键盘带走了。
- 调音条里**没有**开始/停止路由的按钮：开始只属于 hub（点按生效），停止属于左栏行内 ✕ 与底部中央的已路由胶囊
  （见「已路由胶囊」）。别把动作塞回调音条——它是调音的地方，不是运输控制的地方。
- **± 按钮的 aria-label 沿用旧词表**（`deviceDelay.stepUp/stepDown`、`deviceVolume.*`、`primaryVolume.*`），
  值里的单位也跟着角色走（延迟带 `ms`，音量带 `%`）。
- ⚠️ **实测延迟仍然只在 tooltip 里**（`deviceLatency.reading`）：它是读数不是控件，主输出那条没有它（没有属于我们的流）。

## 送入（feed）：2.3.0 的新路由形态

- 送入**是计划**（2026-10-24 起，与设备路由同一个两段式）：选择器把目标加进送入计划 `selectedFeedPids`，
  hub 落地——它一端由引擎写（引擎多跑一路 tap，把源的音频写进载体的播放侧），另一端钉在目标上
  （目标的捕获端 ← 载体的录音侧）；撤销与设备路由共用同一张 Toast（2026-11-15 起：一次手势一枚 `offer: 'feed'` 快照，
  Undo 走 `removeFeed` 整批放下），线上的 ✕ 立即断开。**源程序自己的输出一个字节都不动**——它正被路由到设备时设备照常出声，没路由时照常跟着系统默认。
- 三态由 `feedLiveness()` 判定，卡上照实写（只对**已落地**的行说；未落地的行是提案，写计划词「送入」）：
  **`live`（送入）= 载体已配**——送入是附加的一路（引擎把同一份音频写进载体），**与设备路由并存**，设备照常出声；
  **`suspended`（已断开）= 载体已配、但写入载体的那一路断了**（引擎报 `feed-tap-failed`，`feedTapFailures` 记着），重新选一次送入即恢复；
  **`no-carrier`（未接通）= 设置页还没选端点对**，规则照记，声音不动。
- ⚠️ **渲染与捕获是两个数据流**：`PinnedRoutes` 里分成两本账（`mark_feed` / `mark_feed_capture`），
  释放也分（`release_process_default_devices_flow(…, capture)`）。停止一条设备路由**不能**顺手清掉捕获侧——
  那个程序还可能在收别人的声音。只有"重置每应用音频输出"与退出这两条路会两个流一起清。
- ⚠️ **别把送入并进设备路由的记忆**：`feed-memory.json` 与 `route-memory.json` 是两份，
  一条规则的存在不依赖另一条；恢复也各自独立（`restoreRememberedFeeds` vs `restoreRememberedRoutes`，都由列表/记忆/载体的到达触发）。
- **「程序输入」分两层到达（2026-10-24 起）**：默认列出有音频会话的应用（第一层）；分组里一枚搜索框，输入即在
  **窗口应用池**（`list_window_apps`，打开选择器时读一次）里找——运行中、有可见窗口、按 exe 去重。空查询的列表
  永远只有第一层那么长，「任意应用」经键盘到达而不经列表铺开。搜索框的键位：Escape 先清查询再关菜单
  （菜单的 capture 处理器为它让路），方向键只走本节结果（`walkFeedResults`），Enter 落第一个匹配。
  候选**每程序一行**（规则按 exe），不再为同 exe 的兄弟进程各画一行。
- **设置页会点名探测常见回环驱动**（`lib/carrierDetect.ts`：VB-Cable、VoiceMeeter；按友好名的子串匹配、
  不区分大小写，VoiceMeeter 的标记故意不命中 Aux 对——「… Aux Input」截断了子串，Banana/Potato 系统配的是 VAIO 对）。
  检测到就给「一键配对」（走现成的 `setFeedCarrier`）；没检测到**且载体未配置**时给 VB-Cable 下载指引——
  `open_carrier_download` 的 URL 映射固定在 Rust 侧（`commands/shell.rs` 的 `CARRIER_PAGES`），前端只传驱动 key、永不传 URL，
  页面经 `ShellExecuteW` 的 open 动词交给浏览器关联。探测只是认名字，**不是携带**：应用仍然不自带、不安装任何驱动；
  已配置载体但不是已知驱动时保持安静（用户自己配的，别念叨）。
- ⚠️ **载体不进看板的候选设备**（2026-10-17）：`feedCarrier.render` 有值之后，那台虚拟声卡不再出现在看板的两个候选列表里
  （「＋ 添加去向」的设备组、主设备行打开的换主输出）——它是管子不是输出，摆回候选里等于请用户把一个程序直接路由进管子，
  而管子两端本来就由送入拥有。判定是**精确 id 匹配，不做任何名字 / 回环驱动探测**（只配了渲染半边也算配；两个半边都没配时不隐藏）。
  两个例外缺一不可：① 已在 `selectedDeviceIds` 里的照旧画行、换主输出里照旧带勾——系统默认设备恰好是它时也一样，
  `defaultTargets` 不参与判断，隐藏一条已经在屏幕上的行等于抽掉用户把它换出去的唯一途径；② **过滤只发生在 `NodeStage` 这两处 picker 内部，绝不进 store**：
  `store.devices` 同时喂设置页的载体下拉与 `carrierDetect` 的一键配对，动了它设置页就瞎。左栏 / 现状页 / 已路由胶囊 / 调音条只是按 id 查名字，不需要过滤。
- 两份设备列表都随 `audio-changed` 刷新（`syncFromNotification` 的 devices 分支也拉捕获列表），
  所以「装完回环驱动 → 不重启 → 一键配对」这条链是闭环的，别把捕获列表从那条路里摘出去。

## 布局与其余规矩（2026-11-20 前的口径——Toast/键盘/i18n/禁令的纪律仍然成立，外壳与锚位描述以顶部小节为准）

- `App` 根节点 `relative isolate`，背景就是 `--bg-primary` 那层纯色平面，**标题栏透明**。
  （本节原文的 `aside` + `UnderlineTabs` 是 2.4.0 之前的外壳；其后短暂存在过 `shell/Sidebar` 六视图，
  也已删。现在的导航在标题栏左端的三枚键上，路由视图内部是 `aside`（320px，`groove-r` 凹槽）＋
  `main`（`relative`，给浮动件一个锚点）。）
- **路由只由设备架表达**。**别在别处再画第二份**（树、状态条、常驻的文字摘要）；
  「现状」页与已路由胶囊都已删（2026-11-14），别再拿"例外有两个"当借口。
  左栏第二行说"这个程序从哪台设备出声"是列表的本分，不算第二份路由图。**底部不再有常驻 status bar**。
- **左栏选中行的形状是圆角矩形，不是胶囊**（2026-10-11）：行是 `rounded-ctl`，选中面是同一形状的实底 + 行首一根 2px accent 竖规，
  两者用 `layoutId="rail-selection"` 在行间**滑动**。批量加入的行用 `bg-accent/[0.07]` 的淡洗。**别改回 `rounded-full`**——
  胶囊会把每一行读成按钮，而这里是一份列表。
- **accent 只用来标记"属于路由的那部分"**：左栏的选中行、hub 待生效的描边与胶囊。角色词按角色上色（那是编码本身）。
- 数字与标识符（PID、毫秒、百分比、版本号、exe 名、角标编号）用 `font-mono tabular-nums`。
- **误操作防护**：① 看板只是提案，改动要按 hub 才落地——设备与送入**都是**（2026-10-24 起，送入不再是例外）；② "也改这个"有看得见的开关；
  ③ 破坏性且影响全局的动作用 `ConfirmButton`；④ 路由落地后 Toast 给 8 秒撤销，**送入没有撤销卡**——它的撤销就是 hub 自己
  （✕ 撤出计划、再按一次）。路由不可能被点成空的（最后一个设备卡不可移除）。
- **Toast 有两种卡**：撤销卡（问句，带按钮，只服务设备路由）与失败卡（陈述，`role="alert"`、红点领头，2026-10-19 起）。
  失败卡（2026-10-24 起）另有：后端原话作为第二行小字（`raiseError(msg, { detail })`）、
  「看记录」跳到活动记录、以及一个自己的 ✕。`sticky: true` 的失败（引擎起不来、某台设备镜像失败）**不走进计时**——
  那是一个状态，不是一个瞬间，八秒后消失只会留下没声音、也没解释。撤销卡仍是 8 秒 + 悬停停住 + `Escape`。
  ⚠️ toast 层锚在 `bottom-6`，不是贴底：紧贴底边的卡读作系统级提示，也容易压在用户正要用的控件上（旧值 `bottom-24` 是为给底部调音条让位，那条带子已删）。失败卡**一次用户动作只有一张**：批量动作里多处失败由 store 合流成一张
  （`beginErrorBatch` / `endErrorBatch`，`src/stores/router/gates.ts`），每条失败仍各自即时写进日志；
  `errorNotice` 按计数器换，同一句话第二次失败也算新的一次。哪些失败举牌、哪些只写日志见 [state.md](./state.md)；
  **别**为了少写一个组件把错误塞进撤销卡，也**别**在 Toast 里把一次动作的失败叠成一排——一排里只有最后一张站得住，其余的闪一下就没了。
- **空态的两句话不许混用**：`stage.pickNone`（「没有可添加的了」）只说计划已经装满；`devices.length === 0` 时两个设备选择器改说
  `stage.pickNoDevices`（「Windows 没有报告任何输出设备」）。读不到设备的机器被告知"没东西可加"，听起来像一个完成的动作。
  左栏同理：第一次枚举返回之前画占位（`rail.reading` + Spinner），不是"没有程序在放音"——见 [state.md](./state.md) 的 `sessionsLoaded`。
- **键盘要走到每一处入口**：两把看板选择器与已路由胶囊的浮层**打开时把焦点放进第一行、`Escape` 时还给打开它的按钮**
  （外部按下不还，那一下点在哪儿焦点就在哪儿）；`ScrubReadout` 的键入框自己卸载，`Enter` / `Escape` 后必须 `hostRef.current?.focus()`，
  挂在 hub 下的 `SourceLevelDial` 是同一件事的另一半——计划降回一台设备时它整个没了，焦点交回 hub 卡（`nodeStage/HubCard.tsx` + `SourceLevelDial.tsx:96-100`）；
  **设置页的延迟输入框是另一套**：`Enter` 写完光标留在原地（blur 会把 Tab 的起点丢回窗口顶部），`Escape` 弃稿后把焦点交给本行的宿主 `div`
  （`tabIndex={-1}`，`ui/DelayStepper.tsx:52-75`），两种写法别互相搬；调音条 ✕ 还焦点给编号，见「编号与调音条」；
  活动记录区挂 `tabIndex={0}`（它是页面里唯一只有滚动条能到的区域），但**不加** `role="log"` / `aria-live`——日志逐条播报等于在界面之上再叠一张嘴。
  校准对话框声明了 `aria-modal`，就要真的把焦点收进去（`dialogRef` + `tabIndex={-1}`），关闭时由设置页把焦点还给那枚按钮。
- **只有 hover 才现身的控件一律算找不到**：左栏行末的批量开关从 2026-10-19 起**常驻**（`opacity-30`，悬停/聚焦回到常态），
  触屏与笔没有 hover，而"把五个程序并成一次改动"不该是事后才发现的能力。副本与主设备的角色词本来就带**点状下划线**（那是它的可见线索），
  hover 只是把词换成动作。
- **查不到设备名就说"一台已经离开的设备"**，不写 GUID：那串没人读得懂，而这是两次刷新之间的瞬时不一致。
  每处按自己那枚 `deviceGone` 说：看板与调音条 `stage.deviceGone`（`NodeStage.tsx` 的 `deviceNameOf` 与 `nodeStage/Inspector.tsx`，撤销卡上的设备名同一条，`src/stores/router/pure/targets.ts` 的 `deviceName`）、
  现状页 `briefingPage.deviceGone`（`BriefingPage.tsx:137`、`159`）、胶囊 `routed.deviceGone`（`RoutedCapsule.tsx:113`）、
  设置页 `settings.deviceGone`（记忆 chip 与载体下拉，`settings/RememberedChip.tsx`、`settings/RoutingSection.tsx`）、同步校准 `calibration.deviceGone`（`SyncAssistant.tsx` 的 `deviceName`）；
  左栏的做法是不说（`playsThrough` 返回 null，`ProgramRail.tsx:102-106`）。
- **i18n**：文案分组（`briefingPage` 已随现状页删除）覆盖 `rail` / `stage` / `settings` / `toast` / `logPanel` / `log` / `diag` / `table` 等，
  两组 locale 的键集合、占位符与非空由 `src/i18n/locales.test.ts` 的对称测试保护。
  句子说人话，避开"路由 / 镜像 / 主设备"这类内部词。
- **禁止**：胶囊状的**标签页**（标签仍是下划线，`layoutId` 迁移）、常驻装饰循环
  （背景漂移、轨道环；**线流动与脉冲环是唯二的例外，且必须走卸载式闸门**）、看板的拖动·平移·缩放、自由摆放的节点、
  第二份路由摘要、把延迟/音量画到主输出上（包括"变淡地画"）、给同心圆家族加任何非正圆的形状。
- **动效**：全部取自 `lib/motion.ts`——`SPRING_TAP`（卡片按压、行内的微交互）/ `FADE`（纯透明度入场）/
  `SPRING_GLIDE`（有位移的视图切换），**不要在调用点现调参数**：邻居之间弹得不一样看着像 bug，不像设计。

## 现状页（**已删**，2026-11-14）

⚠️ `BriefingPage` 整页删除，不要复活——路由的第三份重复表达（左栏内联去向 + 胶囊 + 表格都在说）。它曾经的形状：工作区标签页的第二页，排在**「路由」与「活动记录」之间**（`tabs.briefing`）。它回答「此刻所有程序都把声音送到哪儿」，
而且**用图回答**：每个被改道的程序一行，左边是图标 + 名字 + `Ring`，中间一根带箭头的短线，右边是一串**去向 chip**
（角色色圆点 + 设备/程序名 + 角色词），顺序就是声音到达的顺序（主输出在前）。页面顶部先给**系统默认设备**那条基线，
并写明还有几个程序跟着它走——这一页讲的是例外，所以规则排在例外前面。

- 没有改道时：一句「还没有任何程序被改道」+ 系统默认设备名，`Ring` 作插图。
- 送入的 chip 用琥珀色，并按 `feedLiveness` 写「输入 / 已断开 / 未接通」，非 live 的整颗 chip 变淡。
- 底部（`briefingPage.staged`）在有未落地改动时补一行：**回到「路由」按下程序卡即可生效**。
- 行里的名字是**门**：点它 = `selectProcess` + 切回「路由」标签页（`onOpenBoard`）。这一页**只报告，不操作**。
- ⚠️ **它是「路由摘要」禁令的第二个例外**（第一个是旧浮层）：它是一个**标签页**，不是常驻条、不是第二块看板，
  而且是被明确要求做出来的。别据此再把摘要画回看板之外的其他地方。
- ⚠️ 旧的 `StatusBriefing`（左下角「直说」小胶囊 + 纯文字气泡）与它的 `briefing.*` 文案**已删**，不要复活。

## 已路由胶囊（`RoutedCapsule`，2026-10-07 起）

工作区底部中央的一颗胶囊（「已路由 n」，`bottom-[56px]` 居中——老 ActionDock 的位置），
点开向上展开一张实底浮层：**每个正在路由的程序一行**。它是看板的对立面补全：看板只答"这一个程序去哪儿"，
胶囊答"**所有**程序都去哪儿"。

- **只有停止，没有开始**：开始路由只属于看板的 hub（计划在那里、预览在那里）；胶囊是已存在路由的管理面。
- 行内三样东西：`Ring`（在不在响，走 `useLiveness` 闸门）+ 名字按钮 + 行尾 ✕（`ConfirmButton`，
  确认词复用 `rail.stopRoute` / `rail.stopRouteConfirm`，与左栏行内 ✕ 同一套、同一条 `stop_route` 路径）。
- **名字是门，不是杠杆**：点名字 = `selectProcess` 跳到那个程序的看板，调音条里单独调整。浮层里**不复制**
  延迟/音量控件——同一个数在两个地方能改，一定有先后之争。
- **没有路由时整颗胶囊不存在**（与标题栏计数同一条规矩）；列表被停空时浮层自己收起。
- ⚠️ 行按会话列表走，不按路由表走：正在退出的进程可能还挂着路由，但没有名字和图标可画（现状页同一条读法）。
- **浮层的列表有高度上限**（`SHEET_LIST_MAX_PX` = 280px，超出在内部滚 `overflow-y-auto`）：程序多起来时浮层不许长成一屏。
  这里的 320px 宽与 28px 行高是**胶囊自己家的形状**，不是看板几何——`lib/stage.ts` 的 `ROW_H(52)` 管的是板上的行，两处别混成一个数（板子那一侧的规矩见「看板几何」）。
- ⚠️ `Escape` / `pointerdown` 监听跟浮层可见性同注册同注销（与看板选择器同款）。

## 左栏（`ProgramRail`，历史口径——现行 anatomy 见顶部 2026-11-20 小节）

每行：一枚 `Ring` + 图标 + 程序名 + 第二行（已路由：去向 + `+n` + PID；未路由：direct 设备 / exe / PID）。
行末那颗**方形键帽**开关（`MiniToggle`，`.well` 凹坑 / 按下 accent 键帽）"同时更改此程序的输出"取代了 Ctrl+点击；排序为"已路由在前、组内稳定"。
⚠️ **那颗开关常驻**（未悬停时 `opacity-30`，悬停/聚焦回到实色，2026-10-19 起）：只在 hover 才存在的控件对触屏和笔等于不存在，
而它做出的是"把五个程序并成一次改动"——不该是事后才发现的能力。**别**改回 `opacity-0`。
行尾那颗 ✕ 仍然是 hover 才现（它只会停止此刻正看着的那一行，误触代价与可见性要求都不同）。
搜索、✕ 停止（`ConfirmButton`）、表头"全部默认"都保持原样。
⚠️ **列表在第一份枚举返回之前画占位**（`rail.reading` + Spinner，读 `sessionsLoaded`）：枚举故意排在首帧之后，
这时说"没有程序在放音"是关于这台机器的假话。
⚠️ **本应用自己不出现在这份列表里**：会话枚举会把**本进程树**（含 WebView2 子进程）滤掉，见 [background.md](./background.md)。

## 设置页（`SettingsPage`，2026-10-11 改版——历史口径；返回按钮与滑动选中 pane 已随 2026-11-20 删除，现稿见顶部小节）

布局是**一条分区导航 + 右侧内容**：左侧 190px 的 rail（返回、五个分区、版本号），一条凹槽（`groove-r`），右边是当前分区的行。
分区：外观 / 路由（含自动记忆、重置、对齐电平、送入载体）/ 后台运行 / 延迟补偿 / 关于。「程序电平」作为独立分区已删（2026-11-14）。选中分区由一枚 `layoutId="settings-section-pane"` 的
**滑动选中 pane**标记（淡 accent 底 + 左缘 2px accent 竖规，与左栏程序列表的选中 pane 同一种手势——
背景不是原地闪现的）；内容区按 `section` 挂 `key` 的 `motion.div` 做一次**只入场**的换页（曲线取 **`SPRING_GLIDE`**，
有位移的视图切换，所以不是 `FADE`），**分区标题（h1）也在这枚 motion.div 里**、与行一起到场，旧分区立即卸载——
和顶层视图切换同一条法子（[App.tsx](../../src/App.tsx) 的注释）。

- ⚠️ **内容区不要套 `AnimatePresence mode="wait"`**（2026-10-11 修掉的一处空白）。外观分区里的主题/语言 `SegmentedControl`
  用 `layoutId` 画那根滑动的下划线（AGENTS.md 动效规范里的"下划线迁移"）；当一个 `layoutId` 元素正在**退场中的分区内部**
  动画时，framer-motion 的退场永远不上报完成，`mode="wait"` 会因此把下一个分区一直挡在门外——先切主题/语言、再换分区，
  右侧就一片空白。只入场既保住"换页"的观感，也不给退场留卡住的机会。首屏那个分区用 `firstSection` ref 落在原地、不播入场。
- ⚠️ **改版前的单列长滚动是错的**（外观、路由、延迟、关于全挤在同一条滚动里），别再合并回去。
- **「关于」分区除了版本号还答两件事**（2026-10-19 起）：`重看导览`（`replayWizard`，只看那四步、不再问继承与旧端点；见
  [background.md](./background.md)）与 `打开说明文档`（`open_help_page`，按界面语言取 `readme` / `readme-zh`）。
  窗口里没有第二份说明，导览又只答一次，这两条是唯一能找到解释的地方——别把它们挪进别的分区，也别删。
- **不可逆的动作要把结果说在按钮下面**：`重置每应用音频输出` 在设置页留下"清了几台 / 哪几台还钉着"一行（`startup.resetDone` /
  `startup.resetRemaining`，与向导同一套话，不写第二份文案），后端根本没答应时由错误卡报告（`resetPinnedEndpoints` 返回 `null`）。
- **禁用的控件要就地说明原因**：设备不足两台时「打开助手」旁边写 `settings.delayCalibrateNeedsTwo`——一个黑掉的按钮是死胡同，
  而这里缺的是设备，不是用户的操作。
- ⚠️ 离开设置页（去看板、或全屏导览盖上来）会**卸载整个页面**，分区因此回到「外观」；这是既有行为，不要为此把 `section`
  搬进 store 或 localStorage——它记的不是用户的位置，是一次访问的起点。
- **载体下拉是自研的 `ui/Select.tsx`，不许换回原生 `<select>`**：原生菜单不可样式化、不可动效。它是完整的 combobox
  （Enter/Space/↓ 打开、方向键与 Home/End 移动、Enter 选中、Escape 关自己）。它**只在菜单展开时**挂 `data-owns-escape`，
  于是 `isEditableTarget` 放行、设置页的 Escape 不会连带把整页关掉；菜单收起后标记撤下，Escape 交还给页面——
  **这两处必须一起改**（常挂标记会让"关闭态下按 Escape"什么都不发生）。
- 正文里的数字/版本号仍用 `font-mono tabular-nums`；分区里的行仍是"左标题右控件 + 下划线"。没有卡片、没有阴影。
