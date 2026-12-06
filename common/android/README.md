# Android 游戏宿主

Flutter 启动器在同一 App 的 `:game` 进程运行 th10，游戏进程只加载 SDL 与游戏库。游戏库沿用作品目标名，当前为 `libth10.so`。资源、存档、偏好和触控布局由启动器交接，窗口、输入、音频与 GL 生命周期归宿主管理。

在 `native/` 执行 `flutter build apk --release --target-platform android-arm64`。需要 Android SDK、NDK 28.2.13676358、CMake 3.31.6 与 JDK 21。th10 运行时要求 GLES 3，启动器沿原有设备范围。最低 API 跟随 Flutter，当前为 24，实机为 Android 11 arm64。x64 构建入口尚待设备验收。

SDL 3.4.12、SDL_ttf 3.2.2、json 3.12.0 固定来源和校验值见 [CMakeLists.txt](CMakeLists.txt)。`sdl3/java` 来自同版 SDL 发布归档。JNI 类和方法通过 R8 规则保留，依赖许可随 APK 打包。发布配置统一使用 RelWithDebInfo。

触控复用现有 ImGui 1.82 与独立字体图集。编辑器与游戏帮助文案由 `node launcher/scripts/sync-native-touch.mjs` 同步。字体生成方法见 [字体说明](../../native/assets/fonts/README.md)。

实际验收与限制见[原生架构](../../docs/architecture/native-platforms-details.md#触控布局与运行时输入)。
