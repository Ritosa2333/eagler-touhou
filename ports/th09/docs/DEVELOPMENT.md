# th09 开发指南

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th09.md)。以下命令从仓库根目录运行，示例使用 PowerShell。th09 多人入口为对战模式。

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

## 原生构建

CMake 入口共用编译策略、目标架构识别、GLES 接线和 `NativeRuntime` 安装组件，需要 CMake 3.27、C++17、SDL 3.2 及以上和 SDL3_ttf。GLES 通过 `OpenGL::GLES3` 接入；自备 SDK 使用 `TH09_GLES_ROOT`，旧的 Windows `TH_MESA_ROOT` 参数仍可选择 `mesa-devel`。

游戏核心目标为 `th09_runtime`，SDL 宿主默认开启。新工具链可先做[独立核心检查](../../../docs/adaptation/build.md#独立核心检查)，设备与完整程序另行验收。

资源目录由 `EAGLER_DESKTOP_GAME_HOME` 指定，需要原版 `th09.dat`、准备好的 `music/*.ogg` 和 `fonts/` 下的 `msgothic.ttc`、`cp932.bin`、`blend.bin`。程序从该目录读取配置、分数与录像。原生画面提交禁用垂直同步，正常游戏与录像使用软件节拍。

### Windows 原生构建

MinGW-w64 的编译器、CRT、C++ 标准库和 C++ 网络依赖须配套。当前运行验收使用 GCC 16.2、CRT 14；旧 GCC 15.2/CRT 13 的线程退出错误见[工具链记录](../../../archive/native-platform-audit-20261130/README.md#工具链线程局部对象)。MSVC 的构建接线继续按其完整 SDK 验收。

```powershell
$nativeBuild = 'C:/build/th09'
cmake -S ports/th09 -B $nativeBuild -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=C:/sdk/sdl3 -DTH09_GLES_ROOT=C:/sdk/gles -DEAGLER_NATIVE_GLES_RUNTIME_DIR=C:/sdk/gles/bin/x64
cmake --build $nativeBuild --parallel 2
cmake --install $nativeBuild --prefix C:/packages/th09 --component NativeRuntime
$env:EAGLER_DESKTOP_GAME_HOME = 'C:/local-content/th09'
C:/packages/th09/bin/th09.exe
```

运行库按[Windows 安装约定](../../../docs/adaptation/build.md#windows-运行目录)收集。Visual Studio 配置使用对应生成器和架构，构建、安装时指定 `--config Release`。

原生发行版默认关闭高刷中点补帧。

### Linux 原生构建

提供目标 SDK 的 SDL、SDL3_ttf 和 EGL/GLES。安装组件将程序放入 `bin/`，动态系统依赖由目标 SDK 或发行环境提供。

```sh
cmake -S ports/th09 -B /tmp/build/th09 -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=SDL_SDK
cmake --build /tmp/build/th09 --parallel 1
cmake --install /tmp/build/th09 --prefix /tmp/packages/th09 --component NativeRuntime
EAGLER_DESKTOP_GAME_HOME=ASSETS /tmp/packages/th09/bin/th09
```

### 原生房间与设备线程

构建时增加 `-DTH09_LIBDATACHANNEL_SOURCE=LIBDATACHANNEL_SOURCE`，提供包含子模块的 libdatachannel 源码，以及配套的 OpenSSL 和 libcurl 8.12 以上 SDK。libcurl 需具备 HTTPS、threadsafe 能力，可由 `CURL_DIR` 或 `CMAKE_PREFIX_PATH` 接入。大厅与局内浮层共用 ImGui 和随包 Unifont，快捷发言由 Node.js 从共用词表生成。

局内左下显示对手昵称、RTT、线路和已有的 WHR。抖动超过 50 ms 时将延迟标红。左上显示待确认帧数与回滚上限、输入延迟帧数和丢包率。ENet 读取可靠包丢包估计，WebRTC 路径使用已有探测结果。

左 Alt 打开右上聊天，数字 1–9 发送对应短语。登录后可输入文字并按 Enter 发送。WHR 使用网页的公开评分接口。

使用 `TH09_NATIVE_ROOM_TEST=ON` 构建后，可设 `TH09_NATIVE_HUD_PREVIEW=1` 启用浮层调试。F8 隐藏或恢复调试面板。

F2 打开房间面板，可在游戏内发起对局，也可开放 UDP 端口或输入对方地址直连，默认端口为 10800。联机包按产品 th09mp 使用[共用准备工具](../../../docs/adaptation/build.md#原生运行包准备)。大厅、观战与 UDP 直连从本机校验后的运行包取得版本，沿用 96 位游戏构建号。

启用原生房间的构建支持 `th09 --runtime-info`，在读取游戏资源与初始化 SDL 前校验安装文件，输出 JSON 格式的游戏构建号 `build`、原生制品集合 `generation` 及房间程序代号 `runtimeGeneration`。配方可选择已验证原生包或冻结网页程序作为[兼容参照](../../../docs/adaptation/build.md#原生运行包准备)。外部 `EAGLER_DESKTOP_ROOM` 配置须提供匹配的 `build` 和完整 `runtimeGeneration`，游戏内 Start 同样要求房间显式提供程序代号。离线游戏和原版录像沿用原入口，包校验失败会在大厅提示更新运行包。版本及跨平台范围见[架构记录](../../../docs/architecture/native-platforms.md#运行包身份与兼容版本)。

自动 NAT4 打洞需要[STUN 观测补丁](../../../common/third_party/libdatachannel/README.md)。Windows 可用 `TH09_SWARM_TURN_HELPER` 指定随包辅助程序。桌面大厅可在游戏内直接登录。测试站可用 `EAGLER_TH09_SITE` 指定站点，录像上传也使用此设置。`TH09_NATIVE_ROOM_TEST` 启用原生房间诊断入口。

原生观战由游戏线程打包并安排计时包优先顺序，复用 common 的 `NativeSpectatorSender` 在工作线程发送。积压时保留待发包，溢出的终止包也由工作线程发送，关闭前先结束发送线程。[包顺序与实际房间验证](../../../archive/native-platform-audit-20261130/README.md#th09-共用观战发送)

观战接收顺序与播放游标分别维护，初始化下一场景前先消费当前已确认的全部输入。同输入边界的暂停重试沿 Relay 约定结束当前播放片段，暂停和未播完的输入都会推迟切场。原生复用传输队列暂存后续消息，网页复用既有观战记录和有界输入队列，退房清除待应用数据。[续局前后对照](../../../archive/native-platform-audit-20261130/README.md#th09-续局末尾消费) | [两端重试接入](../../../archive/native-platform-audit-20261130/README.md#th09-两端重试接入)

原生音频由 SDL 设备回调驱动，游戏线程修改混音状态时共用音频流锁。miniaudio 的 `MA_NO_THREADING` 关闭其内部线程管理，设备线程由 SDL 提供。Web 沿用游戏线程补充队列的路径，`pump()` 在原生宿主不再承担设备供给。

### 原生录像回放

`--replay FILE` 复用游戏文件管理器的录像解码、会话和逐步回放接口，默认按 60 Hz 播放。`--uncapped` 取消帧间等待。相对录像路径按程序启动时的工作目录解析，再进入内容目录。

```powershell
$env:EAGLER_DESKTOP_GAME_HOME = 'C:/local-content/th09'
C:/packages/th09/bin/th09.exe --replay C:/replays/demo.rpy --uncapped --frame-times > frames.csv
```

`--frame-times` 将 CSV 写入标准输出，包含关卡、游标、双端分数、状态哈希、工作耗时和实战标记。哈希沿用现有网络检查字段，包含 RNG 和部分世界状态。该值的相等不能替代完整世界状态验证。工作耗时包含事件、逻辑、绘制和提交，计时范围排除节拍等待与状态采样。

定位长帧时，在已有原生构建配置中增加 `-DTH09_PERFORMANCE_DIAGNOSTICS=ON`，重新构建、安装并准备运行包。该选项默认关闭。诊断包的 `--frame-times` 复用既有性能计数器，增加事件、状态采样、游戏更新、文字栅格化与缩放、绘制队列提交、画面拷贝、面板合成和窗口交换等列。计数器按线程隔离，设备音频回调不计入游戏线程数据。

分段列记录墙钟耗时（wall-clock time），包括调用等待和线程被调度出去的时间。嵌套项互相包含，不能直接相加或视为 GPU 执行时间。事件和状态采样以纳秒记录，分段列以毫秒记录；`frame_start_ns` 使用 SDL 的启动时钟。分段诊断、调用栈采样与独立运行的帧时分别登记。[采样输入与符号范围](../../../archive/native-platform-audit-20261130/README.md#th09-用户态采样)

完整消费录制帧并正常结束才返回 0。提前关闭、输入无效或计时输出写入失败返回非零。省略回放参数时进入原有标题与房间流程。

## 源码与验证

游戏逻辑和 SDL 宿主位于 [`web/cpp/`](../web/cpp/)，浏览器运行时位于 [`web/sdl-runtime/`](../web/sdl-runtime/)。原版路径由 [`target.json`](../web/target.json) 指定。

| 验证类别 | 先准备的输入 | 命令与产物 |
| --- | --- | --- |
| 对战录像、按键、触控和观战 | Node.js 22.18 以上，无需素材或房间 SDK | 从主仓库根目录运行 `node tools/ports/required-tests.mjs tests/th09/server`。用 `npm run test:spectator-timeline --prefix ports/th09/web` 聚焦观战时间轴与跨局回看。只测对战录像暂停与跳转时指定 `tests/th09/server/replay-player.test.mjs`。开启 `BUILD_TESTING` 且可找到 Node 时，`ctest -R th09.versus-replay` 也检查播放器与上传回执 |
| WASI 源码模块 | Node.js 22.18 以上；WASI SDK 34.0 安装目录 | `$env:WASI_SDK_ROOT='C:\tools\wasi-sdk-34.0-x86_64-windows'` 后运行 [cpp/build.mjs](../web/scripts/cpp/build.mjs)：`node ports/th09/web/scripts/cpp/build.mjs`。产物：`ports/th09/web/artifacts/cpp/game-core-test.wasm`、`game-core-test-build.json`。 |
| 原版 C++ 对照 | 上表 WASI 模块；日文 1.50a `th09.exe`、`th09.dat`、`thbgm.dat`；`ports/th09/web/reference/native/unicorn-bounded.wasm`；Node 依赖 `@alexaltea/unicorn-js@2.1.4` | 首次运行 `npm --prefix ports/th09/web ci` 和 `npm install --prefix ports/th09/web --no-save --package-lock=false @alexaltea/unicorn-js@2.1.4`；之后运行 `npm --prefix ports/th09/web test`。 |
| 对战回滚组件 | WASI SDK 34.0；仓库 `common/`；Node.js 22.18 以上 | 设置 `$env:WASI_SDK_BIN='C:\tools\wasi-sdk-34.0-x86_64-windows\bin'`、`$env:EAGLER_COMMON_ROOT=(Resolve-Path 'common').Path`，运行 `npm --prefix ports/th09/web run test:rollback`。报告写入 `ports/th09/web/artifacts/multiplayer-tests/`。 |
| 原生观战与房间服务 | 原生房间 SDK、`-DBUILD_TESTING=ON` 和 [集中用例](../../../tests/th09/)。房间服务联测另需 WebRTC、Node.js 与 OpenSSL 命令行 | 构建 `th09_texture_rollback_test`、`th09_spectator_stream_test`、`th09_replay_delivery_test`，启用 WebRTC 时另建 `th09_room_services_test`，运行 `ctest --test-dir BUILD -R '^th09[.]' --no-tests=error --output-on-failure`。检查纹理回滚、观战双席按键与触控坐标、回合顺序、反压、版本拒绝、多盘录像配对、上传和回执。`EAGLER_NATIVE_REPLAY_TEST_FILE` 可指定真实录像输入。 |
| 桌面双人、观战与大厅交接 | 以 `-DTH09_NATIVE_ROOM_TEST=ON` 构建的 [th09mp 原生运行包](../../../docs/adaptation/build.md#原生运行包准备)、已安装依赖的 `services/relay` 和含 `th09.dat` 与字体表的资源目录。Linux 另需 Xvfb 与 xdotool，Windows 需 Python | 从主仓库根目录运行 [联测](../../../tests/th09/launcher-room.mjs) `node tests/th09/launcher-room.mjs PACKAGE.json CONTENT NEW_OUTPUT`。`PACKAGE.json` 保存准备命令输出的本机包列表，输出目录须不存在。用 `--check-local` 同查单机启动，`--host-leaves-first` 检查房主先退，`--reopen` 在交还大厅、客席重连后再开一局。 |
| Ghidra 源码分析 | th09 原版 EXE；Ghidra 与 JDK 安装目录 | 设置 `$env:TH09_DECOMP_TOOLS='C:\tools\decomp'`，运行 `npm --prefix ports/th09/web run cpp:analyze`。分析产物写入 `ports/th09/web/artifacts/cpp/analysis/`。 |

在 `ports/th09/web/` 运行 `npm run test:server` 会同时检查游戏行为、发布站点、打包后的存档、Relay 和字体输入。完整检查还需安装该目录的依赖，准备 `artifacts/sdl-release/site/manifest.json` 所在的站点，以及 `artifacts/sdl-release/th09.wasm` 或 `TH09_RELEASE_WASM` 指定的发布版模块。

用 [external-replay.test.mjs](../web/tests/cpp/external-replay.test.mjs) 对照原版录像时，`TH09_REPLAY_FILE` 指定录像，双人对战用 `TH09_REPLAY_STAGE=9`。设置 `TH09_RNG_CHECK=1` 可逐帧核对 RNG 种子、调用次数、回放进度和回合结算。

已有原版双人录像的 RNG 记录时，设置 `TH09_RNG_TRACE_FILE` 指向同一录像的 `TH09RNG2` 文件，即可直接逐帧对照 Web 回放。

`build-sdl.mjs` 直接构建宿主时可显式指定 Emscripten SDK：`node ports/th09/web/scripts/build-sdl.mjs --release --emsdk 'C:\tools\emsdk'`。该 SDK 路径须含 `.emscripten` 和 Emscripten 6.0.9 的 `install/` 或 `upstream/` 文件；宿主文件写入 `ports/th09/web/artifacts/sdl-release/`。

## 房间菜单返回

房间开局前可使用本地键盘、手柄和触控进入原生 Options 与按键设置。预览持续运行原生标题和输入采样，开始对局由房间统一接管。`launcher/tests/browser/test-room-options.mjs` 检查真实菜单操作，输入配置通过 `ROOM_OPTIONS_INPUTS` 指定各作的 Runtime 与 DATA；结果包含标题、选项、调整后和返回时的画面及原生菜单状态。

八作菜单检查与调整设置后的双端开局见[房间原生选项操作](https://github.com/Ritosa2333/eagler-touhou/blob/f321e7dbfc40874b7f9ebc4cc7d438480c6b4b4e/archive/th09-room-options-20261026/2026-10-26-room-options.md)。`ROOM_PREVIEW_OPTIONS=1 node tests/browser/test-room-title-preload.mjs th09 0` 从 `launcher/` 运行，比较不同本地选项与标题等待时长下的同帧对局状态，并检查开局复用已加载实例。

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

回滚对局默认使用原版蓄力，房间选项「回滚不吞蓄力条」默认关闭。P1 在等待室开启本地优先蓄力后，双方重新准备，开局后规则固定。

房间说明统一展示：「默认使用原版蓄力逻辑。开启后优先采用本机蓄力进度，录像会额外保存蓄力数据。」

房间字段 `disableLocalChargePriority` 默认为 `true`，Launcher 将它作为 `configure.options.netplayDisableLocalChargePriority` 传入 Runtime：

| 参数值 | 回滚对局行为 | 原生配置调用 |
| --- | --- | --- |
| `false` | 使用本地优先蓄力，双方同步已接受的本机进度 | `th09_local_charge_priority(1)` |
| `true`（默认） | 使用原版蓄力逻辑，HUD 即时显示当前进度 | `th09_local_charge_priority(0)` |

Runtime 在 HELLO 前完成配置，并将蓄力规则和批次协议纳入 gameplay ABI，核对双方的规则与交付协议身份。纯延迟模式使用原版蓄力逻辑。

技能切入、停顿和恢复沿用可回滚世界帧推进，恢复工作安排在画面提交之后。历史窗口和资源重建决定确认等待边界。浏览器技能回归记录画面推进间隔、预测位置差异与蓄力 HUD，并以完整确认输入核对原生 Replay、最终世界和画面；`DELAY_CONTROL=1` 同时覆盖输入与控制包延迟，`AUDIT_PREDICTION=1` 单独报告预测画面与确认画面的差异。

恢复重算到原显示帧时，立即提交该帧的完整画面。技能停顿和等待输入期间，已到达的输入可以及时更新人物、弹幕和 HUD 的显示。端点绘制复用最后一次历史 tick 的 Draw，逻辑时钟、物理输入采样和音效保持各自原有节奏；跨回调的中间恢复状态继续保留上一张完整画面。

网络包到达时也可触发同帧纠正，合并到已有的恢复任务中。即使下一次逻辑更新尚未到期，画面也能使用新收到的输入；只有已经到期的等待帧才可由网络唤醒继续推进。

`web/tests/multiplayer/smoothness-browser.mjs` 默认使用原版蓄力、高刷中点画面和呈现后回滚。`RECOVERY_PHASE=before-present`、`MOTION_SMOOTHING=0` 和 `DISABLE_LOCAL_CHARGE_PRIORITY=0` 用于显式对照。自然流畅度检查关闭 `LIVE_COST`、`RENDER_WORK` 和 `PROFILE_CPU`，详细采样另行运行。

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
- `tests/th09/server/spectator-rewind.test.mjs`：当前局回看、下一局释放旧局前缀及蓄力记录逐字节保留。
- `web/tests/multiplayer/local-charge-browser.mjs`：双方咲夜 C2、延迟与抖动下的实际 HUD、独立确认记录模拟、录像和旁观逐帧对照。`CHAINED_SKILLS=1` 测试双方连续技能，`PAUSE_CYCLE=1` 核对暂停记录与原生录像帧的衔接。
- `web/tests/multiplayer/local-charge-compatibility.mjs`：`PC_BUILD` 为当前开发构建，`BASELINE_BUILD` 为保留的修改前开发构建，关闭功能后比较 6000 帧状态及原生录像字节。
- `web/tests/multiplayer/legacy-replay-compatibility.mjs`：`TH09_REPLAY_FILE` 指向九关旧版样例 `th9_udyt22.rpy`，比较完整原生回放与旧触控录像。基线、本地优先开启和关闭三种配置逐帧核对 48 项场景状态及 8 项播放状态。

浏览器验证需要 `BROWSER_EXECUTABLE`、含 `puppeteer-core` 的 `BROWSER_TEST_PACKAGE`、`TH09_FIXTURE_DATA`、`TH09_FIXTURE_ASSETS` 和 `TH09_FIXTURE_MUSIC`。`PC_BUILD` 指向开发构建目录，`RUN_LABEL` 使用新的报告名。测试报告保留 WASM、脚本身份和首个差异。
