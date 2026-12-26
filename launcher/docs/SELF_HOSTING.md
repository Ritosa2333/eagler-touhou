# 自行托管

## 从源码组装站点

先从仓库根目录运行 `node launcher/scripts/list-product-games.mjs` 查看可选作品。下面以 th10 为例，构建、输入检查和组装使用同一个作品编号。更新官方站点从[正式站点部署](RELEASE.md)开始。

1. 准备 Node.js 22.18+、Bun 1.4.4、Python 3 和 `ffmpeg`。Linux／macOS 还需能从命令行运行的 `thdat` 和 `thmsg`。各作编译器、SDK 和额外资源见[作品目录](../../ports/README.md)。
2. 按 [th10 普通版](../../ports/th10/docs/DEVELOPMENT.md)和 [th10 多人版](../../ports/th10-mp/docs/DEVELOPMENT.md)指南构建并打包。下面两条路径应指向各自的游戏程序目录。
3. 进入 `launcher/`。构建游客站，再把游戏程序组装成 Host 输入。

   ```sh
   bun --bun run install:locked
   VITE_ACCOUNTS_ENABLED=false bun --bun run build
   npm run package:runtime-release -- --games=th10 --output=runtime-release --th10-build=/path/to/normal --th10-multiplayer-build=/path/to/multiplayer
   ```

   PowerShell 中用 `$env:VITE_ACCOUNTS_ENABLED = 'false'` 设置变量，再单独运行 `bun --bun run build`。

4. 把 `th10.dat` 和 `thbgm.dat` 放进 `games/th10/`。在 `shared/` 准备 `unifont.otf`，日文字体默认使用仓库附带的 Ume Gothic，无需 Windows 字体。可用 `shared/japanese-font.otf` 覆盖默认字体。字体路径见[输入参考](SELF_HOSTING_REFERENCE.md#输入与配置)。运行检查，补齐报告里缺少的输入。

   ```sh
   npm run host:doctor -- --games=th10
   ```

5. 在本机试装。打开输出里的地址，在 th10 详情页打开安装窗口，选择「下载」。安装完成后启动。确认能进游戏后，用实际域名再组装一次。

   ```sh
   bun --bun run host --games=th10 --no-open
   bun --bun run host:build --games=th10 --site-url=https://play.example.org/
   ```

   可发布目录是 `launcher/dist/site/`。要托管多部作品，在打包游戏程序、检查输入和组装站点时都用同一个逗号分隔的 `--games` 列表，并提供各作的构建和原作文件。

## 发布静态站点

1. 将站点目录的**内容**放到 HTTPS 文档根目录。按[服务器配置示例](../examples/deployment/README.md)设置跨源隔离响应头、资源 MIME 类型和缓存。
2. 从 `launcher/` 校验实际地址。

   ```sh
   npm run verify:deployed -- https://play.example.org/
   ```

3. 用新的浏览器配置打开站点，安装并启动一作，再断网重开。已安装的作品应能再次进入游戏。

### 启动失败诊断

错误面板的 `stage` 是最后一次启动标记，`kind` 是错误类别，`detail` 提供具体异常。`stage=app-module-request` 写在模块入口前，不能单凭它认定下载失败。若 `detail` 是 React 水合错误，需检查预渲染文档与客户端首次渲染是否一致；`args[]=HTML` 本身不能定位失配节点。

复现时保存完整 URL（含查询串和片段）、直接打开或站内返回等进入方式、浏览器版本和完整错误。用发布产物检查首次接管，入口与覆盖范围见[启动验收](../tests/README.md#资源导入与启动验收)。桌面模拟相同 UA 未复现时，仍须记录原设备上的证据缺口。

## 启用多人联机

先部署 [Relay](../../services/relay/README.md)。按[玩家输入通道](../../services/relay/docs/protocol.md#玩家输入通道)准备中继。WebRTC 使用 [TURN](../../services/turn/README.md)，原生 UDP 使用 [Swarm](../../services/relay/deploy/README.md#原生-udp)。

复制[配置示例](../config/eagler-touhou.config.example.json)为 `launcher/eagler-touhou.config.json`，填好 `netplay.relay` 并重新组装。从两个网络开房、开局和退出，检查启用的传输路径。

## 外置资源和本地导入

- 游戏数据放在另一个域名时，按[外置资源模式](EXTERNAL_RESOURCE_MODE.md)配对站点和资源源站。
- 要给玩家提供本地导入入口，运行 `bun --bun run import --games=th10 --site-url=https://play.example.org/`。站点输出到 `dist/import-site/`，本地游戏包输出到 `dist/import/`。
- 已有 Hosted 构建且只需换成导入站时，用 `bun --bun run host:build --no-download --games=th10 --site-url=https://play.example.org/ --output=dist/site-a`。这个入口读取已有 Hosted 清单。

Python 命令叫 `python3` 时，可给 `host`、`host:build` 或 `import` 加 `--python=python3`。账号和房间音乐见[可选功能](SELF_HOSTING_REFERENCE.md#可选功能)。
