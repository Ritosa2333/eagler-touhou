# 原生启动器架构

`native/lib` 采用 **feature-first + MVVM + Repository**：一个功能的页面、状态、协议与存储在同一个目录里，依赖方向单向向内，规则由 `test/architecture_test.dart` 在每次 `flutter test` 中执行。改一个功能，只需要打开一个目录；加一个功能，复制同一套三层形状。

## 目录

```text
lib/
  main.dart                         # 只调用 bootstrapLauncher
  app/
    bootstrap.dart                  # 窗口、Shader、启动参数、ProviderContainer
    app.dart                        # LauncherApp、MaterialApp.router、主题
    router.dart                     # GoRouter 单实例与全部路由
    providers.dart                  # keyValueStore / sessionStore / accountApi
    launcher_navigation.dart        # 路径助手、转场、分支布局
    shell/                          # 主框架、工作区、根标签、侧栏、主页、顶栏
  core/
    network/                        # Dio 工厂、网络诊断
    storage/                        # KeyValueStore、SessionStore
    platform/                       # 桌面窗口
  shared/
    domain/                         # Game、目录模型、RoomRelay 与房间通用类型
    ui/                             # 启动器主题、token、控件与房间动作标签
  features/
    account/                        # data: AccountApi；domain: 资料；presentation: 会话与页面
    appearance/presentation/        # 偏好、背景、语言、壁纸、渲染
    cloud_save/                     # data: 云存档编解码；presentation: 页面与比较
    game/                           # data: 资源/偏好/输入；domain: 进度；presentation: 详情与设置
    inbox/presentation/             # 公告、私信、未读与三个 controller
    library/presentation/           # 书架、BookState、收藏、最近游玩
    lobby/                          # domain / data / presentation（目录、大厅页）
    network/presentation/           # 网络检测对话框
    room/                           # domain / data / presentation（会话、房间页、聊天）
    site/presentation/              # 站点文案与设置抽屉导航
    th09/                           # domain: 评分；data: 录像匹配；presentation: 卡片与榜
  l10n/                             # gen-l10n 输出与 ARB
```

`lib/` 根目录只保留 `main.dart`。页面、传输与平台代码都按 feature 或 `app` / `core` / `shared` 归位。

启动器的主题、颜色、字体、动效和基础控件集中在 `shared/ui/`；Material 只作为渲染底座，`test/architecture_test.dart` 禁止重新引入 `prism_ui`。

## 分层

```text
presentation ──→ domain ←── data
       ↘                    ↙
            core / shared
```

| 层 | 内容 | 约束 |
| --- | --- | --- |
| `domain` | 实体、Repository 接口、值对象 | 纯 Dart；不 import Flutter、dio、`dart:io`、存储 |
| `data` | WebSocket、HTTP、站点清单、存储 key、文件编解码 | 实现 domain 接口；`dart:io`、dio、JSON 只在这里 |
| `presentation` | 页面、组件、controller、状态 | 不 import dio、存储包；不 import 其他 feature 的 `data`（既有跨层依赖登记在架构测试中） |
| `core` | Dio、诊断、键值/会话存储、桌面窗口 | 不 import `features/` |
| `shared` | 跨 feature 的稳定类型与组件 | 不 import `features/` |

没有业务规则的 feature 可以只有 `presentation/`，不建空 `domain/`。

## 房间与大厅

`room` 与 `lobby` 是三层的完整样例。

- `domain/`：模型与 `RoomRepository`、`LobbyRepository`。
- `data/`：`SocketRoomRepository`、`SocketLobbyRepository`，持有 `dart:io` 连接、JSON 分帧、站点清单与成员标识存储。
- `presentation/`：`RoomController`、`LobbyController` 持有准入、重连、观战、席位与成员释放。连接生命周期由 sealed 状态表达：房间是 `RoomPhase`，大厅是 `LobbyViewState`。`RoomSession`、`LobbyDirectory` 是薄 `ChangeNotifier` 适配器；`room_page`、`lobby_page` 同目录。

## 状态与依赖注入

- `app/providers.dart` 提供 `keyValueStoreProvider`、`sessionStoreProvider`、`accountApiProvider`。
- 各 feature 的 controller 是 `ChangeNotifier`，视图通过 `ListenableBuilder` 读取；controller 不持有 `BuildContext`。
- 外部依赖由构造器注入，测试以 fake 替换。

## 存储

- `KeyValueStore` 封装 `SharedPreferencesAsync`，是 `shared_preferences` 在 `lib/` 里的唯一入口。
- `SessionStore` 封装 `FlutterSecureStorage`，保存账号会话 cookie；`AccountApi` 通过它读写会话。

## 测试布局

```text
test/
  architecture_test.dart
  account/  appearance/  app/  cloud_save/  game/
  inbox/    library/     lobby/ network/    room/
```

测试目录与 feature 对应；`app/` 放导航、壳层与总装配夹具。

## 架构规则

`test/architecture_test.dart` 检查：`main.dart` 为根目录唯一入口；feature 边界与分层；domain 纯 Dart；presentation 不直接碰传输包；HTTP/WebSocket 只在 `core/network` 与 `features/*/data` 构造；单文件行数上限与跨 feature 登记表只降不升。

## 新增功能

1. 在 `features/<name>/` 下按需建 `domain/`、`data/`、`presentation/`。
2. Repository 接口放 `domain`，实现放 `data`，controller 放 `presentation`。
3. 持久化走 `KeyValueStore` / `SessionStore`；HTTP 走 `createLauncherDio`。
4. 测试放 `test/<name>/`。
5. 跨 feature 共用类型提到 `shared/`。
6. 路由在 `app/router.dart` 登记。

## 后续

- 房间页与大厅页直接读取 sealed 状态，收掉适配器上的兼容 getter。
- Controller 注册为 Riverpod provider，`LauncherApp` 改为 override 装配。
- 跨 feature 登记中的会话、头像、站点文案与游戏资源接口提到 `shared/` 或本 feature 的 domain 门面。
- `BookCategory` 图标与标签移到 presentation，使 `shared/domain/game.dart` 成为纯 Dart。
- 超过 400 行的登记文件继续拆分，登记表随之清空。
