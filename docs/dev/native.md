# 原生启动器开发

玩家在启动器选择作品和模式，确认资源、设置与房间。启动器把本次所需的数据交给游戏，退出后接收结果并恢复发起页面。游戏与宿主负责局内推进、手柄采样和声音输出。先看[运行边界](../design/runtime.md)，联机身份和确认进度见[联机设计](../design/netplay.md)。

## 本地运行

以下命令在仓库根目录开始。先准备 Flutter 和目标平台工具链。上一次 Windows 截图对照用 Flutter 3.50.1，升级时须[复验兼容性](#兼容性复验)。

```sh
cd native
flutter pub get
flutter analyze
flutter test --concurrency=1
flutter run -d windows
```

先确认书架可见，打开详情再返回。要验证进入游戏，另按[构建指南](../design/delivery.md#原生构建)准备程序和游戏数据。Windows 可在解压目录运行 `./touhouonline.exe 'https://touhouonline.com/?game=th07'`。Android 可用 `touhouonline://open/?game=th07`。邀请链接保留原来的 `j` 参数。进入后检查返回目的地、筛选和滚动位置。

## 平台与产物

| 平台 | 构建与运行 | 证据边界 |
| --- | --- | --- |
| Windows | 在 Visual Studio 安装桌面 C++、对应的 ATL 和 Windows SDK。启用插件目录链接，准备 NuGet CLI 和 WebView2 Runtime。运行 `flutter build windows --release`，分发整个 `build/windows/x64/runner/Release/` | 有 x64 本机样本。跨网、设备和新版本仍需另验 |
| Android | [运行库选择与组包](common.md#android-游戏宿主)由 [Gradle 工程](../../native/android/app/build.gradle.kts)读取运行库配置。游戏在同一应用的独立进程运行 | 区分[验包和真机操作](testing.md#android-真机)。曾在 Android 11 验证 th11 导入、进入第一面、后台恢复和退出 |
| Linux | `flutter build linux --release`，分发 `build/linux/<架构>/release/bundle/`。需要 GTK、系统钥匙串、GStreamer、WPE WebKit 及其后端 | 已有桌面启动服务接线，编译、账号、声音和回房仍需实机验证 |
| macOS 与 iOS | 在 Mac 上分别运行 `flutter build macos --release` 与 `flutter build ios --release --no-codesign` | 已有 Runner 与权限配置。仍需签名、真机验收和游戏接入 |

[平台配置记录](../../native/docs/evidence/platform-configuration.json)只证明当时的静态配置。[平台实测明细](../../archive/native-platform-audit-20261130/native-platforms-details.md)区分设备、模式与版本。排查 Linux 插件依赖或 Apple 权限时，可查[当时的环境配置](https://github.com/Ritosa2333/eagler-touhou/blob/1a062ecceda31371e82c78829b886c23245fd4bc/native/docs/platforms.md#对应平台构建)，版本以[工程锁定文件](../../native/pubspec.lock)为准。

### 书架有作品却不能启动

先分清作品可见、模式可用、程序已安装、资源匹配这几个条件。

1. [目录生成器](../../native/tools/generate-catalog.mjs)按产品目录和站点发布清单选择作品与模式。桌面和 Android 的启动参数由[原生启动契约](../../common/contracts/native-launch.mjs)提供。检查 `assets/game_catalog.json` 中的作品、模式与可选能力。
2. [桌面入口](../../native/lib/features/game/data/desktop_runtime.dart)在启动器旁的 `native-runtime/<产品>/bin/` 查找程序。没有共用启动参数时，需有 `native-build.json` 或 `native-runtime.json`，核对产品、架构、入口、大小和摘要后才按基础参数启动。缺少多人包时不会改开普通版。TH09 的两个模式明确共用一个程序。Android 另查所装包内的运行库与模式。
3. 在详情导入资源。[资源存储](../../native/lib/features/game/data/game_resources.dart)与[压缩包读取](../../native/lib/features/game/data/game_resource_zip.dart)负责选择文件和验证内容。核对当前作品允许的文件名、字节数和 SHA-256。用户存档与录像走[独立目录](../../native/lib/features/game/data/game_user_files.dart)。
4. 联机还要核对房间版本和传输能力。`bin/native-room.json` 的 `webRtc: false` 限制玩家加入双席原生 UDP 对局。旁观走独立流。旧包缺声明时由宿主协商。检查[准备和开局处理](../../native/lib/features/room/presentation/room_commands.dart)，不要用 DLL 名推断能力。

### 什么时候重新生成目录

以下命令在 `native/` 运行。修改后检查 `assets/game_catalog.json` 的实际差异。

- 桌面端用 `node tools/generate-catalog.mjs --refresh-launch` 从原生启动契约更新 `settings.nativeLaunch` 和 `settings.desktopLaunch`。用已选发行目录和 `common/contracts/` 就能运行，作品、模式、资源身份、房间选项和封面保持原样。
- Android 端用 `node tools/generate-catalog.mjs --refresh-android` 更新登记库的启动参数。按现有库名、目标和房间策略核对登记，保留各库的源码目录与设备依赖。新增库时先在 Android 清单登记，更新后按发行流程复核清单摘要。
- 更换发布清单或调整作品范围时，运行 `bun tools/generate-catalog.mjs <站点发布清单>`。核对作品、模式、封面和输入预设。全量生成还读取 `native/docs/evidence/web/` 下网页样本的 `touchGeometry`。
- 更新通关机体名称或符卡关卡表时，运行 `node tools/generate-progress-catalog.mjs`。

联机版本变更还要核对安装收据和跨端握手，见[原生运行包准备](../design/delivery.md#原生运行包准备)。

## 状态归属

从[启动入口](../../native/lib/main.dart)沿[路由](../../native/lib/app/router.dart)找到所在功能。界面和控制器放在功能自己的 `presentation/`，业务对象与接口放在 `domain/`，网络、存储和文件编解码放在 `data/`。只画界面的功能无需新建空目录。

| 改动 | 从哪里找状态 | 最容易漏掉的操作 |
| --- | --- | --- |
| 启动、输入和音量 | [GameLaunchService](../../native/lib/features/game/presentation/game_launcher.dart)组装这一次的设置与文件，[音量会话](../../native/lib/features/game/data/game_volume_session.dart)区分拖动与确认 | 启动中退出页面，旧进程晚回音量，紧接着再开一局 |
| 大厅与房间 | [大厅](../../native/lib/features/lobby/)维护目录与筛选，[房间](../../native/lib/features/room/)维护成员、席位与本局。[交接](../../native/lib/features/room/presentation/room_handoff.dart)核对局次和接收者 | 换座后收到旧确认、断网漏收开局、退出旁观后再进、同房再开 |
| 设置与身份 | [通用存储](../../native/lib/core/storage/)分开普通偏好与安全会话。选项含义和存储键由使用它的功能维护 | 同一个设置分别从详情、房间和游戏返回后读取。区分主动共享和仅本作生效 |

公共控件和排版见[原生界面](native-ui.md)。[架构测试](../../native/test/architecture_test.dart)检查依赖方向、已有例外、平台访问与文件归属。旧例外记录历史依赖。调整结构时，用真正受影响的入口复验。

## 测试布局

启动器单元与界面测试在 [native/test](../../native/test/) 对应功能目录。游戏行为和跨作品预期归入[仓库测试](../../tests/)。下面命令均在 `native/` 运行。

| 要验证的行为 | 命令与输入 |
| --- | --- |
| 开局、退回、音量回执 | `flutter test test/game/desktop_game_session_test.dart test/game/native_game_session_test.dart test/game/game_volume_session_test.dart --concurrency=1` |
| 游戏退出后立即重开 | 在 Linux 运行 `flutter test test/game/desktop_game_exit_test.dart`。覆盖子进程仍持有输出管道、旧局消息晚到的情况。其他平台会跳过 |
| 换座、准备和重连 | `flutter test test/room/room_controller_test.dart test/room/room_session_test.dart --concurrency=1`。本机真实协议样例还需安装 Relay 依赖并设置 `TOUHOU_VERIFY_RELAY_ROOMS=1` |
| 资源与存档往返 | `flutter test tools/verify_game_data_test.dart tools/verify_game_files_test.dart --concurrency=1`。用隔离副本指定 `TOUHOU_CAPTURE_TH06_DATA`、`TOUHOU_CAPTURE_TH09_SCORE`、`TOUHOU_CAPTURE_TH09_REPLAY` 和仓库外的 `TOUHOU_CAPTURE_SCRATCH`。另配 `TOUHOU_CAPTURE_RELEASE_ZIP` 与 `TOUHOU_PACKAGE_MANIFEST` 才会执行压缩包与站点清单检查 |
| 文案和设置 | `node tools/sync-localizations.mjs --check` 比对三语词库与 ARB。改动后通过同一脚本生成，运行 `flutter gen-l10n` 和 `flutter test test/appearance/launcher_language_test.dart` |

## 兼容性复验

[Windows 入口](../../native/windows/runner/main.cpp)启用高性能 GPU 并关闭 Impeller。历史样本出现过白屏，同一应用切到 Skia 后恢复，触发条件尚未稳定复现。改渲染器前，在原设备对比同一应用的启动、拖动四边一分钟、最小化恢复及横竖窗口往返。[性能与耗电取舍](../../native/archive/performance-20261128/report.md) | [渲染与退出记录](../../native/archive/performance-audit-20261128/report.md)

升级 Flutter 或网页插件时核对 [Windows 构建](../../native/windows/)中的兼容补丁与哈希。验证同一图形适配器上的网页纹理，确认关闭页面和退出进程不会继续访问销毁的引擎。分别运行 `flutter test integration_test/desktop_window_test.dart -d windows` 和 `flutter test integration_test/account_window_test.dart -d windows`。前者调整测试窗口，后者以游客身份访问正式站。只运行容器范围不能证明网页正文正确。
