# 部署 Relay

本目录提供环境变量、Nginx 和 systemd 样例。Relay、昵称数据库和日志应放在静态网站目录之外。

## 准备

1. 在仓库中运行 `npm ci && npm test`；生产环境建议用 `npm run package -- /path/to/new-relay-package` 生成独立发布目录。
2. 将 [`relay.env.example`](relay.env.example) 复制到服务机的 `/etc/eagler-touhou/relay.env`，填写实际配置。真实密钥与 SQLite 数据保存在服务机的仓库目录之外。
3. 将 [`nginx-relay.conf.example`](nginx-relay.conf.example) 的 `location /netplay-relay/` 放进公网 HTTPS 虚拟主机。默认上游为 `127.0.0.1:18142`；Relay 应绑定同一回环地址。
4. 让代理覆盖 `X-Real-IP` 为真实客户端地址，并将代理的精确 IP 配到 `EAGLER_NETPLAY_TRUSTED_PROXIES`。回环 Nginx 使用 `127.0.0.1`。
5. 安装 [`eagler-netplay-relay.service`](eagler-netplay-relay.service)，按实际发布目录修改工作目录和启动路径，再启用服务。

## 检查

- `nginx -t` 通过，WebSocket Upgrade 请求可经 `/netplay-relay/` 建立连接。
- 服务监听地址与 Nginx 上游相同，环境文件中的可信代理 IP 与连接来源一致。
- 用公网代理验证来自不同 IP 的房间配额相互隔离；离开房间后配额释放。
- 配置 `EAGLER_NETPLAY_STATUS_PORT` 时，核对本机 `GET /status` 随入座、旁观和离开更新；标准发布包已包含该接口，无需额外注入模块。端口占用或配置无效会使服务启动失败。
- 双端分别验证直连和 TURN 能进入 `route=rtc`。连接失败时两端收到 `route=failed` 并回到等待室。

## 游客站

游客站用默认配置即可。进入独立发布目录，运行 `npm ci --omit=dev`，再运行 `npm start`。用两个浏览器分别入座，确认可以互发快捷消息、开始游戏和断线重连。构建网页时关闭 `VITE_ACCOUNTS_ENABLED`，页面会隐藏登录和自由聊天入口。

## 可选账号服务

| 配置 | 生效范围 |
| --- | --- |
| `ACCOUNT_RELAY_SECRET` | 至少 32 个字符。校验兼容账号服务签发的房间身份票据，启用账号聊天。 |
| `EAGLER_NETPLAY_ACCOUNT_CHAT=0` | 关闭自由聊天、举报和撤回轮询，保留身份校验、快捷聊天和已配置的战绩上报。 |
| `ACCOUNT_API_INTERNAL_URL` | 默认 `http://127.0.0.1:18410`。聊天和战绩通过内部接口访问。 |
| `CHAT_BRIDGE_SECRET` | 内部请求凭据。缺省使用 `ACCOUNT_RELAY_SECRET`。 |
| `ACCOUNT_CHAT_ROOM_NAMESPACE` | 为共用账号服务的部署区分房间实例。 |
| `EAGLER_NETPLAY_COMPETITION_OUTBOX` | SQLite 文件路径。配置后持久排队上报战绩，接口恢复后按顺序重试。 |

自由聊天只在 Relay 内存中保留每个房间最近 50 条。最后一名成员离开且重连宽限期结束后，房间和聊天记录一起释放。发送前只查询账号的会话和禁言状态。收到举报时，Relay 按消息编号提取原文和同房间前后各至多两条消息。账号服务保存举报证据和处理结果。战绩历史通过独立接口获取。

账号接口不可用时，快捷聊天、建房和游戏继续运行。用保护服务进程的环境文件存放密钥。网页构建和静态目录都不需要密钥。

## 独立审核服务

Relay 配置 `NICKNAME_BRIDGE_SECRET` 后，将游客昵称与房间名审核交给独立 HTTP 服务。安装发布包中的 [`eagler-nickname-api.service`](eagler-nickname-api.service)，按实际发布目录修改工作目录和启动路径。将 [`nickname-api.env.example`](nickname-api.env.example) 复制到 `/etc/eagler-touhou/nickname-api.env`，配置审核服务密钥和数据库路径。环境文件放在静态站点之外，限制读取权限；Relay 环境只需相同的桥接凭据和端口。

