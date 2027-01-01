# 自动更新与发版（专题）

> 本文是 [AGENTS.md](../../AGENTS.md) 的专题延伸。改自动更新、`src-tauri/src/update.rs`、签名密钥、版本号、`.github/workflows/release.yml` 的发布流程之前先读这里；每条 ⚠️ 都是已经付过代价的结论。

---

## 一句话形状

应用内只有一个入口：**设置 → 关于 → 检查更新 → 安装**。检查在 Rust 侧、启动时静默来一次（只写日志），安装要人按。更新包由 CI 用私钥签名，客户端用 `tauri.conf.json` 里的公钥验签；地址永远只有一条 `releases/latest/download/latest.json`。

---

## ⚠️ 安装器是 `std::process::exit(0)`，不是一次正常退出（2026-12-14）

updater 在 Windows 上启动安装器后**直接 `process::exit(0)`**：不走事件循环，所以 `RunEvent::ExitRequested` 与 `RunEvent::Exit` 都**不会到达**，`main.rs` 的 `on_run_event` 一次都不跑。那条路径交还的三样东西 —— 每应用端点分配、引擎认领的会话音量、窗口几何 —— 于是全部落空。

后果不是"少了一次清理"，而是**每一个被路由的程序被永久钉在这一版替用户选的设备上**，因为写下这条分配的那一版已经不在了。

所以 `update_install`（`update.rs`）在下载完成之后、`install()` 之前**同步**做三步，顺序与 `main.rs` 一致：

```rust
crate::end_any_calibration(&app);   // 校准的脉冲先停（一个原子 store）
crate::flush_window_state(&app);    // 窗口几何落盘（没有窗口也能写）
crate::release_pinned_routes(&app); // 交还端点与音量：慢的那半，绝不能省
```

- 这也正是**不能用 `download_and_install`** 的理由：它把"下载完"与"开始安装"连在一句里，中间没有放这段清理的位置。`download` + `install` 两步是为了这件事而拆的。
- `release_pinned_routes` 的上限 2.5 s 在这里是可接受的：紧接着就是安装器的进度窗，用户感知不到。
- ⚠️ 安装器**没起来**时 `install()` 返回 `Err`，进程还活着，但端点**已经交还**了。所以那条失败走 `sticky` 错误卡（要人知道"重启一下，路由会按记忆恢复"），不许当成普通的一次性提示。
- ⚠️ 别把这段清理挪进插件的 `on_before_exit` 钩子以求"更靠近退出"：钩子在 `ShellExecuteW` 之前跑，位置与这里完全相同，却要多一条注册路径和第二个真相。

---

## 版本号：`2.5.0-beta.1`，以及 MSI 那一行的来历

- **三处版本必须一致**：`package.json`（窗口显示 `__APP_VERSION__`）、`src-tauri/Cargo.toml`（二进制自报）、`src-tauri/tauri.conf.json`（**更新比较用的就是这一个**）。`release.yml` 里有一道 `The three versions match the tag` 把它们和 tag 对齐，本地由 `src/lib/version.test.ts` 钉住。
- **tag 是 `v2.5.0-beta.1`**，正式 tag 是 `v2.5.0`。
- ⚠️ **WiX/MSI 不接受非数字的 prerelease**（`convert_version` 对 `2.5.0-alpha` 直接报错，整次打包失败），而 NSIS 接受它并把第四段写成 0。所以 `bundle.windows.wix.version` 被钉成 `"2.5.0.1"`，**只为让这一个 beta 能同时出 MSI**。
  - 代价要记住：MSI 的 ProductVersion 变成 `2.5.0.1`，比 `2.5.0` 高。下一个要出 MSI 的正式版**必须是 2.5.1**（或把这一行抬到更高、并确保永远递增），否则 MSI 用户撞上"已安装更新版本"而升不上去。真的只想发 2.5.0 时，先把这一行删掉并接受 MSI 那份不升级，或者干脆让它只走 NSIS。
- 语义化比较对 `2.4.0 → 2.5.0-beta.1` 成立（minor 更高即更新）。

## ⚠️ 草稿与 prerelease 都不进 `releases/latest`

更新地址是 `https://github.com/Eververdants/AppAudioRouter/releases/latest/download/latest.json`，而 GitHub 的 `latest` **排除草稿、也排除 prerelease**。于是：

- `releaseDraft: true` 是刻意的（发布页要先看一眼），但**必须手动 Publish**，否则没有任何一台 2.4.0 会看到这个 beta；
- `prerelease` 必须保持 `false`，即使 tag 叫 `-beta.1`。真要做 beta 通道，是**再加一条 endpoint**（各自一个 `latest.json`），不是把这条勾上。

## 签名密钥

