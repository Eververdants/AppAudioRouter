# AGENTS.md — App Audio Router

> 协作规范。所有贡献者（含 AI agent）必须遵守。
> 本文件只保留**常驻规范与红线**；专题细节在 [docs/agents/](docs/agents/)，改到哪块先读哪篇（见下方索引）——里面的每条 ⚠️ 都是踩过的坑，改动前读，别凭印象删。

---

## 项目概述

Windows 平台「每应用音频路由」工具。Tauri v2 + React + TypeScript + TailwindCSS + Motion。

核心能力：枚举有音频会话的进程、枚举渲染设备、**即插即用**地把一个或多个（勾选框/Ctrl+点击多选）程序路由到一台或多台设备（多设备时第一台为主设备，其余通过进程回环复制，支持同步启动、按设备延迟补偿以对齐蓝牙、按设备音量以平衡响度；每一步都立即落地、撤销卡兜底），**把一个程序的输出送进另一个程序的输入（2.3.0 起）**，自动记忆路由与送入规则、两张列表随 Core Audio 变化实时更新、托盘常驻与开机自启、单实例（再次启动只唤出已有窗口）、**应用内检查并安装更新（2.5.0 起；安装器关掉进程之前先把手上的端点与音量交还，见 [update.md](docs/agents/update.md)）**。

**硬性约束：无任何第三方 exe 依赖。** 所有音频操作由 Rust 直接调用 Windows Core Audio API。「送入程序」因此**不自带虚拟声卡**：它经回环驱动提供的一对端点（播放侧 + 录音侧）转接，端点对在设置页里由用户指定；未配置时送入规则照记，但保持静默并在舞台上说明原因。

---

## 技术栈

| 层级     | 技术                                          |
| -------- | --------------------------------------------- |
| 桌面框架 | Tauri v2                                      |
| 前端     | React 19 + TypeScript (strict)                |
| 样式     | TailwindCSS v3 (utility-first, CSS variables) |
| 动画     | Motion (`framer-motion`)                      |
| 构建     | Vite v6                                       |
| 包管理   | pnpm                                          |
| Rust     | edition 2021, `windows` crate (官方)          |

---

## 专题文档索引（docs/agents/，按需读）

| 文档                                       | 什么时候读                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| [state.md](docs/agents/state.md)           | 改 `routerStore`、路由 / 送入 / 记忆 / 撤销、延迟、音量（份额 / 主输出 / 源电平）、显示名、图标     |
| [background.md](docs/agents/background.md) | 改托盘 / 单实例 / 自启 / 启动提示、`notifications.rs`、`duplication.rs`、`routing.rs`（端点分配）   |
| [board-ui.md](docs/agents/board-ui.md)     | 改 `rack/DeviceRack` / `ProgramRail`、舞台行与行内数值、组头布局、设置页布局 |
| [theme.md](docs/agents/theme.md)           | 改颜色、圆角、材质类（`.well` / `.plate` / `.led` / `.engrave` 等）、`Ring`、任何视觉与动效；**设计宪章六条硬规则在其顶部**；结构化令牌表在根目录 [DESIGN.md](DESIGN.md) |
| [processing.md](docs/agents/processing.md) | 给处理链加任何东西（stage / chain / 作用域 / 延迟 / 电平的词都定义在这里），或写 2.5.0 起的处理器   |
| [acceptance.md](docs/agents/acceptance.md) | 发版前、或大改动后自查                                                                              |
| [update.md](docs/agents/update.md)         | 改自动更新 / 发版流程、`update.rs`、签名密钥、三处版本号、NSIS 与 MSI 的取舍                          |

---

## 目录结构

