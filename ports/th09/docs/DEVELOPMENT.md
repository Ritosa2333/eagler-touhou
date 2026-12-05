# th09 开发指南

适配能力见[th09 适配表](../ADAPTATION.md)。以下命令从仓库根目录运行，示例使用 PowerShell。th09 多人入口为对战模式。

暂停菜单的 R 键进入 Retry 流程，按菜单退场时序和当前机体、难度、开局参数重建本局。普通版与对战版使用同一入口，联机时按已确认输入同步处理。验证比较暂停前后的原生局帧，并检查重开后继续推进。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3、Emscripten SDK 6.0.9、`ffmpeg` 和 `ffprobe`。原版目录需含日文 th09 1.50a 的 `th09.exe`、`th09.dat`、`thbgm.dat`。准备转码表目录，包含 `blend.bin`（131072 字节），以及 `cp932.bin`（131072 字节）或 `codepages.bin`（262144 字节）。资源准备工具自动使用仓库 `common/fonts/msgothic.ttc` 中的 Ume Gothic，无需从 Windows 复制字体。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
node ports/th09/web/scripts/prepare-retail-assets.mjs --help
node ports/th09/web/scripts/prepare-retail-assets.mjs 'C:\Games\TH09' --font-root 'C:\local-content\th09-fonts'
node launcher/scripts/prepare-th09-content.mjs --original='C:\Games\TH09' --output='ports/th09/assets-ogg'
$env:EAGLER_TH09_CONTENT_DIR=(Resolve-Path 'ports/th09/assets-ogg').Path
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th09'
$env:EAGLER_COMMON_ROOT=(Resolve-Path 'common').Path
$env:EAGLER_TOUHOU_NETPLAY_RELAY='ws://127.0.0.1:18142/'
node launcher/scripts/build-runtime.mjs --game=th09 --variant=normal --emsdk='C:\tools\emsdk'
node ports/th09/web/scripts/build-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

资源准备入口为 [`prepare-retail-assets.mjs`](../web/scripts/prepare-retail-assets.mjs) 和 [`prepare-th09-content.mjs`](../../../launcher/scripts/prepare-th09-content.mjs)。准备的游戏内容在 `ports/th09/assets-ogg/`，包括 `th09.data` 和 19 首 `music/*.ogg`。Runtime 内容目录还需 `ports/th09/web/assets/sdl-native/cp932.bin`、`blend.bin`。编译产物在 `ports/th09/web/artifacts/sdl-release/`；普通和多人入口共用 `ports/th09/web/build-eagler/`。Launcher 通过 `runtimeVariant` 选择模式和存档目录。Launcher 地址为 <http://127.0.0.1:8130/>。房间联调另开终端：首次运行 `npm --prefix services/relay ci --ignore-scripts`，之后运行 `npm --prefix services/relay start`。

## Windows 原生构建

桌面实验目标支持 MSVC 和 MinGW-w64 UCRT64，需要 CMake 3.21 以上、SDL3、SDL3_ttf 和 Mesa 的 x64 EGL/GLES。SDL 安装目录须包含 CMake 包配置，Mesa 目录须包含 `mesa-devel` 和 `mesa-release`。以下使用 MinGW-w64，先把 UCRT64 的 `bin` 加入当前 PowerShell 的 `PATH`。

```powershell
$sdl = 'C:\tools\sdl3-prefix'
$mesa = 'C:\tools\mesa'
$build = 'ports/th09/web/artifacts/windows'
cmake -S ports/th09 -B $build -G 'MinGW Makefiles' -DCMAKE_BUILD_TYPE=Release "-DCMAKE_PREFIX_PATH=$sdl" "-DTH_MESA_ROOT=$mesa"
cmake --build $build --parallel
$exe = (Resolve-Path "$build/th09.exe").Path

$gles = "$mesa\mesa-release\x64"
$env:PATH = "$sdl\bin;$gles;$env:PATH"
$env:SDL_OPENGL_ES_DRIVER = "$gles\libGLESv2.dll"
$env:SDL_EGL_LIBRARY = "$gles\libEGL.dll"
Push-Location 'C:\local-content\th09'
try { & $exe } finally { Pop-Location }
```

使用 Visual Studio 2022 时，配置参数改为 `-G "Visual Studio 17 2022" -A x64`，构建命令加上 `--config Release`，程序位于构建目录的 `Release/th09.exe`。

启动目录需要原版 `th09.dat`、准备好的 `music/*.ogg` 和 `fonts/` 下的 `msgothic.ttc`、`cp932.bin`、`blend.bin`。程序从启动目录读取原版配置、分数与录像。

