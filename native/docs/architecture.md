# 原生启动器架构

`native/lib` 采用 **feature-first + MVVM + Repository**：一个功能的页面、状态、协议与存储在同一个目录里，依赖方向单向向内，规则由 `test/architecture_test.dart` 在每次 `flutter test` 中执行。改一个功能，只需要打开一个目录；加一个功能，复制同一套三层形状。

## 目录

```text
lib/
  main.dart                    # 22 行，只调用 bootstrapLauncher
  app/
    bootstrap.dart             # 窗口、Shader 预热、启动参数、ProviderContainer
    app.dart                   # LauncherApp、MaterialApp.router、主题
    router.dart                # GoRouter 单实例与全部路由
    providers.dart             # keyValueStore / sessionStore / accountApi
    shell/                     # 主框架、工作区、根标签、侧栏、主页
  core/
    network/                   # createLauncherDio
    storage/                   # KeyValueStore、SessionStore
  shared/
    domain/                    # Game、目录模型、RoomRelay 与房间通用类型
    ui/                        # launcher_controls、房间动作标签
  features/
    account/presentation/      # AccountSession、头像、摘要、关系入口
    appearance/                # 偏好、背景、语言、壁纸、Prism、渲染
    game/presentation/         # 游戏设置页与 GameSettingsController
    inbox/presentation/        # 公告、私信、未读，三个 controller
    library/presentation/      # 书架、BookState、收藏、最近游玩
    lobby/                     # domain / data / presentation
    room/                      # domain / data / presentation
  l10n/                        # gen-l10n 输出与 ARB
```

根目录的页面与服务（`room_page.dart`、`lobby_page.dart`、`game_detail.dart`、`account_api.dart`、`cloud_save_page.dart` 等）读取 feature 与 shared 的公开类型，是下一批纵切对象。

## 分层

```text
presentation ──→ domain ←── data
       ↘                    ↙
            core / shared
```

| 层 | 内容 | 约束 |
| --- | --- | --- |
| `domain` | 实体、Repository 接口、值对象 | 纯 Dart；不 import Flutter、dio、`dart:io`、存储 |
| `data` | WebSocket 分帧、站点清单、存储 key | 实现 domain 接口；`dart:io`、dio、JSON 只在这里 |
| `presentation` | 页面、组件、controller、状态 | 不 import dio、存储包；不 import 其他 feature 的 `data` |
| `core` | Dio 工厂、`KeyValueStore`、`SessionStore` | 不 import `features/` |
| `shared` | 跨 feature 的稳定类型与组件 | 不 import `features/` |

没有业务规则的 feature 可以只有 `presentation/`，不建空 `domain/`。

## 房间与大厅

`room` 与 `lobby` 是三层的完整样例。

- `domain/`：模型与 `RoomRepository`、`LobbyRepository`。
- `data/`：`SocketRoomRepository`、`SocketLobbyRepository`，持有 `dart:io` 连接、JSON 分帧、站点清单与成员标识存储。
- `presentation/`：`RoomController`、`LobbyController` 持有准入、重连、观战、席位与成员释放。连接生命周期由 sealed 状态表达：房间是 `RoomPhase`（`RoomConnecting` / `RoomReconnecting` / `RoomLive` / `RoomClosed`），`RoomLive` 内含 `RoomRole`；大厅是 `LobbyViewState`（`LobbyLoading` / `LobbyLive` / `LobbyOffline` / `LobbyUnconfigured`）。
- `RoomSession`、`LobbyDirectory` 是各约 80 行的 `ChangeNotifier` 适配器，让页面和测试用单个 `Listenable` 订阅 controller。

房间和大厅的 controller 测试用 fake repository 覆盖准入、掉线、终止码、观战、重连与成员释放；观战入口、房间选项与观战交互在 `room_page_test.dart`、`lobby_page_test.dart` 中回归。

## 状态与依赖注入

- `app/providers.dart` 提供 `keyValueStoreProvider`、`sessionStoreProvider`、`accountApiProvider`。`bootstrapLauncher` 在 `ProviderContainer` 中读取它们，并以 `UncontrolledProviderScope` 挂载应用。
- 各 feature 的 controller 是 `ChangeNotifier`，视图通过 `ListenableBuilder` 读取；滚动位置与可见性经回调注入，controller 不持有 `BuildContext`。
- 外部依赖（`AccountApi`、`KeyValueStore`、Repository）由构造器注入，测试以 fake 替换。

