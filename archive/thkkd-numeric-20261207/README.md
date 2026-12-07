# 核心数值逐位验收

本记录针对 `ports/thkkd` 与 `ports/thkkd-mp` 的游戏核心。参照为原版及 rep 系统 1.5 的 CRT/x87 指令，在 Intel64 Family 6 Model 170 Stepping 4 上执行；rep EXE SHA-256 为 `ca568f1974946671dbba5a5be100a294d853d483dd0a05dccbea079930f00d6d`。渲染、音视频和资源转换不属于本次数值恢复范围。

## 实现

79 号弹幕在 y 等于 456 时销毁；81、86 号保留严格大于。`GameMath` 接口保持原样。整数数值层继续负责基本运算、开方和格式转换；软件 x87 内核补齐 FPATAN 以及大角度 FSIN/FCOS，常规 `sin/cos` 使用原 CRT SSE2 查表路径。实现的依赖身份以各端口 `third_party/x87-source.json` 为准。

原近似 atan2 在 `y=c069e5fbec042da8`、`x=40709b2fd1af407c` 的具体反例中产生 `bfe5317a3be52d52`，原程序为 `bfe5317a3be52d53`。软件内核复现内部舍入、象限处理及扩展精度写回；旧 DoubleDouble 和 atan 常量表已移除。大角度分支保留原 CRT 的 FPREM1 除数位型和写回顺序。

## 原程序与跨平台结果

所有比较均为逐位比较，容差为零。以下计数按每个原程序分别执行：

| 范围 | 用例数 | 结果文件 |
| --- | ---: | --- |
| FPATAN、象限、零、极小值、舍入边界及后续偏移运算 | 456,903 | [atan2-result.json](atan2-result.json) |
| 常规 CRT SSE2 sin/cos | 541,206 | [trig-result.json](trig-result.json) |
| 全有限 binary64 指数区间的 sin/cos | 299,982 | [full-trig-result.json](full-trig-result.json) |
| 基本算术、开方、binary32 转换、atan2、sin/cos、Omniverse acos | 311,500 | [native-operations-result.json](native-operations-result.json) |

[跨平台结果](numeric-platform-result.json)记录同一批 311,500 个输入在 Windows x64、WASM 和 Android arm64 的输出摘要，存储值、内部有效数和指数/符号完全一致。Android 通过 MuMu Android 15 的 arm64 NativeBridge 实际加载 ARM64 动态库执行，物理 ARM 设备验证尚未进行。

`tests/support/numeric_probe.cpp` 的输入每条为 32 字节小端数据：`uint32 operation`、`uint32 precision`（24/53/64）、`uint64 a`、`uint64 b`、`uint64 offset`。输出为 24 字节：存储位型、64 位有效数、指数低 32 位与符号高 32 位。operation 0 为 atan2，1～4 为加减乘除，5 为开方，6/7 为 binary32 载入/写回，8/9 为 sine/cosine，10 为 Omniverse acos。输入及原始参照轨迹留在本地验证档案中，不随源码分发。

## 游戏与联机

[45 份录像](replay-comparison.json)覆盖 4,289,518 个输入步、8,444 个检查点，活动槽位全部一致。快照 schema 为 `thkkd/core-snapshot/2`，空槽只比较状态，完整原始池摘要另存；缓存包含录像、EXE/Runtime、提取器和规则身份。已报告的 E_MB、E_MC、E_SA、E_SB 边界及 E_RB 空槽检查点均包含在复测中。

固定用例的 [Windows 原生结果](native-60.json)与 [WASM 结果](wasm-60.json)均为 60/60。联机验证包括[十二帧回滚](rollback.json)、[模拟输入回滚](rollback-analog.json)、[录像与定位](multiplayer-replay.json)和[旁观八组合](spectator.json)。多人录像版本为 `0.13`，旧版本原件保留在本地历史目录。

构建、原程序采样和双端比较采用独立副本与独立浏览器。正式 Runtime 不包含数学诊断和重复比对。旧单机分支及其工作树不参与本次构建和验证。

[合作通关样例](cooperative-replays.json)记录六份新生成的 0.13 三人 L/EX 录像；三端字节完全一致。[性能对照](performance.json)采用同一完整 E_MB_1 录像、交替三次的无绘图核心执行，记录各次结果及中位数；构建任务同时运行，耗时存在调度波动。[Android Release](android-release.json)记录同证书升级安装和冷启动结果。

[EX 四倍 CPU 限速对照](logic-cpu4-ex.json)使用同一 EX_RA_1 录像，从输入游标 300 之后采集至 3900；旧版 r21 与新版交替三轮，每版合并 10,800 个逻辑帧，单独计时 `_thkkd_step`。逐轮统计、汇总分位数和窗口前后核心摘要均在记录内。
