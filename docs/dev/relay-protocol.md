# Relay 客户端协议

[房间服务](../../services/relay/src/netplay-relay.mjs)用 WebSocket 管理目录、成员、等待室和信令。控制消息是带 `type` 的 JSON 对象。对局输入和旁观记录另有数据通道。先区分[房间和本局](../design/netplay.md#房间与本局)，再用本页查当前服务接受的字段。[服务配置](services.md#relay)和[客户端时序](../design/netplay-protocol.md#输入时序)分开维护。

## 连接入口

| 用途 | 查询参数 |
| --- | --- |
| 房间目录 | `directory=1`、`member` |
| 等待室 | `room`、`lobby`、`member`，创建时可带 `intent`、`visibility`、`players`、`difficulty` 与作品选项 |
| 玩家连接 | `room`、`run`、`player`、`players`、`member`，信令连接加 `signal=1` |
| 旁观连接 | `room`、`run`、`spectator`、`players`、`member` |
| 网络诊断 | `diagnostic=1` |

`lobby` 标识等待室客户端，`member` 供服务端核对成员资格。玩家编号从 0 开始。昵称或网页来源不能证明成员身份。进入已开局的房间要使用服务端下发的局次，不能从房号推算。运行版本已确定时，玩家和旁观连接还需带上该局的 `runtimeGeneration`。

初次邀请按房号找当前作品。房主切换作品时，`room-product.roomInstance` 和 `state.room.roomInstance` 沿用同一标识。原房消失后再用同一房号建房会得到新标识。客户端取得标识后，重连、跨作跟随、交接、参战和旁观连接均带查询参数 `roomInstance`。Relay 在重定向、建房或恢复席位前核对。原房已失效时，大厅收到 `room-unavailable` 并以 4007 关闭，对局连接以 1008 关闭。此时停止恢复，允许玩家从大厅重新选择。

旧客户端首次连接可省略标识。客户端连接旧服务时如从未收到该字段，沿用旧流程。已经绑定的房间不能退回只按房号恢复。`roomInstance` 只区分房间的存续周期。成员身份、交接票据、开局序号和程序版本仍须各自核对。

准备室页面刷新、关页或进入浏览器的前进后退缓存时，客户端用 `1000 / page hidden` 关闭连接。Relay 清空该席的准备和资源状态，按断线宽限保留原席，默认 12 秒，可通过 `EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS` 调整。恢复页面的大厅连接带 `resetReady=1`，即使新连接先到，也在首份快照前完成重置。保留其他人的准备和原机体选择。玩家必须重新点准备。普通网络重连和游戏接管连接不带此参数。明确退房用 `1000 / leave room`，立即释放席位。

准备室掉线后玩家仍可主动退房。个人首份 `state.roomDirectory.recoveryToken` 与当时目录的 `mine.recoveryToken` 相同。它只发给这条连接，不进入共享的 `room` 快照。换作、重新接入或游戏接管连接时会更新该值。若已确认本人坐席，回大厅时可以比对同一成员、作品、房号和绑定，再通过目录发送 `release-membership` 并带上该 `recoveryToken`。Relay 只释放仍匹配的绑定。旧服务未提供该字段或绑定无法核实时保留断线宽限。刷新、关页和切后台不触发主动释放。

## 等待室消息

`state.room` 是当前快照。根据 `seats`、`spectators`、`phase` 和 `startSerial` 判断身份与所处阶段。成员状态与房间设置会改变准备资格，不要凭上一次请求成功自行推算。

玩家点准备时记下 `state.room.settingsVersion`。确认资源或输入设置期间，若版本已变，取消这次准备。准备消息在路上时若版本已变，Relay 只回当前快照，不把旧点击记到新规则上。房主换作时沿用原房的版本计数并加一。切回原作或把难度改回原值都要重新点准备。只改公开或私密不增加版本，保留准备。旧客户端可省略版本，Relay 无法替它判断点击时看到的设置。

| 操作 | 字段和结果 |
| --- | --- |
| `take-seat`、`stand-up`、`spectate`、`leave-spectator` | 入座、起立、加入和离开观众席。选机使用 `set-loadout` |
| `settings` | 传 `playerCount`、`difficulty` 及适用的规则。变化时核对 `settingsVersion` 与各席准备状态 |
| `resource-progress` | 准备进度，可带 `nativeRuntime` 标记 |
| `set-ready` | `ready`、准备时看到的 `settingsVersion`、`runtimeGeneration`、`movementMode`、`touchEnabled`、`mobileDevice`。原生席另报 `nativeRuntime` 和可用的 `swarmDirect` |
| `relay-preference` | `swarm` 控制下一局偏好。可用 `worker` 指定节点，`automatic: true` 表示自动测速结果 |
| `start` | 协商 `inputDelay`、`adonisMode`、`inputDelayAuto`、`predictionReserve` 与可选 `predictionLimit` |
| `quick-chat` | `serial` 和 `phrase` 对应当前局次和短语 |
| `run-returned` | 通知服务器已交回本局。不能用观众准入是否关闭推断玩家已经交回 |
| `run-abandon` | 缺输入时，玩家明确确认结束全队本局。带房间实例 `roomInstance`、局号 `serial` 和请求号 `id` |

- `controlMode` 用 `normal` 表示八向移动，`touch` 表示不限向，`cheat` 表示不限速。
- 版本化的 `runtimeGeneration` 是 64 位小写十六进制字符串。准备时版本冲突会收到 `error`，其中 `code` 为 `runtime-version`。进入已有对局时版本不符则关闭连接，状态码为 1008。见[版本兼容测试](../../services/relay/tests/test-relay-runtime-version.mjs)。
- 准备时带上玩家点击时的 `settingsVersion`。改动玩法后即使改回原值，旧确认也无效。只改公开性不影响准备。旧版客户端未携带版号时，无法区分迟到的确认。
- 房间的具体选项由[产品声明](../../common/contracts/product-catalog.mjs)和服务端校验共同决定。例如 th15 的 `chapterThreshold` 只适用于相应挑战规则。th09 默认 `disableLocalChargePriority=true`。创建时传 `0` 开启本地优先蓄力。等待室中由 P1 用布尔值修改，开局后固定。

### 开局前核实程序

`state.roomDirectory.programCheck` 为真时，支持复核的席位在 `set-ready` 中发送 `programCheck: true`。有程序版本的房间还要发送 `runtimeGeneration`。P1 点开始后，服务端给这些玩家发 `verify-program`，包含本次请求的 `id`、`roomInstance`、`settingsVersion`、预定的下一局 `serial` 和已确认的 `runtimeGeneration`。玩家回复 `program-checked`，带回 `id` 和布尔值 `ok`。一席只能回答一次。旁观者无需确认。未声明此能力的旧客户端仍走原来的版本校验。

双方均未提供版本时，服务端跳过 `verify-program`。网页仍声明复核能力，以便在启动失败时请求全房重新准备，例如 th09 从单人标题切入多人局时发现另一个网页可能还在写档。已有一席声明版本后，其他人仍须提供一致的版本才能准备。

- 网页按在线清单核对当前或仍保留的那一代。已确认 A 后发布 B，只要 A 仍可核实，本局就用 A。单机的默认版本不随之回退。原生端从启动器复查本机运行包。
- 核实期间保留原房和席位。全部通过才分配局次并发出 `start`。一方失败或 60 秒内未收齐确认，双方留在准备室，重新点击准备。改动玩法、取消准备、换席或断开会取消当前请求。晚到的回复不能启动下一局。
- 核实完成后，如果首个游戏连接还没建立，本机却已无法启动，玩家随当前局的 `run-returned` 发送 `launchFailed: true`。服务端核对本席身份、复核能力与局次，仅在本局仍是 `starting` 且尚未选定线路时撤销本次开局。正常结算仍由各席独立交还。

### 等待输入时结束本局

房间目录以 `roomDirectory.runAbandon` 声明支持。玩家在[等待界面](../play/multiplayer.md#shared-controls)确认后，由游戏持有的房间连接发出请求。请求号为 1 到 64 个英文字母、数字、下划线或短横线。重试沿用同一请求号。等待超时、断线和普通的 `run-returned` 都不产生这个请求。

服务端核对房间实例、局号及开局时该席的成员身份。首个有效请求确定 `room.abandonedBy`（从 0 开始的席号）、结束本局并取消投票和线路重建。服务端向请求方回复 `run-abandon-result`，带原请求的 `id`、`roomInstance`、`serial`、`ok: true` 和首个确认者的 `seat`。其余席由信令 `peer-disconnected` 或同房同局的房间状态获知结果。重连可以补收结果。

原局的传输释放后仍保留这份决定，直到下一次开局。重复请求可取得同一结果。没有收到匹配回执的请求方可以重试，不能把超时当作成功。新局不接受上局的请求和回执。

### 推把投票

`roomDirectory.restartVote` 声明支持投票。网页启动器在运行连接上用 `restartVote=1` 启用游戏内提议。`room.restartAvailable` 表示当前席位和连接满足重开条件。

1. 入座玩家可在等待室发 `restart-request`，携带当前 `serial`。对局中也可由本席信令或游戏 WebSocket 发起，服务端从连接识别对局。
2. 投票开放 20 秒。各席发送 `restart-vote`，携带 `serial`、投票 `id` 和布尔值 `accept`。读取 `room.restartVote` 的 `status`、`accepted` 和 `remainingMs`。
3. 全票同意后倒计时 3 秒，服务端重新核对成员和连接。拒绝、超时、离开或交回时取消重开。成功则沿用席位和设置，分配新 `serial`，用 `room.restartFrom` 标记上一局。旁观者按新局重新准入。

TH10 原生多人房间从行为协议 3 起，通过游戏已接管的等待室连接发送提议和选票。暂停菜单的重试和 R 只发起投票，发起人也要单独表态。协议 2 收到同一输入会直接重开，两版必须使用不同的原生兼容代际。制作 Android 房间清单时也要选用对应的已验程序。

原生进程沿用已载入的程序和资源。收到同一房间实例、同一代和原班席位的下一局后，游戏用新局号重新接入，启动器只更新房间状态。结束时仍由原进程交还最新一局。`nativeRestart` 是游戏发给本机启动器的标记，Relay 消息里的同名字段会被丢弃。

## 玩家输入通道

Relay 按开局时的实际玩家席位和作品能力选路。旁观者不占玩家席。

| 条件 | 信令与失败行为 |
| --- | --- |
| 双人、两席都报 `nativeRuntime`，且作品启用 `nativeUdp` | 两端信令都需 `nativeUdp=1`。先尝试 UDP 直连，协调端不可用或直连失败时申请 Swarm UDP 中继。缺少能力或中继失败就报告失败。两端都报 `udpSwitch=1` 才支持局中选路 |
| 其余房间，包括原生与网页混合、三人局 | 使用 WebRTC。ICE 直连与 TURN 都属于 `mode: "rtc"`。无法建连又不能回退时返回 `{"type":"route","mode":"failed"}` |

WebSocket 对战回退只适用于 WebRTC 建连失败且未指定初始 ICE 路径的情况。服务端要求部署开关 `EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK=1` 或作品许可 `allowRelayFallback`，并等玩家数据连接到齐才发布 `mode: "relay"`。大厅的 `gameplayRelayFallback` 只表示部署开关。[公共浏览器桥](../../common/platform/web/netplay/peer-signaling.mjs)还检查 `allowWebsocketFallback`，而 [th05 连接器](../../ports/th05-mp/web/managed-transport.mjs)直接接受服务端选择。接入时要验证两端真的能收到首帧。

### 候选与重连

- 配置 Swarm TURN 时，房间可公布 `swarmAvailable` 和 `swarmSelected`。`peers.turnMode = "swarm"` 表示使用 Swarm TURN。两人局启用本地 Swarm 时，Relay 可为一个原生席申请端口并单独下发 `swarmGrant`。
- `EAGLER_NETPLAY_NAT4_PORT_STEPS` 记录实测的 `IPv4=步长`，逗号分隔。固定端口的步长是 0。可用 `EAGLER_NETPLAY_NAT4_OBSERVERS` 配置三个不同的 STUN 地址。收到 `peers.nat4Observers` 后，客户端用 `signal.observer` 标明同一 ICE socket 的映射观测。常规候选直接转发。
- 双人 WebRTC 且至少一席为原生端时，双方可在 `rtc-ready` 或 `rtc-startup-selected` 中声明 `rtcReplace: true`。三席均为原生端时，每席都要在 `rtc-ready` 中一并声明 `rtcReplace: true` 和 `rtcWait: true` 才能重建。任一席不支持或三席中有网页端，保持原有连接策略。信令短暂中断时，已有游戏通道可继续传输。
- 需要换连接时，支持重建的一方发送带当前 `generation` 的 `rtc-replace-request`。全席信令到齐后，按 `rtc-replace` 中的新代号逐对重新交换 SDP 和 ICE 候选。全部席位以相同代号上报 `rtc-ready` 后收到 `rtc-replaced`，沿用当前局的输入历史。每次重建等待 15 秒，失败信号为 `rtc-replace-failed`。信令代号、对局序号和运行版本各自独立。
- 各席在原连接建立时均随 `rtcReplace` 声明 `rtcWait: true`，且仍在本局且信令在线时，服务端在 `rtc-replacing` 和 `rtc-replace` 回传 `rtcWait: true`，在后者更新 ICE 配置。客户端每代最多上报一次重建失败。超时或收到失败后，服务端依次等 1、2、4、8 秒，以后每次等 8 秒，换新代号再试。成功后清除退避。玩家仍可主动退出。
- 三个原生席还可在 `rtc-ready` 中共同声明 `rtcWaitReconnect: true`。服务端在 `rtc-replacing` 中回传该能力。重建中信令异常中断时，保留原局并暂停本代计时，原席信令重新到齐后换新代号重建。信令重连使用 `rtcWaitReconnect=1`。未协商该能力、主动关闭信令或席位已退出时，不按此方式保留。

## 合作作品旁观

Relay 校验作品、人数、会话、格式版本和帧连续性。第一份关卡记录确定 `E?SV/1` 或 `E?SV/2`，同局不能切换。前者允许 60 KiB 状态，后者使用 4 KiB 以内的原生录像关卡头。[旁观报文](../design/netplay-protocol.md#旁观报文)说明分关恢复、整局历史与 th075 的 `EPTM` 时序。[th09 旁观](../design/netplay-protocol.md#th09-旁观)另有时间线与缓冲规则。

完整录像由 P1 提交，与逐帧旁观分开。[分片格式](../../common/contracts/spectator-replay.mjs)的 20 字节小端头依次为 `0xe9`、版本 1、扩展录像标志、保留零字节、64 位会话、32 位总长度和 32 位偏移。每片最多 32768 字节，全文件不超过 8 MiB。Relay 只接受本局 P1 的连续分片，收齐后交给观众。重连观众可取同一份录像。发送窗口为 15 秒。

## 一起听

设置 `EAGLER_NETPLAY_LISTEN_TOGETHER=1` 后，等待室会声明 `listenTogether: 2`。所有消息使用 `type: "listen-together"`。音乐会话有自己的 `session`，与房间局次无关。Relay 传递曲目和播放状态，播放端自行解析音频。

| `action` | 客户端需要提供的内容 |
| --- | --- |
| `invite` | 入座玩家创建会话，提供 `track`，可附带队列、进度、时长、暂停状态和循环设置 |
| `join`、`leave`、`sync` | 用 `session` 加入或退出。同步请求可直接取当前快照。观众可加入，控制权仅限已加入的入座玩家 |
| `select`、`enqueue`、`remove` | `session`、`revision` 及曲目或队列索引。切歌可附新队列。已满返回 `queue-full` |
| `pause`、`resume`、`seek`、`previous`、`next`、`mode` | `session`、`revision`。跳转附 `positionMs`。模式附 `repeat`、`shuffle` |
| `duration`、`ended` | `session`、`playback` 与 `durationMs`。已知时长时 Relay 定时续播，否则接受本轮有效的结束报告 |

用 `joined` 判断自己是否在听，`participants` 只列已加入的玩家席。未加入者仅收到当前曲目。离开不销毁房间里的队列。版本冲突后以新快照为准。暂停时用 `pausedAt`，播放时用 `serverTime`，减去 `startedAt` 得到毫秒进度。异步解析完成时重新核对会话、轮次和参与资格，防止离开后恢复旧曲目。

[服务实现](../../services/relay/src/listen-together.mjs)每连接每秒处理至多 10 条，超额返回 `rate-limited`。退出独立处理。队列按平台和 ID 去重，最多 100 首。`platform` 为 `netease` 或 `qq`，ID 为 1 至 64 位字母、数字、下划线或连字符。队列与循环规则见[共用播放逻辑](../../common/contracts/music-playback.mjs)和[消息测试](../../services/relay/tests/test-listen-together.mjs)。
