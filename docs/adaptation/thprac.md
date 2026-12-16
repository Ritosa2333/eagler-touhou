# 全作 thprac 替换手册

接手先做 **th15 单人**。先打通同一份紫版源码在 Windows、Linux、Android 和 Web 的完整路径，再按下表逐作替换。多人此次随共用源码清理，房间、挑战、观战和回滚由原模块维护。

**交接状态** | 当前分支是开发中间版本。th15 已从两个作品目录删除旧练习实现，原生 CMake 已接入 fork。最后一次清理后的代码没有完成编译验收。Web 有明确的编译阻塞。其余作品只做过入口盘点。

## 1. 取得匹配的两份源码

| 仓库 | 分支与基线 |
| --- | --- |
| [主仓](https://github.com/Ritosa2333/eagler-touhou/tree/codex/thprac-all-games) | `codex/thprac-all-games` 从全平台分支 `codex/native-multiplatform-20261202` 的 `0d6506dc41` 开始。第一份交接代码为 `d7ee3c3843` |
| [紫版 fork](https://github.com/TouhouOnline/thprac/tree/codex/thprac-all-games) | 同名分支。`eeae3f3` 是核对紫版行为的基线，`5423d21` 是实验开始时的 fork 提交，`881e369` 是本手册对应的交接版本 |

从新目录取得源码。已经检出主仓的人在没有本地改动的前提下切到同名远端分支，再执行子模块初始化。

```sh
git clone --branch codex/thprac-all-games https://github.com/Ritosa2333/eagler-touhou.git
cd eagler-touhou
git submodule update --init -- common/third_party/thprac
git submodule status -- common/third_party/thprac
git -C common/third_party/thprac rev-parse HEAD
```

子模块默认检出主仓固定的提交，处于分离头指针状态是正常的。继续改 fork 时先取远端同名分支并确认它与主仓记录相符，再切分支。若分支已经前进，先看差异，避免把别人的新改动误当成本次基线。

```sh
git -C common/third_party/thprac fetch origin codex/thprac-all-games
git -C common/third_party/thprac diff HEAD FETCH_HEAD --stat
git -C common/third_party/thprac switch codex/thprac-all-games
```

核对来源时分别查看三组差异。首条看主仓新增、修改、删除和子模块指针，第二条看紫版原实现，第三条看本次实验对 fork 的增量。

```sh
git diff --name-status --find-renames 0d6506dc41 HEAD
git -C common/third_party/thprac diff --ignore-space-at-eol eeae3f3 HEAD -- thprac/src/thprac
git -C common/third_party/thprac diff --stat 5423d21 HEAD
```

提交顺序为 fork 提交并推送 → 主仓更新 `common/third_party/thprac` 指针 → 主仓推送。接手时先看 `git rev-list --left-right --count HEAD...origin/main`。全平台分支和 `main` 有独立改动，集成前按[作品同步指南](port-sync.md)复核各自历史。

## 2. 在紫版原函数上换挂点

下文的 fork 源码根目录指 `common/third_party/thprac/thprac/src/thprac`。

1. 在 `eeae3f3` 的作品文件（如 `thprac_th15.cpp`）找到原菜单、参数、Hook、启用条件及调用顺序。记录每个挂点原来改变了哪一次读取、写入、分支或返回值。
2. 沿宿主正常入口找到同一操作的唯一执行点。把原地址读取换成现有对象、成员或文件区间。把静态注解写在紫版原回调定义上，原函数体中的判断、开关、计数、热键和写回顺序都归原函数。
3. 共用行为直接使用 `thprac_games*`、`thprac_gui_*`、`thprac_launcher_cfg*` 等原模块。平台可替换窗口、时钟、按键读数、文件、字体和渲染接口。共用逻辑不能反向引用某一作的宿主对象。
4. 移除旧移植的调用、状态、规则、生成物、构建缓存输入和测试入口。游戏自带的练习、符卡练习、成绩、回放、检查点照常工作。其他作品仍引用的 `common/include/eagler/thprac` 以及许可文件按使用方逐步清理。
5. 有原函数就直接调用。遇到没有等价入口的差异，先列出上游函数、缺失的宿主信息、最小改动、候选路径及原因。不要引入第二份菜单、参数结构、按键解释器、补丁表或按作品转发整套行为的适配层。

### 一个可以逐行比较的例子

紫版 `thprac_th15.cpp` 的 `th15_lock_timer2` 在 SetNextPattern 的 case 514 清零计时器。

```cpp
// eeae3f3
EHOOK_DY(th15_lock_timer2, 0x42C738, 4, // SetNextPattern case 514
{
    g_lock_timer = 0;
})
```

同文件中的静态版本保留这次赋值。可以直接检索函数名查看差异。

```cpp
MOD_HOOK(th15::EnemyCommands::execute, CASE, 514)
void th15_lock_timer2()
{
    g_lock_timer = 0;
}
```

构建工具生成的 `bound/EnemyCommands.cpp` 应在该分支直接调用 `::THPrac::TH15::th15_lock_timer2()`。调用由 `::th15::desktop::practice_enabled` 控制。核对 case 514 和后续分支的贯穿关系，不能再有旧 `world.practice` 的清零，也不能给原回调加第二个总开关。

另看 `th15_bossmovedown` 的 `AFTER_STORE` 和 `th15_inf_bombs` 的 `GUARD_STORE`。前者在 `bound_size` 写入后调整移动范围，后者只控制扣弹，不能把 HUD、音效或计数一起跳过。

### 构建时发生什么

- [cpp-hooks](../../tools/cpp-hooks/README.md) 是独立的宿主机工具。`bind.py` 利用 Clang 扫描标注并定位唯一的宿主函数，生成 `bound/source_hooks.hpp`。类型、捕获名、命中次数都要与宿主一致。回调使用外部链接，成员函数的当前对象通过 `self` 捕获。
- fork 的 `portable/th15/sources.json` 登记插件源、共用源、宿主单元和必要的访问选项。`thprac.cmake` 使用该清单，用 `bound/*.cpp` 替代对应原文件，插件实现只编译一次。原生 `desktop/Main.cpp` 在 CMake 中单独登记。
- `THPRAC_PORTABLE` 选择平台依赖。`TH15_THPRAC_SOURCE` 是构建开关。日常启停用同一份可执行文件，启动前用 `--no-thprac` 关掉生成调用。`--thprac-locale chs|en|ja` 指定语言。关闭时应保留原生练习，并且不执行紫版初始化和回调。
- `portable/th15/direct_hooks.hpp` 目前还有三条 `MOD_HOOK_DECL`。它们绑定匿名命名空间内的 `run`、`poll_events`、`sample_and_tick`，同时让紫版访问宿主的游戏实例和输入。`overlay.cpp` 负责 SDL 指针、窗口焦点、ImGui 上下文与平台路径。逐项复核这两个文件，能由原实现或工具直接处理的继续收回。
- `ports/th15/mods` 负责单人源到多人版的成员、生命和炸弹差异。`generate.py` 的 `base`、`mp` 与 `return-test` 用于这一路。紫版索引由 `tools/cpp-hooks` 生成。不要恢复已删除的 `mods/core`、`state.inc`、`PluginFrames.hpp` 或三份旧 thprac 规则头。

## 3. th15 接手顺序

先看 [th15 开发指南](../../ports/th15/docs/DEVELOPMENT.md) 的依赖和资源目录，以及 [静态工具说明](../../tools/cpp-hooks/README.md)。在仓库根目录调用 CMake，构建目录放在检出目录以外。以下 PowerShell 以 Windows 和 Ninja 为例，`CPP_HOOKS_SDK` 指向含匹配版本 LLVM、Clang 头文件和库的宿主 SDK。`SDL_SDK` 为 SDL3 与 SDL3_ttf 的 CMake 前缀列表，`GLES_SDK` 为目标 GLES SDK。已能通过 CMake 找到 LLVM 和 Clang 时可省略 SDK 选项。

```powershell
$out = Join-Path $env:TEMP 'th15-static'
cmake -S tools/cpp-hooks -B "$out/hooks" -G Ninja "-DCPP_HOOKS_SDK=$env:CPP_HOOKS_SDK"
cmake --build "$out/hooks" --target cpp-hooks
cmake -S ports/th15 -B "$out/native" -G Ninja -DBUILD_TESTING=OFF -DTH15_THPRAC_SOURCE=ON "-DTH15_HOOK_BINDER=$out/hooks/cpp-hooks.exe" "-DCMAKE_PREFIX_PATH=$env:SDL_SDK" "-DTH15_GLES_ROOT=$env:GLES_SDK"
cmake --build "$out/native" --target th15
```

这是接手命令，最新源码尚待实测。工具要能加载宿主的 LLVM、clang-cpp 和资源头文件。不要把交叉编译出的目标机程序当成宿主工具运行。

| 顺序 | 入口和待办 | 完成判据 |
| --- | --- | --- |
| 1 原生静态生成 | 从 `ports/th15/CMakeLists.txt` 进入 `portable/th15/thprac.cmake`。查看 `bound/source_hooks.hpp` 和生成的 `EnemyCommands.cpp`、`SessionCompletion.cpp`、`SpellDraw.cpp`、`ApplicationGame.cpp` | 工具准确命中声明，原编译单元没有重复链接。新改的通关奖励、符卡显示、音乐和生命相关操作按原时机执行 |
| 2 已知 Web 阻塞 | `ports/th15/web/cpp/sdl/BrowserRuntime.cpp` 的高刷分支仍调用已删除的 `ThpracUi::render`，还读取 `FrameCadence` 没有的 `period`。绘制应沿 `Renderer::commit`，变速来自紫版 `FpsInit/FpsSet` 使用的帧间隔 | 60 Hz 与高刷都能呈现，插值帧不重复消费菜单输入或重开倒计时 |
| 3 Web 编译与入口 | `web/scripts/build-sdl-application.mjs` 目前仍传旧宏，未消费 fork 清单。`portable/common-root.mjs` 和 `build-sdl-graphics.mjs` 还有旧公共头依赖。让 `--thprac` 走同一套源码、宿主 binder 和 wasm32 目标头。检查 `shell.mjs` 的鼠标、键盘位和菜单通知，以及开发探针和移动端捕获测试 | 在启动器正常构建并启动，开关和语言在图形初始化前可用。Web 缺少原生 `desktop::shutdown` 和键盘事件锚点，须绑定实际生命周期。旧的 `--thprac-source` 单菜单实验已撤下 |
| 4 Linux、Android | 查 `common/android/CMakeLists.txt`、`RuntimePaths.hpp`、`overlay.cpp`、字体、按键编号、SDL 保存路径与目标 sysroot。Android 复用宿主已有 ImGui 和 OpenGL ES 后端 | 分别记录生成、链接、启动和设备操作结果。验证宽屏、黑边、DPI、触摸取消、切后台与同进程重开 |
| 5 多人边界 | `ports/th15-mp` 已随清理移除旧练习状态和插件快照。检查 Web 构建选项、探针、多人脚本中的旧宏及 `mods/generate.py` 的输出 | th15 多人配方未启用插件。原有挑战、席位、回滚、观战、房间选项独立验收，不在本次单人范围内扩大功能 |

Web 入口是 `node launcher/scripts/build-runtime.mjs --game=th15 --variant=normal --emsdk=SDK_PATH`。修复后核对实际打包的 wasm、运行清单及其输入哈希，不能以 `features.thprac=true` 代替实机结果。

### 优先复核的行为差异

| 链路 | 为什么必须单独看 |
| --- | --- |
| `THGuiPrac::State` → `thPracParam` → `th15_patch_main` → `THSectionPatch` | 标题选择、参数写回、真正执行的 ECL 和资源值必须一致。特别核对段号合法但属于别关、越界段号、特殊道中编码、Extra、AB 测试和铃仙盾。读取 JSON 成功不保证文件与数组访问正确 |
| `th15_all_clear_bonus_1/2` | 原紫版最后两处都写显示分数并判断练习结束。当前共用 `SessionCompletion::finish_main_stage`。分别测普通关、六面、Extra、符卡和回放早退，检查奖分、记录和返回位置 |
| `th15_everlasting_bgm`、`th15_pause_bgm`、`th15_resume_bgm` | 宿主把普通音乐命令、暂停、恢复分开。后两处转入原判定，`ElBgmTest` 仍是唯一状态所有者。查曲目切换、重试和六面星段。`ChangeBGMSpeed`、`BGMPitchChanger` 的 Windows 音频依赖尚未接到 SDL |
| `GetKeyboardState_Changed`、`GameUpdateInner(15)`、`GetLatency` | 保留紫版按键判定，核对 Z/Enter、组合键、长按、SOCD、改键和失焦。快速重开只在有玩家的原更新点推进。输入延迟须核对真实采样与呈现两端 |
| `ReplaySaveParam`、`ReplayLoadParam` 与 `THGuiRep::State` | 继续使用紫版 USER/PRAC 结构和原 JSON。检查对齐、已有旧档、没有扩展的核心回放、截断与超限失败不改原数据。旧 16 KiB 边界复现点是参数长 16371/16372 字节，当前读取路径按剩余文件长度检查 |

## 4. 全作入口清单

以[产品目录](../../common/contracts/product-catalog.mjs)、[运行时配方](../../launcher/config/runtime-builds.json)和编译实际引用三方为准。表中路径相对 `ports/<作品>/`，用于定位旧代码。除 th15 外均未在本次分支完成替换。

| 作品 | 先看哪里 | 迁移判断 |
| --- | --- | --- |
| th15 | `web/cpp/game`、`web/cpp/sdl`、`portable/sdl` | 当前试点。优先完成上一节 |
| th08、th10、th11 | `web/cpp/game/PracticeConfig.*`、`web/cpp/sdl/ThpracUi.cpp` | 与 th15 的 SDL 入口接近，适合检验共用代码是否独立。th08 多人配方也启用练习，不能套用 th15 多人结论 |
| th16、th17 | `web/cpp/game/Practice.cpp`、`web/cpp/sdl/ThpracUi.cpp` | 分别查作品机制、录像和菜单，th17 另有 `PracticeReplay.cpp` |
| th06、th07 | `src/PracticeRuntime.cpp`、`src/ThpracImGui.cpp`、`scripts/generate-purple-thprac.mjs` | 原有可配置构建。单独核对旧录像尾块、校验和与输入，不复刻 th15 的存档格式 |
| th12 | `src/practice/INTEGRATION.md`、`src/game/Practice.cpp`、`portable/sdl/PracticeOverlay.cpp` | 沿现有 ImGui 资源和绘制路径核对 |
| th128 | `src/practice/PracticeUi.cpp`、`site/runtime/thprac128-menu.mjs` | 核对 C++ 与浏览器两条入口，清理重复菜单与目录表 |
| th13 | `web/cpp/game/PracticePatch.cpp`、`web/cpp/game/PracticeSession.hpp`、`portable/generate-thprac.mjs` | 追踪生成的段表和脚本补丁的实际使用方 |
| th14 | `runtimes/th12/th12_web/cpp/game/PracticeTh14.cpp`、`tools/generate-th14-practice.mjs` | 产品目录标启用，预构建配方标关闭。先核对 [th14 适配说明](th14.md)及实际包，再决定迁移入口 |
| th143 | `cpp/core/ThpracUi.cpp`、`cpp/core/ThpracSource.hpp`、`web/thprac.mjs` | 核对嵌入界面、道具和场景参数 |
| th05、thsss | `Game/Practice/Practice.cpp`、`THSSS.Browser/Practice/PracticeSession.cs` | 产品有练习功能，当前 fork 没有同名作品源。保留原能力，单列来源和技术决定。不要用其他作代码冒充紫版实现 |
| th01–th04、th075、th09、th19、th20、hsob | 产品能力与各自构建配方 | 当前产品目录未启用。上游存在某作文件或游戏有原生练习，不代表该作有旧插件需要替换 |

## 5. 交付和复核

每作按 [PRACTICE-01 至 08](localization.md#practice-01) 逐项记录。每条证据写明主仓与 fork 提交、平台、二进制哈希、输入、预期、实际、未测范围。按同一份二进制核对记录和文件清单。

- **关闭** | 同一程序开启和关闭分别启动。关闭时核对生成调用均被绕过、原版练习仍可用、普通录像的关卡和分数不变。`-DTH15_THPRAC_SOURCE=OFF` 另验独立构建。
- **开启** | 从启动器进原练习菜单，检查语言、参数写回、开局、重试、返回标题、普通开局、录像保存和独立导入。选项逐个对照原函数与游戏实际结果。
- **坏档** | 段号越界、段号属于其他关卡、实际加载关卡不符、非法盾配置分开测。检查 ECL 写入范围、各数组索引和失败后的状态。错误输入被读入、被拒绝和安全回退分别记录。
- **历史参照** | 清理前 Windows 单人样本中，三面普通录像开启、关闭均到第 409 帧 2190 分。同一练习录像开启为 0 分，关闭为 2190 分。这些数据仅用于同一输入对照，不能证明新提交或其他平台通过。原全量矩阵被中止。
- **差异** | 对原紫版、主仓实验前、接手点分别列路径变化。说明所有模块外改动的用途及必要性，包括构建脚本、工具、测试、单行 include、子模块指针、未跟踪文件和实际依赖的忽略文件。标清旧代码被删、迁回原函数、平台替换或尚待处理。

人工复核从 `git diff`、生成的调用点和实际结果三处交叉确认。记录失败和未验项，不把能编译、菜单能打开或命中回调等同于功能验收。
