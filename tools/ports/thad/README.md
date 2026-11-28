# 东方鸟王国 1.10a Web 单机版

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
