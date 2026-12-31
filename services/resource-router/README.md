# 资源下载服务

资源分流服务按站点当前 Package 清单核对节点库存，路径、字节数和 SHA-256 一致的节点才参与下载。Launcher 优先从主源下载，切换节点时自动续传。服务使用 Node.js 22.18+，无第三方运行依赖。

路由器自动读取当前 Site Manifest 中的全部 Package Descriptor 和语言包，包含带版本名的描述文件。旧站点缺少 Site Manifest 时继续发现普通 `thxx.package.json`；现有 `packageGames`、`languageGames` 配置作为补充。

作品编号支持字母与数字，例如 `th075`、`thsss` 和 `hsob`，不以东方数字编号筛选资源包。

## 运行

```sh
node router.mjs /absolute/path/to/resources.json
npm test
```

配置示例：

```json
{
  "port": 18290,
  "sites": {
    "play.example.org": {
      "root": "/srv/launcher/current",
      "nodes": [
        {"id": "first", "origin": "https://assets.example.org", "weight": 1,
         "inventoryFile": "/srv/inventory/first.json"},
        {"id": "second", "origin": "https://mirror.example.org", "weight": 1,
         "inventoryFile": "/srv/inventory/second.json"}
      ]
    }
  }
}
```

服务绑定 IPv4 loopback。反向代理将资源请求转发到该端口，覆盖 `X-Resource-Site` 为当前站点域名，覆盖 `X-Resource-Client` 为真实客户端地址。反向代理同时将 `/_eagler/resource-routes` 转发到同一服务；CDN 保留该接口的回源请求。每个域名使用自己的发布目录；库存每十五秒刷新。`/_status` 提供各站节点匹配数量和错误。

站点可用 `catalogFile` 指向现有权威资源清单，将分片及结构化语言包一并纳入统一选路。清单的 `releaseId` 必须匹配该站当前发布，路径、长度和摘要仍与各节点已验证库存逐项匹配。Nginx 的资源请求和发现接口均交给同一服务，避免用按作品写死的节点表覆盖候选。

## 下载与备用节点

普通 GET、HEAD 返回 307，保留原始路径和版本参数。客户端请求 `/_eagler/resource-routes?path=<已编码的资源路径与查询参数>` 获取 `eagler-touhou/resource-routes/1` JSON。响应包含 `path`、`bytes`、`sha256`、有序地址列表 `sources` 和整数 `primaryCount`。首个地址与 307 跳转目标一致。

`sources` 的前 `primaryCount` 个地址是该文件的可用主源，其余是标记为 `emergency: true` 的备用源。只有备用源时，`primaryCount` 为 0。清单中有该文件但没有可用节点时，发现接口返回 503，`sources` 为空数组，`primaryCount` 为 0。旧服务省略该字段时，Launcher 将所有地址视为同级。

路由发现限时 2.5 秒。Launcher 优先使用健康主源，同级内优先复用本次会话下载成功的节点。首次下载有多个主源时，并行比较两个主源的 Range 首段。只有一个主源时直接下载，等待首字节满 1 秒可请求备用源。传输中连续 4 秒未收到新数据时立即换源。

每 3 秒检查下载速度。剩余数据超过 64 KiB、速度大于零且低于 100 KiB/s 时，继续当前下载，同时从另一节点采样，最多读取 64 KiB，限时 1 秒。样本速度相对当前速度提升超过 25% 才切换。每个文件对同一候选节点只比较一次。

同一页面会话的数据、音乐和语言包共用节点记录。资源请求返回 404 时只对该文件跳过此节点。连接失败或收到 5xx 时，节点在 60 秒内排后。

切换使用 Range 接续已收到的前缀，核对 Content-Range 的起点、终点和总字节数，并复用选中样本。节点忽略 Range 返回完整 200 时重新组装该响应。完成后的文件进入既有完整性校验和 Package 原子提交，取消操作停止所有候选请求。以上策略由共用下载器应用于各作品，Package 描述文件继续使用本站相对路径。