## 存储

- `KeyValueStore`（`core/storage/key_value_store.dart`）封装 `SharedPreferencesAsync`，是 `shared_preferences` 在 `lib/` 里的唯一入口。偏好、收藏、最近游玩、消息高亮、输入配置、大厅成员标识都通过它读写；key 与编码留在各自 feature。
- `SessionStore`（`core/storage/session_store.dart`）封装 `FlutterSecureStorage`，保存账号会话 cookie。`AccountApi` 以 `SessionStore` 保存和恢复会话。
- 测试用 `SharedPreferencesAsyncPlatform` 的内存实现与 `FlutterSecureStorage.setMockInitialValues` 驱动同一套代码路径。

## 测试布局

```text
test/
  architecture_test.dart       # 结构规则
  account/    appearance/    app/    cloud_save/    game/
  inbox/      library/       lobby/  network/       room/
```

测试目录与 `lib/features` 一一对应；`app/` 放导航、壳层、字体、文字缩放、站点链接与总装配的 `widget_test.dart`（同时是各测试共用的夹具库）。新测试放进所属 feature 目录，`test/` 根只保留 `architecture_test.dart`。

## 架构规则

`test/architecture_test.dart` 检查：

- `main.dart` ≤ 150 行。
- 14 个旧门面与 `lobby_directory.dart`、`room_session.dart` 的旧路径不存在；`lib/` 内没有只含 `export` 的文件（生成的 l10n 汇总除外）。
- 测试只放在 feature 目录。
- `core/`、`shared/` 不 import `features/`。
- feature 之间只 import 对方的 `domain`；既有的跨 feature 引用在测试内以“导入方 → 被导入方”逐条登记，新增一条即失败，解决后必须从登记中删除。
- `domain` 与 `shared/domain` 不 import Flutter、dio、存储、`dart:io`。
- `presentation` 不 import dio、存储包或其他 feature 的 `data`，`dart:io` 仅限登记的三个文件。
- `HttpClient`、`WebSocket.connect`、`Dio(` 只在 `core/network` 与 `features/*/data` 构造；`dio` 只在 `core/network`、`data` 与 `account_api.dart` 出现；`shared_preferences` 与 `flutter_secure_storage` 只在 `core/storage` 出现。
- 单文件 ≤ 400 行；超过的文件以当前行数为上限登记，只降不升，降到 400 行以内即移出登记。

## 新增功能

1. 在 `features/<name>/` 下按需建 `domain/`、`data/`、`presentation/`。
2. Repository 接口放 `domain`，实现放 `data`，controller 放 `presentation` 并接收接口。
3. 键值与会话持久化走 `KeyValueStore` 与 `SessionStore`；HTTP 走 `createLauncherDio`。
4. 测试放 `test/<name>/`，controller 用 fake repository。
5. 跨 feature 共用的类型提到 `shared/`，不 import 对方的 `presentation`。
6. 路由在 `app/router.dart` 登记，路径与深链保持稳定。

## 后续

下面是沿同一套结构继续纵切的对象，每项都是独立的一次迁移：

- 房间页与大厅页直接读取 `RoomPhase`、`LobbyViewState`，完成后 `RoomSession`、`LobbyDirectory` 的兼容 getter 随之消失。
- `AccountSession`、`MessageHighlights`、inbox 与 `GameSettingsController`、`BookState`、`LobbyController`、`RoomController` 注册为 Riverpod provider，`LauncherApp` 的服务装配改为 provider override。
- 根目录的页面与服务按 feature 归位：`cloud_save`、`th09`、`game` 详情与导入、`account_api.dart` 的传输细节进入 `data/`。
- `BookCategory` 的图标与标签移到 `presentation`，`shared/domain/game.dart` 成为纯 Dart。
- 400 行上限登记中的 19 个文件逐个拆分，登记表随之清空。
- 跨 feature 登记里的账号会话、头像、启动器背景与房间会话类型提到 `shared/`。
