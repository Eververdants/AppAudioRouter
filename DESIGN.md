---
name: App Audio Router
description: Windows per-app audio routing — an instrument on an ink ground, one amber signal, patch-bay honesty
colors:
  # ── Dark · Signal Ink（定稿世界,主题缺省口径）──
  ink-ground: "#101114"
  ink-shelf: "#15161a"
  ink-card: "#181a20"
  ink-raised: "#1f2228"
  ink-recess: "#0c0d10"
  ink-text: "#f0f1f4"
  ink-text-secondary: "#a6abb4"
  ink-text-muted: "#82878f"
  signal-amber: "#ff8a3d"
  signal-amber-hover: "#ffa05e"
  signal-amber-ink: "#201002"
  steel-blue: "#6fb3d8"
  feed-green: "#8cc98f"
  idle-slate: "#5a5f66"
  alarm-red: "#ee6a55"
  caution-amber: "#ffb168"
  hairline-ink: "#343a44"
  # ── Light · Cool Paper ──
  paper-ground: "#f5f6f7"
  paper-shelf: "#eceef0"
  white-card: "#ffffff"
  paper-text: "#1a1c1e"
  paper-text-secondary: "#545a61"
  paper-text-muted: "#666c73"
  signal-ember: "#c2410c"
  signal-ember-hover: "#9a3412"
  signal-ember-ink: "#ffffff"
  steel-blue-deep: "#3e7ca6"
  feed-green-deep: "#3e7d46"
  idle-slate-day: "#85898f"
  alarm-red-deep: "#bf3a2b"
  caution-amber-deep: "#9a5c12"
  hairline-day: "#d7dade"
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
    letterSpacing: "0.14em"
rounded:
  window: "12px"
  panel: "12px"
  card: "10px"
  ctl: "8px"
  seg: "6px"
  full: "9999px"
components:
  plate-card:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.card}"
  button-primary:
    backgroundColor: "{colors.signal-amber}"
    textColor: "{colors.signal-amber-ink}"
    rounded: "{rounded.ctl}"
  button-plate:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
  input-well:
    backgroundColor: "{colors.ink-recess}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.ctl}"
  chip-capsule:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.full}"
    height: "36px"
  float-sheet:
    backgroundColor: "{colors.ink-card}"
    textColor: "{colors.ink-text}"
    rounded: "{rounded.card}"
---

# Design System: App Audio Router

## Overview

**Creative North Star: "深夜信号台 (Signal Ink)"**

窗口是深夜里的一台仪器:近中性的**墨色地台**上,卡片浮起整整一个明度档,**琥珀橙是唯一的暖色**——它只亮在「正在发生」的地方。层级由明度分层与发丝线表达,不靠堆线框;影子只属于真正浮在版面之上的东西。亮色主题是同一台仪器在日光下:**冷纸**地台(工具的灰,不是咖啡馆的米色)、白卡,信号色换成烧橙——两套主题近中性平面、一档明度差的规则完全相同。这套界面的性格是**被握住的工具**:被握住的软矩形、按下缩小一口气(scale 0.96)、每个动作立即落地;它平实、诚实(失败直说哪台设备没声音)、且隐身——空闲即静止,界面上没有一个装饰性的循环。

**Key Characteristics:**

- 两套主题都是近中性平面:墨(dark)/ 冷纸(light);唯一的暖色是信号色
- 层级 = 明度分层 + hairline,不是线框堆叠;虚线一处都不存在
- 版面无影,影子是浮层的特权;辉光只作为 LED 信号出现
- 机印(mono 全大写宽字距)只服务记号;句子、栏头、组头是人话
- 插孔座表意(20px 圆座),从不画线、不画布;路由只由设备架表达一次
- 动效只报告状态,全部走四条共享曲线;常驻循环全项目仅一枚且被闸门看住
- 数字与标识符一律 mono tabular;角色的字色就是它的层

## Colors

一句话:一切表面都是近中性平面(墨或冷纸),唯一的暖色是琥珀信号色、亮在「正在发生」的地方;钢青蓝与送入绿是线路的身份,不是交互语义。CSS 变量的唯一事实来源在 `src/styles/index.css`(`:root` 与 `.dark` 两份),此处的值与它逐条对应。

### Primary

