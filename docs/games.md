# 各作差异

先从[运行架构](design/runtime.md)、[联机](design/netplay.md)和[构建与交付](design/delivery.md)了解各作共用的行为。这里记录操作或验证方法会改变的地方。每作的普通版与多人版放在一起，文中提到的旧入口只用于维护它所对应的版本。

## 怎样找到本次要改的程序

在仓库根运行 `node tools/workspace.mjs list`。它从构建配方列出每种模式的源码目录。两列同名时仍可能分别编译，分目录时也可能共用普通版源码。例如 [th06](#th06) 分别编译两个程序，[th128](#th128) 则在多人编译时给普通版源码打补丁。核对实际输入和启动产物，再决定修复要落在哪一处。

稀疏检出用 `node tools/workspace.mjs select th10 --variant=both` 取两版及其依赖，将作品号换成目标作品。继续查[普通版修复如何同步](dev/port-sync.md)、[作品进度](TOUHOU_PROGRESS.md)或 [PC-98 服务端构建](games/pc98-build.md)。下列命令默认从仓库根运行。

## th01

灵异传的 C++ 核心编译为仓库内的 `game.wasm`。换素材目录不会换掉核心。单人和多人分别在 `/savesth01` 和 `/savesth01mp` 保存成绩。排查开场缺失时先看[原盘素材](games/pc98.md#th01)，选关练习和联机直接入场。

## th02

封魔录的普通、合作和观战共用 SoEW Native。回放分歧先核对[录像规则版本](../ports/th02/native-solo/src/native_replay.hpp)，同一容器能装不同年代的规则。普通版的存档和录像与多人版分开。观众只读多人数据。见[资源与录像复验](games/pc98.md#th02)。

## th03

梦时空的 SDL 入口提供单人与同机双人。远程房间走网页，两端基于 th98port 核心，与早期 DOSBox-X 包的录像不通用。对战选择角色后，两席各自保存蓄力和触控状态。旁观和 `.th03r` 回放只用已确认的输入。重演前需保留从选人起的输入前缀。见[双人输入复验](games/pc98.md#th03)。

## th04

幻想乡需要[模拟器与游戏盘](games/pc98.md#th04)。主启动器和独立试玩的素材查找位置不同。单人练习中按 F12 确认起点，Backspace 展开辅助菜单，Shift+F 用最新辅助选项重试该起点。

## th05

怪绮谈的普通版与多人版分目录编译，都读取 uth05win 资源。普通版在同一程序中切换练习，录像的 `TCH5` 扩展保存触控位移。多人版按关保存开场状态与已确认输入，旁观换面后从新关开头回看。见[素材、配色与关卡重建](games/pc98.md#th05)。

## th06

红魔乡和[妖妖梦](#th07)各有一套源码，普通版与多人版分别编译。两作都要初始化 SDL、SDL_image 和 SDL_ttf 子模块。两作都已检出时，在仓库根运行 `git submodule update --init --recursive -- ports/th06/vendored ports/th07/vendored`。Web 编译不需要游戏数据，运行红魔乡时再挂载原版六个 DAT，例如 `紅魔郷CM.DAT`，另外五个把 `CM` 换成 `ED`、`IN`、`MD`、`ST`、`TL`。

两作的核心检查在仓库根运行 `node tools/ports/required-tests.mjs tests/th06/core.test.mjs tests/th07/core.test.mjs`。两作都要另查普通版隔离和中途观战。需要驱动测试场景时，在独立构建目录配置 CMake，为 th06 设置 `-DCMAKE_PROJECT_th06_INCLUDE=` 后接[诊断文件](../tests/runtime/callback/diagnostics.cmake)的绝对路径。th07 将变量名中的作品号换成 th07。

- 装有 SDL3、SDL3_image 和 SDL3_ttf 开发包的 Linux 上，在仓库根运行 [`node tests/runtime/build-normal-isolated.mjs`](../tests/runtime/build-normal-isolated.mjs)，剥离多人源码后分别编译两作普通版。
- [两作旁观检查](../tests/th07/netplay-spectator-natural-browser.py)的首个参数为作品号。`--join-stage=5` 和 `--join-frame=1800` 可检查切关后中途加入。红魔乡还要看最后一帧播完能否进入本地结算、署名和保存录像。[结算与音乐定位记录](../archive/th06-spectator-browser-20261026/2026-10-26-spectator-browser.md)

## th07

妖妖梦运行时需要 `th07.dat`。配乐可使用 `thbgm.dat` 或准备好的 `bgm-ogg/`。构建和普通版隔离检查沿用 [th06](#th06)。

合作收点要区分已在场的 P 点和刚生成的 P 点。[道具管理器](../ports/th07/src/ItemManager.cpp)负责转换时机与樱点结算，[公共合作规则](../common/include/eagler/gameplay/CooperativeRules.hpp)按资格和距离选人。用一名玩家满火力、另一名未满的场景，分别检查直接拾取、越线吸引与新掉落，再加第三席检查目标是否改变。

## th075

萃梦想的普通版和多人版分开编译，共用资源缓存和[录像播放器](../ports/th075/web/cpp/sdl/ReplayPlayback.hpp)。只检出多人目录会缺少普通版的播放器头文件。两版均沿用 SteinsGateON 的 [MIT 许可](../ports/th075/LICENSE)。安装翻译见[语言包与字体](games/th075-language.md)。

用 [prepare-resources.mjs](../ports/th075/portable/prepare-resources.mjs) 的 `--original` 指向含 `th075.dat` 和 `th075b.dat` 的目录，`--output` 指向私有输出目录，另有 OGG 时传 `--music`。正式发布用[启动器准备脚本](../launcher/scripts/prepare-th075-content.mjs)生成索引。首次按需下载时核对文件哈希。[联机兼容性](../common/formats/th075-content.mjs)比较解压后的玩法资源，排除音乐、字体和指定的剧情文件。两份包压缩方式不同仍能联机，改过玩法资源则不行。

验证中途旁观时，先启动 Relay。将 `EAGLER_TH075_MP_RUNTIME` 指向多人包，`EAGLER_TH075_DATA` 指向 `th075.data`，运行 [`node tests/netplay/th075/browser-host.mjs`](../tests/netplay/th075/browser-host.mjs)。另开终端，用 `EAGLER_TH075_MP_TEST_RELAY` 指定 Relay 地址，运行 [`node tests/netplay/th075/browser-match.mjs --late-spectator`](../tests/netplay/th075/browser-match.mjs)。等双端加载完成，开局后再加入旁观。暂停、回拖、追到直播时，与玩家比较同一确认帧。录像文件 `.rep` 与在线旁观都支持回拖，回拖会从起点重新演算。

## th08

永夜抄的两版都启用练习和翻译。桌面资源目录包含 `game/th08.dat`、`fonts/` 下的 `cp932.bin`、`blend.bin`、`msgothic.ttc`，以及根目录的 `unifont.otf`。原生音乐选 `--music ogg`、`midi` 或 `none`。OGG 放在 `bgm-ogg/`，MIDI 需要 RtMidi 与可用输出端口。[回放基准](../tests/th08/replay-verifier/golden/manifest.json)中的 Extra 从 `--stage 8` 开始。

[跨关时的 Bomb 奖励](../ports/th08-mp/web/cpp/multiplayer/CooperativeResources.hpp)逐席结算。幽冥组、单妖梦或单幽幽子进入下一关时，库存不足三枚就补一枚。[关卡入口](../ports/th08-mp/web/cpp/game/GameplayScene.cpp)保留旧录像的行为。回归时用一席两枚、另一席三枚的组合，再播放修复前的录像。结局与保存菜单由各端自行推进，不能把菜单按键追加到最后一帧对局输入。

合作版无需原作素材即可验道具转交、音效和录像归属。运行 `node tools/ports/required-tests.mjs tests/th08/cooperation.test.mjs -t overflow`。删去筛选参数可查全组。另有[网络阻塞与断线](../tests/th08/network-cadence.test.mjs)、[逐帧追赶与跨关](../tests/th08/frame-driver.test.mjs)和[回滚后的文件、声音与弹幕](../tests/th08/rollback.test.mjs)及[距离淡化、使魔分层与特效槽位](../tests/th08/presentation.test.mjs)。默认用本机 C++17 与 C11 编译器，设置 `WASI_SDK_PATH` 指向 WASI SDK 34 可复验 Wasm。对照旧实现时，`TH08_NETPLAY_BASELINE` 指向含旧版 `NetplayRuntime.cpp` 和头文件的目录，`TH08_CONNECTION_BASELINE` 直接指向旧 `NetworkConnection.cpp`。

## th09

花映塚的 Web 普通版与双人对战共用一份程序。启动时选模式和存档目录。改动联机时先分清房间开关、已接受的蓄力结果和文件中的回放记录。见[花映塚的房间、技能停顿与录像](games/th09.md)。

## th10

风神录两版共用[内容准备脚本](../launcher/scripts/prepare-th10-content.mjs)。原生资源包含 `game/th10.dat`、`bgm-ogg/`、`unifont.otf` 以及 `fonts/` 中的 `blend.bin`、`codepages.bin`、`msgothic.ttc`。对照原生录像时注意两种默认速度。普通版默认全速，传 `--paced` 按正常节奏播放。多人版默认每秒 60 步，传 `--uncapped` 取消等待。两版的 `--stage 7` 都指 Extra。

[普通版练习](../ports/th10/web/cpp/game/PracticeConfig.cpp)中，第六关最终符卡的延迟随难度变化。Easy、Normal、Hard、Lunatic 的上限依次为 140、120、100、50。切换难度时重置为对应上限，同难度重开菜单保留选择，回放以录制值为准。多人版的 Web 配方关闭练习，不能根据两边都有这份源码推断菜单可用。

## th11

地灵殿两版的原生回放速度设置同 [th10](#th10)。原生资源包括 `th11.dat`、`music/`、`fonts/cp932.bin`、`fonts/msgothic.ttc` 和 `unifont.otf`。普通版用 `--demo 0` 到 `--demo 3` 播放内置示范，`--logic-only` 可跳过逐帧绘制。联机日志和录像里的内部计分单位换成显示分数要乘十。

对照日文版 1.00a 时，准备原版 EXE 和 DAT，以 THTK 的 `thdat -x 11` 从 DAT 提取 `demo0.rpy` 至 `demo3.rpy`。设置 `WASI_SDK_ROOT`，按[样本清单](../tests/replay/th11/corpus.json)在仓库根运行下列命令。将三个大写目录名换成原版目录、示范录像目录和独立输出目录。

```sh
node tests/runtime/wasi-comparison.mjs th11
node tests/replay/th11/capture-candidate.mjs --lane quick --original ORIGINAL --demo-dir DEMOS --output OUTPUT/captures
node tests/replay/run-gate.mjs --game th11 --lane quick --capture-root OUTPUT/captures --report OUTPUT/comparison.json --golden-root tests/replay/th11/golden
```

采集命令只写移植版轨迹。若 `OUTPUT/captures` 已有对应的四份 `demo*.original.jsonl`，可省略 `--golden-root` 及其目录。四段轨迹只比较逻辑。多人版的[高刷与回滚检查](../tests/netplay/th11/browser/rollback-browser-acceptance.mjs)另测缺输入、纠正和切关时的画面。背景变形使用独立随机流，比较战斗状态时仍须包括敌机、弹幕和道具。

普通版另有 [Switch 构建](../ports/th11/CMakeLists.txt)。配置 devkitPro 的 `cmake/Switch.cmake` 工具链、兼容的静态 SDL3 和 SDL3_ttf 及 Switch portlibs，安装 `NativeRuntime`。将 `th11.nro` 与资源放入 `sdmc:/switch/th11/`，存档使用该目录的 `save/`。

## th12

星莲船两版都需要从原版程序提取的数值表。安装目录里的同名移植程序不能代替原版。缺表、资源准备、录像版本和飞碟行为见[星莲船的两版对照](games/th12.md)。

## th128

妖精大战争的[合作版编译器](../ports/th128-mp/tools/build-coop-core.mjs)在单独目录应用 [world-coop.patch](../ports/th128-mp/native/world-coop.patch)。普通版修复共享逻辑时，核对补丁应用后的结果，尤其是冰伤击破、阶段切换与升级掉落。合作版还按每段开始时可操作的人数调整 Boss 耐久。见[资源、冻结规则和组装](games/th128.md)。

## th13

神灵庙多人版由普通版派生，维护独立的源码副本。普通版的修复需要核对两边实际行为。回放多人录像时由程序读取本机的构建身份。见[整包导入、合作与回放](games/th13.md)。

## th14

辉针城沿用上游的 `runtimes/th12` 目录名称。普通版和多人版分别编译，两者都要把新核心装入已有的网页运行包模板。详见[模板组装、练习与多人规则](games/th14.md)。

### 桌面房间参数对照

th14、th15、th17 的多人程序都能以 `--room FILE` 读取大厅开局时导出的 JSON，或在标题按 F8 选文件。F7 保存已确认的录像，F9 离开。旁观时 F10 暂停或继续，F11 回看五秒，F12 返回直播。

房间文件包含本局的 `relay` 和 `setup`，观战者另有 `spectator`。程序会核对本机运行包身份。下表列出当前入口读取的无符号整数个数和播放多人录像的方法。

| 桌面入口 | `setup` | 离线回放 |
| --- | --- | --- |
| [th14](../ports/th14-mp/desktop/Main.cpp) | 19 或 20 | 同时给 `--room FILE` 和 `--replay RECORDING` |
| [th15](../ports/th15-mp/desktop/Main.cpp) | 23，另从房间文件读 `spectatorCount` | `--replay RECORDING` 与 `--room` 互斥 |
| [th17](../ports/th17-mp/desktop/Main.cpp) | 19 或 20 | 可单独用 `--replay RECORDING`，附带 `--room FILE` 时还会核对房间配置 |

## th143

弹幕天邪鬼需开启测试版功能，从本机导入 `th143.dat` 和 `thbgm.dat`。若要核对音乐循环，用 `node ports/th143/tools/convert-music.mjs th143.dat thbgm.dat OUTPUT`，由 FFmpeg 转换。输出的 `loops.json` 按采样点记录起止位置。

[成绩矩阵](../ports/th143/web/launcher-statistics.mjs)按十日共 75 个场景读取 `scoreth143.dat`。场景预览用 `scXX_YY.dat`，键盘录像用 `.rpy`，含触控直接位移的录像用 `.rpyx`。独立录像播放器关闭 thprac。维护者为 [Idle233333](https://github.com/Idle233333)，见[来源登记](migration/th143-eagler-20261206.json)和[作品进度](TOUHOU_PROGRESS.md)。

### th143 原生拍照与预览

Windows、Android 和 Web 共用 [BootRuntime](../ports/th143/cpp/core/BootRuntime.cpp)。原生端通过 QuickJS-NG 运行随包固定模块。SDL 入口用 `--archive`、`--content` 和 `--save` 指定归档、资源和存档。两种宿主都能在通关后把脚本捕获的预览写入存档目录的 `scXX_YY.dat`，再进入场景选择时按通关记录读取。网页的练习菜单和独立录像播放器尚未接入原生端。

桌面需要 CMake 3.27、SDL3、SDL3_image、SDL3_ttf、FreeType 和 GLES 3。离线构建用 `-DFETCHCONTENT_SOURCE_DIR_TH143_QJS=PATH` 指向 [QuickJS-NG 0.12.1](../ports/th143/CMakeLists.txt)。Android 由[公共入口](../common/android/)选择 th143。以下各目录在仓库外指定。

```sh
cmake -S ports/th143 -B BUILD -G Ninja
cmake --build BUILD --target th143
cmake --install BUILD --prefix INSTALL --component NativeRuntime
cmake -S tests/th143 -B CHECK -G Ninja
cmake --build CHECK --target th143-native-test
node tests/th143/native-check.mjs CHECK/th143-native-test INSTALL
node --test tests/th143/scene-preview.test.mjs
node tests/th143/photo-browser.mjs
node tests/th143/web-preview.mjs ports/th143/web
```

检查用合成色块验证旋转、越界取样、浮层、预览和重试清理，并用网页读回成绩、通关预览与触控录像。用 `EAGLER_CHROME_PATH` 指定 Chromium，另验损坏的预览。它没有运行零售关卡。

## th15

网页普通版和多人版在战斗中会保留实体键盘的方向、射击、低速和 Bomb 短按，改键后按对应动作判断。如果从按下到松开都没有采到这个键，松开后 150 毫秒内的下一次本地输入采样会[补一次](../tests/th15/held-keys.test.mjs)。已采到的长按不会多出一帧。等队友时照常计时，过期、失焦、切换菜单或更换映射后清除。触屏和手柄沿用各自的采样方式。

绀珠传多人版要对齐章节和关卡两种起点。房间的章节奖残门槛随[开局参数](../ports/th15-mp/web/sdl-runtime/multiplayer.mjs)传入。跨关后各席的幽灵使用独立随机流。追查旁观分歧时，从同一关头分别重放连续输入和中途加入后的输入，比较角色、子弹、激光及道具归属。[关头对照](../tests/netplay/th15/web/spectator-relay-browser.mjs) | [回滚与输入时序实测](../archive/th15-input-latency-20261105/README.md)

排查移动端章节结束时的残影，运行 `node tests/th15/web/sdl/build.mjs application --thprac` 构建普通版。将 `TH15_CAPTURE_INPUT` 指向含 `games/th15/th15.dat` 和 `shared/` 字体的导入目录，`TH15_CAPTURE_FONTS` 指向含 `cp932.bin` 的目录。运行 [`node tests/render/th15/mobile-gpu/serve.mjs`](../tests/render/th15/mobile-gpu/serve.mjs)，打开本机 8165 端口，在第三面或第六面标记首次残影，导出该帧的 GPU 计数与构建信息。

## th16

天空璋的独立试玩页直接读 `th16.dat`。语言选择和按语言区分的存档要从启动器验证。对照画面前先区分内部场地坐标与合成坐标，详见[资源格式和长程绘制对照](games/th16.md)。

## th17

鬼形兽普通版的增强练习在选完动物灵后打开。练习录像保留起点、阶段和灵体，导入时也识别桌面 thprac 的 `USER/PRAC` 参数。修改分段表后，用[生成器](../ports/th17/portable/generate-thprac.mjs)和同一份 thprac 源码执行 `--check`。

多人录像按章节区分同一关的多次重试。旁观从[关头快照](../ports/th17-mp/web/cpp/multiplayer/StageEntry.cpp)恢复，检查共享动物灵、各席资源与位置、随机数状态和按键边沿。桌面设置 `TH17_TEST_ROOM_STATE=1` 可记录包含世界哈希的状态。比较不同客户端时先核对帧号和本机席位。[来源与继承关系](migration/th17mp-eagler-20261106.json) | [第三方声明](../ports/th17-mp/THIRD-PARTY-NOTICES.txt)

网页[房间对照](../tests/th17/web/multiplayer/room-browser.mjs)需要 Emscripten、[浏览器与 Relay 依赖](dev/testing.md#浏览器交付)。将 `EAGLER_TH17_DATA`、`TH17_ROOM_GOTHIC`、`TH17_ROOM_UNIFONT` 分别指向游戏数据包、`msgothic.ttc` 和 `unifont.otf`。为 `TH17_OUTPUT` 和 `EAGLER_RUNTIME_OUTPUT` 分别设置独立的绝对路径，用来存放测试构建和测试包。

```sh
TH17_TEST_PORT=th17-mp node tests/th17/web/sdl/build.mjs --room-benchmark
node ports/th17-mp/portable/package-eagler.mjs --room-benchmark
EAGLER_TH17_BUILD="$EAGLER_RUNTIME_OUTPUT" node tests/th17/web/multiplayer/room-browser.mjs
```

## th19

[网页运行时](../ports/th19/)用同一目录构建普通版和双人对战。[原生双人入口](../ports/th19-mp/)复用普通版的 [SDL 宿主](../ports/th19/portable/sdl/Runtime.cmake)。运行 `node tools/workspace.mjs select th19 --variant=multiplayer` 可同时检出两处源码。

兽王园普通版与双人对战共用[程序源码](../ports/th19/scripts/build-runtime.mjs)和 [1.10c 数据](../ports/th19/game-resources.json)，分开打包、分开存档。两种模式共用本作按键方案。X 蓄力，松开释放，C 使用 Bomb。房主改规则后双方要重新准备，两人的初始生命数必须一致。

网页与原生多人版录制的 `.rpy` 为 `eagler-touhou/th19-replay/2`，由网页播放。这是[扩展输入录像](../ports/th19/web/sdl-runtime/th19-recording.mjs)，不能据此认定原版可读。录像和旁观只接收已确认输入。双方要报告同一完赛帧和胜方，才更新比分。排查时先确认[对局是否真正进入战斗](../ports/th19/web/sdl-runtime/replay-session.mjs)，只完成选角和倒计时就退出不会保存录像。[原版格式核对](../archive/th19-gameplay-20261105/story-rank-and-replay-audit.md)

混合房间要让原生包引用同一份已冻结的网页多人包。网页核对入口和模块所在目录、多人清单及房间的 `runtimeGeneration`，用该版本号握手、观战和保存录像。独立目录沿用 `manifest.json` 的 `buildId`。旧网页录像也要匹配当前清单的 `buildId`，跨版本回放请保留录制时的程序。

按[Web 开发指南](dev/web.md)准备启动器依赖。设置 `TH19_EMSDK` 和本机 `TH19_TEST_ARCHIVE`，后者指向 `th19.dat`。在仓库根运行以下命令，核对普通版、多人版、实际数据和帧模块。若只检查源码，运行 `node tools/ports/required-tests.mjs tests/th19/source`。

```sh
export TH19_BUILD_DIR="$PWD/artifacts/th19/objects"
export TH19_TEST_RUNTIME="$PWD/artifacts/th19/multiplayer"
TH19_OUTPUT_DIR="$PWD/artifacts/th19/normal" node ports/th19/scripts/build-runtime.mjs --release
TH19_PACKAGE_DIR="$TH19_TEST_RUNTIME" node ports/th19/portable/package-eagler.mjs --multiplayer
node tools/ports/required-tests.mjs tests/th19
```

可单独运行[浏览器检查](../tests/th19/browser)。在仓库根运行 `node tests/th19/browser/build.mjs`，再用 `node tests/th19/browser/serve.mjs 8130` 启动测试服务器。另开终端运行 `node tests/th19/browser/recording-browser-smoke.mjs --url=http://127.0.0.1:8130/`。

## th20

锦上京的[内容准备器](../launcher/scripts/prepare-th20-content.mjs)把 `th20.dat` 和 `thbgm.dat` 转为 `th20.data` 与 `bgm-ogg/` 中的 19 首音乐。开发时把 `EAGLER_TH20_CONTENT_DIR` 指向同时含两者的目录。

[原生宿主](../ports/th20/portable/native/Main.cpp)在构建时读取同一份网页端源文件清单，保留核心需要的 32 位布局。Emscripten 生成中间模块，WABT 的 wasm2c 将其转为 C 源码，再由目标工具链与 SDL3、GLES 和 FreeType 一起编译。安装目录仅需本机程序、依赖和字体。原作数据由玩家另外指定。

在已启用 Emscripten 的环境中，从仓库根运行下列命令。`WABT_ROOT` 指向含 `bin/wasm2c`、`include/wasm-rt.h` 和 `share/wabt/wasm2c` 的安装目录，`SIMDE_INCLUDE_DIR` 指向含 `simde/wasm/simd128.h` 的头文件目录。已验证的工具版本为 WABT 1.0.42 和 SIMDe 0.8.2。找不到编译器时可显式设置 `TH20_EMCC` 与 `TH20_EMXX`。

```sh
cmake -S ports/th20 -B "$BUILD" -G Ninja -DCMAKE_BUILD_TYPE=Release -DWABT_ROOT="$WABT_ROOT" -DSIMDE_INCLUDE_DIR="$SIMDE_INCLUDE_DIR"
cmake --build "$BUILD" --target th20
cmake --install "$BUILD" --component NativeRuntime --prefix "$INSTALL"
node tests/th20/native-archive.mjs "$INSTALL/bin/th20" "$DATA"
"$INSTALL/bin/th20" --content "$INSTALL/bin" --archive "$DATA" --save "$SAVE" --no-music
```

`DATA` 指向本作的 DAT 或原样保留的 DATA。独立启动也可以把文件命名为 `th20.dat` 或 `th20.data` 放在程序旁，存档使用 SDL 的用户目录。需要音乐时把 `--no-music` 换成 `--music-dir` 和已有的 OGG 目录。归档检查可追加另一作的 DAT，确认错档与损坏档都不会改写旧配置、成绩和备份。

[录像适配器](../tests/replay/th20/adapter.mjs)把原版和移植版采集的帧转换为公共比较器使用的记录。先核对两端录像、资源和内部分辨率，再查状态差异。两次采集都超时时，即使已比较的帧完全相同，也只能说明这一段相符。

## thsss

东方夏夜祭从 `vendor/THSSS-src` 和[生效的补丁](../ports/thsss/patches/series)生成逻辑源码。改动临时生成的 `THSSS/` 后，记得用 [PrepareGameSources](../ports/thsss/tools/PrepareGameSources/) 的 `refresh-patches` 更新补丁。原移植的[中文说明](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/thsss/README-UPSTREAM.md)与[英文版](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/thsss/README.en.md)记录了项目来源和替代的图形接口。

本作使用 .NET 10 SDK 与 `wasm-tools`。准备好原作 `Assets/` 后在 `ports/thsss` 执行 `npm ci` 和 `node scripts/build-eagler.mjs`。单独构建程序可设置 `EAGLER_THSSS_SKIP_ASSETS=1`，启动器用 `EAGLER_THSSS_CONTENT_DIR` 指向含 `thsss.dat` 和 `BGM/` 的目录。[本地链接脚本](../ports/thsss/scripts/link-runtime.mjs)先核对清单、文件摘要和封面，再一起切换网页包和两处封面链接。目标位置已有普通目录或自定义封面时，请先将它移到保留位置。切回本地构建时，选择独立输出目录或先解除 `build-eagler` 链接。

[文件接口](../ports/thsss/THSSS.Browser/wwwroot/host/storage/files.mjs)对外列出 `replay/`，在 IndexedDB 的 `thsss-saves` 中使用 `Replay/`。触控录像用 `.trpy`，键盘录像用 `.rpy`。回放练习时以录像内 `TouchDelta` 后的 `Prac=` 字段为准。排查漂移时可对照[逐帧采集记录](../archive/ports/thsss/replay-verify-windows.md)和 [x87 的舍入差异](../archive/ports/thsss/x87-native-math.md)。
