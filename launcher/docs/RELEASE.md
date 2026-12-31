# 正式站点部署

## Launcher 和 Runtime 自动发布

公开 `main` 通过 CI 后，自动构建前端和有变动的游戏，发布到[测试站](https://test.touhouonline.com)。正式发布由维护者在私有 [ops](https://github.com/TouhouOnline/ops/actions/workflows/launcher-production.yml) 运行 **Publish Launcher production**。

1. 从 `launcher-test-release` 取出 `releaseId`，填入 `test_release`，先保持 `promote` 关闭。
2. 确认测试站候选、正式基线和配套服务通过校验后，使用同一编号勾选 `promote` 发布。发布器复用测试产物并核对镜像。账号 API 和 Relay 单独发布。

音乐启动时等待的曲目与完整曲目要求属于启动策略，沿用已发布资源。资源挂载或内容声明变化时，发布计划要求重新准备并验证资源。

th075 从 DATA 切换为独立小包时，公共刷新器与私有发布器共用原始内容、包身份及库存校验。维护材料包含 Hosted 字体字段和 `previous-resources.json`；旧版本已使用小包时，另附与旧主文件摘要一致的 `previous-resource-index.json`。这条迁移只改变打包与缓存归属，音乐、语言和原始游戏内容逐项保持一致。

维护材料也可修正已发布包的过期版本号。新清单必须使用内容对应的不可变文件名，资源声明与其他作品字段完全不变，测试验收后再晋升。

发布计划按作品的资源声明和专用准备器识别资源更新。通用组装、校验工具修改沿用现有资源。共享源码沿直接及传递引用确定需要更新的程序。

th03 字体迁移沿用原版资源迁移入口。`migrateNativeTH03Data` 核对旧 DATA 每个文件的摘要，移除旧字库，并仅按已知 Replay Patch 格式清除暂停文字。其他文件与音乐保持一致；新增 DATA 使用不可变路径，公开语言只登记包内已经存在的日文与英文资源。中文剧情仍按作品文档的校对与授权条件单独处理。

新登记的本地导入测试作品可随日常变更自动发布到正常测试站。作品目录须声明原版文件的长度、摘要及本地语言，流水线只构建程序；首次发布不下载、打包或上传原版资源。已发布作品的文件身份变更沿用资源迁移校验。

已登记但尚未接入线上、且需要托管资源的内部测试作品不随日常更新自动加入站点。计划将其变更列为待接入并在 Actions 告警；首次发布仍须准备并验证资源元数据。

这类作品首次接入时，在发布工作流填写 `hosted_game`、`candidate_commit` 和 `base_release`。使用原有 Hosted 打包器准备单作资源，逐项验证下载节点的长度、摘要、Range 与 CORS，再把单作 Site Manifest、Package Descriptor、验证库存及 `base-release-id` 登记到发布机的 `resource-updates/<源码提交>/`。候选只包含这一作的程序和资源元数据，先验收正常测试站，再晋升同一产物；后续程序更新自动沿用已发布资源。

运行 `node launcher/scripts/prepare-hosted-resource-addition.mjs <单作 Hosted 目录> <作品> <正式发布 ID> <新输出目录>`，复用包描述与文件校验生成内容寻址的 `payloads/` 和待审批的 `metadata/`。`expected-inventory.json` 仅是预期文件身份；完成节点协议验证后才将验证结果保存为 `metadata/resource-inventory.json`，并登记审批目录。

首次接入须选用尚未在正常测试站激活的源码提交。同一提交只封存一份候选，启动维护发布前取消该提交尚未激活的普通自动发布；后续更新恢复正常自动流程。

首次验收须从公开资源发现接口核对新作的数据与音乐候选，再用全新浏览器安装并实际进入游戏。仅有节点文件与成功的测试站部署回执，不能证明分流器已接纳新包。验收期间如有其他提交替换测试候选，应以新提交重新登记同一份已验证资源、构建并验收，再晋升当前候选。

已在正常测试站验收的同一提交、正式基线未变时，重跑提前结束。程序缓存按作品源码、共享依赖、实际引用的构建工具、SDK 和正式基线计算，发布计划器及工作流编排修改不使全部游戏失效。产物缓存未命中时，ccache 复用编译对象，同一 SDK 的依赖库另行缓存。云端按 CPU 和可用内存限制到最多 4 个编译进程，本机构建默认仍串行。

云端游戏构建可被新提交替代，测试站切换单独串行并拒绝过时提交。工作流的 `benchmark=single` 或 `all` 强制冷构建选定程序，跳过产物和编译缓存，不发布站点。`benchmark_game` 选择单作样本，另设 `benchmark_compiler_cache=true` 可测编译对象复用。普通自动发布不使用这些参数。

旧作打包从正式发布清单核对必要的 DATA 和程序输入，幺乐团曲目沿用已发布包。构建输入及中间物放在本轮输出目录，发布附件只包含程序。`LAUNCHER_PRODUCTION_ORIGIN` 提供原始发布清单、包描述和程序文件，`LAUNCHER_GAME_RESOURCE_ORIGIN` 提供旧作资源；中断下载以 Range 接续，完成后校验正式清单中的长度和摘要。th02、th04 的 CI 另安装 Rust Wasm 目标和 NASM。th03 从固定版本的 th98port 编译核心，运行原生画面、减闪和浏览器测试。

在 [Actions 发布流水线](https://github.com/Ritosa2333/eagler-touhou/actions/workflows/launcher-deploy.yml)查看源提交和测试回执，正式发布结果见私有仓库的手动作业。将 GitHub 通知中的 Actions 设置为仅失败邮件或站内通知，可以收到自己触发的失败。 [GitHub 通知设置](https://github.com/settings/notifications)

- 遇到网络或镜像故障，先看失败作业。恢复后使用 **Re-run failed jobs** 继续当前候选。正式站切换后如果镜像校验超时，发布器回退并在镜像恢复后重试一次。
- 已有更新的 `main` 提交，使用该提交的自动发布。如果 `main` 的 CI 成功但需要补发，可以在发布工作流选择 **Run workflow**，由它重新确认当前提交及正式基线。
- 游戏原包、可用作品范围、需要新配方的 Runtime 会在计划阶段要求维护者处理。先在下载节点准备资源和证明，再用下文流程验证并提交候选。

已登记的本地导入单机测试作品首次上线时，可以在 **Run workflow** 填写 `import_game`、已审核的 `candidate_commit` 及线上 `base_release`。先核对完整打包工具的变更只服务于这项接入。流水线比较其他作品的资源声明与程序变更，在指定基线上构建作品程序、验证不可变运行包，并先在正常测试站验收；正式站与镜像验收在手动晋升时执行。主站条目使用已登记的 DATA 身份与本地语言选项。

## 先核对在线版本

发布计划通过测试站的只读 `candidate` 命令获取已验收的正式版本、作品和文件路径。构建游戏时再从 `LAUNCHER_PRODUCTION_ORIGIN` 获取原始清单和程序，核对版本及文件摘要。

1. 保存玩家站的 [Site Manifest](https://touhouonline.com/site-manifest.json)、[下载清单](https://touhouonline.com/release-catalog.json)和 [Deployment Manifest](https://touhouonline.com/deployment.json)。把 Site Manifest 保存为 `production-site-manifest.json`，组装时用它核对作品范围。
2. 分别核对香港主站、大陆回退站和 Cloudflare 的当前版本。Linux 节点记录实际 Web 根目录、符号链接和解析后的版本目录，Cloudflare 记录活动版本与流量比例。各节点分别记录回退目标。
3. 读取各站的 `resourceMode` 和 `shared.gameDataImportOnly`，按实际模式检查资源响应。External 站点还要查 `/_eagler/resource-routes?path=/games/<作品>/<文件>`，核对资源站、资源版本与跳转。海外原版资源仅导入的参数和范围见[自托管参考](SELF_HOSTING_REFERENCE.md#生成模式)。

## 组装候选

进入 `launcher/`，准备 Node.js 22.18+、Bun 1.4.4 和构建好的 Launcher 前端。用 `node scripts/list-product-games.mjs --formal` 核对候选作品，用 `--downloadable` 核对可下载范围，两份名单以当前产品目录为准。hsob 发布游戏程序和导入兼容信息，玩家须自行导入资源。

把[输入样例](../tools/maintainer/release-input.example.json)复制为 `release-input.json`。相对路径以 JSON 所在目录为基准。

- `RuntimeRelease` 指向覆盖候选作品普通版和已声明多人版的程序包。以 th08 为例，按[普通版](../../ports/th08/docs/DEVELOPMENT.md#构建并在-launcher-启动)和[多人版](../../ports/th08-mp/docs/DEVELOPMENT.md#构建并在-launcher-启动)各自的步骤构建并打包。
- 已整理好资源时，用 `PreparedResources` 指向包含 `site-manifest.json`、下载包描述和对应 `games/`、`shared/` 文件的目录。填好 `ArtworkDirectory`，并把 `FeatureConfig` 的语言选项与资源清单对齐。
- 从原作资源组装时，按可下载名单填写 `GameDirectories`，准备 PowerShell 7 和[资源准备工具](SELF_HOSTING.md#从源码组装站点)。可用 `FontFile` 和 `VanillaFontFile` 指定字体。两种入口都用 `SiteUrl` 指定目标站址。

正式站的下载备用地址由 `FeatureConfig` 的 `gameDataFallback` 提供。组装时若收到缺失警告，发布前需要核对相应地址。

核对发布素材的来源、使用依据和实际发布路径，包含[封面与生成图](assets/game-covers/README.md)、机体立绘和语言包内的转载素材。来源记录中的待核实项保留其状态。按实际程序包核对上游版本、许可证、版权声明及对应源码交付，来源登记沿用[贡献指南](../../CONTRIBUTING.md#3-修改代码和验收记录)。

```sh
npm run release -- --input=release-input.json --output=releases/candidate --production-site=production-site-manifest.json --site-only=1
npm run verify:release -- releases/candidate
```

候选包含 `hosted-site/`、`external-site/`、`import-site/`、程序包和校验清单。External 与同一次组装的 Hosted 配对。测试盘空间有限时，可对同一卷内的只读资源快照和程序包使用 `--link-input-files=1`。

## 在测试站验收

公开 `main` 的 CI 成功后只自动更新正常测试站。隔离演练使用另外的目录、域名和服务配置，不替换正常测试站。测试通过不触发主站晋升。

游戏构建由源码配方完成。CI 按游戏源码、共用依赖、构建工具和生产基线计算缓存键，纯前端变化复用同一组已验证程序。th06、th07 的 DAT 格式迁移以生产发布 ID 固定批准的资源清单，候选同时核对新的挂载声明和下载节点库存。

1. 在测试环境分开部署玩家站与资源端。先验证资源端，再切换玩家站。测试站使用独立的版本目录、域名和联机配置。按[服务器配置示例](../examples/deployment/README.md)设置 HTTPS、缓存以及 `.mjs` 和 `.wasm` 的 MIME 类型。
2. 用干净浏览器配置安装并启动本次受影响的作品。需要自动首帧记录时，从 `launcher/` 运行以下命令，把域名和游戏编号换成测试目标。

   ```sh
   node tools/maintainer/verify-public-first-install.mjs https://staging.example.org/ --game=th10
   ```

3. 按[作品验收](../../docs/adaptation/README.md#验收后启用)核对受影响的能力和构建。涉及账号、联机或资源分流时，在测试环境实际走一遍对应路径。
4. 至少做一次旧版 → 候选 → 旧版。每次运行 `npm run verify:deployed -- https://staging.example.org/`，并核对 HTTPS 返回的发布 ID。External 模式还要确认资源请求保留查询参数、返回 307，跳转后 Range 请求返回 206。回退时发布 ID 应与切换前一致。
5. 发布仅导入站点时，用干净浏览器确认导入前原版 DATA、音乐和 PC-98 磁盘资源无法下载，字体与语言包仍可获取；导入合法持有的原版文件后，从正常入口启动受影响作品。按声明的限制范围分别探测玩家站、路由发现接口、资源源站、旧地址和备用节点，不能由主站返回 404 推断所有源站均已受限。涉及联机、观战或录像传输时，另走实际入口检查传输内容。

`verify:release` 检查候选结构。候选生成时，`verification-report.json` 中的运行、语义和人工验收都是 `pending`。测试站的验收报告单独保存，用候选发布 ID 和程序哈希关联到本次构建。

2026-11-29 的隔离演练在三轮部署中核对了 20 作、37 组游戏程序和 19 作下载资源，并抽验了一份完整游戏资源的 SHA-256。hsob 的数据请求始终返回 404。演练覆盖部署、资源分流和回退，浏览器首帧、额外音乐与语言包需按本次改动范围另行验证。

## 切换正式站点

上线前核对 Web 根目录、资源站和当前版本。若 Linux 部署机以符号链接指向站点版本，用下面的命令切换。三条路径分别指向已验收的候选、版本目录和 Web 根目录使用的符号链接。

```sh
node scripts/deploy-static-site.mjs --source=/path/to/validated-site --releases=/path/to/versions --current=/path/to/webroot-link
```

记录命令返回的 `release` 和 `previous`，以及线上 `release-manifest.json` 的发布 ID。切换工具会带上旧版程序文件并重算清单，核对时读实际切换后的 ID。执行 `npm run verify:deployed -- https://play.example.org/`，再实际安装、启动并检查本次影响的功能。更新 Relay 时同时从两个网络验证客户端 IP 归属、房间配额和离房释放。[Relay 部署](../../services/relay/deploy/README.md)

局部前端更新也要完成镜像分发：从干净提交构建并核对已发布作品的兼容性，切换香港后先导出当前发布清单，再同步大陆回退站和 [Cloudflare](https://github.com/TouhouOnline/ops/tree/main/network/edge)。分别从公网核对前端构建 ID、入口与账号就绪接口；采用不同资源模式的节点分别校验自己的发布 ID。Cloudflare 核对活动版本、流量比例和发布校验结果。镜像导出、同步或校验失败应报错并告警，发布记录保留各节点的实际结果。

## 更新日志

部署验收通过后保存 `last-success.json`，包含实际构建的完整 `revision` 和 UTC `verifiedAt`，站点另记 `releaseId`、前端构建 ID 和对应的 Release Manifest。下一次成功时，将旧记录和旧清单保存为 `previous-success.json` 与前一版清单。首次接入以已核对的线上版本建立基线。失败、回退和重复发布同一内容不推进基线，各站分别记录自己的实际版本。

在有完整历史的源码仓库读取前后成功记录，准备更新日志素材：

```sh
node launcher/scripts/prepare-release-notes.mjs --repo=. --previous=/path/to/previous-success.json --current=/path/to/last-success.json --previous-manifest=/path/to/previous-release-manifest.json --current-manifest=/path/to/release-manifest.json --path=launcher --output=/path/to/release-notes
```

工具输出 `release-notes.json` 和 `release-notes.md`，保留提交正文、源码路径、发布文件变化与补丁身份。只更新前端时用 `--path=launcher` 限定 Git 范围，其他发布范围可重复传入 `--path`。反馈站等独立应用用其源码仓库和成功记录运行，不传两份站点清单。成功记录内嵌完整的 `previous` 时可省略 `--previous`。工具不改发布记录，输出目录中的同名文件不会被覆盖。

交给 Codex 时，读取素材并核对实际差异及验收结果，再沿 FeedLog 的 MCP 查询已有日志、读取后创建或更新草稿。整理玩家能看见的变化，公开发布由维护者确认。相同提交下的未提交补丁、清单中的旧源码身份，以及没有实际更新的游戏程序，都要分别核对。工具的提交列表不代表其中每项功能已经上线。

## 回退

站点和每组 Runtime 都只保留新版、上一版两份。发布时只携带清单中的当前程序及上一代，移除更早的程序目录。普通刷新对保留文件核对摘要与依赖，跳过被淘汰版本的文件内容。摘要按块读取，同一命令内仅在文件属性未变化时复用。

没有 Launcher 或游戏变化的提交跳过站点发布。CI 用现有自托管清单封装发布工具，随前端一起密封传输，不传整份源码树。

CI 校验前端模块依赖和语法后，已验收的 External 站点可向刷新工具传入 `--verified-base=<发布ID>` 做纯前端更新。该入口复用成功回执中未变化文件的身份，检查类型、长度和游戏元数据，并校验新前端摘要与最终清单。基线不符或涉及游戏、资源变更时不能使用这个入口。

按生产节点找到本次切换记录的 `previous`。确认该目录仍在版本仓库内，校验清单通过后，在 `current` 同目录创建临时符号链接，再用 `mv -Tf` 原子替换 `current`。资源清单变动时，恢复旧版配对资源。最后核对旧版发布 ID、资源路由和游戏启动。各节点最多保留一份可用回退版本。
