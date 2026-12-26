# 网页游戏接入与能力核对

新作先看[接入流程](../../docs/adaptation/README.md)。排查某项功能时，先确定作品、普通或多人模式，再核对这次交付的程序。

## 去哪里查

| 内容 | Owner |
| --- | --- |
| 产品能力与静态元数据 | [`common/contracts/product-catalog.mjs`](../../common/contracts/product-catalog.mjs)，Launcher 类型入口 [`product-catalog.mts`](../src/contracts/product-catalog.mts) |
| 必需、可选及 profile 能力 | [`adapter-capabilities.mts`](../src/contracts/adapter-capabilities.mts) |
| Runtime 命令、事件、字段与响应要求 | [`runtime-protocol.mts`](../src/contracts/runtime-protocol.mts) |
| 原始内容与 Host 准备方式 | [`content-definition.mjs`](../lib/content-definition.mjs) |
| DATA provider | [`runtime-data-provider.mjs`](../lib/runtime-data-provider.mjs) |
| Runtime Release 清单 | [`package-runtime-release.mjs`](../scripts/package-runtime-release.mjs) |
| 练习与语言 | [启动参数与游戏接收](../integrations/RUNTIME_CONTRACT.md) |
| 旁观协议 | [`spectator.md`](../../docs/architecture/spectator.md) |

## 如何核对一项能力

1. 在仓库根目录运行 `npm --prefix launcher run adapter:inspect -- --game=th13`。参数用作品编号。看 `obligations.required` 和 `optionalProfiles`，区分所有作品的要求与本作声明的功能。其中 `active` 只反映目录声明。
2. 在 `launcher` 下运行 `node scripts/verify-runtime-release.mjs <解包目录>`。核对这次交付的模式、文件和功能开关。再查看站点实际开放的选项。
3. 从该入口开局。以练习为例，验证普通版能否选择练习点并进入对应场景。再从多人入口确认没有带入单人的练习参数。

报告的 `verification` 说明去哪里找检查。确认检查选中了这个程序，核对实际输入和输出。格式转换工具和旧包兼容说明位于 `nonObligations`，只在目标用到它们时复核。

复验操作见[输入与判定点](../../docs/adaptation/input.md)、[暂停与音频](../../docs/adaptation/presentation.md)和[多人游戏](../../docs/adaptation/multiplayer.md)。

## 产品声明

在 `PRODUCT_GAMES` 中维护标题、Runtime 地址、`storage.saveRoot`、`scoreFile`、`configFiles`、`replay.prefix`、`dataProvider`、`package`、`musicCapabilities` 和已支持的可选 capability。目录 Runtime 另声明 `runtimeFileLayout`、`runtimeAssets`、`requiredShared`；多人产品同时声明 `multiplayerRuntime` 与 `multiplayer`。部署产生的 URL、摘要和实际安装代数由发布物维护，不写入产品能力表。

共享代码读取产品声明中的 provider、布局与功能字段；游戏编号用于选择对应的产品记录。产品 capability 由 `PRODUCT_GAMES` 声明；`content-definition.mjs` 中的 `hostPreparation` 描述内容构建配方。

`original-files` 程序通过共用文件系统接口挂载原版 DAT。`runtimeRequirement.dataFiles` 登记全部原版资源，下载权限、完整性、安装状态和卸载均按这组文件处理。程序构建不读取游戏档案，额外图片和字体单独提供。旧 `.data` 包及 IndexedDB 安装由兼容读取器处理，迁移使用 Package Store 的代数切换和并发条件，写入失败时从旧对象挂载。

多音源作品通过 `musicRuntime.sources` 声明可选来源。启动器同时在偏好恢复、资源准备与 `configure.options.musicSource` 中使用该声明；当前 th05 的原版与幺乐团专辑都通过 OGG 资源路径加载。其他作品不接受未声明的专辑选项。

单机与多人共用资源安装入口，界面展示实际可导入、下载的资源内容。按需读取由作品的资源实现处理，不再声明或保存独立的联机安装方式。房间检查必需资源的已安装状态，缺少时打开同一个安装窗口，安装完成后继续准备程序。

正常安装与导入共用 Package Store。可同时支持两种方式的产品以有效的本地导入包为先，不因公开包的发布代数不同而强制更新。玩法兼容性由内容身份核对，不能将独立生成的导入代数当成服务器旧版本。

`musicRuntime.progressiveMultiplayer` 允许多人入口使用共用 OGG 起播门槛，`startupTracks` 声明必须优先准备的曲目。房间原生标题呈现后即可继续后台准备音乐，开局沿用同一资源会话。后续曲目缺失时的处理由 Runtime 实现，不能通过等待整套音乐掩盖未支持的渐进加载。

th05 的练习菜单由原生程序维护，声明 `thpracRuntime.session: "native"`，通过 `configure.options.thpracEnabled` 启用。它不使用 `integrations/thprac.mjs` 的 Windows 作品参数会话；两者的支持范围分别核对。

## Runtime 消息

每条消息都带 `protocol: "eagler-touhou/1"`、`game`、正整数 `epoch`。Launcher 把同一 epoch 放入 Runtime URL 的 `runtimeEpoch` 查询参数。命令增加 `command`，可用 `request` 关联响应；响应带 `request` 与布尔值 `ok`，失败时可带 `error`、`errno`；事件增加 `event`。

