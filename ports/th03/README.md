# TH03 原生网页版本

《东方梦时空》的单机和联机网页版本均基于 **Christian Azinn** 开发的原生移植项目 [th98port](https://github.com/christianazinn/th98port)。本仓库负责 WebAssembly 适配与联机功能。

**th98port © Christian Azinn · All Rights Reserved**

上游未为其移植代码授予开源许可，本仓库其他组件的许可证不适用于该代码。

[适配检查](ADAPTATION.md)

房间等待时可用键盘、手柄或触控进入标题菜单的游戏设置。设置写入联机存档，开局读取本机的画面与音量选择；难度、种子及低速规则由房间决定。等待画面不自行进入单人游戏、演示或退出。

单机和双人房间均使用 th98port 原生核心编译的 WebAssembly。房间开局直接进入游戏内选人，支持原生观战和双人暂停菜单。原生录像使用 `.th03r` 格式，与旧模拟器录像不互通。

联机战斗结束时发布已确认的胜负，房间比分随结果更新。胜利画面的收尾完成后，原生录像交给后台保存和上传，等待结算画面不会重复记分。

房间设置弹出的 BGM 和音效滑杆实时调节本机声音，不影响对手。BGM 滑杆适用于原版 FM 和幺乐团；调节音量不会重启当前曲目。

联机握手与原生资源加载并行，先到的输入按接收顺序交给游戏。回滚时平滑和减闪的绘制记录随原生快照恢复，补帧保留上一张画面，追上后继续显示；本机输入仍在当前帧采样。本机开火声可以在对手确认前播放，同一发在回滚或确认时不重播；Bomb 等其他音效保持原生顺序。观战加入或快进时，在保留音乐计时的同时跳过静音段的音频合成，到达直播后恢复声音；暂停、回看和追直播继续使用同一条确认输入历史。

对手自机沿已确认的轨迹显示，通常落后四个游戏帧（约 71 ms）。这个缓冲只用于对手贴图的位置和朝向；本机输入、碰撞判定、受击和胜负仍按原游戏帧处理。

单机新存档和联机默认开启减少闪光；已有单机存档沿用自己的选项。标题、选人、对局开场和结算的白闪，以及战斗中的亮闪按最多 20% 合成。Bomb 的调色板、场地填色和特效图形合成在同一层，重叠不叠加亮度；清弹和音效保持原样。Warning 以常亮文字和 80% 不透明度的攻击立绘提示，不闪屏。Hyper 的蓄力槽保留原版亮度和交替节奏。Boss 入场动画、跨屏特殊攻击的落点提示，以及自机射弹命中、自机战败和 Boss 被击破的爆炸，都以原亮度显示。单机可在游戏内切换减闪。联机暂停菜单支持日文、英文、简中、繁中；使用各自选择的游戏语言，无需安装单机剧情包。

构建需要 th98port 固定版本生成的 `classic.js`、`classic.wasm`，以及 PoDD 原始资源和 PODDUI 资源。可用 `tools/ports/th03-native-probe/build-visual.ps1` 构建原生核心；资源中的原始游戏文件供原生核心读取数据，并不通过模拟器执行。

该构建入口支持 Windows 和 Linux。`-Jobs` 设置编译并发，`-Ui` 可指定当前发布的 PODDUI，供原生减闪测试使用。CI 从正式包描述校验资源，编译固定源码后，重新打包当前单机和联机适配层。

设置 `TH03_NATIVE_BUILD`、`TH03_NATIVE_CONTENT`、`TH03_NATIVE_UI` 和 `TH03_NATIVE_FONT`（[共享 Unifont OTF](../../common/fonts/README.md)）后，在仓库根目录运行：

```powershell
npm --prefix launcher run build:ui-rewrite
node ports/th03/scripts/dev.mjs
```

打开 `http://127.0.0.1:18330/?test=th03`，多人大厅为 `http://127.0.0.1:18330/lobby.html?test=th03`。主项目使用独立的单机和联机存档空间。

首次在本地启动或进入房间时，通过启动器的资源安装界面下载游戏数据。两人验收可用普通窗口和无痕窗口分别进入同一房间。

单机在游戏内的「游戏设置」切换连射和低速移动，在「画面设置」切换画面平滑，三项默认开启。低速开启后，按住 Space 才减速。联机由房间统一决定双方是否可低速；连射默认开启，关闭连射只影响自己。画面平滑只插值渲染位置，不改变游戏逻辑或录像输入。

启动器安装时勾选音乐会安装并选用幺乐团 Vol. 4。单机也可用原版 FM 启动，再在游戏内「设置 → 声音设置 → 音乐版本」切换到幺乐团；退出设置后保存。构建时可将 Vol. 4 的 Opus 音轨放在 `ports/th03/web/bgm/akyu`，或通过 `TH03_NATIVE_AKYU` 指向已有音轨目录。

## 更新包

`scripts/build-eagler.mjs` 同时生成 `build-eagler/manifest.json` 和 `build-eagler/runtime-files.json`。两份清单来自同一次构建，包含运行时文件的大小和 SHA-256。指定幺乐团目录时，构建按专辑清单逐首校验，将 21 首完整音轨写入 `content/music/` 供启动器安装。音轨本身已是 Ogg 封装的 Opus，不重新编码，也不放进 Runtime 更新包。

在主仓库打包时，单机和联机参数指向同一个新版构建目录：

```powershell
node launcher/scripts/package-runtime-release.mjs --games=th03 --th03-build=ports/th03/build-eagler --th03-multiplayer-build=ports/th03/build-eagler --output=.cache/th03-runtime-release
```

运行时更新更换 Runtime generation；原生 `th03.data` 未变时沿用当前资源包版本，已安装客户端继续使用缓存。旧磁盘包由启动器按站点提供的原生 Package 迁移。新版 Runtime 读标准字体和 CP932 编码映射，不读取旧 `FONT.ROM`、`T3UFN001.BIN` 或 `.t3sb` 剧情位图。四种语言的标题主页共用 Replay Patch 原有的七行选项、字形、阴影和间距；设置、暂停和其他动态文字依然使用运行时字体。

运行 `node ports/th03/tests/native-solo-browser.mjs` 和 `node ports/th03/tests/native-room-browser.mjs` 可检查主项目单机与双人房间。测试需要已经运行的本地服务。

原生减闪回归：`node tools/ports/th03-native-probe/reduced-flash-test.cjs <classic.js> <原生资源目录> <PODDUI目录>`。测试比较双人选人确认和九名角色 Bomb 在减闪开启与关闭时的画面，核对音效、游戏状态和录像采样。视觉回归另检查九名 Boss 的入场动画保持原亮度与帧序，即使同屏出现减弱后的 Bomb 闪光。

## 剧情语言

在单机游戏内打开 **Options → Language**，用左右键切换。退出设置后生效，选择保存在当前游戏存档。游戏设置、选人页、暂停、结算，以及 **1P vs CPU** 选人后的对战设置和进阶设置跟随游戏语言。入场页脚的原版图案和结算的 Win／Lose 图案保留原样。

日语使用原版资源，英语使用经原生核心校验的 `TH3EN.DAT`（Replay Patch 英译，并非 Wiki 校译）。菜单动态文字使用运行时字体绘制。简中与繁中剧情使用 `.t3st` 文本目录：第 8、9 关、角色结局与片尾后共 28 段脚本，以及 99 组胜利台词。目录只保存 UTF-8 文本和原版字格位置；显示时按需绘制，沿用原版换页、输入等待及音乐指令。已随 DATA 提供的语言不需要另行下载或导入语言包。

校对稿简中取自 [THBWiki](https://thwiki.cc/) 的固定修订，繁中由 OpenCC 转写。构建工具生成 `*.author.json` 文本和 `*.review.json` 校对清单，含来源修订、授权、须校对的原文和字格位置；用 `--edits` 传入同样键名的 JSON 可覆盖对应行。站点构建按已安装的文本目录显示语言；译文人工验收及确认发布授权前，只在本地构建中显式加入这些目录。

从仓库根目录运行（`$upstream` 为已检出构建脚本指定版本的 th98port）：

```powershell
python -m pip install fonttools opencc-python-reimplemented
$storyTools = 'tools/ports/th03-native-probe'
$storyPreview = '.cache/th03-story'
python "$storyTools/collect-story-sources.py" --th98port $upstream --out "$storyPreview/sources.json"
python "$storyTools/compile-story-text.py" --sources "$storyPreview/sources.json" --th98port $upstream --font $env:TH03_NATIVE_FONT --locale zh-CN --out "$storyPreview/zh-CN.t3st"
python "$storyTools/compile-story-text.py" --sources "$storyPreview/sources.json" --th98port $upstream --font $env:TH03_NATIVE_FONT --locale zh-TW --out "$storyPreview/zh-TW.t3st"
$env:TH03_STORY_TEXT = (Resolve-Path $storyPreview).Path
node ports/th03/scripts/dev.mjs
```

向原生构建脚本传入 `-StoryPacks $storyPreview` 可验证四种语言的原生过场与胜利台词，以及游戏内切换和重启恢复。
