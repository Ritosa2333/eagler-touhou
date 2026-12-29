# Android 游戏宿主

Flutter 启动器在同一 App 的 `:game` 进程运行游戏。进程按作品加载 SDL 与对应游戏库，回收后再启动下一局。资源、存档和偏好由启动器交接，窗口、输入、音频与 GL 生命周期归游戏宿主管理。

默认 APK 构建 th10。可在作品列表中按需加入 th12 和 th15。三作合包示例为 `-PeaglerAndroidPorts=th08,th08mp,th09,th10,th10mp`。th08 和 th08mp 共用 DATA，th09 两种模式共用运行库。th10 单人和多人分别加载 `libth10.so`、`libth10mp.so`，沿用同一份 DATA。SDL、ImGui、C++ 运行库和触控在同包内共享。多人包共享房间、聊天、TLS 和传输依赖。

需要本地构建依赖时，可在用户的 `gradle.properties` 中填写下列路径，或为单次构建传入 `-P名称=绝对路径`。未设置的项沿用对应 CMake 目标的查找方式。

- th02 用 `TH98PORT_DIR` 指向 th98port 源码目录。需要从源码构建 zlib 1.4 时，用 `FETCHCONTENT_SOURCE_DIR_ZLIB` 指向解压目录。
- th03 用 `TH03_SOURCE` 指向该作锁定版本的 th98port Git 工作树或 Git 导出归档。
- 需要 wasm2c 的目标用 `WABT_ROOT` 指向构建机的 WABT 安装目录，包含 `bin/wasm2c`、头文件和运行库源码。

接入作品时，在[运行库目录](assets/android-runtimes.json)登记目标、房间身份策略及原生入口支持的参数。Gradle、CMake 和安装后的宿主读取同一份目录。启动器按作品和单人或多人模式选库。离线看多人录像时传 `--replay`，联机时传 `--room-json` 并校验运行库身份。th10 沿用原触控会话目录，以便接收升级前未处理的偏好回执。

th11、th12 和 th15 按组件导入资源。以 th11 为例，在详情页选择「导入」安装含原版 DAT、Ogg 曲目和语言包的 ZIP。已有 DAT 时可以单独导入 thcrap 语言包。下次启动时按「游戏语言」设置加载，选择日本語使用原版文本。

th12 的作品目标将数据表打包为 `native-th12-tables.bin`，宿主按运行库清单挂载。th12 和 th15 支持 1 倍和 2 倍渲染，默认值取自[产品目录](../contracts/product-catalog.mjs)。两作录像默认按正常速度播放，全速验算传 `--uncapped`。th12 的 `--replay` 只接受存档下 `replay/` 中的文件名。

用 `node launcher/scripts/prepare-native-runtime.mjs android-<library>-room PACKAGE TARGET` 从兼容包生成房间身份清单。`<library>` 取[运行库清单](assets/android-runtimes.json)中支持房间的库名。共用入口 th09 使用 `android-th09-room`，独立入口 th10mp 使用 `android-th10mp-room`。两种入口都核对多人产品和目标平台。Gradle 接收 `-PeaglerTh09RoomManifest`、`-PeaglerTh10mpRoomManifest` 等对应属性和 `-PeaglerAndroidRoomDeps`。共用依赖目录含打过补丁的 `libdatachannel/`，每个 Android ABI 下有 `openssl/` 和 `curl/`。

Flutter 校验 DATA 和运行包身份，再向 Relay 发送准备。游戏通过共用宿主报告就绪、接手房间连接并转发聊天。Binder 通知正常退出和进程异常退出。th09 和 th10mp 的双原生双人房通过 N4 建立 ENet 连接，直连失败时使用 Swarm UDP。

启动器按运行库目录生成单人和多人设置。判定点、同步和音乐按本次启动快照传递。th09 和 th11 支持流式 OGG，th08、th08mp、th10 和 th10mp 还支持全量解码。使用 `resourceComponents` 的作品在缺少外部音乐目录时关闭音乐。若曲目在 DATA 中，另设 `embeddedMusic`，这样单独挂载语言包时仍可播放内置音乐。选择关闭音乐时两种来源均传 `--no-music`。音乐导入与实机听音单独验收。

在 `native/` 执行 `flutter build apk --release --target-platform android-arm64`。应用使用 Android SDK 36、NDK 28.2.13676358、CMake 3.31.6、JDK 21 与 Node.js 22.18 以上版本。当前锁定的 JNI 插件还需要 SDK 35 和 CMake 3.22.1。th10 运行时要求 GLES 3，启动器沿原有设备范围。最低 API 跟随 Flutter，当前为 24，实机为 Android 11 arm64。x64 构建入口尚待设备验收。

