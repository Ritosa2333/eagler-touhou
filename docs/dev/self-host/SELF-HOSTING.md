# 自行托管

一个站点需要可打开的前端、各作运行程序和游戏资源。自托管下载包已带前两项。游戏原始数据由运营者或玩家提供。先决定用[哪种资源模式](SELF-HOSTING-REFERENCE.md#生成模式)。

## 从下载包开始

1. 在新的目录解压 `EaglerTouhou-SelfHost.zip`，进入包含 `package.json` 和 `runtime-release/` 的目录。准备 Node.js 22.18 或更高版本、Bun 1.4.4、Python 3 和 `ffmpeg`。Linux、macOS 上还需可直接运行的 `thdat` 和 `thmsg`。
2. 运行 `bun install --frozen-lockfile --ignore-scripts`。确认实际要开放的作品已随程序包交付。
3. 直接跳到[准备资源和试装](#准备资源和试装)。以下示例用 th10，换作时在检查、打包和组装各步使用同一份逗号分隔的 `--games` 列表。

## 从源码组装站点

在仓库根目录运行 `node launcher/scripts/list-product-games.mjs`。按源码库的 `docs/design/delivery.md` 编译并打包普通版与已声明的多人版。进入 `launcher/`，准备上面的工具，再构建游客站。下列两处路径指向两个模式打包好的程序目录。

```sh
bun --bun run install:locked
VITE_ACCOUNTS_ENABLED=false bun --bun run build
npm run package:runtime-release -- --games=th10 --output=runtime-release --th10-build=/path/to/normal --th10-multiplayer-build=/path/to/multiplayer
```

PowerShell 中先执行 `$env:VITE_ACCOUNTS_ENABLED = 'false'`，再执行 `bun --bun run build`。

## 准备资源和试装

把 `th10.dat` 和 `thbgm.dat` 放进 `games/th10/`。按[输入与配置](SELF-HOSTING-REFERENCE.md#输入与配置)准备字体和可选配置。检查未通过时按报告补齐输入。

```sh
npm run host:doctor -- --games=th10
bun --bun run host --games=th10 --no-open
```

打开输出里的地址，在 th10 详情页下载并启动。确认进入游戏后停止本机服务，用实际域名重新组装，验证 `dist/site/`。

```sh
bun --bun run host:build --games=th10 --site-url=https://play.example.org/
npm run verify:server -- dist/site
```

## 发布静态站点

1. 将 `dist/site/` 的内容放到 HTTPS 文档根目录。按[静态托管](SELF-HOSTING-REFERENCE.md#静态托管)设置响应头、MIME 类型与缓存。源码库的 `launcher/examples/deployment/` 提供同域和双站点配置。替换域名、根目录、证书与服务地址后先运行 `nginx -t`。
2. 运行 `npm run verify:deployed -- https://play.example.org/`。检查启动器与游戏页面的 `crossOriginIsolated` 均为 `true`。
3. 用新的浏览器配置首次安装、启动一作，再断网重开。已安装的作品应能再次进入游戏。

### 启动失败诊断

错误面板的 `stage` 是最后一次标记，`kind` 是类别，`detail` 给出异常。`app-module-request` 写在模块入口前，不能单凭它认定下载失败。出现 React 水合错误时核对预渲染页面与首次客户端渲染。保留浏览器版本、进入方式、错误和脱敏后的地址，区分直接打开与站内返回。

## 启用多人联机

部署 Relay，按需准备 WebRTC 的 TURN 或原生 UDP 节点。源码库的 `docs/dev/relay-deploy.md` 说明部署条件。下载包已带 `eagler-touhou.config.json`。从源码运行时复制 `config/eagler-touhou.config.example.json` 为该文件。填写 `netplay.relay`，重新组装。从两个网络实际开房、开局和退出，核对选中的线路。

## 外置资源和本地导入

- 数据放另一个域名时，按[外置资源模式](EXTERNAL_RESOURCE_MODE.md)配对站点。
- 需要本地导入时，运行 `bun --bun run import --games=th10 --site-url=https://play.example.org/`。站点输出到 `dist/import-site/`，本地游戏包输出到 `dist/import/`。
- 已有 Hosted 构建，按[生成模式](SELF-HOSTING-REFERENCE.md#生成模式)选择完全导入或只限制原版数据和音乐。

Python 命令叫 `python3` 时，可给 `host`、`host:build` 或 `import` 加 `--python=python3`。账号和房间音乐见[可选功能](SELF-HOSTING-REFERENCE.md#可选功能)。
