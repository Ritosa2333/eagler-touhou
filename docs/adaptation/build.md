# 源码与构建

[适配流程](README.md) | [文档目录](../README.md)

先选作品和模式，再准备工具链。各作的额外依赖和输出目录见其 `docs/DEVELOPMENT.md`。

## 准备

在仓库根目录运行：

```sh
node tools/workspace.mjs list
node tools/workspace.mjs select th10 --variant=both
```

桌面与 Android 从[原生构建](#原生构建)开始。验证启动器交接时，同时准备[对应平台的宿主](../../native/docs/platforms.md)。

构建 Web 版本时，先检查浏览器构建计划。

```sh
node launcher/scripts/build-runtime.mjs --game=th10 --variant=normal --emsdk=/path/to/emsdk --dry-run
```

将 SDK 路径换成本机路径；确认计划后去掉 `--dry-run` 执行编译。MP 使用 `--variant=multiplayer`。

TH06、TH07 共目录双构建；TH08、TH10、TH11、TH15 分普通版和 MP 目录；TH09 共目录并保留两种产品身份。

## 工具链

以下 Emscripten 配置用于 Web 版本。原生目标由各平台的 CMake 工具链选择架构。

使用仓库外或被忽略的 `toolchains/` 目录安装官方 [Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html)。Windows、Linux 和 macOS 共用同一源码构建入口，通过 `--emsdk` 指定 SDK，通过 `--emscripten-version` 核对版本。Node 构建使用 6.0.9，TH06 和 TH07 的 CMake 构建使用 6.0.5。

TH06、TH07 使用 CMake 3.20 以上与 Ninja，并按根 `.gitmodules` 初始化本作 SDL 子模块。原版素材、字体和可选练习扩展通过显式构建参数提供。构建入口输出成功记录到 `artifacts/validation/source-builds/`，其中包含模式、工具链、参数和实际源码身份。

直接检查 Node 构建输入可运行本作构建入口的 `--print-inputs`。CMake 的源码声明检查记录条件分支的声明并集；实际编译使用构建目录的 `compile_commands.json`。

SDK 版本核对读取带引号或纯文本的版本文件，统一比较版本号并保留 `-git` 来源标记。各作 Node 构建入口在 `--print-inputs` 模式等待完整 JSON 写入管道后退出，调用方可直接解析大型源码清单。

并行编译前先准备 SDL 与字体依赖缓存。th11 普通版和 th15 两种模式每次启动编译均执行串行准备，已缓存的游戏对象可直接复用。th20 模块搜索目录按名称固定排序，跨平台保持相同的头文件搜索优先级。

<a id="windows-原生构建"></a>

## 原生构建

从本作开发指南的 CMake 入口分别构建普通版和多人版，记录源码身份、编译器、目标架构与加载的运行库。SDL、EGL/GLES 和联网依赖须匹配目标架构。Windows 的 EGL 与 GLES DLL 使用同一发行版，验收记录从实际进程确认装载路径与 SHA-256。th13 的正式构建按此方式核验两份 DLL。[DLL 与回放实测](../../archive/th13-windows-native-20261128/README.md#同版-angle-dll-的正式构建复测)

联网依赖同时登记 ICE 后端、TURN 传输与代理能力。libdatachannel 的 libjuice 与 libnice 后端具有不同的网络能力，构建成功后按目标网络验收。当前 th12 两端 SDK 的能力与实际连接记录见[身份及网络审查](../../archive/native-platform-audit-20261130/README.md#联机身份边界)。

启用共用原生房间组件时需要 SDL 3.2 及以上，本地 Swarm TURN 辅助进程由 SDL 接入。Windows 与 Linux 分别使用程序目录内的 `eagler-swarm-turn.exe` 和 `eagler-swarm-turn`。目标平台提供对应辅助器并验收实际转发，宿主测试与制品覆盖见[原生辅助进程记录](../../archive/native-platform-audit-20261130/README.md#原生辅助进程依赖)。

共用原生房间的 HTTP 依赖为 libcurl 8.12 及以上，需要 HTTPS 与 threadsafe 能力。SDK 通过 `CURL_DIR` 或 `CMAKE_PREFIX_PATH` 提供 CMake 包。录像上传和 th09 本机账户接口共用该传输，Windows 系统代理选择由平台接入负责。TLS 后端与根证书来源随 SDK 核对。[HTTP 接入与验收](../../archive/native-platform-audit-20261130/README.md#原生-http-依赖)

文件记录和运行时对象分别核对位宽。ECL 指令头与操作数栈采用格式规定的宽度，返回位置使用带资源边界的偏移，运行时指针按宿主宽度保存。th10、th11、th14 已接入这一方式。th10 的 SHT 目录也使用固定宽度偏移，字符串格式化参数承载宿主指针，数值格式沿用 Windows 32 位参数语义。[整作接入及验证范围](../../archive/native-platform-audit-20261130/README.md#th10-整作原生位宽)

原生 SDK 配套记录编译器、CRT、标准库及 C++ 依赖的构建版本。升级时重建 C++ 依赖，并复验工作线程退出。依赖的头文件目录应与选定工具链相容；从另一套工具链提供库时，独立导出该依赖的头文件，避免混入它的标准头文件。[旧 SDK 故障与新 x64 对照](../../archive/native-platform-audit-20261130/README.md#工具链线程局部对象)

原生发布接入复用现有文件清单及哈希校验，在此基础上核对产品、目标平台、架构和启动入口，再向宿主提供准备结果。文件完整性、目标选择与游戏兼容版本的职责见[原生身份约定](../architecture/native-platforms.md#运行包身份与兼容版本)。接入范围与各平台验收见[平台记录](../../native/docs/platforms.md)。

th12 普通版与多人版共用原游戏库和 SDL 宿主边界，已有 Windows 与 Linux 的实际构建和录像记录。多人版在非 Web、非 Switch 的 SDL 目标启用共用原生传输，依赖优先通过 CMake 包目标接入。参数与验证范围见[普通版](../../ports/th12/docs/DEVELOPMENT.md#构建与输出)和[多人版](../../ports/th12-mp/docs/DEVELOPMENT.md#原生桌面构建)。

th08、th11、th13、th14、th15、th17 的普通版和多人版从各自的 CMake 入口支持 Windows 与 Linux，最低 CMake 版本为 3.27。十二个入口共用编译策略与 GLES 包接线，自备 SDK 的架构按实际编译器识别。th08 的 MIDI 设备输出使用 RtMidi 6.1 及以上。配置参数见 [th08 普通版](../../ports/th08/docs/DEVELOPMENT.md#linux-原生构建)、[th08 多人版](../../ports/th08-mp/docs/DEVELOPMENT.md#linux-原生联机)、[th13 普通版](../../ports/th13/docs/DEVELOPMENT.md#linux-原生构建)、[th13 多人版](../../ports/th13-mp/docs/DEVELOPMENT.md#linux-原生联机)、[th11 指南](../../ports/th11/docs/DEVELOPMENT.md#原生构建)、[th14 指南](th14.md#linux-原生构建)、[th15 指南](../../ports/th15/docs/DEVELOPMENT.md#原生构建)与 [th17 指南](../../ports/th17/docs/DEVELOPMENT.md#原生构建)。
th09 的同一 CMake 入口也支持 Windows/Linux，复用公共编译策略、GLES 与原生安装组件。桌面大厅与局内浮层使用 ImGui。原生设备回调和内容目录按宿主接入，Web 编译继续使用原脚本。[构建参数与录像入口](../../ports/th09/docs/DEVELOPMENT.md#原生构建)

### 独立核心检查

th08、th10、th13、th14、th15、th17 两版，th16 与 th09 可单独构建各自的 `<作品>_runtime`（th13-mp 与 th14-mp 的目标名是 `th13mp_runtime`、`th14mp_runtime`）。SDL 宿主默认开启，正式程序沿用各作原生构建。适配新工具链时，可先检查核心：

```sh
cmake -S ports/th10 -B /tmp/th10-core -DEAGLER_BUILD_SDL_HOST=OFF -DBUILD_TESTING=OFF
cmake --build /tmp/th10-core --target th10_runtime
```

MP 换用对应目录，th09 的单机和联机共用一个程序。目标工具链通过 CMake 参数提供。此配置不查找 SDL、字体、图形和联网 SDK，产物为核心静态库，设备运行按完整程序验收。

th10 两版可启用 `BUILD_TESTING`，构建后运行 `ctest --test-dir <构建目录> --output-on-failure`，执行共用脚本、动画、菜单与运行时参考集。[工具链实测](../../archive/native-platform-audit-20261130/README.md#编译器原语与-softfloat)

th13、th14、th17 两版与 th16 同样以 `BUILD_TESTING` 生成参考用例：th13 的录像录制与会话、输入和帧调度，th14 的脚本引用、房间描述与弹幕规则，th16 的随机数、录像、分数与混音，th17 的录像布局，th17-mp 另有多人会话与队伍灵。构建后运行 `ctest --test-dir <构建目录> --no-tests=error --output-on-failure`。th14 核心的资源读取与本地化读取由核心声明、宿主翻译单元实现，`cpp/game` 不包含 SDL；th13 以 #304 的重构为基线，多人版里依赖传输实现的源码归宿主程序。[拆分与验证记录](../../archive/native-group-th13-th14-th16-th17-20261204/README.md)

th08、th09、th10、th13、th14、th15、th16、th17 的入口引用[共用预设](../../common/cmake/NativePresets.json)，其中 th09 与 th16 为单一入口。[Native ports](../../.github/workflows/native-ports.yml) 按作品分组检查 Windows/Linux x64、arm64 核心：th10、th13、th14、th16、th17 的各版本执行参考集，th10 另以 Debug 检查数值链接。交叉运行器同时指定目标库目录，Debian 交叉包使用 `qemu-aarch64;-L;/usr/aarch64-linux-gnu`。

Linux 工作流另构建、安装完整 SDL 宿主并检查命令行入口，覆盖 th08、th09、th10、th13、th14、th15、th16、th17 的各版本。th10 两版覆盖音频参考集，多人版另查文件宿主；th13-mp、th14-mp、th17-mp 另从准备包检查本机文件与入口绑定。[检查范围与证据](../../archive/native-platform-audit-20261130/README.md#sdl-宿主持续检查)

### Windows 运行目录

先查目标作品的 `CMakeLists.txt` 是否调用 [`eagler_install_native_runtime`](../../common/cmake/NativeRuntime.cmake)，再核对本次配置是否构建了 SDL 程序。[Windows 核心检查](../../.github/workflows/native-ports.yml)会传入 `-DEAGLER_BUILD_SDL_HOST=OFF`，通过它无法确认运行包能启动。

使用 CMake 3.27 及以上版本。配置时用 `EAGLER_NATIVE_GLES_RUNTIME_DIR` 指向同一发行版、同一目标架构的 `libEGL.dll`、`libGLESv2.dll` 所在目录。构建后安装到全新目录，例如：

```powershell
cmake -S ports/th13 -B C:/build/th13 -DEAGLER_NATIVE_GLES_RUNTIME_DIR=C:/sdk/angle/bin/x64
cmake --build C:/build/th13
cmake --install C:/build/th13 --prefix C:/packages/th13 --component NativeRuntime --config Release
```

程序及动态库安装到 `bin/`。收集复用 CMake 的运行依赖分析，检查主程序、显式 GLES 库及传递依赖的架构。已链接共享目标的 DLL 目录与编译器目录提供默认搜索范围，自备运行库通过 `EAGLER_NATIVE_RUNTIME_DIRS` 补充，例如 `-DEAGLER_NATIVE_RUNTIME_DIRS=C:/sdk/openssl/bin`。目录须对应构建时选择的 SDK。依赖缺失、路径冲突或架构不符会终止安装。MinGW 使用工具链的 objdump，也支持 CMake 的 dumpbin 扫描配置。[安装与真实运行证据](../../archive/native-platform-audit-20261130/README.md#windows-运行包)

安装结束前按内容修复不完整的程序和所收集的动态库，并核对最终哈希。同时间戳的损坏文件也会修复，写入失败返回非零。安装清单、重复安装及 `--strip` 沿用 CMake 约定。[内容与故障对照](../../archive/native-platform-audit-20261130/README.md#安装目标完整性)

直接链接 GLES 的入口在 SDL 初始化前选择对应驱动。完整 Windows 运行目录启动已覆盖清空开发 PATH 和混入 x86 PATH 的情况，用户启动无需设置 SDL 图形环境变量。th09 同时安装已有 ENet 许可文件，配置的 Swarm TURN 辅助程序也随组件安装。th08 同时安装 RtMidi 许可，HTTP 组件安装 curl 许可。th08、th11、th12、th13、th14、th15、th17 的 Linux 组件将可执行文件安装到 `bin/`，依赖由目标系统提供。th12 的 Web 与 Switch 沿用对应宿主的安装入口。

原版资源、运行文件和存档使用独立目录。字体按[启动与资源](runtime.md)及本作指南准备，发布包按[发布流程](../../launcher/docs/RELEASE.md)记录资源来源和许可。原生入口按[画面提交](presentation.md#原生画面提交)与[Windows 原生验收](validation.md#windows-原生验收)核验。

### 原生运行包准备

th08、th10、th11、th13、th14、th15、th17 多人入口及 th09 在 CMake 安装之后使用共用准备工具。th09 的离线与联机模式共用程序，联机包产品为 th09mp。Node.js 用于构建与交付阶段，游戏运行由 C++ 宿主复核文件。原版资源和可写存档沿各作原有目录管理。

配方记录产品、构建来源和参与验收的目标安装包。以下以 th11mp 为例，路径相对配方文件解析；`sources` 填入对应构建输入回执。

```json
{
  "product": "th11mp",
  "sources": {"native": {"revision": "SOURCE_REVISION", "sha256": "SOURCE_INPUT_SHA256"}},
  "packages": [
    {"target": "windows-x64", "root": "INSTALL_WINDOWS", "entry": "bin/th11-mp.exe", "installManifest": "BUILD_WINDOWS/install_manifest_NativeRuntime.txt"},
    {"target": "linux-x64", "root": "INSTALL_LINUX", "entry": "bin/th11-mp", "installManifest": "BUILD_LINUX/install_manifest_NativeRuntime.txt"}
  ]
}
```

`installManifest` 使用该安装目录对应的 CMake 清单。跨主机构建产物可提供相对安装根的 `files` 数组，替代原主机的绝对路径清单。安装组件生成 `native-build.json`，记录实际编译目标、产品、最终入口哈希和编译器。准备工具核对该回执与配方，将回执存入发布清单的 `parameters.nativeBuild`，交付目录中无需单独携带此安装回执。

跨宿主搬运运行包时，归档与安装保留目标平台的文件属性。Unix 入口沿用 CMake 安装的执行权限，文件哈希与执行权限分别验收，最终从交付目录实际启动。[Linux 归档往返及运行记录](../../archive/native-platform-audit-20261130/README.md#th09-原生长帧分段)

th08、th10、th13、th14、th17 多人版的 Linux CI 另从已准备目录检查本机文件与入口绑定。该检查在 SDL 初始化处结束，录像、房间和设备按各自流程验收。

```sh
node launcher/scripts/prepare-native-runtime.mjs package RECIPE.json PACKAGES
node launcher/scripts/prepare-native-runtime.mjs verify PACKAGES/GENERATION/windows-x64 th11mp windows-x64
```

每个目标目录包含自身文件、共用的 `native-runtime.json`、发布清单和校验文件。准备命令返回 `entry`、`releaseId`、`generation`、`runtimeGeneration` 与四个 `buildWords`。

已有 `generation` 目录的来源与参数不可覆盖。相同制品改用新来源回执时，选择新的准备输出根，兼容参照按配方复用。

| 输出 | 用途 |
| --- | --- |
| `releaseId` | 本机发布包身份，包含交付来源与参数。 |
| `generation` | 声明中的精确原生制品集合，作为原生输出目录名。 |
| `runtimeGeneration` | 经过本机准备确定的房间程序代号，用于现有 Ready、Start 与信令校验。 |
| `buildWords` | 游戏握手与录像的既有构建字。th09 使用前三个，携带构建字的舞台游戏封套使用四个。 |

兼容参照在配方中显式选择。原生参照使用已校验的同产品发布包，无需网页构建：

```json
{
  "compatibility": {"kind":"native", "root":"PREVIOUS_WINDOWS_PACKAGE", "target":"windows-x64"}
}
```

网页参照使用现有冻结程序及其真实 Wasm，产品路径从目录定义取得：

```json
{
  "compatibility": {"kind":"web", "site":"WEB_SITE", "generation":"WEB_RUNTIME_GENERATION"}
}
```

路径相对配方文件解析。新声明中的程序须支持兼容参照读取，CMake 安装回执以 `runtimeReader: 2` 记录该能力，准备工具在组包前核对。已有旧包可作为参照或按原包参与联机。工具复用相应发布校验，将参照声明写入发布参数，并将程序代号及游戏构建字绑定到本次原生集合。未选择参照时，两类身份均从精确集合产生。每个目标携带其他成员的哈希声明，文件本体按目标分别交付。

成员入口或文件内容改变会产生新集合，已验证参照可提供共同的房间版本；既有输出目录按内容及来源校验并复用。候选集合通过实际联机与录像验收后交付。宿主核对产品、编译目标、实际模块和本机文件，也检查计时输出是否指向这些输入。旧录像按其录制构建准入。[游戏入口验收](../../archive/native-platform-audit-20261130/README.md#原生准备流程接入) | [兼容参照验收](../../archive/native-platform-audit-20261130/README.md#th09-兼容版本分离)

## 原生目标与数据布局

TH12、TH12-MP、TH17 和 TH17-MP 的源码目录共用[原生架构预设](../../common/cmake/NativePresets.json)。安装 CMake 3.27 或更新版本与目标平台的依赖后，在作品目录运行：

```sh
cmake --preset native
cmake --build --preset native
```

目标架构为 Web wasm32、原生 x64 与 arm64。`native` 使用当前工具链；Linux 的 `linux-x64`、`linux-arm64` 使用对应 GNU 编译器，Windows 的 `windows-x64`、`windows-arm64` 使用 Visual Studio 2022。每个作品与架构有独立的构建目录 `artifacts/native/<作品>/<预设>`。交叉工具链文件设置目标编译器与 `CMAKE_SYSROOT`，头文件、库及包从目标 SDK 查找，宿主工具单独解析。依赖前缀与运行器分别通过 `CMAKE_PREFIX_PATH`、`CMAKE_CROSSCOMPILING_EMULATOR` 提供。CTest 在构建目录运行，Visual Studio 构建使用 `-C Release`。Windows 测试进程的 `PATH` 需包含配套 SDK 的运行库目录，或已安装 NativeRuntime 的 `bin/`。

TH17 和 TH17-MP 分别构建桌面程序 `th17`、`th17-mp`，使用 SDL3、SDL3_ttf 和 GLES3。TH12 系列启用已有 SDL3/FreeType 宿主。两个多人版均通过原生房间服务与 WebRTC 接入联机，支持已安装的 LibDataChannel 或通过 `TH12_LIBDATACHANNEL_SOURCE`、`TH17_LIBDATACHANNEL_SOURCE` 指定源码。原生安装、资源和设备接入见[原生多平台架构](../architecture/native-platforms.md)。TH17 两版可用 `-DEAGLER_BUILD_SDL_HOST=OFF` 独立构建核心及测试，TH12 两版使用 `-DTH12_BUILD_SDL_HOST=OFF`。

两版 TH17 共用录像布局测试，写入标准舞台头并验证随机种子、关卡号和输入状态。原作文件、录像和网络包使用定宽字段与明确的字节偏移。运行时地址随宿主指针宽度变化。Web 继续使用各作 wasm32 构建入口。可用 `node common/tools/cp932.mjs <数据目录>/fonts/cp932.bin` 从与 Web 打包相同的生成器准备字表。

## 逐项检查

用 `node tools/ports/required-tests.mjs tests/runtime/cooperative-rules.test.mjs -t th07` 单独核对结界和练习资源扣减。该入口从当前源码编译场景，需要 Node.js 24、Python 3 和支持 C++17 的编译器。用 `CXX` 指定编译器。

在完整检出中复现[游戏源码检查](../../.github/workflows/ci.yml)时，先安装网页依赖，初始化 th06、th07 的 SDL 子模块，并将 `WASI_SDK_ROOT` 指向 WASI SDK 34.0。运行 `node tools/ports/required-tests.mjs tests tools/testing tools/ports/check.test.mjs`。目录按层级递归发现用例，跳过 `fixtures` 和 `node_modules`。每份测试文件都要有执行成功的用例。按名称指定的场景缺失或跳过时，命令会列出场景并返回失败。

| 编号 | 操作 | 通过时应看到 |
| --- | --- | --- |
| <a id="build-01"></a>BUILD-01 · 源码目录与普通版／MP归属 | 运行 `node tools/workspace.mjs list`，选定作品和 `normal`／`multiplayer`。 | 源码目录与构建配方一致；成对目录分别检查。 |
| <a id="build-02"></a>BUILD-02 · 工具链与外部依赖 | 按本作开发指南准备 Emscripten、编译器、SDL 和字体，运行构建计划。 | 计划显示实际 SDK、common 和源码路径。 |
| <a id="build-03"></a>BUILD-03 · 对应模式独立构建 | 执行本模式的构建命令；共用源码的模式也分别构建。 | 两种构建各有对应输出和来源记录。 |
| <a id="build-04"></a>BUILD-04 · Runtime 文件与来源记录 | 执行本作 Runtime 打包命令，检查文件清单、字节数和哈希。 | 运行文件完整，清单指向本次构建。 |
| <a id="build-05"></a>BUILD-05 · 前端搭配单个游戏运行 | 按开发指南只检出启动器、common、工具和目标游戏，启动本地联调。 | 选中的游戏能加载当前 Runtime，其他游戏源码可以缺席。 |
| <a id="build-06"></a>BUILD-06 · 源码与素材来源 | 登记上游、许可证和外部素材位置。 | 源码许可证、作者归属和素材出处可从入口找到。 |

## 记录

按[验证记录](record-template.md)说明实际运行的模式、操作和结果。

验收 BUILD-03／04 时，分别定位当前模式的构建命令、实际输出和打包清单。确认入口、加载器与 WASM 的字节数和哈希，再启动该产物。发布包校验的反例包括文件被修改、缺失或额外混入原版资源；`npm --prefix launcher run check` 执行这些合成包检查，正式构建结果附本次工具链和命令。

th08、th10 的普通和多人版各自包含一套同名的 `.mjs` 和 `.wasm`。两者须与壳的加载路径和清单一致。已发布的 `-sdl` 旧整包仍可读取，同目录混装会被拒绝。用以下命令检查普通、多人与原生兼容参照。

```sh
node --test tests/runtime/packaged-program.test.mjs tests/runtime/standalone-package.test.mjs tests/th08/package.test.mjs tests/th10/package.test.mjs launcher/lib/native-runtime-release.test.mjs
node --experimental-vm-modules --test tests/runtime/inbox.test.mjs
```

在浏览器检查中，选用含 `runtime-release.json` 的完整发行目录。以 th08 为例，设置 `TH08_TEST_DATA` 指向本地原版数据文件，`TH08_KEYBOARD_RUNTIME_ROOT` 指向待测发行目录。默认从 `common/fonts` 读取共享字体，可用 `TH08_SHARED_FONTS` 指定其他目录。检查 th10 时同步改用 `th10` 和 `TH10_` 前缀。

- `node tests/runtime/keyboard-browser.mjs th08` 逐一加载普通、多人版，核对实际响应和按键表。可在末尾指定 `normal` 或 `multiplayer` 单独检查。带合成标记的方向键应能按下和释放，组合文字和编辑框输入不应进入游戏。此项使用浏览器合成标记，实体输入法与蓝牙键盘另行实测。
- `node tests/runtime/check-transition-preload.mjs th08 PREVIOUS_RELEASE CURRENT_RELEASE` 以两套完整普通版各进出音乐室三次，比较对应画面和预加载记录。
- `node tests/runtime/check-public-launcher.mjs SITE_DIRECTORY BASE_URL` 从本地站点清单定位两版程序，逐项核对指定测试站地址返回的字节和哈希。地址包含站点所在子目录。

## 源码入口

[工作区目录](../../tools/ports/workspace.json) | [构建配方](../../tools/ports/runtime-builds.json) | [构建计划](../../launcher/lib/runtime-source-plan.mjs)

## 新增构建模式

构建计划按注册的作品和模式生成，th12 普通版与多人版分别指向自己的源码目录，开发站清单核对各自运行包的实际路径。公共库的跨作品平台回归同时检出各自 SDL 适配入口，在同一公共头文件版本上核对输入行为。
