# 联机协议与兼容边界

本页用于查包、定位跨端差异。先看[本局如何运行](netplay.md)，连接参数、房间权限和服务端选路见 [Relay 协议](../dev/relay-protocol.md)。以下是现有实现的取值。新作品是否适用，要核对实际运行包和[产品声明](../../common/contracts/product-catalog.mjs)。

## 入口与选路

| 想知道什么 | 看哪项证据 |
| --- | --- |
| 大厅能否进入原房 | [站点清单](../../launcher/src/contracts/site-manifest.mts) 的 `shared.netplayRelay` 和最多三个 `netplayRelayFallbacks` 应通向同一服务实例。[入口选择](../../launcher/src/launcher/relay-entry-routing.mts)默认等两秒，保留成员、房间与局次。换入口不能迁走服务端内存 |
| 两端是否打通 | 实际游戏连接的 ICE 候选对。任一侧是 relay 即经 TURN，候选资料不全时只知道使用 RTC。单端 STUN 响应、到 TURN 节点的延迟都不能证明玩家间的路线或往返时间 |
| 房间手动丢包率 | [两个方向分别计数](../../launcher/src/launcher/room-packet-loss.mts)。每路发 300 个 96 字节消息，间隔 16 毫秒，最后再收 1 秒。按唯一序号统计，重复包不抵丢包。该次探测不决定正式对局选路 |
| 玩家输入是否恢复 | 实际线路的新输入回显和可靠控制累计确认。单看连接打开、备用线路成功或切换前的探针都不够 |

[浏览器自适应选路](../../common/browser/adaptive-peer-route.mjs)按每对玩家独立工作，编号较小的席位发起提议。自动双人房双方支持按需 TURN 时先试直连，500 毫秒未选定或提前失败再申请 TURN。手动固定 TURN 使用强制中继的 WebRTC，和 WebSocket 对战回退分开。

常规质量复核的默认参数如下。强制恢复故障连接另走恢复流程。

- 主路每 250 毫秒探测，备用路每 10 秒探测。统计窗口 6 秒，给在途包至少 1 秒。劣化复核时每 50 毫秒探测，观察至多 4 秒。
- 候选须有至少 12 个回显，丢包率不超过 5%。评分为 p95 往返毫秒数加丢包比例乘 1000。`候选分 × 1.1 + 5 < 当前分` 才值得切换。切后保护 60 秒。
- 依次交换 `switch → accept → commit → committed`。版本与连接代次隔离迟到事件。可靠控制按序重发、去重，默认上限 256 条和 1 MiB。旧路保留 5 秒接收窗，游戏输入仍走原生帧协议。
- 页面挂起时保留已接受的交接和待确认消息，丢弃失真的质量样本。恢复后核对新旧连接实例和代次。备用路失败不能关闭健康主路。