```
AppAudioRouter/
├── src-tauri/                # Rust 后端
│   ├── tauri.conf.json       # Tauri 配置 + capabilities（能力文件只有 main.json 一份）
│   └── src/
│       ├── main.rs             # 入口：注册命令 + 关闭拦截（托盘常驻）+ 显示看门狗 + 退出前交还端点分配与主输出音量
│       │                       #   （这三个交还函数在更新安装前被 update.rs 再调一次——那条退出不经过事件循环）
│       ├── commands.rs         # Tauri 命令（invoke handler）的模块根 + commands/ 子模块：
│       │                       #   discovery / routes / release / feeds / tuning / taps / calibration /
│       │                       #   memory / identity / outcomes / shell / diagnostics（信号路径快照 +
│       │                       #   报告落盘）/ profile（配置打包）（main.rs 的 generate_handler! 按这个路径写）
│       ├── tray.rs             # 托盘图标 + 菜单（菜单标签由前端下发以跟随语言）
│       ├── update.rs           # 自动更新：update_check / update_install + update-progress 事件；
│       │                       #   安装前同步交还端点、音量、窗口几何（安装器用 process::exit(0) 结束本进程，
│       │                       #   RunEvent 一次都不来），见 docs/agents/update.md
│       ├── autostart.rs        # 开机自启：HKCU\...\Run，启动带 --hidden
│       ├── install.rs          # 启动提示判定（建窗口之前）+ install-state.json
│       ├── single_instance.rs  # 单实例：命名互斥 + 命名事件（第二次启动唤出已有窗口）
│       ├── platform.rs         # 这台 Windows 是什么：注册表读 OS build，20348 门槛的运行时判断
│       ├── config.rs           # 配置持久化（app_data_dir 下各 json）的模块根 + config/ 子模块：
│       │                       #   file_io / route_memory / route_rules（路径模式 → 设备列表，Rust 侧匹配）/
│       │                       #   delays / device_volumes / source_volumes /
│       │                       #   primary_volumes / feed_memory / feed_carrier / app_settings /
│       │                       #   window_state（主窗口几何：位置/大小/最大化，恢复前按显示器校验）/ profile（全部记忆与调音打成一个带 schema_version 的包，导入先备份）
│       │                       #   （与 TS 配对的四枚常量仍**声明在根文件**，types.test.ts 按这个路径读它）：
│       │                       #   route-memory（exe→设备列表）/ device-delays / device-volumes（设备份额）/
│       │                       #   primary-volumes（主输出音量）/ source-volumes（源电平）/ feed-memory / feed-carrier /
│       │                       #   app-settings（close_to_tray 等 Rust 侧设置）
│       └── audio/
│           ├── devices.rs       # 设备枚举（渲染 + 捕获两个数据流共用走法）
│           ├── capabilities.rs  # 端点能力：混音格式（采样率/声道/掩码/样本格式）+ 共享格式探测，按设备缓存
│           ├── sessions.rs      # 会话枚举 + 显示名装配（窗口标题 → FileDescription）
│           ├── process_meta.rs  # 窗口标题 / FileDescription / 图标提取（按路径缓存命中，miss 不缓存）
│           ├── routing.rs       # 每应用端点槽 25/26 读写 + PinnedRoutes（渲染/捕获两本账）的模块根 + routing/：
│           │                    #   policy（AudioPolicyConfig vtable 与设备 id 包装）/ guard（谁不许被路由）/
│           │                    #   slots（按程序的认领顺序）/ pins（两本账）/ endpoints（那扇门与归还走法）
│           ├── duplication.rs   # 进程回环 → 多设备复制引擎（源静默后停放）+ 规范 f32 信号 + 每源电平估计的模块根 + duplication/：
│           │                    #   format（捕获格式跟随主设备 + 规范 f32 重写）/ chain（源链与分支链 + 延迟账本）/
│           │                    #   metering / mirror / shared / registry / manager / start / capture /
│           │                    #   render / pump / drift（时钟漂移：backlog 水位 PI + 分数插值读环，±2ms 带外才一次性
│           │                    #   落回 target）/ mix / activation / inventory / primary_volume + tests/（含 30 分钟
│           │                    #   100ppm soak 的验收）
│           │                    #   （LATENCY_TARGET_MS 仍**声明在根文件**）
│           ├── calibration.rs   # 同步校准的两套播放器（模块根：时钟、TONE_BURST_MS、NO_RUN_TOKEN）+ calibration/：
│           │                    #   state（单跑闸门与世代计数，两个播放器共用）/ schedule（节拍串与两个 click 波形）/
│           │                    #   endpoint（两个播放器共用的格式决定：被服务路由的引擎捕获格式，否则系统默认；
│           │                    #   打开走 render_open）/
│           │                    #   player + pump（逐台节拍串 → calibration-tone 事件）/
│           │                    #   audition（全设备同格脉冲 + 每台补偿可播放中调整，→ audition-ended）
│           ├── render_open.rs   # 全应用唯一的共享模式渲染客户端打开走法：激活 → 探测 → 裸开/带转换的次序与回退 →
│           │                    #   事件句柄 / 服务 / 缓冲深度（镜像与校准两个播放器共用，别开第二份）
│           ├── levels.rs        # 每源电平表（只回 1 秒内的读数）
│           └── notifications.rs # COM 通知线程 → audio-changed / session-activity 事件的模块根 + notifications/：
│                                #   callbacks（三个 COM 回调）/ absence（缺席台账）/ walk（枚举走法）/ engine（sync）/ thread
├── src/                      # React 19 前端
│   ├── components/
│   │   ├── rack/                    # 舞台：路由唯一被表达的地方（即插即用；2026-11-20 晚档起是地面上的连续表格）
│   │   │                           #   DeviceRack（舞台根：订阅 store、读 model、sticky 列头 + 分组渲染）/ model（纯函数
│   │   │                           #   buildStageModel：分组/排序/可加设备的数据契约，组件只渲染它）/ ProgramCard（路由组：
│   │   │                           #   组头行 + 输出行 + 加输出行）/ ProgramBand（组头行：图标/名字/发声灯/源增益）/
│   │   │                           #   OutputRow（一条输出行：角色词/设备/延迟/份额/动作，新列改 grid + 这里）/ ProgramPreview
│   │   │                           #   （未路由选中组的预览行）/ OutputAddRow（选中组内的加输出芯片行，无可见标签）/ PlugJack
│   │   │                           #   （芯片上的插上按钮）/ SelectionStrip（多选条）/ FeedTargets（程序输入组）/
│   │   │                           #   grid（ROUTE_GRID 列网格 + StageRow 布局组件；网格串必须保持完整字面量，Tailwind 扫描依赖它）
│   │   ├── ProgramRail.tsx         # 左栏程序列表（单行：名字 + 去处；单击单选；行首勾选框/Ctrl+点击多选；底部「全部回默认」）
│   │   ├── SyncAssistant.tsx       # 同步校准助手（两处入口：路由组组头、设置页「延迟补偿」；窗口级浮层，state 在 store 的 syncOpen）
│   │   │                           #   四屏：选输出 → 节拍测量 → 方案（测量/建议补偿，点行改基准）→ 试听微调（全设备脉冲、
│   │   │                           #   ± 步进、按住听原始、恢复推荐）→ 一次写入
│   │   │                           #   + calibration/：hooks/useCalibrationRun（逐台节拍轮次、runId/runToken 守卫、
│   │   │                           #   计窗、中位数、基准）/ useAudition（试听 run 的生死与实时改值）/ useDialogKeys /
│   │   │                           #   SelectDevices / MeasureScreen / PlanScreen / ListenScreen / PickRow /
│   │   │                           #   constants / types / measure / runToken
│   │   ├── Toast.tsx               # 瞬态提示：路由与送入的撤销入口，加上「你刚要做的事没做成」（全项目唯一）
│   │   ├── SettingsPage.tsx        # 设置独立页面（标题栏里的一个位置，无返回按钮；左分区导航 + 右内容）+
│   │   │                           #   settings/：Rail / 五个分区 / Row / Block / DelayRow / RememberedChip /
│   │   │                           #   duplicatedExecutables / icons / hooks
│   │   ├── LogPanel.tsx            # 活动记录（导航第二视图：过滤 / 复制 / 行级等份灯）
│   │   ├── TitleBar.tsx            # 窗口的顶栏：品牌 + 三枚视图键（左端，layoutId 白底键滑行）+ 最小化/最大化/关闭
│   │   ├── StartupWizard.tsx       # 升级向导（全新安装没有）：先问「是否继承以前的设置」，旧版可能留下固定端点时再加一屏清理
│   │   ├── ui/                     # Icon（唯一图标集）/ ProcessIcon / Switch /
│   │                               #   SegmentedControl / Select（自研下拉，带 data-owns-escape）/ ScrubReadout /
│   │                               #   StepButton / ConfirmButton / DelayStepper / Spinner
│   │   ├── settings/               # 设置页的五个分区、Rail、Row/Block/DelayRow/RememberedChip 与 hooks/
│   │   ├── calibration/            # 同步校准的四屏、两条 hook、useDialogKeys 与常量
│   ├── hooks/                # useTheme / useLanguage / useDelayValue / useBackendEvent /
│   │                         #   useProgramRoutes（把程序的账摊到它名下所有进程）
│   ├── stores/               # Zustand store：routerStore.ts 只剩 create 与两个订阅 + router/：
│   │                         #   types/（按域的 State+Actions 切片）/ pure/（无状态助手）/ slices/（动作工厂）/
│   │                         #   gates.ts（模块级并发闸门，每个只声明一次）/ initial.ts / liveness.ts
│   │                         #   （store 的测试按域分成 routerStore.<域>.test.ts，共用 src/test/routerHarness.ts）
│   ├── i18n/                 # en.json + zh-CN.json（键集合有对称测试保护）
│   ├── lib/                  # invoke / delay / routes（程序级归属查询）/ motion（共享动效曲线）/
│   │                         #   icons / carrierDetect（回环驱动探测）/ productionGuards / types / window / deviceIcon
│   └── styles/index.css      # Tailwind 入口 + CSS variables（色板唯一事实来源）
├── docs/agents/              # 专题规范（state / background / theme / board-ui / processing / acceptance，按需读）
├── DESIGN.md                 # 设计系统的结构化令牌表（frontmatter）+ 概览；值与 src/styles/index.css 逐条对应，改令牌两处一起动
├── docs/roadmap-v2.md        # 现行执行稿 · 密版 · Hifi 优先（2026-12-12：2.5.0 透明可控 + 本地控制面；2.6 EQ+分频；4 次发布 + 2 周闸门）
├── docs/hifi-beta-program.md # Hifi 志愿者招募/内测方案（渠道 / 招募贴 / 筛选 / 测试脚本 / G0 开门条件）
├── docs/hifi-beta-survey.md  # 现阶段只做招募问卷（13 题，程序未就绪）；验证问卷与应用内提示等程序能跑后再做
├── docs/roadmap.md           # 历史基线与证据档案（§7 有 2.4.0 外壳选定与发布后实际形状的两条追记）；docs/g1-spike.md 是 G1 spike memo
├── docs/images/              # README 截图
├── e2e/                      # Playwright E2E（假 Tauri IPC 桥 + README 截图脚本）：spec 按问题分文件
│                              #   （routing / inspector / programme / feeds / failures / keyboard / layout /
│                              #   settings / memory / calibration / display-name / language / rules / startup /
│                              #   theme / win10 …），
│                              #   tauri/ 桥按 src-tauri/src/commands/ 的家门分模块，bridge.ts 仍是唯一入口
└── AGENTS.md                 # 本文件
```

