# 原生启动器架构提案

状态：P0–P3 已完成；下一阶段 P4（收口）。范围：`native/lib`。目标：让三万余行 Flutter 代码按功能可定位、按层可测试，人和 agent 共用同一套边界。

实施记录（2026-11-30）：P0 落地——`main.dart` 缩为启动入口，拆出 `app/bootstrap.dart`、`app/app.dart`、`app/providers.dart`，建 `core/network/dio_client.dart`，接入 `ProviderScope`。P1 落地——`AccountApi` 内部改用 Dio，公开方法与会话 cookie 行为不变。

实施记录（2026-11-30）：P2 落地——`features/lobby`、`features/room` 各成三层。`LobbyController`、`RoomController` 持有准入、重连、观战、席位与成员释放逻辑，通过 `LobbyRepository`、`RoomRepository` 访问 `dart:io` WebSocket；JSON 分帧、站点清单与成员标识存储留在 `data`。连接生命周期由 sealed 状态承载：房间为 `RoomPhase`（`RoomConnecting` / `RoomReconnecting` / `RoomLive` / `RoomClosed`，`RoomLive` 内含 `RoomRole` 席位、观战、未入座），大厅为 `LobbyViewState`（`LobbyLoading` / `LobbyLive` / `LobbyOffline` / `LobbyUnconfigured`）。`lobby_directory.dart`、`room_session.dart` 保留公开类名、构造器与全部 getter，页面与测试零改动，并导出各层类型与 `label(LauncherStrings)` 扩展；`RoomRelay`、`RoomMovement`、`validRoomCode` 归入 `shared/domain/room_common.dart`。新增 `room_controller_test.dart`、`lobby_controller_test.dart`，用 fake repository 覆盖准入、掉线、终止码、观战、重连与成员释放。

实施记录（2026-11-30）：P3 落地——领域模型、书架、游戏设置、外观、账号、消息各归其 feature，旧路径保留仅含 `export` 的门面，页面、测试、证据清单路径零改动。
- `app/`：`app.dart`（199 行）只留 `LauncherApp`、`MaterialApp.router` 与主题；`router.dart` 持有 `GoRouter` 单实例、`LauncherRouterDeps`（服务与 navigator key）及全部路由构建；`app/shell/` 放 `main_frame`、`workspace_shell`、`root_tabs`、`library_tab`、`sidebars`、`home_page`。路径、深链、`redirect` 与页面树保持原样。
- `shared/domain/game.dart`：`Game`、`BookCategory`、各类目录模型与 `MultiplayerRules`，`catalog.dart` 成为导出门面。
- `features/library/presentation/`：`BookState`、`GameFavorites`、`GamePlayHistory` 与 `library.dart` 拆出的 12 个组件文件（书架页、侧栏、卡片、行、搜索、最近游玩、动效、度量）。
- `features/game/presentation/`：`GameSettingsController` 持有设置加载、保存、保存中状态与重载，`GameSettingsPage` 只负责展示与提示；`GameVolumeField` 独立成文件。
- `features/appearance/`：`launcher_appearance`、`launcher_background`、`launcher_language`、`launcher_wallpaper`、`launcher_prism`、`launcher_rendering` 迁入 `presentation/`；`LauncherPreferences` 与 `LauncherLanguage` 分属 `presentation/` 与 `domain/`。`launcher_select.dart` 迁为 `shared/ui/launcher_controls.dart`。
- `features/account/presentation/`：`AccountSession` 与头像、摘要、桌面账号按钮、关系入口分文件；`account.dart` 导出全部公开类型。
- `features/inbox/presentation/`：`messages.dart`、`inbox.dart` 拆为 16 个文件，`MessagesPage` 为 264 行。`InboxController`、`AnnouncementController`、`ConversationController` 持有分页、合并、重试、发送去重、已读与过期会话处理，视图通过 `ListenableBuilder` 读取，滚动位置与可见性经回调注入；`MessageHighlights` 随之迁入。
- 新增 `inbox_controller_test.dart`、`announcement_controller_test.dart`（含会话控制器）、`book_state_test.dart`、`game_settings_controller_test.dart`，用 fake `AccountApi` 与 fake 存储覆盖分页合并、重试复用请求 ID、会话过期、可见性刷新、销毁后忽略响应、排序与收藏持久化、设置保存失败。

## 结论

采用 **feature-first + MVVM + Repository**。这是 MVC 在 Flutter 的落地方式：