浏览器桥把选路源码嵌入运行包。在根目录运行 `node common/tools/sync-adaptive-peer-route.mjs --check` 核对生成物。只有原生 ABI 相同的包才能用[桥更新工具](../../launcher/scripts/update-peer-runtime.mjs)替换绑定，发布要重算内容身份。设计背景见 [GameNetworkingSockets](https://github.com/ValveSoftware/GameNetworkingSockets/blob/master/src/steamnetworkingsockets/clientlib/steamnetworkingsockets_p2p.cpp) 和 [Network Next](https://github.com/networknext/next/blob/main/sdk/source/next_route_manager.cpp)。

## 启动协商

[AdonisStartup](../../common/include/eagler/netplay/AdonisStartup.hpp) 在实际输入通道上校准。先加载世界，再用各端自己的单调时钟测往返时间。大厅的预检结果不能代替这轮协商。

1. `ADS/4` 按会话、玩家席位与人数、种子、玩法 ABI、模式、延迟请求、预测预留和尝试代次核对 HELLO。三人房包括二席和三席之间的双向链路。
2. 输入通道稳定 1 秒后，每 16 毫秒最多一个探针。序号 1 至 129，取 10 至 129 共 120 个候选。末次发送再等 216 毫秒。每条必需链路至少 96 个有效回显，不足则重测。重复和旧轮回显不计。
3. 排序后取下标 `floor((n-1) × 95 / 100)`。偶数样本且有下一项时取两项的整数均值。汇总各端最差的 p95，在可靠控制通道依次提议、接受、提交。各端从同一报告复算。
4. [AdonisConnection](../../common/include/eagler/netplay/AdonisConnection.hpp) 完成 `NeedsApply()`、`Applied()` 交接后，还要等会话允许开始和首帧输入就绪。启动提交和游戏真正开始分别验。

等待对端上限 45 秒，单轮测量与协商上限 10 秒，首次后最多重试 3 次，启动共 90 秒。若停在测量阶段，检查每条链路的有效样本、页面隐藏、传输恢复与重试原因。若停在提交之后，检查运行时有没有实际应用参数，启动包和玩家通道的交接有没有丢掉就绪消息。参照[公共校准回归](../../common/tests/adonis-startup-test.cpp)和 [th09 校准回归](../../tests/th09/adonis.cpp)。

## 输入时序

`B` 是按对称路线估算的单程帧预算。公共算法按 60 Hz 计算，下式的 RTT 以微秒为单位。

```text
B = max(1, ceil(floor(worst_p95_RTT_us / 2) × 60 / 1_000_000))
```

| 模式 | 本地输入延迟 D | 预测上限 P |
| --- | --- | --- |
| 纯延迟 | 自动取 B，手动取请求值 | 0 |
| 自动混合 | B − P | min(预留, 2, B − 1) |
| 手动混合 | 保留请求值，包括 0 | min(预留, 2, B) |

例如每次往返都是 40 毫秒，自动纯延迟取 2 帧。旧版 [th05 网页入口](../../ports/th05-mp/web/multiplayer.mjs)按最大往返时间乘 56 Hz 向上取整再加一帧，上限 9 帧，同一输入得到 4 帧。这里记录的是实现差异，不能凭旧代码认定应永久保留。

[运行中节奏校正](../../common/include/eagler/netplay/AdonisTiming.hpp)只调整墙钟节奏，不改固定逻辑步长或已提交的 D、P。产品声明的 `rollbackLimit`、房间可选的 `sendPredictionLimit` 和游戏真正保留的检查点容量要分开查。

## 旁观报文

### 公共格式

[P1 上传](../../services/relay/src/netplay-relay.mjs)使用 `0xe8` 加载荷。以下偏移从去掉封套后的第 0 字节算起，数值用小端序。[E?SV/2](../../common/include/eagler/netplay/SpectatorStageProtocol.hpp) 的问号代表作品标识，房间运行批次由 Relay 绑定。

| 字节偏移 | 32 字节公共头 |
| --- | --- |
| 0 至 3 | ASCII 标识 `E?SV` |
| 4 至 7 | 版本 2、事件类型、玩家数 2 或 3、保留字节 0 |
| 8 至 15 | 非零 `sessionId`，无符号 64 位 |
| 16、20、24、28 | 依次为非零 `gameplayAbi`、下一份输入帧号、路线键、非零事件序号，均为无符号 32 位。帧号不能是 `0xffffffff`，路线键不超过 65535 |

| 类型 | 总字节数 | 负载与含义 |
| --- | ---: | --- |
| 1 checkpoint | 40 + N | 32、36 处依次为非零格式号和 N，各 4 字节。从 40 起为 1 至 4096 字节的原生回放入口和多人资源 |
| 2 node | 40 | 32 处为依赖的检查点序号，36 为关卡 1 或 Boss 2，37 为 Boss 席位掩码，关卡时为零、Boss 时非零。末两字节为零。节点本身不消费输入 |
| 3 end | 32 | 当前流结束，帧号指向末帧之后 |
| 4 bootstrap | 32 | 仅 Relay 发送，重复刚交付的历史末端身份、位置与序号，不写入历史 |
| 5 segment-end | 32 | 当前盘结束，允许播完尾部，下一盘从新检查点开始 |

发布事件序号严格递增。确认输入另用 `E?NP/4` 类型 3，长度为 24 加每席 12 字节。偏移 8、16、20 分别存会话号、帧号和玩法 ABI。逐帧连续，身份、玩家数和玩法版本必须匹配。合作旁观的完整录像另走 `0xe9` 分片。合作重开时 P1 先发 `spectator-session`，含十六位十六进制会话号、种子与递增代次。旧代次的停止通知不能关掉新流。

### 起点和保留范围

[Relay 历史](../../services/relay/src/spectator-stages.mjs)依据产品的 `spectatorStage`、格式号和指定的 ABI 决定何时能替换旧前缀。[公共播放端](../../common/include/eagler/netplay/SpectatorStagePlayback.hpp)活动流最多保留 90 帧播放缓冲。接收、播放和提交的游标各自独立。

| 场景 | 从哪里开始 |
| --- | --- |
| 当前关可重建 | 如 th14 格式 4。验证新关头完整有效后，才释放旧输入 |
| 需要整局前缀 | th13 格式 2、th17 格式 3、th14 旧格式 3。首个关头加连续输入，后续关头作书签。th13 起点还需第 0 帧及允许的起始关 |
| th075 | `EPSV/2` 用最终选角、随机种子与时钟建局。只计战斗帧，`segment-end` 分隔对战，下一盘的关头沿用原连接 |
| th03 | [独立格式](../../services/relay/src/pc98-spectator.mjs)用原生 V14 初始状态和 `P98S/1` 批量输入。每盘以带 `match:true` 的 `spectator-session` 分隔。暂停帧标为 `native:null` |

[th075 时序记录](../../ports/th075-mp/web/cpp/sdl/Multiplayer.cpp)使用 40 字节的 `EPTM/1`。偏移 5、6、7 是模式、延迟和预测上限，8、12、16 分别为帧预算、种子和 64 位会话号。24 起依次为最差 p95 微秒、总丢失数、自动标记、最少有效样本数，各 4 字节。[兼容解析](../../services/relay/src/spectator-frame.mjs)中模式 0 为回滚，模式 1 为纯延迟。不能按公共混合模式解读。

## th09 旁观

[th09 浏览器桥](../../ports/th09/web/sdl-runtime/shared-netplay.mjs)使用独立格式。偏移 0 至 3 为标识，4 为版本，8 至 11 为帧号或计时包中的完整延迟预算，12 至 23 是构建标识。多字节数值按小端序。

| 报文 | 长度 | 内容 |
| --- | ---: | --- |
| T9SP/1 | 46 | 从 24 和 35 起分别为两席输入，每席按键 2 字节、移动模式 1 字节、两个单精度坐标 |
| T9SP/2 | 126 | 在原输入后从 46 和 86 起各带 40 字节蓄力记录 |
| T9BG/1 | 74 | 起始帧 S，24 起为随机状态 8 字节和菜单输入 42 字节 |
| T9BG/2 | 102 | 从 74 起增加 28 字节比赛参数，包括难度、双方角色、生命、机体选项和解锁位，可独立重建比赛 |
| T9RD/1 | 28 | 下一输入帧号，24 起为递增回合号，最大 1024 |
| T9SE/1 | 24 | 结束位置 E，不携带胜者 |
| T9TM/1 | 40 | 5 至 7 为模式、延迟和预测预留，24 起依次为 p95 微秒、丢失数、自动标记、样本数，均为 4 字节 |

游戏内选人也消耗线路帧号，首盘 S 可以大于 0。每盘区间为 `[S,E)`，时间线累计实际战斗输入，不能把局间菜单算进去。Relay 为晚进者保留当前盘。已入场的观众用[本地历史](../../ports/th09/web/sdl-runtime/spectator-tape.mjs)回看，[原生播放队列](../../ports/th09/web/cpp/multiplayer/SpectatorPlayback.hpp)只管待播输入。收到 T9SE 后开放本盘尾部，连接结束但没有合法末包时按中断处理。

## 对战上报

[作品契约](../../common/contracts/competition.mjs)定义时钟、角色范围和录像上限。th03、th075、th09 共用服务端确认逻辑，分作品计分和排名。th03 每帧时长为 `1000 × 9328 / 526315` 毫秒，其他两作按 60 Hz。

### 上报路径

- 经大厅上报时，游戏用 `runtime-info.match` 交付 `version:1`、`game`、`start`、`frames`、`winner` 和 `characters`。进度可省略胜者与角色。启动器转发 `competition-match`。
- th09 也可由[网页运行时](../../ports/th09/web/sdl-runtime/shared-netplay.mjs)或[桌面端](../../ports/th09/desktop/MatchReplayUpload.cpp)直接发送 `th09-match`。网页直报需要 Relay 声明支持且通道已打开，未能发送时仍可经大厅转发。直报的比赛结果必须含胜者和双方角色，Relay 按已入场席位和当前连接补齐批次。

### 从比分到账号记录

[房间服务](../../services/relay/src/netplay-relay.mjs)在开局时绑定成员、两席账号和是否计分。活动对局的一号位报告可以更新房间比分。要把战报投递到账号服务，Relay 还须用 `ACCOUNT_RELAY_SECRET` 启用账号接入，并用 `EAGLER_NETPLAY_COMPETITION_OUTBOX` 或旧名 `EAGLER_NETPLAY_TH09_OUTBOX` 配置[持久队列](../../services/relay/src/competition-outbox.mjs)。同一非空账号占两席时不记录。非计分房的投递带 `rated:false`，不能用有没有战报反推是否计分。

[双方确认](../../services/relay/src/competition-room-stats.mjs)逐席记录终局报告的起帧，再比较另一席。起帧、时长、胜者和双方角色必须一致，th09 旧报告兼容角色缺失。同席已接收的终局报告不能用相同或更早的起帧改报。例如两席对胜者意见不同，第二席再报正确值，房间已有比分，队列仍收不到这一盘。

`POST /api/internal/<game>/rounds` 以 `duelId` 标识这组对战，`roundId` 由开局序号和起帧组成。双方都报了角色且至少一席有账号时，Relay 才请求录像上传许可。收到 `competition-replay-upload` 后，客户端用 `POST /api/v1/<game>/replays` 提交录像，通过 `competition-replay-saved` 回送回执。Relay 核对签名、对战和该盘的结算记录后才播报。调用方还须处理[同号房间复用](netplay.md#对战与评分)。

榜单、个人战报、按盘下载使用[统一的查询入口](../../launcher/app/models/competitive-games.ts)。不要把房间的实时比分当成账号已入账的证据。
