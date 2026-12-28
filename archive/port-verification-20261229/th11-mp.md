# th11-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th11-mp/ADAPTATION.md)中的构建范围、操作和结果。

继承的普通版练习页面复用公共 `PracticeNavigation.hpp`：上下选行、左右直接调整，Shift 加大数值步长；鼠标拖动、文本编辑与弹出列表保留控件输入所有权，确认键由练习开始流程处理。真实 ImGui 导航回归登记在 `common/tests/thprac-navigation-test.cpp`。正式多人构建维持 THPrac 关闭，练习入口由普通版提供。

### 2026-10-24 | 高刷源码接收与独立联机时钟

MP 在完整原生事务之间生成高刷画面，独立 SimulationCadence 保持网络前进规则。完整世界对照通过 43 组场景、1,335,299 项检查；真实 WebRTC 双端使用不同显示限制，确认状态与实际输入 Replay 一致。MP 完整构建、三种宿主配置编译、六组呈现／时钟 CPU 契约及 31 项位移和打包隔离回归通过。来源、模式所有者与复现入口见[验收记录](https://github.com/Ritosa2333/eagler-touhou/blob/f321e7dbfc40874b7f9ebc4cc7d438480c6b4b4e/archive/th11-mp-display-high-refresh-20261024/2026-10-24-display-high-refresh.md)。


## 运行验收记录

2026-11-23 multiplayer：右侧 HUD 面板在高刷呈现下的中段滑动已修复。面板三段合成使用独立时钟，作者位移只生效一次，全部显示权重下保持在原始落点，普通精灵外推不受影响，见[静止合成记录](https://github.com/Ritosa2333/eagler-touhou/blob/f321e7dbfc40874b7f9ebc4cc7d438480c6b4b4e/archive/th11-mp-hud-panel-static-composition-20261123/2026-11-23-hud-panel-static-composition.md)。

2026-10-28 multiplayer：高刷使用当前帧外推，最多向前一个逻辑帧；原始逻辑与回放沿用 60 Hz 更新。构建、原生检查和 Presentation Lab 的验证范围见[外推记录](../motion-extrapolation-153-20261028/README.md)。

2026-10-25 multiplayer：共同菜单、局末本地结算、旁观原生保存与三人挑战恢复通过，见[多人生命周期记录](../multiplayer-lifecycle-20261025/multiplayer-lifecycle-20261025.md)。

2026-10-19 multiplayer：修复符卡结算显示 `999.99s`，改用同步逻辑帧并沿用原有时间编码；测试与发布身份见[符卡计时记录](../th11-spell-time-20261019/th11-spell-time-20261019.md)。



2026-10-18 的 Web 桌面协议、输入、文件持久化与多人房间验证见[逐作运行记录](../desktop-20261018/desktop-20261018.md)。分项结果与原始报告哈希见同页机器记录。

TOUCH-09、AUDIO-07 的组件与接线结果见[全作核对记录](../shared-input-audio-20261030/README.md)。按作品、模式读取检查范围及实际 Runtime 结果。
