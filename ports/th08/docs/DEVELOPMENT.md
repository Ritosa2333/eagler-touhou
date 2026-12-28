# TH08 开发指南

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th08.md)。命令从仓库根目录运行；示例使用 PowerShell。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3 和 Emscripten SDK 6.0.9。未安装时运行 `python ports/th08/tools/download-emscripten.py`。首次使用安装 Launcher 依赖。准备本机 `th08.dat`；打包字体目录须含 `blend.bin`、`cp932.bin`。Launcher Host 另需可读的日文字体和 Unifont。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
$env:EAGLER_FONT_ROOT='C:\local-content\th08-fonts'
$env:EAGLER_TH08_DATA_FILE='C:\Games\TH08\th08.dat'
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th08'
node launcher/scripts/build-runtime.mjs --game=th08 --variant=normal --emsdk='/path/to/emsdk'
node ports/th08/portable/package-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

根配方的普通版启用 `thcrap` 和 `thprac`。编译产物在 `ports/th08/web/artifacts/sdl3/`；打包 Runtime 在 `ports/th08/build-eagler/`。Host 在 <http://127.0.0.1:8130/>。如需外置 OGG 音乐，准备含 21 首曲目的 `bgm-ogg/`，并将 `EAGLER_TH08_CONTENT_DIR` 设为它的上级目录；不提供 OGG 时可从原版数据使用 MIDI 或关闭音乐。

## 源码与验证

直接运行 `portable/build.mjs` 时，`TH08_OUTPUT` 可指定编译输出目录，相对路径从本作 `web/` 解析。

`web/cpp/` 含游戏和 SDL 宿主；`portable/` 含渲染、数值、输入与浏览器代码；回放适配在 `tools/replay-verifier/`。从 `ports/th08/` 运行 `node portable/check-high-refresh-contract.mjs`；呈现工作台改动再运行 `node portable/check-presentation-purity.mjs`。

## Windows 原生构建

准备 Windows x64 MinGW-w64 UCRT64、CMake 3.27 或更新版、Ninja、SDL 3.2 及以上与 SDL_ttf 的开发包、FreeType、[RtMidi 6.1 及以上](https://github.com/thestk/rtmidi/tree/6.1.0)，以及同一发行版本的 EGL/GLES 头文件、导入库和 DLL。下方以 Mesa 为例，`$sdk` 包含各依赖的 CMake 安装包。命令从总仓库根目录运行。

构建后按[Windows 运行目录](../../../docs/adaptation/build.md#windows-运行目录)安装 `NativeRuntime` 组件，得到匹配架构的程序和动态库目录。

游戏核心目标为 `th08_runtime`，SDL 宿主默认开启。新工具链可先做[独立核心检查](../../../docs/adaptation/build.md#独立核心检查)，设备与完整程序另行验收。

```powershell
$build = Join-Path $env:TEMP 'eagler-th08-desktop/build'
$sdk = 'C:/tools/native-x64'
$mesa = 'C:/tools/mesa'
$gles = "$mesa/mesa-release/x64"
$package = 'C:/packages/th08'
cmake -S ports/th08 -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DCMAKE_PREFIX_PATH=$sdk" "-DTH08_GLES_ROOT=$mesa/mesa-devel" "-DEAGLER_NATIVE_GLES_RUNTIME_DIR=$gles"
cmake --build $build --parallel 2
cmake --install $build --prefix $package --component NativeRuntime
& "$package/bin/th08.exe" --content 'C:/local-content/th08' --save 'C:/local-saves/th08' --music ogg
```

复测也可使用 ANGLE 的 D3D11 后端。把 `$gles` 指向同一发行版的 `libEGL.dll` 和 `libGLESv2.dll` 所在目录，并从该目录加载两者。计时日志记录实际渲染器和交换间隔。见 [Windows 回放实测](../../../archive/th08-windows-native-20261128/README.md)。

FreeType 已有安装包时可把它加入 `CMAKE_PREFIX_PATH`。若从源码编译依赖，配置时提供 `TH08_FREETYPE_SOURCE`。准备资源目录中的 `game/th08.dat`、`fonts/cp932.bin`、`fonts/blend.bin` 和 `fonts/msgothic.ttc`。练习工具使用根目录的 `unifont.otf`，可通过 `--thprac-locale chs|en|ja` 选择其界面语言。游戏界面读取 `thcrap/th08/` 下的离线语言包。默认保存到 SDL 的 Eagler/th08 用户目录。命令和授权资源可一起从带空格、中文名称的目录启动。

音乐参数为 `ogg`、`midi` 或 `none`。OGG 读取 `bgm-ogg/`，可用 `--ogg-full` 预解码曲目。原生 MIDI 通过 RtMidi 输出到第一个可用端口，目标系统需提供 MIDI 设备或软件合成器。曲目解析与节拍继续由共享游戏层负责。`NativeRuntime` 同时安装 RtMidi 许可。原生版全程禁用垂直同步。全速运行原版录像并记录逐帧状态时，可指定起始关卡索引。

```powershell
& "$package/bin/th08.exe" --content 'C:/local-content/th08' --save 'C:/replay-test/th08' --music none --replay 'C:/replays/th8_ud2bf9.rpy' --stage 8 --uncapped --trace 'C:/replay-test/extra.jsonl' --frame-times 'C:/replay-test/extra-frames.csv'
```

命令在回到标题画面时报告实际关卡、结算、宿主步进次数和耗时。实际关卡或结算分数与录像不符时返回失败。逐帧验收使用[原版 replay 基准](../tools/replay-verifier/golden/manifest.json)。多人模式的 Windows 验收单独记录。

CSV 的 `replay_frame` 对应录像输入游标，与完成日志的宿主步进次数分别核对。`work_ns` 覆盖事件处理、逻辑更新、绘制和提交。测正常节拍时移除 `--uncapped` 和 `--trace`，加入 `--limit-presentation-to-60`，以 60 Hz 软件节拍测量。`interval_ns` 记录相邻样本结束时间之差，包含节拍等待时间。按 `active_gameplay=1` 筛选实战帧，检查 `work_ns` 达到或超过 16,670,000 ns 的次数和最长连续慢段。加载、转场、暂停和回到标题另计。回放结束后写入 CSV。

## Linux 原生构建

使用 CMake 3.27 及以上、C++17 编译器、SDL 3.2 及以上、SDL_ttf、FreeType、GLES 3 与 RtMidi 6.1 及以上。依赖通过 CMake 包目标接入，自备 SDK 加入 `CMAKE_PREFIX_PATH`。RtMidi 按目标环境构建 ALSA 或 JACK 后端，安装库的设备支持决定可用端口。

```sh
cmake -S ports/th08 -B /tmp/th08-build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=/opt/eagler-sdk
cmake --build /tmp/th08-build --parallel 1
cmake --install /tmp/th08-build --prefix /tmp/th08-package --component NativeRuntime
/tmp/th08-package/bin/th08 --content /path/to/th08-content --save /path/to/th08-save --music ogg
```

资源布局和录像参数沿用上文。系统提供 SDL、字体和图形运行库；MIDI 使用设备或软件合成器的实际端口。[原生平台接线与验收](../../../docs/architecture/native-platforms.md)
