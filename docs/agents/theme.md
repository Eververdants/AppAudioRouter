# 主题系统（专题）

> 本文是 [AGENTS.md](../../AGENTS.md) 的专题延伸。改颜色、圆角、阴影、材质类、`Ring`、任何视觉与动效之前先读这里。
> ⚠️ **色值不复制进文档**：唯一事实来源是 `src/styles/index.css`（`:root` 与 `.dark` 两份）与 `index.html` 的首帧内联副本（`--bg-primary` / `--text-primary`），以代码为准。
> 设计系统的**结构化令牌表**（frontmatter，供工具与 agent 消费）在根目录 [DESIGN.md](../../DESIGN.md)——它的值与本篇、与 `index.css` 逐条对应，改令牌两处一起动。

---

## 设计宪章（2026-11-20 定稿，六条硬规则）

目标形态是 Linear 官网或苹果备忘录的那种干净：**目标简单、设计简单、实现简单**。这六条是检查任何视觉决定的最高标准，下面的原语是它们的落地；冲突时以宪章为准，拿「好看」换掉任何一条的决定不落地。

1. **中性优先，强调色最多一枚。** 层级来自明度对比（地台 → 卡 → 凹面 → 文字三档），主操作用墨色反转（`--primary-fill`），强调色只有一枚（accent）承担全部交互与活跃信号——「最多一枚」的意思是它是**一次性设计决定**（改 `index.css` 两份 + `index.html`），不是每个页面可以自选的第二种颜色；角色没有色相，三枚强调色、彩色徽章不回来。
2. **禁渐变、禁发光、禁彩色阴影。** 全项目没有一处 gradient / drop-shadow / text-shadow（2026-11-20 扫过，保持为零）；`.led` 是平涂不是辉光；唯一的投影 `--shadow-pop` 是灰黑两档。光晕、彩色投影、「发光的灯」不回来。
3. **间距只用 4 / 8 / 12 / 16 / 24 / 32 px。** padding / margin / gap 一律落在 4px 标度的这六档上（Tailwind 的 `gap-1/2/3/4/6/8`、`px-2/4/8`…），任意值间距（`px-[18px]` 这类）不许。行高与宽度是**尺寸**不是间距，不在这一条的管辖里（40/48 的行、220px 的搜索框走各自的理由）。⚠️ **组内间距 < 组间间距**：同一组内用 8px 的 gap 加一条 hairline 分行，组与组之间用色带换底加分隔线——间距必须说得清「这两行是一伙的、那一行不是」，否则先改布局再谈间距。
4. **圆角只用 6 / 10 / 16 px，嵌套是算术：外圆角 = 内圆角 + 内边距。** 对应 `ctl` / `card` / `panel` 三枚令牌（16px 的面板装 10px 的卡、10px 的卡留 4px 内距装 6px 的控件）。`rounded-full` 只给**天生圆形**的东西——指示器（`Ring`、`.led`）与开关（`Switch` 的胶囊轨道）；行、卡、按钮、标签不许做成胶囊。
5. **同一列元素共用左边缘。** 跨组对齐由共享网格保证——舞台是 `rack/grid.ts` 的 `ROUTE_GRID`（列头、路由行、预览行三方一网格，数值对齐是承诺），设置页与日志各有自己的列；正文与列表行左缘起排，数字列右对齐且 `font-mono tabular-nums`，动作列靠右缘。随手 `pl-3` / `pl-4` 地「看齐」不算对齐——先问它属于哪一列，列的左缘只有一个值。
6. **一套线性图标；说明文字极简。** 图标只用 `ui/Icon.tsx` 的集合（线性描边、统一 strokeWidth、`aria-hidden`），不引入第二套、不用 emoji。仅有的两处例外：标题栏的品牌 logo（src/assets/app-icon.png，唯一一张位图）与 `DeviceGlyph`（硬件形状，只剩设置页 DelayRow）。文案禁感叹号、禁装饰性徽章。说明文字只留三类：**失败的原因**（含后端原话的 `detail`）、**值来自哪一层**（层词 `rack.layerRoute` / `rack.layerDevice`）、**没有内容时这一刻的状态**（空态三态）。标语、引导句、重复标签、次要注脚一律不加——**如果一个页面非得靠说明才看得懂，去改布局，不是补文字**。

**每个决定同时过三关才落地**：UX（用户读得快）、DX（下一个人改得动——令牌在 `index.css`、网格在 `grid.ts`、曲线在 `motion.ts`，调用点不许现调）、AX（读屏听得出——图标 `aria-hidden`、控件有名字、状态变化进 live region）。三关全过；「好看」换掉其中一关 = 不落地。

