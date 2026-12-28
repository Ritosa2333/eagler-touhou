# th10-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th10-mp/ADAPTATION.md)中的构建范围、操作和结果。

继承的普通版练习页面复用公共 `PracticeNavigation.hpp`：上下选行、左右直接调整，Shift 加大数值步长；鼠标拖动、文本编辑与弹出列表保留控件输入所有权，确认键由练习开始流程处理。真实 ImGui 导航回归登记在 `common/tests/thprac-navigation-test.cpp`。正式多人构建维持 THPrac 关闭，练习入口由普通版提供。

## 运行验收记录

2026-10-28 multiplayer：高刷使用当前帧外推，最多向前一个逻辑帧；原始逻辑与回放沿用 60 Hz 更新。构建、原生检查和 Presentation Lab 的验证范围见[外推记录](../motion-extrapolation-153-20261028/README.md)。

WASI32 的多人规则兼容检查使用内存通道运行原生 NetplayRuntime、公共协议和输入核心，覆盖双人、三人录像准入。入口为 `portable/check-multiplayer-rules.mjs --suite multiplayer-rules-compatibility`。

给命回滚检查使用真实席位按键边沿，覆盖第五次低速按下迟到七帧后的重新演算。恢复同时核对给命进度、双方生命、幽灵状态和输入归属，见 `portable/check-multiplayer-rules.mjs --suite cooperative-rollback`。

2026-10-25 multiplayer：共同菜单、局末本地结算、旁观原生保存与三人挑战恢复通过，见[多人生命周期记录](../multiplayer-lifecycle-20261025/multiplayer-lifecycle-20261025.md)。



2026-10-18 的 Web 桌面协议、输入、文件持久化与多人房间验证见[逐作运行记录](../desktop-20261018/desktop-20261018.md)。分项结果与原始报告哈希见同页机器记录。

### 神德练习延迟 | PRACTICE-08、PRACTICE-05

菜单使用与普通版相同的四难度范围和默认值，同难度重开保留设置，Extra 返回普通难度时恢复对应默认值。菜单调整与录像解码分别处理，历史录像的 160 和缺省 -1 保留录制含义。`portable/check-th10-thprac.cpp` 覆盖难度切换、范围、零值和录像参数往返。

TOUCH-09、AUDIO-07 的组件与接线结果见[全作核对记录](../shared-input-audio-20261030/README.md)。按作品、模式读取检查范围及实际 Runtime 结果。
