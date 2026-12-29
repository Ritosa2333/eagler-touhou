# TH14 多人延迟输入验证

构建：`1.00b-thp-6dcfcbf24628`。Chromium 客户端通过 WebRTC 联机，本机 Relay 提供大厅和信令。两人房对一名客机、三人房对两名客机的出站游戏数据加入延迟。结果按双方或三方都已确认的帧比较，核对玩家位置、资源、自机弹、敌机、敌弹、激光、道具及随机数状态。

| 房间 | 注入延迟 | 一致的确认帧 | 各端回滚次数 |
| --- | ---: | ---: | --- |
| [双人回滚](th14-rollback-2p.json) | 90–114 ms | 1,802 | 279 / 303 |
| [三人回滚](th14-rollback-3p.json) | 110–134 ms | 2,356 | 781 / 771 / 754 |
| [双人手动延迟](th14-manual-delay-2p.json) | 70–94 ms | 623 | 0 / 0 |

双人和三人回滚都覆盖第一关有敌方弹幕的帧。双人回滚局额外验证了中途加入的观战和从磁盘打开的录像，两条路径均与玩家的第 500 帧一致。

快进至上游 `6e28c016b` 后，重新组装 `1.00b-thp-c9cfc498fcdc` 并用相同延迟复测：[双人](upstream-6e28c016b-2p.json)比对 1,815 帧，[三人](upstream-6e28c016b-3p.json)比对 2,350 帧，[手动延迟](upstream-6e28c016b-manual-2p.json)比对 605 帧，全部一致。双人观战和录像依然重现第 500 帧。

复现命令见 [TH14 适配文档](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/docs/adaptation/th14.md)。
