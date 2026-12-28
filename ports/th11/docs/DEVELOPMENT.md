# th11 开发指南

构建先串行准备 SDK 中的 SDL 与字体依赖，再并行编译游戏源码；本地对象缓存与 SDK 缓存独立维护。

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th11.md)。以下命令从仓库根目录运行，示例使用 PowerShell。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3、Emscripten SDK 6.0.9 和 `ffmpeg`。原版目录需含 `th11.dat`、`thbgm.dat`；`EAGLER_FONT_ROOT` 指向含 `cp932.bin` 的目录。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
node launcher/scripts/prepare-th11-content.mjs --original='C:\Games\TH11' --output='ports/th11/assets-ogg'
$env:EAGLER_FONT_ROOT='C:\local-content\th11-fonts'
$env:EAGLER_TH11_CONTENT_DIR=(Resolve-Path 'ports/th11/assets-ogg').Path
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th11'
node launcher/scripts/build-runtime.mjs --game=th11 --variant=normal --emsdk='C:\tools\emsdk'
node ports/th11/portable/package-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

普通版启用 `thcrap`、`thprac`。内容在 `ports/th11/assets-ogg/`，含 `th11.data` 和 `music/`；SDL 编译产物在 `ports/th11/web/artifacts/sdl3/`，Runtime 包在 `ports/th11/build-eagler/`。Launcher 地址为 <http://127.0.0.1:8130/>。

<a id="windows-原生构建"></a>

## 原生构建

使用 C++17、CMake 3.27 及以上、SDL 3.2 及以上、SDL_ttf、FreeType 和 GLES 3。SDL 与字体依赖通过目标 SDK 的 CMake 包接入；`TH11_GLES_ROOT` 可指定 GLES SDK，共用接线按实际编译器识别架构。前次 Windows/Linux x64 的运行范围见[平台验收](../../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入)。

```sh
cmake --preset linux-x64 -S ports/th11 -B build/th11 "-DCMAKE_PREFIX_PATH=SDL_SDK;FREETYPE_SDK" -DTH11_GLES_ROOT=GLES_SDK
cmake --build build/th11
cmake --install build/th11 --prefix PACKAGE --component NativeRuntime
PACKAGE/bin/th11 --content ASSETS --save PROFILE
```

Windows 预设为 `windows-x86`、`windows-x64`、`windows-arm64`，Linux 另有 `linux-x86`、`linux-arm64` 和 `linux-arm32`。通过 `-DEAGLER_BUILD_SDL_HOST=OFF` 可以独立编译同一个游戏核心，再运行 CTest 检查呈现节拍与结局控制。完整宿主的 SDL、字体和 GLES 库需与目标架构匹配。

