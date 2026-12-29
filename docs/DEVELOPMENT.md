# TH08 多人版开发指南

本目录打包入口固定使用 TH08 产品身份，普通版与 MP 由显式构建参数选择。编译模块文件名可与其他作品相同。

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th08-mp.md)。命令从仓库根目录运行；示例使用 PowerShell。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3 和 Emscripten SDK 6.0.9（示例路径为 `C:\tools\emsdk`，命令中的 `--emsdk` 指向 SDK 根目录）。首次使用安装 Launcher 依赖。准备本机 `th08.dat`；`EAGLER_FONT_ROOT` 目录须含 `blend.bin`、`cp932.bin`。Host 另需可读的日文字体和 Unifont。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
$env:EAGLER_FONT_ROOT='C:\local-content\th08-fonts'
$env:EAGLER_TH08_DATA_FILE='C:\Games\TH08\th08.dat'
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th08'
$env:EAGLER_TOUHOU_NETPLAY_RELAY='ws://127.0.0.1:18142/'
node launcher/scripts/build-runtime.mjs --game=th08 --variant=multiplayer --emsdk='C:\tools\emsdk'
node ports/th08-mp/portable/package-eagler.mjs --multiplayer
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

根配方的多人版启用 `thcrap`、`thprac`。编译产物在 `ports/th08/web/artifacts/multiplayer/`；Runtime 在 `ports/th08-mp/build-eagler-multiplayer/`。Host 在 <http://127.0.0.1:8130/>。进入房间还需在第二终端启动 Relay：首次运行 `npm --prefix services/relay ci --ignore-scripts`，之后运行 `npm --prefix services/relay start`。

## Windows 原生构建

