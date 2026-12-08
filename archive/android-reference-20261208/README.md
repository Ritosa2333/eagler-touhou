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
| [th08 Android 1.1.0](https://github.com/MinadukiTouka/th08/blob/54a1923833210dc0912c1ae4e0fe6d8deb633eb4/crates/th08-render/src/gfx.rs#L977) | 默认开启 AutoVsync，可切换 AutoNoVsync，并请求 60 Hz。窗口沿 get_default_config 配置。值为 2 的显式延迟提示位于 headless 分支，不能据此判断手机窗口队列。 | 产品分支、离屏测试与上游窗口分开核对。 |
| [th01 Android 公开源码](https://github.com/MinadukiTouka/th01/blob/e991ca0ec6faeca2434f090f9af3a540a37e7062/th01-port/android-host/AndroidMain.cpp#L140) | SDL2 创建渲染器时请求 SDL_RENDERER_PRESENTVSYNC。 | PC-98 的逻辑等待与屏幕同步分别核对。 |
| [th07 Android 发布标签](https://github.com/MinadukiTouka/th07/blob/eaacdbd866f59f6bb33b27039c414aebf8dd4bda/src/graphics/Gles.cpp#L196) | SDL3 先请求自适应同步 -1，失败后请求普通同步 1；均失败则记录错误并继续。另有 60 帧软件等待。 | 自适应同步也属于同步请求，失败时另查实际间隔。 |
| [th10 Android 1.1.0](https://github.com/MinadukiTouka/th10/blob/ae9219facd055491265e120f70844e67033004d4/portable/sdl/Renderer.cpp#L62) | SDL2、GLES3 请求交换间隔 1，并请求 60 Hz 显示模式。初始 Android 导入与 1.0.2 同样请求 1。 | 1.1.0 将顶点改为整帧一次上传，作者报告特效场景提交耗时改善，同步设置未变。 |
| [th06 Android b6](https://github.com/cardanawandra/th06/blob/22a3978fb76b1776cca28a65d2fb6210ca1a0876/src/graphics/WebGL.cpp#L180) | SDL2，GLES 路径显式请求交换间隔 1。默认 master 属于 Windows 联机开发，Android 发布版另有标签。 | 从发布标签追踪设备路径，避免把其他分支当成 Android 实现。 |
| [th06-sdl2](https://github.com/CNTianQi233/th06-sdl2/blob/01642ba2690a6ab559e29268f5e1c1ed322e9e82/src/GameWindow.cpp#L51) | Android 请求交换间隔 1，另有限幅的软件等待预算。 | 等待误差限幅，防止长期积累及恢复后连续赶帧。 |
| [osu-framework](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework.Android/AndroidGameHost.cs#L40) | Android 默认单线程执行。Limit2x 绘制上限是显示频率两倍，等待误差跨帧补偿。Android 交换前写入当前时间。只有同步模式等待 Choreographer。 | 分别实验误差补偿、倍频绘制、当前呈现时间，核对各项贡献。 |

| [DDNet](https://github.com/ddnet/ddnet/blob/abddbb12767582a00ac96fa927ff2f87524d7fc4/src/engine/shared/config_variables.h#L432) | SDL2，默认 gfx_vsync=0，更新与绘制限制默认均为 0。非 Web 的初始化与运行时切换沿 SDL 设置交换间隔。 | 固定截止时间分别管理更新、绘制，网络输入可提前唤醒。默认不主动限频会增加负载。 |
| [Dolphin](https://github.com/dolphin-emu/dolphin/blob/d15875a37476671217867c7f794ce903d1993493/Source/Core/Core/Config/GraphicsSettings.cpp#L16) | 默认 VSync=false，OGL 将生效状态交给 EGL 交换间隔。Android 文案认为大多数设备不需要额外开启该选项。 | 应用侧请求与系统合成分开核对，默认关闭不能证明每台设备都无阻塞。 |
| [Azahar](https://github.com/azahar-emu/azahar/blob/1de79fa088ea986ee61227d4168fa8af777b7302/src/common/settings.h#L578) | Android 默认关闭 VSync，原生 GLES 入口显式传 0。OpenGL mailbox 等待新画面并取得最新待呈现帧。 | 模拟与呈现交接属于模拟器职责，不能据此推定本项目需要新增呈现线程。 |
| [Xash3D FWGS](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/engine/platform/sdl3/vid_sdl3.c#L434) | 引擎默认 gl_vsync=1，设置 0 后由 SDL 关闭交换同步。Android 构建使用 SDL 2.32.8，仓库另有 SDL3 后端。 | fps_max 默认 72；短睡后回到外循环处理事件，以实际经过时间推进宿主。 |
| [PPSSPP](https://github.com/hrydgard/ppsspp/blob/5371a0106a9325aa05975156279134270696fc98/android/jni/AndroidEGLGraphicsContext.cpp#L203) | 默认 VSync=true。Android EGL 配置的最小间隔为 0 时，开放 IMMEDIATE 及关闭同步。仅支持 FIFO 时使用 FIFO。 | 能力检测后选择实际支持的呈现方式；其自动开启同步的行为不符合本项目现有约定。 |
| [Flycast](https://github.com/flyinghead/flycast/blob/a6d31a465173d3b787ad806bd44ffa8a05aa0847/core/wsi/egl.cpp#L213) | 默认 VSync=true，可关闭，EGL 路径关闭时传 0；开启时按刷新率及游戏间隔设置。 | 可用开关与跨设备流畅度分别验证，不能把关闭选项当作无卡顿证据。 |
| [RSDKv5](https://github.com/RSDKModding/RSDKv5-Decompilation/blob/191d7aea6c262d891244172a8609ac69fbfd7571/RSDKv5/RSDK/Graphics/EGL/EGLRenderDevice.cpp#L181) | Android EGL 采用 Swappy 固定 60 帧，关闭自动周期。 | 已有游戏采用官方调度库；该源码未显式设置交换间隔 0，不归入非同步样本。 |

osu 官方 Android 包在先前同机记录中的配置和运行日志确认为 SingleThread、Limit2x。桌面版的输入、更新、绘制、音频线程组织不能直接当作 Android 的实际执行方式。其 CPU 三缓冲交接最新绘制状态，与 Android 显示缓冲队列是两层。OpenGL 的 WaitUntilNextFrameReady 为空，Android 路径也没有桌面同步交换后的 glFinish。

MinadukiTouka 四作的公开源码均默认请求同步。th08 的 1.0.0 与 1.1.0 已分别核对；th10 的 1.0.1a 没有同名公开标签，旧视频安装包不作运行结论。th08 的 AutoNoVsync 在不支持即时模式时还可能选择 Mailbox 或 Fifo。[模式定义](https://docs.rs/wgpu/latest/wgpu/enum.PresentMode.html) | [th10 上传改动与作者测量](https://github.com/MinadukiTouka/th10/blob/1b55c83a9a9baafe376f2aa2c035269ff699b395/README.md)

本轮实验沿用当前原生线程组织，未引入第三方 SDK，也未更改 Web 或游戏规则。候选的 CPU 用量、逻辑速度、真实显示间隔独立验收。

osu 的 [iOS 窗口](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework.iOS/IOSWindow.cs#L53)通过 SDL 动画回调把主循环交给 CADisplayLink。显示回调由平台窗口接入，共用游戏与时钟组件继续复用。

[wgpu 表面配置](https://docs.rs/wgpu/latest/wgpu/type.SurfaceConfiguration.html) | [EGL 合成与呈现时间](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_get_frame_timestamps.txt)


### Xash3D 的非同步主循环

[Android 入口](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/android/app/src/main/java/su/xash/engine/XashActivity.java#L101)继承 SDLActivity。[构建脚本](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/scripts/configure-ninja.py#L66)固定 SDL 2.32.8；默认同步值来自[引擎配置](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/engine/client/dll_int/ref_common.c#L35)，不能用仓库里的 SDL3 后端代表 Android 发布路径。

每次[外循环](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/engine/common/host_state.c#L151)先处理 SDL 事件，再检查游戏帧是否到期。未到期时短睡或重试，返回外循环继续处理事件；到期后才运行输入、客户端、服务端和绘制。`sleeptime=1` 的源码实际请求约 100 微秒短睡，按真正经过时间扣减预算。预算耗尽后继续检查时钟。这条 GL 呈现路径直接调用 SDL_GL_SwapWindow，不查询合成期限。[时间过滤与预算](https://github.com/FWGS/xash3d-fwgs/blob/12203a90b8e913bc354cb4785c4c87af8f4b5f8f/engine/common/host.c#L543)

Host_FilterTime 将实际经过时间写入 host.frametime，并有限幅，属于可变时间步。录像播放、录制另取录像帧率。该结构不保证固定 60 次逻辑推进或每个屏幕刷新都收到新帧。可借鉴平台等待封装与等待期间持续处理事件；东方仍沿固定逻辑、录像和联机契约验证。短睡与轮询的 CPU 代价、实际扫描稳定性和触控延迟尚未在本机运行 Xash3D 核对。


## 应用同步与路线选择

扩展核对八个跨平台工程后，DDNet、Dolphin、Azahar 均有默认关闭应用侧同步的源码，osu 的 Limit2x 也关闭同步。Xash3D、PPSSPP、Flycast 提供可选路径，RSDKv5 使用 Swappy。这是源码样本，不作行业占比或跨设备流畅度统计。Azahar 的 [默认值变更](https://github.com/azahar-emu/azahar/pull/1456)明确以降低输入延迟为动机，不能代替本项目的输入实测。

[Android 合成器](https://source.android.com/docs/core/graphics/surfaceflinger-windowmanager)仍按显示刷新接收画面。应用请求交换间隔 0 不会关闭系统合成节拍，SDK 或软件时钟负责何时提交。EGL 最小交换间隔可能限制请求，SDL 读回也可能只是缓存值。核对实际显示时间，并将输入响应、CPU 工作、GPU 完成、显示队列分别测量。

当前正式策略不变。优先消除已证实的 GPU 缓冲争用，沿现有固定 60 Hz 逻辑与预测绘制复验。th07 最新期限候选仍使用连续缓冲追加，更新中位数约 5.23 ms；60 Hz 工作 P99 约 16.26 ms，不能用调度参数弥补 90 Hz 的 11.11 ms 预算。已有每批替换存储的独立对照显著减少等待，见[缓冲实验](../android-pacing-20261207/README.md#顶点缓冲等待)。th10 已使用每批替换，不能重复套用该结论。

非同步基线可沿 osu 式有上限的倍频绘制，代价是额外 CPU/GPU 工作与功耗；当前 th10 的倍频结果未稳定复现，尚不作为正式默认。合成期限候选的固定 95% 工作预留维持实验范围，60 Hz 与 90 Hz 分别验收。显示协调交给 Android 宿主，等待责任只由一个实现承担，作品与 Web 不接入新的平台分支。th07 候选目前在 SDL 事件分发后进入期限等待，等待期间到达的触控可能到下一轮才分发；正式接入还需核对等待、事件处理、输入采样的先后顺序。[SDL 回调顺序](https://github.com/libsdl-org/SDL/blob/f87239e71e42da91ca317a12eefb82cfbf3393eb/src/main/SDL_main_callbacks.c#L121)

若重新评估同步呈现，纯 SDL 交换间隔 1 是代码最少且本机长段显示最稳的对照，涉及现有禁同步约定，改变默认前另行决定。[实机数据](../android-pacing-20261207/README.md#th10-模式实机对照)中的软件代理量不能证明 VSync 不增加输入延迟。Swappy 有官方维护及已有游戏调用方，但本项目的自动与固定模式均存在设备验收余项，成熟库身份不代替实测结果。[官方运行模式](https://developer.android.com/games/sdk/frame-pacing/)

## 复算

解压 [设备记录](device-records.zip) 到 `records`，先核对内部 `manifest.json` 的 SHA256，再执行：

```text
python analyze.py records --repo <本仓库>
python analyze-system.py records/baseline-off-60-system
python verify-replay.py records/candidate-final/full-extra/frames.csv --repo <本仓库>
```

[构建身份](builds.json) | [来源身份](sources.json) | [正常入口与完整回放](runtime-validation.json) | [APK 架构与页对齐](package-check.json)。各版补丁属于实验代码，保留对应源码与 APK 身份用于复现。交付候选默认选择期限与预测绘制，包含表面时间戳恢复重试，诊断收集上限为 300 秒。未开启诊断时不创建采集器。原始帧数据与归档脚本用于复算，APK、游戏资源与第三方源码不加入归档。

## th07 同源对照

同一 APK 保持交换间隔 0 与预测绘制，60 Hz 的 A/B/B/A 中软件节拍两轮各 55 次长间隔，期限候选为 13、7 次。90 Hz 这对短测为 130、135 次。共同逻辑游标的分数、随机状态与玩家坐标一致，三次后台恢复通过。[构建、范围与原始记录](th07/README.md)
