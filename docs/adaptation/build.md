# 源码与构建

[适配流程](README.md) | [文档目录](../README.md)

先选作品和模式，再准备工具链。各作的额外依赖和输出目录见其 `docs/DEVELOPMENT.md`。

## 准备

在仓库根目录运行：

```sh
node tools/workspace.mjs list
node tools/workspace.mjs select th10 --variant=both
node launcher/scripts/build-runtime.mjs --game=th10 --variant=normal --emsdk=/path/to/emsdk --dry-run
```

将 SDK 路径换成本机路径；确认计划后去掉 `--dry-run` 执行编译。MP 使用 `--variant=multiplayer`。

TH06、TH07 共目录双构建；TH08、TH10、TH11、TH15 分普通版和 MP 目录；TH09 共目录并保留两种产品身份。

## 工具链

使用仓库外或被忽略的 `toolchains/` 目录安装官方 [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html)。Windows、Linux 和 macOS 共用同一源码构建入口，通过 `--emsdk` 指定 SDK，通过 `--emscripten-version` 核对版本。Node 构建使用 6.0.9，TH06 和 TH07 的 CMake 构建使用 6.0.5。

TH06、TH07 使用 CMake 3.20 以上与 Ninja，并按根 `.gitmodules` 初始化本作 SDL 子模块。原版素材、字体和可选练习扩展通过显式构建参数提供。构建入口输出成功记录到 `artifacts/validation/source-builds/`，其中包含模式、工具链、参数和实际源码身份。

直接检查 Node 构建输入可运行本作构建入口的 `--print-inputs`。CMake 的源码声明检查记录条件分支的声明并集；实际编译使用构建目录的 `compile_commands.json`。

SDK 版本核对读取带引号或纯文本的版本文件，统一比较版本号并保留 `-git` 来源标记。各作 Node 构建入口在 `--print-inputs` 模式等待完整 JSON 写入管道后退出，调用方可直接解析大型源码清单。

并行编译前先准备 SDL 与字体依赖缓存。th11 普通版和 th15 两种模式每次启动编译均执行串行准备，已缓存的游戏对象可直接复用。th20 模块搜索目录按名称固定排序，跨平台保持相同的头文件搜索优先级。

## 原生目标与数据布局

TH12、TH12-MP、TH17 和 TH17-MP 的源码目录共用 [CMake 架构预设](../../common/cmake/NativePresets.json)。在选定的作品目录运行 `cmake --list-presets`。预设需要 CMake 3.23 以上，使用 Ninja 或 Visual Studio 2022。

| 预设 | 目标和工具链 |
| --- | --- |
| `native` | 当前开发环境的 C++ 编译器与目标 ABI，适用于 x86、x64、ARM 等宿主 |
| `linux-x86`、`linux-x64` | Linux GNU，分别使用 `i686-linux-gnu` 和 `x86_64-linux-gnu` 工具链 |
| `linux-armhf`、`linux-arm64` | Linux GNU，分别使用 `arm-linux-gnueabihf` 和 `aarch64-linux-gnu` 工具链 |
| `windows-x86`、`windows-x64`、`windows-arm64` | Windows 上的 Visual Studio 2022，分别选择 Win32、x64 和 ARM64 平台 |

例如在 `ports/th17` 运行：

```sh
cmake --preset native
cmake --build --preset native
ctest --test-dir ../../artifacts/native/th17/native --output-on-failure
```

TH17 普通版构建 `touhou17`，TH12 两种模式各自构建 `touhou12`。TH17-MP 构建游戏核心、SDL 平台库及回滚与会话测试，在线房间和观战由现有 Web 宿主驱动。原生 SDL 目标需要目标架构的 SDL3；TH17 还需要 SDL3_ttf、GLES 3 头文件与 GLESv2 链接库，TH12 使用 FreeType。第三方 SDK 可通过 `CMAKE_PREFIX_PATH` 指定。Windows 多配置构建的可执行文件在 `Release/`，对应 CTest 命令加 `-C Release`。

交叉编译时把上面两条 CMake 命令的预设名称同时换成目标名称。安装相应的目标库并按工具链需要传入 `-DCMAKE_SYSROOT=...`。测试可以在目标设备运行，也可以在配置时指定模拟器，例如 Debian 交叉工具链使用 `-DCMAKE_CROSSCOMPILING_EMULATOR="qemu-aarch64;-L;/usr/aarch64-linux-gnu"`。已有其他 SDK 的宿主可以用 `cmake -S . -B build -DCMAKE_TOOLCHAIN_FILE=...`。只构建核心和测试时，TH17 两种模式使用 `-DEAGLER_BUILD_SDL_HOST=OFF`，TH12 使用 `-DTH12_BUILD_SDL_HOST=OFF`。

新增 C++ 实现时，把游戏规则和文件编解码放进可独立链接的运行时目标，SDL 和浏览器入口分别接入它。原作档案、录像与联机包用定宽字段、格式规定的字节序和显式字节偏移；用 `sizeof`、`offsetof` 断言核对格式，用跨架构测试读写同一份布局。运行时对象使用本机指针，容器长度使用 `size_t`，写入定宽字段前检查范围。Web 继续使用各作现有的 wasm32 配方。

## 逐项检查

| 编号 | 操作 | 通过时应看到 |
| --- | --- | --- |
| <a id="build-01"></a>BUILD-01 · 源码目录与普通版／MP归属 | 运行 `node tools/workspace.mjs list`，选定作品和 `normal`／`multiplayer`。 | 源码目录与构建配方一致；成对目录分别检查。 |
| <a id="build-02"></a>BUILD-02 · 工具链与外部依赖 | 按本作开发指南准备 Emscripten、编译器、SDL 和字体，运行构建计划。 | 计划显示实际 SDK、common 和源码路径。 |
| <a id="build-03"></a>BUILD-03 · 对应模式独立构建 | 执行本模式的构建命令；共用源码的模式也分别构建。 | 两种构建各有对应输出和来源记录。 |
| <a id="build-04"></a>BUILD-04 · Runtime 文件与来源记录 | 执行本作 Runtime 打包命令，检查文件清单、字节数和哈希。 | 运行文件完整，清单指向本次构建。 |
| <a id="build-05"></a>BUILD-05 · 前端搭配单个游戏运行 | 按开发指南只检出启动器、common、工具和目标游戏，启动本地联调。 | 选中的游戏能加载当前 Runtime，其他游戏源码可以缺席。 |
| <a id="build-06"></a>BUILD-06 · 源码与素材来源 | 登记上游、许可证和外部素材位置。 | 源码许可证、作者归属和素材出处可从入口找到。 |

## 记录

在本作 `ADAPTATION.md` 的“运行验收记录”按对应编号填写操作和结果。通过时链接[验证记录](record-template.md)，并写明本次构建模式。

验收 BUILD-03／04 时，分别定位当前模式的构建命令、实际输出和打包清单。确认入口、加载器与 WASM 的字节数和哈希，再启动该产物。发布包校验的反例包括文件被修改、缺失或额外混入原版资源；`npm --prefix launcher run check` 执行这些合成包检查，正式构建结果附本次工具链和命令。

## 源码入口

[工作区目录](../../launcher/config/workspace.json) · [构建配方](../../launcher/config/runtime-builds.json) · [构建计划](../../launcher/lib/runtime-source-plan.mjs)

## 新增构建模式

构建计划按注册的作品和模式生成，th12 普通版与多人版分别指向自己的源码目录，开发站清单核对各自运行包的实际路径。公共库的跨作品平台回归同时检出各自 SDL 适配入口，在同一公共头文件版本上核对输入行为。
