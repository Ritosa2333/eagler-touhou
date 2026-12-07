# Android 零交换间隔呈现实测

th10 | TYH212U | Android 11 | arm64 | Mali-G57 | 横屏 2400×1080。新增候选核验交换间隔 0，构建关闭 Swappy。源码基线 `740fe166612333e6ba05c6151591052ecf346273`，实验补丁在构建后从工作树撤回。正式呈现策略未改。

## 显示与负载

正常启动器进入标题演示，选用已有 `demo/demo1.rpy`。短段在开始后约 22～57 秒读取真实扫描时间。逻辑核对第四关游标 300～2400 的 2,101 个状态，比较分数、随机状态和玩家位置。

| 60 Hz，35 秒 | 长间隔 | 显示 P99 / 最大 ms | 平均进程 CPU 核数 |
| --- | --- | --- | --- |
| 软件基线 | 40 | 33.32 / 49.99 | 0.408 |
| 等待误差补偿 | 52 | 33.32 / 50.04 | 未记录 |
| 双倍绘制 | 45 | 33.32 / 49.97 | 0.551 |
| 四倍绘制 | 15 | 16.84 / 33.35 | 0.800 |
| 合成期限，预留 12 ms | 6 | 16.72 / 33.33 | 0.398 |
| 合成期限，预留 15 ms | 1 | 16.73 / 33.32 | 0.405 |
| 期限与每周期预测绘制 | 0 | 16.73 / 16.83 | 0.428 |
| 恢复修正后的候选复测 | 1 | 16.72 / 33.26 | 0.433 |

长间隔阈值为目标周期的 1.25 倍。显示统计使用 SurfaceFlinger 同一快照内相邻有效条目，未知时间戳断开区间。CPU 核数由进程累计 CPU 时间除以实测墙钟时间，未测电池功耗。表中误差补偿与最终候选复测组启用了 EGL 逐帧查询，其余组只记录游戏工作和状态。

双倍绘制另做无游戏内采集的 A/B/B/A，对应长间隔 60、20、51、59 次，不能由单轮改善推定稳定。四倍绘制将 CPU 用量从约 0.408 核增至 0.800 核。期限与预测绘制的短段约 0.428 核。

交付候选 60 Hz 连续采样 180 秒，取得 10,793 个有效显示间隔，P99 16.73 ms，最长 49.97 ms。10 次长间隔中，4 次精确对应连续实战，6 次对应转场，0 次缺少精确状态对应。另一个关闭游戏内采集的 180 秒版本有 9 次长间隔，单独登记，不按选段结果替代整段验收。

整段 9,009 个实战回调的工作 P99 为 11.66 ms，最大 19.19 ms，3 个超过 16.67 ms。最后的固定 15 ms 加预测绘制短测为 0 长间隔，未做同等长段复验，默认仍选预留周期的 95%。

90 Hz 同源短段基线 387 次长间隔，修正迟到调度后的候选 51 次。候选逻辑速度约 60.002 Hz，2,101 个状态匹配。高刷的显示稳定性继续验收。旧的期限等待器会在错过预定开始时间后多等一周期，候选改为立即工作，再回到期限序列。

前一候选的三处实战余项为第三关游标 631 的 20.83 ms 工作、第三关游标 2485 的约 9.12 ms 交换阻塞，以及第二关游标 2553 的 512 KiB 纹理上传与 17.63 ms 工作。前两处没有纹理上传或着色器编译。它们与持续的提交相位问题分开登记，后续分别核对工作、交换和资源准备。

60 Hz 选段的回调到扫描代理量：基线中位数 29.38 ms、P99 39.37 ms。预测绘制候选为 31.47 / 31.54 ms。90 Hz 同源对照为 18.87 / 26.80 ms 与 20.67 / 21.14 ms。代理量覆盖率随 [完整结果](results.json) 登记，每组长间隔最多列 10 个例子，不能代替物理触控到发光测量。

## 原因与方案

系统轨迹使用先前 `d1b34596c0e1e1fa4eed5a14e8bf566582f381c2` 的模式选择构建，运行时选择 off、核验交换间隔 0，Swappy 未初始化。构建身份与补丁来源单独登记，不与新增 SDK 关闭构建混记。

25 秒系统轨迹重建了 1,504 次提交与 1,438 次取得缓冲。67 张排队画面被替换，均无正的实际呈现时间戳。与 EGL 调用序列匹配的时钟对齐残差最大 15.3 微秒。63 个已对应长间隔中，57 张最终显示画面在上次取得缓冲超过 16.67 ms 后才入队。该记录说明提交节奏能造成掉帧，主线程工作达标不能替代显示验收。替换本身也是异步队列正常使用方式，不能逐次当作卡顿。

期限方案先解决提交相位。之后每约 35 秒的一次停顿精确对应一个约 0.02 ms、没有绘制的回调：实际面板约 60.03 Hz，锁 60 帧的路径只随逻辑步绘制。候选复用已有外推，在每个显示周期绘制，逻辑仍按固定 60 Hz 推进，未增加模拟步骤。普通短段约 60.000 Hz，所有参照字段匹配。

Android 宿主通过公开的 `EGL_ANDROID_get_frame_timestamps` 查询下一合成期限，预留一个周期的 95% 做工作。迟到时立即工作，不额外等待一周期。它属于显示节拍协调，交换沿 SDL 保持间隔 0，不设置未来呈现时间，也不增加 SDK、SDL 补丁或工作线程。

