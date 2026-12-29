# TH03 原生核心与网页入口

[历史验收记录](../../archive/port-verification-20261229/th03.md)

房间等待时可用键盘、手柄或触控进入标题菜单的游戏设置。设置写入联机存档，开局读取本机的画面与音量选择；难度、种子及低速规则由房间决定。等待画面不自行进入单人游戏、演示或退出。

单机和双人房间均使用 th98port 原生核心编译的 WebAssembly。房间开局直接进入游戏内选人，支持原生观战和双人暂停菜单。原生录像使用 `.th03r` 格式，与旧模拟器录像不互通。

联机战斗结束时发布已确认的胜负，房间比分随结果更新。胜利画面的收尾完成后，原生录像交给后台保存和上传，等待结算画面不会重复记分。

联机握手与原生资源加载并行，先到的输入按接收顺序交给游戏。回滚时平滑和减闪的绘制记录随原生快照恢复，补帧保留上一张画面，追上后继续显示；本机输入仍在当前帧采样。本机开火声可以在对手确认前播放，同一发在回滚或确认时不重播；Bomb 等其他音效保持原生顺序。观战加入或快进时，在保留音乐计时的同时跳过静音段的音频合成，到达直播后恢复声音；暂停、回看和追直播继续使用同一条确认输入历史。

对手自机沿已确认的轨迹显示，通常落后四个游戏帧（约 71 ms）。这个缓冲只用于对手贴图的位置和朝向；本机输入、碰撞判定、受击和胜负仍按原游戏帧处理。

单机新存档和联机默认开启减少闪光；已有单机存档沿用自己的选项。标题、选人、入场和结算的白闪，以及战斗中的亮闪按最多 20% 合成。Bomb 的调色板、场地填色和特效图形合成在同一层，重叠不叠加亮度；清弹和音效保持原样。Warning 以常亮文字和 80% 不透明度的攻击立绘提示，不闪屏。跨屏特殊攻击的落点提示，以及自机射弹命中、自机战败和 Boss 被击破的爆炸，都以原亮度显示。单机可在游戏内切换减闪。联机暂停菜单支持日文、英文、简中、繁中；使用各自选择的游戏语言，无需安装单机剧情包。

构建需要 th98port 固定版本生成的 `classic.js`、`classic.wasm`，以及 PoDD 原始资源和 PODDUI 资源。可用 `tools/ports/th03-native-probe/build-visual.ps1` 构建原生核心；资源中的原始游戏文件供原生核心读取数据，并不通过模拟器执行。

该构建入口支持 Windows 和 Linux。`-Jobs` 设置编译并发，`-Ui` 可指定当前发布的 PODDUI，供原生减闪测试使用。CI 从正式包描述校验资源，编译固定源码后，重新打包当前单机和联机适配层。

设置 `TH03_NATIVE_BUILD`、`TH03_NATIVE_CONTENT`、`TH03_NATIVE_UI` 后，在仓库根目录运行：

```powershell
npm --prefix launcher run build:ui-rewrite
node ports/th03/scripts/dev.mjs
```

打开 `http://127.0.0.1:18330/?test=th03`，多人大厅为 `http://127.0.0.1:18330/lobby.html?test=th03`。主项目使用独立的单机和联机存档空间。

本地直接运行单机：打开 `http://127.0.0.1:18330/ports/th03/play-local.html`。页面直接显示游戏画面，使用同一地址下的单机存档。

单机在游戏内的「游戏设置」切换连射和低速移动，在「画面设置」切换画面平滑，三项默认开启。低速开启后，按住 Space 才减速。联机由房间统一决定双方是否可低速；连射默认开启，关闭连射只影响自己。画面平滑只插值渲染位置，不改变游戏逻辑或录像输入。

单机「设置 → 声音设置 → 音乐版本」可选择跟随前端、原版、幺乐团，切换会立即应用，退出设置后保存。前端的音乐选项保留。构建时可将幺乐团 Vol. 4 的 Opus 音轨放在 `ports/th03/web/bgm/akyu`，或通过 `TH03_NATIVE_AKYU` 指向已有音轨目录。