Windows 程序名为 `th11.exe`，配置时另以 `EAGLER_NATIVE_GLES_RUNTIME_DIR` 指定同一发行版的 EGL/GLES DLL，依赖随[运行目录](../../../docs/adaptation/build.md#windows-运行目录)安装。Linux 安装可执行文件，依赖由目标系统提供。资源目录放入 `th11.dat`、`music/`、`fonts/cp932.bin`、`fonts/msgothic.ttc` 和 `unifont.otf`。可用 `--archive FILE` 指定单独存放的原版数据。命令行录像路径按本机文件系统读取，资源和存档沿各自目录解析。

`--demo 0..3` 运行原版数据内的示范录像。`--replay FILE` 接收外部录像，`--stage` 指定起始关卡。回放默认全速，附加 `--paced` 以 60 Hz 播放。`--logic-only` 跳过回放逐帧绘制，便于跨架构对照逻辑游标和结算。`--always-hitbox` 常显判定点。`--no-vsync` 关闭同步交换。`--frame-times FILE` 记录实战与过渡样本，初始化和转场单列。输出的 `score` 使用内部计分单位，显示分数为其十倍。[既有 Windows 记录](../../../archive/th11-windows-native-20261128/README.md) | [当前 x64 记录](../../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入)

## Android

在共用 Flutter 启动器中导入原版数据后，从作品详情启动普通版。游戏在独立进程中运行，沿用触控布局、录入的录像、音量偏好和存档。CMake 提供 `arm64-v8a` 和 `x86_64` 游戏库。[Android 构建与设备验收](../../../common/android/README.md)

## Nintendo Switch

用 devkitPro 的 Switch 工具链与兼容 devkitPro 的 SDL3、SDL3_ttf 静态库构建普通版。FreeType 和 GLES 由 Switch portlibs 提供。

```sh
cmake -S ports/th11 -B build/th11-switch -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE="$DEVKITPRO/cmake/Switch.cmake" \
  "-DCMAKE_PREFIX_PATH=$SWITCH_SDL_PREFIX;$DEVKITPRO/portlibs/switch" -DBUILD_TESTING=OFF
cmake --build build/th11-switch
cmake --install build/th11-switch --prefix PACKAGE --component NativeRuntime
```

把 `th11.nro` 与准备好的内容放到 `sdmc:/switch/th11/`，从 Homebrew Menu 启动。存档写到同目录的 `save/`。

## 源码与验证

帧间位移见[普通版帧间位移巡检](../../../common/testkit/presentation-lab/README.md#th11-帧间位移巡检)。

游戏和 SDL 宿主位于 [`web/cpp/`](../web/cpp/)；共享渲染、输入和多人代码位于 [`portable/`](../portable/)。原版路径见 [`target.json`](../web/target.json)。

| 验证类别 | 先准备的输入 | 命令与产物 |
| --- | --- | --- |
| WASI 源码模块 | Node.js 22.18 以上；WASI SDK 34.0 安装目录 | 设置 `$env:WASI_SDK_ROOT='C:\tools\wasi-sdk-34.0-x86_64-windows'`，运行 [cpp/build.mjs](../web/scripts/cpp/build.mjs)：`node ports/th11/web/scripts/cpp/build.mjs`。产物：`ports/th11/web/artifacts/cpp/game-core-test.wasm`、`game-core-test-build.json`。 |
| Ghidra 分析输入 | th11 原版 EXE；Ghidra 12 与 JDK 21 安装目录 | 设置 `$env:TH11_DECOMP_TOOLS='C:\tools\decomp'`，运行 [analyze.mjs](../web/scripts/cpp/analyze.mjs)：`node ports/th11/web/scripts/cpp/analyze.mjs`。产物：`ports/th11/web/artifacts/cpp/analysis/jp/functions/004298c0.asm`。 |
| 原版 C++ 对照 | 上述 WASI 模块与分析文件；`target.json` 指定的 th11 EXE/DAT；`ports/th11/web/reference/native/unicorn-bounded.wasm`；Windows GDI；Node 依赖 `@alexaltea/unicorn-js@2.1.4`、`koffi@3.2.1` | 首次运行 `npm install --prefix ports/th11/web --no-save --package-lock=false @alexaltea/unicorn-js@2.1.4 koffi@3.2.1`；之后运行 `node --test ports/th11/web/tests/cpp/*.test.mjs`。 |

原版文件放在 `ports/th11/[th11] 东方地灵殿 (汉化版+日文版)/`，文件名和版本须与 `target.json` 一致。源码或测试输入变更后，先重建 WASI 模块，再运行对照测试。

## 用原版 Demo 核对逻辑

准备日文版 v1.00a 的 `th11.exe`、`th11.dat`，以及 WASI SDK 34.0 和 THTK 12 的 `thdat`。校验器按[样本清单](../tools/replay-verifier/corpus.json)检查身份，再比较轨迹。以下命令从仓库根目录运行。

```powershell
$original = 'C:\Games\TH11'
$work = Join-Path ([System.IO.Path]::GetTempPath()) ('th11-replay-' + [guid]::NewGuid())
$env:WASI_SDK_ROOT = 'C:\tools\wasi-sdk-34.0-x86_64-windows'
$env:TH11_CORE_TEST_OUTPUT = Join-Path $work 'build'
$env:TH11_CORE_TEST_FILE = Join-Path $env:TH11_CORE_TEST_OUTPUT 'game-core-test.wasm'
$demos = Join-Path $work 'demos'
New-Item -ItemType Directory -Path $demos | Out-Null
Push-Location -LiteralPath $demos
try {
    thdat -x 11 (Join-Path $original 'th11.dat') demo3.rpy demo2.rpy demo1.rpy demo0.rpy
    if ($LASTEXITCODE -ne 0) { throw 'Demo 提取失败' }
} finally {
    Pop-Location
}

node ports/th11/web/scripts/cpp/build.mjs
if ($LASTEXITCODE -ne 0) { throw '候选构建失败' }
node ports/th11/tools/replay-verifier/capture-candidate.mjs --lane quick --original $original --demo-dir $demos --output "$work/captures"
if ($LASTEXITCODE -ne 0) { throw '候选轨迹采集失败' }
node ports/th11/tools/replay-verifier/run-gate.mjs --lane quick --capture-root "$work/captures" --report "$work/comparison.json"
```

候选用四份 Demo 的真实输入重放，对比仓库已采集的原版轨迹。一次通过的样本分别比较了 3,878、4,963、4,444 和 4,764 个逻辑帧，涵盖分数与资源、玩家、随机数和实体状态。构建记录和候选轨迹记录了 WASM 的 SHA-256。浏览器画面、音频和输入设备各有独立验收。
