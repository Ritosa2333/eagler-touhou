# Android 60 帧节拍实验

th10 经现有 Flutter 启动器进入普通游戏。实现两条可回退的调度候选，另附相同诊断的基线。三包均强制游戏限制 60 帧，交换间隔为 0，触控与渲染后端相同。尚无本轮手机实测，不能据此宣布卡顿已修复。

| 包 | 原生回调时钟 | 窗口目标刷新率 |
| --- | --- | --- |
| baseline | 现有唤醒后计时 | 60 Hz |
| deadline | 绝对期限，向游戏交接计划时刻 | 60 Hz |
| display-callbacks | 同 deadline，按实际屏幕刷新率回调 | 当前分辨率最高，上限 240 Hz |

改动只影响普通游戏入口的实验调度。显式 `--replay` 沿原有独立回放循环，不能用它替代两条候选的普通入口验收。启动器的帧率开关在实验包内强制为 60，切换实验需要安装对应包。

## 判断依据

当前路径为宿主等待、生命周期处理、共用 `FrameCadence`、原游戏更新与提交。原更新通过 `Application::step(true)` 强制原计时门限到期；它没有再独立限制一次帧率。60 帧选项关闭高刷插值分支。

理想 60 Hz 的 3,600 次输入全部推进。共用节拍在 15.67 / 17.67 ms 交替的合成输入中只推进 1,800 次：一次回调最多推进一步，过期时间槽被消费。说明它对边界抖动敏感，不代表手机发生了同样的问题。旧实机 60 帧样本的 1,017 对连续实战回调全部推进一步，没有持续减半的证据。

等待器探针直接包含生产头文件，使用相同的假时钟、宿主开销与唤醒误差。旧版 3,600 次 60 Hz 回调推进 3,403 步，候选推进 3,599 步，首次回调没有前次时间。该结果只验证指定输入下的时钟交接，不能代替呈现或流畅度验收。[结果](validation.json)

deadline 不再把每次唤醒误差累加到下一期限，长停顿跳过过期期限，先处理 Android 生命周期，再取本轮计划时刻。display-callbacks 额外区分屏幕刷新与游戏 60 帧门限，动态复查显示模式。代价分别是改变普通入口时钟语义，以及高刷回调的额外 CPU 唤醒；功耗、输入延迟与前后台行为待设备验收。正式源码只加入可选诊断，调度候选留在补丁中。

## 显示采集

启用既有 `--frame-times` 时，Android 额外写出 `.present.csv`。每次交换记录 EGL 帧号、关卡、逻辑游标、CPU 交换起止、GPU 完成、合成锁存和显示扫描开始时间。CPU 与 EGL 使用同一单调时钟，交换调用耗时与真实显示间隔分开统计。[EGL 扩展定义](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_get_frame_timestamps.txt)

采集上限为启动后 120 秒或 30,000 次交换。数据归后台写入任务所有，正常退出也会写出。实验包自动启用，输出位于 App 的外部专属 `diagnostics` 目录，具体路径记录到 `NativeGame` 日志。需要正常返回启动器，强制终止或崩溃可能丢失尚未写出的数据。

驱动支持按字段查询，未返回为 -2，无效为 -1，查询失败另有状态。缺数据不算流畅。显示时间对应扫描开始，不能提供逐像素发光或触摸到光子的延迟；异步队列中未显示的帧也可能无效。查询本身有诊断开销，三包使用相同采集，最终仍需关闭诊断复验。

用 `python present-report.py TRACE --target-fps 60` 分析有序记录。只统计相邻、有效、同关卡的实战样本，暂停、加载、关卡变化和未知值会断开区间。输出间隔 P50/P95/P99、最长间隔、超限位置及相同逻辑游标对数。相同游标不等于相同像素；没有有效显示间隔时退出码为 2。

## 复现与验收

[baseline.patch](baseline.patch) | [deadline.patch](deadline.patch) | [display-callbacks.patch](display-callbacks.patch)

三份补丁以本目录所属提交的正式源码为基线，分别应用，构建前用 `git apply --check` 核对。Android 构建入口与依赖见[宿主说明](../../common/android/README.md)。APK 身份、各库哈希及构建结果见[制品清单](apk-manifest.json)。

离线检查直接调用实际代码。[cadence-probe.cpp](cadence-probe.cpp) 包含 `FrameCadence.hpp`；[pacer-probe.cpp](pacer-probe.cpp) 包含 `SdlPresentationPacer.hpp`，分别在正式源码与 deadline 补丁下编译，并检查长停顿后跳过过期期限及刷新率变化。[trace-probe.cpp](trace-probe.cpp) 用假 EGL/SDL 检查生产采集器的帧号 0、数据归属、空回调、停止采集、扩展缺失和查询失败。编译使用 C++17、仓库公共头与同版 SDL 头；trace 探针还需 NDK 的 EGL/KHR 头与线程支持。假时钟和假 EGL 结果属于接口检查。

[present-reference.csv](present-reference.csv) 是独立的有序时间戳参考，预期三个有效间隔，最大 33.333334 ms，一次超限；[present-unavailable.csv](present-unavailable.csv) 预期没有显示证据。[present-report.py](present-report.py) 的结果见离线验证记录。

下一次设备验收从启动器正常开局，用相同关卡、输入与设置分别运行三包，确认实际显示模式，比较有序显示间隔、逻辑推进、交换等待与主线程工作。覆盖连续特效、触控、thprac、前后台和重复启动，再跑完整录像核对状态。当前 APK 编译和离线探针通过，设备支持、实战改善、功耗和输入延迟均待验。