## SDL 单机与本地双人

从本地 th98port 检出或其 Git 归档构建，固定版本为 `0139181441e9eb895a311da66aa08463ba98ac54`。需要 C++23、Python 3.10 以上、SDL3、SDL3_ttf 和 nlohmann_json。未安装 JSON 包时可用 `-DFETCHCONTENT_SOURCE_DIR_JSON=/path/to/json` 指定本机源码。构建只写构建目录，不下载游戏或上游源码。

```sh
cmake -S ports/th03 -B build/th03 -DTH03_SOURCE=/path/to/th98port
cmake --build build/th03 --parallel 2
ctest --test-dir build/th03 --output-on-failure
build/th03/th03 --content /path/to/th03.data --save /path/to/solo --fonts common/fonts
cmake -S ports/th03 -B build/th03mp -DTH03_SOURCE=/path/to/th98port -DTH03_MULTIPLAYER=ON
cmake --build build/th03mp --parallel 2 --target th03-mp
build/th03mp/th03-mp --content /path/to/th03.data --save /path/to/versus --fonts common/fonts
```

`--content` 还可以指向包含 `th03.data` 的目录，或解包后的 `native-th03` 目录。指定 `--archive` 时从该数据包读取游戏，保留 `--content` 下的共享字体。退出时清理本次临时资源树。未指定 `--save` 时按入口选择不同的 SDL 用户目录。缺少机器字体和 New Classic 字形包的版本使用上游 Classic 玩法，按需从共享字体绘字。New Classic 内容仍按上游档案校验，两种模式的菜单和录像功能有别。

第一席使用方向键、Z、X、Shift、Space、Esc 和 Enter，第二席使用 WASD、J、L、K 和 Ctrl。支持 SDL 手柄。F11 切换全屏。桌面 `th03-mp` 和 Android `libth03mp.so` 当前提供本地双人对战，远程房间仍使用网页入口。

用 `node tools/ports/required-tests.mjs tests/pc98/native-input.test.mjs -t th03` 核对双席蓄力、连射与暂停边沿。在 `TH03_TEST_CLASSIC` 指定编译好的 `classic.js`，并在 `TH03_TEST_DATA` 指定自备的 `th03.data` 后，运行 `node tools/ports/required-tests.mjs tests/th03/native-controls.mjs` 可比较旧入口和新核心的逐帧输入，并在 Chromium 验证真实对局的快照恢复与旁观输入。用 `-t "production Wasm"` 选取 4096 帧输入对照时，提供 `TH03_TEST_CLASSIC` 即可。

## 更新包

`scripts/build-eagler.mjs` 同时生成 `build-eagler/manifest.json` 和 `build-eagler/runtime-files.json`。两份清单来自同一次构建，包含运行时文件的大小和 SHA-256。指定幺乐团目录时，构建按专辑清单逐首校验，将 21 首完整音轨写入同一代 Runtime。

在主仓库打包时，单机和联机参数指向同一个新版构建目录：

```powershell
node launcher/scripts/package-runtime-release.mjs --games=th03 --th03-build=ports/th03/build-eagler --th03-multiplayer-build=ports/th03/build-eagler --output=.cache/th03-runtime-release
```

运行时更新更换 Runtime generation；原生 `th03.data` 未变时沿用当前资源包版本，已安装客户端继续使用缓存。旧磁盘包由启动器按站点提供的原生 Package 迁移。用于发布的 DATA 不带本地剧情预览包。

运行 `node ports/th03/tests/native-solo-browser.mjs` 和 `node ports/th03/tests/native-room-browser.mjs` 可检查主项目单机与双人房间。测试需要已经运行的本地服务。

原生减闪回归：`node tools/ports/th03-native-probe/reduced-flash-test.cjs <classic.js> <原生资源目录> <PODDUI目录>`。测试比较双人选人确认和九名角色 Bomb 在减闪开启与关闭时的画面，核对音效、游戏状态和录像采样。

## 剧情语言

