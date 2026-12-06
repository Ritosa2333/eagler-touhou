# 触控布局与运行时控件核对

范围为启动器内编辑、预览和保存，进入游戏验证。按钮可以延伸到游戏图像外，控件画布覆盖窗口安全区。本文记录源码核对、离屏测量、静态宿主与真实 th10 游戏对照。

首版正式接入为 th10 普通版。早期多人版区域触摸草案已移到 [实验补丁](th10-mp-early-android.patch)，不作为后续按钮实现参照。

## 参考实现

| 项目 | 具体实现 | 可参考的边界 |
| --- | --- | --- |
| ReallyPortable th07 | C++ `Touch.cpp` 直接消费 SDL 手指事件，分配移动、低速和侧边 Bomb 区域 | 参考窗口到游戏坐标、指针归属和手势；此触控路径主要依靠区域与手势，没有可照搬的可编辑按钮绘制层。[实现](https://github.com/some100/th07/blob/7f16bd47c81abb3d10865022dcb722cd3e2cfb08/src/Touch.cpp#L218) |
| taisei Android 移植版 | `touch_controls.c` 使用本游戏 `r_draw_quad`、精灵和文字接口绘制，SDL 事件分配手指 | 复用现有游戏渲染器，不增加 Android 界面引擎。该 Android 分支是第三方移植，接线案例不代表长期稳定性验收。[实现](https://github.com/11NU0/taisei-android/blob/add81d7812ac12f139bc5361598601a7c91eb36b/src/touch_controls.c#L501) |
| OpenTyrian Android | pelya 的 SDL Android 移植层提供屏幕键盘，使用 OpenGL ES 画按键贴图；应用配置四个动作键 | 历史原生移植案例，控件绘制随已有图形链路运行。其 SDL 1.2 定制层不适合直接搬入当前 SDL3 宿主。[绘制](https://github.com/pelya/commandergenius/blob/7c75c47045dc45531c4b3a0ff17ef7268f5b604d/project/jni/sdl-1.2/src/video/android/SDL_touchscreenkeyboard.c#L438) \| [应用配置](https://github.com/pelya/commandergenius/blob/7c75c47045dc45531c4b3a0ff17ef7268f5b604d/project/jni/application/opentyrian/AndroidAppSettings.cfg#L177) |
| PPSSPP | C++ `MultiTouchButton` 通过图集和 `UIContext` 绘制，`EmuScreen::renderUI` 绘制控件树 | 控件模型和绘制沿跨平台前端复用；不需要另启 Flutter 引擎。[按钮](https://github.com/hrydgard/ppsspp/blob/673d7fb772590b6cc1774823bf7cec3a2bf38544/UI/GamepadEmu.cpp#L180) \| [绘制入口](https://github.com/hrydgard/ppsspp/blob/673d7fb772590b6cc1774823bf7cec3a2bf38544/UI/EmuScreen.cpp#L2134) |
| RetroArch | 前端控制模型通过 `video_overlay_interface` 提交贴图、矩形和透明度，GL 后端绘制叠加层 | 模型与视频后端分开；贴图可提前上传，绘制进入已有视频链路。[后端接口](https://github.com/libretro/RetroArch/blob/5fedf82e26e8dd55b016a2bc90b445abeb7a78fe/input/input_overlay.h#L196) \| [GL 绘制](https://github.com/libretro/RetroArch/blob/5fedf82e26e8dd55b016a2bc90b445abeb7a78fe/gfx/drivers/gl2.c#L3752) |
| Dolphin Android | Kotlin `InputOverlay` 继承 `SurfaceView`，使用 Canvas 绘制，通过 `MotionEvent` 和 `InputOverrider` 提交输入 | 原生游戏 Surface 与 Android 控件层分开。布局和输入按宿主适配，不改模拟器图形状态。[实现](https://github.com/dolphin-emu/dolphin/blob/ab643b93f698f8d5b26b491db6e408d83edf33b1/Source/Android/app/src/main/java/org/dolphinemu/dolphinemu/overlay/InputOverlay.kt#L42) |
| MinadukiTouka/th08 Android | `overlay.rs` 在窗口目标上使用 egui painter 绘制，输入在 `touch.rs` 按手指归属处理 | 现成 UI 库只负责画，与多指动作分离；叠加层位于游戏图像合成之后。该项目使用 Rust/wgpu，与本项目的 C++/GLES 接口不同。[绘制](https://github.com/MinadukiTouka/th08/blob/0be1b3f0fd225fa8534a23a8085167b2e8cc2bf1/src/platform/overlay.rs#L110) \| [输入](https://github.com/MinadukiTouka/th08/blob/0be1b3f0fd225fa8534a23a8085167b2e8cc2bf1/src/platform/touch.rs#L444) |

这些公开 STG 样本多沿现有游戏绘制或触摸入口接入，具体库不同，不能据此估算整个 Android STG 市场的选型占比。PPSSPP、RetroArch 与 Dolphin 补充跨平台及 Android 视图层的维护案例；本项目的性能和稳定性由下述测量说明。

RetroArch 的 `overlay0_full_screen` 明确区分整个窗口与游戏视口；GL 后端切换到窗口视口绘制再恢复。这与按钮跨出游戏图像的范围一致。[配置说明](https://docs.libretro.com/development/retroarch/input/overlay/#full-screen-vs-full-viewport-overlays)

## Dear ImGui 的复用边界

本仓库使用 1.82，`ImGuiIO` 提供一个 `MousePos` 和鼠标按键数组，`ImGuiContext` 使用单个活动控件标识。它们不表示多根独立手指。上游核对提交为 `9b0df6c9b64b125db21dc9276cb502eae8fd7302`：Android 后端把触摸送入鼠标位置和左键接口，SDL3 后端接收触摸模拟的鼠标事件；识别 TouchScreen 来源不会增加独立指针槽。[本地版本与 IO](../../common/third_party/imgui/imgui.h) \| [上游 Android 输入](https://github.com/ocornut/imgui/blob/9b0df6c9b64b125db21dc9276cb502eae8fd7302/backends/imgui_impl_android.cpp#L202) \| [上游 SDL3 输入](https://github.com/ocornut/imgui/blob/9b0df6c9b64b125db21dc9276cb502eae8fd7302/backends/imgui_impl_sdl3.cpp#L387)

| 用法 | 核对结果 |
| --- | --- |
| 普通 `Button`、`InvisibleButton` 处理多指手柄 | 单鼠标控件模型不满足独立移动、低速和 Bomb 同时操作。为每根手指建立上下文会重复 UI 状态与路由工作。 |
| `ImDrawList` 负责外观，SDL 多指逻辑处理动作 | 可复用已有图形能力。1.82 已提供独立绘制列表和几何接口；还需处理共享绘制数据、字体纹理与上下文寿命。[1.82 接口](https://github.com/ocornut/imgui/blob/v1.82/imgui.h#L2320) |
| 在现有练习层直接加控件 | th08、th10 的 `DisplaySize` 与 GL 视口固定 640×480，目标为游戏纹理；控件会随游戏缩放、翻转，并受到其边界限制。需另接窗口目标。 |
| 将整个练习上下文改为窗口大小 | 影响已有练习窗口坐标、鼠标变换和呈现缓存，不能作为几个按键的局部改法。 |

链接 ImGui 与运行时初始化不是同一成本。th10 的练习层由设置决定是否创建上下文；初始化会构建完整中文范围字体。控件应在练习层关闭时独立工作，评估最小控件图集或共享已有字体资源，不让按钮触发整套练习界面初始化。[初始化](../../ports/th10/web/cpp/sdl/ThpracUi.cpp) \| [构建与开关](../../ports/th10/CMakeLists.txt)

th08、th10 当前每个 Renderer 持有一个 ImGui 字体纹理槽，并根据当前上下文的字体图集决定是否重建纹理。新增独立上下文前需处理图集共享或分开持有，避免切换上下文时删除另一层仍在使用的纹理。离屏探针使用单个上下文，不覆盖此生命周期场景。[字体纹理](../../ports/th10/portable/sdl/Renderer.cpp)

th09 已有 `commit → Composite → SwapWindow` 顺序，可参考提交位置；默认大厅使用 RmlUi，旧 ImGui 大厅是另一项可选实现，其平台依赖与游戏画布适配不能直接当作共用触控层。[构建选择](../../ports/th09/CMakeLists.txt) \| [呈现入口](../../ports/th09/portable/sdl/Renderer.cpp) \| [ImGui 合成](../../ports/th09/desktop/ImGuiOverlay.cpp) \| [RmlUi 合成](../../ports/th09/desktop/RmlOverlay.cpp)

窗口覆盖层沿仓库的 `IMGUI_USE_BGRA_PACKED_COLOR` 解释顶点颜色。实际 th10 接线中，上游 1.82 GLES 后端直接读取 RGBA 顶点会交换红蓝；实验适配在顶点着色器中按该宏转换颜色，RGBA 纹理继续按资源格式采样。离屏图集测量的顶点色为白色，实际窗口的有色图块补充覆盖此约定。[颜色配置](../../common/third_party/imgui/imconfig.h)

### 定制差异核对

将当前目录的 13 个文件与[上游 1.82](https://github.com/ocornut/imgui/tree/35b1148efb839381b84de9290d9caf0b66ad7d03)对照，仅归一化换行。以下记录本仓库副本的差异，不逐项归因于 thprac 作者。将完整差异应用到上游文本后，13 个文件均还原一致。[文件哈希与结论](imgui-customization-audit.json) | [完整差异](imgui-customization-diff.zip)

| 范围 | 实际差异 | 对触控接入的影响 |
| --- | --- | --- |
| 窗口、列与列表 | `Begin` 增加最小化参数，`Columns` 增加初始列宽并改变默认列宽拖动行为，`Selectable` 增加换行与旧列命中范围 | 主要影响练习窗口与菜单；升级时需要迁移这些调用。触控绘制列表不依赖这些扩展。 |
| 辅助接口 | 两个 `imgui_user` 文件共 452 行，提供最小化、禁用、组合框、焦点导航、样式与列删除等辅助功能 | 部分直接访问私有状态，增加升级负担；触控使用公开绘制接口。 |
| 绘制与字体实现 | `imgui_draw.cpp` 仅修改 FreeType 头文件路径；FreeType 两个文件及两个 STB 文件内容一致。绘制命令头补零初始化，另有枚举显式转换 | 基础几何和文字绘制算法与上游相同；初始化和编译适配仍随本仓库版本构建。 |
| 编译配置 | 开启 FreeType、BGRA 顶点色、32 位 `ImDrawIdx` 与扩展文件 | 调用方、库与后端配置必须一致。BGRA 适配已有实际有色图块验证；现有后端按索引类型大小提交，尚无大网格压力验收。 |
| 可选线程局部状态 | 包含受宏控制的 Windows TLS 实现 | 本轮 Android 六个 ImGui 编译单元未开启该宏；当前仍由呈现线程访问 ImGui。 |

字体纹理槽的问题位于本项目 Renderer，属于宿主资源所有权限制。现有实机控件实验使用定制 ImGui 核心与独立覆盖层资源，关闭练习层；练习与触控同时开启时的图集、上下文切换及设备恢复仍待验收。源码差异核对不替代这组运行验证。

## 画外绘制与输入

呈现顺序：清空窗口、将游戏纹理与现有练习层合成到游戏视口、在整个窗口绘制控件、提交一次画面。宿主控件使用窗口方向与尺寸，游戏画面的翻转和重采样不改变它的位置。

| 空间 | 使用范围 |
| --- | --- |
| 窗口逻辑坐标与安全区 | 控件位置、大小和命中；允许控件跨越游戏图像边界。 |
| 窗口物理像素 | GPU 视口、裁剪和提交；按显示缩放转换，旋转或像素尺寸变化后更新。 |
| 游戏视口与 640×480 逻辑坐标 | 游戏移动、练习层和既有录像；只在归属确定后转换。 |

SDL 手指事件的 x/y 相对窗口归一化，允许越界值；`SDL_GetWindowSafeArea` 提供可交互区域。先做窗口控件命中再转换游戏坐标，命中按钮的指针不再驱动游戏移动。按下后的归属持续到抬起或取消，其他指针沿现有游戏和练习层策略处理。[手指事件](https://wiki.libsdl.org/SDL3/SDL_TouchFingerEvent) \| [安全区](https://wiki.libsdl.org/SDL3/SDL_GetWindowSafeArea)

Android 系统手势区与显示缺口需分别核对；可绘制区域不一定能稳定接收游戏手势。[系统 Insets](https://developer.android.com/develop/ui/views/layout/edge-to-edge#handle-overlaps)

## Flutter 覆盖层的成本

按钮数量少，不能代表额外引擎的固定成本也小。当前启动器与游戏分进程、游戏使用独立 Activity：若在该 Activity 中增加 Flutter 控件层，需要初始化自己的 Flutter 引擎、Dart 状态与绘制资源。`FlutterEngineGroup` 共享资源的增量成本不能直接用于估算跨进程方案。[Flutter 多引擎](https://docs.flutter.dev/add-to-app/multiple-flutters)

启动器已包含 Flutter，安装包不能重复计算一整份引擎体积；需比较游戏进程新增的内存、启动与绘制成本。

SurfaceView、TextureView 和 Platform Views 的组合有不同的合成成本。混合合成的线程协调、纹理路径的额外绘制都需按实际接法判断；不能笼统认定 Flutter 覆盖必然掉帧。[嵌入方式](https://docs.flutter.dev/add-to-app/android/add-flutter-fragment) \| [平台视图成本](https://docs.flutter.dev/platform-integration/android/platform-views)

Flutter 常规帧由系统 VSync 信号调度，游戏的交换间隔设为 0 不会同时关闭这条调度。控件绘制需另核对呈现约束，触摸转交延迟则沿实际输入路径测量。[帧调度](https://api.flutter.dev/flutter/scheduler/SchedulerBinding/scheduleFrame.html)

FlutterView 会把触摸转交 Flutter 的输入处理器，透明显示本身不定义与下方 SDL 视图的事件归属。覆盖层必须明确每根手指的去向，不能让同一次触摸同时触发按钮和游戏移动。[输入入口](https://github.com/flutter/flutter/blob/master/engine/src/flutter/shell/platform/android/io/flutter/embedding/android/FlutterView.java#L981)

Android 11 也提供跨进程 Surface 嵌入，可作为复用启动器引擎的另一种承载研究；它需要处理远端视图、输入和资源释放，当前 SDL 宿主没有这条接线。[Surface 嵌入与生命周期](https://developer.android.com/reference/android/view/SurfaceView#setChildSurfacePackage(android.view.SurfaceControlViewHost.SurfacePackage))

## 本项目的接线与语义

- Flutter 已有编辑器、横竖屏配置及启动入参，原生入口仍需消费配置。默认模板由网页实测几何生成，不能将该模板当作所有屏幕的最终像素坐标。[Flutter 来源](https://github.com/Ritosa2333/eagler-touhou/blob/34471a17ad8493fd2e4e80b0ce0786e58fc1b6bd/native/lib/features/game/data/touch_preferences.dart) \| [模板生成](https://github.com/Ritosa2333/eagler-touhou/blob/34471a17ad8493fd2e4e80b0ce0786e58fc1b6bd/native/tools/generate-catalog.mjs)
- Web 的有效位置和缩放按实际安全区计算；Flutter 预览缩放模板后另设最小宽高。其游戏占位宽度使用 `min(画布宽, 画布高 × 0.84)`，与原生最大适配的 4:3 视口不同。需先算运行时几何再整体缩放预览，核对图像边界两侧的按钮位置。[Web 几何](../../launcher/app/components/settings/touch-layout-geometry.ts) \| [Flutter 预览](https://github.com/Ritosa2333/eagler-touhou/blob/34471a17ad8493fd2e4e80b0ce0786e58fc1b6bd/native/lib/features/game/presentation/touch_layout_preview.dart) \| [原生视口](../../ports/th10/portable/sdl/Renderer.cpp)
- 自动射击选择的寿命属于启动器会话，按住低速是瞬态，Bomb/ESC 使用序号边沿。跨进程启动、正常返回和异常退出需逐项对齐，不能把它们全改为按住状态。[控件语义](../../launcher/app/services/player-touch.ts) \| [输入消息](../../launcher/src/launcher/touch-runtime-protocol.mts)
- th08、th10 的 SDL 取消事件已有清理；两者将 64 位 SDL 指针标识缩窄为 `int`。原生标识到现有逻辑标识的映射需覆盖多指与重复使用，避免改变已有录像字段。[th08 入口](../../ports/th08/web/cpp/sdl/GameHost.cpp) \| [th10 入口](../../ports/th10/web/cpp/sdl/GameHost.cpp)
- 触控录像不只有普通按键，还包含移动轨迹和触摸记录。布局与视觉资源归宿主，消费后的输入继续沿各作现有录像、回滚与房间规则。[移动记录](../../ports/th10/portable/browser/motion-replay.mjs) \| [录像接线](../../ports/th10/web/cpp/platform/WorldReplay.cpp)

## 候选实现与验证

| 候选 | 新增负担 | 维护与稳定性核对 |
| --- | --- | --- |
| ImGui 绘制列表配共用多指模型 | 绘制列表构建、顶点上传、GPU 绘制；没有额外 UI 引擎或 Surface | 优先核对现有能力复用。区分游戏与窗口目标、可选练习层与控件资源、GL 状态缓存与上下文销毁。 |
| 直接 GLES 图集配同一模型 | 顶点批次、纹理和 GPU 绘制 | 自行维护绘制器、文字或图集与资源恢复；只有具体需求无法由现有绘制能力满足时再增加。 |
| Android Canvas 覆盖层 | 宿主视图绘制、事件与游戏线程交接，按承载方式发生合成 | 成熟平台接口且避开游戏 GL 状态，其他平台需要绘制适配。一个 Android 控件层供各作使用。 |
| 游戏进程 Flutter 覆盖层 | 额外引擎、Dart 状态、绘制和合成资源 | 可复用启动器界面代码；输入捕获、前后台、引擎与游戏 Surface 寿命，以及 VSync 帧调度要验证。 |
| 复用启动器 Flutter 的跨进程 Surface | 远端视图、跨进程交接与 Surface 生命周期 | Android 11 有对应平台接口，本项目尚无接线；需要明确输入与父子进程回收协议。 |

各方案均可覆盖整个应用窗口，画外能力由目标尺寸、裁剪和事件路由决定。下文记录原生组件测量，最终绘制后端另行确认。

对照先使用现有方案验证复用边界，再按未解决的验收项决定是否增加其他原型。使用同一 Android 11 设备、固件、场景或真实录像、同一 Release/AOT 构建与布局。分别记录练习层开关、无控件与新增控件的整 App PSS、冷启动、空闲及多指 CPU、绘制批次、实战帧工作和提交 P95/P99、事件到游戏采样的延迟。物理输入到显示另取证。既有 Debug 记录的范围为启动与出图。

稳定性验收覆盖：按钮完全位于图像外或横跨边界、移动与低速及 Bomb 同时操作、拖动跨界、取消与重复指针标识、键盘和手柄混用、练习菜单归属、横竖屏与安全区、前后台和资源重建、旧布局读取、观战与录像输入锁定、房间限速、正常退出与游戏进程异常结束。

## 性能、维护与成熟度

### 真机离屏测量

设备为恢复出厂并完成 root 后的 TYH212U，Android 11、Mali-G57，固件版本与来源记录一致。NDK 28.2、Clang 19.0.1，测量核心与绘制后端使用 Release/O3。使用仓库定制 ImGui 1.82、同版上游 OpenGL ES 3 后端和最小默认字体；字体初建复用既有 Debug FreeType/HarfBuzz 静态库，初建时长不作为产品冷启动估计。

输入为 2400×1080 离屏目标、模拟 4:3 游戏区域和同一图集的九个图块，不包含动态文字、圆角细分或触摸处理。每个进程轮换六组顺序，每组预热 40 帧、采样 400 帧，独立运行三次，每条路径共 7200 帧。统计为 18 组 P50 的中位数，逐组 P95/P99 见[测量数据](native-render-probe.json)，[源码与原始采样](native-render-probe.zip)供复现。

| 路径 | CPU 提交时间 | 相对基础帧增加 |
| --- | --- | --- |
| 基础帧清屏 | 0.0227 ms | — |
| 直接 GLES 批次 | 0.0509 ms | 0.0282 ms |
| ImGui 绘制列表与上游后端 | 0.0876 ms | 0.0649 ms |

两种控件路径的 CPU 差约 0.0367 ms。最小 ImGui 上下文、字体与绘制资源预热后的进程 PSS 增量为 1456～1638 KiB，约 1.4～1.6 MiB。该增量包含资源和驻留页面变化，未加载整套练习界面的中文字体。

最终校验逐字节比较 10,368,000 字节，两个输出一致。跨越游戏左边界的按钮在图像内外均有像素输出，画外采样 RGB 为 `[35,72,113]`；三次运行均无 GL 错误。

CPU 提交与 `glFinish` 完成等待分开记录。后者包含驱动及调度等待，不能直接标为 GPU 执行时间。目标是 EGL pbuffer，不创建显示窗口、不执行交换；这些数值不代表游戏帧时、窗口合成或触摸延迟。当前 th10 的自有 ImGui 后端还有状态缓存差异，实际接入后另测。

### Android 静态宿主资源测量

同一 App 先启动一个 Flutter 启动器引擎，再进入独立游戏进程形态的 Activity；底层为原生 SurfaceView 静态画面，未加载游戏核心。比较无控件、Android Canvas 与透明 FlutterTextureView 九图块，按正反顺序各测两次，使用 Flutter 3.50.1 Release/AOT、默认 Impeller Vulkan、Gradle 9.5.0 与 AGP 9.3.1。

| 模式 | 整 App PSS | 子进程 PSS | 子进程线程 | Activity 启动读数 |
| --- | --- | --- | --- | --- |
| 基础画面 | 76.1～78.4 MiB | 16.3 MiB | 25～26 | 163～174 ms |
| Canvas 控件 | 76.5～76.6 MiB | 16.5 MiB | 25 | 172～195 ms |
| Flutter 控件 | 98.7～98.9 MiB | 50.2～50.4 MiB | 48 | 270 ms |

统计父子进程的 PSS 总和，包含代码页共享后的分摊。Flutter 相对基线平均增加约 21.6 MiB，新建引擎构造读数为 36.0～38.7 ms，未包含完整首帧和游戏加载。Canvas 的整 App 变化处于基线波动范围，子进程平均增加约 160 KiB。静止界面在约 3.2 秒采样内各消耗 1～2 个 CPU tick，未能据此区分空闲 CPU 成本。

Canvas、Flutter 均已实际出图，画外按钮与游戏区域采样像素一致；六次返回均回到启动器。Flutter Activity 退出后，子进程仍可被系统缓存，PSS 约 38.8～38.9 MiB；基础进程约 16.6 MiB。进程缓存与结束策略需在实际宿主接入时确定，Activity 结束不能代替资源与进程验收。

初版手工 FlutterView 接线未正确出图，该轮数据排除。按官方宿主补齐 Dart 启动时机、窗口焦点与 Surface 生产者恢复后完成上述测量；没有据此判定渲染后端缺陷。标准 SDLActivity 继承 Activity，接入 FlutterView 的生命周期由宿主承担。[官方接线](https://docs.flutter.dev/add-to-app/android/add-flutter-view)

这些结果衡量静态宿主资源，不与前一节的离屏 CPU 提交时间合成性能排名。真实游戏对照见下节，连续控件动画、多指输入回传与长期资源恢复另验。[测量数据](ui-resource-probe.json) | [源码、画面与原始采样](ui-resource-probe.zip)

USB 离线与授权异常已另作[设备诊断](../android-adb-20261205/README.md)，构建缓存问题归本机环境记录。

### 真实 th10 游戏对照

同一设备运行 th10 普通版 SDL 宿主，NDK 28.2、arm64 Release/O3。窗口为 2400×1080，4:3 游戏视口为 `(480,0,1440,1080)`。九个同色半透明矩形覆盖游戏内、横跨边界和两侧黑边；练习界面与音乐关闭，音效设备沿现有入口运行。Flutter 使用 Release/AOT 与默认 Impeller Vulkan。实验启动器为普通 Activity，整 App 内存结论沿用上节含 Flutter 启动器的独立测量。

输入为冻结的 `demo2.rpy`，按基线、ImGui、GLES、Canvas、Flutter 及反序各跑一次正常节拍。十轮使用相同原生库，累计 70,540 个实战帧采样。每轮 7,057 条关卡和录像游标均与桌面参考一致；Android 十轮的关卡、游标、分数、RNG 与调用数轨迹哈希相同。桌面参考 CSV 仅包含关卡和游标。该 demo 的桌面既有末分为 5827130，与录像头相差 30，不能把此项登记为严格录像头对齐。

| 模式 | 实战帧工作 P95，两轮 | 原生控件构建与提交 P95 |
| --- | --- | --- |
| 无控件 | 21.95～22.49 ms | — |
| ImGui 绘制列表 | 22.88～23.18 ms | 0.20～0.21 ms |
| 直接 GLES | 22.54～22.55 ms | 0.10～0.11 ms |
| Android Canvas | 22.00～22.89 ms | 在其他线程绘制 |
| Flutter | 22.24～22.84 ms | 在其他线程绘制 |

此设备的基线尚未达到实战帧基本低于 16.67 ms 的目标。各方案的整帧数据接近，不能据此给 Canvas、Flutter 排出细微性能名次。原生提交计时包含 CPU 与驱动调用，不代表 GPU 执行时间；每轮约启动后 8 秒截一次图，孤立最大值也受观察和调度影响。约游标 6390 的长帧出现在后段游戏场景。

五种模式另各跑一次后台与熄屏恢复：游戏进程未更换，两次恢复后的画外采样像素正确，完整录像轨迹哈希与基线一致，结束后返回实验启动器。另将真实 Extra 录像全速播完，39,114 条关卡和游标与桌面参考一致，末分 864641590 与参考及录像头一致，正常返回。该轮约 485 秒，含 25 秒 CPU 采样，用于逻辑与热点诊断，未纳入正常节拍性能对照。

Extra 的游戏线程用户态 CPU 采样为 1,526 条、丢失 0，导出后校验 SHA256 并成功解析。游戏库占 57.47%，Mali 驱动占 27.06%；可见 `Extended` 数值转换与运算、弹幕更新和绘制等热点。这是一个场景的样本比例，不说明 GPU 耗时，也不能解释全部长帧。对数值路径的优化仍需完整录像证明确定性。

实验中修正了上游 ImGui 后端的 BGRA 顶点色适配，以及启动器 Activity 重建时重复消费启动请求的问题。修正前的图像、错误恢复入口和损坏的首次 CPU 导出均排除。最终原生库一致，APK 的差异仅为实验启动器的一次性启动处理。

本轮验证绘制承载、画外输出、普通前后台恢复与录像执行。运行时多指动作、保存布局、练习菜单共存、连续控件动画、GPU 重建、触摸延迟和联机输入限制仍待接线。[分组结果与边界](game-runtime-probe.json) | [源码、画面、逐帧数据与 CPU 采样](game-runtime-probe.zip)

### 维护与成熟度比较

| 路线 | 已有成熟基础 | 本项目新增维护责任 |
| --- | --- | --- |
| ImGui 只负责画 | 库、绘制列表与图形后端有长期维护，本项目已有接入 | 共用控件外观与多指模型，各作加窗口合成入口；处理练习层可选初始化、资源寿命与 GL 缓存。当前定制 1.82 的升级债仍需单独处理。 |
| 直接 GLES 图集 | 图形 API 成熟，RetroArch 有同类路线 | 同样的布局与输入之外，自行维护批处理、文字或图集、裁剪及设备资源；未来增加图形后端时继续适配。 |
| Android Canvas | Android View/Canvas 与 Dolphin 的覆盖层有实际案例 | 共用一个 Android 控件层及游戏线程交接，其他平台维护对应后端；验证合成和输入归属。View 绘制仍随系统显示节拍调度。 |
| 游戏进程 Flutter | 官方 add-to-app 和多指输入能力有成熟基础 | 游戏进程增加引擎，接透明视图、输入桥、Activity 与引擎生命周期；预览控件需拆出可复用外观。其他平台的游戏宿主嵌入分别验证。 |
| 跨进程 Flutter Surface | Android 11 有平台 API | 本项目需接远端 Surface、指针与生命周期交接，处理启动器被回收后的控件恢复。此处没有本项目的已验收实现。 |

库的成熟程度、同类方案的实践和本项目接线的成熟程度分别判断。普通 ImGui `Button` 的单鼠标模型不满足多指手柄要求；绘制列表路线则可复用成熟的绘图部分。本仓库的 `Begin`、列与导航接口带本地扩展，升级需处理共用练习界面的调用方。控件外观宜使用公开绘制接口，版本相关适配集中在后端。[定制声明](../../common/third_party/imgui/imconfig.h) \| [定制实现](../../common/third_party/imgui/imgui_user.inl)

Flutter 游戏叠加有 Unity 嵌入等实际项目，不能据此判定我们选定的独立进程 SDL 接法已验证。现有 Flutter 预览包含选中、拖动、碰撞提示与缩放手柄，游戏端仍需独立的按住、切换和取消行为。[Flutter 官方接入](https://docs.flutter.dev/add-to-app/android/add-flutter-view) \| [加载与内存](https://docs.flutter.dev/add-to-app/performance) \| [Unity 嵌入案例](https://github.com/juicycleff/flutter-unity-view-widget)

绘制后端尚未选定。现有数据证明 ImGui 的九图块提交成本较低，正式选型还需计入定制版兼容、外观、层级及资源共存的维护成本。egui、LVGL 尚无本项目收益证据，当前不足以排在已测路径之前。RmlUi 不纳入触控候选，现有 th09 大厅的接入范围另行维护。

### 原生 UI 后续候选

| 方案 | 已核对的能力 | 本项目尚待验证的代价 |
| --- | --- | --- |
| egui + egui_glow | 官方提供可独立接入的 GL 绘制器，`winit` 是可选依赖；可沿现有 SDL/GLES 宿主绘制。参考 th08 使用 egui 0.37 与 wgpu，绘制和多指路由分开 | 本轮核对上游 0.38 源码，尚无本项目实测。需要 Rust 构建、C++ 接口和独立资源管理；普通控件的主指针交互不直接提供多指手柄。上游说明新版本会有破坏性接口变更，需固定版本并集中维护适配。GL 状态、颜色与合成另验。[可选依赖](https://github.com/emilk/egui/blob/0.38.0/crates/egui_glow/Cargo.toml) \| [绘制器约定](https://github.com/emilk/egui/blob/0.38.0/crates/egui_glow/src/painter.rs#L377) \| [触摸转主指针](https://github.com/emilk/egui/blob/0.38.0/crates/egui-winit/src/lib.rs#L125) \| [接口稳定性](https://github.com/emilk/egui/blob/0.38.0/README.md#state) |
| LVGL 9.6 | 官方文档明确通过多个指针输入设备处理同时触点；OpenGL 驱动可使用应用已有上下文，将 UI 输出为纹理，窗口与提交由宿主持有 | 新增控件、字体、纹理与输入适配依赖。多指归属、事件驱动输入、透明合成、资源恢复和性能均未在本项目实测。[多指](https://github.com/lvgl/lvgl/blob/v9.6.0/docs/src/main-modules/indev/pointer.mdx#multi-touch) \| [事件输入](https://github.com/lvgl/lvgl/blob/v9.6.0/docs/src/main-modules/indev/overview.mdx#event-driven-mode) \| [已有上下文接入](https://github.com/lvgl/lvgl/blob/v9.6.0/docs/src/integration/embedded_linux/drivers/opengl_driver.mdx) |
| Android View/Canvas | 已有本项目画外绘制、游戏回放及普通后台恢复证据，平台提供多指事件与视图层级 | 完整动作接线与触摸延迟另验，其他平台需要绘制适配。系统 UI 的显示调度也适用于 Canvas，游戏交换间隔为 0 不能关闭这条路径。[系统调度](https://developer.android.com/reference/android/view/Choreographer) |
| Qt Quick | 官方多点触摸区域支持独立触点集合，RenderControl 可将 UI 渲染进外部图形场景 | 需新增 Qt/QML 运行环境并接入事件与图形生命周期，目前只有文档核对，未做项目内成本测量。[多点触摸](https://doc.qt.io/qt-6/qml-qtquick-multipointtoucharea.html) \| [渲染接入](https://doc.qt.io/qt-6/qquickrendercontrol.html) |

各方案共用完整触控、合成顺序、颜色格式与资源恢复验收。保留 thprac 的作品仍需维护原 ImGui，新 UI 库的构建与资源管理属于追加成本；收益按实际功能缺口和维护工作衡量。egui 调查范围为独立绘制器，窗口与提交节拍沿现有宿主。
