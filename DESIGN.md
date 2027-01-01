---
name: App Audio Router
description: Windows per-app audio routing — a sheet of neutral paper, one blue signal, a stage that reads as a table
colors:
  # ── Dark · 墨色纸面（定稿世界,主题缺省口径）──
  ink-ground: "#0d0e10"
  ink-tertiary: "#121316"
  ink-card: "#161719"
  ink-raised: "#1b1c20"
  ink-recess: "#090a0b"
  ink-text: "#f2f3f4"
  ink-text-secondary: "#a4a8af"
  ink-text-muted: "#8b9099"
  signal-blue: "#8aa4ff"
  signal-blue-hover: "#a6b9ff"
  signal-blue-ink: "#0a1024"
  alarm-red: "#f2776a"
  primary-fill: "#f2f3f4"
  primary-fill-hover: "#dcdde0"
  primary-ink: "#0d0e10"
  hairline-ink: "#2a2c31"
  # ── Light · 冷纸 ──
  paper-ground: "#f6f6f7"
  paper-tertiary: "#efeff1"
  white-card: "#ffffff"
  paper-recess: "#f0f0f2"
  paper-text: "#151619"
  paper-text-secondary: "#565a61"
  paper-text-muted: "#6b6f76"
  signal-blue-day: "#2f5bd7"
  signal-blue-day-hover: "#2449b5"
  signal-blue-day-ink: "#ffffff"
  alarm-red-deep: "#b42318"
  primary-fill-day: "#151619"
  primary-fill-day-hover: "#2b2d31"
  primary-ink-day: "#ffffff"
  hairline-day: "#e2e2e5"
typography:
  headline:
    fontFamily: "Inter, system-ui, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "32px"
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Inter, system-ui, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: "22px"
  body:
    fontFamily: "Inter, system-ui, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  label:
    fontFamily: "Inter, system-ui, 'Segoe UI', 'Microsoft YaHei UI', sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  micro:
    fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace"
    fontSize: "10px"
    fontWeight: 400
    lineHeight: "14px"
    letterSpacing: "0.12em"
rounded:
  panel: "16px"
  card: "10px"
  ctl: "6px"
  full: "9999px"
components:
  plate-card:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.card}"
  button-primary:
    backgroundColor: "{colors.primary-fill}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.ctl}"
  button-plate:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
  input-well:
    backgroundColor: "{colors.ink-recess}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
  output-chip:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
    height: "32px"
  float-sheet:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.card}"
---

# Design System: App Audio Router

## Overview

**Creative North Star: "中性纸面上的一枚信号色 (Neutral Paper)"——2026-11-20 定稿**

窗口是一张纸:亮色是冷纸(工具的灰,不是咖啡馆的米色),暗色是墨。层级全部来自**中性色阶**——地台、卡片、凹面、文字三档——不靠线框堆叠,不靠色相。**accent 蓝是唯一的信号色**,只亮在交互与活跃信号上;主按钮是**墨色反转**,不是 accent——蓝是状态色,不是号召色。角色的名字是文字(Main / Copy / System),不再有彩色徽章。这套界面的目标形态是 Linear 官网或苹果备忘录的那种干净:**目标简单、设计简单、实现简单**——每个决定同时过 UX(读得快)、DX(令牌有家,调用点不现调)、AX(读屏听得出)三关,「好看」换掉其中一关 = 不落地。它平实、诚实(失败直说哪台设备没声音)、且隐身——空闲即静止,界面上没有一个装饰性的循环。

**Key Characteristics:**

- 两套主题都是中性平面:墨(dark)/ 冷纸(light);层级 = 明度分层 + hairline
- 一枚强调色(accent),主操作用墨色反转;**禁渐变、禁发光、禁彩色阴影**
- 间距只用 4 / 8 / 12 / 16 / 24 / 32 px,组内间距 < 组间间距;圆角只用 6 / 10 / 16 px,外 = 内 + 内边距
- 同一列元素共用左边缘——跨组对齐由共享网格(`rack/grid.ts` 的 `ROUTE_GRID`)保证
- 一套线性图标(`ui/Icon`);文案禁 emoji、禁感叹号、禁装饰性徽章;说明只留失败原因 / 层词 / 空态
- 动效只报告状态,全部走四条共享曲线;没有常驻循环——唯一的落位闪光是一次性动画
- 数字与标识符一律 mono tabular

## Colors

一句话:一切表面都是近中性平面(墨或冷纸),层级靠明度;accent 蓝是唯一的信号色,墨色反转是唯一的「主要操作」表达。**没有第二枚强调色,角色没有色相。** CSS 变量的唯一事实来源在 `src/styles/index.css`(`:root` 与 `.dark` 两份),此处的值与它逐条对应;`--bg-primary` / `--text-primary` 在 `index.html` 各有一份首帧内联副本,改色三处一起动。

