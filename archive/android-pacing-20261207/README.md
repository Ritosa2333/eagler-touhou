# Android 60 帧显示调度

th10 普通版经 Flutter 启动器运行，Swappy 2.1.3 实验改善了 Android 11 上的显示间隔。交付候选的第四关游标 300～2400 覆盖全部 2,100 个相邻显示间隔，P99 为 16.74 ms，没有大于 20.83 ms 的间隔。软件基线同段出现 17、27 次已知长间隔。游戏逻辑和 SDL 源码不变，交换间隔为 0。

后续横屏实际游玩反馈：TYH212U 体验更卡，高刷也出现卡顿；RMX5080 当时安装的是用于对照的关闭 Swappy 版本，也反馈更卡。上述录像选段不能替代实际游玩验收，当前候选尚未通过整体流畅度验收。RMX5080 首次自动采样以竖屏启动，不计入横屏对照。

按实际游玩需求另编译上游 ReallyPortable th07 原版作为手感对照，来源为 `some100/th07` 的 `reallyportable` 分支 `ae2b19cb7d08`。游戏、SDL 与 Android 入口源码未改，沿上游显示和触控默认值，包括请求垂直同步；构建选择 arm64、Release 和官方外置资源模式。[构建身份](upstream-th07.json)

## Windows 同源对照

以下候选均基于同一上游，接入 #155 的一帧内预测、颜色和震屏保护，并补齐三处 Windows 录像路径转换及 GLES 上下文选择。[起始构建身份](upstream-th07-windows.json) | [预测与接线补丁](upstream-th07-prediction.patch)

| 候选 | 呈现策略 | 已验证与缺口 |
| --- | --- | --- |
| 上游同步请求 | 请求 -1，失败再请求 1 | 后台启动与退出通过，用户前台输入指标已测，见下表。[启动记录](upstream-th07-windows-evidence.zip) |
| 仅关闭同步 | 间隔 0，沿上游相对睡眠回退至 60 帧 | 读回 0、后台演示与退出通过。用户反馈连 60 帧也不稳。[源码与启动记录](upstream-th07-windows-no-vsync.zip) |
| 固定 60 帧截止时间 | 间隔 0，固定截止时间与 SDL 精确等待 | 用户启动的前台采样末 20 秒，显示间隔均值 16.695 ms、P99 17.993 ms，仍有一次最大 82.789 ms 间隔，不能验收全程稳定。该版固定 60 次呈现，不提供高刷。 |
| 跟随窗口屏幕刷新率 | 间隔 0，软件截止时间按当前显示模式更新，最低及未知时为 60 Hz | 启动读到 165.004 Hz 目标、60 Hz 逻辑和间隔 0，正常退出。前台有效末段平均显示间隔约 6.06 ms，完整游戏与长期稳定性继续验收。 |

