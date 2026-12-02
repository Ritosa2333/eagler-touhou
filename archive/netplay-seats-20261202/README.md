# 1P、2P 与跨网建连 | 2026-12-02

测试对应 [#344](https://github.com/Ritosa2333/eagler-touhou/issues/344)。公共传输由低席位创建数据通道并发送 offer。实验用 Windows Chromium 和外网 Linux aiortc 模拟两端，通过 SSH 交换 SDP，控制消息与输入包走实际 WebRTC 数据通道。每组按 Windows、Linux、Linux、Windows、Windows、Linux 的顺序轮流发起。

| 条件 | Windows 发起 | Linux 发起 |
| --- | --- | --- |
| STUN 直连 | 0/3 | 0/3 |
| Windows 强制 TURN | 0/3 | 3/3 |

直连时 Windows 只收集到 host 候选，Linux 收集到 host 和 srflx。交换 SDP 后至多等待 15 秒。TURN 对照使用当时 Relay 下发的短期凭据，等待时间为 30 秒。每次成功均收到了可靠控制回显和全部 20 个无重传输入回显。Windows 发起的三轮虽然都选中了 relay/host 候选对，数据通道仍未打开。

样本只有一对网络，两端实现也不同。席位、ICE 角色、具体 NAT 类型对结果各自贡献多少，还需要同版本浏览器在多组网络中复测。耗时包含候选收集和信令交换。[逐轮观测](results.json)