游戏核心目标为 `th08_runtime`，SDL 宿主默认开启。新工具链可先做[独立核心检查](../../../docs/adaptation/build.md#独立核心检查)，设备与完整程序另行验收。

使用[普通版 Windows 构建](../../th08/docs/DEVELOPMENT.md#windows-原生构建)的 x64 工具链和资源布局。另需 libdatachannel、OpenSSL 与 nlohmann_json。可通过 `TH08_LIBDATACHANNEL_SOURCE` 指定含依赖子模块的 libdatachannel 源码目录。

```powershell
$build = Join-Path $env:TEMP 'eagler-th08-mp/build'
$sdk = 'C:/tools/native-x64'
$mesa = 'C:/tools/mesa'
$package = 'C:/packages/th08-mp'
cmake -S ports/th08-mp -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DCMAKE_PREFIX_PATH=$sdk" "-DTH08_GLES_ROOT=$mesa/mesa-devel" "-DEAGLER_NATIVE_GLES_RUNTIME_DIR=$mesa/mesa-release/x64" "-DTH08_LIBDATACHANNEL_SOURCE=C:/tools/libdatachannel"
cmake --build $build --parallel 2
cmake --install $build --prefix $package --component NativeRuntime
```

安装后按[原生运行包准备](../../../docs/adaptation/build.md#原生运行包准备)生成产品 `th08mp` 的运行目录，从准备结果的 `entry` 启动：

```powershell
& 'PACKAGES/GENERATION/windows-x64/bin/th08-mp.exe' --content 'C:/local-content/th08' --room 'C:/local-session/th08-room.json'
```

桌面启动器使用 `--launcher-room`，从标准输入读取本局信息。单独传入 `--room-generation` 可查询已准备好的运行包版本。Android 宿主使用 `--room-json`，身份清单见 [Android 游戏宿主](../../../common/android/README.md)。

使用 `--room` 文件时，房间 JSON 的 `runtimeGeneration` 使用准备结果，`setup` 由 `configureMultiplayer` 携带对应 `buildWords` 生成，`relay` 为本局连接地址，观战时另传 `spectator` 客户端 ID。入口先核对本机文件和房间身份，再加载资源。观战用 Space 暂停或继续，方向键左右跳转，End 回到直播，Esc 退出。`--frame-times` 输出实战和过渡帧的处理耗时。[双人房间与观战实测](../../../archive/th08-windows-native-20261128/README.md#双人房间与观战)

## Linux 原生联机

使用[普通版 Linux 依赖与资源布局](../../th08/docs/DEVELOPMENT.md#linux-原生构建)，将 CMake 源码目录改为 `ports/th08-mp`、目标程序改为 `th08-mp`。另准备 libdatachannel、OpenSSL 和 nlohmann_json，安装的 SDK 加入 `CMAKE_PREFIX_PATH`；也可用 `TH08_LIBDATACHANNEL_SOURCE` 接入源码及依赖子模块。网络 SDK 的构建与能力约定见[共用原生传输](../../../common/README.md)。

通过 `NativeRuntime` 安装程序和 RtMidi 许可，系统提供对应的运行库。会话 JSON 与观战操作沿用 Windows 入口。[双人、迟加入观战与退出验证](../../../archive/native-platform-audit-20261130/README.md#th08-原生依赖与-linux-入口)

## 源码与验证

直接运行 `portable/build.mjs` 时，`TH08_OUTPUT` 可指定编译输出目录，相对路径从本作 `web/` 解析。未设置时沿用 `TH08_MP_BUILD_ROOT` 或默认目录。

`web/cpp/` 是游戏和 SDL 宿主；`portable/multiplayer/` 是合作玩法和网络接入；`portable/browser/`、`portable/input/`、`portable/sdl/` 提供浏览器端代码。高刷新率检查在 `ports/th08-mp/` 执行 `node portable/check-high-refresh-contract.mjs`。

从主仓库根目录运行 `node tools/ports/required-tests.mjs tests/th08/cooperation.test.mjs`，或替换为下表的其他文件。加 `-t overflow` 可单查道具转交。默认使用本机 C++17 和 C11 编译器（`CXX`、`CC`，默认 `g++`、`gcc`）。将 `WASI_SDK_PATH` 或 `WASI_SDK_ROOT` 指向 WASI SDK 34 可复验 WebAssembly，测试日志给出各程序 SHA-256。编译使用独立临时目录，无需游戏素材。

| 根目录下的用例 | 核对内容 |
| --- | --- |
| `tests/th08/cooperation.test.mjs` | 三席救援、传递道具与音效归属、资源隔离、敌人受伤，以及两种编译模式下的死亡和 Last Spell |
| `tests/th08/network-cadence.test.mjs` | 网络阻塞、纠正续跑、输入缺口调速、断线时的帧号与计数 |
| `tests/th08/frame-driver.test.mjs` | 逐帧追赶、录像版本兼容、跨关输入和 ECL 快照 |
| `tests/th08/presentation.test.mjs` | 多人距离淡化、使魔分层与色调、普通与多人特效槽位和游戏实现的编译 |
| `tests/th08/rollback.test.mjs` | 声音事件、确认超前时的文件提交与更正、弹幕动画回滚后的完整字节 |

逐帧追赶可将 `TH08_NETPLAY_BASELINE` 指向含旧版 `NetplayRuntime.cpp` 和 `NetplayRuntime.hpp` 的目录。跨关输入可将 `TH08_CONNECTION_BASELINE` 指向对照版本的 `NetworkConnection.cpp`。

双人和三人对局按席位消费移动、射击与低速输入，共享菜单和对话沿独立的合并输入推进。`portable/multiplayer/check-admission.py` 在真实原生帧与输入包交接中逐席核对实际消费的按键。

同一房间可由不同 Relay 入口接入。会话 ID 绑定作品、房间和局次，实际连接地址独立选择。Launcher 的 `test:room-title-preload:browser -- th08 0` 在 `ROOM_PREVIEW_MIXED_RELAY=1` 下使用同一 Relay 的两个地址，检查标题预加载、双人开局与相同逻辑帧的世界状态。

通关后的 Ending 与结果界面使用本地 60 Hz 时钟，持续完成更新、绘制和键盘／触控采样。最后一个已确认游戏帧保留为对局历史终点，各玩家独立推进结局与保存录像。

`portable/multiplayer/check-ending-lifecycle.py --url http://127.0.0.1:8140/ --output /absolute/results.json` 使用 `--multiplayer-fixtures` 构建与本作测试服务，检查坏结局、Final A、Final B 和三人结局。夹具从原生最后游戏帧进入 Supervisor 的 Ending 交接，后续使用真实结局脚本、SDL 单帧入口与浏览器动画循环，核对绘制、时间、独立确认、触屏点击和原生结果菜单。私有素材与字体沿用 `portable/multiplayer/serve.mjs` 的环境变量配置。

`node ports/th08-mp/portable/check-ending-controls.mjs --multiplayer` 从本次构建的源码清单定位游戏对象，检查结局确认与跳过、初始存档菜单和 Final A／B 路线。

## 普通版修改同步

普通版目录历史通过真实 Git 合并接入 MP，来源与接收范围见[普通版与多人版同步](../../../docs/adaptation/port-sync.md)。通用功能、练习源码和专项检查沿普通版更新，MP 保留席位输入、回滚、旁观与多人录像所有权。构建配方继续选择对应模式。

练习按键监视器使用独立内容快照，回滚复制容器内容；练习标量状态继续进入日志与校验。
