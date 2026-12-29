# 网页发布与回退

玩家最终使用的是一组相互匹配的前端、游戏程序与资源。先在测试站验收候选，核对版本后再晋升同一份产物。若只想组装自己的站点，直接读[自托管](self-host/SELF-HOSTING.md)。

## Launcher 和 Runtime 自动发布

公开 `main` 的 CI 通过后，[发布工作流](../../.github/workflows/launcher-deploy.yml)构建前端和有变化的游戏，自动更新正常测试站 `https://test.touhouonline.com`。账号 API 和 Relay 各自发布。

- **已有作品**。程序缓存取决于源码、共享依赖、实际使用的工具、SDK 和正式基线。启动音乐的等待策略调整可以沿用已有资源。资源声明或挂载方式改变时，重新制备并验证相关内容。
- **本地导入作品**。目录声明文件长度、摘要及本地语言。首次发布只构建程序。维护接入可在手动作业传入 `import_game`、经审核的 `candidate_commit` 和线上 `base_release`。已发布作品更换文件身份仍需验证资源迁移。
- **首次托管资源**。准备单作 Hosted 目录，运行下列命令。它会生成 `payloads/` 和待审核的 `metadata/`。在各节点核对长度、摘要、Range 和 CORS 后，才把实际库存写入 `metadata/resource-inventory.json`。`expected-inventory.json` 只表示预期。

```sh
node launcher/scripts/prepare-hosted-resource-addition.mjs <单作目录> <作品> <正式发布ID> <新输出目录>
```

将通过核验的资料登记到发布机的 `resource-updates/<源码提交>/`，选择 `hosted_game`、`candidate_commit` 与 `base_release`。同一提交只封存一份候选。选用尚未激活的提交，先取消同一提交尚未启用的普通自动发布。如果测试站已被更新提交替换，按新提交重新登记、构建和验收。

