# 部署 Relay

本目录提供环境变量、Nginx 和 systemd 样例。Relay、昵称数据库和日志应放在静态网站目录之外。

## 原生 UDP

- 用 `EAGLER_NETPLAY_NATIVE_UDP_ADDRESS` 声明客户端访问的 IPv4 地址和 UDP 端口。内外端口不同的主机用 `EAGLER_NETPLAY_NATIVE_UDP_BIND_PORT` 指定监听端口，监听地址用 `EAGLER_NETPLAY_NATIVE_UDP_BIND`。
- 需要中继时，通过现有 Swarm 控制地址和 `SWARM_ACCESS_TOKEN` 分配两份 UDP 转发授权。分别检查协调端不可用和中继分配失败。

## 准备

1. 在独立发布包根目录运行 `npm ci --omit=dev`，确认 `server/netplay-relay.mjs` 存在。从源码构建时，先在 `services/relay/` 运行 `npm ci`、`npm test` 和 `npm run package -- /path/to/new-relay-package`。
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

## 独立审核服务

Relay 配置 `NICKNAME_BRIDGE_SECRET` 后，将游客昵称与房间名审核交给独立 HTTP 服务。安装发布包中的 [`eagler-nickname-api.service`](eagler-nickname-api.service)，按实际发布目录修改工作目录和启动路径。将 [`nickname-api.env.example`](nickname-api.env.example) 复制到 `/etc/eagler-touhou/nickname-api.env`，配置审核服务密钥和数据库路径。环境文件放在静态站点之外，限制读取权限；Relay 环境只需相同的桥接凭据和端口。

先启用审核服务，再启动使用桥接的 Relay。同一份游客数据库由审核服务独占，实例不重复启动。服务始终绑定 `127.0.0.1`，`NICKNAME_BRIDGE_PORT` 默认是 18411；反向代理不公开该端口。

部署后核对监听进程、两端端口及凭据，并通过 Relay 实际使用的连接配置请求 `POST /room-name`，请求体为 `{"address":"<客户端IP>","name":"<房间名>"}`。普通名称应按审核策略处理，链接样本应被拒绝，错误凭据返回 403。服务调用通过后，再从公网浏览器创建或修改房间名，确认大厅更新；接口样本结果与浏览器流程分别记录。

## 对战链路

分别测试原生 UDP 直连与中继、WebRTC 直连与 TURN，以及获准使用的 WebSocket 回退。`EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK=0` 只关闭全局许可。要确认站点没有通过 WebSocket 传输游戏输入，还要核对作品许可和实际选中的通道。

更新站点时，用新旧客户端分别验证开局首帧、选路失败后返回等待室，以及下一局能否重新准备。

## TURN

TURN 需独立部署。使用短期凭据时，Relay 与 coturn 的 `EAGLER_NETPLAY_TURN_SHARED_SECRET` 必须一致。

设置 `EAGLER_NETPLAY_TURN_CONFIG_FILE` 后，Relay 按请求读取动态配置，每秒最多读取一次。JSON 将节点地址和对应密钥一起发布：

```json
{"urls":["turn:turn.example.com:3478?transport=udp","turn:turn.example.com:3478?transport=tcp"],"sharedSecret":"SAME_AS_COTURN"}
```

配置文件放在静态站点之外，授予 Relay 运行用户读取权限，并用临时文件加原子替换发布。文件最多 16 KiB，包含 1–8 个 `turn:` 或 `turns:` 地址和非空共享密钥。初始配置来自环境变量；动态配置通过校验后整体生效，读取失败或内容无效时继续使用上一份有效配置。短期凭据始终由对应节点的密钥签发，浏览器收到地址、短期用户名和凭据。

房间测速的 `state.roomProbe.iceServers`、游戏信令的 `peers.iceServers` 和网络诊断的 `diagnostic-ready.iceServers` 共用当前配置。节点切换作用于后续下发，已建立的连接继续使用原节点。在源码目录运行 `npm test` 可对照源码与发布包，验证三个入口能否同步切换。
