# 东方鸟王国 1.10a Web

《東方鳥王国 ～ Assassination Dictatorship.》使用 ph3-modern、SDL3 和 WebGL2 执行原版 Danmakufu 脚本。启动器的作品列表、封面、通关进度、触控、标准手柄和高刷新率设置沿用 eagler-touhou 的界面。[运行时源码来源](../../../docs/migration/thad-ph3-modern.md)

[适配检查](ADAPTATION.md) · [运行验收记录](../../../archive/thad-web-review-20261129/README.md)

## 构建和运行

使用 Python 3.11 及以上、Git、Node.js 24、Bun 1.4.4、带 libvorbis 的 FFmpeg 和 Emscripten 6.0.9。在本仓库根目录执行以下命令。引擎归档来自 [ph3-modern 固定版本](https://codeload.github.com/Ritosa2333/ph3-modern/zip/12ac7141b5cdcd9cabd4479ef76e6453f19fcdf3)。资源包可用本地 1.10a 发行目录生成，也可从提交者处获取。

```powershell
python tools/ports/thad/tools/build_engine.py <ph3-modern-12ac714.zip> --sdk <Emscripten目录>
python tools/ports/thad/tools/prepare_content.py <1.10a发行目录> --ffmpeg <ffmpeg.exe> --font C:/Windows/Fonts/msgothic.ttc
python tools/ports/thad/tools/launcher.py build --bun <bun.exe>
python tools/ports/thad/tools/launcher.py serve
```

打开启动器后导入 `tools/ports/thad/dist/thad-1.10a-ja-local.zip`，然后点击「开始游戏」。方向键移动，Z 确认和射击，X 返回和使用炸弹，左 Shift 低速，Esc 暂停。触控 Esc 在菜单中返回，在关卡中暂停或继续。[本地启动器](http://127.0.0.1:8847/?game=thad)

游戏原生分辨率为 1280 × 960，等大和放大使用最近邻采样。「游戏设置 → 显示设置 → 高刷新率」开启后可插值出画。游戏内 FPS 显示实际提交速率，游戏逻辑和录像按 60 Hz 更新。

退出游戏回到详情页会刷新通关进度。六种机体和 Easy 至 Extra 的统计读取浏览器里的原版 `scoremg5.dat`。一命通关取原作的无续关标记。已有存档若只记录了机体总游玩次数，无法按难度确认的格子显示「存档未提供」。

## 浏览器验收

```powershell
node tools/ports/thad/tools/check-browser.mjs "http://127.0.0.1:8847/?game=thad" <playwright/index.mjs> <chrome.exe> tools/ports/thad/.work/checks/launcher tools/ports/thad/dist/thad-1.10a-ja-local.zip --game-over-audio
```

测试覆盖本地包导入、原版菜单、移动射击、原生分辨率和最近邻放大、暂停恢复、录像持久化和回放，以及被击败后再挑战或返回标题的音乐切换。

## 多人联机

在启动器大厅创建《东方鸟王国》协作房间，选择两人或三人以及 Easy 至 Extra。各席位可选灵梦、魔理沙或 Oslo 的 A／B 机体。每个浏览器导入同一份 1.10a 资源包。准备时显示原作标题画面和音乐。

普通房间里，停火并靠近队友，快速点按五次 Shift 送一条残机，点按五次 C 送一枚炸弹。手柄可用低速键和特殊动作键。送残机可以复活幽灵。房主可开启挑战模式。该模式禁用炸弹，累计显示各席位的死亡次数。每次死亡掉落七枚小火力道具，玩家随后重生。

右侧每个席位依次显示残机、炸弹和火力，得点倍率放在席位下方。Esc 同步暂停，在暂停菜单按 R 可同步重开。录像在游戏内命名和保存，播放完返回 Replay 列表。旁观者可在对局开始后加入，也可暂停旁观和追上实时进度。

多人版按 60 Hz 确认输入。支持 WebAssembly 多内存的浏览器在回滚模式下最多预测四帧。房主也可关闭回滚并设置固定输入延迟。

先按「构建和运行」准备普通版运行时、资源包及启动器，再构建联机运行时并启动 Relay。

```powershell
python tools/ports/thad/tools/build_engine.py <ph3-modern-12ac714.zip> --sdk <Emscripten目录> --multiplayer
npm --prefix services/relay ci --omit=dev
$env:EAGLER_NETPLAY_RELAY_HOST = '127.0.0.1'
$env:EAGLER_NETPLAY_RELAY_PORT = '18144'
$env:EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK = '1'
node services/relay/src/netplay-relay.mjs
```

在另一个终端启动联机预览，再用两个浏览器打开大厅。一个建房，另一个输入同一房间号加入。

```powershell
python tools/ports/thad/tools/launcher.py serve --port 8848 --relay ws://127.0.0.1:18144/
```

[本机联机大厅](http://127.0.0.1:8848/lobby.html?game=thadmp)

### 多人浏览器验收

下列命令中的第二、三个位置参数分别是本地资源包和报告目录。最后两个参数指定席位数量及难度编号，`1` 为 Normal，`4` 为 Extra。

```powershell
node tools/ports/thad/tools/check-room.mjs http://127.0.0.1:8848/ tools/ports/thad/dist/thad-1.10a-ja-local.zip tools/ports/thad/.work/checks/room-normal <chrome.exe> <playwright/index.mjs> 2 1
node tools/ports/thad/tools/check-room.mjs http://127.0.0.1:8848/ tools/ports/thad/dist/thad-1.10a-ja-local.zip tools/ports/thad/.work/checks/room-extra <chrome.exe> <playwright/index.mjs> 3 4
```

用 `THAD_TEST_JITTER=1` 添加 RTC 延迟，用 `THAD_TEST_SPECTATOR=1` 检查中途旁观。普通房间可用 `THAD_TEST_TRANSFERS=1` 检查转赠，或用 `THAD_TEST_BOMBS=1` 检查炸弹互斥。`THAD_TEST_CHALLENGE=1` 检查挑战死亡和重生，双人 Normal 可结合 `THAD_TEST_REPLAY=1` 从游戏内保存并回放录像。