从 [Actions](https://github.com/Ritosa2333/eagler-touhou/actions/workflows/launcher-deploy.yml)核对源提交和测试回执。临时故障恢复后可重跑失败项。已有更新的提交时使用新候选。工作流的 `benchmark` 选项用于测量编译，不发布站点。

## 先核对在线版本

`LAUNCHER_PRODUCTION_ORIGIN` 是 CI 读取发布模板的 HTTPS 源，提供与 Release Manifest 摘要一致的原始站点清单和不可变程序文件。

1. 保存玩家站的 [Site Manifest](https://touhouonline.com/site-manifest.json)、[下载清单](https://touhouonline.com/release-catalog.json)和 [Deployment Manifest](https://touhouonline.com/deployment.json)。把 Site Manifest 保存为 `production-site-manifest.json`，组装时用它核对作品范围。
2. 分别核对香港主站、大陆回退站和 Cloudflare 的当前版本。Linux 节点记录实际 Web 根目录、符号链接和解析后的版本目录，Cloudflare 记录活动版本与流量比例。各节点分别记录回退目标。
3. 读取各站的 `resourceMode` 和 `shared.gameDataImportOnly`，按实际模式检查资源响应。External 站点还要查 `/_eagler/resource-routes?path=/games/<作品>/<文件>`，核对资源站、资源版本与跳转。海外原版资源仅导入的参数和范围见[自托管参考](self-host/SELF-HOSTING-REFERENCE.md#生成模式)。

## 组装候选

进入 `launcher/`，准备 Node.js 22.18+、Bun 1.4.4 和构建好的 Launcher 前端。用 `node scripts/list-product-games.mjs --formal` 核对候选作品，用 `--downloadable` 核对可下载范围，两份名单以当前产品目录为准。hsob 发布游戏程序和导入兼容信息，玩家须自行导入资源。

把[输入样例](../../launcher/tools/maintainer/release-input.example.json)复制为 `release-input.json`。相对路径以 JSON 所在目录为基准。

- `RuntimeRelease` 指向覆盖候选作品普通版和已声明多人版的程序包。按[交付流程](../design/delivery.md)分别核对两种模式。
- 已整理好资源时，用 `PreparedResources` 指向包含 `site-manifest.json`、下载包描述和对应 `games/`、`shared/` 文件的目录。填好 `ArtworkDirectory`，并把 `FeatureConfig` 的语言选项与资源清单对齐。
- 从原作资源组装时，按可下载名单填写 `GameDirectories`，准备 PowerShell 7 和[资源准备工具](self-host/SELF-HOSTING.md#从源码组装站点)。可用 `FontFile` 和 `VanillaFontFile` 指定字体。两种入口都用 `SiteUrl` 指定目标站址。

正式站的下载备用地址由 `FeatureConfig` 的 `gameDataFallback` 提供。组装时若收到缺失警告，发布前需要核对相应地址。

核对发布素材的来源、使用依据和实际发布路径，包含[封面与生成图](web-ui.md#图片与来源)、机体立绘和语言包内的转载素材。来源记录中的待核实项保留其状态。按实际程序包核对上游版本、许可证、版权声明及对应源码交付，来源登记沿用[贡献指南](../../CONTRIBUTING.md)。

```sh
npm run release -- --input=release-input.json --output=releases/candidate --production-site=production-site-manifest.json --site-only=1
npm run verify:release -- releases/candidate
```

候选包含 `hosted-site/`、`external-site/`、`import-site/`、程序包和校验清单。External 与同一次组装的 Hosted 配对。测试盘空间有限时，可对同一卷内的只读资源快照和程序包使用 `--link-input-files=1`。

## 在测试站验收

隔离演练使用独立目录、域名与联机配置。候选的 `verify:release` 检查结构。运行、语义和人工验收另存实际结果，按发布 ID 和程序哈希关联。没有设备或资源的项目标记未验。

1. 在测试环境分开部署玩家站与资源端。先验证资源端，再切换玩家站。测试站使用独立的版本目录、域名和联机配置。按[服务器配置示例](self-host/SELF-HOSTING.md#发布静态站点)设置 HTTPS、缓存以及 `.mjs` 和 `.wasm` 的 MIME 类型。
2. 用干净浏览器配置安装并启动本次受影响的作品。需要自动首帧记录时，从 `launcher/` 运行以下命令，把域名和游戏编号换成测试目标。

   ```sh
   node tools/maintainer/verify-public-first-install.mjs https://staging.example.org/ --game=th10
   ```

3. 按[作品验收](../design/delivery.md#验证与交付)核对受影响的能力和构建。涉及账号、联机或资源分流时，在测试环境实际走一遍对应路径。
4. 先运行旧版，切换候选后再退回旧版。每次运行 `npm run verify:deployed -- https://staging.example.org/`，并核对 HTTPS 返回的发布 ID。External 模式还要确认资源请求保留查询参数、返回 307，跳转后 Range 请求返回 206。回退时发布 ID 应与切换前一致。
5. 启用 `gameDataImportOnly` 时，用干净浏览器确认受限作品的原版 DATA、音乐和 PC-98 磁盘资源无法下载，字体与语言包仍可获取。完全导入模式还应验证字体和语言包不能远程下载。导入合法持有的原版文件后，从正常入口启动受影响作品。按声明的限制范围分别探测玩家站、路由发现接口、资源源站、旧地址和备用节点，不能由主站返回 404 推断所有源站均已受限。涉及联机、观战或录像传输时，另走实际入口检查传输内容。

首次接入托管作品时，还要从公开资源发现接口核对游戏数据和音乐候选。单个节点上已有文件，仍需确认玩家站能发现和使用它们。

## 离线更新

启用 App Shell 的 HTTPS 站点或可信本机地址可离线打开。先联网等待 Service Worker 安装，刷新书库，安装资源并启动一作。再断网刷新，确认能重开该作。换浏览器、配置、站点或挂载路径后重新验证，浏览器可能回收本地文件。

网站更新等待游戏退出和页面操作结束。单人优先用已经验证的完整程序，后台下载和新版本校验不能改变正在运行的实例。最新一套缺件时可回退到之前的完整版本。联机准备需要联网核实房间要求的程序。旧版即使能单机启动，也不足以证明兼容当前房间。

按[浏览器环境](web.md#资源导入与启动验收)准备独立环境，在 `launcher/` 运行以下检查。

```sh
bun install --frozen-lockfile --ignore-scripts
python -m pip install -r tests/requirements-browser.txt
python -m playwright install --with-deps chromium webkit firefox
bun run build
bun --bun run vitest run tests/test-runtime-launch.mjs
node tests/runtime-cache-cases.mjs
node tests/shell-handoff-cases.mjs
for browser in chromium firefox webkit; do
  python tests/browser/test-pwa-boot.py --browser="$browser" || exit 1
  python tests/browser/runtime-recovery-cases.py --browser="$browser" || exit 1
done
```

默认读取根目录的 React 构建。可用 `EAGLER_REACT_BUILD_DIRECTORY` 指定含 `client/` 的构建目录，或设 `EAGLER_PWA_TEST_TARGET=react` 在测试时为临时站点重新编译。子目录 `/nested/` 始终独立构建。

两个脚本用临时浏览器配置和本机站点，验证真实启动器、Service Worker 和合成的 JavaScript、Wasm 程序。日志会区分浏览器离线模拟与仅断开源站连接。真实游戏、设备安装、飞行模式和系统回收存储需另行实测。

## 切换正式站点

在已授权的私有 `Ritosa2333/api` 仓库手动运行 **Publish Launcher production**，填写 `launcher-test-release` 附件中的 `releaseId`。发布器核对测试站仍是同一候选，并检查生产基线和后端版本。核对每个镜像的版本与流量。单独管理 Linux 节点时才使用下文的切换工具。

上线前核对 Web 根目录、资源站和当前版本。若 Linux 部署机以符号链接指向站点版本，用下面的命令切换。三条路径分别指向已验收的候选、版本目录和 Web 根目录使用的符号链接。

```sh
node scripts/deploy-static-site.mjs --source=/path/to/validated-site --releases=/path/to/versions --current=/path/to/webroot-link
```

记录命令返回的 `release` 和 `previous`，以及线上 `release-manifest.json` 的发布 ID。切换工具会带上旧版程序文件并重算清单，核对时读实际切换后的 ID。执行 `npm run verify:deployed -- https://play.example.org/`，再实际安装、启动并检查本次影响的功能。更新 Relay 时同时从两个网络验证客户端 IP 归属、房间配额和离房释放。[Relay 部署](relay-deploy.md)

局部前端更新也要完成镜像分发。从干净提交构建并核对已发布作品的兼容性，切换香港后先导出当前发布清单，再同步大陆回退站和 [Cloudflare](services.md#站点分发)。分别从公网核对前端构建 ID、入口与账号就绪接口。采用不同资源模式的节点分别校验自己的发布 ID。Cloudflare 核对活动版本、流量比例和发布校验结果。镜像导出、同步或校验失败应报错并告警，发布记录保留各节点的实际结果。

## 回退

先从各节点的切换记录找出 `previous`，确认目标仍在版本目录且清单有效。在 `current` 同目录创建临时符号链接，再用 `mv -Tf` 原子替换。涉及外置资源时一起恢复配对资源。核对旧发布 ID、路由与实际启动。各节点只保留一个可用回退版本。

## 更新日志

部署验收通过后保存 `last-success.json`，包含实际构建的完整 `revision` 和 UTC `verifiedAt`，站点另记 `releaseId`、前端构建 ID 和对应的 Release Manifest。下一次成功时，将旧记录和旧清单保存为 `previous-success.json` 与前一版清单。首次接入以已核对的线上版本建立基线。失败、回退和重复发布同一内容不推进基线，各站分别记录自己的实际版本。

在有完整历史的源码仓库读取前后成功记录，准备更新日志素材。

```sh
node launcher/scripts/prepare-release-notes.mjs --repo=. --previous=/path/to/previous-success.json --current=/path/to/last-success.json --previous-manifest=/path/to/previous-release-manifest.json --current-manifest=/path/to/release-manifest.json --path=launcher --output=/path/to/release-notes
```

工具输出 `release-notes.json` 和 `release-notes.md`，保留提交正文、源码路径、发布文件变化与补丁身份。只更新前端时用 `--path=launcher` 限定 Git 范围，其他发布范围可重复传入 `--path`。反馈站等独立应用用其源码仓库和成功记录运行，不传两份站点清单。成功记录内嵌完整的 `previous` 时可省略 `--previous`。工具不改发布记录，输出目录中的同名文件不会被覆盖。

按实际部署的前端与游戏程序核对玩家可见的变化。未上线的提交不要写进更新日志，公开前由维护者审阅。

## 下载附件

从同一正式候选生成公开的自托管包、程序包、校验文件和来源记录。在 `launcher/` 运行以下命令。

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File tools/maintainer/build-github-release-assets.ps1 -Candidate D:/Releases/candidate -OutputDirectory D:/ReleaseAssets/version
```

检查两个包中的程序版本一致。原版游戏资源、用户数据和私有部署配置不得混入公开附件。

## 部署交接包

[交接模板](../../launcher/tools/maintainer/operator-delivery/payload/)提供静态说明和能力配置。构建器从同一个正式 Release 收集站点、服务与验证工具。

从 `launcher/` 运行。

```sh
node tools/maintainer/build-operator-delivery.mjs --release=/releases/candidate --output=/deliveries/eagler-touhou --archive=/deliveries/eagler-touhou.zip
```

输出目录与 ZIP 使用新路径。`--archive` 可省略。工具验证能力配置与 Hosted 站点，ZIP 关闭后写入 SHA-256 文件。

将生成包交给指定部署者，按包内 README 操作。交接包可能包含原版游戏资源，应存放在源码目录之外，并通过约定的私有渠道交付。

## 恢复外置资源站

既有 Hosted 站点仍提供正确的资源时，可以基于它的 Package generation 重新生成 External 前端站。资源内容与描述符沿用原 generation，Relay 和来源迁移配置使用本次明确给出的值。

准备完整的 Hosted Release、与其 DATA 布局匹配的 Runtime Release，以及新的输出目录。命令从 `launcher/` 运行。

```sh
node tools/maintainer/recover-external-site.mjs --source=/releases/hosted-site --runtime-release=/releases/runtime-release --output=/validation/external-site --profile=web-validation-external-recovery --netplay-relay=wss://play.example.com/eagler-netplay/
```

检查生成的 `release-manifest.json` 中 Hosted 发布 ID、Runtime 清单摘要与所选游戏。核对资源、语言与音乐指针后只在指定恢复环境验证。这是演练产物，不能直接晋升正式版本。主入口不可达时的同版本镜像机制另见[网页入口回退](site-recovery.md)。
