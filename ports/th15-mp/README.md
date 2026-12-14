# 東方紺珠伝 th15 多人版

本目录包含 th15 多人编译变体与配套 Runtime。多人发布配方开启 thcrap，关闭 thprac。普通版源码在 `ports/th15/`。

**适配明细：** [本游戏适配表](./ADAPTATION.md) | [全项目适配总览与分类](../../docs/adaptation/README.md)

## 构建

`web/scripts/build-sdl-application.mjs --release --multiplayer`。

快速步骤和源码布局见[开发指南](docs/DEVELOPMENT.md)。源码编译后，由仓库根目录发布流程组装启动器包。

<a id="windows"></a>

## 原生房间

配置 `ports/th15-mp` 的 CMake 工程，按[原生构建指南](docs/DEVELOPMENT.md#原生构建)准备 SDL、GLES、字体和网络 SDK。安装 `NativeRuntime` 组件后执行共用准备命令，再启动已准备目标目录中的 `bin/` 程序。Windows 同时交付配套 DLL，Linux 依赖由目标系统提供。

`th15-mp.exe --data-dir DIR --save-dir DIR --room FILE` 加入大厅已开的房间。也可按 F8 选择运行配置，或拖入标题窗口。配置中的 `setup` 使用网页 `multiplayerSetupWords` 的 23 个无符号整数，构建字取本机准备结果的 `buildWords`，`relay` 为包含成员身份的对局 URL。观战时提供 `spectator`，`spectatorCount` 取大厅开局快照。

Flutter 桌面大厅使用准备好的 `native-runtime/th15mp/`。先用 `--room-generation` 读取版本，再用 `--launcher-room` 从标准输入管道接收一行开局参数。未指定章节奖残分数时，双人默认 125 万，三人默认 150 万。运行 `ctest -R th15-mp.launcher-room` 可离线对比 23 个会话参数和观战人数。

F7 保存确认录像。F9 在独立模式返回标题，从大厅启动时返回大厅。观战时 F10 暂停或继续，F11 回退五秒，F12 回到直播。独立使用 `--replay FILE` 播放同一声明集合的本地多人录像，加 `--uncapped` 跳过实战帧之间的等待。完整消费后输出 `TH15_REPLAY_FINISHED`、帧数和实际与记录分数，未播完则返回失败。

默认使用 1 倍渲染，可用 `--render-scale 2` 提高渲染倍率。`--frame-times CSV` 记录实战耗时和 `score`，分数使用内部存储单位，显示分数为其十倍。诊断时设置 `TH15_TEST_ROOM_TRACE=1`，结算输出 `TH15_ROOM_RESULTS`，用于核对玩家终局与观战录像末尾。诊断与帧时测量分开运行。[平台验收](../../archive/native-platform-audit-20261130/README.md#th15-原生平台接入)

## 资源

仓库不附带原版可执行文件、游戏数据、音乐、存档或 Replay。运行包需要本地合法取得的原版资源；按开发指南准备对应文件。
