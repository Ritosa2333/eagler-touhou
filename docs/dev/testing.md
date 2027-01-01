# 验证共享能力和游戏接入

从要证明的结果选择检查。比如修了旁观录像，库测试能证明输入没有漏记，浏览器还要播到切关并核对实际加载的程序。两项结果分别记录。缺原作资源或设备时，明确写出未验范围。

以下命令从仓库根目录运行。首次检出见[贡献指南](../../CONTRIBUTING.md)。产品选择、真实开局和验包步骤见[交付指南](../design/delivery.md)。

## 检查源码与选作

准备 Git 检出、Node.js 和[启动器指定版本的 Bun](../../launcher/.bun-version)，按[贡献指南](../../CONTRIBUTING.md)安装启动器依赖。原生时钟检查需要 C++17，其他测试可能需要更新的标准。用 `CXX` 指定编译器。

以 th10 为例，稀疏检出时先运行 `node tools/workspace.mjs select th10 --variant=both`，再检查两种模式。

```sh
npm run ports:check -- --game=th10 --variant=both --output=RESULTS
```

每次运行先在 `RESULTS/report.json` 写入新的 `runId`。选定作品和模式后，`requiredTargets` 列出本次目标，`targets` 逐项记录构建输入和检查结果。自动验收读取本次 `runId` 对应的 `status`，以 `passed` 为通过条件。`running` 表示尚未完成，`failed` 时可从 `failure` 或目标的 `gates` 定位原因。

用 `--all` 替换作品和模式参数可检查全部源码构建目标。预制运行包直接验包。新增检查时从[共用检查定义](../../tools/ports/shared-checks.json)核对适用范围。共享检查遇错中止时，日志用 `Failed` 指出失败项，用 `Not run` 列出尚未执行的项。

在 `launcher/` 执行 `bun run test:runtime-protocol`，可单查与 `ports:check` 共用的协议和触控行为。默认需检出所有适用的源码。普通版和多人版有独立目录时分别检查。th01 至 th04 每作两种模式共用源码，也分别执行启动流程。仅查 th03 多人版时，先把环境变量 `EAGLER_PORT_CHECK_GAMES` 设为 `["th03"]`，`EAGLER_PORT_CHECK_VARIANT` 设为 `multiplayer`，测后清除。

核对旧版构建和设备验收可查[按作品归档的原始记录](../../archive/port-reports-20261229/README.md)。其中的清单、分项编号和源码摘要对应记录所列的构建与样本。

### 指定必跑用例

