# th03 房间等待设置验证

联机等待标题画面支持设置操作，开局保留各自的显示选择。验证使用 th98port 固定源码构建的 Wasm、既有游戏 DATA、Chromium 和本地 Relay，身份与结果见 [verification.json](verification.json)。

| 验证 | 结果 |
| --- | --- |
| 旧输入边界 | 标题设置入口断言失败，场景停在标题 |
| 等待菜单输入 | 直接输入桥、宿主键盘、实体键盘、标准化手柄输入、触控消息均完成菜单操作 |
| 保存与重新预载 | 减闪、画面平滑写入联机存档，再次预载读取同一选择 |
| 双人开局 | 两位玩家分别使用不同的显示选项，难度 3、种子 1234 均来自房间 |
| 等待阶段边界 | 超过原演示等待时长继续等待，开始与退出输入不离开房间标题 |
| 观战 | 观众加入正在进行的游戏，暂停、回看、追直播通过，错误列表为空 |
| 原生对照 | 减闪覆盖九个角色及双席位，62 次回滚的像素、显示时钟、游戏状态与录像一致 |

浏览器回归入口为 `launcher/tests/browser/test-th03-native-spectator-browser.mjs`，从 `launcher/` 运行。设置 `ROOM_RUNTIME_GAME=th03`、`TH03_TEST_ROOM_OPTIONS=1`，通过 `ROOM_RUNTIME_ROOT` 指定构建目录，通过 `ROOM_RUNTIME_DATA` 指定已有 DATA。`ROOM_RUNTIME_OUTPUT` 可指定证据目录。手柄验证注入标准化输入桥，设备映射沿用启动器的既有验证。