| 层 | 角色 | 约束 |
| --- | --- | --- |
| View | 页面与组件 | 只根据状态构建、发出命令；不 `await` 业务请求，不 `setState` 装载中/错误 |
| ViewModel | Riverpod `Notifier` / `AsyncNotifier` | 持有页面状态与命令；不 import Widget，不拿 `BuildContext` |
| Model | 领域实体 + Repository 接口 | 纯 Dart，表达作品、房间、账号等规则 |
| Data | dio / WebSocket / 存储实现 | 协议、JSON、cookie、重连细节只留在这里 |

基础设施统一为 **Riverpod 做依赖注入与状态，dio 做 HTTP，web_socket_channel 做 WebSocket**。不引入全套 Clean Architecture、GetIt、BLoC、retrofit 与全量 freezed 代码生成。

Riverpod 不直接提高帧率；它让状态边界可表达，便于用 `select` 缩小重建范围。帧时间仍由图片解码、布局范围、模糊和平台提交层决定，性能问题按独立路径处理。

## 现状

`lib/` 下约 160 个 Dart 文件（不含生成的 l10n）、约 3.3 万行；17 个 `ChangeNotifier`；多处各自创建 `HttpClient`/`WebSocket`；15 个文件直接使用 `SharedPreferences`；39 个测试文件。启动入口、账号 HTTP 传输、大厅与房间、书架、游戏设置、账号与消息已按 P0–P3 分层。

| 位置 | 现状 | 结果 |
| --- | --- | --- |
| `app/` | `app.dart` 199 行；路由在 `router.dart`；壳层在 `app/shell/` | 改路由、壳层、主题互不牵连 |
| `features/inbox/presentation` | `MessagesPage` 264 行；三个 controller 持有请求状态；`messages.dart`、`inbox.dart` 为导出门面 | 加载、错误、分页、发送重试可脱离 Widget 单测 |
| `shared/domain/game.dart`、`features/library`、`features/appearance` | `Game` 与目录模型、书架状态、偏好各自成文件；`catalog.dart`、`library.dart` 为导出门面 | 领域模型与书架展示分开演进 |
| `features/game/presentation` | `GameSettingsController` 持有保存状态；`game_settings.dart` 为导出门面 | 设置读写可单测 |
| `room_session.dart`、`lobby_directory.dart` | P2 后为 `ChangeNotifier` 门面，逻辑在 `features/{room,lobby}` 的 controller，连接生命周期由 sealed 状态表达 | 各约 100 行；页面改读 controller 状态属 P4 |
| `account_api.dart` | 已用 Dio；cookie / 公开方法保持原契约 | 其它模块仍有各自的 HTTP / WebSocket 客户端 |

平铺结构让依赖方向只能靠读 import 推断；近名文件多，定位代码只能按文件名猜。

## 目标结构

```text
lib/
  main.dart                    # 只做 bootstrap
  app/
    bootstrap.dart             # 窗口、Shader、启动参数
    app.dart                   # MaterialApp.router、主题、语言
    router.dart                # go_router 单实例
    shell/                     # 顶栏、侧栏、底栏、桌面框架
  core/
    network/                   # Dio、WebSocket 封装
    storage/                   # KeyValueStore、SessionStore
    platform/                  # 桌面窗口、平台适配
  shared/
    domain/                    # 跨 feature 的稳定类型：Game、AccountIdentity、Failure
    ui/                        # 跨页面组件与设计令牌
  features/
    library/                   # 书架、搜索、收藏、排序、最近游玩
    game/                      # 详情、进度、单作设置、导入、启动、录像
    lobby/                     # 房间目录、筛选、创建/加入、大厅评分
    room/                      # 座位、观战、聊天、语音、房间规则、重连
    account/                   # 登录态、网页、资料、头像
    inbox/                     # 公告、私信、未读
    cloud_save/                # 云存档列表、比较、上传、恢复
    appearance/                # 主题、背景、语言、渲染
    th09/                      # 评分、对局、榜单、录像
  l10n/                        # 保留 gen-l10n 生成位置
```

每个 feature 默认三层：

```text
features/room/
  domain/          room_models.dart, room_repository.dart
  data/            room_socket.dart, room_api.dart
  presentation/    room_controller.dart, room_page.dart, widgets/
```

没有业务规则的功能可以只有 `presentation/` 与 `data/`，不建空 `domain/`。

### 依赖规则

```text
presentation ──→ domain ←── data
       ↘                    ↙
            core / shared
```