---

## 代码规范

### TypeScript / React

1. **严格模式**：`tsconfig.json` 启用 `strict: true`、`noUncheckedIndexedAccess: true`
2. **类型导出**：所有公共类型必须显式 `export type`
3. **函数组件**：使用 `React.FC<Props>` 或普通函数签名，禁止使用 `any`
4. **Hooks 规则**：遵守 Rules of Hooks，不在条件/循环中调用
5. **命名**：
   - 组件：`PascalCase` (`ProgramRail.tsx`)
   - Hooks：`use` 前缀 (`useTheme.ts`)
   - 工具函数：`camelCase`
   - 常量：`SCREAMING_SNAKE_CASE`
   - 类型/接口：`PascalCase`，**不**加 `I` 前缀
6. **Tailwind**：优先 utility class，禁止自定义 CSS 类（除非通过 `@apply` 或 CSS variables）。间距与圆角落在设计宪章的标度上（[theme.md](docs/agents/theme.md)：间距 4/8/12/16/24/32、圆角 6/10/16，任意值 `-[…]` 不许）
7. **动画**：统一使用 Motion 组件，禁止手写 `@keyframes`（除非 Motion 无法实现）。spring 与时长一律取 `lib/motion.ts` 的四条共享曲线——`SPRING_TAP`（微交互）/ `SPRING_GLIDE`（有位移的元素）/ `SPRING_ROUTE`（路由动作本身）/ `FADE`（纯透明度），**不要在调用点现调参数**：邻居之间弹得不一样看着像 bug，不像设计。`main.tsx` 的 `MotionConfig reducedMotion="user"` 已全局跟随系统「减少动态效果」，新增动画不必各自判断。
8. **动效只用来报告状态**：动画要说明一件正在发生的事（视图切换、下划线迁移、设置分区换页、路由已生效、程序正在出声），纯装饰的无限循环一律不加。
   ⚠️ **凡是动 opacity/transform 的 motion 元素一律挂 `MAIN_THREAD_TRANSFORM`**（`lib/motion.ts`，恒等 `transformTemplate`）——**入场和退场都算，tween 和弹簧都算**。
   Motion 的 WAAPI 路径在动画结束的那一帧先同步拆掉动画、批量样式提交却晚一帧，元素会闪回内联基态：退场的眨一下眼、纯入场的在落定那一刻整块闪没一帧再回来（从设置页切回工作区时整页闪就是这个）。别以为弹簧安全：framer 11 的弹簧经 `linear()` 缓动同样上 WAAPI。主线程动画每帧都提交内联样式，没有旧值可回落；纯 layout 动画（`layoutId` 迁移）与 SVG 不必挂。
