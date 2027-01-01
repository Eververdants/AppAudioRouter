# 后台常驻、实时刷新与端点生命周期（专题）

> 本文是 [AGENTS.md](../../AGENTS.md) 的专题延伸。改托盘、单实例、自启、启动提示、通知线程（`notifications.rs`）、复制引擎（`duplication.rs`）、端点分配（`routing.rs`）之前先读这里；每条 ⚠️ 都是踩过的坑。

---

## 后台常驻与实时刷新（2.1 起）

### 托盘（`tray.rs`）

- 托盘图标**常驻**：左键开关窗口（`show_menu_on_left_click(false)`），右键菜单五项：显示/隐藏、打开设置、开机自动启动（勾选态跟注册表）、停止全部路由、退出。后三项只发一条 `tray-menu` 事件（`open-settings` / `toggle-autostart` / `stop-all`）给**前端**执行——状态在 store 里，Rust 只报"点了哪个"（「打开设置」额外把窗口叫出来再转发）。`Quit` 走 `app.exit(0)`，是托盘这个菜单里唯一会拆掉复制引擎的出口（**更新安装是另一条退出**，它连事件循环都不经过，见本节末尾）。
- ⚠️ 交还端点分配与主输出音量的地方**同时接 `RunEvent::ExitRequested` 与 `RunEvent::Exit`**（`main.rs` 的 `on_run_event` → `release_pinned_routes`），这不是重复：**注销与关机根本不经过 `ExitRequested`**（事件循环当场被销毁），一个开机自启、被签退杀掉的应用若只等前者，会把每个被路由的程序永久钉在它替用户选的那台设备上。两处用的登记是**取走**（`take_all`）而不是读，所以后到的那个事件看到空账本直接返回，不会二次触碰音频服务。退出都会经过这两处之一。
  ⚠️ **更新安装是第三条出口，而且两条 RunEvent 都不来**（2026-12-14）：updater 在 Windows 上启动安装器之后直接 `process::exit(0)`，事件循环被跳过，`on_run_event` 一次都不跑——两个 `RunEvent` 也就都等不到。所以 `update.rs` 在 `install()` 之前**同步**调同一组函数（`end_any_calibration` / `flush_window_state` / `release_pinned_routes`，都因此是 `pub(crate)`）。缺这一步，更新会把每个被路由的程序永久钉死在这一版选的设备上。细节与"为什么不能用 `download_and_install`"见 [update.md](./update.md)。
- 菜单标签是**原生控件**，读不到 i18next → 由前端在挂载和语言切换时调 `set_tray_labels`，一次给全六样：`show` / `openSettings` / `autostart` / `autostartChecked` / `stopAll` / `quit`（勾选态也在这里下发，与 store 从注册表读回的 `autostart` 同源，菜单与设置页因此不会各说一套）。不要指望 Rust 侧自己翻译，也不要用 `set_menu()` 换整个菜单（换完托盘的事件路由就不再认那些条目）。
- `close_to_tray` 存在 `app_data_dir/app-settings.json`，**默认 false**：发版不该悄悄改掉老用户按 X 的语义。为 true 时 `main.rs` 的 `WindowEvent::CloseRequested` 里 `api.prevent_close()` + `hide()`。
- 这个判断在 **Rust**，所以设置必须在后端。**只有 Rust 需要知道的设置才进 `app-settings.json`**——主题/语言/步进仍然走 localStorage，别顺手搬过去。
- 新增 Tauri 命令**不需要**动 `capabilities/`：ACL 只管插件命令，`generate_handler!` 注册的应用自有命令默认可调（`apply_route` 等一直没有权限条目就是证据）。要改的是窗口按钮那类，见 AGENTS.md 的「安全注意事项」。

### 单实例（`single_instance.rs`）

第二个实例会和第一个抢配置文件与音频设备，而后面每一步都假设自己独占这两样。

