# 主题系统（专题）

> 本文是 [AGENTS.md](../../AGENTS.md) 的专题延伸。改颜色、圆角、阴影、材质类、`Ring`、任何视觉与动效之前先读这里。
> ⚠️ **色值不复制进文档**：唯一事实来源是 `src/styles/index.css`（`:root` 与 `.dark` 两份）与 `index.html` 的首帧内联副本（`--bg-primary` / `--text-primary`），以代码为准。

---

## 这套界面是什么：墨色地台上的信号台（2026-11-15「Signal Ink」定稿）

窗口是深夜里的一台仪器：**墨色地台**上浮着**卡片**，**琥珀橙**是唯一信号色，只在有话说的地方点亮。
层级靠**明度分层**表达，不靠堆线框；光影只属于真正浮在版面之上的东西。三个旧体系（「刻面板」的假机加工唇线、
大凹槽包住整个架子、engrave 满屏机器标签）都已退役，**别再搬回来**。

原语集中在 `src/styles/index.css`，组件只许用、不许现调：

- 使用 CSS variables 定义色板；`darkMode: 'class'`；切换走 `documentElement.classList.toggle('dark')`；
  偏好持久化到 `localStorage` + 首跑跟随系统（本构建暗色优先）。改色时 `:root` / `.dark` 两份定义与
  `--*-rgb` 镜像通道必须一起改（`--bg-primary` / `--text-primary` 在 `index.html` 里各有一份首帧内联副本，
  也要同步——三处一起动）。
- **两套主题都是近中性平面**：暗色是墨（地台 `#101114`，卡片 `#181a20`，井 `#0c0d10`），亮色是冷纸
  （`#f5f6f7` 地台 + 白卡，2026-11-15 第四轮由暖纸 `#f4f2ee` 转中性——工具的灰，不是咖啡馆的米色；
  面板与底**靠明度分层**）；accent 一枚信号色做全部交互语义；靛紫照旧不用。
- **版面无影，浮层有影**：`.well` / `.plate` / 卡片、行、栏一律无投影；影子是浮层的特权——
  **`.float`**（`--shadow-pop`）只给 Toast、Select 菜单、Tooltip、DiagnosticsSheet、DelayCalibration 这类
  真正浮在整个版面之上的表面，外加 `--shadow-card`（1px 微影）给选中条这类「临时抬起」的东西。
  ⚠️ `backdrop-filter` 照旧禁用（WebView2 GPU 重采样成本）；液态玻璃、`.aar-sky`、`.aurora`、
  didone 衬线标题全部已删，不要复活。
  ⚠️ 组件里不要为两个主题各写一遍颜色，更不要写裸色值——一律走令牌与 `-rgb` 镜像。
- **`.well`** — 凹陷场：`--surface-sunken` 底 + `inset 0 0 0 1px var(--hairline)` 内缘细线。用于输入框、
  导航滑轨、Switch 滑轨、日志账本、校准与向导的结果板。旧的「上切下唇」机加工阴影已删。
- **`.plate`** — 卡片：`--surface` 底 + `--hairline-strong` 1px 描边，静态版面内无影。设备卡、送入卡、
  按钮、Toast、对话框、向导示意图卡都是它；要浮就再叠 `.float`。
- **`.led`** — 信号灯：6px 圆点；灭 = 凹坑，亮 = 语义色 + 收紧辉光（`0 0 6px …/0.5`）——**辉光是信号，
  不是装饰**。色变体 `led-accent / led-feed / led-warn / led-error`。播放/静默、送入三态、日志等级、
  诊断状态、未读错误点——**全项目只有这一种点状态语言**。
- **`.engrave`** — 机印：mono + 10px（`text-micro`）+ 全大写 + **0.14em** 字距 + muted。
  ⚠️ **用量纪律是这套设计的命（第四轮收紧）**：机印只服务**标识符**——引导卡步骤号、MAIN 徽章、
  版本号、PID、时间戳这类本来就是记号的东西。**栏头、组头、状态词不是机印**：它们是人的话，
  用 sans `text-xs`（组头加 `font-medium`）+ muted + 句子式大小写（`rack.colProgram` 等列头值
  因此从 "DEVICE" 改回 "Device"）。2026-11-15 之前「栏头/组头/状态词都用机印」的旧口径已废——
  那是「仪器面板」味的来源；**每个组说一次、不许每行重复**的纪律照旧，句子与程序名依旧不许用它。
  ⚠️ 字号阶梯五档：`micro 10 → xs 13 → sm 14 → base 15 → lg 24`（2026-11-15 第三轮把阅读档整体上调一档——
  界面读作产品而非仪器面板；`micro` 不动，print is print）。
  `micro` 只许经 `.engrave` / 同形 mono 标签用，不许写句子；任何要读的字不小于 `xs`。
  即兴尺寸（9 / 10.5 / 11 / 11.5 / 15px 等）已清空，别再添。