[Android 构建配置](CMakeLists.txt)固定 SDL 3.4.12 和 SDL_ttf 3.2.2 的来源及校验值。[NativeJson.cmake](../cmake/NativeJson.cmake) 固定 Android 使用的 json 3.12.0。`sdl3/java` 来自同版 SDL 发布归档。JNI 类和方法通过 R8 规则保留，依赖许可随 APK 打包。发布配置统一使用 RelWithDebInfo。

验收 APK 时用 `python common/android/check-apk.py APK --readelf LLVM_READELF --abi arm64-v8a --runtime th08 --runtime th08mp --runtime th09 --runtime th10 --runtime th10mp --cmake-build BUILD_DIR`。指定同一 ABI 的构建目录与实际运行库。Gradle 构建用该 ABI 含 `CMakeCache.txt` 的目录，检查器按其中的 `CMAKE_LIBRARY_OUTPUT_DIRECTORY` 查找未剥离的库。检查器比对 Flutter 启动参数、Build ID、未剥离符号和动态依赖，并报告各库体积。运行库的 ELF 记录名必须与 APK 中的库名一致，且须导出 SDL 宿主实际调用的 `SDL_main`。需要 SDL_image 的作品共用 `libSDL3_image.so`，检查器按 `IMG_Load_IO` 核对解码入口归属。

保留构建时的许可原件。检查器按构建目录的 `android-licenses.tsv` 逐份核对原件与 APK 中的文件。目标在 `EAGLER_ANDROID_LICENSES` 声明专用文件，同名文件逐字节相同时共用一份。仅 LF 与 CRLF 换行不同时，额外的原件以 SHA-256 后缀区分，分别核对。正文不同会使配置失败。显式空字符串只表示该目标没有单独打包的声明，报告显示空列表，不能证明已审清全部依赖。只有 APK 时用 `--require-shared-fonts` 替代 `--cmake-build`，私有符号和许可来源未核，`licenseSources` 为 `null`。

SDL_ttf、FreeType 和 HarfBuzz 共用一份动态库。ImGui 通过这份库访问 FreeType，HarfBuzz 只供库内使用。升级后实机核对游戏文字、触控和聊天。