- 两个内核对象：`Local\AppAudioRouter.SingleInstance` 命名互斥判"是否已经在运行"，`Local\AppAudioRouter.ShowWindow` 命名事件让第二次启动**请求已有窗口显示出来**。用 `Local\` 是因为它是每个登录会话一份，RDP 的另一个会话各跑一个互不干扰——音频引擎本来就是按会话走的。
- 守卫在 `setup()` 里**最先**执行（读配置、建托盘、起通知线程之前），拿不到互斥就 `app.handle().exit(0)` 并直接返回：第二次启动不能碰任何配置或音频状态。返回的 guard 交给 `app.manage()` 持有到进程结束。
- 第二次启动的语义是"把窗口叫出来"，不是"没反应"——托盘常驻的应用没有别的答案。第一个实例的 watcher 线程等到事件后调 `tray::reveal()`。
- 事件**先于**互斥创建：`CreateEventW` 是按名字打开已有对象的，所以和第一个实例抢跑的那次启动依然唤得到同一个对象。判定依据是 `CreateMutexW` 成功但 `GetLastError() == ERROR_ALREADY_EXISTS`（`Ok` 路径不会动 getLastError，所以这里可靠）。
  ⚠️ **调用前必须 `SetLastError(ERROR_SUCCESS)`**（2026-10-11）：`CreateMutexW` 成功创建新对象时**不保证**把 last-error 清零，而本线程更早的调用可能留下过一个 `ERROR_ALREADY_EXISTS`——那样**第一个实例**会误判"已经有人跑着"并当场退出。清零只影响本线程的 last-error 槽，是这条判定唯一可靠的前提。
- 唤窗的观察线程在**窗口还没建出来**时不能退休（`continue` 而不是 `return`）：第二次启动抢在第一次启动的窗口之前到达正是这条事件存在的理由；auto-reset 事件只在被 signal 时唤醒，所以即使窗口最终没出现也不会空转。
- 创建互斥失败只 `warn!` 并**以无守卫方式继续启动**：单实例是防打架，不是安全边界，绝不能因为一个内核对象建不出来就拒绝启动。
- 手写而不用 `tauri-plugin-single-instance`，理由与 `autostart` 同款：插件为一次 `CreateMutexW` 带来一对需要版本锁步的 npm/Cargo 依赖。**不要把插件加回来。**

### 开机自启（`autostart.rs`）

- 直接写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `AppAudioRouter` 值，命令行固定带 `--hidden`。**不引入 `tauri-plugin-autostart`**：那要多一个 npm 包、一条 capability 和一次版本锁步（CLI 会因 Cargo/npm 的 minor 不一致直接拒打包），而插件干的也就是同一次注册表写入。
- `get_autostart` 读注册表而不是配置文件：注册表是唯一真相，用户在任务管理器里删掉启动项，开关必须跟着变。
- 每次启动调 `repair_if_drifted()`：已注册但路径与当前 exe 不一致（安装目录被移动过）就重写。开机静默失败比报错难查得多。
- `--hidden` 的语义有**两处**消费者：`main.rs` 跳过显示看门狗，前端 `isSilentLaunch()` 为真时不调 `revealMainWindow()`。只改一边就会出现「开机弹窗口」或「开机后再也打不开」。

### 实时刷新（`audio/notifications.rs`）

- 设备/进程列表由后端事件 `audio-changed`（`{ devices: bool, sessions: bool }`）驱动，仍然**没有轮询**——注册的是 COM 回调，不是定时器。
- ⚠️ **COM 指针只能活在通知线程里**。windows-rs 0.58 的接口既不是 `Send` 也不是 `Sync`：本模块用「一个 MTA 线程独占所有指针，回调只往 `mpsc` 丢一条消息」来避免 `unsafe impl Send`。想把 `IMMDeviceEnumerator`/`IAudioSessionNotification` 塞进 `app.manage()` 之前先想起这条。
- 三种回调缺一不可：`IMMNotificationClient`（端点增删/默认切换/属性变化）、`IAudioSessionNotification`（**只报新建**）、`IAudioSessionEvents::OnStateChanged`（会话消亡**与声活动**）。少了最后一种，进程列表会永远留着早就停止播放的程序。`Inactive`（暂停但会话还在）**不能**当成退出处理，否则暂停一下就从列表消失。
  - `OnStateChanged` 的 Active/Inactive 转换走**独立事件** `session-activity`（pid, active），不并入 `audio-changed`、**不触发重新枚举**：会话安静不是列表变化，而发声灯与环的脉冲要「这一刻」的消息，不是下一次枚举的消息。批处理时逐条转发（一个程序快速开关流时，旧状态不得覆盖新状态）；只含状态消息的批次跳过 `sync()`。
  - 回调对象里必须**在注册时**存下 pid（`SessionEvents.pid`，读不出来存 0 并丢弃该 pid 的状态事件）——状态回调本身不带身份。`Expired` 的语义与路径不变。
  - 前端 `soundingPids` 是**纯显示状态**，路由逻辑一个字都不读它；每次 `refreshSessions` 按会话列表的 `playing` 标志**重建**（列表是权威），事件在两次刷新之间补瞬时的转换。UI 读的是按 exe 折叠的 `soundingExes`（出声的常常是兄弟进程，一个程序只有一个发声事实）：舞台组头的发声灯就是它。`AudioSession.playing`（枚举时是否有任一会话 Active，按 pid 跨设备取 OR）是它的种子。
- 线程启动时必须先 `sync()` 一次：两种回调都只报「变化」，不给已存在的设备/会话预先挂钩子，启动前就在放音的程序永远不会被通知到。
- ⚠️ **一轮 `sync()` 走不完时，"这轮没点到名"不等于"设备没了"**（`notifications/absence.rs` 的 `AbsenceLedger`）：被跳过的端点和被拔掉的端点在"没出现在这一轮的列表里"这件事上长得一模一样，照后者处理就会注销掉还在出声的会话管理器与它全部会话 watcher——而重新挂回去的只有**走得完的那一轮**，一台永久读不到的设备于是把注册、watcher 和存活账本（`sounding`）里的槽位一起留到进程结束。规则：**缺席要问音频服务本人**（`endpoint_probe` 按精确 id 查；只有 `AUDCLNT_E_DEVICE_INVALIDATED` 算"没了"，RPC 断开 / AudioSrv 忙这类"问不通"**不算**证据），问不通的才按**有界**推迟（`MAX_DEFERRED_ABSENCE_PASSES` = 5 轮，**或** `DEFERRED_ABSENCE_GRACE_MS` = 60 s，谁先到；重新被点名即清零）。读不到会话列表的端点也照这一套：逐个 `GetState` 问它自己（`session_self_reports_gone`），读不出来两边都不算证据、留着的正是它该留的。
- 一次热插拔会连着发好几个回调（added → default → state → property）。合并在两处做：**后端** drain `rx.try_recv()` 成一批，**前端** 用 `AUDIO_SYNC_DEBOUNCE_MS = 400` 合并 flags（用 `||` 累积，别覆盖，否则会丢掉前一次的一半）。
- 通知触发的刷新是 `refreshDevices(true)` / `refreshSessions(true)`：**只有列表内容真的变了才写日志**（`devicesChanged` / `sessionsChanged`），手动的照旧固定写一行。注意 `refreshSessions` 的可选参数——点击处理器必须 `() => void refreshSessions()`，直接把函数交给 `onClick` 会把 MouseEvent 当成 `true` 传进去。`devices` 分支还会跟一次 `loadCaptureDevices()`：载体选择器列的是捕获侧，回环驱动装上后必须不重启就出现在列表里。通知处理（`syncFromNotification`）末尾还会跟一次 `reconcileActiveDuplications()`：引擎的报数（延迟读数、逐设备角色）没有自己的事件，靠这一次和下面列出的其余各处才不至于永远停在旧值。
- **第四个引擎事件 `duplication-ready`**（pid / generation）：最后一个镜像初始化完成时由 `mirror_ready` 发一次，因为镜像的 `GetStreamLatency` 是在**渲染线程**里、在一次异步设备激活**之后**才拿到的，而 `apply_route` 早就返回了——前端若只在收到路由回执时读一次，读到的必然是空值，而且**再也不会重读**。
- ⚠️ **`reconcileActiveDuplications()` 的调用点必须数得全**（清单如下——它只是清单，不写数字，新增一条改动引擎生死的路径就在这里补一条：`App.tsx` 首帧之后开机一次、`applyRoute` 成功后、`applyRoute` 被**全部**拒掉时、`undoLastRoute`、`restoreRememberedRoutes`、`setDeviceDelayValue`、`syncFromNotification`、`handleDuplicationReady`）。**每一条改动引擎生死的路径都要跟一次**——包括"以为会起、结果一台都没落地"那条：`applyRoute` 动手前先把旧引擎拆掉，全被拒时后端已经没有引擎而徽标还挂着旧路由，不重建就会在屏幕上留一条已经不存在的流。漏一处，那台设备的读数要么不出现、要么停在改动之前。**不要**改成轮询或定时器补这一课。
- 注册失败只 `warn!`，绝不致命：列表退化成手动刷新，窗口必须照常打开。
- ⚠️ **会话枚举回答两个问题：谁在出声，和每个程序的声音到底从哪台设备出来**（2026-11-10，GitHub #2）。
  `enumerate_sessions` 遍历**每一台**活动渲染端点，并对每条会话记下它所在的 endpoint（`AudioSession.device_ids`）。
  去重不再"先到先得"：同一个 pid 在多台设备上都有会话时（Core Audio 的镜像、程序换过设备留下的残留），
  **`Active` 的那台提到首位**（`absorb_session`）——枚举顺序是音频服务给的，拿它当"当前设备"就会把程序画在它已经离开的设备下。
  - ⚠️ **`Expired` 的会话不列出、不参与归属、也不接受音量读写**：它是程序离开某端点后留下的壳，
    读它会把"上次的设备"当成"现在的设备"，给它设音量则落在没人听的路径上。`Inactive`（暂停）仍然列出——那不是离开。
  - `device_ids` 为空是"不知道"，不是"没有设备"：窗口应用（`enumerate_window_apps`）天生没有会话，
    枚举读不到 id 时也留空。前端在那里的回答是未知，**不许**拿系统默认去填——那正是这次要修的错。
  - 程序自己的设备选择**不写** Windows 的逐应用分配（音量合成器里可能显示"默认"），所以判断"它在哪出声"只能看会话所在的端点；
  `GetPersistedDefaultAudioEndpoint`（slot 26）是"下次启动用哪台"，只属于归还/校验路径，**不是**当前路径。
  - 通知线程的 `walk.rs` 有自己的设备感知（`WatchedSession.device_id`），不要把它和这条枚举混成一份实现。

- ⚠️ **本应用自己不出现在程序列表里**（2026-10-11）：`enumerate_sessions` 结尾走 `exclude_own_processes`——
  用一次 `CreateToolhelp32Snapshot` 走出**本进程树**（自己 + 所有后代），把它们从会话里剔除；再按 `current_exe()` 的**文件名**
  兜第二道网。理由：WebView2 把界面（以及它发出的声音）渲染在**子进程**里，只滤 `std::process::id()` 会漏掉真正挂着音频会话的那个子进程。
  ⚠️ **两道网不是等价的**：文件名那道只对**宿主进程**成立（WebView2 子进程叫 `msedgewebview2.exe`），
  所以快照失败、进程树退化成"只有自己这一个 pid"时，子进程仍可能冒出来——`own_process_tree` 为此**必须 warn**，
  一个不出声的半残过滤看起来和好的没有区别。退化的下限是"不崩、不空集"，不是"过滤仍然完整"。
  这条过滤挂在 `enumerate_sessions` 的**尾部、无条件生效**（`fill_display_names` 之后），所以三个调用它的命令
  （`list_sessions`、`reset_pinned_endpoints`、`release_stale_routes`）都看不见本应用——有意的：这些入口本就不该看到本应用。
  `align_source_levels` 根本不枚举会话（它读 `levels` 与已路由的 exe 名），与这条过滤无关；
  自有 pid 也从不进 `pins`，所以把它做成无条件对清扫与重置都没有副作用。

## 引擎的唤醒成本（2.2 起）

一条路由常驻就是一个引擎常驻，而引擎的成本**不在 CPU 百分比里**——它落在调度唤醒次数上。任务管理器把一个每 10 ms 醒一次的线程显示成几乎没有占用，风扇曲线却看得见，因为它一直进不了包 C-state。所以这个模块里每一处等待都要能说出自己是被什么唤醒的：

- **事件驱动的渲染客户端只被「喂」驱动**：客户端只要处于 `Start` 状态，就每个音频周期被信号一次，**与有没有东西可播无关**。所以「永远写满缓冲、静音也用 `AUDCLNT_BUFFERFLAGS_SILENT` 写」的写法会让设备流永不空闲，每路镜像稳定约 100 次/秒，长期不变。修法是**源静默后停放**：捕获侧为每个非静音包盖时间戳（`note_audio`），某路镜像缓冲排空、且源静默超过 `SOURCE_IDLE_MS`（1.5 s）**再加上这一路自己的管线深度**（`mirror_quiet` / `mirror_pipeline_ms`——带着大延迟补偿的镜像还在播几秒前抓到的音频，按裸阈值停放会切掉这段尾音），就 `Stop()` 掉它的客户端（`park_mirror`），下一个包直接唤醒该线程并 `Start()` 回来。停放只会丢掉静音：`SILENT` 包从不入环，且停放那一刻设备里存的也是静音，所以两个方向都听不见。**不要退回「一直写静音」**——那正是风扇投诉的来源。
- **唤醒必须显式，超时只能是兜底**：渲染线程用 `std::thread::park_timeout` 等，捕获侧用 `MirrorChannel::wake()`（`Thread::unpark`）唤醒；「先查条件、再停放」加上 token 语义保证了不会丢唤醒，`PARK_POLL` / `GATE_POLL` 的 250 ms 是「万一没醒」的上限而不是机制本身。**新增任何停放点都要在被唤醒那一侧接上 `wake()`**：`open_gate_when_ready`、`DuplicationManager::stop`、`capture_session` 退出前各有一处，缺一处就是让捕获线程陪着等完整个兜底超时。`Thread::unpark` 只对 `park_timeout` 有效，**对 `WaitForSingleObject` 无效**，两者不能混用。
- **唤醒计数是仪表**：`MirrorChannel.wakeups` / `EngineShared.capture_wakeups` 只在引擎退出时汇总成一行 `info!`，没有任何音频路径读它。改循环节奏时用它对照前后，比看任务管理器可靠。
- **空闲引擎唯一还在做的事就是存活性检查**，所以它不能每次都多开一对句柄：`process_alive` 复用已打开的句柄读创建时间（`creation_time_of`）。同理，不要为了「以后可能有用」在每个周期里加系统调用。
- **已知且接受的取舍**：镜像停放期间设备被拔掉不会立刻报 `duplication-mirror-failed`，而是推迟到音频恢复、真正要写设备的时候。原实现也不是靠超时发现设备消失的（超时分支只 `continue`），而是靠写失败，而停放时不写。设备列表本身仍由 `audio-changed` 实时更新。

## 信号的形状：格式、链与账本（2.4.0 起）

引擎对「音频长什么样」有四条硬规矩，动捕获、链、延迟或读环之前先读这四条——它们互相咬着，单独改一条就是把同步打穿的配方：

- **引擎说一种格式：规范 f32。** 捕获格式**跟随这条路由的主设备**（`device_mix_format`——Windows 把程序的输出转成主设备的混音格式，回环水龙头送出的就是那个形状；向系统默认要格式会在水龙头处把 96 kHz / 多声道折叠掉）。读来的格式一律经 `canonical_float_format` 在同采样率同声道数下重写成规范 f32（已是 f32 的也统一成同一种形状），转换交给 WASAPI 在水龙头处做一次；环里存的从此是 f32 样本（帧 = 声道数）。读不出声道数的格式**拒绝启动**——可以出声但没有电平、份额与链的路由不许静悄悄地存在。tap-only 引擎仍用系统默认：它的程序没有被我们路由。
- **打开一条渲染流只有一份走法：`audio/render_open.rs`。** 激活设备 → `IsFormatSupported` 探测 → 按探测结果定「裸开 / 带转换」的先后次序、各自以对方为回退 → 事件句柄 → 服务 → 缓冲深度。镜像（`duplication/render.rs`）与校准的两个播放器（`calibration/endpoint.rs`）共用它——两份打开序列漂移过的历史就是教训：一台设备在两套序列下行为不同，测到的就和播到的不一样。校准节拍与试听拿「正在服务被校准设备的引擎」的捕获格式开流（`DuplicationManager::engine_format_for_device`，设备不在任何路由时回退系统默认混音格式），点按测到的偏移因此与真实副本同一条转换路径。裸开能成功的唯一条件是请求格式恰好等于端点的引擎格式——这条严格性同时封死了「合成 f32 帧写进 PCM 流」的噪声路径，别给它加第二个入口。
- **音频只经过两条链，各在它该在的线程上。** 源链（`chain.rs` 的 `SourceTrim`：源电平 × 会话补偿——属于「程序」的变化）在捕获线程、入环之前跑一次；分支链（`BranchTrim`：设备份额——属于「去向」的变化）在每路镜像自己的渲染线程上跑。链的 stage 无状态、按块经 `ChainContext` 读活性数值，**实时路径里不分配、不加线程**；链对象在 `start()` 里就建好（账本与链出自同一次构造），存放在各自 Mutex 后、由唯一属主线程每块锁一次。
- **链的深度进账本，不是注释。** `target_frames()` 里有两项链账（源链深度全员承担、分支补齐到组内最深），停放窗口与延迟报告经它取数，环容量在 `start()` 里按同一本账的字段定容（基础 + 2× 延迟上限的余量兜住延迟差与补齐，链深按每路另加）——**给任何一条分支加带群延迟的 stage 时，不需要再改三处算术**，但新 stage 必须**如实上报 `latency_frames()`**：谎报零延迟的处理器会让那一路分支相对别台前后移动，这正是账本要防的事故。空链恒等（`tests/chain.rs`）是任何新 stage 的第一道门槛：同一块样本进、出必须逐样本相等。
- **时钟差由速率修，不靠丢帧（2026-11-22 起）。** 每个 mirror 的 backlog（padding + ring）就是两枚时钟差的积分——它本身就是观测，`IAudioClock`/QPC 给不出水位之外的东西（蓝牙栈的位置跳变同样直接落在水位上）。渲染周期里误差在 ±2 ms 带（`SETTLE_BAND_MS`，取代旧 `TRIM_SLACK_MS` 20 ms）内由 `drift.rs` 的 PI 控制器给一个 ±1000 ppm 的速率（0.1 % 音调偏移，听不见），读环按 `1 + rate` 分数推进、线性插值、周期间靠一帧 carry 保持连续；带外才走一次性 drop/prepend 精确落回 target——用户改延迟、渲染线程停顿吃掉垫底，仍然是「一步生效」。**实时路径零分配**：carry 复用同一块缓冲，`tests/guard.rs` 的计数分配器盯着。验收是 `tests/drift.rs` 的 30 分钟 100 ppm soak：启动瞬态之后零次离散修正、每周期都在带内、尾段 < 0.3 ms——改控制器或读环先跑它。

## 每应用端点分配的生命周期（2.1.1 起）

路由期间 `routing.rs` 写下的不是一条"临时路由"，而是音频服务为**可执行文件**保存的一条 Per-app 默认端点记录：程序退出、本应用退出、乃至卸载之后它都还在，并且**优先于系统默认设备**。2.1.0 的「停止路由」是把这条记录改写成当时的默认设备再留在那儿，于是用户之后手动切默认设备对这个程序失效（现场表现就是"停止之后就切不了播放设备了"）。规则：

- 写入 = 槽 25 `SetPersistedDefaultAudioEndpoint`；同槽传 **null HSTRING 即清除这条记录**（音量合成器里的「默认」走的就是同一条路）；槽 26 `GetPersistedDefaultAudioEndpoint` 读回，没有记录时返回 `HRESULT_FROM_WIN32(ERROR_NOT_FOUND)` = `0x80070490`。槽 27 的 `ClearAllPersistedApplicationDefaultEndpoints` **禁止使用**——禁它是因为机制：一次清全局、不经 pid，于是既放过不了仍在路由的程序、也没法逐条读回校验、更报不出哪一台还被 Windows 攥着。
- ⚠️ **通道本身有阀（2026-11 起）**：槽位 25/26 的布局只在 Win11 24H2（build 26100）上亲手验证过；Win10 那一半（1809–22H2）与 Win11 共享同一张 vtable 布局，出处是 EarTrumpet 为**同一个可激活类**写的两份接口声明（`2A59116D-…` 与 `AB3D4648-…`，都在 19 个桩方法之后才轮到槽 25/26）。所以 `policy.rs` 只认这两枚 **attested IID**——GetIids 回来的任何别的 IID（含曾收录的第三枚 `32AA8E18-…`，它的布局没有任何人核实过）一律拒绝，**没有"退回最后一个未知 IID"这种 fallback**：槽位按位置寻址，调到别的方法不是报错而是未定义行为。build 下限 `platform::ROUTING_BUILD`（1809 = 17763）在激活之前就拦，读不出 build 不拦（激活自会作答）。引擎侧同理：多设备与送入都要进程回流（build 20348+，`platform::LOOPBACK_BUILD`），`duplication/start.rs` 的 `loopback_gate_error` 在引擎门前**一处**拒绝所有路径（路由副本、送入 tap、记忆恢复），调用方的既有回滚负责善后——别在命令层再写第二道同样的闸。Win10 真机验证仍是待办：单设备路由生效、停止后读回释放、GetIids 日志报出 `2A59116D-…`。
- ⚠️ **本应用自己的「重置每应用音频输出」同样不是外科手术**（`commands/release.rs` 的 `reset_pinned_endpoints`）：它拿一次会话枚举，把**每个没有被活路由占着的 pid**（连仍在路由的那个 exe 的兄弟进程一起排除，因为分配是按 exe 存的）用 `Role::All` 两条流一起放开——里面**必然包含用户自己手设的分配**。所以它的文案必须按"会清掉当前正在运行的程序的固定输出设备"这个口径写（见下面「启动提示」一节），任何"只清旧版本留下的""只清我们写的"之类的说法都是假话，界面上也不许留第二处更温和的解释。
- **任何写端点的路径都必须登记 `PinnedRoutes`**：`mark` = 活路由（重置/清扫要放过它），`mark_returned` = 停止时 Windows 拒绝释放、于是把它指回当前默认设备的（重置**必须**能清掉它，否则用户只剩"重启应用"这一条路）。这本账是**本轮进程的内存账**，是"哪条分配是我们钉的"唯一有据可查的地方——也正因为它只在进程活着时存在，上一版本留下的、以及用户手设的那些都不在里面，所以上一条的重置只能按会话逐个放开，不能假装挑得出谁写的。
- 归属判定**按可执行文件、不按单个 pid**：分配是按 exe 存的，而一个程序可以有多个带会话的进程（浏览器就是），清扫时挑中的 pid 未必是我们路由的那个。清理前要问"这个 exe 是否还有属于我们的活路由"，问"这个 pid 是不是我们的"会漏。
- 清除后必须**读回校验**（`release_default_endpoints` 已这么做），并把结果回给前端；Windows 拒绝时要报出仍固定在哪台设备，不许假装成功。
- 四条归还路径缺一不可，各自覆盖一种"分配比路由活得久"的情形：停止路由（`stop_route`）、退出应用（`main.rs` 的 `on_run_event` **同时**接 `RunEvent::ExitRequested` 与 `RunEvent::Exit` → `release_pinned_routes`：前者管托盘 Quit 与最后一个窗口被销毁，后者管**注销 / 关机**——那种情况下事件循环被当场拆掉，`ExitRequested` 根本不会来，只接前者就等于让开机自启的应用在签退时把每个路由过的程序永久钉死。两处都是 `PinnedRoutes::take_all`（取走不是读），所以后到的那一个看到空账本直接返回；`audio::routing::exit_cleanup` 独立线程 + 有界等待，绝不能让音频服务卡住退出；同一趟里先归还各引擎认领的会话音量；**退出这一趟是两步**（2026-12-12）：先清分配，清不掉的（`StillPinned` / `Unknown`）再用 `point_at_system_default` 把它的**渲染流**显式写到当前系统默认端点上——清空的分配会跟着日后改默认走，显式写只认此刻的默认，前者更好；但清空会被拒（蓝牙端点拆除时 AudioSrv 正忙，而退出没有第二次机会），留下的正是用户读作「这应用拿走了我的输出又不还」的状态。`Superseded` **不**走这一步：那是一次更新的写入抢了槽，写默认就等于把那条路由也夺了。等待窗口因此是 2500 ms，两步共用同一段；日志按结果分开写「handed N programs back」与「still carry an assignment」），程序在路由期间退出后下次出声（`release_stale_routes`；音频服务按 pid 寻址，所以只能借它新的进程去释放）、设置页「重置每应用音频输出」（`reset_pinned_endpoints`：按会话枚举逐个放开**没有活路由**的程序的分配，两条流一起，分不清也挑不出是谁写的——它清得掉旧版本留下的，也就一并清得掉用户手设的）。
- 新增任何"改变某程序输出"的代码路径，都要把这一套接上：写 → 登记 → 停止时归还。少一步就是把用户锁在错误的设备上，而且界面上没有任何东西能解释为什么。
- 系统关键进程在 `set_process_default_endpoint_flow`（`set_process_default_device` 与 `set_process_default_capture_device` 两条写入流共用的那个入口）被 `routing_refusal` 拒绝（`PROTECTED_EXES` + pid 0/4），两份 README 都承诺过这件事——不要绕过这个入口另开 COM 写入路径。槽 25 那层（`set_persisted_default`）只是裸调用，**不带任何校验**，从它旁边另起一条写入路就等于把这条红线删了。
- ⚠️ **读不出进程名的 pid 一律拒绝**（`None` 不是「不在名单上」）：`csrss`/`lsass`/`audiodg` 对本应用不可见的原因，正是它们受保护。名字先用 `QueryFullProcessImageNameW` 再退回 `GetProcessImageFileNameA`——后者 260 字节的缓冲区对长路径返回 0，而「返回 0」当年就是放行系统进程的那个答案。代价是比本应用权限更高的程序无法被路由，提示语要说清是哪一种，别把它们都叫成系统进程。

## 启动提示（`install.rs`；2.3.0 起并入全屏向导）

**第一次跑 2.3.x 的机器一律进全屏向导**（`StartupWizard`）：全新安装是四步导览（欢迎 → 舞台怎么读 → 送入载体 → 后台习惯；载体一步复用 `lib/carrierDetect.ts` 的探测，完成/跳过/`Escape` 都走同一条 ack）；从任何旧版本升上来，向导开头**多一屏「是否继承以前版本的设置」**——「重新开始」走 store 的 `startClean`（停掉刚恢复的路由与送入，再清空记住的路由/送入、延迟补偿、设备份额、程序电平，见 `commands/memory.rs` 的 `forget_previous_settings`），「继承」什么都不动。**没有升级弹窗**：旧的 `StartupNoticeDialog` 已删，它的内容并入向导的一屏。

2.1.0 是唯一会把固定端点留在 Windows 里的版本（它就是引入这条 per-app 记录的版本，更早的版本压根没有它可留；见上一节与 `install.rs` 的 `LEFTOVER_VERSION`），所以「重置每应用音频输出」那一屏只对它、以及版本不可考的机器出现（`StartupNotice.leftover_endpoints`）；2.1.1 起四条归还路径闭环，从那以后升上来的机器无事可清、那一屏不出现。而应用分不出「2.1.0 留下的」和「用户在音量合成器里手设的」——所以既不静默清理，也不装作没事，而是问一次。

- ⚠️ **判定必须在建窗口之前完成**（`main.rs` 里 `tauri::Builder` 之前），依据是本应用自己的两个目录：`%APPDATA%\<identifier>`（配置文件，只有存过东西才存在）和 `%LOCALAPPDATA%\<identifier>\EBWebView`（WebView2 档案，任何版本跑过一次就有）。挪进 `setup()` 就晚了：这一次启动自己会建出 EBWebView，全新安装会被认成升级。
- 目录取自环境变量而不是 `app.path()`，因为判定时机在 App 存在之前；`identifier` 从 `generate_context!().config()` 读，别手抄字面量（会和 `tauri.conf.json` 漂移）。
- 「上次运行的版本」记在 `app_data_dir/install-state.json`，**在用户点掉向导时写**（`ack_startup_notice`），所以同一版本只走一次；是否再走**只看上次的版本到没到 `WIZARD_VERSION`（2.3.0）**（`version_below` 按数字段比较，读不出来的段按 0 算——一个坏掉的记录不许冒充新版本把向导跳过去）。install-state.json 比 2.1.0 晚出现，所以现实中「装过 2.1.0」的证据就是**目录在、记录不在**（`ran_before()` 且读不到版本）。写失败只记日志，不能让提示卡在那里。
- `StartupNotice { kind, previous_version, leftover_endpoints }` 的 `kind`（kebab-case）是前后端契约，`src/lib/types.ts` 按字面量认它，`install.rs` 里有测试钉住；新增第三种之前先想清楚前端怎么显示。
- 重置按钮复用 `resetPinnedEndpoints`，不要再写一条清理路径；文案必须写明「会清掉当前正在运行的程序」，否则用户会以为它只清旧版本留下的东西。`forget_previous_settings` 同理：它只清本应用自己的记忆与调音文件（route-memory / feed-memory / device-delays / device-volumes / source-volumes），**不动**固定端点、不动主输出音量、不动 app-settings——清单每多一样东西，先回这里改这段话再改代码。
- **开发期测试入口**：debug 构建读环境变量 `AAR_STARTUP_NOTICE`（取值 `first-run` / `upgrade`），强制本次启动提示的种类——ack 过一次的机器否则永远见不到向导（状态文件正在尽职）。release 构建不读这个变量；强制提示被点掉时照常写 `install-state.json`。
- **正式构建也有一条重看的路**：设置 →「关于」的 `replayWizard` 只是把 `startupNotice` 摆回 `first-run` 那四步（不问继承、不问旧端点），ack 写的还是同一个版本号，所以 `install-state.json` 不会因此改变这台机器的记录。**别**为了重看去改 `install.rs` 的判定或往 release 构建里读环境变量。
- **「重新开始」这个答案由每一扇门执行**：`advance()`、`跳过`、`Escape` 都先 `settleInherit()` 再走（[StartupWizard.tsx](../../src/components/StartupWizard.tsx)）。选中「重新开始」之后从任何一扇门离开都是同一个选择——这一屏每台机器只出现一次，答漏了就再也没有问的机会。清理被拒绝时**留着这一步**并把后端的原话说在屏幕上：把半清的状态报成"已重新开始"，比停在原地更糟。窗口的 ✕ 永远是绝对出口。
- 「重置每应用音频输出」那一屏区分三种回答：清了几台、哪几台还钉着（内联在按钮下面，逐程序点名）、以及后端根本没答应（走错误卡）。`resetPinnedEndpoints` 用 `null` 表示第三种，别把它当成"零台"。
- 文档入口同驱动页一样走 key：`open_help_page('readme' | 'readme-zh')`，URL 固定在 `commands/shell.rs` 的 `HELP_PAGES`，前端永不传 URL。
