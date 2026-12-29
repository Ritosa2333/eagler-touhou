# th075-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th075-mp/ADAPTATION.md)中的构建范围、操作和结果。

## 分项证据

REPLAY-01、REPLAY-02、REPLAY-03、REPLAY-05、REPLAY-06、REPLAY-07（待验证） multiplayer：[共享回放验收](../shared-competition-20261204/README.md)

## 运行验收记录

### 中途观战 | Relay 回归

MP-06、MP-07、MP-09：[本地 Relay 测试](../../services/relay/tests/test-th075-spectator-history-relay.mjs) 验证开局前登记的观众先后接入后，等待中的观众和中途入场的观众仍收到完整的时序、连续输入和结束标记。浏览器时间轴验收见[多人开发指南](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th075-mp/docs/DEVELOPMENT.md)。

MP-07：[原生浏览器测试](../../ports/th075-mp/web/tests/multiplayer/confirmed-spectator.mjs) 将首局、回合与后续对局的播放状态交给启动器的共享解析器校验。时间轴节点编号从 1 开始，首局起点仍为第 0 帧；[共享加载回归](../../launcher/tests/react-main/gameplay-network.test.mjs) 验证这份原生状态能撤下旁观加载遮罩。

### 2026-10-20 生产语言路径准入

LANG-03：MP shell 同步接收 Base replay.dat 汉化变体的确定路径，configure
准入与越界拒绝由 `test-th075-language-configure.mjs` 检查。浏览器更新流程和本轮部署针对普通版。

### 2026-10-20 汉化资源版本选择

同步普通版 LanguagePatches 的 Base／Patched replay.dat 变体校验，保持严格
CRC 与尺寸检查；未改多人规则。本轮部署和原生场景验收针对普通版，MP 待独立构建验证。



TOUCH-09、AUDIO-07 的组件与接线结果见[全作核对记录](../shared-input-audio-20261030/README.md)。按作品、模式读取检查范围及实际 Runtime 结果。