9. **当前没有常驻循环**：`Ring` 与 `useLiveness` 已随 2026-11-20 改版删除，节点看板时代的「线上的流动虚线」也早已移除——不要为"正在出声"再加一处脉冲或流动。**若将来重新引入任何常驻循环，必须接一道卸载式闸门**：窗口不可见、失去焦点、或系统要求减少动效时它**卸载**（不是暂停）——静止的界面不产生任何重绘。一个后台窗口里每帧重算的滤镜与重绘，代价落在 WebView2 的 GPU 进程上。闸门是 hook 而不是 CSS，不接就等于没有；`reducedMotion="user"` 管的是入场与交互动画，与常驻循环不重叠。
10. **导入顺序**：React → 第三方 → 别名 → 相对路径，各组间空行

### Rust

1. **Edition**：2021
2. **错误处理**：使用 `thiserror` 定义错误类型，命令返回 `Result<T, String>`
3. **命名**：`snake_case`（函数/变量）、`PascalCase`（类型）、`SCREAMING_SNAKE_CASE`（常量）
4. **COM 安全**：所有 COM 调用封装在 `unsafe` 块中，外层提供安全抽象
5. **日志**：使用 `log` crate（`info!`, `warn!`, `error!`），不 `println!`
6. **注释**：所有 `pub` 项必须有 `///` doc comment；`unsafe` 块必须有 `// SAFETY:` 注释

### 提交规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/)：`feat` / `fix` / `refactor`（无行为变化）/ `style` / `docs` / `chore` / `perf` / `test`。

**禁止一次提交堆积大量文件。** 每个提交聚焦单一变更，控制在合理 diff 范围内。

---

## 红线速查

每条都对应一次真实的回归或被否掉的设计；理由与细节在括号里的专题文档，**拿不准就先读那篇**。

**身份与归属**（[state.md](docs/agents/state.md)）