原生版启动前设置 `$env:EAGLER_DESKTOP_VSYNC='0'` 可关闭垂直同步。游戏逻辑仍按每秒 60 帧推进。

发行包由 `Open-th09.cmd` 启动。打开时检查更新，校验完成后启动新版。显示模式等本机环境设置可在安装目录下的 `data/th09.settings.json` 的 `environment` 中修改。重装更新入口时请解压到原目录，这样可迁移旧启动目录中已修改的设置。

原生发行版默认关闭高刷中点补帧。F2 面板可开放 UDP 端口或输入对方 IP 和端口直连，默认端口为 10800。

桌面联机可从启动器或游戏内 F2 面板发起。构建时设置 `TH09_LIBDATACHANNEL_SOURCE` 为包含子模块的 libdatachannel 源码目录，并提供与编译器匹配的 OpenSSL。使用动态 OpenSSL 时，将对应 DLL 放在运行包目录或加入运行时 `PATH`。

自动 NAT4 打洞需要应用[原生 WebRTC 的 STUN 观测补丁](../../../common/third_party/libdatachannel/README.md)。Swarm 构建可通过 `TH09_SWARM_TURN_HELPER` 指定辅助程序，构建时会复制到游戏程序目录。

启用桌面联机后，F2 面板默认用 RmlUi，构建时用 Node.js 生成共用的快捷聊天数据。分发时将游戏、字体、许可和运行时 DLL 放在同一目录。需要构建 ImGui 备选时，先执行 `npm ci --prefix launcher/examples/imgui-overlay`，再安装 Bun 与 ffmpeg，并设置 `-DTH09_RMLUI_OVERLAY=OFF`。

## 源码与验证

游戏逻辑和 SDL 宿主位于 [`web/cpp/`](../web/cpp/)，浏览器运行时位于 [`web/sdl-runtime/`](../web/sdl-runtime/)。原版路径由 [`target.json`](../web/target.json) 指定。

| 验证类别 | 先准备的输入 | 命令与产物 |
| --- | --- | --- |
| WASI 源码模块 | Node.js 22.18 以上；WASI SDK 34.0 安装目录 | `$env:WASI_SDK_ROOT='C:\tools\wasi-sdk-34.0-x86_64-windows'` 后运行 [cpp/build.mjs](../web/scripts/cpp/build.mjs)：`node ports/th09/web/scripts/cpp/build.mjs`。产物：`ports/th09/web/artifacts/cpp/game-core-test.wasm`、`game-core-test-build.json`。 |
| 原版 C++ 对照 | 上表 WASI 模块；日文 1.50a `th09.exe`、`th09.dat`、`thbgm.dat`；`ports/th09/web/reference/native/unicorn-bounded.wasm`；Node 依赖 `@alexaltea/unicorn-js@2.1.4` | 首次运行 `npm --prefix ports/th09/web ci` 和 `npm install --prefix ports/th09/web --no-save --package-lock=false @alexaltea/unicorn-js@2.1.4`；之后运行 `npm --prefix ports/th09/web test`。 |
| 对战回滚组件 | WASI SDK 34.0；仓库 `common/`；Node.js 22.18 以上 | 设置 `$env:WASI_SDK_BIN='C:\tools\wasi-sdk-34.0-x86_64-windows\bin'`、`$env:EAGLER_COMMON_ROOT=(Resolve-Path 'common').Path`，运行 `npm --prefix ports/th09/web run test:rollback`。报告写入 `ports/th09/web/artifacts/multiplayer-tests/`。 |
| Ghidra 源码分析 | th09 原版 EXE；Ghidra 与 JDK 安装目录 | 设置 `$env:TH09_DECOMP_TOOLS='C:\tools\decomp'`，运行 `npm --prefix ports/th09/web run cpp:analyze`。分析产物写入 `ports/th09/web/artifacts/cpp/analysis/`。 |

用 [external-replay.test.mjs](../web/tests/cpp/external-replay.test.mjs) 对照原版录像时，`TH09_REPLAY_FILE` 指定录像，双人对战用 `TH09_REPLAY_STAGE=9`。设置 `TH09_RNG_CHECK=1` 可逐帧核对 RNG 种子、调用次数、回放进度和回合结算。

已有原版双人录像的 RNG 记录时，设置 `TH09_RNG_TRACE_FILE` 指向同一录像的 `TH09RNG2` 文件，即可直接逐帧对照 Web 回放。