按[测试归属](../design/runtime.md#测试归属)从根目录的 `tests/` 选择行为。以下示例检查 th08 两版的[练习菜单](../../tests/practice/cpu-choices.test.mjs)和 th128 的[合作掉落](../../tests/netplay/th128/world/enemy-drops.test.mjs)。后者要用两版源码和支持 C++20 的编译器。前两条命令只在稀疏检出时需要。

```sh
node tools/workspace.mjs select th08 --variant=both
node tools/workspace.mjs select th128 --variant=both
node tools/ports/required-tests.mjs tests/practice/cpu-choices.test.mjs tests/netplay/th128/world/enemy-drops.test.mjs
```

[根 CI](../../.github/workflows/ci.yml) 通过[同一入口](../../tools/testing/discovery.mjs)递归查找 Node 测试。每个目录都要找到测试文件，每个文件都要有实际通过的用例。共享夹具放在 `fixtures/` 或使用普通模块名。指定必跑场景时，传入一个文件，用 `-t` 选择用例名片段。每个片段都要匹配，命中的用例必须执行。

[源码检查](../../tests/runtime/source-suite.mjs)按输入分开执行。准备好下文的 PC-98 和兽王园程序、[天空璋测试程序](../games/th16.md#本机复验)、Relay 运行依赖和 FFmpeg 后，运行 `node tests/runtime/source-suite.mjs`。它列出源码、原作对照、完整浏览器包三类文件的数量。文件内同时存在固定样本和原盘场景时，分别报告执行与跳过的用例。

设置 `WASI_SDK_ROOT` 后，运行 `node tests/runtime/source-suite.mjs th09 th11 th11-mp th15 th15-mp th17 th17-mp`。每个目标单独编译，输出核心摘要，直接验证花映塚的输入顺序、攻击队列、弹幕重置及录像中的 CPU 决策与碰撞快照，地灵殿的模拟帧计数，绀珠传的脚本边界和鬼形兽的动画对象回收。可单独指定其中任一目标。

花映塚的普通档和多人档可用同一份发行程序验收。设置 `EMSDK`，运行 `node ports/th09/web/scripts/build-sdl.mjs --release`，再运行 `node tools/ports/required-tests.mjs tests/th09/web/server/managed-storage.test.mjs`。自定义构建目录时，把 `TH09_RELEASE_WASM` 指向生成的 `th09.wasm`。原版归档对照和完整站点检查分别运行 `node --test tests/th09/web/oracle/archive.test.mjs`、`node --test tests/th09/web/server/release.test.mjs`。

原作对照从 [Web 测试入口](../../tests/runtime/web-suite.mjs)选模式。以绀珠传多人版为例，先运行 `node tests/runtime/wasi-comparison.mjs th15-mp`，备好目标版本的程序和数据后运行 `node tests/runtime/web-suite.mjs th15-mp cpp`。验完整浏览器包时改用 `sdl`，在末尾追加文件名可指定必跑场景。天空璋使用 `bash tests/th16/run.sh`。

在完整检出中，`node tools/ports/required-tests.mjs tests/th07/core.test.mjs -t cooperative-rules` 用妖妖梦的角色、道具和练习代码核对双人及三人结界、满火力掉落和 F2 至 F4 的资源扣减。需要 Node.js 24、Python 3 和 C++20 编译器。用 `node tools/ports/required-tests.mjs tests/th06/core.test.mjs tests/th07/core.test.mjs tests/runtime/callback/options.test.mjs` 逐项验证两作的协议、三席补发、输入、回滚、回放和网页选项。妖妖梦的 `missile` 用三席各八种动画验证命中和伤害，`texture` 用真实加载器和记录绘制命令的设备验证角色、立绘、本地化图像与文字上传。运行前先检出头文件。

```sh
git submodule update --init --depth=1 -- ports/th06/vendored/SDL ports/th07/vendored/SDL ports/th07/vendored/SDL_image ports/th07/vendored/SDL_ttf
node tools/ports/required-tests.mjs tests/th07/core.test.mjs -t missile -t texture
```

在 `launcher/` 运行 `bun run test:replay-determinism`，用相同的检查入口验证红魔乡和妖妖梦的普通与多人回放。输入流覆盖按键边沿、对话和实时输入隔离。关卡入口恢复种子、角色、资源、得分与录像光标，妖妖梦另核对结界、录像版本和慢速模式。显示回调按不同刷新率和长帧检查推进次数。

### 构建测试程序

根 CI 用本次构建的四作 PC-98 程序核对两种模式的模块清单和字节，再用兽王园的主程序与帧模块验证迟到输入。PC-98 测试用夹具提供数据，梦时空的 4096 帧输入对照直接调用生产核心。复跑时准备 WASI SDK 34、Emscripten 6.0.9、PowerShell 7、CMake、Ninja、NASM 和 Rust 的 `wasm32-unknown-unknown` 目标，将 `WASI_SDK_ROOT` 和 `EMSDK` 指向各自的 SDK 根目录。

```sh
out=$(mktemp -d)
export TH01_WASM_CXX="$WASI_SDK_ROOT/bin/clang++" PC98_TEST_PROGRAMS="$out/pc98"
node tests/pc98/build-programs.mjs
export TH03_TEST_CLASSIC="$PC98_TEST_PROGRAMS/th03/native-core/classic.js"
node tools/ports/required-tests.mjs tests/pc98/runtime-program.test.mjs tools/build/pc98-inputs.test.mjs
node tools/ports/required-tests.mjs tests/th03/native-controls.mjs -t "production Wasm"
export TH19_BUILD_DIR="$out/objects" TH19_OUTPUT_DIR="$out/multiplayer"
node ports/th19/scripts/build-runtime.mjs --release --multiplayer
TH19_TEST_RUNTIME="$TH19_OUTPUT_DIR" node tools/ports/required-tests.mjs tests/th19
```

### PC-98 启动与输入

准备 th01 至 th04 源码和启动器依赖。前两条分别检查全部模式和 th03 多人协议，最后一条单查 th01 与 th04 的帧率控制。

```sh
node tools/ports/required-tests.mjs tests/pc98/managed-adapter.test.mjs
node tools/ports/required-tests.mjs tests/pc98/managed-adapter.test.mjs -t "th03/multiplayer pc98 protocol:"
node --test tests/pc98/presentation.test.mjs
```

适配测试通过真实网页入口和输入模块检查启动、操作、存档同步及退出。测试替身提供引擎、浏览器和存储，真实设备输入另验。

[灵异传控制检查](../../tests/th01/controls.test.mjs)逐帧比较双人和三人输入，[浏览器 Worker](../../tests/th01/worker.test.mjs)核对回滚与副作用。准备 [Playwright](../../launcher/tests/requirements-browser.txt)、Chromium 和 WASI SDK 34，在 Bash 中将 `WASI_SDK_ROOT` 指向 SDK 根目录。也可以将 `TH01_TEST_RUNTIME` 直接指向已有的 `build-eagler` 后运行最后一条命令。

```sh
output=$(mktemp -d)
TH01_WASM_CXX="$WASI_SDK_ROOT/bin/clang++" node ports/th01/scripts/build-eagler.mjs --source=ports/th01 --skip-optional-music --output-root="$output"
export TH01_TEST_RUNTIME="$output/build-eagler"
node tools/ports/required-tests.mjs tests/th01
```

用 `node tools/ports/required-tests.mjs tests/pc98/native-input.test.mjs` 检查封魔录和梦时空的原生输入。核对实际包时使用以下入口。

| 作品 | 输入 | 从仓库根运行 |
| --- | --- | --- |
| 封魔录 | `TH02_TEST_BUILD` 指向含 `full.mjs` 的目录，`TH02_TEST_DATA` 指向自备的 `th02.data` | `node tools/ports/required-tests.mjs tests/netplay/th02/confirmed-browser.mjs` |
| 梦时空 | `TH03_TEST_CLASSIC` 指向编译好的 `classic.js`，`TH03_TEST_DATA` 指向自备的 `th03.data` | `node tools/ports/required-tests.mjs tests/th03/native-controls.mjs` |

梦时空的 4096 帧输入对照可在命令末尾加 `-t "production Wasm"` 单独运行，提供 `TH03_TEST_CLASSIC` 即可。[双席回滚对照](../games/pc98.md#网页与对照)使用同一构建的控制器与模拟核心，比较准时输入、迟到纠正、录像与旁观。

程序检查用合成 DATA 在 Chromium 里打开四作的普通和多人入口。对灵异传、封魔录和幻想乡，运行 `node tests/pc98/packaged-shell.mjs 作品编号 构建目录` 核对装载模块、存档目录与退出。封魔录另运行 `node tests/runtime/th02/native-browser.mjs 构建目录`，通过 IDBFS 重开存档和录像，核对预览与观战的写入隔离。恢复主画布和离屏画布时，采样与模拟计数应保持原值。

### 同步与来源

单作同步、合并预览和历史投影见[同步与来源历史](port-sync.md)。用 `python tools/ports/check-history.py --subtree ports/th12` 检查一个目录导出的内容和父链。

## 编译共享库

使用 CMake 3.20 以上版本和 C++17 编译器。确保 CMake 能找到 Node.js，才会登记对应的 JavaScript 测试。单独导出 `common` 的仓库将下列 `-S common` 改为 `-S .`。

```sh
cmake -S common -B build/common -DEAGLER_COMMON_BUILD_TESTS=ON
cmake --build build/common --config Release
ctest --test-dir build/common -C Release --output-on-failure
```

默认检查独立库。在完整仓库验证接入时，配置阶段可按以下范围选择。

| 范围 | 额外参数与检查 |
| --- | --- |
| 一作两种模式 | `-DEAGLER_COMMON_TEST_GAME=th10`。只检出一种时加 `-DEAGLER_COMMON_TEST_VARIANT=normal` 或 `multiplayer` |
| 所有作品 | `-DEAGLER_COMMON_TEST_GAME=all`。再运行 `node --test "tools/ports/common/*.test.mjs"` 核对跨作使用点，需要作品和 Relay 源码 |
| PC-98 网络暂停 | 全仓模式下找到 Python 和 NASM 才添加[补丁对照](../../common/tests/test_pc98_pause_overlays.py)。可指定 `EAGLER_COMMON_NASM`。客机测试还需要 Unicorn |

### 回滚与公共规则

检查迟到输入和跨关重演时，按[跨作回滚验证](../design/netplay.md#跨作回滚验证)运行实际消费者。检查 [PC-98 派发后的更正](common.md#派发输入和完成模拟)用 `node --test tests/pc98/frame-driver.test.mjs`，直接执行仓库中的 WebAssembly。th128 的独立测试默认只调用模型，按[合作复验](../games/th128.md#复验观战和回放)指定真实联机模块。

验证改一处公共规则是否影响所有接入者，在完整检出中用支持 C++20 的编译器运行 `node tests/runtime/frame-policy.mjs`。无需零售资源或房间服务。[脚本](../../tests/runtime/frame-policy.mjs)先观察允许预测时能否推进，再在临时副本改为等待远端确认，最后撤回。各作都应输出 `advance wait advance`。改规则后旧判据必须失败、新判据通过，撤回后反过来。th06、th07 使用各自协议和同步推进接口，其他作品通过相应会话或运行时接入。

对比 th06 和 th07 的回滚存储开销，运行 `python tools/ports/benchmark-rollback-journal.py --before-ref REVISION --toolchain native`。将 `REVISION` 换成历史提交。工具用同一编译器轮换执行[同一负载](../../common/testkit/rollback-journal-benchmark.cpp)。测试 Wasm 时改用 `wasm` 并设置 `EMSDK`。这里测的是存储开销，不能推算完整一局的延迟。

### 本机房间与切线

用两个独立进程进入同一间花映塚双人房。两个席位通过 [Relay](../../services/relay/) 完成入座、准备和开局，再通过直连 UDP 互发控制、输入和修复包。任一席位退出异常、线路不符、包序或发送席错误都会使[检查](../../common/tests/rtc-room-browser.mjs)失败。

在仓库根目录按 [CI](../../.github/workflows/ci.yml) 准备 Node.js 24、CMake、C++17、OpenSSL、libcurl、nlohmann-json 和带 plog 的 libdatachannel 源码。将 `SDK` 指向该源码目录。此构建从中编译房间所需的 WebSocket 和 TLS，关闭 WebRTC。

```sh
npm ci --prefix services/relay --omit=dev --ignore-scripts
cmake -S common -B artifacts/udp -DEAGLER_COMMON_NATIVE_ROOM=ON -DEAGLER_COMMON_NATIVE_WEBRTC=OFF -DEAGLER_COMMON_ROOM_SDK_SOURCE="$SDK"
cmake --build artifacts/udp --target eagler_common_udp_room eagler_common_native_room_handoff_test
ctest --test-dir artifacts/udp --no-tests=error --output-on-failure -R '^eagler-common[.]native-room-handoff$'
```

[切线测试](../../common/tests/native-room-handoff-test.cpp)用环回转发器丢弃旧线路控制包和新线路修复包，核对重传顺序、同局切换和迟到的提交。另在启用 WebRTC 的构建目录执行 `cmake --build BUILD --target eagler_common_rtc_room_browser`，用 Chromium 验双浏览器重启 ICE 和混合双席各自更换连接。跨机器实战按[接入验证](../design/netplay.md#接入验证)记录双方路线与确认末帧。

### 原生安装与合作房间

普通版完成 CMake 安装后，用 `node tests/runtime/native-solo-install.mjs th08 安装目录 构建目录/install_manifest_NativeRuntime.txt` [核对安装回执和坏包回退](../../tests/runtime/native-solo-install.mjs)。th10 使用同一命令并替换作品名和路径。测试只改临时副本，可检查交叉编译的 Windows 包。

Linux 下先运行 `npm ci --prefix services/relay`，再用 `node tests/th08/native-room.mjs 已安装的多人程序 本地游戏数据文件` 验证迟到旁观、退局和原座恢复。[th10 的入口](../../tests/th10/native-room.mjs)参数相同。两作各用自己的程序和数据。脚本启动本机 Relay，为各席位分配临时存档目录，并用 `--frame-times` 记录对局进度和帧耗时。

要验证自然结算，在命令前加 `ROOM_RUNTIME_SETTLEMENT=1`，并将 `Xvfb` 和 `xdotool` 加入 PATH。[共用测试](../../tests/runtime/native-coop-room.mjs)等待两位玩家同帧进入结算，在独立显示器上先操作客人、再操作房主，核对各自回座。[th08 测试](../../tests/th08/native-room.mjs)还检查客人用映射到 Z 的 A 键确认并保存第一槽录像、房主用默认按键放弃保存。th10 可单独用 `NATIVE_ROOM_STALL=1` 复验断流恢复和等待时主动退局。

[th11](../../tests/th11/native-room.mjs)、[th15](../../tests/netplay/th15/native-room.mjs) 和 [th17](../../tests/th17/native-room.mjs) 也按这个顺序接收已安装的多人程序和 DAT 路径。分两次运行，使用同一对输入。自然结算和断流是互斥的场景。

- `ROOM_RUNTIME_SETTLEMENT=1` 等两席确认同一终局，再依次检查各自的录像和回房。客人先退后，房主应仍能操作自己的菜单。
- `NATIVE_ROOM_STALL=1` 要求可用的 WebRTC 和 ImageMagick 的 `import`。先暂停一端约 17.5 秒并恢复，双方必须继续推进。第二次等约 23.5 秒，两端仍然留在游戏且不再推进。测到等待按钮按下的画面变化，再松开退出。只看到回房可能是连接超时，不能单独证明按钮生效。

要复验 Flutter 房主的启动请求，装好上述 Relay 依赖后，在 `native` 内执行 `TOUHOU_VERIFY_RELAY_ROOMS=1 flutter test test/room/room_session_test.dart`。测试在回环网络中依次创建三作的房间，替换客人的已准备程序后核对两席都需要重新准备，再验证手动四帧延迟和原程序交接。

## 浏览器交付

运行[合作旁观](../../tools/ports/mp-browser.mjs)的 `ports:mp` 前，稀疏检出还需 `git sparse-checkout add services/relay`。从仓库根目录运行 `npm ci --prefix services/relay` 安装 Relay 及测试使用的 `ws`，准备浏览器和[多人运行包清单](../design/delivery.md#验证与交付)。

[浏览器入口](../../tools/browser/launch.mjs)使用本机 JavaScript 或 Python Playwright。Python 依赖见[安装清单](../../launcher/tests/requirements-browser.txt)。用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定浏览器。默认使用软件渲染，`NATIVE_GPU=1` 或 `PIXEL_GPU=1` 可选本机 GPU。

让[交付检查](../../tools/browser/verified-runtime.mjs)跟踪浏览器收到的脚本和 Wasm 响应，关页前执行 `await delivery.assertComplete()`。用 `node --test tools/browser/verified-runtime.test.mjs` 检查跨域重定向。只有候选脚本与 Wasm 都收到、字节都匹配才算通过。脚本被替换、Wasm 被替换和缺少 Wasm 都要报错。

### 同一浏览器房间内的旁观、结算和再开

[三实例测试](../../launcher/tests/browser/test-room-runtime-retention.mjs)使用 Chromium、两席玩家和一位迟到的旁观者。准备好 `launcher` 和 `services/relay` 的依赖。从仓库根目录运行下面的例子，将两个路径换成本机同作的多人包目录和 DAT 文件。包目录下应有 `th17.html` 和配套的程序文件。可用 `EAGLER_CHROME_PATH` 指定浏览器。

```sh
export ROOM_RUNTIME_GAME=th17
export ROOM_RUNTIME_ROOT=/path/to/packages/th17-mp
export ROOM_RUNTIME_DATA=/path/to/th17.dat
export EAGLER_SHARED_GOTHIC="$PWD/common/fonts/msgothic.ttc"
export EAGLER_SHARED_UNIFONT="$PWD/common/fonts/unifont.otf"
cd launcher
ROOM_RUNTIME_SETTLEMENT=1 ROOM_RUNTIME_STALL=1 node tests/browser/test-room-runtime-retention.mjs
```

支持三人联机等待的作品可另跑 `ROOM_RUNTIME_STALL=1 ROOM_RUNTIME_STALL_PLAYERS=3 node tests/browser/test-room-runtime-retention.mjs`。三个页面都坐入参战席，不开旁观和结算检查。查看同一输出目录下的 `three-players.json`，确认三席缺帧后保留画面、补帧后恢复推进。第二次断流时，取消触点不能结束本局。明确确认后首个退出请求被丢弃，重试必须沿用同一个请求号。

换测 th11、th15 时同时更改作品名和两个路径。普通旁观和换席测试不需要这两个开关。th15 还要单跑一次不带结算的命令，检查掉线存档与启动器退局同时到达。软件渲染可按需加 `ROOM_RUNTIME_RENDER_SCALE=1`，只对支持原尺寸倍率的作品生效。检查 `launcher/.cache/native-room-retention/作品名/result.json`，核对重复旁观、第二局换席、网页与 Wasm 实例保留、程序和 DATA 无重载。再次运行同一作前先另存结果。

th15、th17 另跑一次 `ROOM_RUNTIME_SETTLEMENT=pause node tests/browser/test-room-runtime-retention.mjs`。第三次旁观期间先取消再确认共同暂停菜单的保存退出。检查两席录像停在同一帧、客人先回房时房主仍可操作、旁观端自动回房且不写录像，随后换席再开。

## 原生设备

[设备测试](../../tests/runtime/devices/CMakeLists.txt)需要 SDL 3.2 以上版本。Windows 下让 `PATH` 包含 SDL3.dll 所在目录。

```sh
cmake -S tests/runtime/devices -B build/devices
cmake --build build/devices --config Release
ctest --test-dir build/devices -C Release --output-on-failure
```

输入用虚拟手柄检查插拔、失焦和重按。音频用 SDL 的 dummy 驱动和内存 PCM 样本检查回调供数，Windows 另验 th20 的队列补充。听感与实体设备延迟仍需实机确认。

- Windows 和 Linux 下把 `TOUHOU_TEST_VOLUME_HOST` 设为本次构建的 `launcher-volume` 可执行文件绝对路径。Visual Studio 的 Release 构建通常位于 `build/devices/Release/launcher-volume.exe`。在 `native/` 运行 `flutter test test/game/game_volume_session_test.dart`。两路音量从 100 开始，游戏返回音乐 12、音效 31。启动器依次验证未改、确认 49、确认 49 再恢复 100，下一局的音乐分别为 12、49、100，音效均为 31。另查写入失败重试和旧局回执晚到。
- 有 GLES 3 显示环境时，配置加 `-DCHECK_TOUCH_DISPLAY=ON`。需要 FreeType、GLESv2 和项目的 JSON 依赖。设备和局内交互检查都可以用 `GLES_INCLUDE`、`GLES_LIBRARY` 指定头文件目录和库文件。重建窗口后比较横竖屏布局、像素、双指操作和失焦状态。

### 局内菜单与触控

[局内交互检查](../../common/tests/overlay/)使用启动器的[共用触控布局](../../native/assets/touch_layout_catalog.json)、实际字体、SDL 窗口和 GLES 3 画面。独立绘制与合并绘制共用同一组动作。打开线路菜单后按住确认，检查回到游戏前必须先松键。在聊天框中使用 Alt、Tab 和数字键，检查文字编辑一直持有焦点。聊天断开时按住旧方向再按新方向，游戏应立即响应新方向。

```sh
cmake -S common/tests/overlay -B build/overlay -DCMAKE_BUILD_TYPE=Release
cmake --build build/overlay --config Release
ctest --test-dir build/overlay -C Release --output-on-failure --no-tests=error
```

需要 SDL 3.2、FreeType、GLES 3、nlohmann/json 和 Node.js。用 `-DPROBE_LAYOUT=<文件>` 可以指定布局。Windows 上将同一套 ANGLE 的导入库和运行库配对。Linux 无窗口环境可设置 `SDL_VIDEO_DRIVER=offscreen`、`EGL_PLATFORM=surfaceless` 和 `LIBGL_ALWAYS_SOFTWARE=1`，通过 Mesa 读回画面。

### Windows 安装包

SDL 3.4.12 反复初始化设备通知时可能泄漏句柄。使用 SDL 提交 `f87239e71e42da91ca317a12eefb82cfbf3393eb`，在独立 SDK 目录应用[热插拔补丁](../../common/third_party/sdl3/windows-hotplug.patch)并重建共享库。复用构建目录时显式更新 `SDL3_DIR`，避免继续用缓存中的旧 SDK。

用 CMake 3.27 以上版本运行[安装样本](../../common/tests/windows-runtime/CMakeLists.txt)。将 `SDK` 换成安装前缀。样本放入同名旧 DLL，核对最终装入的库与链接目标一致，再检查反复初始化和退出。

```sh
cmake -S common/tests/windows-runtime -B build/runtime-test -DCMAKE_PREFIX_PATH=SDK -DCMAKE_BUILD_TYPE=Release
cmake --build build/runtime-test --config Release
ctest --test-dir build/runtime-test -C Release --output-on-failure
```

### Android 真机

先按[Android 游戏宿主](common.md#android-游戏宿主)选库。以下示例检查仅含 th10 的 arm64 包。替换 APK、工具与构建目录，合包时为每个实际运行库重复传入 `--runtime`。

```sh
python common/android/check-apk.py APK --readelf LLVM_READELF --abi arm64-v8a --runtime th10 --cmake-build BUILD_DIR
```

Gradle 构建时，`BUILD_DIR` 要指向该 ABI 含 `CMakeCache.txt` 的目录。[验包工具](../../common/android/check-apk.py)根据其中的 `CMAKE_LIBRARY_OUTPUT_DIRECTORY` 定位未剥离的库，再比对启动参数、Build ID、符号、动态依赖及 `android-licenses.tsv` 对应原件。只有 APK 时，可用 `--require-shared-fonts` 代替 `--cmake-build`。此时无法核对未剥离符号与许可原件，`licenseSources` 为 `null`。

各目标通过 `EAGLER_ANDROID_LICENSES` 声明许可文件。同名且字节相同的原件共用一份。只有 LF 和 CRLF 换行不同时，额外原件加 SHA-256 后缀，分别核对。正文不同会导致配置失败。显式空串仅表示目标没有单独打包的声明，不能据此认定全部依赖已经审清。

运行库 ELF 的 `SONAME` 必须匹配 APK 中的文件名，且库须导出宿主实际调用的 `SDL_main`。使用 SDL_image 的作品共享 `libSDL3_image.so`，检查器按 `IMG_Load_IO` 核对解码入口归属。

在 `native/android` 运行 `gradlew assembleReleaseAndroidTest -Ptarget-platform=android-arm64`。在专用设备上分别安装正式包和验收包，用 SDK 的 `adb server-status` 核对常驻服务。向 `com.touhouonline.touhouonline.test/com.touhouonline.touhouonline.NativeGameDiagnostics` 传入以下参数。

- `game` 选择支持帧时采集的作品，默认为 th10。`sessions` 至少为 1。核对实际启动作品、本局触控与回执，退出后检查本局帧时文件有新样本。收到 `exit` 后再开始下一局。
- th10 普通游戏可用 `inputLatency` 选择 `stable`、`adaptive` 或 `front`。该参数只覆盖本次启动快照，测录像时必须省略。
- 录像先经启动器导入，再传入库后的 `replayName`、`stage` 和 `unpacedReplay`。要覆盖本次限帧设置时传 `limit60`。

检查退出回执时，连续启动两局 th10。第一局从齿轮菜单退出，第二局按一次系统返回。两次都应先看到 `Game main returned 0`，再回到作品详情。逐局核对独立的帧记录与音量会话编号。输入法可见时先由输入法处理返回。[宿主](../../native/android/app/src/main/java/com/touhouonline/touhouonline/GameActivity.java)收到返回后向 SDL 请求退出，游戏线程 5 秒内未结束则关闭页面并保留失败回执。

先区分逻辑步进、请求的刷新率和实际显示间隔。锁 60 帧的游戏在 90 Hz 设备上可能交替显示 11.11 和 22.22 毫秒。后者会超过 20.83 毫秒的浮层阈值，不能单凭计数判定卡顿。th10 开启 `--frame-times FILE` 后查看 `FILE.present.csv`，核对交换、GPU 完成、合成和扫描时间。缺少时间戳、查询失败和真实长帧要分开。回调到显示的差值不等于触摸到发光的延迟。见[显示采样记录](../../archive/android-cadence-20261207/README.md)。

## 录像轨迹比较

[录像比较工具](../../common/testkit/replay-verifier/)按逻辑帧比较两份 JSONL 轨迹。运行方法见[重建原版行为](../design/delivery.md#重建原版行为)。轨迹应有 `run-start`、分段生命周期、逐帧状态和完整的 `run-end`。先查身份、字段版本、记录缺口和结束位置，再找第一个状态分歧。

```sh
node --test common/testkit/replay-verifier/replay-verifier.test.mjs common/testkit/replay-verifier/capture-file.test.mjs
```

### 原版录像状态采集

th06 和 th07 的 [Windows 观察器](../../common/testkit/replay-verifier/windows-present-observer/)在 D3D8 的 Present 边界记录录像状态。需要 Visual Studio C++ x86 构建工具和隔离的 32 位零售版副本。以下以 th06 为例。用第一条命令构建后，将生成的 `d3d8.dll` 放在该副本旁，设为有效窗口模式，再运行第二条命令。

```powershell
.\common\testkit\replay-verifier\windows-present-observer\build.ps1 -Game 6 -OutputDirectory C:\eagler\observer
python common/testkit/replay-verifier/windows-present-capture.py --game 6 --executable C:\oracle\th06.exe --working-directory C:\oracle --demo-count 1 --output C:\eagler\th06-present.json
```

th07 将两处游戏参数改成 7，并换用对应路径。确认 `replay-verifier-present.bin` 长度是 64 字节的整数倍，记录有效且递增。保留标识 Demo 边界的非活动行，转为约定的 JSONL 后再比较。该工具读出录像状态，画面像素仍须另验。

## 画面检查

[Presentation Lab](../../common/testkit/presentation-lab/contracts.d.ts)比较同一逻辑帧的重复绘制。外部测试驱动通过 `RuntimeDriverV1` 冻结、单步和恢复，`ObservationAdapterV1` 解码观察记录。生产包不含工作台。首次接入先核对以下行为。

- `freeze` 返回当前会话令牌。`resume` 校验令牌并丢弃冻结期间的墙钟时间。`advanceOneTick` 只在完整逻辑步结束后报告成功。
- `drawOnly` 走真实绘制路径。不得采集输入或推进录像、随机数、音频队列和模拟计数。插值范围为 0 到 1，开启外推能力后可用 1 到 2 观察从当前帧向前一帧的预测。
- 用实际逻辑帧号、绘制序号、对象地址与代次对齐原始样本。缺失、格式错误或未覆盖的状态标为 `unknown`。

```sh
node --test common/testkit/presentation-lab/controller-core.test.mjs common/testkit/presentation-lab/release-contract.test.mjs
```

### th08 绘制检查

设置 `EMSDK`，让 `EAGLER_FONT_ROOT` 指向同时含 `blend.bin` 和 `cp932.bin` 的本地目录，`TH08_LAB_DATA` 指向自备的游戏数据文件。安装 Python Playwright 和 Chromium。前两条命令构建并打包诊断程序。启动服务后另开终端执行最后一条命令。

```sh
node ports/th08/portable/build.mjs --presentation-lab
node ports/th08/portable/package-eagler.mjs --presentation-lab
node tests/th08/presentation-lab/serve.mjs
python tests/th08/presentation-lab/verify-browser.py
```

Windows 可在 PowerShell 用 `./tests/th08/presentation-lab/start-lab.ps1 -Build` 代替前三条命令。此脚本在未设置 `EAGLER_FONT_ROOT` 时查找 `ports/th08/build-eagler/fonts`。

### th11 帧间位移巡检

设置 `EMSDK`、含 `cp932.bin` 的 `EAGLER_FONT_ROOT`、Gothic 字体 `TH11_LAB_FONT` 和自备数据 `TH11_LAB_DATA`。启动服务后另开终端执行最后一条命令。

```sh
node tests/render/th11/presentation-lab/build.mjs
node tests/render/th11/presentation-lab/serve.mjs
node tests/render/th11/presentation-lab/campaign.mjs --demo 0 --ticks 300 --stride 30
```

先核对 `build` 中的版本和 Wasm 摘要。`complete` 只说明跑完，还要看 `checked` 与 `flagged`。按对象代次、脚本和图层定位跳变。单独传入 `--presentation-lab` 时，即使从 th11 多人目录执行也会选普通版。联机等待和回滚后的画面要另验多人构建。

## 发布来源

发布审计读取[有效资产清单](../../launcher/config/reviewed-source-assets.json)，逐项核对文件和来源证据的 SHA-256。历史记录保留原始字节。[th08 打包快照](../../tools/ci/fixtures/th08-packaging-source.txt)取自提交 `991e7cdf9060252e022eba25431254c6a0ce73e9` 的 `ports/th08-mp/portable/package-architecture.mjs`，原脚本 SHA-256 为 `219578162ce4f2622358f71d39895ef9ec80f5ac9f09c3f40121a0ca2d2e270f`。它记录了音频依赖和许可的来源。