有限并发和延后备用参考 [gRPC request hedging](https://grpc.io/docs/guides/request-hedging/)，续传遵循 [HTTP Range](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Range) 的 206 与完整 200 响应语义。

节点 origin 使用 HTTPS，可含端口。资源节点保留文件路径与查询参数，支持 GET、HEAD、Range 及跨域读取，暴露 Content-Length、Content-Range、Accept-Ranges、ETag。Package 语言资源沿用 `games/<作品>/language/` 或 `language/` 路径。th075 语言包由站点原路径直接提供，其路由发现接口返回 404，Launcher 使用清单原地址下载。Runtime 字体由 Runtime 发布源直接提供。

仅提供文件的节点不必实现 `/_eagler/resource-routes` 或 `/site-network.json`，但这两个入口的 404 也须包含 CORS 与 `Cache-Control: no-store`。发现接口返回 404 时，Launcher 从原地址读取该文件。下一份文件仍会独立查找可用节点。

Package 中的 `assets/fonts/<文件>.ttc`、`.ttf` 和 `.otf` 属于站内静态字体，跳过分流登记并继续刷新其他资源。其余未允许的路径仍报错。字体发布名可以包含内容哈希，游戏内目标名由 Package 的 `target` 声明决定。

## 发布库存与验证

资源发布沿用一个权威站点。`resource_publisher.py catalog` 从其活动 Site Manifest、Package Descriptor、语言包和 Deployment 中的程序字体生成元数据清单；同一批资源的 `catalogId` 不随纯前端发布变化。清单包含路径、长度、SHA-256 和原版资源分类，生成时只读元数据。

正常测试站与正式站同时活动时，权威配置可用 `additionalSources` 加入测试站的 `current`。合并清单沿用正式 `releaseId`，保留两站正在使用的资源；同一路径的内容或分类冲突会停止发布。th075 独立小包中的 `resources` 组件属于原版资源，字体与语言包继续单独分类。`routes` 配置的 `catalogConfig` 指向权威配置后，现有定时流程会先刷新活动清单，再核对节点回执。

`resource_publisher.py node` 由资源节点消费清单。首次核对本地文件摘要及公开 HTTPS 行为；后续复用文件路径、设备、inode、大小、修改时间、元数据变更时间和内容身份一致的摘要记录。变化的文件重新验证，nginx 配置或验证器变化时重新验证协议。已验证文件每轮轮转检查两个公开地址，只读取一字节正文；通过 `httpChecksPerRun` 可设为 1～16。`upstream` 可指定已验证的资源节点，缺失或变化的文件流式接收、核对完整 SHA-256 后原子替换。原有内容寻址对象通过替换链接入口更新，避免改写旧对象。

协议检查带实际玩家站 Origin 和版本查询参数，覆盖一字节 Range 的内容与范围、HEAD 长度和 ETag、OPTIONS 预检、416 不可满足范围及 404。CORS、CORP 和暴露的响应头同时核对。错误响应应允许浏览器读取真实状态。配置中的 `serverConfig` 包含实际生效的资源 location 和公共响应头配置，配置更新会使旧验证记录失效。

NGINX 静态资源使用 `add_header ... always` 时，416 的错误处理可能再次追加响应头。浏览器会拒绝重复的 `Access-Control-Allow-Origin`。资源 server 可包含 [`nginx-range-errors.conf`](nginx-range-errors.conf)，通过独立错误 location 返回 416，并使用首轮已有的 CORS 和 Content-Range。验收检查合并后的实际响应头，重复的单值头也判为失败。

`resource_publisher.py routes` 按当前路径、长度和 SHA-256 匹配 HTTPS 回执，生成路由库存。启用 `supportOnly` 时默认只登记支持文件。原版资源范围可用 `policyManifest` 指向当前地区的 Site Manifest，仅允许明确声明 `gameDataImportOnly: false` 的作品。没有地区清单的部署可以改用 `originalGames`。两者不能同时配置，`excludePrefixes` 始终优先。

没有回执的源首次验证时读取完整文件并核对摘要。可信的内容寻址网关可启用 `sha256ETag`，要求 HTTPS Range 和 HEAD 都返回与权威摘要相同的强 ETag。网关须在写入对象时校验内容，普通文件服务器不要启用此项。

网络暂时不可达时，`deferred` 记录待复查项，未验证、已变更和已撤下的文件不会恢复。可选节点某个文件的协议校验失败只撤下该文件。必需节点校验失败或全局缺少来源时保留上次发布。地区清单有缺项时发布其余合格文件并返回非零，具体路径见 `report` 中的 `missing`。

没有回执的边缘源每轮默认复查两个已知文件，优先重试一个异常项。定时服务仅在发布成功时生成 `/run/eagler-resource-routes.ready`，发布失败时移除。监控应同时检查该标记和实际分流结果。

三个命令均使用配置中的文件锁串行执行，来源在验证期间变化时中止。先在测试环境完成首次全量验证，再启用定时器。无变化时读取元数据、文件属性和有限的协议样本。原版数据、音乐和程序字体可用 `excludePrefixes` 分配到实际负责的节点；`availableOnlyPrefixes` 为部分历史程序字体记录未托管路径，普通游戏资源缺失仍报错。配置样例见 [`publication.example.json`](publication.example.json)。

部分镜像可设置 `availableOnly: true`，登记已有文件并报告尚未托管的路径。`routes` 中的可选节点设置 `required: false`，其回执或协议校验失败时撤回该节点候选，并在报告中记录错误。最终所有普通包资源都必须至少有一个已验证节点，缺少候选时整个发布失败。

```sh
python3 -m pip install -r requirements.txt
python3 resource_publisher.py catalog authority.json
python3 resource_publisher.py node node.json
python3 resource_publisher.py routes routes.json
python3 -m unittest discover -p test_resource_publisher.py
```

Linux 部署复用本目录的 `eagler-resource-inventory.service`、`eagler-resource-inventory.timer` 和 `eagler-resource-routes.service`、`eagler-resource-routes.timer`，分别安装在资源节点和权威站。安装 `requirements.txt` 的 Requests 依赖，通过各工作线程的 Session 复用 HTTPS 连接。权威发布导出成功后执行 `catalog`，公开清单与节点的 `report` JSON 供已有 HTTPS 入口读取。`receipt` 含本地文件属性，存于私有状态目录。配置样例中的三个对象各自保存为对应命令的配置文件。配置和文件锁放在发布目录之外。

迁移完成后停止原来按作品补资源和单独刷新库存的定时器，避免多个程序改写同一份库存。镜像拉取程序同步权威站导出的全部节点库存，各路由器使用相同结果；资源节点自己的验证输出和路由器输入使用独立文件。首次全量验收后，再运行一次无变化同步，核对轮转检查数量和摘要复用。发布验收仍需从玩家网络验证至少一份完整文件及中途换源。

`inventoryFile` 是以资源路径为键、以 `{bytes, sha256}` 为值的 JSON。先将资源传入节点并核对文件摘要，再发布库存。未配置发布库存时，服务从节点 Package 清单和 Range/CORS 探测生成库存；并发上限四，三个站点共享同轮探测。

测试覆盖跨站探测合并、并发上限、内容不匹配排除、有序备用节点、版本参数和绝对语言路径。发布时通过公网验证路由发现、Range、跨域读取与完整安装，并用失败节点验证自动切换。更换分流服务不重启 Relay 或 TURN。

Launcher 的 `npm run test:resource-download:browser` 使用本地 HTTPS 节点验证浏览器跨域下载、节点无响应、中途停滞、持续低速、较慢备用和取消，并校验续传文件的完整 SHA-256。通过 `EAGLER_TEST_TLS_CERT`、`EAGLER_TEST_TLS_KEY` 指定测试证书与密钥，浏览器路径可用 `EAGLER_CHROME_PATH` 指定。

下载测速对照同一文件、相同 Range 和冷热缓存，分别记录客户端直连、客户端代理与服务器出口，并同时测试 HTTP/1.1 和 HTTP/2。记录最终 URL、协议、首包、完整下载时间与内容校验，将代理路径差异与协议问题分别定位。
