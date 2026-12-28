# th10 多人版开发指南

本目录打包入口固定使用 TH10 产品身份，普通版与 MP 由显式构建参数选择。编译模块文件名可与其他作品相同。

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th10-mp.md)。命令从仓库根目录运行；示例使用 PowerShell。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3 和 Emscripten SDK 6.0.9（准备方式见[共用工具链](../../../docs/adaptation/build.md#工具链)）；Launcher 打包还需 `ffmpeg`。首次使用安装 Launcher 依赖。原版目录须含 `th10.dat`、`thbgm.dat`；`EAGLER_FONT_ROOT` 须含 `blend.bin`、`codepages.bin`。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
node launcher/scripts/prepare-th10-content.mjs --original='C:\Games\TH10' --output='ports/th10/assets-ogg'
$env:EAGLER_FONT_ROOT='C:\local-content\th10-fonts'
$env:EAGLER_TH10_CONTENT_DIR=(Resolve-Path 'ports/th10/assets-ogg').Path
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th10'
$env:EAGLER_TOUHOU_NETPLAY_RELAY='ws://127.0.0.1:18142/'
node launcher/scripts/build-runtime.mjs --game=th10 --variant=multiplayer --emsdk='/path/to/emsdk'
node ports/th10-mp/portable/package-eagler.mjs --multiplayer
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

多人版配方启用 `thcrap`、关闭 `thprac`。准备目录含 `th10.data` 和 `bgm-ogg/`；多人编译产物在 `ports/th10-mp/web/artifacts/multiplayer/`，Runtime 在 `ports/th10-mp/build-eagler-multiplayer/`。TH10 和 TH10 Multiplayer 使用同一 Launcher 内容目录。Host 在 <http://127.0.0.1:8130/>；房间联调另开终端启动 Relay：首次运行 `npm --prefix services/relay ci --ignore-scripts`，之后运行 `npm --prefix services/relay start`。

ECL 指令返回位置通过所属资源解析，状态哈希沿用子程序与指令位置的语义。两版共用脚本引用测试，原生 CMake 的 `BUILD_TESTING` 启用 `th10-mp-script-references`。文件格式与宿主布局的验证见[脚本引用](../../../archive/native-platform-audit-20261130/README.md#th10-脚本引用)，整作覆盖见[x64 记录](../../../archive/native-platform-audit-20261130/README.md#th10-整作原生位宽)。

## Windows 原生构建

游戏核心为 `th10_runtime`，SDL 宿主默认开启。[独立核心检查](../../../docs/adaptation/build.md#独立核心检查)用于接入新工具链，完整程序按下方构建。

原生目标、配套 SDK 和资源布局与[普通版](../../th10/docs/DEVELOPMENT.md#windows-原生构建)一致，另需 libdatachannel 与[共用房间依赖](../../../docs/adaptation/build.md#原生构建)。Windows、Linux x64 已有完整程序与录像记录，arm64 沿共用接入路径验收。默认使用独立的多人存档目录。

```powershell
$build = Join-Path $env:TEMP 'eagler-th10-mp-desktop/build'
$package = Join-Path $env:TEMP 'eagler-th10-mp-desktop/package'
$sdk = 'C:/sdk/windows-x64'
cmake -S ports/th10-mp -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DCMAKE_PREFIX_PATH=$sdk" "-DTH10_GLES_ROOT=$sdk/gles" "-DEAGLER_NATIVE_GLES_RUNTIME_DIR=$sdk/bin" -DTH10_LIBDATACHANNEL_SOURCE=LIBDATACHANNEL_SOURCE
cmake --build $build --parallel 4
cmake --install $build --prefix $package --component NativeRuntime --config Release
```

安装后按[原生运行包准备](../../../docs/adaptation/build.md#原生运行包准备)生成产品 `th10mp` 的运行目录，从准备结果的 `entry` 启动：

```powershell
& 'PACKAGES/GENERATION/windows-x64/bin/th10-mp.exe' --content ASSETS --save PROFILE --room ROOM.json --frame-times frames.csv
```

由现有房间服务创建席位和局次。房间 JSON 的 `runtimeGeneration` 使用准备结果，`setup` 由 Launcher 携带对应 `buildWords` 生成，`relay` 为本局连接地址，观战端同时提供 `spectator` 身份。入口先核对本机文件和房间身份，再加载资源。F9 返回标题，F5 重新读取房间文件并加入。观战使用 Space 暂停，左右键前后定位，End 返回直播。

使用 `--replay FILE` 打开多人录像，默认按 60 Hz 播放。入口等待标题加载完成，再切换到录像。原生音频由设备回调消费已提交 PCM，定位时沿现有静音快进与补给任务推进。`--stage 1..7` 选择关卡，`--uncapped` 取消节拍等待。[共用入口约定与验证范围](../../../archive/native-platform-audit-20261130/README.md#th10-录像启动与音频供给)

[Windows 房间实测](../../../archive/th10-windows-native-20261128/README.md#windows-房间与观战)记录双人回滚、三人手动延迟和观战操作。

## 源码与验证

多人源码在 `web/cpp/multiplayer/` 和 `portable/multiplayer/`；共享 GLES、输入接口在 `portable/`。从 `ports/th10-mp/` 运行 `node portable/check-high-refresh-contract.mjs --multiplayer` 和 `node portable/check-presentation-purity.mjs --multiplayer`；纯度报告以 `unknown` 标记尚待归类的结果。

## 普通版修改同步

普通版目录历史通过真实 Git 合并接入 MP，来源与接收范围见[普通版与多人版同步](../../../docs/adaptation/port-sync.md)。通用功能、练习源码和专项检查沿普通版更新，MP 保留席位输入、回滚、旁观与多人录像所有权。构建配方继续选择对应模式。