- 所有键按 **exe**：路由、记忆、源电平、端点、图标。显示名只是显示层——不进任何键、不进 `sessionSignature`，`exe_path` 永不出 Rust。
- 一个 exe 只路由一个进程（取最小 pid）。**渲染与捕获是两个数据流**：`PinnedRoutes` 两本账，`stop_route` 只清渲染侧（再由 `resume_feed_taps` 给送入单独起一条 tap-only 引擎）；只有「重置每应用音频输出」与退出会两流一起清。
- 送入与设备路由是两类：记忆两份互不依赖；送入是**附加的一路**（引擎把同一份音频写进载体，源程序的设备输出不动，代价是送入侧多约 60–100 ms）。落地是**即插即用**的同一条：送入插孔（`FeedTargets` 行上的 `+`）作用于**选中集**，一次手势经 `addFeedsToTarget` 落地全部线缆，错误合流成一张卡，**撤销与设备路由共用同一张 Toast**——一次手势一枚快照（`offer: 'feed'`，2026-11-15 起），Undo 走 `removeFeed` 整批放下；线上的 ✕ 立即断开并丢弃过期快照。送入目标**不要求有音频会话**：目标端解析走窗口应用池（会话列表 ∪ `list_window_apps`），送入组的第二层只经搜索到达，空查询不铺开。
- 上报类结构（`ActiveRoute.device_ids` / `latency_ms`）一律平行数组、等长同序。

**端点分配**（[background.md](docs/agents/background.md)）

- 写端点的路径必须三步闭环：**写 → 登记 `PinnedRoutes` → 停止时归还**；四条归还路径（停止 / 退出 / 清扫 / 重置）缺一不可。
- 清除只走槽 25 的 null HSTRING（按 pid 一条一条清，才能读回校验）；槽 27 `ClearAll...` **禁止使用**——它不经 pid、清完也逐条核对不了。
  ⚠️ 但**别把它写成"只有 ClearAll 会碰到用户手设的分配"**：本应用的「重置每应用音频输出」同样分不出谁写的——它把每个挂着音频会话、又没有被本应用路由的程序（含同 exe 的兄弟）渲染与捕获两条流一起放开，里面**包含用户在音量合成器里手设的那些**。文案与验收条目都必须按这个口径说，不许暗示它是外科手术（见 [background.md](docs/agents/background.md)）。
- 清除后必须读回校验，Windows 拒绝时要报出仍固定在哪台设备，不许假装成功。
- 系统关键进程只在 `audio::routing` 的 `set_process_default_endpoint_flow`（`routing/endpoints.rs`，渲染与捕获两条写入流共用的入口，只有两个包装器能调它）被拦住，别开第二条 COM 写入路径。

**刷新与引擎**（[background.md](docs/agents/background.md)）

- **全项目没有轮询定时器**：列表靠 `audio-changed`（COM 回调）；对齐是一次性动作；延迟读数靠 `reconcileActiveDuplications()` 在事件点重建——**每一条改动引擎生死的路径都要跟一次**，包括"以为会起、结果一台都没落地"那条（完整调用点清单见 [background.md](docs/agents/background.md)）。
- **COM 指针只能活在通知线程**（MTA 独占，禁止 `unsafe impl Send`）。
- 源静默后**停放**镜像客户端，不许退回「一直写静音」（风扇投诉的来源）；新增停放点必须在被唤醒侧接 `wake()`；每处等待都要能说出自己是被什么唤醒的。

**音量与延迟**（[state.md](docs/agents/state.md)）

- 两个音量轴不许混：**设备份额**（副本响度，只能衰减）≠ **主输出音量**（会话音量 5–100，停止/退出时归还原值）。禁止绕过 `update_primary_volume` 写会话音量、给未路由的程序调会话音量、拿会话音量做设备间平衡。
- **份额是两层，延迟只有一层**：份额的设备层是这台设备自己的值，路由层是"这条路由的这份副本"的覆盖（舞台行写它）；生效值 = 覆盖 ?? 设备值，**UI 永远显示当前值来自哪一层**（舞台行的层词、设置页的覆盖计数）。写回设备值时覆盖必须**消失**而不是存成第二份——两份同一个数字迟早各漂各的。延迟一台设备一个数（设置页、同步校准与舞台行写的是同一个值，2026-11-21 起无路由覆盖层）。引擎读生效值；设备层改动按每条路由的生效值推送，不许把覆盖踩掉。
- 控件按角色出现，结构说了算：主输出没有延迟行、单设备路由没有任何控件，「变淡地画」也算违规；`lib/engineRole.ts` 已删，别搬回来。
- 成对字面量**只有 `src/lib/types.ts` 一个家**，别再"记住两个文件"：`src/lib/types.test.ts` 直接读 Rust 源码逐条比对
  （TS ↔ Rust：`SOURCE_LEVEL_MAX` 400 ↔ `config::SOURCE_VOLUME_MAX`、`PRIMARY_VOLUME_MIN` 5 ↔ `config::PRIMARY_VOLUME_MIN_PERCENT`、
  `PRIMARY_VOLUME_MAX` 100 ↔ `config::SOURCE_VOLUME_NEUTRAL`、`DELAY_MAX_MS` 10000 ↔ `config::DELAY_MAX_MS`、
  `LATENCY_TARGET_MS` 60 ↔ `audio/duplication.rs` 同名常量），**任何一边漂移就是一条测试红**，不再等人来肉眼对两种语言。
  ⚠️ 同一个测试还扫遍 `src/` 禁止第二处声明——组件里就地写一份数字就是它要抓的形状；`knownDuplicates` 白名单只准缩短，不是许可证。
  `lib/delay.ts` 只是把两枚延迟常量**转发**出去（数值仍在 `types.ts`）。主输出音量的上限**就是**源电平的中性值（同一枚 Rust 常量），两条轴不许当成一条改。

