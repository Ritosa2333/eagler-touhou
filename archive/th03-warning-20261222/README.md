# TH03 宣言与蓄力回归

| 字段 | 记录 |
| --- | --- |
| 提交 | 基线 `f32eb61b0762e3be715144345d3ebd9a18dea013`，修复 `677e9bee52c91bccdebfe4e8179c4ce4c8a91928` |
| 源码 | `ports/th03`、`tools/ports/th03-native-probe`，th98port `0139181441e9eb895a311da66aa08463ba98ac54` |
| 构建 | normal / multiplayer 共用 classic 核心，Emscripten C++23、-O2；修复版 classic.wasm SHA-256 `68b80679c2dfdf8200c6a1f82ca923fb6e38ba9bc23428fee65cc9ccb5bc7a54` |
| 公共库 | common 树 `efec26e32cc334ee85cf3fdfb481bf3baf43720f` |
| 环境 | Windows、Node.js 24、Chrome 159 无头双实例。未测实体屏幕及公网链路。 |
| 检查编号 | INPUT-01、REPLAY-03／04、MP-04／14（下列场景） |

## 核心和输入

在仓库根目录用构建产物和本地游戏资源执行：

```sh
node tools/ports/th03-native-probe/rollback-visual-test.cjs <classic.js> <content> <PODDUI>
node --test ports/th03/tests/native-match.test.mjs ports/th03/tests/native-room-recorder.test.mjs
```

两席 Shift 起手和释放间隔均与按住 Z 一致。宣言保持 27 个采样，检查音调与恢复后的第一帧。轻重连爆在宣言边界回退 6 帧再推进，画面、状态哈希与录像采样均和直接推进一致。联机及录像模块 29 项测试通过。

## MP 双端对照

按[原生回归输入](../../tools/ports/th03-native-probe/rollback-visual-test.cjs)的 Lunatic、种子 512 路线，分别加载两版核心与对应的回滚模块。两端通过本机 WebSocket 转发，单向延迟为 RTT 的一半叠加幅度 22 ms 的正弦抖动，按序交付。记录从进入宣言到退出的实际经过时间，按两端分别列出，单位 ms。

| 路线与进入帧 | 模拟 RTT | 基线 P1 / P2 | 修复 P1 / P2 |
| --- | ---: | ---: | ---: |
| 周期 24，第 2078 帧 | 80 ms | 2049 / 1999 | 482 / 482 |
| 周期 24，第 2078 帧 | 150 ms | 2932 / 2966 | 483 / 483 |
| 周期 24，第 2078 帧 | 200 ms | 3750 / 3799 | 483 / 466 |
| 周期 96，第 2189 帧（正常对照） | 200 ms | 483 / 484 | 484 / 484 |

第 2078 帧的宣言打断了尚未完成的调色板更新。此前快照失败导致双方逐帧等待输入，修复后宣言期间仍可预测和回滚。表中是指定输入的复现样本，不能据此推算公网回滚频率。
