# th08-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th08-mp/ADAPTATION.md)中的构建范围、操作和结果。

## 运行验收记录

2026-10-28 multiplayer：高刷使用当前帧外推，最多向前一个逻辑帧；原始逻辑与回放沿用 60 Hz 更新。构建、原生检查和 Presentation Lab 的验证范围见[外推记录](../motion-extrapolation-153-20261028/README.md)。

2026-10-28 multiplayer：#137 永夜返按有效队员状态推进；挑战模式蓬莱之药自动解除完成。原始 ECL 双人／三人 12 组与全部机体的解除检查通过。构建与验证范围见[修复验证记录](../th06-th08-multiplayer-bugs-20261028/README.md)。

2026-10-25 multiplayer：共同菜单、局末本地结算、旁观原生保存与三人挑战恢复通过，见[多人生命周期记录](../multiplayer-lifecycle-20261025/multiplayer-lifecycle-20261025.md)。

2026-10-19 multiplayer：修复未携带正式开局合同的标题预加载初始化，旧版复现及新版 mode 0/1 双实例检查见[房间开局修复记录](../room-start-20261019/room-start-20261019.md)。



2026-10-18 的 Web 桌面协议、输入、文件持久化与多人房间验证见[逐作运行记录](../desktop-20261018/desktop-20261018.md)。分项结果与原始报告哈希见同页机器记录。

TOUCH-09、AUDIO-07 的组件与接线结果见[全作核对记录](../shared-input-audio-20261030/README.md)。按作品、模式读取检查范围及实际 Runtime 结果。