**记忆与撤销**（[state.md](docs/agents/state.md)）

- 撤销是一个快照不是栈；记忆跟着撤销走（重路由用原 `remember` 标志，撤到空的那一条清掉的是这次 apply 写下的记忆；普通的 `stopRoute` 不动记忆，只认领 `autoRestoreDecided` 挡自动恢复）。
- 自动恢复「一个 pid 只试一次」的 Set **故意不按存活清理**；`restoreRememberedRoutes` 必须排在 `releaseStaleRoutes` 之后。
- **路由规则排在记忆之后**：路径匹配在 Rust（`matched_rule` 搭会话载荷，`exe_path` 永不出 Rust）、落地在前端 `restoreRuleRoutes`——与记忆恢复同一条队列、同一枚 `autoRestoreDecided`、同样 `remember: false` 不写记忆；exe 带记忆条目时规则一律不碰；规则应用不进撤销快照，删规则不停它已应用的路由（细节见 state.md 的规则小节）。

**路由页与前端**（[board-ui.md](docs/agents/board-ui.md)）

- 路由只由**舞台**（`rack/DeviceRack`）表达，别在别处画第二份（树 / 状态条 / 常驻文字摘要 / 胶囊）。**舞台是地面本身的连续表格（2026-11-20 晚档改版：无板、无卡、无色带）**：组 = 组头行（图标 + 名字；选中组带发声灯与源增益，无标签）+ 它的输出行（行间 hairline，首行免线），**组间靠 24px 留白 + 组头归属**（组头距首行 8px < 距上组 24px），不再有底色带、板块、组边框。⇄（换主输出）与 ✕（拔出）在**行尾动作列**，单输出路由的 ✕ 走两段确认（它是整条路由唯一的出口）。导航只有路由 / 记录 / 设置三枚键（**在顶栏左端**，品牌之后）。底部**没有**常驻 status bar。
- **加输出的芯片在选中组内部**（`OutputAddRow`：每台可插设备一枚芯片，无可见标签——芯片自身就是「还能去哪」），没有独立托盘货架、没有 per-card 菜单（`AddOutput` 已删）。芯片**只排除路由里已有的设备**（`routedPids` 那条列表；未路由程序「被听到的那台」是读数不是去处，芯片留着——否则音频服务把一个程序列在两个端点上时整排芯片会被过滤光，程序在舞台上无处可插），且只出现在 `selectedPids[0]` 的那组；**选中的未路由程序是预览组**（角色 System + 它此刻在的输出，`heardDevices` 优先、系统默认兜底），组头行与路由组共用 `ProgramBand`，整行没有任何控件。
- **路由即插即用（2026-11-14 起，两段式已删）**：`patch.ts` 三动词——插上（作用于**选中集**）、拔出 / 换主输出（作用于那一 (设备, 程序) 对，与选中无关）、拔光即整条停止（可撤销）。**动作二分**是这套交互的红线：给「拔出」接上选中集、或给「插上」去掉它，都是把两种手势搅在一起。没有 apply 按钮，没有 ASSIGNED/AVAILABLE 提案语言；每个动作一枚撤销快照，撤销卡兜底。
- 批量 = **显式多选**（行首勾选框 / Ctrl+点击），左栏单击永远替换为单选——「不同程序不同路由」是默认路径，不是要躲的坑。行末的批量小开关已删，别搬回来。**选中条只在多选（或选中的会话已消失）时出现**——单选由它的组命名；「全部回默认」在**左栏底部**（`routedCount > 0` 时才有的 ConfirmButton）。
- 舞台没有固定宽度、没有画布、没有连线：左栏 320px + 一块居中舞台（内容 `mx-auto max-w-[960px]`），输出行高 48，栏与舞台之间是 `--groove` 画出的凹槽（`.groove-r`），组内分隔用 hairline；sticky 列头必须 `bg-bg-primary`（`bg-primary` 不是有效类，透明列头会漏字）。**别再把 `lib/stage.ts` 那套几何请回来**——文件已删，`alreadyApplied` 也随两段式一起删了。
- 数值的字色就是它的层：**中性 = 跟着设备走，accent + 点标（`OverrideMark`）= 这条路由自己的覆盖**（`ScrubReadout` 的 `neutral` 传 `!overridden`）。别把 `neutral` 退回"值等于默认点"——那会让两件事共用一个颜色，用户就看不出这个数是谁的。延迟与份额只在副本行出现（程序要有两路输出），主输出行只有程序音量。
- 左栏搜索是**一条 hairline 行**（无输入框、无凹坑），`/` 全局聚焦，过滤支持 PID；发声灯是 `ProgramBand` 组头上的静态 `.led`（亮 = 在出声，灭 = 不在），只有两态，不是循环脉冲，也没有行尾状态列。左栏选中高亮是**实底 + 行首竖规**，不是胶囊。
- **失败分两条路**：用户刚发起、却没做成的事走 `raiseError`（Toast 里一条 `role="alert"`，同时照常写 error 日志）；后台读取失败**只**写日志——开机时三份数据谁先到不由人，全举起来等于应用一开口就在抱怨。撤销卡不许被复用成错误提示，错误卡没有按钮。
- **键盘要能走到每一个入口**：会自己打开的菜单（如设置页的 `Select` combobox 与向导）按各自规矩收焦点还焦点；会自己卸载的输入控件（`ScrubReadout` 键入态）必须把焦点交回宿主；只有滚动条能到的区域要挂 `tabIndex`。
- 已删不复活：**节点看板（`NodeStage` + `nodeStage/*`）与底部调音条**、液态玻璃、自由画布、路由树、设备表格、同心圆舞台、`SourceLevelDial`、`shell/Sidebar`、`StatusBriefing`（「直说」浮层）、**「现状」页（`BriefingPage`）**、**整页诊断（`DiagnosticsPage`）与诊断浮层（`DiagnosticsSheet`）**、**「程序电平」独立分区**、**输出分配表与两段式计划/生效（`OutputTable` + `applyRoute`）**、**已路由胶囊（`RoutedCapsule`）**、**行末批量小开关（`MiniToggle`）**、**托盘芯片货架与 per-card 添加输出菜单（`AddOutput`）**（[board-ui.md](docs/agents/board-ui.md) 有完整清单）；`tauri-plugin-*` 见「安全注意事项」。

