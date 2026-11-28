# 东方鸟王国 1.10a Web 单机验收

正式构建验收基于 PR #324 的单机实现提交 `03bcd3f4720d80b4dcd2e6925e5b460de94e8356`。触控、高刷和流程测试沿用提交前的本地验收记录。构建和浏览器检查在 Windows 10 22H2、Chrome 158、Node.js 24、Bun 1.4.4 和 Emscripten 6.0.9 环境完成。[适配检查](../../tools/ports/thad/ADAPTATION.md) · [PR #324](https://github.com/Ritosa2333/eagler-touhou/pull/324)

## 构建与资源

- 运行本作的 `build_engine.py`、`launcher.py build` 和 `launcher.py serve`，从固定源码构建运行时并通过 eagler-touhou 启动器加载。核对 HTTP 实际提供的七个运行时文件与清单 SHA-256 一致。此次链接生成的 Wasm SHA-256 为 `170b9325ae643397a0274d04942912c63a98fbf7654fef6faa8fb3a19c7071b7`。[命令](../../tools/ports/thad/README.md#构建和运行)
- 使用 1.10a 本地发行目录生成的导入包。核对 DATA 文件清单、资源哈希和 613 项打包资源。使用启动器的「导入」安装，再刷新浏览器和重开游戏。[打包脚本](../../tools/ports/thad/tools/prepare_content.py)

## 启动画面与声音

- 从标题进入 Normal 一面，用方向键移动、Z 射击、Esc 暂停及 X 恢复。确认首帧、日文菜单、敌弹与玩家弹都能正常绘制。[浏览器测试](../../tools/ports/thad/tools/check-browser.mjs)
- 从同一帧读回渲染目标和浏览器实际显示，核对原生显示、1920 × 1080 全屏时的 1440 × 1080 游戏画面，以及 2560 × 1920 放大。共比较 7,372,800 个采样像素，最近邻采样结果一致。[像素测试](../../tools/ports/thad/tools/check-presentation.mjs)
- 读取浏览器音频输出，确认标题与关卡 BGM、菜单与射击音效可听。暂停时音乐输出为零。Game Over、再挑战和回到标题时各有一条正确的 BGM 播放。[音频测试](../../tools/ports/thad/tools/check-audio.mjs)

## 输入与高刷

- 在 Chrome 注入标准 Gamepad API 模拟设备，核对默认键、启动器自定义键、摇杆、方向键、低速组合、射击、炸弹、暂停和断开。通过 Chrome 触屏事件核对触控 Esc 与拖动，等距横拖、纵拖各移动 24 个游戏坐标单位。[浏览器输入补丁](../../tools/ports/thad/engine/web-yz-browser-input.patch)
- 通过启动器切换高刷。模拟 144 Hz 时，游戏内读数约 144 FPS，逻辑约 60 Hz，同一逻辑帧读到不同的插值画面。关闭高刷后出画约 60 FPS。另用 Chrome 原生高刷回调观察到约 179 FPS，并从游戏菜单保存、重开和回放录像。[高刷补丁](../../tools/ports/thad/engine/web-yzz-high-refresh.patch) · [FPS 显示补丁](../../tools/ports/thad/engine/web-zzz-display-fps.patch)
- 固定 Extra 录像使用第 26400 至 28020 逻辑帧。Chrome 4× CPU 限速下，关闭高刷和模拟 120 Hz 回调的逻辑 p95 分别为 10.8 ms 和 11.3 ms。实际出画分别约 51.6 和 36.7 FPS。两种刷新设置和两档 CPU 速率的结果共产生 372 个对齐的前后采样帧，玩家位置、残机、炸弹、分数、敌人和弹幕数量一致。[计时探针](../../tools/ports/thad/tools/profile-stage.mjs)

## 存档与封面

- 首次打开详情页时显示六种机体和五档难度。游玩后核对浏览器写入的原生 `scoremg5.dat`，退出时确认详情页刷新。再用 Windows 1.10a 存档和按原版格式制作的测试记录分别核对读取、一命通关、普通通关、未通关及刷新保留。[分数解析器](../../launcher/app/services/thad-score.ts) · [解析器测试](../../launcher/tests/react-main/thad-score.test.mjs)
- 在作品列表和详情页实际解码封面，原图转换为 640 × 640 WebP。[封面来源记录](../../launcher/app/components/launcher/book-covers/sources.json)

## 录像与原作内容

- 在正式构建通过暂停菜单保存 01 号录像，刷新后从 Replay 菜单播放。检查录像字节写入 `/savethad/replay`，回放进入原来的关卡并持续推进。[浏览器测试](../../tools/ports/thad/tools/check-browser.mjs)
- 主线与 Extra 使用临时加载的测试构建完成，测试构建开启末命保护。主线覆盖六关、结局和制作名单，Extra 到达结算，两条流程都保存并重新播放 Web 录像。
- 正式构建使用本地解锁存档进入 Lunatic 一面 Practice，验证第一关和中 Boss 的脚本推进。[练习测试](../../tools/ports/thad/tools/check-midboss.mjs)