Android 宿主在窗口与 Surface 创建时请求当前分辨率的最高刷新率。关闭「高帧率」时由游戏限制画面为每秒 60 帧，屏幕请求不变。API 30 起使用 `Surface.setFrameRate`，较早版本使用窗口偏好。默认交换间隔为 `1`。实际刷新率和显示间隔由设备采样验收。[平台约定](../../docs/adaptation/presentation.md#原生画面提交)

启动器在打开和返回前台时检查系统刷新率上限。若系统公开的上限低于当前分辨率支持的最高档，提示前往显示设置。读不到上限时跳过提醒。游戏限帧和屏幕临时降频不触发提醒。

「刷新率兼容模式」默认关闭，全作共用。开启后，游戏在前台绘制一个 64 × 64 的私有虚拟屏，退到后台即释放。虚拟屏只显示自身内容。部分设备的画面间隔会更均匀，也可能增加输入延迟和耗电。

th08、th10、th11、th12 单机开启高帧率后可切换「自适应」，默认开启。共用调度器根据近期渲染完成和合成取帧时间调整开工时刻。关闭自适应沿用各作原高刷节奏。锁 60 帧、全画面前缓冲、录像和联机不启用自适应。th10 默认开启高帧率，实际降到约 60 Hz 时停止补绘，恢复高刷后继续。

th10 稳定档、th11、th12 和 th15 单机常速锁 60 帧并开启垂直同步时，共用 `SdlPresentationPacer` 安排等待和步进。约 60 Hz 时每次刷新安排一帧，120 Hz 时每两次刷新安排一帧。90 Hz 等非整数倍或定时呈现不可用时，按单调时钟的绝对时刻等待，避免反复执行空循环。90 Hz 下正常的 11.11 ms 和 22.22 ms 交替也会触发浮层的 20.83 ms 长间隔计数。

全画面前缓冲直接更新主画面，可能撕裂。设备无法启用时回到普通合成。自机前缓冲仅供实验，常规构建不声明 `playerFrontBuffer` 能力，旧设置也不会启用它。录像入口沿用原节拍。

手动关闭同步时，th08、th10mp 和 th11 使用共用调度器，按合成期限安排绘制。设备不支持时回退到软件计时。th09 在逻辑步进时结合回滚进度计算等待，避免叠加第二次等待。请求高刷只改变系统显示偏好，th09 的实验性中间帧仍默认关闭。[实验索引与恢复补丁](../../archive/android-unsynchronized-20261208/README.md)

触控复用现有 ImGui 1.82 与独立字体图集。用 `node launcher/scripts/sync-native-touch.mjs` 同步文案，用 `node launcher/scripts/sync-touch-utility-icons.mjs` 从 Lucide SVG 更新原生旋转与设置图标。字体见[生成说明](../../native/assets/fonts/README.md)。

th10、th11、th12 和 th15 右下角可查看显示间隔、最近 3 秒峰值和长间隔次数，齿轮菜单的“显示帧时间”控制本次会话。读数来自 EGL 实际呈现时间，通常延后约 0.2 秒。长间隔按目标帧周期的 1.25 倍计数。锁 60 帧时阈值约 20.83 ms，高帧率时跟随实际刷新率。设备未提供时间戳时显示“无显示时间”。浮层不拦截触控，全速回放不采样。采样每帧最多查询 4 次，队列与历史有界，关闭浮层后停止查询，不写文件或创建线程。[显示记录核验](../../archive/android-display-hud-20261208/README.md)

设备验收包使用 Android SDK 的 `Instrumentation`，与正式 APK 的依赖隔离。从 `native/android/` 构建 `gradlew assembleReleaseAndroidTest -Ptarget-platform=android-arm64`，分别安装正式包与验收包。验收沿真实启动器启动游戏，由外部 UI 自动化操作，帧时落在 App 私有目录。

检查退出回执时，用 th10 连开两局，第一局从齿轮菜单退出，第二局按一次系统返回。确认两次都先出现 `Game main returned 0`，再回到原作品详情。两局须各有自己的帧记录和音量会话编号。输入法可见时先由输入法处理返回。宿主收到返回后向 SDL 请求退出，若游戏线程 5 秒仍未结束则关闭页面，保留失败回执。

设备验证统一使用工具链内 Android SDK 的 `adb`，通过 `adb server-status` 核对常驻服务的路径、版本和 USB 后端。先使用 SDK 默认后端，设备兼容配置与分项证据放在归档中。

验收包的 `game` 参数选择已实现帧时采集的作品，默认 `th10`。`sessions` 指定至少一局，收到本局 `exit` 通知后再开始下一局。验收包核对实际启动作品，按该局的触控和回执路径留证，退出后检查新采集的帧时文件含有样本。th10 普通游戏可传入 `inputLatency`（`stable`、`adaptive` 或 `front`）覆盖本次启动快照。测试录像时省略该参数。

录像先经现有界面导入，再向 `com.touhouonline.touhouonline.test/com.touhouonline.touhouonline.NativeGameDiagnostics` 传入 `replayName`、`stage` 和 `unpacedReplay`。`replayName` 使用入库后的文件名。关卡由调用方明确指定，复用现有 `--stage`，与 Web 的元数据检查和选关分工一致。th10 显式全速验算使用交换间隔 0 并跳过宿主等待；正常速度回放接入 Web 与原生共用的游戏循环，固定 60 Hz 逻辑，高刷额外帧沿已有预测绘制。录像上限与计时采样按实际呈现计数。可选 `limit60` 覆盖本次启动快照，存储偏好不变；退出后回收新的帧时与呈现记录。

th10 启用 `frameTimes` 或 `--frame-times FILE` 时，额外写入 `FILE.present.csv`，记录同一单调时钟下的回调起点、交换调用、GPU 完成、合成锁存和显示扫描开始时间。后者依赖 `EGL_ANDROID_get_frame_timestamps`，不支持、未返回及查询失败分别记录。采集到 120 秒、30,000 次交换或进入后台时停止，由后台线程写出，正常关闭时补写；普通启动不采集。交换阻塞计入回调墙钟耗时，可用交换起止时间单独识别。其他 GL 调用也可能等待缓冲或 GPU，扣除交换调用不等于实际 CPU／GPU 执行耗时。历史 CSV 的 `pacing_wait_ns` 列沿用，当前直接 SDL 交换时为 `0`。回调到显示的差值是软件代理量，不能作为触摸到发光的延迟。[历史采样格式](../../archive/android-cadence-20261207/README.md)

实际验收与限制见[2026 年 12 月触控验证](../../archive/native-platform-audit-20261130/native-platforms-details.md#触控布局与运行时输入)。
