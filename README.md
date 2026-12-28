# th17 MP | 东方鬼形兽联机版

双人和三人合作版使用独立的 C++ / SDL3 / WebGL2 源码、构建配方和目录历史。游戏逻辑与平台层在 `web/cpp/`，联机会话与回滚在 `web/cpp/multiplayer/`，房间测试在 `web/tests/multiplayer/`。

- [开发与构建](docs/DEVELOPMENT.md)
- [历史验收记录](../../archive/port-verification-20261229/th17-mp.md)
- [多人版来源与继承关系](../../docs/migration/th17mp-eagler-20261106.json)
- [原交付验证范围](../../archive/th17-development-20261030/README.md)

<a id="windows-原生房间"></a>

## 原生房间

配置 `ports/th17-mp` 的 CMake 工程。沿用[普通版的工具链、SDL、GLES 和资产设置](../th17/docs/DEVELOPMENT.md#原生构建)，另需目标平台的 libdatachannel、nlohmann-json 与 libcurl。`TH17_LIBDATACHANNEL_SOURCE` 可指向带依赖的 libdatachannel 源码，HTTP SDK 按[共用构建约定](../../docs/adaptation/build.md#原生构建)接入。

`th17-mp.exe --data-dir DIR --save-dir DIR --room FILE` 打开大厅已开局的房间。也可按 F8 选择房间配置，或拖入标题窗口。JSON 的 `setup` 使用 Web 房间入口的 20 个无符号整数，`relay` 使用大厅提供的对局 URL，观战时提供 `spectator` 身份。

构建后安装 `NativeRuntime` 组件，程序位于 `bin/`。Windows 按[运行目录约定](../../docs/adaptation/build.md#windows-运行目录)收集 DLL，Linux 依赖由目标系统提供，程序名为 `th17-mp`。

F7 保存确认录像，F9 返回标题。观战时 F10 暂停或继续，F11 回退五秒，F12 回到直播。`--replay FILE` 离线播放多人录像，`--room` 提供匹配的运行包身份，附加 `--uncapped` 全速推进实战帧。完整消费后输出 `TH17_REPLAY_FINISHED`、帧数及实际和记录分数，未播完则返回失败。`--frame-times CSV` 记录实战帧耗时与 `score`。分数字段使用内部存储单位，显示分数为其十倍。默认 1 倍渲染，可用 `--render-scale 2` 启用 2 倍。

诊断时设置 `TH17_TEST_ROOM_STATE=1`，输出与现有 Web 房间检查相同的前 39 字状态，含世界哈希。对照时按原有约定统一本机席位字段，诊断输出与帧时间测量分开运行。[平台与房间证据](../../archive/native-platform-audit-20261130/README.md#th17-原生平台接入)

[Windows 房间验收](../../archive/th17-windows-native-20261128/README.md#windows-多人)

游戏、原版素材和字体归 Team Shanghai Alice / ZUN 及各自权利人；启动器许可与第三方归属见 [许可](LICENSE-launcher.txt) 和 [说明](THIRD-PARTY-NOTICES.txt)。普通版位于 [ports/th17](../th17/README.md)，两侧通过[目录历史与三方同步](../../docs/adaptation/port-sync.md)接收通用修复。