### Primary(交互语义,只有一枚)

- **Signal Blue**(亮 #2f5bd7,对白 5.7:1,能承载白字;暗 #8aa4ff):选中、焦点、悬停、活跃信号——送入线、正在出声的灯与环都归它。hover 更深(#2449b5)/ 更亮(#a6b9ff);压在 accent 填充上的文字是 **accent-ink**(亮 #ffffff / 暗 #0a1024)。换 accent 是一次性设计决定,不是每页自选的颜色。
- **Primary Fill**(亮 #151619 墨底白字 / 暗 #f2f3f4 白底墨字):主要动作(墨色反转)。蓝是状态色不是号召色,两族不许互借。
- **Alarm Red**(亮 #b42318 / 暗 #f2776a):失败,与信号色并立的唯一另一色。

### Neutral

- 暗:**Ink Ground** #0d0e10(窗口地台)· **Ink Tertiary** #121316 · **Ink Card** #161719(卡片)· **Ink Raised** #1b1c20(浮层抬面)· **Ink Recess** #090a0b(凹陷井)· 文字三档 **#f2f3f4 / #a4a8af / #8b9099**(muted 对卡片过 AA)· 强缘 **Hairline** #2a2c31 + 内缝 rgba(255,255,255,0.07)。
- 亮:**Cool Paper** #f6f6f7(地台)· **Paper Tertiary** #efeff1 · **White Card** #ffffff · **Paper Recess** #f0f0f2(凹陷井)· 文字三档 **#151619 / #565a61 / #6b6f76**(muted 在白卡、井、纸面三种底上 12px 都过 AA)· 强缘 **Hairline** #e2e2e5 + 内缝 rgba(0,0,0,0.07)。

### Named Rules

**「一枚信号色」规则。** accent 是唯一交互语义色;颜色只在一处说话——**角色不再有色相**(行首的 Main / Copy / System 是 muted 文字,不是彩色徽章)。靛紫永远不用。

**「先算对比度再落笔」规则。** 每一档文字色必须在其最差的底面上过 AA 才算数;把 muted 调回「在卡片上不到 4.5:1」的值就是一次回归。

## Typography

**Body Font:** Inter(本地打包可变 woff2,300–650,仅拉丁子集;CJK 回落 Microsoft YaHei UI / system-ui)
**Label/Mono Font:** JetBrains Mono → Fira Code → Consolas → monospace(不打包)
**Character:** 人的话用 Inter 句子式;机器的记号用 mono 全大写宽字距。两族分工严格,互相越界就是「仪器面板」味的来源。

### Hierarchy

- **Headline**(semibold 600,24/32,tracking-tight):页与分区的 h1、对话框标题——全应用只有这一档标题。
- **Title**(medium 500,15/22):色带程序名、行标题、设置行标题。
- **Body**(regular,14/20 与 15/22):正文、消息、状态词。
- **Label**(13/18):meta 行、组头(medium)、列头——组头是人的话,用 sans 句子式大小写。
- **Micro**(mono 10/14):10px 印刷档,只服务 mono 记号(版本号、PID、时间戳、被隐藏了名字的 exe)——`.engrave` 已删,别复活机印大写标题。

**「机印是记号不是句子」规则。** 栏头、组头、状态词是人话,不许机印化;每个组印一次,不许每行数据重复;任何要读的字不小于 13px,机印是唯一的 10px。

**数字一律 mono tabular:** PID、毫秒、百分比、版本号、exe 名、序号一律 `font-mono tabular-nums`。

## Layout

桌面单窗口应用:缺省 **1120×720**,最小 **880×600**(`tauri.conf.json` 唯一来源,`e2e/layout.spec.ts` 直接读它);没有响应式断点——密度靠固定平面与明度档,不靠断点换形。

- **标题栏**:品牌 + 三枚导航键(路由 / 记录 / 设置,**左上**、品牌之后,键帽 28px 高、13px 图标);窗口键在右上;底部没有常驻状态栏。
- **路由视图**:左栏 `ProgramRail` 320px(**一行 = 名字 + 去处**,行高 40px)→ 一条 hairline 凹槽(`groove-r`)→ **舞台(地面即表格:sticky 列头 + 留白分组的连续列表,无板无卡,FeedTargets 另是一枚 plate)**;架内滚动内容封顶 `max-w-[960px]` 居中。行网格 `[64px_1fr_112px_88px_64px]`(角色 / 输出 / 延迟 / 份额 / 动作),列头、路由行、预览行三方共用这一份(数值对齐是承诺);输出行 48px、组头行 40px、组间留白 24px、加输出芯片 32px。
- **设置页**:190px 分区导航 + 凹槽 + 右侧内容(居中 640px 封顶);每行「左标题右控件 + 下划线」,没有卡片、没有阴影;**没有返回按钮**——设置是标题栏里的一个位置。
- 节奏用 Tailwind 默认 4px 基距,间距落在 4 / 8 / 12 / 16 / 24 / 32 六档;行与行之间靠 hairline 分隔,组与组之间靠 24px 留白 + 组头归属(组头距首行 8px,小于距上组的 24px)。

## Elevation & Depth

版面是平的:深度靠**明度分层**表达——地台一个值、卡片整整亮一档,边缘靠 hairline 描边,不靠模糊。`.well` 是凹陷场(凹底 + `inset 0 0 0 1px` 内缘——那是缝,不是影子);`.plate` 浮起一档 + 强 hairline 描边,静态时无影。

### Shadow Vocabulary

- **shadow-pop**(浮层全高程,全项目唯一的投影):亮 `0 8px 24px rgba(20,22,26,0.12), 0 1px 2px rgba(20,22,26,0.06)`;暗 `0 8px 24px rgba(0,0,0,0.55), 0 1px 2px rgba(0,0,0,0.4)`。灰黑两档——**彩色阴影不存在**。

**「影子是浮层的特权」规则。** 版面之内永远无影;谁真正浮在整个版面之上(Toast、菜单、对话框),谁才配 `.float`(shadow-pop)。`--shadow-card` 已删,不要发明第二个影子令牌。LED 已无辉光——发光 LED 是上一版的事。`backdrop-filter` 永久禁用(WebView2 的 GPU 重采样成本);液态玻璃、aurora 天幕、霜化玻璃都已删除,不要复活。

## Shapes

半径是**三枚令牌**,不是自由变量:panel 16 → card 10 → ctl 6,再加 `rounded-full`。嵌套是算术:**外圆角 = 内圆角 + 内边距**——16px 的面板装 10px 的卡,10px 的卡留 4px 内边距装 6px 的控件。`rounded-full` 只给**天生圆形**的东西——指示器(`.led`)与开关(`Switch` 的胶囊轨道);行、卡、按钮、标签不许做成胶囊。连续曲率(`.cc`,`corner-shape: supercircle(2)`)是纯渐进增强,只上矩形面、不上真圆。hairline 分两族:强缘(卡片对房间的脸)与软缝(卡内行与行之间);边框就是 1px,不堆线框,虚线一处都不许有。

## Components

### Buttons

- **Shape:** rounded-ctl(6px);全部非 Motion 按钮套 `.pressable`(按下 scale 0.96、0.15s ease 回弹;`prefers-reduced-motion` 时关闭)。Motion 按钮用 `whileTap` 得到同一手势——两种写法不许同住一个元素。
- **Primary:** 墨色反转(primary-fill / primary-ink),hover 换 primary-fill-hover。用得少——它是唯一的号召,稀有就是它的表达。
- **Secondary / Plate:** `.plate` 卡底 + 强 hairline 描边,hover 换 `surface-hover`。
- **Ghost:** 透明,hover 浮现 `surface-hover`;破坏性且影响全局的动作一律 `ConfirmButton` 两段确认。
- **Focus:** 键盘焦点环永远可见(accent / 60);只给 hover 才现身的 affordance 一律算找不到。

### Chips

- **加输出芯片:** 32px(h-8)`rounded-ctl`、`.plate` 底;内容是设备名 + 插孔按钮(20px `.jack` 座,「+」)。芯片只住在**选中组的 `OutputAddRow` 里**——每个选中程序都已经在的设备没有芯片,一次手势不可能把一台设备插两遍。

### Cards / Containers

- **Corner Style:** rounded-card(10px)。
- **Background:** 卡面 `--surface`(暗 Ink Card / 亮 White Card)。
- **Shadow Strategy:** 静态无影(见 Elevation);浮层容器另叠 `.float`。
- **Border:** 1px 强 hairline。
- **Internal Padding:** 舞台不是卡(见 Layout);卡只剩 FeedTargets、加输出芯片、按钮、浮层等真正的容器。舞台组:组头行 40px(图标 + 名字,直接坐在地面上),行与行 hairline 分隔,输出行 48px,组间 24px 留白。

### Inputs / Fields

- **Style:** `.well` 凹陷场——凹底 + inset hairline 内缘,rounded-ctl;输入框、滑轨、日志账本、结果板、送入搜索框都是它。左栏的搜索是**一条 hairline 行**(无输入框),`/` 全局聚焦。
- **Focus:** 键盘焦点环 + accent;`ScrubReadout` 的可编辑提示线是常驻 1px 点线(静息 muted、hover/focus 升 accent)——hover-only 的 affordance 不存在。
- **数值控件:** `ScrubReadout`(拖 / 滚轮 / 方向键 / 键入,一次手势一次写入);**中性色 = 跟设备层走,accent + 点标 = 这条路由自己的覆盖**。
- **下拉是自研 combobox**(`Select`):焦点留在触发器 + `aria-activedescendant`,菜单是 `.float` 浮层;原生 `<select>` 不许回来。

### Navigation

- 标题栏键帽 28px(h-7)+ 13px 图标,活动视图由 `layoutId` 实底键滑行标记——⚠️ **未选中项 z-20、选中项 z-10**,否则白底滑行时压过相邻标签的字。设置分区**没有**滑动 pane:选中分区是静默中性填充(`bg-surface-hover`),行 `whileTap` 下压——accent 不花在「你在这里」。
- **键盘契约:** 菜单类(校准对话框、设置页 `Select`)收焦点、关闭后还给触发者;设置页的 `Select` combobox 走另一套(焦点留触发器)。

### Signature:信号词汇

- **`.led` 状态灯:** 6px 圆点;灭 = muted 30%,亮 = 语义色**平涂**(没有辉光)。变体只剩 `led-accent` / `led-error`。播放/静默、送入三态、日志等级、未读错误点——全项目只有这一种点状态语言,三态靠词不靠色。
- **`.jack` 插孔座:** 20px 方座(6px 圆角,不是胶囊)、细描边 + 微填充。调用点只有两处:加输出芯片(`PlugJack`,「+」)与送入插孔(「→|」)。主输出的「亮核座」已随角色词表格化离开路由行。
- **没有常驻循环:** 同心圆 `Ring`(`.con-ring*`)与 `.engrave` 随向导 / 诊断浮层的删除一起退役(2026-11-23),别搬回来;唯一的落位闪光(`OutputRow` 的 `landed`)是一次性动画。
- **DeviceGlyph:** 14px 描线硬件图形(耳机/音箱/显示器/同轴/通用),**只剩设置页 DelayRow**——舞台的行与芯片不画设备 glyph(14px 下是糊的)。

## Do's and Don'ts

### Do:

- **Do** 用明度分层做层级:卡片对地台整整一档,井比地台整整暗一档。
- **Do** 数字与标识符一律 `font-mono tabular-nums`(PID、ms、%、版本、exe、序号)。
- **Do** 全部动效取四条共享曲线(spring-tap / spring-glide / spring-route / fade);凡动 opacity/transform 的 motion 元素挂 `MAIN_THREAD_TRANSFORM`——入场退场都算。
- **Do** 常驻循环接 `useLiveness` 闸门,不可见/失焦/减动效时卸载。
- **Do** 空态说「还没东西」;枚举未返回前画占位(读取中),不说「没有程序在放音」。
- **Do** 不可逆动作两段确认,结果(清了几台 / 哪几台还钉着)写在按钮下面。
- **Do** 破坏性动作的**影响范围写进确认态标签**(「Confirm for all apps」/「确认（全部程序）」),不在静息态留一段常驻说明——说明只在按下前一刻出现,那一刻正是它有用的时刻。
- **Do** 读数只在**异常**时打印(「2 routes override this device」):为零就沉默,别在每一行重复同一句「没有」;行保持一行高,读数挂在行标题里,不另起一行。
- **Do** 两列的顶栏共用一条基线:舞台列头与左栏标题同为 40px(`h-10`),分组与列表的行也从同一高度起算。
- **Do** 每个视觉决定同时过 UX / DX / AX 三关;间距与圆角落在宪章标度上,令牌在 `index.css` 与 `tailwind.config.ts`。

### Don't:

- **Don't** 加渐变、发光、彩色阴影——都没有,保持为零;影子只给 `.float` 浮层,也别发明第二个影子令牌。
- **Don't** 用 backdrop-filter、液态玻璃、aurora 天幕、didone 字标——全部已删,不要复活。
- **Don't** 把栏头、组头、状态词做成 mono 大写机印——那是「仪器面板」味的来源;机印只服务记号。
- **Don't** 写句子于 10px;要读的字不小于 13px;即兴字号(9/10.5/11.5px)不许回来。
- **Don't** 在调用点现调弹簧参数——邻居弹得不一样看着像 bug;只用四条共享曲线。
- **Don't** 加第二个常驻循环或纯装饰动画——全项目只有同心圆的 live 脉冲一处;落位闪光是 one-shot,不许改成循环。
- **Don't** 用连线、画布、路由树表达路由——路由只由舞台表达一次(一块板 + 分段色带 + 角色词),没有第二份摘要。
- **Don't** 靛紫;第二枚强调色;emoji、感叹号、装饰性徽章;标语与次要注脚——页面靠说明才看得懂 = 布局的错,去改布局而不是补文字。
- **Don't** 靛紫之外的角色色与 accent 两族互借;虚线(已废);圆角与间距的标度外即兴(`rounded-[13px]`、`px-[18px]`)。
