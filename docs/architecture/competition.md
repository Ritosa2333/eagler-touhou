# 对战资料与评分

作品共用评分模型、个人页曲线、房间评分和作品选择器。作品适配负责角色定义、对局记录与录像格式。

| 职责 | 实现 |
| --- | --- |
| 作品登记、角色范围、评分服务可用性、接口路径和结算事件 | [`competitive-games.ts`](../../launcher/app/models/competitive-games.ts) |
| 分数、名次历史与角色评分的数据校验 | [`ratings.ts`](../../launcher/app/models/ratings.ts) |
| 账号评分读取、轮询、结算刷新和房间评分卡上下文 | [`services/ratings.ts`](../../launcher/app/services/ratings.ts) |
| WHR／名次切换、角色对照、指针与键盘选点、动效和样式 | [`RatingHistory`](../../launcher/app/components/ratings/RatingHistory.tsx) |
| 房间与大厅的分数、局数和相对强度 | [`RatingText`](../../launcher/app/components/room/RatingText.tsx) |
| 对战／格斗分组的作品入口 | [`RatingGamePicker`](../../launcher/app/components/launcher/RatingGamePicker.tsx) |

登记覆盖 th03、th075、th09、th19。当前 th09 提供评分服务，个人页据登记决定可用入口。曲线组件接收角色名称、画像与历史数据，作品侧提供翻译和回放入口。

账号 API 的 `whr.ts` 统一维护 WHR 求解器、模型版本和评分策略，覆盖初始分与不确定度、时间扩散、重复对手权重、活跃判定和榜单默认局数。各作品的数据存储与对局确认由各自适配器负责。前端从榜单响应的 `default_min_games` 读取默认局数。

评分接口按作品区分：`v1/<game>/ratings` 读取房间评分卡，`v1/<game>/ratings/board` 读取榜单，`v1/profiles/<username>/<game>-duels` 读取公开个人资料。前端缓存按作品与账号隔离，结算事件按作品刷新。