Android 11 的 [Surface 实现](https://android.googlesource.com/platform/frameworks/native/+/refs/tags/android-11.0.0_r48/libs/gui/Surface.cpp)要求先开启表面时间戳收集。未开启的两次初始化被校验拦下，不计性能结果。后台恢复时，EGL 句柄未变化仍可能丢失表面时间戳状态，最终候选在查询失败后重新开启并重试一次，再核对期限。没有有效表面则让出等待。调度器与诊断采集器共用 EGL_TIMESTAMPS_ANDROID，采集结束不能关闭调度仍需要的状态。正式接入需要统一其所有权并收拢到 Android 宿主接口，其他平台分别提供时钟能力，游戏层复用现有呈现接口。

## 运行验证

完整 Extra `th10_ud1b2a.rpy` 通过现有启动器进入，全速消费第七关，39,114 行状态匹配既有 Android 参考，末分 864641590，正常退出。外部回放入口独立于普通主循环，不由此次期限等待器限帧。

最终候选也从未注入诊断参数的正式启动器启动，确认默认模式与交换间隔，未开启帧采集。三次后台恢复核对具名任务卡、系统实际前台和同一游戏进程，随后正常退出。恢复后的约 20 秒显示记录随运行结果登记。首次误选最近任务及后续发现时间戳失效的恢复测试均作废，不计通过。界面截图与回放原始状态保存在设备归档中。RMX5080、120 Hz、物理输入延迟与功耗未在本轮验收，联机入口不在这个普通版实验包内。

## 外部参照

核对对象以固定提交登记，原生游戏逻辑与平台呈现分别比较。

| 项目 | Android 默认与队列策略 | 可借鉴的部分 |
| --- | --- | --- |
| [th08-rs](https://github.com/kauri-off/th08-rs/blob/7eb235211e71de8d48906908195bfd66ca75068d/src/settings.rs#L435) | 默认 VSync。wgpu 窗口表面的延迟提示为 1。Android 请求 60 Hz。关闭同步选择 AutoNoVsync，支持不足时可回退 Fifo。 | 固定时钟、屏幕声明和窗口表面配置分别负责。wgpu 的该延迟提示对 OpenGL 后端无效，GLES 不能直接照搬。 |
| [th08 Android 分支](https://github.com/MinadukiTouka/th08/blob/0be1b3f0fd225fa8534a23a8085167b2e8cc2bf1/crates/th08-render/src/gfx.rs#L1004) | 较早的图形实现，表面延迟提示为 2，与上游当前窗口值不同。 | 产品分支与上游分开核对。 |
| [th06 Android b6](https://github.com/cardanawandra/th06/blob/22a3978fb76b1776cca28a65d2fb6210ca1a0876/src/graphics/WebGL.cpp#L180) | SDL2，GLES 路径显式请求交换间隔 1。默认 master 属于 Windows 联机开发，Android 发布版另有标签。 | 从发布标签追踪设备路径，避免把其他分支当成 Android 实现。 |
| [th06-sdl2](https://github.com/CNTianQi233/th06-sdl2/blob/01642ba2690a6ab559e29268f5e1c1ed322e9e82/src/GameWindow.cpp#L51) | Android 请求交换间隔 1，另有限幅的软件等待预算。 | 等待误差限幅，防止长期积累及恢复后连续赶帧。 |
| [osu-framework](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework.Android/AndroidGameHost.cs#L40) | Android 默认单线程执行。Limit2x 绘制上限是显示频率两倍，等待误差跨帧补偿。Android 交换前写入当前时间。只有同步模式等待 Choreographer。 | 分别实验误差补偿、倍频绘制、当前呈现时间，核对各项贡献。 |

osu 官方 Android 包在先前同机记录中的配置和运行日志确认为 SingleThread、Limit2x。桌面版的输入、更新、绘制、音频线程组织不能直接当作 Android 的实际执行方式。其 CPU 三缓冲交接最新绘制状态，与 Android 显示缓冲队列是两层。OpenGL 的 WaitUntilNextFrameReady 为空，Android 路径也没有桌面同步交换后的 glFinish。

本轮实验沿用当前原生线程组织，未引入第三方 SDK，也未更改 Web 或游戏规则。候选的 CPU 用量、逻辑速度、真实显示间隔独立验收。

osu 的 [iOS 窗口](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework.iOS/IOSWindow.cs#L53)通过 SDL 动画回调把主循环交给 CADisplayLink。显示回调由平台窗口接入，共用游戏与时钟组件继续复用。

[wgpu 表面配置](https://docs.rs/wgpu/latest/wgpu/type.SurfaceConfiguration.html) | [EGL 合成与呈现时间](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_get_frame_timestamps.txt)


## 复算

解压 [设备记录](device-records.zip) 到 `records`，先核对内部 `manifest.json` 的 SHA256，再执行：

```text
python analyze.py records --repo <本仓库>
python analyze-system.py records/baseline-off-60-system
python verify-replay.py records/candidate-final/full-extra/frames.csv --repo <本仓库>
```

[构建身份](builds.json) | [来源身份](sources.json) | [正常入口与完整回放](runtime-validation.json) | [APK 架构与页对齐](package-check.json)。各版补丁属于实验代码，保留对应源码与 APK 身份用于复现。交付候选默认选择期限与预测绘制，包含表面时间戳恢复重试，诊断收集上限为 300 秒。未开启诊断时不创建采集器。原始帧数据与归档脚本用于复算，APK、游戏资源与第三方源码不加入归档。
