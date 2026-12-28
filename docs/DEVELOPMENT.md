# th10 开发指南

过往构建的实测范围见[历史验收记录](../../../archive/port-verification-20261229/th10.md)。命令从仓库根目录运行；示例使用 PowerShell。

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
node launcher/scripts/build-runtime.mjs --game=th10 --variant=normal --emsdk='/path/to/emsdk'
node ports/th10/portable/package-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

普通版配方启用 `thcrap`、`thprac`。准备目录会生成 `th10.data` 和 `bgm-ogg/`；编译产物在 `ports/th10/web/artifacts/sdl3/`，Launcher Runtime 在 `ports/th10/build-eagler/`。Host 在 <http://127.0.0.1:8130/>。

普通版与多人版的直接 Web 编译均可用 `TH10_OUTPUT` 指定输出目录，默认目录沿用上述路径。原生 CMake 的 `BUILD_TESTING` 启用脚本引用回归目标 `th10-script-references`。

## Windows 原生构建

游戏核心为 `th10_runtime`，SDL 宿主默认开启。[独立核心检查](../../../docs/adaptation/build.md#独立核心检查)用于接入新工具链，完整程序按下方构建。

原生目标为 x64 与 arm64，使用与目标工具链配套的 SDL 3.2 以上、SDL_ttf、FreeType 和 EGL/GLES。Windows、Linux x64 已有整作录像证据，arm64 按[新平台验收要求](../../../docs/architecture/native-platforms.md#扩展与迁移)验收。[构建与依赖约定](../../../docs/adaptation/build.md#原生构建) | [x64 验证范围](../../../archive/native-platform-audit-20261130/README.md#th10-整作原生位宽)

资源目录需含 `game/th10.dat`、`fonts/blend.bin`、`fonts/codepages.bin`、`fonts/msgothic.ttc`、`unifont.otf` 和 `bgm-ogg/`。示例使用配套 x64 SDK，图形开发库位于其 `gles/`，运行库位于 `bin/`。

```powershell
$build = Join-Path $env:TEMP 'eagler-th10-desktop/build'
$package = Join-Path $env:TEMP 'eagler-th10-desktop/package'
$sdk = 'C:/sdk/windows-x64'
cmake -S ports/th10 -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DCMAKE_PREFIX_PATH=$sdk" "-DTH10_GLES_ROOT=$sdk/gles" "-DEAGLER_NATIVE_GLES_RUNTIME_DIR=$sdk/bin"
cmake --build $build --parallel 4
cmake --install $build --prefix $package --component NativeRuntime --config Release
& "$package/bin/th10.exe" --content 'C:/local-content/th10' --save 'C:/local-saves/th10'
```

`--fullscreen` 使用桌面分辨率的无边框全屏，画面按 4:3 居中，练习界面鼠标坐标随视口换算。Windows 关闭垂直同步；`--limit-presentation-to-60` 限制画面频率，否则按显示器刷新率呈现。

`--replay` 使用指定录像全速运行，`--paced` 接入正常游戏循环，以固定 60 Hz 逻辑推进并按平台策略呈现。入口等待标题加载完成，再切换到录像。原生音频由设备回调消费已提交 PCM，资源读取与解码沿现有游戏任务执行。`--stage 7` 从 Extra 开始，`--frame-times` 记录实战和过渡阶段的处理耗时及相邻呈现间隔，包含音频命令与提交。回放按到达的关卡和最终分数验收。[Windows 回放实测](../../../archive/th10-windows-native-20261128/README.md) | [启动退场与音频](../../../archive/native-platform-audit-20261130/README.md#th10-录像启动与音频供给)

## 源码与验证

`web/cpp/` 含游戏、SDL 宿主和 Runtime 导出；`portable/` 含 GLES、数值、输入和浏览器接口；`portable/presentation-lab/` 是独立诊断工作台。源码检查从 `ports/th10/` 运行 `node portable/check-high-refresh-contract.mjs` 和 `node portable/check-presentation-purity.mjs`；纯度报告以 `unknown` 标记尚待归类的结果。
