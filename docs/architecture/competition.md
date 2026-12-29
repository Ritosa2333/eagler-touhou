# 对战资料与评分

th03、th075、th09 共用对局确认、WHR 评分、云录像和展示入口。每作独立计分、排名和统计。th19 的入口由作品登记控制，评分服务尚未启用。

| 职责 | 实现 |
| --- | --- |
| 作品标识、角色范围、原生时钟、录像限制、协议版本 | [`competition.mjs`](../../common/contracts/competition.mjs) |
| 前端接口路径、角色名称、可用性、结算事件 | [`competitive-games.ts`](../../launcher/app/models/competitive-games.ts) |
| 榜单、个人曲线、角色评分的校验 | [`ratings.ts`](../../launcher/app/models/ratings.ts) |
| 大厅和房间评分、分作品缓存与结算刷新 | [`services/ratings.ts`](../../launcher/app/services/ratings.ts) |
| 双方确认与持久投递队列 | [`competition-room-stats.mjs`](../../services/relay/src/competition-room-stats.mjs)、[`competition-outbox.mjs`](../../services/relay/src/competition-outbox.mjs) |
| 录像字节与上传凭证匹配、重试 | [`competition-replay-upload.mjs`](../../common/browser/competition-replay-upload.mjs) |
| 个人对局、录像列表、共享播放器 | [`ProfileDuels`](../../launcher/app/components/launcher/ProfileDuels.tsx)、[`DuelReplayGroup`](../../launcher/app/components/player/DuelReplayGroup.tsx)、[`ReplayWorkspace`](../../launcher/app/components/player/ReplayWorkspace.tsx) |

## 对局和录像协议

Runtime 通过 `runtime-info.match` 报告 `{version:1, game, start, frames, winner, characters:[p1,p2]}`。`start` 是本次房间运行的起始帧，`frames` 使用该作原生时钟，`winner` 为 0 或 1。进度消息可省略胜者和角色。th03 每帧为 `1000×9328÷526315` 毫秒，th075 和 th09 为 60 Hz。

主站将报告转为大厅的 `competition-match` 消息。Relay 校验当前作品、运行批次和入座身份，双方的起始帧、时长、胜者与角色一致后才写入队列。队列重启续传，API 幂等接收。th09 的旧消息格式继续由同一确认入口处理。

API 返回上传凭证，Relay 通过 `competition-replay-upload` 发给两位玩家。Host 按作品、房间批次和起始帧匹配原生录像。复制录像后，上传可独立于游戏 iframe 完成。

[Launcher](../../launcher/app/services/account-replay.ts) 先匿名探测账号入口，再向选定地址的 `POST /api/v1/<game>/replays` 上传。临时网络错误只在凭证有效期内用原地址重试，重复上传不重复计数。

API 校验录像格式和对应对局，返回按作品签名的回执。主站将其转为 `competition-replay-saved`，Relay 验签后播报上传完成。新作品的结算消息为 `competition-rating`，th09 兼容既有 `th09-rating` 消息，结算内容携带 `game`。

| 作品 | 原生格式 | 单文件上限 |
| --- | --- | --- |
| th03 | `.th03r`，保存房间启动至对局结束的输入前缀及对局元数据 | 32 MiB |
| th075 | 原版 `.rep` | 4 MiB |
| th09 | `.rpy`、扩展录像及既有云录像封装 | 1 MiB |

## API 与数据

| 用途 | 路径 |
| --- | --- |
| Relay 记录对局 | `POST /api/internal/<game>/rounds` |
| 房间评分卡 | `GET /api/v1/<game>/ratings` |
| 榜单 | `GET /api/v1/<game>/ratings/board` |
| 个人对战资料 | `GET /api/v1/profiles/<username>/<game>-duels` |
| 个人录像集合 | `GET /api/v1/profiles/<username>/<game>-replays` |
| 对局录像列表、文件 | `GET /api/v1/<game>/duels/<duelId>/replays[/<roundId>]` |

账号 API 的 `whr.ts` 共用模型、参数和榜单策略。每作有独立求解状态、查询范围和刷新事件，前端从 `default_min_games` 读取榜单默认局数。既有 SQLite `th09_*` 表新增 `game` 字段，历史数据默认归入 th09，原评分状态沿用编号 1。存储对象、每日 16 MiB／500 文件和总计 1 GiB 配额由账号服务统一管理。

云录像沿共享文件导入和播放器入口播放。th03、th075 的原生解析器提供作品差异，个人页和播放器共用录像列表与下载操作。
