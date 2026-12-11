# SoEW Native Web：完整单人版

网页与 Win32 版运行同一个 SoEW Native 单人程序。从原版标题进入 Story 1–5 面、Extra、练习、录像、排行榜和音乐室。Canvas 显示原生画面，Web Audio 播放原生合成器输出，IndexedDB 保存该网址下的设置、成绩和录像。新发布包使用原版默认成绩表，不携带磁盘镜像的 `HUUHI.DAT`。按原版规则，三种机体分别不续关打出好结局后解锁 Extra。

## 本地运行

从 SoEW Native 根目录运行（Eagler 源码树内为 `ports/th02/native-solo`）。使用 Emscripten 4.0.15、CMake、Ninja 与 Node.js；先激活 Emscripten 环境，并用 `bootstrap.ps1` 准备 SoEW 的 th98port 依赖，或用 `-DTH98PORT_DIR=<目录>` 指向已准备好的 checkout。

```sh
emcmake cmake -S . -B build-web -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-web --target soew-full soew-web
node web/stage-content.mjs <解包资源目录> build-web
uv run tools/import_wiki_story.py build-web/content
# 设置 EAGLER_TEST_FONT 和 EAGLER_TEST_UNICODE_FONT 指向本地字体文件
node web/serve.mjs build-web 18323
```

打开 [本地游戏](http://127.0.0.1:18323/)，按 Z 或 Enter 操作原生菜单；首次按键或点击启用音频。标题界面的 F8 打开本机 `.rep` 文件。

Boss 面板用一根蓝色总血条标出各阶段，保留 HP、判定限制和独立目标等信息。右上角以秒计时：`~27` 表示估计还剩 27 秒，`27` 表示按游戏帧换算的准确倒计时，`--` 表示当前没有倒计时。

单人按 Tab 可查看本局中弹和灵击次数。无敌时中弹也计入，同一逻辑帧最多计一次；灵击按实际发动次数统计。

网页战斗画面跟随浏览器重绘。单人逻辑仍按 56.423 Hz 的 PC-98 节拍推进，同一次重绘最多处理三个到期的 PC-98 节拍；多人输入在独立时钟上推进确认帧。卷轴在相邻逻辑位置之间移动，关卡素材、滚动速度、出敌和背景特效的触发条件不变。

滚动地形保留细纹和砖缝的对比度，仅对逐行交替、容易闪动的纹理加强垂直滤波。网页战斗画面在非整数放大时，只在边缘一列或一行屏幕像素内混色；整数放大、战斗区以外的 HUD 和菜单保留最近邻采样。

练习参数中把「种子模式」设为固定，点「输入种子」整行，或选中后直接打数字。Enter 保存，可用 Ctrl+V 粘贴十进制种子（0–4294967295）。同一套练习参数使用同一固定种子重开。

网页在启动时加载 MS Gothic 与 Unifont 字体文件，运行时按 8/16×16 字格绘字。更改文字无需导出或生成字形表。受管理入口使用启动器提供的共享字体，普通版、联机和观战使用同一套绘字流程。

资源目录可用 `python tools/prepare_content.py <自己的日文 TH02 HDI> <新的资源目录>` 生成，也可以直接使用已有 Win32 版的 `content`。浏览器沿用原生版对 `locale/`、`zunsoft/` 和 MIDI SoundFont 的资源约定。固定字格（包括 F12 练习工具和退格辅助面板）直接使用运行时加载的字体。原盘内置的菜单及 HUD 美术保留原样。SoEW 源码许可证见 [LICENSE](LICENSE)；WASM 编入的外部代码来源见 [NOTICE](NOTICE)。字体、原作素材和录音分别适用其自身条款。

## 音乐室与音源

在 `stage-content.mjs` 之后准备本地音乐资源：

```sh
node web/stage-midi.mjs "<GeneralUser GS SoftSynth v1.44.sf2>" build-web
node web/stage-akyu.mjs "<旧 TH02 分支的 web/bgm>" build-web
uv run tools/import_wiki_music.py build-web/content
```

MIDI 使用原生版指定的 GeneralUser GS SoftSynth 1.44，可从 [th98port 采用的上游镜像](https://github.com/CoderLine/alphaSynth/tree/7514e992fb8bf9840067ad447a4932f885fe82e2/Samples/Data) 取得。导入时校验文件哈希和 15 首原盘 `.MMD` 的清单。幺乐团使用旧版的 Vol. 3 录音和循环点，随游戏换曲、暂停和恢复，音效仍走原生引擎。游戏设置的音乐行可选关闭、FM、MIDI 或幺乐团；音乐室 F5 切换同一个音源设置，F4 试听或停止。幺乐团的练习曲从录音开头播放。

OPTION 的「音乐音量」和「音效音量」各自保存，左右键每次调整 5%，0% 静音。FM、MIDI 和幺乐团按同一套音乐音量控制，使用各自的响度校准，切换音源时无需重新调音量。

日文曲名与曲评沿用原盘。英文采用 [Touhou Wiki](https://touhou.fandom.com/wiki/Story_of_Eastern_Wonderland/Music?oldid=155789) 贡献者的译文（CC BY-SA）；简中采用 [THBWiki](https://thwiki.cc/index.php?oldid=712594) 贡献者的译文（CC BY-NC-SA 3.0），繁中由该译文转换。长曲评可用滚轮或 Page Up / Page Down 翻阅。录音、音色库及译文包由上述命令导入本地预览。

## 跨平台录像校验

保留 `?stage1` 作为逐帧诊断入口。用 Windows MinGW 构建录像探针，从同一份资源生成原生 Story `.rep` 与每帧状态摘要，再在 Chromium 中回放并逐帧对比。使用 `npm install --no-save --no-package-lock puppeteer-core` 安装测试依赖，或将 `SOEW_BROWSER_DEPS` 指向已有安装的 `package.json`。将 `SOEW_CHROME_PATH` 设为本机 Chromium 的可执行文件路径。

```sh
cmake -S . -B build-probe -G Ninja -DCMAKE_BUILD_TYPE=Release -DSOEW_BUILD_DEV_TOOLS=ON
cmake --build build-probe --target soew-replay-probe SoEW-Native-Prototype
node web/browser.test.mjs build-web build-probe/soew-replay-probe.exe build-probe/SoEW.exe
```