`build-sdl.mjs` 直接构建宿主时可显式指定 Emscripten SDK：`node ports/th09/web/scripts/build-sdl.mjs --release --emsdk 'C:\tools\emsdk'`。该 SDK 路径须含 `.emscripten` 和 Emscripten 6.0.9 的 `install/` 或 `upstream/` 文件；宿主文件写入 `ports/th09/web/artifacts/sdl-release/`。

## 房间菜单返回

房间开局前可使用本地键盘、手柄和触控进入原生 Options 与按键设置。预览持续运行原生标题和输入采样，开始对局由房间统一接管。`launcher/tests/browser/test-room-options.mjs` 检查真实菜单操作，输入配置通过 `ROOM_OPTIONS_INPUTS` 指定各作的 Runtime 与 DATA；结果包含标题、选项、调整后和返回时的画面及原生菜单状态。

八作菜单检查与调整设置后的双端开局见[房间原生选项操作](records/2026-10-26-room-options.md)。`ROOM_PREVIEW_OPTIONS=1 node tests/browser/test-room-title-preload.mjs th09 0` 从 `launcher/` 运行，比较不同本地选项与标题等待时长下的同帧对局状态，并检查开局复用已加载实例。

联机诊断同时展示 RTT、波动、输入停顿、当前缺少的远端输入帧与累计修复发送数。输入缺帧和修复活动帮助识别延迟平稳时的输入交付问题，回滚及重模拟计数展示本地恢复工作量。

旁观按当前局保留 Replay 输入，进入下一局后释放已播放的旧局。20 分钟对局与暂停、回放共享同一完整前缀，原生队列可容纳 131072 帧输入。返回房间后，选角同步校验只包含当前菜单状态，蓄力释放队列在进入实际对局后参与校验。

`tests/multiplayer/in-game-selection-browser.mjs --relay --reentry-only` 连续执行五轮返回房间与开局，并比较每轮双方的已确认帧 hash。开发构建的 `tests/multiplayer/menu-hash-isolation-browser.mjs` 验证菜单 hash 与旧世界蓄力队列隔离。Relay 的 `TH09_TIMELINE_STRESS=1 TH09_TIMELINE_STRESS_FRAMES=72000 node services/relay/tests/test-th09-spectator-timeline.mjs` 验证 20 分钟输入量的归档、已有连接和中途加入。

正式 Runtime 导出 `th09_room_return`，结束当前对局、清理旁观状态与待退出标记，回到原生标题菜单。Launcher 保留同一 iframe、Module 和已加载资源，菜单呈现后完成 `return-room` 响应。普通版与多人版共用该生产接口，构建时核对导出存在；连续旁观往返核对菜单持续刷新与再次开局。

## 回滚蓄力与 Replay

`charge-history` 组件测试比较蓄力录像的逐帧数据，并测量 20 分钟合成记录的大小。

触控在宣言、场地时停和死亡期间丢弃拖动位移，恢复时以人物当前位置重新建立目标。手指可持续按住，也可在死亡期间按下；`touch-controller` 组件测试覆盖恢复后的连续拖动。`web/tests/multiplayer/touch-stop-browser.mjs` 使用真实游戏和原生输入采样，检查连续三次宣言恢复时没有积压位移。

### 房间开关与启动参数

th09 房间的「平衡补丁（ReworkPoFV）」默认关闭。房主在等待室开启后，双方重新准备。对局、观战、房间录像和本地 `.rpy` 使用同一套规则。关闭时沿用原版联机规则标识和录像格式。

