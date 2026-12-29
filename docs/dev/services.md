# 站点服务

玩家进站和下载依赖页面与文件。进房后，Relay 负责会话、信令和旁观，玩家输入另选通道。状态页读到的是监测结果。页面可用、房间可见和能打完一局需要分别验证。

| 要排查什么 | 先看哪里 |
| --- | --- |
| 页面旧版、资源策略不对 | [站点分发](#站点分发)的发布身份与实际入口 |
| 资源下载失败、切换节点后无法续传 | [资源路由](#资源路由)的库存和 Range 响应 |
| 搜不到房间、进房后无法开始 | [Relay](#relay) 的连接和[协商结果](relay-protocol.md#玩家输入通道) |
| WebRTC 直连能用，经中继时失败 | [TURN](#turn) 的凭据、分配和端口 |
| 状态页过期或缺数据 | [遥测](#遥测)的探测目标和代理 |

下文命令默认从仓库根目录执行。私有配置、数据库和验证回执留在发布目录之外。站点恢复另见[恢复流程](site-recovery.md)。

## Relay

[房间服务](../../services/relay/src/netplay-relay.mjs)与客户端共用[产品声明](../../common/contracts/product-catalog.mjs)。先读[房间和本局](../design/netplay.md#房间与本局)，再按[服务端协议](relay-protocol.md)核对消息。

用 Node.js 22.13 或更新版本。在同一检出目录内准备 `services/relay`、`common/contracts`、`tools/testing` 和 `docs/dev`。进入 `services/relay` 后执行以下命令。

```sh
npm ci --ignore-scripts
npm test
EAGLER_NETPLAY_RELAY_HOST=127.0.0.1 npm start
```

在本机连接 `ws://127.0.0.1:18142/`，用两名成员验证入座、开局、离房和下一局。测试[房间广播](../../services/relay/scripts/benchmark-directory.mjs)时用 `npm run benchmark:directory` 对照摘要计算次数、CPU 时间和内存。模拟连接不包含线上网络与旁观历史。

在同一目录执行 `npm run package -- /absolute/path/to/new-relay-package`，输出目录必须尚不存在。独立包内的 `deploy/README.md` 来自[部署说明](relay-deploy.md)。代理、原生 UDP、审核服务与动态 TURN 均按其中的样例配置。在[部署样例目录](../../services/relay/deploy/)查看[服务环境](../../services/relay/deploy/relay.env.example)、[代理](../../services/relay/deploy/nginx-relay.conf.example)与[审核进程](../../services/relay/deploy/nickname-api.env.example)。核对包内 `server/`、依赖锁和[许可](../../services/relay/LICENSE)后，从独立包重验开局。

## TURN

TURN 为 WebRTC 中继流量。客户端先从 Relay 取得 ICE 配置。用[配置样例](../../services/turn/turn.env.example)准备私有环境文件，指定 `EAGLER_NETPLAY_TURN_REALM` 和至少 24 字节的 `EAGLER_NETPLAY_TURN_SHARED_SECRET`。Relay 和对应的 coturn 使用相同密钥。

```sh
set -a
. /path/to/private/turn.env
set +a
node services/turn/render-coturn-config.cjs --output /path/outside/repository/turnserver.conf
node --test services/turn/tests/test-netplay-service-config.mjs
```

部署方安装 coturn，加载生成的配置，保留文件权限 `0600`。核对主机与云防火墙。默认监听 UDP 和 TCP 的 3478，中继分配 UDP 49152 至 65535。启用 TLS 时同时设置证书和私钥，默认 TLS 端口 5349。再按[动态节点配置](relay-deploy.md#turn)验证真实对局经 TURN 传输。STUN 成功只说明端口可达。

## 遥测

[服务](../../services/telemetry/src/netplay-telemetry.mjs)需要 Node.js 22.13 或更新版本。在 `services/telemetry` 执行 `npm test`。配置环境后运行 `npm start`，默认监听 `127.0.0.1:18153`。

| 环境变量 | 用途 |
| --- | --- |
| `EAGLER_NETPLAY_TELEMETRY_ORIGIN` | 允许提交样本的网页来源 |
| `EAGLER_NETPLAY_TELEMETRY_PORT` | HTTP 端口 |
| `EAGLER_NETPLAY_TELEMETRY_STATE` | 保存历史的 JSON 文件 |
| `EAGLER_NETPLAY_STATUS_CONFIG` | 探测目标与显示配置的 JSON 文件 |

```json
{
  "showDownloads": true,
  "targets": [
    {"id":"website","label":"站点","kind":"site","url":"https://example.com/"},
    {"id":"download","label":"资源","kind":"resource","url":"https://files.example.com/probe.bin"},
    {"id":"relay","label":"房间","kind":"websocket","url":"wss://example.com/netplay-relay/"},
    {"id":"turn","label":"TURN","kind":"turn","url":"stun:turn.example.com:3478"}
  ]
}
```

状态页随启动器发布到 `/uptime/`。按[代理配置](../../launcher/examples/deployment/nginx.conf)转发 `/uptime/summary` 与 `/netplay-stats/` 并关闭访问日志。Worker 从独立 Relay 域名查询时，该域名也要代理状态接口。请求 `/uptime/summary`，将查询参数 `range` 分别设为 `24h`、`7d`、`90d`，核对响应中的 `range`。无采样时保留空档，过期时显示未知。

`targets` 和 `loadNodes` 可用 `publicId`、`publicLabel` 隐去内部名称，历史按内部 `id` 累积。`showDownloads: false` 隐藏下载组。公开摘要只返回公开字段。查看内部负载时，在私有配置中设置 32 至 256 字符的 `adminToken`，请求 `/netplay-stats/summary` 时用 Bearer 凭据，确认响应不缓存。

## 资源路由

[路由器](../../services/resource-router/router.mjs)按当前站点清单查找文件。节点库存必须同时匹配路径、字节数和 SHA-256。旧文件即使路径相同也不会入选。

在 `services/resource-router` 使用 Node.js 22.18 或更新版本执行 `npm test`，再运行 `node router.mjs /absolute/path/to/resources.json`。配置示例只写一个站点。同站的备用节点加入 `nodes`，仅应急时使用的节点加 `emergency: true`。

```json
{
  "port": 18290,
  "sites": {
    "play.example.org": {
      "root": "/srv/launcher/current",
      "nodes": [
        {"id":"first","origin":"https://files.example.org","weight":1,"inventoryFile":"/srv/inventory/first.json"}
      ]
    }
  }
}
```

代理同时转发资源路径与 `/_eagler/resource-routes` 到回环端口，覆盖 `X-Resource-Site` 为站点域名、`X-Resource-Client` 为真实来源。用 `/_status` 看各节点匹配数和错误。普通 GET 或 HEAD 返回 307，保留版本参数。请求 `/_eagler/resource-routes?path=<编码后的资源路径及查询串>` 应返回同一资源的 `path`、`bytes`、`sha256` 和有序 `sources`。没有已验证的在线来源时返回 503。

### 发布库存

在 `services/resource-router` 安装 [Python 依赖](../../services/resource-router/requirements.txt)。将[配置样例](../../services/resource-router/publication.example.json)中的三个对象分别保存为对应配置文件。

1. 权威站导出发布后执行 `python3 publication.py catalog authority.json`。清单读取当前程序和资源元数据。测试站可通过 `additionalSources` 合入，路径相同但内容或分类冲突时停止发布。
2. 资源节点执行 `python3 publication.py node node.json`。校验文件摘要和公开 HTTPS 响应。公开 `report`，将含本地文件属性的 `receipt` 留在私有目录。可用 `upstream` 补文件，摘要匹配后原子替换。
3. 权威站执行 `python3 publication.py routes routes.json`，同步各节点的 `inventoryFile` 到各路由器。若设置 `catalogFile`，其 `releaseId` 应匹配站点。部分镜像用 `availableOnly` 登记实有文件。可选节点用 `required: false`，协议检查失败时撤掉该节点。任一普通资源没有可用来源时，保留上次有效库存并告警。
4. 在测试环境运行 `python3 -m unittest discover -p test_publication.py`。首次全量通过后，重跑不变的发布，检查摘要复用与轮转抽查。资源节点和权威站分别启用 `eagler-resource-inventory.timer` 和 `eagler-resource-routes.timer`，停掉仍在写同一库存的旧任务。

### 从玩家入口验收

从实际站点来源请求头一字节，检查 206、Content-Range、长度和 ETag，再验 HEAD、OPTIONS、404 与 416 的跨域响应。单值头重复会使浏览器拒绝读取，可对照 [Nginx 的 416 处理](../../services/resource-router/nginx-range-errors.conf)。只提供文件的节点在发现接口或 `/site-network.json` 返回 404 时仍需 CORS 与 `Cache-Control: no-store`，让浏览器回到原文件地址。

在 `launcher` 内用 `EAGLER_TEST_TLS_CERT`、`EAGLER_TEST_TLS_KEY` 指定测试证书和密钥，运行 `npm run test:resource-download:browser`。验证下载中断后按 Range 续传、对方忽略 Range 返回 200 时重读完整响应、取消下载后不再发请求。最后在真实入口完整下载一份文件，核对字节数与摘要。

## 站点分发

[同步器](../../services/edge-home/sync.py)从主站同一份发布快照生成静态资源和 R2 对象。账号请求转到已有入口。准备 Linux、Python、Node.js 和 curl。参照[配置](../../services/edge-home/config.example.json)，指定已导出的 `source`、保存同步锁与 `published.json` 的 `stateDirectory`、来源 `resourceOrigins` 和存储上限 `maxStorageBytes`。

```sh
python3 -m pip install -r services/edge-home/requirements.txt
node --test services/edge-home/test-worker.mjs services/edge-home/test-resource-gateway.mjs
python3 -m unittest discover -s services/edge-home -p test_sync.py
```

发布时用同一 Python 环境执行 `python3 services/edge-home/sync.py /etc/eagler-edge-sync/config.json`。按实际路径安装[同步服务](../../services/edge-home/eagler-edge-sync.service)与[定时器](../../services/edge-home/eagler-edge-sync.timer)。`apiProxy` 只影响 Cloudflare API。公网校验使用 `publicHost`，资源路由探测使用 `edgeProbeHost`。外部 `probeCommand` 要另外传入正确的公开域名，避免在预览站验证正式站文件。

核对活动 Worker、`/edge-release.json` 与发布快照。边缘转换会重算预缓存摘要，按本节点实际发布内容验证。公开站点对原版资源默认仅接受导入，th01 至 th05 另有下载例外。分别验证允许的程序、语言包、音乐与磁盘块能读取，受限的原版资源不能获取。发布校验失败应恢复上一活动版本。同版本重跑可按 `r2Catalog` 补齐缺失或长度不符的对象。