关闭 VSync 后，Windows 上游 `CheckVSync` 会设置软件限帧标记，原来的 `Render` 每轮按剩余时长相对睡眠。等待器微样本每种 180 次，相对 `SDL_DelayNS` 平均 17.052 ms，三秒累计偏差 69.384 ms；固定截止时间配 `SDL_DelayPrecise` 平均 16.667 ms，累计偏差 0.011 ms。这是独立等待器测量，不是游戏帧率证明。精确等待可能消耗额外 CPU，操作系统仍可能延迟唤醒。[SDL 等待接口](https://wiki.libsdl.org/SDL3/SDL_DelayPrecise)

前台 60 帧采样使用已安装的 PresentMon 2.5.1，末段同步间隔均为 0，模式为 Hardware Composed Independent Flip。所选末段是否全为实战尚未确认，显示时间也不包含物理屏幕响应。隔离桌面只验启动、画面和退出，使用 dummy 音频及 10% CPU 作业上限，其 FPS 不作性能证据。高刷候选在重新激活、移动屏幕或刷新率变化时重取显示模式，游戏仍按 60 Hz 步进，预测继续生效。[源码、计时样本与系统呈现记录](upstream-th07-windows-cadence.zip)

### 输入延迟实测

PresentMon 2.5.1 记录用户前台键盘操作，顺序为无同步、上游同步请求、无同步复测，每轮累计 30 秒前台时间。选择末 20 秒内已有的有效帧，实际记录覆盖分别为 18.13、18.15、18.17 秒；未补齐服务缓冲中的尾段。数据、打包 DLL 与起始游戏配置相同，人工输入序列与实战边界未做确定性校验。

| 呈现配置 | 有效输入指标数 | 输入到显示 P50 / P95 ms | 提交到显示 P50 ms |
| --- | --- | --- | --- |
| 无同步高刷 | 353 | 8.03 / 10.94 | 3.88 |
| 上游同步请求 | 349 | 27.59 / 30.40 | 23.67 |
| 无同步高刷复测 | 243 | 8.25 / 11.04 | 3.90 |

输入指标的中位数差约 19.6 ms，提交到显示差约 19.8 ms，差异集中在呈现路径。三轮末段 PresentMon 的 DXGI `SyncInterval` 均为 0，模式均为 Hardware Composed Independent Flip。因此，上游请求同步不等于已证明底层开启同步，此对照不能将差额全部归因于 VSync。[本版 SDL 的 EGL 读回接口](https://github.com/libsdl-org/SDL/blob/f87239e71e42da91ca317a12eefb82cfbf3393eb/src/video/SDL_egl.c)返回缓存的请求值，也不足以单独证明底层策略。

输入指标为有限正值的 `AllInputToPhotonLatency`，帧提交和反推的输入时刻均须由游戏拥有的前台样本夹住。零值不作零延迟，最小化的空采样排除。这些是软件可见时间，不含物理输入设备和显示面板延迟，也未验证人物首次响应帧。[PresentMon 指标说明](https://github.com/GameTechDev/PresentMon/blob/v2.5.1/README-ConsoleApplication.md#csv-columns) | [原始输入指标、身份与复算工具](upstream-th07-windows-input-latency.zip)

## 上游 th07 Android 软件节拍实验

在 Windows 预测与截止时间补丁基础上，Android 增量为六个文件 `+82 / -5`；整套功能代码相对上游为十一个文件 `+160 / -30`。Android 接入软件等待，Activity 按支持的显示模式声明目标刷新率，前后台恢复重置节拍，读取 EGL 配置的最小交换间隔。预测和 60 Hz 游戏逻辑继续共用。默认跟随屏幕高刷，实验入口的 `limit60` 布尔参数单独限制到 60 次呈现。

arm64 APK 约 2.13 MiB，外置数据、音乐和字体已传入 TYH212U 并逐项核对 SHA-256。四份原生库均为 arm64，LOAD 段至少 16 KiB 对齐。JDK 21、NDK 28.2 与原有 Gradle Release / CMake RelWithDebInfo 构建通过。手机安装包哈希与交付一致，横屏启动、60/90 Hz 声明和三次前后台恢复通过，进程保持不变。应用交换间隔读回与 EGL 最小间隔均为 0。

流畅度尚未通过。同机匹配输入为 `data/demo/demorpy0.rpy` 的第四关和种子标记，分别在进入演示后采集约 22 秒，再统计末约 20 秒 SurfaceFlinger 显示时间。未对齐具体逻辑游标。

| 90 Hz 第四关演示 | 有效相邻显示间隔 | P99 / 最大 ms | 超过周期 1.25 倍的间隔 |
| --- | --- | --- | --- |
| 上游原版 | 1794 | 11.25 / 22.24 | 4 |
| 无同步软件节拍候选 | 1603 | 22.27 / 33.38 | 191 |

早先候选的一面样本与原版四面样本不作匹配对照。60 帧探索样本 P99 为 33.34 ms，也未通过稳定性验收。本轮不将 Windows 的收益直接推广到 Android；软件截止时间可共用，系统显示队列仍需单独定位。候选还包含预测改动，原版对照不能隔离单个因素，更没有测得物理触控延迟。RMX5080、完整录像、联机和长期功耗待验收。[源码、构建身份、截图与原始显示记录](upstream-th07-android-pacing.zip)

### SDL 与现有游戏参考

截至 2026-12-07，相关报告说明这些链路存在共性问题，但尚不能认定本次实验命中同一个 SDL 缺陷。

| 上游记录 | 状态与适用范围 |
| --- | --- |
| [SDL #14657](https://github.com/libsdl-org/SDL/issues/14657) | 已关闭。报告明确设间隔 0 仍约 60 FPS、恢复后超过 100 FPS。维护者要求在上下文创建后设置一次，可能存在设备差异。 |
| [SDL #14014](https://github.com/libsdl-org/SDL/issues/14014) / [#14642](https://github.com/libsdl-org/SDL/issues/14642) | 已关闭。EGL 默认值与启动、恢复状态不一致。所用 SDL 源码已在创建 EGL 上下文时显式设 0，不能把旧报告直接当成本次根因。 |
| [SDL #10160](https://github.com/libsdl-org/SDL/issues/10160) | 统一帧调度子系统仍为开放提案，讨论固定步、外推、刷新率误差和低延迟等待。 |
| [SDL PR #16903](https://github.com/libsdl-org/SDL/pull/16903) | 2026-12-05 提交，尚未合并。尝试以 Android 原生 Choreographer 驱动 SDLMain 回调，仍有旧 API 和事件唤醒设计待定。 |

核对了实际 Android 路径的两个项目：

| 项目 | 无同步路径与可参考内容 |
| --- | --- |
| osu! / osu-framework `fe47c276c0e9`，SDL3 | [#6682](https://github.com/ppy/osu-framework/pull/6682) 已修正仅桌面显式设置交换间隔的限制。[共用时钟](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Timing/ThrottledFrameClock.cs)累计补偿睡眠误差；[帧率配置](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Platform/GameHost.cs#L1331)支持刷新率的 2/4/8 倍及无上限选项；[Android 交换](https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework.Android/AndroidGameHost.cs#L53)在交换前设置当前呈现时间戳，只有开启同步时才另等显示信号。 |
| DDNet `abddbb127675`，SDL2 | 有正式 [Android 构建入口](https://github.com/ddnet/ddnet/blob/abddbb12767582a00ac96fa927ff2f87524d7fc4/docs/BUILDING-android.md)。[默认配置](https://github.com/ddnet/ddnet/blob/abddbb12767582a00ac96fa927ff2f87524d7fc4/src/engine/shared/config_variables.h#L432)关闭同步，客户端更新与渲染限制默认均为 0，即不主动限频。启用限制时，[主循环](https://github.com/ddnet/ddnet/blob/abddbb12767582a00ac96fa927ff2f87524d7fc4/src/engine/client/client.cpp#L3460)分别维护更新和绘制截止时间，网络可提前唤醒等待。它不是每帧睡一个刷新周期的模型。 |

现有固定截止时间已经补偿累积睡眠漂移。呈现时间戳的单变量结果见下节，队列等待与渲染目标频率继续定位。高于屏幕频率渲染会增加负载，需要结合功耗取舍，当前未采用。游戏 60 Hz 与联机时钟继续独立验收。

### 呈现时间戳对照

沿 osu! Android 路径，在交换前调用 `eglPresentationTimeANDROID`，只增加一个文件的 23 行。使用 `CLOCK_MONOTONIC` 绝对纳秒，符合 [EGL 时间域约定](https://registry.khronos.org/EGL/extensions/ANDROID/EGL_ANDROID_presentation_time.txt)。交换间隔为 0，软件呈现目标为 90 Hz，游戏逻辑为 60 Hz；预测、Java 入口和 SDL 不变。APK 内容变化为游戏库及签名，其他条目逐字节一致。

TYH212U Android 11 横屏，从正常入口播放同一第四关演示和种子，按 A、B、B、A 顺序各采集约 22 秒，统计末约 20 秒。A 为已有无同步软件节拍包，B 增加时间戳。屏幕周期均为 11.111 ms，电池温度为 22.4～22.7°C。

| 顺序 | 有效相邻显示间隔 | P99 / 最大 ms | 超过周期 1.25 倍的间隔 |
| --- | --- | --- | --- |
| 1 A | 1644 | 22.27 / 33.38 | 149 |
| 2 B | 1670 | 22.26 / 33.38 | 126 |
| 3 B | 1655 | 22.26 / 33.36 | 138 |
| 4 A | 1665 | 22.28 / 33.36 | 129 |

时间戳调用成功，两组长间隔计数范围重叠，P99 均约 22.26 ms；单加时间戳不足以解决本机 90 Hz 卡顿，不替换正式节拍策略。B 三次前后台恢复保持同一进程，恢复后绘制正常。arm64 APK 为 2,235,315 字节，SHA-256 为 `b73e9d5dbfb0d8556a87fa358d692a0428870c72d699c338d49ee9544fc149d5`，已重新安装到该手机。

本次统计来自 SurfaceFlinger 的已知显示时间，未对齐具体逻辑游标，不能作为完整丢帧率或物理触控延迟。60 Hz、RMX5080、完整录像和功耗未由本轮覆盖；熄屏导致的启动超时未纳入采样。[增量及完整源码补丁、构建身份、四轮原始记录与恢复截图](upstream-th07-android-presentation-time.zip)

### osu! 官方 Android 版实测

TYH212U 安装未经修改的 [osu! 2026.1117.0-lazer 官方 APK](https://github.com/ppy/osu/releases/tag/2026.1117.0-lazer)，安装哈希与发布方一致。通过游戏导入入口载入官方附带曲包《Tear Rain》的 Insane 难度，开启 Autoplay。配置为默认 `FrameSync = Limit2x`，即两倍刷新率限频的无同步路径。运行日志确认 SDL 3.5.0 `ea7a2da`、GLES 3.2、Mali-G57。

每段采集约 22 秒，统计末约 20 秒的 SurfaceFlinger 已知显示时间。三段处于同一谱面的不同位置；第一段屏幕为 90 Hz，后两段系统已切为 60 Hz，按各段实际周期统计。

| 谱面采样 | 实际屏幕 Hz | 有效相邻显示间隔 | P99 / 最大 ms | 超过周期 1.25 倍的间隔 |
| --- | --- | --- | --- | --- |
| 1 | 90 | 1798 | 11.20 / 11.38 | 0 |
| 2 | 60 | 1200 | 16.74 / 16.90 | 0 |
| 3 | 60 | 1200 | 16.75 / 16.94 | 0 |

这台设备在上述 SDL3、GLES 与无同步配置下可以平稳呈现游戏画面。与 th07 的差异包含两倍限频、SDL 版本及游戏负载，不能据此单独认定收益来自倍频，更不能用界面配置证明驱动的底层交换状态。本轮未测物理触控延迟或功耗。[安装身份、配置、谱面哈希、截图与原始显示记录](osu-android-pacing.zip)

### 卡顿机制与隔离实验

在 TYH212U 横屏继续使用同一 th07 第四关演示、种子和 60 Hz 逻辑，拆分 SDL 版本、缓冲更新和提交节拍。交换间隔均请求并读回 0。完整源码补丁、新增诊断头、构建身份、原始记录和复算工具见[原因对照记录](android-cause.zip)。

#### 工作耗时与显示间隔

既有 th10 软件基线第四关第 1793 帧，主线程工作为 7.22 ms，回调起点间隔为 16.67 ms，但交换起点间隔为 17.86 ms，实际显示间隔为 33.23 ms。该帧没有纹理上传或程序编译；交换开始后 2.17 ms 取得 GPU 完成时间，再过 14.87 ms 被合成器锁存。这个完成差值是 GPU 尾部时间，不能当作整帧 GPU 耗时。

回调起点稳定并不保证提交起点稳定：相邻帧工作耗时之差会移动提交时刻。上述记录表明，工作低于 16.67 ms 的帧也可能错过一次合成锁存。该机制解释了所选长间隔，其他实际游玩停顿需逐帧对应。

th07 同包切换为先 `glFlush`、再于交换前等待固定截止时间，长显示间隔明显减少。A 为原等待位置，B 为交换前等待；第四次 A 的启动标记校验失败，表中采用单独重试，未将失败段拼入记录。

| 配置顺序 | 显示间隔 P99 ms | 已知长间隔 | 回调起点到显示 P50 ms |
| --- | --- | --- | --- |
| A | 33.33 | 53 | 30.07 |
| B | 16.78 | 4 | 43.85 |
| B | 16.73 | 1 | 43.60 |
| A 重试 | 33.32 | 30 | 38.91 |

显示列统计末约 20 秒；回调代理量选择第四关游标 300～1200 的有效 EGL 时间。交换前等待改变了排队和延迟，这条路径作为隔离实验保存，未替换正式策略。回调到显示不是物理触控延迟。

#### 顶点缓冲等待

th07 原路径在同一帧内向同一缓冲存储连续追加批次。以同包开关改成每批 `glBufferData` 替换存储，顶点内容与绘制顺序不变。第四关游标 300～1200 各有 901 个绘制样本：

| 阶段中位数 ms | 连续追加 | 每批替换存储 |
| --- | --- | --- |
| 缓冲更新墙钟耗时 | 5.454 | 0.144 |
| 缓冲更新线程 CPU | 1.278 | 0.142 |
| 游戏绘制阶段墙钟耗时 | 6.967 | 0.858 |
| 游戏绘制阶段线程 CPU | 2.812 | 0.850 |

墙钟与线程 CPU 分开计时，定位到缓冲更新调用中的等待；游戏绘制阶段包括绘制链、批次刷新和 `EndFrame`，最终窗口合成与交换另计。修改后的游戏画面已截图检查。

本仓库 th10 游戏批次已在 `BufferStream` 采用每批替换存储，该结果不说明 th10 存在相同缺陷。[osu! 固定版批次实现](https://github.com/ppy/osu-framework/blob/2026.1117.0/osu.Framework/Graphics/OpenGL/Batches/GLVertexBatch.cs#L120)采用每次绘制后轮换缓冲来避免后续更新争用；其缓冲仍使用 `BufferSubData`，关键在资源复用方式。

#### 关闭探针的显示对照

以下均为同一 SDL 3.4.12 APK、关闭逐帧 CPU/GPU 探针、软件固定截止时间，表中次数为约 20 秒内已知长显示间隔。物理刷新与软件绘制目标分别列出。

| 缓冲路径 | 物理 Hz | 绘制目标 Hz | 显示间隔 P99 ms | 已知长间隔 |
| --- | --- | --- | --- | --- |
| 连续追加 | 60 | 60 | 33.34 | 60 |
| 每批替换 | 60 | 60 | 33.32 | 45 |
| 每批替换 | 60 | 120 | 16.74 | 0 |
| 每批替换 | 90 | 180 | 11.20 | 6 |
| 每批替换复测 | 90 | 180 | 11.34 | 10 |

缓冲修复减少了驱动等待，单倍提交仍存在长显示间隔。提高提交频率扩大了系统取得新画面的机会，但 90 Hz 尚有长间隔，功耗与物理输入延迟未测，未采用为正式默认值。详细探针也会增加负载：相同替换路径在开启探针的 60/120、90/180 样本中分别出现 3、20 次长间隔，采集状态必须随结果记录。

升级至 osu! 所用 SDL 3.5.0 `ea7a2da`、同时匹配其官方 Java 接入后，原缓冲路径的 90 Hz 单倍和双倍样本 P99 仍约 22.25 ms，分别有 77、35 次长间隔。SDL 版本替换与双倍绘制各自不能单独消除本场景卡顿。

复算运行解压目录中的 `python analyze.py`。分析只接受同一次 SurfaceFlinger 查询内相邻的有效时间戳，未知项断开区间，避免把查询缺口计作卡顿；旧采集脚本的摘要保留供核对，以 `analysis.json` 的严格相邻统计为准。长间隔阈值为实际显示周期的 1.25 倍。未覆盖 RMX5080、完整录像、联机、功耗及物理输入延迟。

#### Swappy 模式与低延迟候选

[Android 官方帧调度方案](https://developer.android.com/games/sdk/frame-pacing/)同时使用显示时钟、目标呈现时间和 GPU 同步栅栏，协调短帧、长帧及队列积压。单独增加当前时间戳、提高提交频率或等待显示回调不能替代完整调度。osu! 固定版的无同步路径采用[两倍限频](https://github.com/ppy/osu-framework/blob/2026.1117.0/osu.Framework/Platform/GameHost.cs#L1362)、[睡眠误差补偿](https://github.com/ppy/osu-framework/blob/2026.1117.0/osu.Framework/Timing/ThrottledFrameClock.cs#L62)和[交换前当前时间戳](https://github.com/ppy/osu-framework/blob/2026.1117.0/osu.Framework.Android/AndroidGameHost.cs#L60)。这些实现与已有实测支持其调度组合具有更大余量，各项对延迟与流畅度的贡献需分开验证。

此前把 `auto_interval=false`、`auto_pipeline=true` 描述为自动流水线选择不准确。[锁定 SDK 对应源码](https://android.googlesource.com/platform/frameworks/opt/gamesdk/+/f81f888fe11e9540dd580edf5993232172ed3cbe/games-frame-pacing/common/SwappyCommon.cpp)在关闭自动交换周期时强制使用流水线；更新入口也直接返回，不会进入非流水线选择。已核对官方 2.1.3 AAR 的 arm64 静态库指令，行为一致。核对身份和指令位于[原因对照记录](android-cause.zip)的 `solutions/`，这次核对未运行新的游戏候选。

低延迟候选优先验证 SDK 的自动周期与自动流水线共同开启，观察是否实际进入非流水线模式，并核对目标帧率。自动周期可能降低呈现频率，不能用降帧代替目标帧率验收。原生窗口绑定与表面恢复沿[官方接入要求](https://developer.android.com/games/sdk/frame-pacing/opengl/add-functions#setting_the_anativewindow)核对，正式采用前对照实际输入响应与功耗。

Android 候选继续以 SDL3、GLES3 与低输入延迟为目标。交换间隔 0 为当前交付约束，同步呈现可进入隔离对照；比较输入到达、逻辑首次响应及对应画面实际呈现，报告差值和测量精度。软件时间戳不包含面板发光时间，显示间隔平稳也不能单独证明输入延迟。尚未取得同步呈现无额外输入延迟的证据。

## 原版显示路径对照

这份 th07 与当前 th10 Android 同为 SDL 3.4.12、GLES，均先画离屏目标再缩放到窗口。Flutter 不在 th10 游戏进程中绘制。

本仓库的当前帧预测已由 [PR #155](https://github.com/Ritosa2333/eagler-touhou/pull/155) 合入，此次分支已包含该合并。th07 的核心改动为四个源码文件：切换共用外推权重，限制颜色和透明度范围，并将震屏权重限制到 1。th10 也已调用同一外推函数。保护、多人校正时钟及对照工具见[既有实现与验收](../motion-extrapolation-153-20261028/README.md)。本节的“上游 th07”指另外安装的原版，未包含本仓库这组改进；预测层与 Android 提交节拍分别验收。

| 环节 | 上游 th07 原版 | 当前 th10 Android |
| --- | --- | --- |
| 提交节拍 | 先请求自适应垂直同步 -1，失败再请求普通同步 1 | 核验交换间隔 0，默认由宿主软件等待；显式启用的 Swappy 实验接管 60 帧等待 |
| 逾期逻辑 | 累积实际时间，可在一次渲染前补做多个 60 Hz 步 | 共用节拍每次回调最多做一步，跨过的其他时间槽被消费 |
| 高刷画面 | 默认在前后逻辑状态间插值，每次 Render 提交画面 | 检测回调频率并准备高刷状态，满足条件时向前外推，其余回调可能没有提交 |
| 最终上屏 | 采样离屏纹理绘制全屏三角形，再交 SDL 交换 | glBlitFramebuffer 缩放到窗口，绘制 ImGui 触控后交换 |

上游依据为 [GLES 呈现](https://github.com/some100/th07/blob/ae2b19cb7d082d111b7562cbf0c803db78da4d12/src/graphics/Gles.cpp#L196)和[固定步进](https://github.com/some100/th07/blob/ae2b19cb7d082d111b7562cbf0c803db78da4d12/src/GameWindow.cpp#L97)。th10 依据为[宿主等待器](../../common/include/eagler/presentation/SdlPresentationPacer.hpp)、[共用回调](../../ports/th10/web/cpp/sdl/ApplicationHost.cpp)和[最终提交](../../ports/th10/portable/sdl/Renderer.cpp)。垂直同步是主要策略差异之一，这些源码差异尚不能确定横屏卡顿各自的贡献；不同作品的负载也需区分。

## 设备与结果

TYH212U | Android 11 | arm64 | 2400×1080 | 屏幕支持 60/90 Hz。每轮从正常入口启动，不输入玩法动作，由标题循环播放已有 `demo/demo1.rpy`。连续采样 65 秒，统计第四关游标 300～2400，标题、加载及采样后的界面操作另计。

| 60 Hz 运行 | 工作 P99 ms | 显示间隔 P99 / 最大 ms | 已知长间隔 | 有效间隔 / 查询错误 |
| --- | --- | --- | --- | --- |
| 软件基线 | 11.88 | 16.90 / 33.34 | 17 | 1989 / 58 |
| 每帧 glFinish | 13.33 | 16.74 / 33.36 | 8 | 2045 / 30 |
| Swappy 首轮 | 9.51 | 16.74 / 33.31 | 1 | 2100 / 0 |
| Swappy 复测 | 9.22 | 16.74 / 16.93 | 0 | 2100 / 0 |
| 当前默认关闭 Swappy | 11.28 | 33.27 / 33.55 | 27 | 1973 / 66 |
| 交付候选 | 9.52 | 16.74 / 20.38 | 0 | 2100 / 0 |

长间隔阈值为目标周期的 1.25 倍。未知时间戳会断开区间，不计为流畅或丢帧，所以基线的计数不能作为完整丢帧率。交付候选 2,101 个已绘制实战采样的工作耗时最大 12.87 ms，超过 16.67 ms 为 0；首轮曾出现一次 25.13 ms 工作停顿。三轮 Swappy 均覆盖完整选定显示区间。

所有普通入口对照都取得相同的 2,101 个逻辑游标，分数、随机状态和玩家位置匹配。交付包全速 Extra 的 39,114 行关卡、游标、分数与随机状态匹配既有 Android 参考，末分 864641590；全速入口不启用 Swappy。[完整回放对照](replay-result.json)。交付候选完成三次后台恢复、横竖屏往返和正常退出，恢复及旋转期间游戏 PID 不变。

另从启动器设置临时关闭“高刷新率”，以保存的 60 帧偏好正常启动，确认 Swappy 生效且未启用采集，运行 40 秒后正常退出，再恢复原偏好。[无诊断启动](capture-disabled.json)记录系统合成器的整段直方图，含标题和加载，不与实战选段混算。

90 Hz Swappy 试验的显示查询大量失败，选定区间只有 56 个有效间隔，不能据此验收流畅度。交付范围因此限定为开启“限制 60 帧”；关闭该开关回到原有路径，已验证正常启动、相同逻辑状态与退出。RMX5080 本轮未连接，120 Hz、功耗与实际触控延迟待设备验收。

## 接入与代价

默认构建关闭实验。`-PeaglerAndroidSwappy=ON` 获取固定校验值的官方 AAR，静态链接 arm64 SDK，许可随包打入。交付 APK 约 54.05 MiB，比同源关闭版增加约 0.14 MiB，原生动态库数量仍为 8，全部 LOAD 段按至少 16 KiB 对齐。[依赖发布记录](https://developer.android.com/jetpack/androidx/releases/games)

交换路径使用 [Swappy 官方 EGL 接口](https://developer.android.com/games/sdk/frame-pacing/opengl/add-functions)，无需 SDL 私有补丁。检查 SDL 3.4.22 与开发分支也没有得到通用交换回调，升级不解决该接口问题。SDL 持有窗口、上下文和事件生命周期，渲染线程先处理事件，再查询当前 EGL 绘制表面，恢复后重置调度。EGL 规定仍绑定线程的表面延迟到解绑后销毁；正常前后台与旋转已在实机验证。[SDL Android 实现](https://github.com/libsdl-org/SDL/blob/release-3.4.22/src/video/android/SDL_androidgl.c) | [EGL 表面生命周期](https://github.com/KhronosGroup/EGL-Registry/blob/main/sdk/docs/man/xhtml/eglDestroySurface.html)

Swappy 固定目标 60 帧，关闭自动降低帧率，实际采用 SDK 流水线模式，模式核对见[低延迟候选](#swappy-模式与低延迟候选)。它参考系统刷新信号和 GPU 完成情况调度，属于已授权的显示协调实验。SDL 交换间隔与 EGL 配置最小值仍核验为 0。窗口属性声明等待责任，宿主等待器在 Swappy 活跃时让出，避免双重限帧。全速录像、关闭 60 帧限制、SDK 初始化失败或 EGL 实现不匹配时沿现有路径。共用 `FrameCadence` 与回放选关规则未改。

主动调度等待单列为 `pacing_wait_ns`，从 `work_ns` 扣除；其他交换阻塞仍算工作。呈现诊断新增回调起点，进入后台结束采集，避免跨 EGL 表面拼接。普通启动不采集。以本机同段有效记录估算，回调起点到显示的中位数约 30.38→33.18 ms，P99 约 39.23→41.34 ms；两组覆盖率不同，这些是软件代理量，不能推出触摸到发光延迟的变化。正式策略需结合实际触控与功耗决定。

glFinish 在本轮减少了一部分长间隔，却提高主线程工作耗时，未进入交付路径。[基线补丁](baseline.patch)与 [GPU 等待补丁](gpu-finish.patch)均以 `71689813487` 为源码基线，在隔离目录分别应用；SDL 回调私有补丁未采用。

## 复算

解压[设备记录](device-records.zip)，运行 `python archive/android-pacing-20261207/report.py <解压目录>`。程序复用前次归档的有序显示分析器，比较实战工作耗时、状态与回调到显示代理量。[完整结果](device-results.json) | [APK 与源码身份](apk-manifest.json)

原始 CSV 保留无提交的宿主回调，工作耗时按实际提交样本统计。相同逻辑游标可能有多次呈现。记录中的软件基线与 GPU 等待包属于早期自动采集探针，后续各包经独立 `Instrumentation` 从同一正式入口启动。日志仅收录交换约束、调度、采集和退出标记。

[等待责任探针](pacer-probe.cpp)直接包含生产等待器，检查 Swappy 接管与退出后恢复；[采集探针](trace-probe.cpp)检查时间戳归属、空回调、字段缺失、待返回、查询失败及后台结束采集。两者以 C++17、公共与同版 SDL 头编译，后者另需 EGL/KHR 头与线程支持。设备验收与模拟接口检查分别计数。
