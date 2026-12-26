# 正式站点边缘分发

本目录维护正式站点的 Cloudflare 同步器、Worker 和资源目录生成器。以主站导出的同一发布快照为输入，静态首页、前端和适合 Static Assets 的程序文件增量上传，较大的对象进入私有 R2。账号请求转发到既有账号入口；账号服务端实现不在本目录。

## 配置与运行

服务使用 Linux、Python、Node.js 和 curl，Python 依赖见 [`requirements.txt`](requirements.txt)。将 [`config.example.json`](config.example.json) 复制到静态站点之外，填写 Cloudflare 与桶级凭据，限制文件读取权限。安装 [`eagler-edge-sync.service`](eagler-edge-sync.service) 与 [`eagler-edge-sync.timer`](eagler-edge-sync.timer)，按实际路径调整，再启动定时器。

```sh
python3 -m venv /opt/eagler-edge-sync/venv
/opt/eagler-edge-sync/venv/bin/pip install -r services/edge-home/requirements.txt
/opt/eagler-edge-sync/venv/bin/python services/edge-home/sync_edge_release.py /etc/eagler-edge-sync/config.json
```

`source` 指向已导出的权威发布目录，`stateDirectory` 保存同步锁和 `published.json`。`resourceOrigins` 与可选的 `localResourceSources` 提供文件来源，下载后核对长度和 SHA-256。`maxStorageBytes` 限制对象存储容量；凭据和私有配置不进入发布目录。

Cloudflare API 使用支持 HTTP/2 的 HTTPX 客户端。直连不稳定时，可在私有配置设置 `apiProxy` 为 HTTP 或 SOCKS5 代理地址。该配置只作用于 Cloudflare API，公网验收仍使用原出口。含认证信息的地址与 API 凭据一同保护。

默认验证从发布机串行直连解析到的 Cloudflare 地址，核对文件摘要并拒绝源站地址。需要独立出口时，可配置 `probeCommand` 程序及参数数组，通过标准输入接收 `paths`（路径到摘要的映射）和 `originAddresses`，验证后输出含 `verifiedFiles`、`edgeAddress` 的 JSON。验证出口与发布节点分别配置。`edgeProbeHost` 是用于资源路由探测的独立预览域名，`publicHost` 是玩家使用的主站域名。Worker 当前服务 `touhouonline.com`、`ritosa.cyou` 和 `online-preview.ritosa.cyou`，更换域名时同步维护 Worker 的入口校验。

外部探针的标准输入目前不含域名，需在探针参数或配置中与本次 `publicHost` 对齐。内置探针直接读取 `publicHost`；外部探针误用预览域名会把未发布到该入口的新文件报成 404。

## 游戏资源下载策略

同步器沿用 [`gameDataImportOnly` 契约](../../launcher/docs/SELF_HOSTING_REFERENCE.md#生成模式)。两份站点清单转为 `hosted`，默认原版资源仅导入，th01–th05 以逐作覆盖开放游戏数据、磁盘块和音乐下载。其余作品的原版路径由 Worker 拒绝，字体、语言包和程序文件继续提供。文件范围从当前描述文件计算。

边缘发布按转换后的实际文件重算离线预缓存摘要，并生成独立的缓存代号。离线与在线安装使用同一份资源提供策略。

浏览器刷新时向当前入口条件校验站点清单与下载目录，未变化返回 304，变化才读取正文。联网校验不跨镜像回退，离线时复用缓存。新正文单独缓存，不修改预缓存文件的摘要证明。

站内 `assets/fonts/` 字体不进入外置库存，语言包从当前 Site Manifest 发现。资源长度或摘要不符时，候选源不参与发布。Ume Gothic 的实际文件名可带内容哈希，游戏内目标路径仍由 Package 决定。

公开主站的阻断不改变独立预览与资源源站的访问权限。完整的限制范围按[发布指南](../../launcher/docs/RELEASE.md#在测试站验收)逐入口验收，记录浏览器安装与启动结果。

## 发布与回退

同步通过文件锁串行执行。文件以有界分块方式准备和上传；主站发布代在准备期间改变时中止并重试。发布后核对前端、程序、资源路由、语言包、旧作数据与音乐的 CORS/Range，以及其余原版资源阻断，失败时恢复上一活动版本。`published.json` 记录已验证的版本、内容身份和上一版本；公网 `/edge-release.json` 提供对应来源身份。

同版本同步核对活动 Worker 版本与 R2 对象库存，按发布时保存的 `r2Catalog` 补齐缺失或长度不符的对象。完整对象继续复用；修复文件核对 SHA-256 和上传摘要。Worker 版本发生偏移时重新发布，回退目标使用上次验证成功的版本。资源缓存故障回退到 R2，存储故障通过带 CORS 的 503 响应提供给浏览器。

香港切换、发布清单导出、大陆回退站和 Cloudflare 同步属于同一条发布链路，见[正式站点部署](../../launcher/docs/RELEASE.md#切换正式站点)。部署时启用失败告警，核对 `systemctl --failed` 与同步服务日志，再从公网检查活动构建。历史演练结果不替代本次发布验收。

排查上传或镜像超时时，从实际上传进程核对 Cloudflare API 域名使用的出口，再从香港完整下载公网清单，记录压缩协商、传输字节、耗时和解压后的内容摘要。小请求可达不能证明完整上传或清单传输可用。更换传输工具后成功只证明该次恢复，协议版本是否为根因需独立验证。

## 检查

```sh
node --test services/edge-home/test-worker.mjs services/edge-home/test-resource-gateway.mjs
python3 -m unittest discover -s services/edge-home -p 'test_sync_edge_release.py'
```

测试使用临时目录、模拟资源桶和发布 API，覆盖数据限制、字体与语言资源、内容身份、流式上传和校验失败回退。实际 Cloudflare 发布、外部出口与游戏启动按上述发布流程另行验收。Windows 可运行纯逻辑测试，生产文件锁仍在 Linux 上验收。