- **Signal Amber**(暗 #ff8a3d;亮色对应 **Signal Ember** #c2410c):唯一交互语义色——选中、待生效、焦点、悬停、主输出身份、LED 亮灯、meter 点亮全归它。暗色 hover 更亮(#ffa05e),亮色 hover 更深(#9a3412)。压在 accent 填充上的文字是 **accent-ink**(暗 #201002 深墨 / 亮 #ffffff)。

### Secondary(线路的三种身份,只画身份)

- **Steel Blue**(暗 #6fb3d8 / 亮 #3e7ca6):副本设备。2026-11-15 由沙金改为钢青蓝——橙、蓝、绿三路信号要一眼分开,包括色弱视角。
- **Feed Green**(暗 #8cc98f / 亮 #3e7d46):程序输入(送入线)。与 `--success` 共用同一枚值——「送进另一个程序」与「成功」本就是同一件事的两面。
- **Idle Slate**(暗 #5a5f66 / 亮 #85898f):无路由硬件;空同心环**故意不上色**——若每台设备都穿颜色,颜色就什么也说不出了。
- **Alarm Red**(暗 #ee6a55 / 亮 #bf3a2b):失败。**Caution Amber**(暗 #ffb168 / 亮 #9a5c12):「退化但未失败」的独立状态色,与角色色故意不同值。

### Neutral

- 暗:**Ink Ground** #101114(窗口地台)· **Ink Shelf** #15161a(次级平面)· **Ink Card** #181a20(卡片)· **Ink Raised** #1f2228(浮层抬面)· **Ink Recess** #0c0d10(凹陷井)· 文字三档 **#f0f1f4 / #a6abb4 / #82878f**(muted 对卡片 ≈4.6:1)· 强缘 **Hairline** #343a44 + 内缝 rgba(255,255,255,0.07)。
- 亮:**Cool Paper** #f5f6f7(地台)· **Paper Shelf** #eceef0 · **White Card** #ffffff · 文字三档 **#1a1c1e / #545a61 / #666c73**(muted 在白卡、井、纸面三种底上 12px 都过 AA)· 强缘 **Hairline** #d7dade + 内缝 rgba(0,0,0,0.08)。

### Named Rules

**「一枚信号色」规则。** 琥珀是唯一交互语义色;角色色(钢青蓝/送入绿/idle 石板)只画信号的身份,两族不许互借。靛紫永远不用。

**「先算对比度再落笔」规则。** 每一档文字色必须在其最差的底面上过 AA 才算数;把 muted 调回「在卡片上 3.9:1」的旧值就是一次回归。

## Typography

**Body Font:** Inter(本地打包可变 woff2,300–650,仅拉丁子集;CJK 回落 Microsoft YaHei UI / system-ui)
**Label/Mono Font:** JetBrains Mono → Fira Code → Consolas → monospace(不打包)
**Character:** 人的话用 Inter 句子式;机器的记号用 mono 全大写宽字距。两族分工严格,互相越界就是「仪器面板」味的来源。

### Hierarchy

- **Headline**(semibold 600,24/32,tracking-tight):页与分区的 h1、对话框标题——全应用只有这一档标题。
- **Title**(medium 500,15/22):卡头程序名、行标题、设置行标题。
- **Body**(regular,14/20 与 15/22):正文、消息、状态词。
- **Label**(13/18):meta 行、组头(medium)、列头——组头是人的话,用 sans 句子式大小写。
- **Micro**(mono 10/14,0.14em 字距,全大写):机印,经 `.engrave` 使用——只服务记号:步骤号、MAIN 徽章、版本号、PID、时间戳。

**「机印是记号不是句子」规则。** 栏头、组头、状态词是人话,不许机印化;每个组印一次,不许每行数据重复;任何要读的字不小于 13px,机印是唯一的 10px。

**数字一律 mono tabular:** PID、毫秒、百分比、版本号、exe 名、序号一律 `font-mono tabular-nums`。

## Layout

桌面单窗口应用:缺省 1280×820,最小 880×600;没有响应式断点——密度靠固定平面与明度档,不靠断点换形。

- **标题栏**:品牌 + 三枚导航键(路由 / 记录 / 设置,**左上**、品牌之后,键帽 28px 高、13px 图标);窗口键在右上;底部没有常驻状态栏。
- **路由视图**:左栏 `ProgramRail` 304px(行高 52px)→ 一条 hairline 凹槽(`groove-r`)→ 设备架;架内滚动内容封顶 `max-w-[960px]` 居中。程序卡内 grid `[28px_1fr_92px_88px_52px]`,卡头、列头、配对行三方共用这一份(数值对齐是承诺);配对行 48px、卡头带 44px、托盘 chip 36px。
- **设置页**:190px 分区导航 + 凹槽 + 右侧内容;每行「左标题右控件 + 下划线」,没有卡片、没有阴影。
- 节奏用 Tailwind 默认 4px 基距;行与行之间靠 groove hairline 分隔,卡内用软 hairline 缝。

## Elevation & Depth

版面是平的:深度靠**明度分层**表达——地台一个值、卡片整整亮一档,边缘靠 hairline 描边,不靠模糊。`.well` 是凹陷场(凹底 + `inset 0 0 0 1px` 内缘——那是缝,不是影子);`.plate` 浮起一档 + 强 hairline 描边,静态时无影;`.head-wash` 给卡头 3–3.5% 的一层洗,只够把标题和它的内容归成一组。

### Shadow Vocabulary

- **shadow-pop**(浮层全高程):亮 `0 12px 32px rgba(15,18,24,0.16), 0 2px 8px rgba(15,18,24,0.1)`;暗 `0 12px 32px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.4)`。
- **shadow-card**(1px 微影):亮 `0 1px 2px rgba(15,18,24,0.08)`;暗 `0 1px 2px rgba(0,0,0,0.35)`——给选中条、选中 pane 这类「临时抬起」。
- **LED 辉光**(`0 0 6px` 语义色 / 0.5):亮灯的信号,不是装饰;是界面允许自己的唯一 glow。

**「影子是浮层的特权」规则。** 版面之内永远无影;谁真正浮在整个版面之上(Toast、菜单、Tooltip、对话框、向导),谁才配 shadow-pop。唯一记录在案的豁免:标题栏的活动导航键帽与左栏的选中 pane 叠 `shadow-card`(1px 微影)——它们是「临时抬起」的选中态,不是装饰深度。`backdrop-filter` 永久禁用(WebView2 的 GPU 重采样成本);液态玻璃、aurora 天幕、霜化玻璃都已删除,不要复活。

## Shapes

半径是**阶梯**,不是自由变量:window 12 → panel 12 → card 10 → ctl 8 → seg 6,再加 `rounded-full`。形状语言是「被握住的软矩形」——比典型工具整整软一档;浮起的小控件是胶囊或真圆,同心圆家族一律真圆。连续曲率(`.cc`,`corner-shape: supercircle(2)`)是纯渐进增强,只上矩形面、不上真圆。hairline 分两族:强缘(卡片对房间的脸)与软缝(卡内行与行之间);边框就是 1px,不堆线框,虚线一处都不许有(分组框的虚线已废)。

## Components

### Buttons

- **Shape:** rounded-ctl(8px);全部非 Motion 按钮套 `.pressable`(按下 scale 0.96、0.15s ease 回弹;`prefers-reduced-motion` 时关闭)。Motion 按钮用 `whileTap` 得到同一手势——两种写法不许同住一个元素。
- **Primary:** accent 填充 + accent-ink 字,hover 换 accent-hover。用得少——它是唯一的信号,稀有就是它的表达。
- **Secondary / Plate:** `.plate` 卡底 + 强 hairline 描边,hover 换 `surface-hover`。
- **Ghost:** 透明,hover 浮现 `surface-hover`;破坏性且影响全局的动作一律 `ConfirmButton` 两段确认。
- **Focus:** 键盘焦点环永远可见;只给 hover 才现身的 affordance 一律算找不到。

### Chips

- **托盘 chip:** 胶囊 h-9(36px)`rounded-full`,`.plate` 底;内容是 14px DeviceGlyph 描线 + 设备名 + 插孔按钮。chip 是唯一常驻插孔——插上的设备从 chip「晋升」为卡。

### Cards / Containers

- **Corner Style:** rounded-card(10px)。
- **Background:** 卡面 `--surface`(暗 Ink Card / 亮 White Card)。
- **Shadow Strategy:** 静态无影(见 Elevation);浮层容器另叠 `.float`。
- **Border:** 1px 强 hairline。
- **Internal Padding:** 卡头 `.head-wash` 分区高 44px,卡内行 groove-b hairline 分隔,配对行 48px。

### Inputs / Fields

- **Style:** `.well` 凹陷场——凹底 + inset hairline 内缘,rounded-ctl;输入框、滑轨、日志账本、结果板都是它。
- **Focus:** 键盘焦点环 + accent;`ScrubReadout` 的可编辑提示线是常驻 1px 点线(静息 muted、hover/focus 升 accent)——hover-only 的 affordance 不存在。
- **数值控件:** `ScrubReadout`(拖 / 滚轮 / 方向键 / 键入,一次手势一次写入);**字色即层**:灰 = 跟设备层走,橙 = 这条路由自己的覆盖。
- **下拉是自研 combobox**(`Select`):焦点留在触发器 + `aria-activedescendant`,菜单是 `.float` 浮层;原生 `<select>` 不许回来。

### Navigation

- 标题栏键帽 28px(h-7)+ 13px 图标,活动视图由 `layoutId` 滑动 pane 标记;设置分区同一种手势(accent 淡底 + 左缘 2px 竖规)——背景是滑过来的,不是原地闪现。
- **键盘契约:** `role="menu"` 选择器打开时焦点进第一行、关闭时还给触发按钮(外部按下不还);设置页的 `Select` combobox 走另一套(焦点留触发器)。

### Signature:同心圆与仪表词汇

- **`.con-ring` 同心圆家族:** 外环说「它是什么」,`::after` 内芯说「在不正在响」,中间那圈空是必须的——main 是 accent 亮芯,copy 是钢青蓝,idle 空芯不上色。`-live::before` 的 2.2s 扩散环是**全项目唯一的常驻循环**,报告「正在出声」,必须走 `useLiveness` 闸门(窗口不可见 / 失焦 / 系统减动效时**卸载**,不是暂停)。
- **`.led` 状态灯:** 6px 圆点;灭 = 凹坑(inset 线,不是灰色),亮 = 语义色 + 收紧辉光。播放/静默、送入三态、日志等级、诊断状态——全项目只有这一种点状态语言。
- **`.jack` 插孔座:** 20px 圆座、细描边 + 微填充;亮芯 = 主输出的座位。patch bay 的点头,**不是连线**。
- **`.meter` 段槽:** 12px 高段槽;它是**设定值的可视化**,不是实时电平表——没有按秒推送的数据通路,画了就是撒谎。
- **DeviceGlyph:** 14px 描线硬件图形(耳机/音箱/显示器/同轴/通用),托盘 chip、程序卡行、设置页共用。

## Do's and Don'ts

### Do:

- **Do** 用明度分层做层级:卡片对地台整整一档,井比地台整整暗一档。
- **Do** 数字与标识符一律 `font-mono tabular-nums`(PID、ms、%、版本、exe、序号)。
- **Do** 全部动效取四条共享曲线(spring-tap / spring-glide / spring-route / fade);凡动 opacity/transform 的 motion 元素挂 `MAIN_THREAD_TRANSFORM`——入场退场都算。
- **Do** 常驻循环接 `useLiveness` 闸门,不可见/失焦/减动效时卸载。
- **Do** 空态说「还没东西」;枚举未返回前画占位(读取中),不说「没有程序在放音」。
- **Do** 不可逆动作两段确认,结果(清了几台 / 哪几台还钉着)写在按钮下面。

### Don't:

- **Don't** 版面内加阴影——影子只给 `.float` 浮层;也别发明 `--shadow-float` 这个名字。
- **Don't** 用 backdrop-filter、液态玻璃、aurora 天幕、didone 字标——全部已删,不要复活。
- **Don't** 把栏头、组头、状态词做成 mono 大写机印——那是「仪器面板」味的来源;机印只服务记号。
- **Don't** 写句子于 10px;要读的字不小于 13px;即兴字号(9/10.5/11.5px)不许回来。
- **Don't** 在调用点现调弹簧参数——邻居弹得不一样看着像 bug;只用四条共享曲线。
- **Don't** 加第二个常驻循环或纯装饰动画——全项目只有同心圆的 live 脉冲一处;落位闪光是 one-shot,不许改成循环。
- **Don't** 用连线、画布、路由树表达路由——插孔座表意,路由只由设备架表达一次,没有第二份摘要。
- **Don't** 靛紫;角色色与 accent 两族互借;虚线(已废);圆角阶梯外即兴(`rounded-[13px]`)。