---

## 这套界面是什么：中性纸面上的一枚信号色（2026-11-20 定稿）

窗口是一张纸：**中性色阶**承担全部层级（地台、卡片、凹面、文字三档），**accent 蓝是唯一的信号色**，主按钮用**墨色反转**而不是 accent。「Signal Ink」时代的琥珀橙 accent、三枚角色色（`--type-*`）、`.head-wash` 卡头分区、`--shadow-card` 微影、`window` / `seg` 两档圆角、发光 LED 都已退役，**别再搬回来**。

原语集中在 `src/styles/index.css`，组件只许用、不许现调：

- 使用 CSS variables 定义色板；`darkMode: 'class'`；切换走 `documentElement.classList.toggle('dark')`；
  偏好持久化到 `localStorage` + 首跑跟随系统（`index.html` 的内联引导脚本在首帧前落定主题与语言）。
  改色时 `:root` / `.dark` 两份定义与 `--*-rgb` 镜像通道必须一起改（`--bg-primary` / `--text-primary` 在
  `index.html` 里各有一份首帧内联副本，也要同步——三处一起动）。
- ⚠️ **主题切换有 260ms 交叉过渡**（`theme-fade`，`useTheme` 挂到 `documentElement`，260ms + 60ms 后摘下；
  reduced-motion 跳过）：没有它，文字与地台在同一帧瞬移而 body 独自缓动，读作闪屏而不是切换。
  类和计时器都**故意放在模块级**——设置页（唯一选主题的地方）可能中途卸载，计时器跟着死会把类留在根上，
  拖慢之后每一次 hover。选择「已经站着的主题」不加类。
- **两套主题都是中性平面**：亮色是纸（地台 `#f6f6f7`、卡 `#ffffff`、凹面 `#f0f0f2`），暗色是墨
  （地台 `#0d0e10`、卡 `#161719`、凹面 `#090a0b`）；层级靠**明度分层**，不靠线框堆叠。
  accent 亮 `#2f5bd7`（对白 5.7:1，能承载白字）暗 `#8aa4ff`；error 亮 `#b42318` 暗 `#f2776a`。
  靛紫照旧不用（暗色 accent 的淡蓝是选定值，不是滑坡，别把它「改纯」）。
- **主按钮是墨色反转，不是 accent**：`--primary-fill` / `--primary-fill-hover` / `--primary-ink`
  （亮 = 墨底白字，暗 = 白底墨字）。蓝是**状态色**，不是号召色——「主要动作」与「活跃信号」两族不许互借。
- **颜色只在一处说话**：accent = 交互语义与活跃信号（选中、焦点、悬停、送入线、正在出声的灯与环）；
  error = 错误。没有第三种信号色：**角色不再有色相**——行首的角色词（Main / Copy / System）是 muted 的文字，
  不是彩色徽章。
- **版面无影，浮层有影**：`.well` / `.plate` / 卡、行、栏一律无投影；影子是浮层的特权——
  **`.float`**（`--shadow-pop`）只给 Toast、Select 菜单、Tooltip、DiagnosticsSheet、SyncAssistant 这类
  真正浮在整个版面之上的表面。`--shadow-card` 已删，Tailwind 侧也没有 `shadow-card`；不要发明第二个影子令牌。
  ⚠️ `backdrop-filter` 照旧禁用（WebView2 GPU 重采样成本）；液态玻璃、`.aar-sky`、`.aurora`、
  didone 衬线标题全部已删，不要复活。
  ⚠️ 组件里不要为两个主题各写一遍颜色，更不要写裸色值——一律走令牌与 `-rgb` 镜像。
  ⚠️ **透明修饰符只能加在 `rgb(var(--x-rgb)/…)` 令牌上**：纯 `var()` / `rgba()` 颜色后面加 `/50`，
  Tailwind 会**静默丢掉整个类**（不报错、类不生效）。
- **`.well`** — 凹陷场：`--surface-sunken` 底 + `inset 0 0 0 1px var(--hairline)` 内缘细线。用于输入框、
  Switch 滑轨、日志账本、校准与向导的结果板、FeedTargets 的搜索框。旧的「上切下唇」机加工阴影已删。
- **`.plate`** — 卡片：`--surface` 底 + `--hairline-strong` 1px 描边，静态版面内无影。按钮、
  Toast、对话框、向导示意图卡、FeedTargets、加输出芯片都是它；要浮就再叠 `.float`。
