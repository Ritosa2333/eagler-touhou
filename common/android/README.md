# Android 游戏宿主

Flutter 启动器在同一 App 的 `:game` 进程运行 th10，游戏进程只加载 SDL 与游戏库。游戏库沿用作品目标名，当前为 `libth10.so`。资源、存档、偏好和触控布局由启动器交接，窗口、输入、音频与 GL 生命周期归宿主管理。

在 `native/` 执行 `flutter build apk --release --target-platform android-arm64`。需要 Android SDK、NDK 28.2.13676358、CMake 3.31.6 与 JDK 21。th10 运行时要求 GLES 3，启动器沿原有设备范围。最低 API 跟随 Flutter，当前为 24，实机为 Android 11 arm64。x64 构建入口尚待设备验收。

SDL 3.4.12、SDL_ttf 3.2.2、json 3.12.0 固定来源和校验值见 [CMakeLists.txt](CMakeLists.txt)。`sdl3/java` 来自同版 SDL 发布归档。JNI 类和方法通过 R8 规则保留，依赖许可随 APK 打包。发布配置统一使用 RelWithDebInfo。

Android 宿主在窗口与 Surface 创建时声明目标刷新率：限制 60 帧时请求 60 Hz，关闭限制时请求当前分辨率的最高刷新率，上限为 240 Hz。API 30 起使用 `Surface.setFrameRate`，较早版本使用窗口偏好。实际呈现按设备采样验收，软件节拍和交换间隔 0 分别控制。[高刷实测与后续实验](../../archive/android-high-refresh-20261206/README.md)

60 帧 Swappy 实验默认关闭。在 `native/android/` 构建时传入 `-PeaglerAndroidSwappy=ON`，接入固定版 Google Frame Pacing 2.1.3。它参考显示节拍控制提交与排队，交换间隔仍核验为 0。开启时由 Swappy 负责等待，宿主不再叠加限帧；关闭 60 帧限制或全速回放时使用原有路径。依赖由 CMake 按校验值获取，许可随实验包打包。[实测与适用范围](../../archive/android-pacing-20261207/README.md)

实验通过公开 EGL 接口提交，SDL 继续持有窗口、上下文和事件生命周期，不修改 SDL。渲染线程先处理 SDL 事件，再取得当前 EGL 表面；前台恢复重置帧调度，退出先销毁调度器。此路径要求原生 EGL，与其他 EGL 实现不匹配时回到软件节拍。

触控复用现有 ImGui 1.82 与独立字体图集。触控文案由 `node launcher/scripts/sync-native-touch.mjs` 同步。字体生成方法见 [字体说明](../../native/assets/fonts/README.md)。

设备验收包使用 Android SDK 的 `Instrumentation`，与正式 APK 的依赖隔离。从 `native/android/` 构建 `gradlew assembleReleaseAndroidTest -Ptarget-platform=android-arm64`，分别安装正式包与验收包。验收沿真实启动器启动游戏，由外部 UI 自动化操作，帧时落在 App 私有目录。

设备验证统一使用工具链内 Android SDK 的 `adb`，通过 `adb server-status` 核对常驻服务的路径、版本和 USB 后端。先使用 SDK 默认后端，设备兼容配置与分项证据放在归档中。

录像先经现有界面导入，再向 `com.touhouonline.touhouonline.test/com.touhouonline.touhouonline.NativeGameDiagnostics` 传入 `replayName`、`stage` 和 `unpacedReplay`。`replayName` 使用入库后的文件名。关卡由调用方明确指定，复用现有 `--stage`，与 Web 的元数据检查和选关分工一致。可选 `limit60` 覆盖本次启动快照，存储偏好不变；退出后回收新的帧时与呈现记录。

th10 启用 `frameTimes` 或 `--frame-times FILE` 时，额外写入 `FILE.present.csv`，记录同一单调时钟下的回调起点、交换调用、GPU 完成、合成锁存和显示扫描开始时间。后者依赖 `EGL_ANDROID_get_frame_timestamps`，不支持、未返回及查询失败分别记录。采集到 120 秒、30,000 次交换或进入后台时停止，由后台线程写出，正常关闭时补写；普通启动不采集。Swappy 的主动等待单列为 `pacing_wait_ns`，从回调工作耗时中扣除；其余交换阻塞仍计入工作耗时。回调到显示的差值是软件代理量，不能作为触摸到发光的延迟。[节拍候选与分析](../../archive/android-cadence-20261207/README.md)

实际验收与限制见[原生架构](../../docs/architecture/native-platforms-details.md#触控布局与运行时输入)。