**视觉与文案**（[theme.md](docs/agents/theme.md) 的「设计宪章」）

- **中性优先，强调色最多一枚**（accent；主操作是墨色反转不是 accent），层级靠明度对比。**禁渐变、禁发光、禁彩色阴影**——唯一的投影 `--shadow-pop` 是灰黑两档。
- **间距只用 4 / 8 / 12 / 16 / 24 / 32 px**（padding / margin / gap；任意值间距不许；行高宽度是尺寸不在此列），且**组内间距 < 组间间距**。**圆角只用 6 / 10 / 16 px，嵌套是算术：外圆角 = 内圆角 + 内边距**；`rounded-full` 只给指示器与开关。
- **同一列元素共用左边缘**：跨组对齐走共享网格（`rack/grid.ts` 的 `ROUTE_GRID` 三方一网格），数字右对齐 `font-mono tabular-nums`；随手 pl-x「看齐」不算对齐。
- **一套线性图标**（`ui/Icon.tsx`，aria-hidden；例外仅品牌 logo 与 `DeviceGlyph`），文案禁 emoji、禁感叹号、禁装饰性徽章；**说明文字只留三类**——失败的原因（含后端原话）、值来自哪一层（层词）、空态三态。标语 / 引导句 / 次要注脚一律不加；**一个页面非得靠说明才看得懂 = 布局的错，去改布局而不是补文字**。
- 每个视觉决定同时过三关：UX（读得快）/ DX（令牌、网格、动效曲线都有家，调用点不现调）/ AX（读屏听得出）——「好看」换掉其中一关 = 不落地，也不许弄坏任何现有的行为与测试。

---

## CI/CD

两条流水线，职责不同（以 `.github/workflows/` 里的 `ci.yml` / `release.yml` 为准）：

- **CI（`ci.yml`）：任意 push + 所有 PR 都跑**，四份作业，Node 钉 `24`、pnpm 钉 `10`：
  `frontend-check`（ubuntu：`pnpm install --frozen-lockfile` → `pnpm fmt:check` → `tsc --noEmit` → `pnpm build`）、
  `unit-test`（ubuntu：`pnpm test`）、`e2e-test`（ubuntu：装 chromium 后 `pnpm test:e2e`，失败时上传 playwright 报告）、
  `rust-check`（windows：`cargo fmt -- --check` → `cargo check` → `cargo clippy -- -D warnings` → `cargo test`）。
  ⚠️ **CI 的 clippy 没带 `--all-targets`**：测试目标只被 `cargo test` 编译、不被 clippy 把关，所以测试代码里的 lint 只有本地跑
  `cargo clippy --all-targets -- -D warnings` 才看得见（第二轮就是用它发现过 `config.rs` 的问题）。
  ⚠️ `pnpm fmt:check` 是**第一道门**，格式化没跑就等于 CI 红。
  ⚠️ **`e2e/` 不是免检区**：`tsconfig.json` 的 `include` 里有 `e2e` 与 `playwright.config.ts`，所以假 Tauri IPC 桥也被
  `tsc --noEmit` 类型检查；prettier 的 glob 同样含 `e2e/**/*.ts` 与 `playwright.config.ts`，所以那里也要过 `fmt:check`。
  假桥必须复刻真后端的拒绝与事件顺序——桥放宽了，绿的测的就不是这个产品。
- **发布（`release.yml` + `publish.yml`）：确认后发版。** 打 tag `v*` 后 `release.yml` 先跑 `cargo audit`（ubuntu，钉版本），
  audit 过了才由 `tauri-action` 在 windows-latest 上 `pnpm tauri build` 出安装包（**MSI 与 NSIS 两种**）并建 **draft** release
  （`releaseDraft: true`）——到此为止，不会公开发布。真正的发布是第二个 workflow **`publish.yml`**（`workflow_dispatch`，
  传入 tag 名）：在 **Actions 页对它点 "Run workflow"** 就是确认，它校验该 tag 的 release 确实还是草稿，然后原地转正式并标记
  latest。任何别的方式（去 Release 页手动发布也可以，殊途同归）都要有人确认这一下。
  release 正文是写死在 `release.yml` 里的，改了功能口径记得同步它。