| 命令 | 阶段 | 必需字段 |
| --- | --- | --- |
| `configure` | 启动前 | `music`（`ogg`、`midi` 或 `none`）；可带 `language`、`resources`、`runtimeResources`、`sharedResources`、`runtimePack`、`options` |
| `resources` | ready 后 | `resources` |
| `keyboard` | 运行中 | `down`、`code`；可带 `inputSource`、`repeat`、`launcherOwnsFocus` |
| `keyboard-clear` | 运行中 | 无 |
| `touch-controls` | 运行中 | `fireEnabled`、`focusEnabled`、`bombSerial`、`escapeSerial`、`joystickX`、`joystickY`、`touchSensitivity`；thprac 面板字段可选 |
| `touch-cancel` | 运行中 | 无 |
| `direct-touch` | 运行中 | `type`（`down`、`move` 或 `up`）、`id`、`x`、`y` |
| `launch` | 启动前 | 支持 `roomReturn` 时携带本次 `launchSerial` |
| `prepare-room` | 启动前 | 支持 `roomPreview` 的 Runtime 呈现原生房间标题菜单 |
| `return-room` | 对局中 | 支持 `roomReturn` 的 Runtime 结束本局网络、清理临时输入并返回原生房间菜单，回复 `presented: true` |
| `list`、`sync` | 运行中 | 无 |
| `read`、`remove` | 运行中 | `path` |
| `write` | 运行中 | `path`、`bytes`；`replayMatch` 可选 |

必须上报的事件：`ready`、`first-frame`、`runtime-info`、`frame-health`、`audio-health`、`exit`、`error`。`ready` 可带 `saveRoot`、`roomPreview`、`roomReturn`；`first-frame` 表示游戏确实呈现首帧。支持 `roomReturn` 的 Runtime 以 `launchSerial` 关联每次开局的 `first-frame` 与原生返回菜单的 `room-menu`，房间菜单、玩家开局和旁观重进共用已加载的实例。旁观启动完成本作原生初始化后接收回放历史，每次重进重新选择玩家或旁观身份。按 capability 使用的命令包括 `prepare-room`、`return-room`、`playback`、`retry-music`、`thprac-mouse`、`network-cancel`、`spectator-room-state`、`spectator-playback`；条件事件包括 `room-menu`、`midi-fallback`、`music-complete`、`music-error`、`music-incomplete`、`network-request`。`notice` 与 `player-debug` 为可选事件。事件和命令的完整类型见 [`runtime-protocol.mts`](../src/contracts/runtime-protocol.mts)。

本地录像状态声明 `fileRelocation: 1` 时，`playback` 接受 `action: "relocate"`，以 `path` 和 `target` 交接活动文件路径。改名或移动先持久化并验证目标，通过同一 `RuntimeFileSession` 更新播放器与原生路径，再删除源文件。该操作保留帧、暂停、速度和实例；旧 Runtime 使用既有选片与定位命令恢复状态。th10 普通版和 MP 已接入原生路径交接。

| 阶段 | 命令 / 事件 | 约定 |
| --- | --- | --- |
| 初始化 | `ready`、`configure`、`resources`、`launch` | `ready` 表示文件与 DATA 命令桥可用；`first-frame` 表示游戏已实际呈现首帧，启动器据此显示加载完成；房间使用 `prepare-room` 的 `presented: true` 确认原生菜单呈现后再发布就绪 |
| 输入 | `keyboard`、`keyboard-clear`、`touch-controls`、`touch-cancel`、`direct-touch` | 进入原作逻辑输入路径；条件不适用时拒绝命令 |
| 用户文件 | `list`、`read`、`write`、`remove`、`sync` | 仅访问声明的存档、配置与 Replay 文件 |
| 健康与结束 | `runtime-info`、`frame-health`、`audio-health`、`exit`、`error` | 按协议要求上报身份、健康状态与终止状态 |

命令必需性、可用阶段和 ACK 要求见 `RUNTIME_PROTOCOL_COMMAND_BEHAVIOR`。命令标记为必需时，其行为始终必需；可选 ACK 表示回执可以省略。

Host 等待就绪或首帧超过期限时，使用 `RuntimeWaitTimeoutError` 的 `waitKind` 区分阶段。手动导入恢复依据就绪超时类型与当前安装尝试判断，显示文案由当前界面语言生成。普通 Runtime 错误文字不参与恢复判定。

## 同步输入桥

键盘、手柄及即时输入桥由同源 Host 提供，并校验 `schema`、`protocol`、`game`、`epoch`、`origin`。当前 schema 为 `eagler-touhou/keyboard-input/1`、`eagler-touhou/gamepad-input/1` 与 `eagler-touhou/direct-input/1`。Launcher 负责别名、设备配置和物理输入归属；Runtime 在原生输入采样点同步读取，并在生命周期边界清除残留。

## 资源边界

- Runtime Release 只包含 Runtime 程序和资源；原版 DATA、音乐与封面属于 Package / Site 内容。
- Site Manifest 声明已发布资源；Package Descriptor 声明安装文件、Runtime 目标与兼容身份；Package Store 管理安装版本。
- 保存与 Replay 属于独立的可变用户文件，目录由产品 `storage` 声明；不得建 Runtime 私有安装库。
- 新语言包在启动前校验并安装；缺失的翻译资源回退至原作资源。OGG 与无音乐模式是必需行为，MIDI 为可选 capability。

## 下一步

- [Build 与发布](../../docs/adaptation/build.md)
- [Runtime 协议](../../docs/adaptation/runtime.md)
- [输入与触控](../../docs/adaptation/input.md)
- [数据保存](../../docs/adaptation/storage.md)
