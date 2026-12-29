# Android 60 帧节拍实验

th10 经现有 Flutter 启动器进入普通游戏。实现两条可回退的调度候选，另附相同诊断的基线。三包均强制游戏限制 60 帧，交换间隔为 0，触控与渲染后端相同。Android 11 的两轮实测尚未证明候选稳定改善，正式调度不替换。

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

实机发现 SDL 3.4.12 的 Android 后端没有接入通用 `GL_GetEGLSurface` 回调。采集改从 `eglGetCurrentSurface(EGL_DRAW)` 取得实际绘制表面，交换间隔核验沿 SDL 的 Android 窗口属性取得表面。实测确认最小交换间隔与请求值均为 0，三个时间戳字段均可查询。待返回队列按有界轮询处理，避免一帧迟返阻塞后续帧。

启用既有 `--frame-times` 时，Android 额外写出 `.present.csv`。每次交换记录 EGL 帧号、关卡、逻辑游标、CPU 交换起止、GPU 完成、合成锁存和显示扫描开始时间。CPU 与 EGL 使用同一单调时钟，交换调用耗时与真实显示间隔分开统计。[EGL 扩展定义](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_get_frame_timestamps.txt)

采集上限为启动后 120 秒或 30,000 次交换。数据归后台写入任务所有，正常退出也会写出。实验包自动启用，输出位于 App 的外部专属 `diagnostics` 目录，具体路径记录到 `NativeGame` 日志。需要正常返回启动器，强制终止或崩溃可能丢失尚未写出的数据。

驱动支持按字段查询，未返回为 -2，无效为 -1，查询失败另有状态。缺数据不算流畅。显示时间对应扫描开始，不能提供逐像素发光或触摸到光子的延迟；异步队列中未显示的帧也可能无效。查询本身有诊断开销，三包使用相同采集，最终仍需关闭诊断复验。

用 `python present-report.py TRACE --target-fps 60` 分析有序记录。只统计相邻、有效、同关卡的实战样本，暂停、加载、关卡变化和未知值会断开区间。输出间隔 P50/P95/P99、最长间隔、超限位置及相同逻辑游标对数。相同游标不等于相同像素；没有有效显示间隔时退出码为 2。

## 复现与验收

[baseline.patch](baseline.patch) | [deadline.patch](deadline.patch) | [display-callbacks.patch](display-callbacks.patch)

三份补丁以本目录所属提交的正式源码为基线，分别应用，构建前用 `git apply --check` 核对。Android 构建入口与依赖见[宿主说明](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/common/android/README.md)。APK 身份、各库哈希及构建结果见[制品清单](apk-manifest.json)。

离线检查直接调用实际代码。[cadence-probe.cpp](cadence-probe.cpp) 包含 `FrameCadence.hpp`；[pacer-probe.cpp](pacer-probe.cpp) 包含 `SdlPresentationPacer.hpp`，分别在正式源码与 deadline 补丁下编译，并检查长停顿后跳过过期期限及刷新率变化。[trace-probe.cpp](trace-probe.cpp) 用假 EGL/SDL 检查生产采集器的帧号 0、数据归属、空回调、停止采集、扩展缺失和查询失败。编译使用 C++17、仓库公共头与同版 SDL 头；trace 探针还需 NDK 的 EGL/KHR 头与线程支持。假时钟和假 EGL 结果属于接口检查。

[present-reference.csv](present-reference.csv) 是独立的有序时间戳参考，预期三个有效间隔，最大 33.333334 ms，一次超限；[present-unavailable.csv](present-unavailable.csv) 预期没有显示证据。[present-report.py](present-report.py) 的结果见离线验证记录。

## Android 11 实测

TYH212U arm64，屏幕支持 60/90 Hz。从启动器正常进入游戏，不输入玩法动作，由原有标题循环播放 `demo/demo1.rpy`。首轮各采集 120 秒，修正采集队列后各复测 65 秒。对照统一取第四关游标 300～2400，避开标题、加载和采样后的界面操作。两轮中 A、B 各有 2,101 个游标与对应基线的分数、随机状态和玩家位置完全一致。

解压原始采样后，用 `python present-report.py CASE/present.csv --stage 4 --first-frame 300 --last-frame 2400` 复算显示统计。第二轮目录名带 `-v3`。

| 第二轮 | 实际屏幕 Hz | 绘制回调工作 P99 ms | 有效显示间隔 P99 ms | 大于 20.83 ms 的已知间隔 | 查询或时钟错误 |
| --- | --- | --- | --- | --- | --- |
| baseline | 60 | 10.70 | 33.32 | 29 / 1,981 | 60 |
| deadline | 60 | 10.97 | 33.30 | 23 / 2,026 | 37 |
| display-callbacks | 90 | 10.86 | 22.38 | 982 / 1,971 | 65 |

第一轮基线与 A 的已知长间隔分别为 18、22 次，第二轮为 29、23 次，不能据此确定 A 有稳定收益。B 出现大量约 11/22 ms 的显示间隔，90/60 的配比与 RMX5080 的 120/60 不同。选定区间六次绘制回调的主线程工作最长 13.31 ms，实际显示仍有约 33 ms 的间隔。单改 CPU 等待器尚不足以解决此场景。

驱动部分帧的显示时间持续待返回，随后历史过期并报 `EGL_BAD_ACCESS`，统计明确排除这些未知区间。表中的长间隔是已知相邻记录内的计数，不能当作完整丢帧率，也不能用两轮的次数变化衡量采集修正收益。显示队列与合成节拍是下一步定位方向，当前证据没有确认 RMX5080 的根因。

六次运行均正常退出。正式设置包另验一次前后台恢复和连续两次启动退出，未自动开启采集。前后台验证与连续性能采样分开，跨恢复的显示间隔不计入本表。设备热状态均为 0。完整用户录像、实际触控延迟、功耗和 RMX5080 仍待验，当前数据不作为联机验收。

[分项统计与限制](device-results.json) | [原始采样](device-records.zip)