- **版本号有三处字面量**：`package.json`、`tauri.conf.json`、`src-tauri/Cargo.toml`（锁文件跟着走）。UI 显示的版本来自 `vite.config.ts` 注入的 `__APP_VERSION__`——取自 `package.json`，所以前端没有第二处要改；两份 README 里的版本徽章/速查表也算，发版时一起看。

---

## 安全注意事项

- `capabilities/main.json` 里那几条 `core:window:allow-*` 约束的是**核心命令**。本项目**不带任何 Tauri 插件**：`tauri-plugin-store` / `@tauri-apps/plugin-store` 与 `@tauri-apps/plugin-shell` 从头到尾没人调用，已于 2026-09-29 连同 `store:default` 权限一并移除——设置全部走自有的 `app-settings.json` 或 localStorage，别再为了"以后可能用"加回来。新增权限时先确认权限名与前端调用对得上（`allow-toggle-maximize` ↔ `toggleMaximize`），对不上会被前端吞成一条 `console.warn`。`generate_handler!` 注册的应用自有命令不受 ACL 约束，加命令不用改能力文件。
- 能力文件只有 `main.json` 一份：`tauri.conf.json` 的 `capabilities: ["main"]` 是**过滤器**，写了名字之后该目录下其它文件全部静默失效。改完必须 touch `build.rs` 才会重新编译进策略。
- 禁止在前端拼接 shell 命令
- Rust 端 COM 调用必须校验输入（device_id 格式、pid 范围）
- 每应用端点分配的清除只走槽 25 的 null HSTRING（按 pid，一条一条，能读回校验）；槽 27 的 `ClearAll...` 不经 pid、清完无从逐条核对，禁止使用。**但"禁 ClearAll"不等于"本应用只清自己写的"**：Windows 那侧的记录没有作者字段，`PinnedRoutes` 只是本轮进程的内存账，所以 `reset_pinned_endpoints` 放开的是**每个挂着音频会话、又没有被本应用路由**的程序（渲染与捕获两条流一起）——里面必然包含用户在音量合成器里手设的那些。任何文案、注释与验收条目都不许把它说成"只清旧版本留下的记录"
- 系统关键进程的路由必须在 `audio::routing` 的 `set_process_default_endpoint_flow`（`routing/endpoints.rs`，渲染与捕获两条写入流共用的那个入口，只有两个包装器能调它）被 `routing_refusal` 拒掉，别在别处另开写入路径；槽 25 的 `set_persisted_default` 只是裸调用，从它旁边另起一路就等于绕过这道拒绝；**读不出进程名也一并拒绝**——受保护的那些进程恰恰是普通权限打不开的
- 配置文件写入路径限定在 `app_data_dir`，禁止写任意路径
- 开机自启是本项目唯一写注册表的地方，且只写 `HKCU`（当前用户）的 `Run` 值、只改自己的 `AppAudioRouter` 条目：不碰 `HKLM`，不需要管理员权限
- 前端永不传 URL：`open_carrier_download` 只收驱动 key（映射在 `commands/shell.rs` 的 `CARRIER_PAGES`），`open_help_page` 只收文档 key（映射在 `HELP_PAGES`），页面都经 `ShellExecuteW` 的 open 动词交给浏览器关联

---

## 开发命令

```bash
# 安装依赖
pnpm install

# 开发模式（热重载）
pnpm tauri dev

# 类型检查
pnpm typecheck          # 即 tsc --noEmit

# 格式化（prettier，含 tailwind 类排序）
pnpm fmt                # 写
pnpm fmt:check          # CI 里那道门

# 构建
pnpm tauri build

# 单测（Vitest）
pnpm test

# E2E（Playwright，假 Tauri IPC）
# playwright.config.ts 的 webServer 会自己起 `pnpm dev --port 1420`（本地复用已在跑的），不用手动开
pnpm test:e2e

# 重拍 README 的两张截图（按需要手动跑，平时会被 skip）
# 输出 docs/images/app-audio-router-{light,dark}.png，1120×720 @2x（跟随 tauri.conf 默认窗口）
# 画面由 e2e/tauri/graph.ts 的脚本化音频图驱动，所以换机器也一致
CAPTURE_SCREENSHOTS=1 pnpm exec playwright test e2e/screenshots.spec.ts

# Rust 检查
cd src-tauri && cargo check

# Rust 单测
cd src-tauri && cargo test

# Rust 格式化
cd src-tauri && cargo fmt -- --check

# Rust lint（CI 跑的是这一条）
cd src-tauri && cargo clippy -- -D warnings

# 本地把关测试代码（CI 的 clippy 不带 --all-targets，见「CI/CD」）
cd src-tauri && cargo clippy --all-targets -- -D warnings
```
