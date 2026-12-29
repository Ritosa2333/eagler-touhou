# 网页入口回退

已安装应用外壳的浏览器可以从缓存打开启动器。主站不可达时，Service Worker 从备用站补齐同一版本的文件。地址栏、存档和设置仍属于原站。首次访问需要先连上主站安装 Service Worker，浏览器也从原注册入口更新它。

## 配置镜像

为每个备用站部署同一份完整发布包。使用不同的 HTTPS 地址，路径以斜杠结尾，最多三个。检查证书、MIME、CORS、Range 和访问限制。下面的 `site-network.json` 在主站故障时先试第二站。

```json
{
  "schema": "eagler-touhou/site-network/1",
  "mirrors": ["https://second.example/", "https://third.example:8443/"]
}
```

只对**尚未启用**且包含应用外壳的发布候选运行[配置脚本](../../launcher/scripts/apply-site-network.mjs)。把 `CANDIDATE` 和 `WORKER_CONTRACT` 换成候选目录和编译后的运行包协议文件。

```sh
node launcher/scripts/apply-site-network.mjs --site=CANDIDATE --config=site-network.json --worker-contract=WORKER_CONTRACT
```

配置会改变 Worker 和发布身份。按最终发布清单同步并核对各站，再切换版本。保留旧镜像对旧版本文件的访问，直到缓存中的客户端不再需要它们。

## 核验故障恢复

- 安装后断开主入口，再让第一个镜像也不可用。检查[镜像选择](../../launcher/src/site-mirror-sw.js)、实际响应和本地存档。默认连接或传输停顿超时为 2.5 秒，收到数据后重新计时。失败的入口在一分钟内靠后尝试。
- 用错误版本的文件验证哈希不符会继续回退。只缓存完整校验通过的文件。中断升级再离线刷新，应继续使用已有完整运行包。
- 跨域镜像不接收原站凭据。任一入口返回 401 或 403 时停止本次请求。镜像响应中的相对资源仍按原站解析。

[应用外壳](../../launcher/src/app-shell-sw.js)离线时可以读取内置的运行清单。但进入房间等明确要求重新验证的请求如果失败，不能用旧清单放行。

站点根路径的 `/_eagler/resource-routes` 只发现下载地址，响应不缓存，单个入口的停顿上限为 1.5 秒。原作数据、音乐、语言包仍由资源节点提供。房间、用户数据写入和账号服务各走自己的连接。
