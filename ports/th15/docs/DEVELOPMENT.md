# TH15 开发指南

构建先串行准备 SDK 中的 SDL 与字体依赖，再并行编译游戏源码；本地对象缓存与 SDK 缓存独立维护。

Web 触屏与桌面默认使用相同的 2 倍渲染倍率。显式指定 `renderScale=1` 时使用 1 倍，`node --test tools/ports/mobile-render-scale.test.mjs` 验证 Web 默认值、参数优先级和渲染设置的传递。

当前适配记录见[TH15 适配表](../ADAPTATION.md)。以下命令从仓库根目录运行，示例使用 PowerShell。

Launcher 的改键与标准化手柄动作经共用浏览器桥进入原生键盘路径。常显判定点复用本作原生低速动画，在独立绘制状态中按原有层级呈现，开关由 `alwaysHitbox` 控制。

## 构建并在 Launcher 启动

当前分支的 Web 构建尚未完成静态 Hook 接线。下面列出正式构建入口，已知阻塞见[交接手册](../../../docs/adaptation/thprac.md)。

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3、Emscripten SDK 6.0.9 和 `ffmpeg`。原版目录需含 `th15.dat`、`thbgm.dat`；`EAGLER_FONT_ROOT` 指向含 `cp932.bin` 的目录。缺少 SDK 时按[发布工作流](../../../.github/workflows/launcher-deploy.yml)从 [emsdk 官方仓库](https://github.com/emscripten-core/emsdk)获取对应版本，在仓库外执行 `emsdk install 6.0.9` 和 `emsdk activate 6.0.9`，加载对应终端环境后核对 `emcc --version`。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
node launcher/scripts/prepare-th15-content.mjs --original='C:\Games\TH15' --output='ports/th15/assets-ogg'
$env:EAGLER_FONT_ROOT='C:\local-content\th15-fonts'
$env:EAGLER_TH15_CONTENT_DIR=(Resolve-Path 'ports/th15/assets-ogg').Path
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th15'
node launcher/scripts/build-runtime.mjs --game=th15 --variant=normal --emsdk='/path/to/emsdk'
node ports/th15/portable/package-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

普通版配方声明 `thcrap` 和 `thprac`。内容在 `ports/th15/assets-ogg/`，含 `th15.data` 和 18 首 `music/*.ogg`；SDL 编译产物在 `ports/th15/web/artifacts/sdl-release/`，Runtime 包在 `ports/th15/build-eagler/`。Launcher 地址为 <http://127.0.0.1:8130/>。

<a id="windows-原生构建"></a>

## 原生构建

普通版核心使用 C++17，单人版启用紫版静态 Hook 时可执行目标使用 C++20。构建依赖 CMake 3.27 及以上、SDL 3.2 及以上、SDL_ttf 和 OpenGL ES 3。SDL 与 GLES 优先通过 CMake 包接入，以 `CMAKE_PREFIX_PATH` 指定 SDK。自备 GLES SDK 时，`TH15_GLES_ROOT` 指向含 `include` 和目标架构库目录的根目录，共用组件按实际编译器识别架构。原生目标已接入本作的 thcrap 资源查找。静态 Hook 的构建方式见下文。

两版都提供 `th15_runtime` 静态库。游戏逻辑、原版资源解析及录像格式由该库构建。桌面可执行文件负责 SDL、图形、音频和本地资源加载。设置 `EAGLER_BUILD_SDL_HOST=OFF` 可在无设备 SDK 的环境中构建核心及运行 CTest。

| 系统 | CMake 预设与目标 |
| --- | --- |
| Linux | `linux-x86`（i686 / SSE2）、`linux-x64`、`linux-arm64`、`linux-arm32`（ARMv7 hard-float） |
| Windows | `windows-x86`（Win32）、`windows-x64`、`windows-arm64`；`windows-arm32` 默认构建核心，使用 Visual Studio 2022 的 ARM v143 工具集 |
| 本机工具链 | `native` 使用环境中的编译器和 Ninja |

从作品目录运行以下命令。交叉构建时，系统库、CMake 包和 EGL/GLES 需来自目标架构的 SDK 或 sysroot。交叉执行 CTest 可指定 `CMAKE_CROSSCOMPILING_EMULATOR`。

```sh
cmake --preset linux-arm32 -DEAGLER_BUILD_SDL_HOST=OFF
cmake --build --preset linux-arm32
ctest --test-dir ../../artifacts/native/th15/linux-arm32 --output-on-failure
```

带 SDL 宿主的构建与安装可从仓库根目录执行。

```powershell
cmake -S ports/th15 -B build/th15 -G Ninja -DTH15_HOOK_BINDER=PATH_TO_CPP_HOOKS -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=SDL_SDK -DTH15_GLES_ROOT=GLES_SDK
cmake --build build/th15
cmake --install build/th15 --prefix PACKAGE --component NativeRuntime
PACKAGE/bin/th15 --data-dir ASSETS --save-dir PROFILE --font FONT --font-map CP932 --unifont UNIFONT
```

Windows 程序名为 `th15.exe`，配套 DLL 按[运行目录约定](../../../docs/adaptation/build.md#windows-运行目录)安装。Linux 安装可执行文件，依赖由目标系统提供。资源目录使用上面的内容准备器产物，包含 `th15.data` 和 `music/`。字体通过命令行指定，也可放在资源目录的 `fonts/msgothic.ttc`、`fonts/cp932.bin` 与 `unifont.otf`。Windows 默认另查系统字体目录。[构建与运行范围](../../../archive/native-platform-audit-20261130/README.md#th15-原生平台接入)

拖入录像可播放，F9 回到标题。`--replay FILE --frame-times CSV` 记录录像帧耗时。`--uncapped` 在实战段跳过帧间等待，`--stage N` 从录像内指定关卡开始。默认使用 1 倍渲染，可用 `--render-scale 2` 提高渲染倍率。

## 紫版静态 Hook

从[全作 thprac 替换手册](../../../docs/adaptation/thprac.md)取得匹配的主仓和子模块提交。原生单人宿主默认启用 `TH15_THPRAC_SOURCE`。先在宿主机构建 [cpp-hooks](../../../tools/cpp-hooks/README.md)，再通过 `TH15_HOOK_BINDER` 指定工具绝对路径。构建生成的 `bound/source_hooks.hpp` 和 `bound/*.cpp` 可用于核对实际调用。启动时用 `--no-thprac` 关闭插件，用 `--thprac-locale chs|en|ja` 指定界面语言。

练习逻辑由 fork 内的 `thprac_th15.cpp` 和紫版共用模块提供。单独编译无插件的原生程序时可传 `-DTH15_THPRAC_SOURCE=OFF`。Web 正常版配方仍声明练习功能，当前脚本和浏览器入口需要完成静态接线。具体阻塞见手册。

### 多人源码生成

[生成器](../mods/generate.py) 从 `web/cpp/game` 读取单人源码。多人生命、炸弹、席位及回滚成员规则在 `mods/`，生成目标在 `ports/th15-mp/web/cpp/game/`。工具和矩阵输出放在检出目录以外。`base` 对照单人，`mp` 对照多人，`return-test` 用于方法返回点测试。默认比较现有源码，确认差异后才用 `--write` 更新多人目标。

## 源码与验证

游戏逻辑在 [`web/cpp/game/`](../web/cpp/game/)，SDL 宿主在 [`web/cpp/sdl/`](../web/cpp/sdl/)，构建和对照脚本在 [`web/scripts/`](../web/scripts/)。原版路径见 [`target.json`](../web/target.json)。

| 验证类别 | 先准备的输入 | 命令与产物 |
| --- | --- | --- |
| WASI 源码模块 | Node.js 22.18 以上；WASI SDK 34.0 安装目录 | 设置 `$env:WASI_SDK_ROOT='C:\tools\wasi-sdk-34.0-x86_64-windows'`，运行 [cpp/build.mjs](../web/scripts/cpp/build.mjs)：`node ports/th15/web/scripts/cpp/build.mjs`。产物：`ports/th15/web/artifacts/cpp/game-core-test.wasm`、`game-core-test-build.json`。 |
| 本机输入恢复 | 含 `FILE-SHA256.json` 的 TH15 完整开发包 | 运行 [import-local-inputs.py](../tools/import-local-inputs.py)：`python ports/th15/tools/import-local-inputs.py 'D:\TH15-full-development-package'`。脚本按清单校验并恢复原版安装、字体、Node 依赖、参考资源、分析数据和原生采集文件。 |
| 原版存档基线 | 上述本机输入；WASI 模块；`target.json` 指定的 TH15 1.00b `th15.exe` | 运行 [probe-score.mjs](../web/scripts/native/probe-score.mjs)：`node ports/th15/web/scripts/native/probe-score.mjs`。产物位于 `ports/th15/web/artifacts/cpp/analysis/score/`，含 `original-default-scoreth15.dat`、`original-saved-state.bin`。 |
| 原版 C++ 对照套件 | 原版 `th15.exe`、`th15.dat` 和 `replay/th15_ud0186.rpy`；`ports/th15/web/reference/replays/tester-extra-sanae.rpy`、`ports/th15/web/reference/native/tester-extra-sanae-frames.bin`；`ports/th15/web/artifacts/native-process-replay/native-replay-frames.bin`、`ports/th15/web/artifacts/native-process-extra/extra-probe.rpy`、`ports/th15/web/artifacts/native-process-extra/native-extra-frames.bin`；`ports/th15/web/reference/native/unicorn-bounded.wasm`；`ports/th15/web/artifacts/cpp/verification/font-definitions-original.json`；`ports/th15/web/assets/` 中的本机字体 | 将本机 `th15.dat` 复制到 `ports/th15/web/artifacts/thprac-private-assets/th15.dat`：设置 `$dat=(Resolve-Path 'ports/th15/[th15] 东方绀珠传 (汉化版+日文版)/th15.dat').Path`，运行 `New-Item -ItemType Directory -Force 'ports/th15/web/artifacts/thprac-private-assets'` 和 `Copy-Item $dat 'ports/th15/web/artifacts/thprac-private-assets/th15.dat'`。Windows 需 GDI。运行 [manual-image-native.test.mjs](../web/tests/cpp/manual-image-native.test.mjs) 生成 `ports/th15/web/artifacts/cpp/verification/manual-page-0.bin` 至 `ports/th15/web/artifacts/cpp/verification/manual-page-8.bin`，再运行 [test-suite.mjs](../web/scripts/cpp/test-suite.mjs)：`node ports/th15/web/scripts/cpp/test-suite.mjs local-oracle`。结果写入 `ports/th15/web/artifacts/cpp/verification/local-oracle-result.json`。 |

本机输入包由 `import-local-inputs.py` 按 `FILE-SHA256.json` 逐项校验；运行测试时，原版游戏目录位于 `ports/th15/[th15] 东方绀珠传 (汉化版+日文版)/`。字体定义 JSON 和 THPrac 私有 DAT 是完整对照套件的独立输入。