- **`.meter`** — 计量槽：几何集中（段高 12px、缝 2px、`meter-lit` / `meter-notch`）。它是**设定值的可视化**，
  不是实时电平表——没有按秒推送的数据通路，画了就是撒谎。2026-11-15 起副本行的份额带一枚 3px 细条 gauge
  （`DeviceCard`/`ProgramCard` 的 share 单元格内联画法），填充随层上色：橙 = 这条路由自己的覆盖，灰 = 设备层；
  延迟是带符号值，不画。DeviceGlyph（`lib/deviceIcon.tsx`）按设备名启发式给硬件一枚 14px 描线 glyph
  （耳机/音箱/显示器/同轴/通用），托盘 chip、程序卡行、设置页 DelayRow 共用——它是「这是什么硬件」的形状，
  不是交互控件。
- **`.jack`** — 插孔座：20px 圆座，细描边 + 微填充；主输出的座亮核（`.jack-lit`）。它是 patch bay 的点头，
  **不是连线**——表格带插孔，永远不带线。`rack/PlugJack` 是它唯一的按钮化封装（设备卡与托盘 chip 共用，
  带选中预亮态）。
- **分隔线** `.groove-b` / `.groove-r`：**素 hairline**（`var(--hairline)`，两主题各一条 rgba）。
  旧的「切痕 + 受光唇」双线已删——深度是明度的事，不是线的。`.head-wash` 是卡头分区（暗 `白 3%`、亮 `黑 3.5%`）。
- **连续曲率** `.cc`：`@supports` 里的 `corner-shape: supercircle(2)`，纯渐进增强；别用到真圆上。
- **`.hit`**：小于 24px 的可点目标加 4px 透明命中边。**`.pressable`**：非 Motion 按钮的下压（scale 0.96）；
  ⚠️ 与 `whileTap` **不许同住一个元素**。
- **圆角是阶梯**（`tailwind.config.ts`）：`window 12 → panel 12 → card 10 → ctl 8 → seg 6`，再加 `rounded-full`。
  Signal Ink 的形状语言是「被握住的软矩形」，比旧梯（10/8/6/3/2）整体软一档。别在调用点写
  `rounded-[13px]`；浮起的小控件是胶囊或真圆；同心圆家族一律真圆。
- **投影令牌**：`--shadow-pop`（浮层）与 `--shadow-card`（微影），Tailwind 侧 `shadow-pop` / `shadow-card`。
  `--shadow-float` 这个名字不存在，也不要发明。
- **角色色 `--type-*` 四枚，画出来的只有三枚**（primary 主输出 / mirror 副本 / feed 送入输入）。
  ⚠️ mirror 自 2026-11-15 起是**钢青蓝**（暗 `#6fb3d8` / 亮 `#3e7ca6`）——旧的沙金色与橙太近，
  三路信号（橙/蓝/绿）要一眼分开。`--type-idle` 只在 `Ring` 的 `idle` 音上出现，那枚空环**故意不上色**。
  角色色只画**信号的身份**；**交互语义只归 accent**（选中、待生效、焦点、悬停），两族不许互借。
  ⚠️ `--warning` 是状态色，不是角色色，与 `--type-feed` 故意不同值。
- **暗色文字三档都要过 AA**：`--text-muted #82878f` 对卡片 `#181a20` ≈ 4.6:1（12px 可读的底线）。
  调色板时先算对比度再落笔，别把 muted 调回「在卡片上 3.9:1」的旧值。
- **字体的家底就两份**：`Inter`（正文与标题，本地 woff2，字标/标题加收紧字距）+ `JetBrains Mono` 系
  （数字与机印，不打包）。数字与标识符（PID、ms、%、版本、exe、序号）一律 `font-mono tabular-nums`。
- **`.con-ring*` 同心圆家族**：外环说"它是什么"，`::after` 内芯说"在不正在响"，中间那圈空是必须的。
  `-live::before` 的扩散环是全项目**唯一**的常驻循环，报告"正在出声"，必须走 `useLiveness` 闸门
  （窗口不可见 / 失焦 / 系统减动效时**卸载**，不是暂停）。e2e（`liveness.spec`）钉着 `.con-ring` /
  `.con-ring-live` 类名，改名两边一起。
  ⚠️ 常驻循环仍然**只有这一个**。配对行落位的那一下橙色闪光（`DeviceCard` 的 landed flash）是 one-shot
  动画——报告「路由已生效」后即卸载，不是循环，也不许改成循环。