1. `domain` 只用纯 Dart：不 import Flutter、dio、`shared_preferences`。
2. `presentation` 只依赖 `domain`、Riverpod provider、`core`/`shared`；不 import `dio` 或 `dart:io`。
3. `data` 实现 `domain` 的 Repository 接口；JSON、WebSocket 帧、cookie、存储 key 只出现在这里。
4. 跨 feature 只允许 import 对方的 `domain`；`data` 与 `presentation` 是 feature 私有。
5. `core`/`shared` 不 import 任何 feature。
6. 导航与弹窗留在 View；Controller 通过状态或一次性事件表达结果，不 import `go_router`。
7. 不为每个方法建 UseCase；只有跨聚合的规则建 service，例如现有的 `GameLaunchService`。
8. dio 与 WebSocket 的异常在 `data` 层映射成领域错误；`presentation` 不按 HTTP 状态码写 UI。
9. 只有协议形状与业务模型不同才建 DTO；不为分层复制两份相同字段。

### 一个具体切法：房间

现在：`room_session.dart` 947 行 + `room_page.dart` 1156 行，页面直接持有会话并读十几个 bool。

目标：

- `domain/room_models.dart`：`RoomSeat`、`RoomSnapshot`、`RoomOptions`。
- `domain/room_repository.dart`：`connect`、`send`、事件流、离开。
- `data/room_socket.dart`：WebSocket 帧编解码、重连、退避。
- `presentation/room_controller.dart`：sealed `RoomState`（`connecting` / `waiting` / `live` / `failed`），命令 `join`、`takeSeat`、`ready`、`leave`。
- `presentation/room_page.dart`：只把 `RoomState` 映射成界面，目标 300 行以内。

## 技术选型

| 关注点 | 选择 | 落地方式 |
| --- | --- | --- |
| DI + 状态 | `flutter_riverpod` 3.x | 先手写 provider，不上 codegen；测试用 override 替换依赖 |
| HTTP | `dio` 5.x | 单例 Dio + 拦截器：附加会话 cookie、错误码映射、超时、调试日志（脱敏） |
| WebSocket | `web_socket_channel` | `data` 层封装为 `Stream<RoomEvent>` + `send`，重连留在 data |
| 路由 | 保留 `go_router` | 路由集中到 `app/router.dart`；router 保持单实例，redirect 读状态但不 watch |
| 键值存储 | 保留 `shared_preferences` | `core/storage/KeyValueStore` 封装，feature 不直接 import |
| 安全存储 | 保留 `flutter_secure_storage` | `core/storage/SessionStore` |
| 文件传输 | `dio` | `FormData`、`ResponseType.bytes`、下载进度、`CancelToken` |
| 模型 | 手写 immutable + sealed class；data 层纯 DTO 可按需用 `json_serializable` | 暂不引 `freezed`；只有字段映射占主导的 DTO 才上 codegen |
| 文案 | 保留 `gen-l10n` | 展示文案只在 `presentation` 使用 |

`dio` 不接管 cookie：会话 cookie 仍由 `SessionStore` 明确保存，拦截器只负责附加与接收，避免再引入 `cookie_jar`。

`json_serializable` 只处理 `data` 层以字段映射为主的 DTO。范围、正则、跨字段校验和协议变体继续手写；生成代码不替代业务校验，也不改变解码性能。

可选方案对照：

- `provider` + `ChangeNotifier` 改动最小，但异步加载、错误、取消和测试注入仍要自己补。
- BLoC 适合房间状态机，却会给书架、设置、云存档等 CRUD 页面增加大量样板。
- 全套 Clean Architecture 的 UseCase 与 DTO 映射在这个规模是重复劳动。

Riverpod + Repository 是覆盖全部页面、且只增加一层概念的最小统一方案。

## 迁移路线

按功能纵切，每个阶段单独可发布。行为、视觉、路由与文案在迁移期间冻结。

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| P0 骨架 ✓ | 引入 Riverpod / Dio；拆 `app/bootstrap`、`app/app`、`app/providers`；建 `core/network`；`ProviderScope` | `main.dart` ≤ 150 行（现 22 行）；现有测试与截图基线不变 |
| P1 账号传输 ✓ | `AccountApi` 内部换 dio，方法签名与 cookie 行为不变 | 现有账号相关测试全绿；传输细节集中在 `AccountApi` + `core/network` |
| P2 大厅与房间 ✓ | `LobbyDirectory`、`RoomSession` 拆 repository + controller；sealed 状态替换 bool 组合 | relay 集成测试、观战、重连、房主移交回归通过 |
| P3 书架与游戏 ✓ | 拆 `library.dart`、`catalog.dart`、`game_settings.dart`；抽出 `app/router`、`app/shell`；共享组件进 `shared/ui`；`appearance` 归位；`AccountSession` / inbox / messages 迁入 feature controller | 书架、详情、设置的截图回归不变；消息页 < 400 行 |
| P4 收口 | 删除旧文件与过渡 `export`；`ChangeNotifier` 迁入 Riverpod provider；房间与大厅页面直读 `RoomPhase` / `LobbyViewState`；建 `core/storage`；写架构规则测试与 `docs/architecture.md`；`AGENTS.md` 只链接规则 | 无未使用代码；架构测试通过 |

