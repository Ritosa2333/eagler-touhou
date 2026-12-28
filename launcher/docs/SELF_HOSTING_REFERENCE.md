# 自托管参考

本文说明 Host 输入、配置、生成的静态站点和部署要求。构建步骤见[自托管指南](SELF_HOSTING.md)。

## 输入与配置

Host 读取 `runtime-release/`、所选作品的 `games/<game-id>/`、可选 `shared/unifont.otf` 和 `shared/japanese-font.otf`，以及可选 `eagler-touhou.config.json`。用 `npm run host:doctor -- --games=th10` 检查所选作品和输入，组装时使用相同的作品名单。省略 `--games` 时检查[产品目录](../../common/contracts/product-catalog.mjs)中的默认作品。

原作文件的版本与摘要要求见各作[资源制备指南](../../ports/README.md)，例如 [th05 原版 DAT 校验](../../ports/th05/docs/DEVELOPMENT.md#游戏资源与-pr-音频)。Host 输入检查与原始介质识别各有范围，磁盘合辑或预制 DATA 不能仅凭文件名互换。

如果 `shared/` 没有字体，Host 在工作区 `dependencies/unifont-15.1.05/unifont-15.1.05.otf` 和仓库 `common/fonts/msgothic.ttc` 查找。组装站点需要两种字体。

th05 使用普通版与多人 Runtime Release，以及 `games/th05/assets-eagler/` 中的完整预制内容。该目录须包含 `th05.data`、全部声明的 `music/` 文件和 `artwork/th05-card.webp`。重新构建和制备资源按 [th05 开发指南](../../ports/th05/docs/DEVELOPMENT.md)执行；只更新界面时沿用已发布的 Runtime 和内容。

梦时空、萃梦想和花映塚的个人主页与排行榜共用机体立绘。编号按对应作品的对战角色 ID 排列：`private-assets/th03-portraits/` 为 `0.webp` 至 `8.webp`，`private-assets/th075-portraits/` 为 `0.webp` 至 `10.webp`，`private-assets/th09-portraits/` 为 `0.webp` 至 `15.webp`。Host 将获准公开使用的立绘发布到对应的 `assets/<作品>-portraits/`，页面按需加载。

在 `launcher` 目录运行 `python scripts/prepare-ranking-portraits.py`（需要 Pillow），可从 THBWiki 所收录的《東方夢時空》和《東方萃夢想》原作立绘生成本地预览用的角色头像；也可用 `--sources` 读取已取得的原图。角色来源和裁切坐标记录在脚本内。花映塚沿用《東方花映塚 ～ Phantasmagoria of Flower View.》原作立绘。发布前核对转载素材的公开使用依据。

配置 schema 为 `eagler-touhou/host-config/1`：

```json
{
  "schema": "eagler-touhou/host-config/1",
  "netplay": { "relay": "wss://relay.example.org/" },
  "externalImportSource": {
    "url": "https://downloads.example.org/packages/",
    "hint": "Download a package and import it in the Launcher."
  }
}
```

两个配置项均可选。`netplay.relay` 设置站点 WebSocket 地址。`externalImportSource` 提供玩家手动下载 Package 的链接；它与外置资源模式分开配置。默认文件为 [`config/eagler-touhou.config.example.json`](../config/eagler-touhou.config.example.json)。

## 可选功能

- **账号**。源码生产构建默认启用账号。将 `/api/` 反代到兼容的账号服务，并把 `/u/<用户名>` 路由到应用入口。游客站构建时设置 `VITE_ACCOUNTS_ENABLED=false`。本地开发使用 `VITE_ACCOUNTS_ENABLED=true` 和 `EAGLER_UI_API_ORIGIN`。
- **账号双线路**。构建时设置 `VITE_ACCOUNT_EDGE_ORIGIN` 和 `VITE_ACCOUNT_DIRECT_ORIGIN`。两个 HTTPS 入口共用账号服务和站点域的会话 Cookie，允许本站携带凭据跨域访问，账号响应使用 `Cache-Control: private, no-store`。`/api/ready` 通过 `X-Eagler-Account-Route` 标识 `direct` 或 `edge`，跨域入口需暴露该头。
- **房间音乐**。构建时可用 `VITE_METING_API_URL` 指定浏览器可访问的 HTTPS Meting 接口，用 `VITE_LISTEN_TOGETHER_ENABLED=false` 关闭房间音乐。Relay 设置 `EAGLER_NETPLAY_LISTEN_TOGETHER=1` 可启用同步邀请。验收时检查网易云音乐和 QQ 音乐的搜索、歌单与播放，再用两个玩家席验证同步。
- **抢先体验作品**。玩家在「开发人员选项」里打开「测试版功能」并刷新，即可看到已经发布的抢先体验作品。`testOnly` 控制默认可见性。

## 生成模式

| 模式 | Launcher 与 Runtime | 游戏 Package | 玩家操作 |
| --- | --- | --- | --- |
| `hosted` | 发布 | 发布在同一站点 | 从站点安装 |
| `external` | 发布在玩家访问的站点 | 重定向到配对的 Hosted 源站 | 从站点安装 |
| `import` | 发布 | 不发布在站点 | 导入原版文件或游戏包 |

在 Hosted 站点运行 `bun --bun run host:build --game-data-import-only`，要求玩家导入原版游戏数据和音乐，包括 `.dat`、`thbgm.dat` 或转换后的 OGG。字体、语言包仍可下载。低层打包器对应 `--game-data-import-only=1`。该选项与 `--no-download` 互斥，沿用 `hosted` 模式，在 Site Manifest 中声明 `shared.gameDataImportOnly: true`，并从发布产物移除 DATA、PC-98 拆分磁盘和音乐资源。已部署站点也必须移除旧版本残留的原版资源文件。

镜像同步应保留该开关语义。转换为 `hosted` 时，两份站点清单都须声明 `vanillaFont` 与 `unicodeFont`，并通过项目的 Site Manifest 校验器。`resourceMode: import` 会同时禁止字体、语言包等资源下载，适用于完全导入站点。不同公开入口的限制范围在发布验收中分别记录。

`games.<作品>.gameDataImportOnly` 可覆盖共享设置，`false` 允许该作下载原版数据与音乐，省略时继承共享值。完全导入的 `resourceMode: import` 优先于逐作设置。设置允许下载时，资源发布端也须保留相应文件并完成 CORS、Range 与内容校验。

安装窗口按作品声明列出必选资源和可选音乐、语言包。取消 OGG 音乐按该作原有的无 OGG 策略处理，取消语言包使用日文。导入支持完整游戏包、已支持作品的原版 DAT、共享字体和标准静态语言包 ZIP；已有曲目声明时也可补入对应 OGG 文件。`import` 模式不发起这些资源的下载。特殊作品的原版 DAT 支持范围沿用各作导入器。

`bun --bun run host:build` 生成 Hosted 站点 `dist/site/`。`npm run package:external-site` 从其构建配套 External 站点。`bun --bun run import` 在 `dist/import-site/` 保留全部所选作品，在 `dist/import/` 为可下载作品制作并验证 ZIP。输入变化后重新构建对应输出目录。

使用 `--games=th06,th075,th128` 时，三作都需要运行程序。站长提供 th06 和 th075 的原作输入，得到 `th06.zip` 和 `th075.zip`。th128 由玩家自行导入。只选本地导入作品时，站点仍可用，ZIP 目录为空。

全部 ZIP 验证通过后，工具才替换 `dist/import/`。某作打包失败时可继续使用原目录。若替换期间进程中断，重新运行 `bun --bun run import` 可从 `dist/.tmp/import.previous/` 恢复上一套包。

每个目标站点可在打包时传 `bun --bun run host:build --no-download`，从已有 Hosted 清单和 Runtime Release 生成 `dist/import-site/`。直接调用 `scripts/package-server.mjs` 时使用 `--no-download`（或 `--no-download=1`），并传入 Hosted `--site-manifest`；使用 `tools/maintainer/assemble-site.ps1` 时传 `-NoDownload -SiteManifest`。开关关闭时采用常规的 `resourceMode` 配置。

External 部署使用同一 Hosted 版本构建的站点配对。重定向、CORS、Range 请求及配对发布步骤见[外置资源模式](EXTERNAL_RESOURCE_MODE.md)。

## 静态托管

将文件发布到站点配置的挂载路径。Launcher 和 Runtime HTML 响应须带 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp`。确认代理和 CDN 也返回这些头。使用正确的 JavaScript、WebAssembly 和 Web App Manifest MIME 类型，保留查询参数，缺失文件返回 404。Launcher HTML、可变 JSON 清单和 App Shell worker 需要重新验证，带内容哈希的 Runtime 与 Package 可以使用 immutable 缓存。

核对可变清单缓存时，对同一内容分别记录冷请求和暖请求的条件头、上游状态、传输字节及正文摘要。Service Worker 返回给页面的 200 可能复用了上游 304 的缓存正文，页面显示的传输量也不包含所有上游链路。浏览器到 Worker、Worker 到服务器分别取证，不能只凭页面状态码判断是否重新下载全文。

单独替换 Launcher 时，先用目标站点的清单检查新前端是否仍支持已发布的作品：

```sh
node scripts/verify-frontend-game-catalog.mjs .cache/build/ui-rewrite/client path/to/site-manifest.json
```

External 模式中，玩家站将 `/games/**` 和 `/shared/**` 重定向到资源源站；资源源站允许玩家站 HTTPS Origin 并保留字节范围响应。公开站点验证器会按 External 模式检查这些路径。

th075 的站点语言 ZIP 可由玩家站直接发布。验证器按站点语言清单核对 `games/th075/language/` 下每个 ZIP 的路径、长度与完整 SHA-256，其余游戏数据和共享资源继续按 External 模式分发。

离线使用要求 HTTPS 或浏览器信任的 loopback 源站。玩家需先安装 Launcher Shell、游戏程序和游戏资源。多人联机另外部署 [Relay](../../services/relay/deploy/README.md)。

## 本地验证

```sh
npm run host:doctor
bun --bun run host:build
npm run verify:server -- dist/site
npm run verify:deployed -- https://example.com/
```

源码检出中的部署示例位于 [`examples/deployment/`](../examples/deployment/)。按运营者服务器配置调整后，使用以上命令验证公开站点。