- **`.led`** — 信号灯：6px 圆点；灭 = muted 30%，亮 = 语义色**平涂**——**没有辉光**（收紧辉光是上一版的
  事，别搬回来）。色变体只剩 `led-accent / led-error`（`led-feed` / `led-warn` 已随角色色退役；
  送入线的活跃与非活跃都走 accent / muted 两态）。播放/静默、送入三态、日志等级、诊断状态、未读错误点——
  **全项目只有这一种点状态语言**。
- **`.engrave`** — 机印：mono + 10px（`text-micro`）+ 全大写 + **0.12em** 字距 + muted。
  ⚠️ **用量纪律**：机印只服务**标识符**——向导步骤号、版本号这类本来就是记号的东西。**栏头、组头、
  状态词不是机印**：它们是人的话，用 sans `text-xs`（组头加 `font-medium`）+ muted + 句子式大小写。
  「栏头/组头/状态词都用机印」的旧口径已废——那是「仪器面板」味的来源；MAIN 徽章已随角色词表格化退役。
  ⚠️ 字号阶梯五档：`micro 10 → xs 13 → sm 14 → base 15 → lg 24`（阅读档整体上调后未再动；
  `micro` 不动，print is print）。
  `micro` 只许经 `.engrave` / 同形 mono 标签用，不许写句子；任何要读的字不小于 `xs`。
  即兴尺寸（9 / 10.5 / 11 / 11.5 / 15px 等）已清空，别再添。
- **`.jack`** — 插孔座：20px 方座（6px 圆角，**不是胶囊**），细描边 + 微填充。现在的调用点只有两处：
  加输出芯片上的 `PlugJack`（+）与 FeedTargets 行的送入插孔（→|）。主输出的「亮核座」随角色词表格化一起
  离开了路由行（`.jack-lit` 只剩向导示意图卡在用）——它不是路由行的控件，别把它装回行首。
- **分隔线** `.groove-b` / `.groove-r`：**素 hairline**（`var(--hairline)`，两主题各一条 rgba）。
  旧的「切痕 + 受光唇」双线已删——深度是明度的事，不是线的。
- **连续曲率** `.cc`：`@supports` 里的 `corner-shape: supercircle(2)`，纯渐进增强；别用到真圆上。
- **`.hit`**：小于 24px 的可点目标加 4px 透明命中边。**`.pressable`**：非 Motion 按钮的下压（scale 0.96）；
  ⚠️ 与 `whileTap` **不许同住一个元素**。
- **圆角**：见宪章第 4 条——三枚令牌 `ctl 6` / `card 10` / `panel 16`，嵌套是算术；`rounded-full` 只给指示器与开关。
- **投影令牌**：只有 `--shadow-pop`（浮层），Tailwind 侧 `shadow-pop`。
  `--shadow-float` / `--shadow-card` 这两个名字不存在，也不要发明。
- **`Ring` 的形状语言**（`.con-ring*` 同心圆家族）：外环说"它是什么"，`::after` 内芯说"在不正在响"，
  中间那圈空是必须的。tone 三枚全走中性家族：`main` = accent（**唯一有色的一枚**——它是当前选中程序的
  路线）、`copy` = muted 半透、`idle` = 空芯；旧的角色色环已删。
  `-live::before` 的扩散环是全项目**唯一**的常驻循环，报告"正在出声"，必须走 `useLiveness` 闸门
  （窗口不可见 / 失焦 / 系统减动效时**卸载**，不是暂停）。e2e（`liveness.spec`）钉着 `.con-ring` /
  `.con-ring-live` 类名，改名两边一起。
  ⚠️ 常驻循环仍然**只有这一个**。输出行落位的那一下 accent 闪光（`ProgramCard` 的 landed flash）是
  one-shot 动画——报告「路由已生效」后即卸载，不是循环，也不许改成循环。
- **`DeviceGlyph`**（`lib/deviceIcon.tsx`）：按设备名启发式给硬件一枚 14px 描线 glyph
  （耳机/音箱/显示器/同轴/通用），**只剩设置页 DelayRow 一处**——舞台的行与芯片不画设备 glyph
  （14px 下是糊的），它是「这是什么硬件」的形状，不是交互控件。
- **字体的家底就两份**：`Inter`（正文与标题，本地 woff2，字标/标题加收紧字距）+ `JetBrains Mono` 系
  （数字与机印，不打包）。数字与标识符（PID、ms、%、版本、exe、序号）一律 `font-mono tabular-nums`。
- **暗色文字三档都要过 AA**：`--text-muted` 对卡片是 12px 可读的底线。调色板时先算对比度再落笔，
  别把 muted 调回「在卡片上不到 4.5:1」的值。