先启用审核服务，再启动使用桥接的 Relay。同一份游客数据库由审核服务独占，实例不重复启动。服务始终绑定 `127.0.0.1`，`NICKNAME_BRIDGE_PORT` 默认是 18411；反向代理不公开该端口。

部署后核对监听进程、两端端口及凭据，并通过 Relay 实际使用的连接配置请求 `POST /room-name`，请求体为 `{"address":"<客户端IP>","name":"<房间名>"}`。普通名称应按审核策略处理，链接样本应被拒绝，错误凭据返回 403。服务调用通过后，再从公网浏览器创建或修改房间名，确认大厅更新；接口样本结果与浏览器流程分别记录。

## 对战链路

默认由 WebRTC 承载玩家输入，ICE 在可用的直连与 TURN 候选间选择。Relay 负责房间、信令与旁观。`EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK=0` 阻止服务在 WebRTC 失败时选择 WebSocket 对战链路；新 Runtime 也默认拒绝该回退。切换已有站点时，应配套发布包含新客户端策略的全部多人 Runtime，并验证失败后的等待室恢复。

兼容旧对战链路时，服务端设置 `EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK=1`，同时由客户端明确设置 `netplayAllowWebsocketFallback=true`。

## TURN

coturn 的配置生成见 [services/turn](../../turn/README.md)。静态部署可在 Relay 设置与 coturn 匹配的 `EAGLER_NETPLAY_TURN_URLS` 和 `EAGLER_NETPLAY_TURN_SHARED_SECRET`。

### 动态下发

1. 监控端在 `selection-config.json` 的 `nodes` 登记稳定的 `id`、`urls`、`secret` 和可选的 `region`。将 `enabled` 设为 `false` 可暂停节点。迁移时先把旧 `priority` 中未列出的节点标为停用，再移除 `priority` 和 `activeConfig`。
2. 采集和容量服务运行 `turn-monitor/turn_selection.py`，在同一把锁下更新判定结果。两端同步器和导出器须配套升级到 `eagler/turn-selection/2`。同步器校验时效、本地地址白名单和 TLS 目标，只给该目标附加桥接地址。空池不下发 TLS 地址。删除旧同步配置的 `backupFile`。
3. Relay 的 `EAGLER_NETPLAY_TURN_CONFIG_FILE` 指向同步器写入的私有文件。每秒最多重读一次，读取失败保留上次有效配置，首次读取前使用静态配置。文件放在静态站点之外，只授予服务用户读取权限。最多 16 KiB、4 个节点，每个节点 1–8 个地址。下例中的密钥由同步器填入，浏览器只收到短期凭据。

```json
{"nodes":[{"urls":["turn:turn.example.com:3478?transport=udp"],"sharedSecret":"SAME_AS_COTURN"}]}
```

`{"nodes":[]}` 明确撤回所有普通 TURN，仍可直连。房间预检从当前池抽样一台。Mesh 开局按局打乱全部候选顺序，所有席位共用同一份快照。更新不会重排进行中对局的线路编号。代理仅处理境外补充服务，不能追加本地旧节点。

### 健康判定和状态

- `healthy` 和 `unknown` 都参加选路。`degraded` 和容量监控判定的 `saturated` 暂停下发。TLS 默认目标仅用于桥接。
- 忽略停用节点和满 15 分钟的线路样本。矩阵超过 180 秒时暂停发布。无异常来源且有连续三轮正常记录才确认健康。
- 同一探测端有正常对照、目标丢包达到 5% 或持续劣化、且无其他来源确认健康时撤回目标。至少两端报告异常且一端已判劣化时也撤回。
- 如果一个探测端测到另一端异常，同时测到后者报错的至少两个目标连续三轮正常，本次忽略后者的探测结论。保留原始样本和其他来源对它的判定，每轮重新评估。

`selectionState` 同目录的 `turn-status.json` 是不含凭据的状态快照，格式为 `eagler/turn-status/1`。`updatedAt` 为矩阵时间，`evaluatedAt` 为判定时间（Unix 秒）。`nodes` 给出 ID、显示名、健康、下发资格、探测可信度和可用的负载值。缺测为 `null`。`paths` 保留每条线路收发包数、丢包、延迟和抖动。汇总历史按 `source`、`target`、`sampledAt` 去重。过期快照不能作为当前状态。