| 在哪 | 是什么 |
| --- | --- |
| `src-tauri/.update-keys/app-audio-router.key` | **私钥**，`.gitignore` 里 `src-tauri/.update-keys/*.key` 挡住（2026-12-14 起随仓库存在但永不提交） |
| 同上 `.key.pub` | 公钥，已提交；内容就是 `tauri.conf.json` 的 `plugins.updater.pubkey` |
| GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY` | CI 用的私钥**内容**（整份文件，不是路径） |
| GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 口令；当前这对密钥是空口令（`--password ""`），留空即可 |

- 生成：`pnpm tauri signer generate --ci -p "" -w src-tauri/.update-keys/app-audio-router.key`。
- ⚠️ **私钥或口令丢了，所有已安装的副本就永远收不到更新**（换一对密钥 = 换公钥，旧副本验不过新包）。这不是"重新生成一下"的事。
- ⚠️ **`.env` 对签名无效**：CLI 只读环境变量。本机构建要签名就这样跑：

  ```bash
  TAURI_SIGNING_PRIVATE_KEY_PATH=src-tauri/.update-keys/app-audio-router.key pnpm tauri:build
  ```

  `createUpdaterArtifacts: true` 已定死，**没有这个变量 `pnpm tauri:build` 会直接失败**——这是设计（宁可不打包，也不出未签名的包）。`pnpm tauri:dev` 不受影响。

## 为什么只有 Rust 一侧

插件注册在 `main.rs`，但**命令是我们自己的**（`update_check` / `update_install`），前端走 `lib/invoke.ts`。于是：

- 没有 `@tauri-apps/plugin-updater` 这个 npm 包 → 没有 CLI 的 minor 锁步（同 `single-instance` / `autostart` 的旧结论）；
- **不需要 capability 条目**：ACL 只管插件命令，自有命令默认可调；
- 进度走事件 `update-progress`（`{ downloaded, total }`），与 `duplication-ready` 同一套；下载事件按整百分比节流，服务器没声明长度时每 256 KiB 一次。

`update_check` 的 `Err` 与 `Ok(None)` 是两句话：**"没查到"和"没有更新"必须说成不同的句子**（前者是错误卡，后者是那一行状态词）。

## 安装形态：两种安装包，一条更新通道

`bundle.targets: "all"` 仍然同时出 `.msi` 与 `-setup.exe`，但 `latest.json` 里 Windows 只有**一条**记录，`release.yml` 的 `updaterJsonPreferNsis: true` 让它指向 NSIS：

- NSIS 默认 `currentUser`，更新不需要提权，落回原来的位置；
- ⚠️ **用 MSI 装的机器不走这条更新**：拉来的是 NSIS 包，会装出第二份。发布说明里写明了"用哪种格式装的就用哪种格式重装"。要换过来就把那个 flag 改成 `false`，但那会把 NSIS 用户推进一次 UAC 提权——两者必选其一，别两边都想讨好。

## 产品决定：不自动装

- 启动后第一次空闲（`App.tsx` 的 `afterFirstPaint`）静默查一次，`silent: true`：**只有查到新版本才写日志**，每次开机都记一句"已是最新"是没人要的行。
- 查到新版本**不通知、不下载**。安装会让应用关闭、所有路由中断，所以按下去的那一刻必须是用户的。设置页那一行是他唯一的入口；以后若要更主动，先想清楚"在托盘/舞台哪里说"再动手，别顺手把 Toast 扩成第三种卡。

## 验证这条链（2.5.0 beta 的手工清单）

⚠️ **2.5.0-beta.1 是第一个带更新的版本**：更早的安装（含 2.4.0）根本没有检查更新的入口，所以"旧版收到新版"那一跳只能从 beta.1 往**下一个**版本测（beta.2 或 2.5.0），拿 2.4.0 试只会找不到那一行。

在 beta.1 上现在能验的：

1. 装 beta.1，放一条多设备路由与一条送入，确认有声音；
2. 设置 → 关于 → 检查更新 → `已是最新（v2.5.0-beta.1）`（`releases/latest/download/latest.json` 的 `version` 正是它）；
3. 断网再按一次 → 错误卡带后端原话，不许说成"已是最新"；启动日志里不该凭空多出"发现新版本"。

下一次发版（beta.2 / 2.5.0）时补齐端到端：

4. 同一行应出现 `<新版本> 可用`，按钮换成先问一次的安装；
5. 按下安装 → 先问一次 → 下载百分比走动 → 安装器起来 → 应用关闭；
6. 重开后：版本是新的，**旧程序不再被钉在旧设备上**（本文件第一节的验收），路由按记忆恢复；
7. 再查一次 → `已是最新（v<新版本>）`。

e2e 钩子：`data-update-check`（检查按钮）、`data-update-install`（安装那枚 `ConfirmButton` 的宿主）、`data-update-note`（状态行）。
