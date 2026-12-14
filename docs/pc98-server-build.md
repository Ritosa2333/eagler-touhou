# TH01–TH04 服务器构建

本分支的四作运行代码、原生补丁和 `ports/th01` 至 `ports/th04` 的构建输入由 Git 管理。每作的 `source-import.json` 列出对应的资源输入；`build-eagler/`、`content/`、`node_modules/` 和 `.cache/` 都是生成目录，需要在服务器上重新生成。

需要 Node.js 22.18 或更新版本、Bun 1.4.4 或更新版本、Python 3、NASM、Rust 和 Cargo，并安装 Rust 的 `wasm32-unknown-unknown` 目标。安装启动器和 Relay 的锁定依赖：

```sh
cd launcher
bun install --frozen-lockfile --ignore-scripts
cd ../services/relay
npm ci
cd ../..
rustup target add wasm32-unknown-unknown
```

构建 TH04 前激活 Emscripten SDK，确保 `EMSDK` 指向 SDK 根目录。从仓库根目录构建四作和启动器：

```sh
for game in th01 th02 th03 th04; do
  (cd "ports/$game" && node scripts/build-eagler.mjs) || exit 1
done
cd launcher
node scripts/build-launcher.mjs --force
cd ..
```

每作的 `ports/<game>/build-eagler/` 是运行组件，`ports/<game>/content/` 包含生成的 `.data` 和音乐。构建脚本会检查原生练习资源和运行组件的资源摘要；构建后应作为同一版本部署，避免清单和文件不一致。

TH04 使用原生运行时。`ports/th04/resources/` 的 `東方幻想.郷` 和 `幻想郷ED.DAT` 打包为 `ports/th04/content/th04.data`，与 `ports/th04/build-eagler/` 配套。Host 使用 `common/fonts/msgothic.ttc` 和 `common/fonts/unifont.otf` 两份共享字体，打包参数 `--font` 指向后者。

TH02 构建还会生成 `content/disks.json` 和 `content/disk-blocks/`。Host 组装使用这份清单发布按内容校验的静态块，启动器按所选语言与模式安装并缓存所需块，运行时在浏览器内还原磁盘。发布前 Host 会验证块还原的磁盘与 `.data` 中的原始磁盘一致。准备和迁移构建输入时，请将这两个路径与 `.data` 一起保留；没有静态块的旧输入仍使用完整 `.data` 发布。TH03 发布 `native-th03/` 布局的 DATA，不再使用磁盘组件。

Host 组装时会为 TH02–TH04 的联机 WASM 生成并校验 gzip 副本，保存于站点的 `_pc98-wasm-gzip/`。内置静态服务器在浏览器接受 gzip 时发送该副本，并以原 WASM 地址、`application/wasm` 和 `Content-Encoding: gzip` 响应；不支持时仍使用原文件。原始 WASM 与运行时清单继续保留，打包上传时仍要考虑原始文件的大小。使用外部静态服务器或 CDN 时，需要另行启用 WASM 的 gzip 或 Brotli，并检查线上实际响应；这些 gzip 副本不会被外部服务器自动选用。

本地测试可在两个终端分别运行 Relay 和开发服务器：

```sh
node services/relay/src/netplay-relay.mjs
EAGLER_DEVELOPMENT_GAMES=th01,th02,th03,th04 \
EAGLER_TOUHOU_NETPLAY_RELAY=ws://127.0.0.1:18142 \
node launcher/scripts/serve.mjs 8130
```

第二条命令只适合本机访问：公网客户端需要能够访问的 Relay 地址和 HTTPS/WSS。Relay 的生产配置及代理说明见 [Relay 文档](../services/relay/README.md)。自托管可按 `--games` 选择单作或多作，输入检查与 Host 组装使用同一份名单，见[自托管文档](../launcher/docs/SELF_HOSTING.md)。官方站点的完整候选另按[发布文档](../launcher/docs/RELEASE.md)核对产品目录和在线作品范围。

房间选项和触控入口来自启动器 React 构建。更新游戏 Runtime 时一并发布对应的前端产物；资源大小和 SHA-256 由 Host 打包生成。发布后可对实际站点核对大厅引用的前端版本、四作的 Package 指针、布局及下载字节：

```sh
node launcher/scripts/verify-pc98-publication.mjs <站点URL> launcher/.cache/build/ui-rewrite/client/lobby.html
```

模拟延迟与抖动通过本地测试 Relay 的进程环境设置，生产 Relay 保持默认零延迟、零抖动。