在单机游戏内打开 **Options → Language**，用左右键切换。退出设置后生效，选择保存在当前游戏存档。游戏设置、选人页、暂停、结算，以及 **1P vs CPU** 选人后的对战设置和进阶设置跟随游戏语言。入场页脚的原版图案和结算的 Win／Lose 图案保留原样。

日语使用原版资源，英语使用经原生核心校验的 `TH3EN.DAT`（Replay Patch 英译，并非 Wiki 校译）。简中与繁中可在本地预览：第 8、9 关、角色结局与片尾后剧情使用 28 段原版脚本，第 6、7 关和单机对战使用 99 组原版胜利台词的显示路径。中文沿用原版字格、换页、输入等待及音乐指令。

预览简中取自 [THBWiki](https://thwiki.cc/) 的固定修订，繁中由 OpenCC 转写。两者经过自动对齐和排版，供逐句校对。构建工具生成 `*.author.json` 文本和 `*.review.json` 校对清单；用 `--edits` 传入同样键名的 JSON 可覆盖对应行。预览资源保存在 Git 忽略目录，不进入网站发布包。

从仓库根目录运行（`$upstream` 为已检出构建脚本指定版本的 th98port，`$hansFont` 和 `$hantFont` 为对应汉字字体路径）：

```powershell
python -m pip install pillow fonttools opencc-python-reimplemented
$storyTools = 'tools/ports/th03-native-probe'
$storyPreview = '.cache/th03-story'
python "$storyTools/collect-story-sources.py" --th98port $upstream --out "$storyPreview/sources.json"
python "$storyTools/compile-story-text.py" --sources "$storyPreview/sources.json" --th98port $upstream --font $hansFont --locale zh-CN --out "$storyPreview/zh-CN.t3sb"
python "$storyTools/compile-story-text.py" --sources "$storyPreview/sources.json" --th98port $upstream --font $hantFont --locale zh-TW --out "$storyPreview/zh-TW.t3sb"
$env:TH03_LOCAL_STORY_PACKS = (Resolve-Path $storyPreview).Path
node ports/th03/scripts/dev.mjs
```

向原生构建脚本传入 `-StoryPacks $storyPreview` 可验证四种语言的原生过场与胜利台词，以及游戏内切换和重启恢复。

## 对战输入和普通入口复验

在仓库根目录运行 `node --test tests/th03/*.test.mjs`。两席各自保存连射、蓄力和选人状态。锁步、回滚和录像按同一规则换算输入，旁观直接使用已确认的两席输入、系统键和蓄力掩码。用 `node ports/th03/scripts/build-eagler.mjs --print-inputs` 核对输入清单。

要复验实际模拟核心，先按上文编译固定版本。下例的 `BUILD` 是 `build-visual.ps1` 的构建目录，`RUNTIME` 是生成的 `build-eagler` 目录。在已启用 Emscripten 的 Bash 环境运行以下命令。

```sh
em++ -std=c++23 -O2 -I"$BUILD/source/include" tests/th03/match-core.cpp \
  "$BUILD/objects/libth03_core.a" -sMODULARIZE=1 -sENVIRONMENT=node \
  '-sEXPORTED_RUNTIME_METHODS=["HEAPU8"]' -sSTACK_SIZE=4194304 --no-entry -o "$BUILD/match-core.mjs"
TH03_TEST_CORE="$BUILD/match-core.mjs" TH03_TEST_RUNTIME="$RUNTIME" node --test tests/th03/match-input.test.mjs
```

模拟核心使用双人对战初始状态和空的敌阵数据，比较两席分别迟到五帧时的完整模拟快照、确认记录、录像重演和旁观结果。此项不启动标题画面，音频使用测试指令。执行 `node tests/th03/packaged-browser.mjs RUNTIME_RELEASE TH03_DATA` 可核对独立发行目录的普通、多人模块装载、程序字节和隔离存档。两个参数分别指向含 `runtime-release.json` 的目录和打包生成的 `th03.data`。测试为录像注入测试帧，模拟画布恢复，检查暂停后只重绘、退出后不再绘制。实际游戏首帧、画面、声音和真实设备恢复另用原版资源验收。
