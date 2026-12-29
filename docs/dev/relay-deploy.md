# 部署 Relay

使用独立发布包时，从包根目录执行命令，样例都在 `deploy/`。在源码仓库中查看样例请打开 `services/relay/deploy/`。服务目录、密钥、SQLite 和日志都放在静态站点之外。

## 接入公网代理

1. 准备 Node.js 22.13 或更高版本。确认包内有 `server/netplay-relay.mjs`，运行 `npm ci --omit=dev --ignore-scripts`。
2. 将 `relay.env.example` 复制到 `/etc/eagler-touhou/relay.env`，设置 `EAGLER_NETPLAY_RELAY_HOST=127.0.0.1` 与 `EAGLER_NETPLAY_RELAY_PORT=18142`。进程省略这两项时监听 `0.0.0.0:18142`。
3. 将 `nginx-relay.conf.example` 中的 `/netplay-relay/` 放入公网 HTTPS 虚拟主机，确保上游与监听端口一致。代理用客户端地址覆盖 `X-Real-IP`。把实际代理的 IP 逐个填入 `EAGLER_NETPLAY_TRUSTED_PROXIES`，逗号分隔。
4. 按实际发布目录调整 `eagler-netplay-relay.service` 的工作目录、用户和启动路径，安装并启用。先运行 `nginx -t`，再从客户端验证 WebSocket 升级、两个不同来源地址的房间配额及离房释放。

可设置 `EAGLER_NETPLAY_STATUS_PORT`，在回环地址通过 `GET /status` 检查入座、旁观和离开。端口无效或被占用会导致服务启动失败。统计没有计入未入座访客和独立传输连接，不能凭零人数决定重启。

## 独立审核服务

启用游客昵称和房间名审核时，同一份游客数据库只交给一个审核进程。使用桥接时按以下顺序启动。

1. 将 `nickname-api.env.example` 复制到 `/etc/eagler-touhou/nickname-api.env`。设置 `EAGLER_NETPLAY_NICKNAME_STATE`、`EAGLER_NETPLAY_NICKNAME_API_KEY` 及至少 32 字符的 `NICKNAME_BRIDGE_SECRET`。限制环境文件的读取权限。
2. 安装并启动 `eagler-nickname-api.service`，或在包内运行 `npm run start:anonymous-api`。服务只监听 `127.0.0.1`，`NICKNAME_BRIDGE_PORT` 默认 18411，不对公网代理。
3. Relay 使用相同的桥接密钥和端口。用 Relay 的配置向本机 `POST /room-name` 发送 Bearer 凭据和 `{"address":"<客户端IP>","name":"<房间名>"}`。核对普通名称通过审核、链接被拒和错误凭据返回 403。再从公网创建或修改房间名，检查大厅同步。游客昵称另有 `POST /current` 和 `POST /submit`。

## 原生 UDP

`EAGLER_NETPLAY_NATIVE_UDP_ADDRESS` 填客户端能访问的 `IPv4:端口`。内外端口不同时设置 `EAGLER_NETPLAY_NATIVE_UDP_BIND_PORT`，监听地址由 `EAGLER_NETPLAY_NATIVE_UDP_BIND` 指定。需要 Swarm 中继时，配置 `EAGLER_NETPLAY_SWARM_CONTROL_URL` 和 `SWARM_ACCESS_TOKEN`，分别验证直连、直连失败后中继接管和中继无法分配。

## TURN

部署 coturn 后设置 `EAGLER_NETPLAY_TURN_URLS`。签发短期凭据时，`EAGLER_NETPLAY_TURN_SHARED_SECRET` 与对应 coturn 的密钥一致。可用 `EAGLER_NETPLAY_TURN_TTL_SECONDS` 设置有效期。另配 Swarm TURN 时，用 `EAGLER_NETPLAY_SWARM_TURN_URLS` 和 `EAGLER_NETPLAY_SWARM_TURN_SHARED_SECRET`。

需要动态切换时，把 `EAGLER_NETPLAY_TURN_CONFIG_FILE` 指向仅限服务读取的 JSON，用临时文件原子替换。地址与密钥一起更新。

```json
{"urls":["turn:turn.example.com:3478?transport=udp","turn:turn.example.com:3478?transport=tcp"],"sharedSecret":"SAME_AS_COTURN"}
```

文件上限 16 KiB，主节点与可选的 `backups` 中至多三个备用节点各提供 1 至 8 个 `turn:` 或 `turns:` 地址和非空密钥。Relay 从环境配置起步，按请求每秒最多读取一次。无效配置保留上一份可用值。更换节点后，对照房间测速、开局信令和网络诊断收到的 `iceServers`。既有连接继续使用原节点。

双端验证 WebRTC 直连、TURN 和选路失败返回等待室。要判断是否允许 WebSocket 承载输入，同时检查部署开关 `EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK` 和作品的 `allowRelayFallback`。升级服务时用新旧客户端各验第一帧、连接失败和下一局重新准备。