补丁对应 [Wensomt 的 ReworkPoFV](https://mirrors.thpatch.net/Wensomt/ReworkPoFV/)。`ReworkPoFV/1` 对应 `th09.v1.50a.js` 的 CRC32 `6dde6342`。开启时，运行时从日版 1.50a 的 DAT 读取角色数据，在本局的资源副本上应用 16 个 ECL 和 4 个 SHT 的差分，并按上游清单校验结果。更新差分时，从原版 DAT 提取上游清单所列文件，运行 `python web/scripts/prepare-rework-pofv.py <原版提取目录> <上游补丁目录> web/cpp/game/ReworkPoFVData.inc`。变更规则时须同步更新握手、观战和录像的版本约定。

此开关也改变公共机制，包括受伤量、恢复与保护状态、蓄力消耗和攻击区域归属，实现在 `PlayerLife.cpp`、`ShotControl.cpp` 和 `AttackAreas.cpp`。它并非只增强弱角色；角色数据与这些公共规则共同组成当前补丁版本。

`web/tests/multiplayer/rework-pofv-browser.mjs` 用同一份日版 DAT 对照修改前后的构建，检查开关切换、16 名角色、录像回放、观战和双方规则不一致时的握手。`BASELINE_BUILD` 和 `PC_BUILD` 指向两个 SDL 调试构建，`TH09_REPLAY_FILE` 指向一份原版对战录像。

该入口使用本地构建和固定输入，所需浏览器、DATA 与资源路径见下文浏览器验证配置。线上整局结束后自动保存、上传账号库、重新打开并播放或下载属于另一条验收链，需另外记录对局、程序身份和实际读回结果。

回滚对局默认启用本地优先蓄力，房间选项「关闭本地优先的蓄力条进度」默认不勾选。P1 在等待室修改选项后，双方重新准备，开局后规则固定。

房间说明统一展示：「默认启用本地优先蓄力。勾选该选项后，使用原版蓄力逻辑和即时显示。」

房间字段 `disableLocalChargePriority` 默认为 `false`，Launcher 将它作为 `configure.options.netplayDisableLocalChargePriority` 传入 Runtime：

| 参数值 | 回滚对局行为 | 原生配置调用 |
| --- | --- | --- |
| `false`（默认） | 使用本地优先蓄力，双方同步已接受的本机进度 | `th09_local_charge_priority(1)` |
| `true` | 使用原版蓄力逻辑，HUD 即时显示当前进度 | `th09_local_charge_priority(0)` |

Runtime 在 HELLO 前完成配置，并将蓄力规则和批次协议纳入 gameplay ABI，核对双方的规则与交付协议身份。纯延迟模式使用原版蓄力逻辑。

技能切入、停顿和恢复沿用可回滚世界帧推进，恢复工作安排在画面提交之后。历史窗口和资源重建决定确认等待边界。浏览器技能回归记录画面推进间隔、预测位置差异与蓄力 HUD，并以完整确认输入核对原生 Replay、最终世界和画面；`DELAY_CONTROL=1` 同时覆盖输入与控制包延迟，`AUDIT_PREDICTION=1` 单独报告预测画面与确认画面的差异。

恢复重算到原显示帧时，立即提交该帧的完整画面。技能停顿和等待输入期间，已到达的输入可以及时更新人物、弹幕和 HUD 的显示。端点绘制复用最后一次历史 tick 的 Draw，逻辑时钟、物理输入采样和音效保持各自原有节奏；跨回调的中间恢复状态继续保留上一张完整画面。

网络包到达时也可触发同帧纠正，合并到已有的恢复任务中。即使下一次逻辑更新尚未到期，画面也能使用新收到的输入；只有已经到期的等待帧才可由网络唤醒继续推进。

`web/tests/multiplayer/smoothness-browser.mjs` 默认使用本地优先蓄力、高刷中点画面和呈现后回滚，与 LAN Runtime 一致。`RECOVERY_PHASE=before-present`、`MOTION_SMOOTHING=0` 和 `DISABLE_LOCAL_CHARGE_PRIORITY=1` 用于显式对照。自然流畅度检查关闭 `LIVE_COST`、`RENDER_WORK` 和 `PROFILE_CPU`，详细采样另行运行。

`HEADED_CONTROL=1` 使用可见 Windows 浏览器。`PLAYWRIGHT_CHROMIUM_EXECUTABLE` 可指定本机 Chrome 或 Edge；报告记录实际程序身份与版本，不能用测试用 Chromium 的结果代替其他浏览器的验收。

该检查设置 `RAF_OUTAGE_MS=500`、`INPUT_MODE=tape` 和 `FRAMES=1800` 时，暂停一侧真实显示回调半秒，继续收包并触发异步纠正。断言超时区间内输入和逻辑持续推进、GPU 绘制计数不增长，并校验双方确认状态。`th09_rollback_recovery_info` 版本 2 返回 `uint32[6]`，依次为版本、启用状态、回调数、重模拟帧数、末次耗时和峰值耗时，耗时单位为微秒；峰值复用已有计时，不逐帧保存样本。

方向预测在 8 帧历史窗口内延续最近收到的方向键，与 Higan 的按键保持方式一致，让持续移动连贯地跨过技能切入与场地时停。收到实际松键或转向后，按对应帧纠正轨迹。炸弹和菜单操作使用真实输入，历史窗口继续限制预测距离。

`AUDIT_RECOVERY_REFRESH=1` 在恢复计时器前后读取画面提交数、人物状态和实际 canvas，核对同帧刷新、采样前沿及最终 Replay。`EXPECT_STALE_RECOVERY=1` 使用保留基线验证旧画面复现场景。

技能回归按每次显示机会的最后一次完整提交统计人物位置，分别报告全局切入、场地时停与恢复沿的误差样本和像素偏差。宣言标志在人物、弹幕更新之后清除，`display.declarationRecovery` 因此继续检查随后 8 个逻辑帧，覆盖真正恢复移动时的方向预测和纠正。`CHARACTERS=0,0` 选择双方灵梦，默认 `2,2` 覆盖双方咲夜。输入组件回归覆盖八方向持续移动、延迟松键、反向和历史窗口耗尽。

`AUDIT_DECLARATION=1` 按宣言开始、中段、末段、标志清除和随后 8 帧分别核对实际 canvas 与完整输入画面，报告 `declarationAudit`。测试为回读保留已提交的绘图缓冲，取样直接读取该次提交。完整输入对照从全新游戏实例启动，使用与玩家相同的初始动画资源。人物位置指标与整幅画面指标分别保留，覆盖弹幕、背景和宣言动画；进入宣言 16 帧后的 `settled` 样本要求整幅画面精确一致。

2026-10-24 的双方灵梦回归采用 2,400 帧、单程 3–4 帧交付延迟、本地优先蓄力和两次 rAF 之间收包。WASM `daf985b001e235e377fecd7f8541138ada52bd4b00f15eba48ca0d0051ef2d76` 的 101 个宣言中、末段整幅画面样本与完整输入一致，183 次宣言期间收包纠正均提交完整恢复画面。恢复后的 160 个显示机会中，方向保持将位置差异样本从保留基线的 62 个降至 12 个。报告入口为 `web/artifacts/multiplayer-tests/declaration-verified-20261024/report.json`，参数见报告 `parameters`，源码身份见 `identity`。

单程 5–7 帧交付延迟的连续宣言对照覆盖 2 组双方连发，37 个宣言中、末段整幅画面样本与完整输入一致，85 次宣言期间收包纠正提交完整恢复画面；最终双方世界与完整输入回放一致。该场景报告为 `web/artifacts/multiplayer-tests/declaration-chain-verified-20261024/report.json`。

`ARRIVAL_RECOVERY=1` 在两次 rAF 之间经正式收包、唤醒入口投递输入，验证停顿画面即时纠正、同帧提交及采样前沿。`EXPECT_MISSING_ARRIVAL=1` 可用保留构建核对等待下一次 rAF 的基线。

调度参考 HiganRTool 的 [input_point 与 post_present](https://github.com/Mako-th/HiganRTool/blob/33d02817d07f48b57954dd160cdfce292aeabf1e/src/core/src/rollback.rs) 和 [tick 边界判定](https://github.com/Mako-th/HiganRTool/blob/33d02817d07f48b57954dd160cdfce292aeabf1e/src/dll/src/rollback_play.rs)。技能停顿继续运行网络输入与回滚时钟；全局切入和咲夜场地时停由世界自身控制对象更新。预测画面差异单独记录，已确认世界与最终回放保持精确核对。`EXPECT_CONTINUOUS=1` 验证固定延迟场景逐次画面推进，`AUDIT_PREDICTION=0` 可复查旧版逐帧确认屏障的表现。

`skill-stop-browser.mjs` 按输入和可靠控制两条通道分别注入交付条件。`INPUT_DROP_EVERY=N` 丢弃每第 N 个输入消息；`CONTROL_STALL_AT` 与 `CONTROL_STALL_TICKS` 设置可靠控制通道开始等待的逻辑 tick 和等待长度，后续控制消息保持发送顺序。报告保留两条通道的发送、丢弃和等待位置，并以采样输入与不可变蓄力记录核对最终世界、录像和画面。

`transport-health-browser.mjs --rtc` 在两个独立浏览器进程中运行共享传输源码，核对选中的直连候选对、实际发送、消息到达和出队计数。`EAGLER_COMMON_ROOT` 选择共享源码目录，`HEALTH_EXPECTED_COMMON_HEAD` 固定其版本，测试同时校验该目录中的已跟踪文件。`--relay` 覆盖 WebSocket 转发路径，TURN 路径由实际 ICE 候选对区分。

### 蓄力同步与旁观

`LocalChargePlanner` 复用 `ShotControl::update` 接受本机进度。`ChargeChannel` 通过共享无序输入通道发送 `ChargeHistory` 中已经接受的结果，批次携带累计接收确认、最早未确认记录与最新记录。待释放技能属于 Player 的回滚状态。资源重建边界使用已确认输入，新世界随后恢复本地优先。

本地优先在首次推进该帧时固定本机接受的蓄力结果，世界恢复后复用同一份记录。已经接受的释放遇到世界停顿时进入队列，在允许更新时执行一次。双方模拟、录像与旁观共同消费这些记录，保持进度、音效事件与技能释放一致。

单份结果保存进度、两个计时器、释放值及事件标记，共 40 字节。`T9CB` 用 24 字节头携带会话、席位、累计确认和记录数量，每条记录为 4 字节帧号与 40 字节结果；一批最多 8 条，共 376 字节。已有 `T9CP`、`T9CA` 解码继续服务单条记录验证。接收账本按帧号容纳乱序和重复，连续接收前沿限制 8 帧预测范围，接收 ACK 参与会话退休屏障。账本中的 512 个记录槽保留尚待确认的网络记录，世界恢复使用独立的回滚历史。

蓄力结果在首次生成后立即发送，后续批次持续携带最早未确认记录；停帧时每 32 ms 继续发送。累计确认停止前进 80 ms 后，通过共享修复通道追加有界可靠副本，受该通道的 32 KiB 排队门槛管理。接收确认随批次合并，尾帧与退出屏障使用相同交付机制。普通按键采样与发送保持原有时点，录像和旁观沿用既有 40 字节记录格式。

旁观帧 `T9SP/2` 在原有键盘与触控数据后附加两份 40 字节蓄力记录，共 126 字节。历史批次、跳转和实时播放使用同一帧记录。关闭本地优先时继续发送 46 字节 `T9SP/1`。

### 录像格式与兼容

本地优先 Replay 将蓄力记录写入 `T9CHARGE/3`。各字段的位差按列写成变长整数，再用 DEFLATE 压缩。读取兼容版本 1、2。

含蓄力或触控轨道的录像导出为 `.rpyx`，纯原生录像导出为 `.rpy`。`T9X1` 用 DEFLATE 压缩 `.rpyx` 的原生输入段，尾部扩展沿用独立轨道。文件末尾的触控轨道择小写入 `THMOTION/2` 至 `/5`。版本 4 压缩帧号和坐标的差分，版本 5 用字典索引保存重复的精确坐标。

原版 `.rpy` 和已有触控 `.rpyx` 按文件中的记录播放，房间蓄力开关不改变回放规则。

### 验证

验证入口：

- `web/tests/multiplayer/local-charge.cpp`：原有射击行为、停顿、自动低速与待释放技能。
- `web/tests/multiplayer/charge-history.cpp`：不可变记录、接收确认、回滚恢复、环形历史、录像编解码和触控轨道共存。
- `web/tests/multiplayer/charge-channel.cpp`：20 分钟记录环复用、无序批次、最早缺帧补发、双向丢包、ACK 丢失、快速通道中断、可靠通道阻塞和拥塞恢复。
- `web/tests/server/spectator-rewind.test.mjs`：当前局回看、下一局释放旧局前缀及蓄力记录逐字节保留。
- `web/tests/multiplayer/local-charge-browser.mjs`：双方咲夜 C2、延迟与抖动下的实际 HUD、独立确认记录模拟、录像和旁观逐帧对照。`CHAINED_SKILLS=1` 测试双方连续技能，`PAUSE_CYCLE=1` 核对暂停记录与原生录像帧的衔接。
- `web/tests/multiplayer/local-charge-compatibility.mjs`：`PC_BUILD` 为当前开发构建，`BASELINE_BUILD` 为保留的修改前开发构建，关闭功能后比较 6000 帧状态及原生录像字节。
- `web/tests/multiplayer/legacy-replay-compatibility.mjs`：`TH09_REPLAY_FILE` 指向九关旧版样例 `th9_udyt22.rpy`，比较完整原生回放与旧触控录像。基线、本地优先开启和关闭三种配置逐帧核对 48 项场景状态及 8 项播放状态。

浏览器验证需要 `BROWSER_EXECUTABLE`、含 `puppeteer-core` 的 `BROWSER_TEST_PACKAGE`、`TH09_FIXTURE_DATA`、`TH09_FIXTURE_ASSETS` 和 `TH09_FIXTURE_MUSIC`。`PC_BUILD` 指向开发构建目录，`RUN_LABEL` 使用新的报告名。测试报告保留 WASM、脚本身份和首个差异。
