# Android 呈现路径核对

优先验证现有 SDL/EGL 的零交换间隔路径。Android 10 与 Android 16 的 AOSP `Surface::setSwapInterval(0)` 均会请求异步缓冲队列，不能从“系统合成器按刷新节拍显示”直接推导游戏提交必然锁在该节拍。设备上的驱动、缓冲与 GPU 等待分别测量。

核对覆盖源码、官方文档与 Android 11 arm64 的启动、画面采集。th10 普通版使用独立游戏进程，读取与冻结输入相同的资源并采得游戏画面。实际提交阻塞、输入延迟与完整录像待测，其他呈现候选尚未接入。[核对记录](sources.json)

## 候选与代价

| 路径 | 现有实现与成熟度 | 适用性与代价 |
| --- | --- | --- |
| SDL/EGL 交换间隔 0 | SDL 3.4.12 调用 `eglSwapInterval`；AOSP Android 10、16 均有异步队列路径 | 复用现有绘制入口，先验真实提交。SDL 的 EGL 间隔读取来自缓存；请求成功和 EGL 最小间隔为 0，仍不能单独证明设备上的队列模式或实际延迟。 |
| AndroidX 前缓冲渲染 | `graphics-core` 有稳定版 1.0.4，`GLFrontBufferedRenderer` 支持 Android 10 起 | 官方面向笔迹等局部更新，全屏刷新可能产生撕裂。需要改变 Surface、上下文与呈现的归属，驱动兼容和资源释放需专项验收。库成熟不等于适合整帧游戏。 |
| Vulkan 立即呈现 | Vulkan 定义了 Immediate 模式，但所查 AOSP 实现明确不支持；Mailbox 与共享呈现按能力枚举 | 切换 Vulkan 不保证消除同步。Mailbox 更新待显示内容，不能等同立即扫描显示；新增后端还要迁移绘制和资源生命周期。 |
| 独立渲染或呈现线程 | RetroArch 等已有实现 | 可研究将提交等待与模拟解耦，但线程本身不改变显示模式。需要管理上下文、资源与帧队列，可能增加延迟和抖动。该架构调整需单独决定。 |
| AGDK Swappy | 官方 Frame Pacing 库 | 使用 Choreographer、时间戳与同步栅栏安排帧节拍，目标是稳定同步；不作为关闭垂直同步的实现。 |

当前未发现可直接接入现有 SDL/GLES、覆盖所有 Android 设备且保证消除显示同步的通用库。优先使用已存在的零间隔路径，其他候选以设备结果和具体收益决定。

## 设备验收

实验设备为 TYH212U，Android 11 / API 30，使用 arm64 游戏库。初次安装受系统限制，限定主用户后重试成功；测试期间 ADB 曾离线，重连后确认游戏进程和画面仍在。此记录不能证明已找到安装限制或断线的根因。采图后由实验工具停止进程，正常退出另验。

1. 记录系统、GPU、驱动、刷新率、SDL 版本与 EGL 能力，核对交换间隔请求及前后台恢复。
2. 从真实入口完整播放同一录像，分别测全速消费与正常节拍。拆开游戏工作、窗口交换及帧间隔，核对逻辑游标与既有参考。
3. 用 Perfetto 的图形、缓冲队列与栅栏轨迹定位等待，区分 CPU 工作、GPU 压力和显示队列。较短的交换耗时不能单独证明输入到显示的延迟较低。
4. 结合显示时间戳或外部测量核对输入延迟，检查连续运行、切后台、旋转、重开及设备资源恢复。更换呈现方式前比较画面、功耗与稳定性。

## 来源

- AOSP [Android 10 Surface](https://android.googlesource.com/platform/frameworks/native/+/android-10.0.0_r1/libs/gui/Surface.cpp)、[Android 16 Surface](https://android.googlesource.com/platform/frameworks/native/+/android-16.0.0_r1/libs/gui/Surface.cpp) 的 `setSwapInterval`。两份源码的 SHA-256 见[核对记录](sources.json)。
- SDL [3.4.12 EGL 后端](https://github.com/libsdl-org/SDL/blob/f87239e71e42da91ca317a12eefb82cfbf3393eb/src/video/SDL_egl.c)的设置、缓存读取，以及 [Android 恢复路径](https://github.com/libsdl-org/SDL/blob/f87239e71e42da91ca317a12eefb82cfbf3393eb/src/video/android/SDL_androidevents.c)。
- Android [前缓冲渲染与全屏限制](https://developer.android.com/develop/ui/compose/touch-input/stylus-input/advanced-stylus-features)、[graphics 稳定版与兼容修复](https://developer.android.com/jetpack/androidx/releases/graphics)。
- AOSP [Vulkan 交换链能力与模式枚举](https://android.googlesource.com/platform/frameworks/native/+/refs/heads/main/vulkan/libvulkan/swapchain.cpp)。
- RetroArch [线程化视频配置与延迟代价](https://github.com/libretro/RetroArch/blob/master/retroarch.cfg)。
- Android [Frame Pacing](https://developer.android.com/games/sdk/frame-pacing)、[游戏循环与队列等待](https://developer.android.com/games/develop/gameloops)。
