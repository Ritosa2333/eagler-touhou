# 把一作交付给玩家

同一作品的单人和多人版可以共用程序。th10 两版各有源码，th09 两版共用目录。无论目录怎样安排，玩家选的模式、实际编译的源码、生成的包和启动器加载的程序都要对得上。缺少多人包时应报告缺件，不能改开普通版。

[构建和发行图](atlas-release.md) | [对应成品怎样验收](acceptance.md#一格怎么验)

## 选源码和模式

从仓库根目录运行。用 `paths` 预览，稀疏检出时再用 `select` 补齐目录。工具和启动器依赖见[贡献指南](../../CONTRIBUTING.md)。

```sh
node tools/workspace.mjs list
node tools/workspace.mjs paths th10 --variant=both
node tools/workspace.mjs select th10 --variant=both
```

th10 应包含 `ports/th10` 和 `ports/th10-mp`。选对目录后，还要检查实际编译命令、补丁和资源。普通版的修复怎样到达多人版，见[同步与来源历史](../dev/port-sync.md)。

新增作品或模式时，先从下面三处核对已有能力。

| 要决定什么 | 在哪里决定 |
| --- | --- |
| 玩家能使用什么 | [产品目录](../../common/contracts/product-catalog.mjs)声明真实差异。共用能力接现有实现。运行 `npm --prefix launcher run adapter:inspect -- --game=th10` 查看当前声明 |
| 构建需要什么 | [工作区](../../tools/ports/workspace.json)把来源映射到目录。[Web 配方](../../tools/ports/runtime-builds.json)选构建步骤。多人模式共用源码写 `"sameSourceAs": "normal"`，独立目录写 `workspaceRepository`。另需普通版产物时才写 `baseRuntime` |
| 当前能交付什么 | 核对目标平台、架构、入口、文件集合与实际加载结果。构建产物可能只实现产品能力的一部分。缺件、错模式和过期文件都要能检出 |

新接入的 C/C++ 目标覆盖 Web wasm32 和原生 x64、arm64。文件、录像与网络包按格式规定的位宽和字节序读写，指针只在进程内有效。[宿主](runtime.md)使用 SDL3 和 GLES 3，桌面可以复用同一渲染实现的 OpenGL 核心上下文，Web 对应 WebGL 2。旧作仍有其他后端，按实际入口验证。

## 构建和打包

### Web 构建

先在有 Git 历史的检出中预览。把 `SDK` 换成已安装的 Emscripten SDK 路径。可加 `--emscripten-version=版本号` 核对版本。

```sh
node launcher/scripts/build-runtime.mjs --game=th10 --variant=normal --emsdk=SDK --dry-run
node launcher/scripts/build-runtime.mjs --game=th10 --variant=multiplayer --emsdk=SDK --dry-run
```

th10 的两次计划应选中不同源码。核对工具链、共用头文件和扩展开关后去掉 `--dry-run` 编译。成功回执在 `artifacts/validation/source-builds/`。托管导入使用外部预编译核心，不能声称从源码构建。th06 和 th07 构建前先按 [.gitmodules](../../.gitmodules) 准备子模块。

从待发布站点打开游戏，核对浏览器收到的加载器、Wasm 和 DATA 与目标发布清单。更改一个真实依赖，如公共头文件或帮助正文，比较增量构建和干净构建的结果。断网重开时应能继续使用完整旧版，不能加载下载到一半的新包。[站点回退与镜像](../dev/site-recovery.md)

### 原生构建

先验证核心，再运行完整程序。下面用 th10 检查核心与参考样本。需要 CMake 3.27 以上、Ninja 和本机 C/C++ 工具链。把 `BUILD` 换成源码树外的空目录。

```sh
cmake -S ports/th10 -B BUILD -G Ninja -DCMAKE_BUILD_TYPE=Release -DEAGLER_BUILD_SDL_HOST=OFF -DBUILD_TESTING=ON
cmake --build BUILD --parallel 2
ctest --test-dir BUILD --no-tests=error --output-on-failure
```

完整程序另建目录，启用 SDL 宿主并提供该目标的依赖。各作是否支持相同选项，以实际 CMake 入口为准。交叉编译时核对编译器、目标 SDK、运行库与[预设](../../common/cmake/NativePresets.json)。核心测试不覆盖窗口、手柄、音频或网络。

### Windows 运行目录

使用[公共安装组件](../../common/cmake/NativeRuntime.cmake)的程序可按下例安装。用实际路径替换示例目录。ANGLE 的 `libEGL.dll` 与 `libGLESv2.dll` 要来自同一发行版，架构与程序相同。

```powershell
cmake -S ports/th13 -B C:/build/th13 -DCMAKE_BUILD_TYPE=Release -DEAGLER_NATIVE_GLES_RUNTIME_DIR=C:/sdk/angle/bin/x64
cmake --build C:/build/th13 --config Release
cmake --install C:/build/th13 --prefix C:/packages/th13 --component NativeRuntime --config Release
```

从新目录的 `bin/` 启动，核对进程实际加载的 DLL 路径和哈希。缺少额外搜索目录时配置 `EAGLER_NATIVE_RUNTIME_DIRS`。隔离开发机 PATH 再试，防止本机 SDK 掩盖漏包。交付时保留许可，原作资源与可写存档分开。

### 原生运行包准备

已接入[准备工具](../../launcher/scripts/prepare-native-runtime.mjs)的产品，在安装后把来源回执和每个目标的安装清单交给它。下面是 th11 多人版的配方示例，路径相对配方文件，来源字段须换成真实值。

```json
{
  "product": "th11mp",
  "sources": {"native": {"revision": "SOURCE_REVISION", "sha256": "SOURCE_INPUT_SHA256"}},
  "packages": [{
    "target": "windows-x64",
    "root": "INSTALL_WINDOWS",
    "entry": "bin/th11-mp.exe",
    "installManifest": "BUILD_WINDOWS/install_manifest_NativeRuntime.txt"
  }]
}
```

```sh
node launcher/scripts/prepare-native-runtime.mjs package RECIPE.json PACKAGES
node launcher/scripts/prepare-native-runtime.mjs verify PACKAGES/GENERATION/windows-x64 th11mp windows-x64
```

将 `GENERATION` 换成第一条命令输出的 `generation`。它标识文件集合，`releaseId` 还包含来源与参数。已交付的同名集合不能用不同回执覆盖。跨机打包可用相对安装根的 `files` 代替原机的清单，Unix 入口还要保留可执行权限。

房间匹配用 `runtimeGeneration`，握手和录像还会读 `buildWords`。两者可能来自已审核的玩法协议，不能从文件名或产品名推断。要沿用兼容版本，在配方的 `compatibility` 中选择已验证的同产品原生包或冻结的 Web 程序。核对[参照读取条件](../../launcher/lib/native-runtime-release.mjs)，再实际联机和回放。

### Android

[运行库目录](../../common/android/assets/android-runtimes.json)决定 APK 中可以选择哪些目标。[Gradle](../../native/android/app/build.gradle.kts) 用 `eaglerAndroidPorts` 选择本次打入的库。需要房间身份的目标还要提供对应清单和联网依赖。检查 APK 中真实的 ABI、库和资源，并从 Flutter 详情页进入游戏。th10 单人和多人用不同的库，可以共用同一份 DATA。

桌面和 Android 按[原生启动契约](../../common/contracts/native-launch.mjs)分别生成启动资料。[目录生成命令](../dev/native.md#什么时候重新生成目录)按已选作品刷新桌面目标，按已登记库刷新 Android 参数。单独准备桌面时，可在没有 Android 清单和网页采集物的目录复验普通版与多人版。安装凭据还需逐一核对产品、目标和入口文件。

## 验证与交付

先固定作品、模式、平台、源码、程序和资源。选一个真实输入，从用户入口验到用户能看见的结果。比如改键，先在启动器保存新键位，进游戏验证自机动作，按住键切走窗口再返回，确认输入已释放。独立打开游戏和经启动器进入都要试。相同需求共用一组输入和预期，各作只接实际调用和独有样本。

| 需要证明什么 | 怎样观察 |
| --- | --- |
| 运行包正确 | 在干净环境导入资源、启动、存档、退出和重开。试含非 ASCII 字符的路径。核对程序、设置与存档归属。拿错平台、删一个文件或等长改写文件时应拒绝错误包 |
| 实际设备可用 | 用实机检查窗口、触控、手柄和声音。游戏线程停顿时观察音频供给，暂停、恢复、关闭再重开。用正常节拍测实战长帧，另记加载、转场和暂停 |
| 对局可完成 | 按[联机规则](netplay.md)实测入座、开局、聊天、旁观、重连、退回大厅和再开。用同一局录像比对各端确认后的状态，检查新局不继承旧局的输入或回执 |
| 录像可重放 | 核对实际消费到的末帧、分数和结束原因。比较同一逻辑帧的输入和状态。全速验算不能替代正常节拍的画面和音频验证 |

浏览器专项从根目录运行，使用私有测试数据与独立输出目录。先选目标，再看 `report.json` 中实际跑了哪些场景。程序、DATA 或必测目标不符时查明原因，缺项记作未验。

- [运行包](../../tools/ports/runtime-browser.mjs)用 `npm run ports:runtime -- --game=th10 --manifest=INPUT.json --output=RESULTS`。输入清单的 `targets` 各含 `id`、`game`、`variant`、`runtime`、`entry` 和 `data`，共用字体放在 `shared`。
- [真实房间](../../tools/ports/room-browser.mjs)用 `npm run ports:rooms -- --url=http://127.0.0.1:8130/ --game=th11 --players=2 --route=rtc --output=ROOMS`。把地址换成本地测试站，核对实际通道和席位。
- 先按[浏览器交付](../dev/testing.md#浏览器交付)准备依赖。[合作旁观](../../tools/ports/mp-browser.mjs)用 `npm run ports:mp -- --game=th11 --manifest=MP.json --output=MP_RESULTS`，清单选择多人程序。按问题加 `--restart=both`、`--recover` 或 `--wait-end`，分别检查重开、断线恢复与末帧消费。

### 重建原版行为

这里的标准用于验收指定原版的完整重建。项目自定玩法按已经确认的规则验证。日常修复可先用历史样本复现。

1. 固定原版程序和资源的 SHA-256、环境、分辨率与显示设置。按机体、角色或队伍列项，独立道具与系统选项另列，逐项覆盖。
2. 冻结候选后，为每项登记 5 份未用于检查、诊断或修复的不同原版录像。样本须实际触发对应行为。同一录像可以覆盖多项。
3. 两端从正常入口播放同一原始录像至有效结尾。按登记顺序核对首次运行的每个逻辑帧输入和状态，逐帧对照原始画面。观察器只读，候选不能改写原版基准。
4. 同一候选的每项样本都须通过。缺样本、漏帧、提前结束或不一致时，报告未通过及首个偏差。更改候选后旧样本转为回归，正式验收另取新样本重跑整套。

[录像比较工具](../../common/testkit/replay-verifier/cli.mjs)只比较同一字段版本的逻辑轨迹。画面要另验。

```sh
node common/testkit/replay-verifier/cli.mjs compare --expected original.jsonl --actual candidate.jsonl --report comparison.json
```
