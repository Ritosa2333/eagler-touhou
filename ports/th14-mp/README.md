# th14 多人版

[构建与适配](../../docs/adaptation/th14.md#多人模式) | [延迟输入验收记录](../../archive/th14-rollback-20261114/README.md)

本目录提供东方辉针城的双人和三人合作运行时。启动器以 `th14mp` 识别多人版。Windows、Linux 和网页使用同一套原版游戏数据，各自保存录像和配置。

从仓库根目录构建：

```sh
python ports/th14-mp/tools/th14-build-gles.py --common common --out /path/to/th14-mp-core
python ports/th14-mp/tools/th14-build-gles.py --common common --single-threaded --out /path/to/th14-mp-single
node launcher/scripts/assemble-th14-runtime.mjs --template=/path/to/th14-template --core-build=/path/to/th14-mp-core --single-core=/path/to/th14-mp-single --output=/path/to/th14-mp-runtime
```

多人核心需要已激活的 Emscripten SDK。运行包模板、原版数据格式及浏览器验证命令见[适配指南](../../docs/adaptation/th14.md)。

## Windows

用 x64 或 x86 MinGW-w64 配置 `ports/th14-mp` 的 CMake 工程，当前原生接入以 x64 推进。沿用[普通版的 SDL、GLES 与资产设置](../../docs/adaptation/th14.md#windows-原生构建)，另需与目标架构一致的 libdatachannel 和 nlohmann-json CMake 包。也可通过 `TH14_LIBDATACHANNEL_SOURCE` 指向已有的 libdatachannel 源码及其依赖。

构建后按[Windows 运行目录](../../docs/adaptation/build.md#windows-运行目录)安装 `NativeRuntime` 组件，将图形与联网动态库收集到程序旁。数据和存档继续通过下列命令行参数提供。

`th14-mp.exe --data-dir DIR --save-dir DIR --room FILE` 从已有房间的运行配置加入。也可用 F8 选择文件，或将文件拖入标题窗口。JSON 中的 `relay` 为包含房号、对局编号与成员身份的 Relay URL，`setup` 使用网页 `th14_room_open` 的 20 个无符号整数，观战时另填 `spectator`。各席使用同一运行包身份。建房、入座和准备由房间大厅处理。

玩家按 F7 或退出对局时会保存已确认的多人录像。房间结算并收到完整录像后，观战者也可按 F7 保存。F9 返回标题。观战时 F10 暂停或继续，F11 回退五秒，F12 回到直播。需要测实战帧时附加 `--frame-times FILE`。[Windows 验收](../../archive/th14-windows-native-20261128/README.md)

用 `th14-mp.exe --data-dir DIR --save-dir DIR --room FILE --replay RECORDING.rpyx` 离线播放多人录像。原房间 JSON 的 `setup` 提供待校验的运行包身份。默认用 60 Hz 软件节拍，附加 `--uncapped` 可全速播放，结束时输出实际消费的录像帧数。原版单人录像可用 `--stage N` 选择关卡。

## Linux

同一 CMake 入口可构建 Linux x64 程序，需要 CMake 3.27 及以上、SDL3 3.2 及以上、SDL3_ttf、GLES 3、libdatachannel 与 nlohmann-json 开发包。使用与 Windows 相同的资源目录和命令行参数，可执行文件名为 `th14-mp`，字体通过 `--font` 提供。回滚内存统计使用 GNU 分配器接口，原生预算沿用原约定。