过渡期可以让旧路径 `export` 新实现，保证测试和页面在单个 PR 内继续编译；同一阶段结束时删除 shim，不长期保留两套入口。

`AccountApi` 适合作为第一个试点：项目已有 33 个测试文件和 loopback server 夹具，切换传输层能直接验证 cookie、错误码、大响应和超时行为。

## 约束与验收

- 行为冻结：不改 `go_router` 路径与深链、不改 l10n key、不改视觉规格与截图基准、不动平台补丁。
- 一个 PR 只做一个 feature 或一个基础设施层；移动文件与改行为分开提交。
- 架构规则写成 `test/architecture_test.dart`，随 `flutter test` 执行：
  - `main.dart` ≤ 150 行；新文件与已迁移文件 ≤ 400 行（生成文件与 ARB 除外），旧文件按清单逐阶段递减，P4 清零。
  - `core/` 不 import `features/`；feature 不 import 其他 feature 的 `data`/`presentation`。
  - HTTP/WebSocket 客户端构造只出现在 `core/network` 与 `data`；`SharedPreferences` 只出现在 `core/storage` 与 `data`。
  - `presentation` 不 import `dart:io`、`dio`、`shared_preferences`。
- 每个 feature 至少有一组 controller 测试（fake repository）和一组 data 测试（loopback server 或 fake socket）。
- `docs/architecture.md` 描述当前结构；`AGENTS.md` 只指向它，不复制规则。

## 不做什么

- 不重写 UI、不换视觉、不改路由和深链。
- 不按 `models/`、`services/`、`widgets/` 横切目录。
- 不为每个方法建 UseCase，不为每个响应建 DTO。
- 不引入 GetIt、BLoC、freezed、retrofit 作为默认基础设施。
- 暂不拆多 package；先把目录边界跑通，`core` 稳定后再考虑抽包。

## 下一步

P4 收口，范围如下：

- 删除 14 个旧路径门面：`account.dart`、`catalog.dart`、`game_settings.dart`、`inbox.dart`、`library.dart`、`messages.dart`、`message_highlights.dart`、`launcher_appearance.dart`、`launcher_background.dart`、`launcher_language.dart`、`launcher_prism.dart`、`launcher_rendering.dart`、`launcher_select.dart`、`launcher_wallpaper.dart`；同步更新 `tools/`、`test/` 与 `native/evidence` 清单里的 import 与源码路径，随后刷新 Windows 证据哈希。
- `ChangeNotifier` 迁入 Riverpod provider：`AccountSession`、`MessageHighlights`、`InboxController`、`AnnouncementController`、`ConversationController`、`GameSettingsController`、`BookState`、`LobbyController`、`RoomController`；`LauncherApp` 里的服务装配改为 provider override。
- `room_page.dart`、`lobby_page.dart` 改为直接读取 `RoomPhase`、`LobbyViewState`，删除 `room_session.dart`、`lobby_directory.dart` 里的兼容 getter。
- 建 `core/storage`（`KeyValueStore`、`SessionStore`），收拢 15 个直接使用 `SharedPreferences` 的文件；`AccountSession` 中的 `dart:io` `Cookie` 随之移到 `data`。
- 写 `test/architecture_test.dart`，规则见“约束与验收”；超过 400 行的 `game_settings_page.dart`（660 行）、`room_controller.dart`（611 行）、`lobby_controller.dart`（406 行）及其余旧页面按清单递减。
- `BookCategory` 的 `icon` / `label(LauncherStrings)` 移到 `presentation`，使 `shared/domain/game.dart` 成为纯 Dart。
- `MessagePreview` 的最新公告请求并入 `AnnouncementController`；`cloud_save_page.dart` 的请求状态迁入 `features/cloud_save` controller。
