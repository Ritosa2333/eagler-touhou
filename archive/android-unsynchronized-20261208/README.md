# Android 非同步实验归档

Android 默认改用同步交换，本目录及下列实验暂停。Windows 继续关闭同步，Web 沿浏览器呈现。当前策略见[呈现约定](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/docs/adaptation/presentation.md#原生画面提交)。

| 记录 | 保存内容 |
| --- | --- |
| [最初显示链路调研](../android-presentation-20261205/README.md) | Android 合成与缓冲队列来源 |
| [高刷与资源提交](../android-high-refresh-20261206/README.md) | 实际刷新率与批量上传对照 |
| [Swappy 与同步对照](../android-pacing-20261207/README.md) | SDK、同步交换、输入代理量和 th07 缓冲对照 |
| [软件节拍](../android-cadence-20261207/README.md) | 相对与绝对等待、重复提交及原始轨迹 |
| [显示期限与外部实现](../android-reference-20261208/README.md) | EGL 期限、60/90 Hz 同输入采样与实现来源 |
| [th07 显示期限](../android-reference-20261208/th07/README.md) | 同包 60/90 Hz 对照、状态和恢复检查 |
| [th07 短等待](th07-shortwait/results.json) | 本次最后一组同包对照及原始设备记录 |

th07 短等待使用同一 APK、同一四面演示、60 Hz 屏幕与 60 帧目标。约 20 秒有效段中，长显示间隔从基线 33/1166 增到 56/1142，P99 均约 33.33 ms；CPU 单核占用从 0.777 增到 0.992。该方案停止，完整状态与逻辑速度检查未完成，中断的 trace 不计入结果。原始记录见 [ZIP](th07-shortwait/device-records.zip)，实验源码见[补丁](th07-shortwait/shortwait.patch)。

正式源码移除 Swappy 调度器、依赖、许可打包与构建开关。[恢复补丁](retire-swappy.patch)记录移除前的完整接线，覆盖停用时的源码变动，已核对可在临时检出中逆向应用，用于以后复现实验。实验 APK 不作为当前运行包。缓冲上传修复、触控及显示间隔浮层继续使用，浮层验证见[记录](../android-display-hud-20261208/README.md)。

[Windows 低延迟调研与验收口径](windows-latency.md) | [默认同步包验证](verification.json)

## 默认同步包复验

TYH212U Android 11、arm64，正常速度 Extra 录像通过共享启动器启动，并仅覆盖本次会话为横屏、60 Hz。约 40 秒有效采样中，2,490 个显示间隔的 P99 为 16.71 ms，最大 17.76 ms，零长间隔。4,998 个有效游标与旧参考的关卡帧、分数及随机状态一致，后台返回与正常退出通过。

同包完整 Extra 显式全速验算使用交换间隔 0，164.71 秒生成 39,114 行记录，39,111 个有效游标与旧参考一致，末分 864641590，正常退出。全速模式沿既有诊断入口选择，不改变正常游玩的默认同步策略。提前退出录像也写出帧时，便于分段采样。

APK 已核对未打包 Swappy 资源及动态符号。Windows 本次构建遇到本机编译器前端加载失败，完整新二进制及锁 60 输入延迟另验。上述短段显示结果不代表物理触控延迟或所有设备表现。[构建身份与核对范围](verification.json) | [原始设备记录](device-records.zip)
