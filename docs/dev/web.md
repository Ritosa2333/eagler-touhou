# Web 启动器开发

启动器让玩家选作品、装资源、进入游戏、回到书库或房间。一次启动总要回答三个问题。运行哪个程序？它能读哪些资源和用户文件？这次是谁在操作？以联机录像为例，运行的是多人程序，操作者却是观看录像的人。把程序身份当成玩家身份，就会给观看者发游戏按键。

## 启动器的职责

| 问题 | 从这里找 |
| --- | --- |
| 站点提供哪些作品和模式 | [产品声明](../../common/contracts/product-catalog.mjs)定义可选能力。[内容配方](../../launcher/lib/content-definition.mjs)决定如何制备资源。站点实际发布范围以交付清单为准 |
| 程序由谁构建 | [构建配方](../../tools/ports/runtime-builds.json)选择源码和目标。[Host](../../launcher/host/build.mjs)把前端、运行程序和资源装成站点 |
| 谁管理持久数据 | [Package Store](../../launcher/package/package-store.mjs)保存安装对象和版本。用户文件经存档接口访问，安装、升级和卸载不应删除存档或录像 |
| 谁控制画面与输入 | [浏览器会话](../../launcher/app/session/browser-session.ts)连接页面与程序。[播放器用途](../../launcher/app/models/player-mode.ts)区分单人、联机玩家、旁观、录像。只有前两种接收游戏输入 |
| 功能应放在哪一层 | [运行边界](../design/runtime.md)和[联机流程](../design/netplay.md)说明跨端职责。下文描述 Web 的实际接线。公共玩法由游戏端决定 |

[页面和组件](../../launcher/app/)负责展示、路由和交互。[浏览器逻辑](../../launcher/src/)与[构建工具](../../launcher/lib/)通过共用契约交换数据。[命令行入口](../../launcher/scripts/)解析参数、调用已有工具并输出结果。页面不应再存一份安装状态或另判开局条件。

## 本地联调

先准备 Node.js 24 和 Bun 1.4.4。在仓库根目录选工作区并安装依赖。只改界面时把第一行的 `th10` 换成 `frontend`。

```sh
node tools/workspace.mjs select th10
bun install --cwd launcher --frozen-lockfile --ignore-scripts
bun run dev
```

打开终端显示的地址，确认书库可用。界面修改先查[控件和语言手册](web-ui.md)。使用下文的集成服务器时，可以通过 `EAGLER_DEVELOPMENT_SITE_MANIFEST` 指定本地预览输入，联机地址用 `EAGLER_TOUHOU_NETPLAY_RELAY` 覆盖。它们只影响开发服务器。

### 进入真实游戏

以 th10 普通版为例。按[构建与交付](../design/delivery.md)准备 Emscripten 和字体目录，后者需包含 `blend.bin`、`codepages.bin`。停止页面预览，仍在仓库根目录运行以下命令。示例采用 POSIX 环境变量写法。

```sh
bun run build:runtime -- --game=th10 --variant=normal --emsdk=/absolute/path/to/emsdk
EAGLER_FONT_ROOT=/absolute/path/to/th10-fonts node ports/th10/portable/package-eagler.mjs
bun run build
EAGLER_DEVELOPMENT_GAMES=th10 npm start
```

在 <http://127.0.0.1:8130/> 导入本地游戏资源并启动。检查加载的是刚打包到 `ports/th10/build-eagler/` 的文件，看到游戏首帧才算启动。只改前端时重建前端，游戏变化时重编并重新打包。联调多人版时将工作区选择改为 `select th10 --variant=both`，按对应配方准备两个模式。

## 核实游戏能力

先读[能力定义](../../launcher/src/contracts/adapter-capabilities.mts)，再在 `launcher/` 内运行以下命令。下文未注明工作目录的命令都在这里执行。

```sh
npm run adapter:inspect -- --game=th13
node scripts/verify-runtime-release.mjs /path/to/unpacked-runtime-release
```

检查 `obligations.required` 和 `optionalProfiles`。目录里 `active` 只代表声明。再查交付的文件、模式、开关与实际站点入口。最后用一项玩家操作验证，例如普通版能选到指定练习点，切到多人版后不会带入练习参数。

### 会话交接

[运行协议](../../launcher/src/contracts/runtime-protocol.mts)记录消息、字段、可用阶段与回执要求。页面和游戏用作品、`epoch` 及消息来源识别当前实例，请求和响应通过 `request` 对应。复用同一个 iframe 时还要区分本次开局。旧实例晚到的回执不能完成新请求。

| 观察点 | 可以确认什么 |
| --- | --- |
| `ready` | 文件和配置通道可用。还不能判断已显示画面 |
| `configure`、`resources` | 交接语言、音乐、资源和启动选项。游戏应读取已选内容 |
| `prepare-room` 返回 `presented: true` | 支持房间预览的程序已呈现原生菜单 |
| `launch` 后的 `first-frame` | 本次启动已呈现首帧。核对相应的 `launchSerial` |
| `runtime-info.netplayInputWaiting` | 玩家缺输入时发 `true`，恢复时发 `false`。两次通知都带本次启动的 `launchSerial`。未带序号、来自上一局或来自观众的通知不能改变等待提示 |
| `runtime-info` 中的战报 | 声明 `ready.matchLaunchSerial` 的程序要回传产生战报的 `launchSerial`。同一文档开下一局时，上一局的通知不能用当前局号提交。旧程序可省略该字段 |
| `exit` | 不带序号表示实例已退出。若带 `launchSerial`，只处理当前仍在运行的这次启动 |
| `return-room` | 支持回房的程序结束本局，释放临时输入，确认菜单重新呈现。玩家明确退局时携带 `leaveRun: true` 和当前 `launchSerial`，程序核对后只通知本局对端一次。重开、观战退出和正常结算不发退局通知 |

退出全屏只改变布局，原游戏和播放位置继续保留。退出旁观、换席位和退出房间各自改变不同的状态。用[房间会话](../../launcher/app/session/room-session.ts)核对谁还持有连接、显示表面与输入。超时恢复读取 `RuntimeWaitTimeoutError.waitKind`，判断失败的是初始化还是首帧。翻译后的错误文本只用于显示。

#### 等待隐藏的参战页

th01 至 th04、th06、th07、th128 和 th19 由启动器显示等待提示。房间声明支持 `runAbandon` 后，启动器给 th01 至 th04 和 th19 玩家本局的 `launch` 附上 `netplayWaitOnInputLoss: true`。PC-98 的纯网页房和原生混合房都用这项授权。前者由网页游戏计时，后者由共用会话计时。PC-98 程序能预览菜单，退出时仍需保存并关闭原文档。只有声明 `ready.roomReturn` 的程序才接收 `return-room`。

th19 只在开战后等待。锁步缺少当前输入，或回滚已不能预测下一步，持续 15 秒才显示提示。心跳和更晚的输入都不能补齐缺帧。选角、旁观和旧房间沿用原超时规则。已确认退出的玩家如果先收到本局的 `room-menu`，启动器保留原局并继续等回执。收到匹配回执后直接复用已显示的菜单，只报告一次回房。

等待期间，从提示条或设置菜单退出都要先说明对全队的影响，默认继续等待。输入恢复时收起尚未确认的对话框。明确确认后，[请求和回执](relay-protocol.md)使用房间实例和房间局号，后者可能与 `launchSerial` 不同。通知丢失时重试同一请求，不能因超时就判定已退出。

若对局连接先关闭，房间可能先回到准备阶段。核对同房同局的 `abandonedBy`。原发起席保留回执重试，连续失败后仍可再次确认。其他玩家和重连观众可按该名单回房。进入下一局即停止旧请求。

从仓库根目录运行 `node --test common/tests/browser-peer-*.test.mjs`，检查[输入等待](../design/netplay.md)与接收队列。实际浏览器另测以下步骤。

1. 用独立的测试身份开本地 RTC 房间。th08 三席和 th10 双席分别开始一局。记下本局编号、原席、游戏帧和确认帧。让一名玩家所在标签页进入后台，确认游戏文档的 `document.hidden` 为真，其他玩家继续留在前台。
2. 维持十分钟，记录两端的连接、接收队列、采样帧及存档写入。后台页仍能收包时，应可回确认，游戏与采样帧保持不变。等待期间前台页能选择退出。切回原页或把它拖入可见窗口后，核对原局恢复且双方确认帧继续推进。th09 单独核对既有收包路径，切回后需要两端都能出新帧。
3. 另起一局，在前台等待期间点两次返回房间。核对只通知一次离场，原席回到未准备状态。再点退房后刷新大厅，旧邀请和延迟回执都不得带玩家回房。

#### 网页换版时退房

在测试站用 th08 邀请链接进房，等准备室显示游戏预览。用同站另一页激活新版网页，原页应继续显示当前房间。让另一名玩家留在房内，分别用退房按钮和浏览器返回离开。记录游戏窗口卸载、房间连接关闭、大厅地址生效和网页自动刷新的顺序。

游戏开始卸载时，房间连接可能还开着。连接关闭后，大厅也可能还在加载。分别延迟这两步，核对网页始终等到大厅地址生效才刷新一次。刷新请求不得带旧邀请，玩家不应重新入房。用[浏览器会话挂载测试](../../launcher/tests/react-main/browser-session-mounted.test.mjs)中的 `a waiting site update` 复验。

### 移动端功能键

产品目录的 `touchFunction` 指定键值、标签、动作和触发方式。[功能键](../../launcher/src/launcher/touch-function-key.mts)记录占用它的指针，[触控服务](../../launcher/app/services/player-touch.ts)沿用宿主键盘通道。未声明和观看模式不显示该键。

- `tap` 将连点分成独立的按下与释放，让游戏采样能分辨边沿。`hold` 持续到放手，短触仍须能被采样。
- 只有占用按键的指针能正常释放它。失焦、取消或关闭时清空输入。分别用独立页面和启动器打开游戏验证。
- 运行 `npm run test:touch` 后，在实际游戏中核对按键和录像。例如 th11 的 C 键要进入原有角色动作判断。换成不支持该动作的角色时不得额外触发技能。

## 资源与安装

站点清单说明能取得什么。资源描述符提供文件身份和程序兼容信息。[安装器](../../launcher/package/package-installer.mjs)把导入与下载放入同一存储，必需对象齐全后才切换当前版本。更新中断时，原有版本仍可用。回收时要保护正在运行、当前安装和待提交的引用。

本地导入和服务器发布可以有不同的安装代次。判断玩法兼容性看内容身份。按需缓存缺少某个对象时，应按站点的[资源模式](self-host/SELF-HOSTING-REFERENCE.md#生成模式)补齐或提示导入。不要将音乐目录存在等同于所有曲目可离线播放。

### 兼容入口

[兼容读取器](../../launcher/compat/)负责旧安装 ZIP、缓存、短版本标识和已发布的路径。修改迁移时使用真实旧格式样本，检查中途退出后能否重试，重开后存档与录像字节是否一致。删除旧入口前确认最低升级版本、跳过中间版本的玩家如何导出恢复。当前实现不要另写一次旧格式转换。

### 语言包和字体

网页语言与游戏语言分别选择。Host 用[补丁编译器](../../launcher/server/thcrap-compiler.mjs)处理 thcrap 数据，再由[打包器](../../launcher/server/thcrap-static-pack.mjs)生成静态 ZIP 与所需字体。开发服务器的 `/api/thcrap/` 用于本地检查，正式游戏从挂载到 `/thcrap/<game>/` 的文件读取，缺项时回退原文。

例如为 th11 准备中文，使用本地原始档案、THTK 和允许使用的字体。脚本名称沿用 th06，实际作品取自 `--game`。

```sh
node scripts/prepare-th06-language-pack.mjs \
  --game th11 --language lang_zh-hans --archive /games/th11/th11.dat \
  --thdat /tools/thtk/thdat --thmsg /tools/thtk/thmsg \
  --font-file /fonts/unifont.otf --output /prepared/th11-language
```

检查 `catalog.json` 和 `language/lang_*.zip`。修改补丁后重新生成描述符及站点，检查实际发布的 `languageOptions`、安装结果、缺字与原文回退。离线导入另用以下命令核验。

```sh
node scripts/package-offline-game.mjs /assembled/site th11 /packages/th11.zip
node scripts/verify-offline-game-package.mjs /packages/th11.zip th11
npm run test:thcrap-static-pack
```

### 练习与录像

启用练习前核对产品声明和程序包能力。`configure.options` 传递 `thpracEnabled` 与 `thpracLocale`，游戏持有练习点和帧状态。[参数转换器](../../launcher/integrations/thprac.mjs)只处理它认识的格式。原生练习菜单可能直接读取启动配置。

触控字段 `thpracMobilePanelsEnabled` 与 `thpracMobilePanelsVisible` 只管入口与显示。检查收起后能重新操作游戏。保存支持练习参数的录像后，从录像自身的 `PRAC` 尾部恢复参数并复播。移动正在播放的文件时，先持久化并核对目标，再让播放器与游戏更新路径，最后删除源文件。

## 按改动验证

先查看[可用命令](../../launcher/package.json)及对应的真实输入。测试中使用隔离的浏览器配置，避免写入玩家资料。

| 改动 | 适用检查 | 还需观察 |
| --- | --- | --- |
| 页面与交互 | `bun run lint`、`bun run typecheck`、`bun run test:unit` | 从真实页面检查焦点、返回和语言切换 |
| 启动协议 | `npm run test:runtime-protocol`、`bun run test:workspace` | 选中的程序、首次进入、退回、再开与旧事件 |
| 资源安装 | `bun run test:build`、`bun run test:host-node` | [导入与首帧](#资源导入与启动验收)、[离线更新](web-release.md#离线更新) |
| 控件与播放器 | `npm run test:workspace-viewport:browser`、`npm run test:keyboard-mapping:browser` | 旁观退出、切换全屏、失焦后是否仍有输入 |
| 历史行为对照 | `bun run test:support` | 按[夹具清单](../../launcher/tests/fixtures/ui-history/manifest.json)核对原版本和字节，不能用新实现覆盖预期 |

### 资源导入与启动验收

从干净配置核对下载、导入、卸载与再次安装。先断网再重开，区分前端可见、游戏已装、实际首帧和音频就绪。房间中切换作品或返回书库后，确认旧资源任务的完成通知没有改写新选择。涉及 WebKit 和 Chromium 时，在独立 Python 环境中安装 `tests/requirements-browser.txt` 的依赖，再运行 `python -m playwright install chromium webkit`。

### 存档与录像验证

制作 `<fixture-root>/<game>/<scoreFile>` 样本，文件名按产品声明选择。运行 `npm run build:launcher`，在另一终端启动 `npm start`。

```sh
npm run test:storage
npm run test:storage:browser -- --fixture-root /path/to/fixtures
```

可用 `--games th06 th07` 限定范围，用 `--package th08=/path/to/content.zip` 指定导入包。检查正常退出、刷新和恢复后字节是否一致。另跑 `--cases restore-failure`，注入首次恢复失败，游戏不得误报就绪。报告位于 `artifacts/validation/runtime-storage/`。未跑实际程序和设备时记录缺口。

#### 普通模式下同时打开两页

在独立的同源浏览器配置中分别测试 th08、th09、th10，使用测试存档。挂载和云同步检查可在仓库根目录运行。

```sh
cd launcher
bun --bun run vitest run tests/test-package-store-contract.mjs
bun --bun run vitest run tests/react-main/browser-session-mounted.test.mjs -t 'title Quit|legacy runtime lease|keeps the first solo save writer'
bun --bun run vitest run tests/react-main/decisions.test.mjs tests/react-main/cloud-save-sync.test.mjs tests/react-main/runtime-service.test.mjs
```

1. 让第一局产生一份初始存档里没有的文件。另开一页启动同一作品，确认提示占用。第二页不得载入游戏文档、迁移旧档或写入存档库。第一局仍可操作。另开同作多人版，核对两边分别读写各自的库。
2. 保持第一局在保存中，确认第二页仍不能启动。第一局保存退出后，直接在第二页重试，检查新增文件和原始字节。重复测试关闭账号、云同步模块不可用和浏览器没有 Web Locks 三种情况。
3. 第一页用仍占有产品锁的旧启动器，第二页用新版并阻断其云同步模块。交换新旧顺序再验一次。旧网页可能先载入文档再提示占用，须额外核对旧版是否执行了首次迁移。未申请产品锁的历史网页无需刷新也可能继续写入，单独记录这项限制。
4. 在旧单人页读档后、取得产品锁前暂停加载。th08、th10 首次迁移分别试旧页先到和新文档挂载后旧页才到。取消并刷新，确认仍在游戏载入前提示。实际关闭旧单人页后确认。若先前已经挂载，核对新文档重读存档，浏览器返回只向新文档同步。另试禁用 localStorage、让查询超时和让旧记录过期。
5. 三作均用已完成迁移的样本再做一次。启动不提示，正常退出时先选留在本局，确认原局可操作且两把锁都在。再通过浏览器返回，实际关闭旧页后确认退出。让另一旧页在首次保存中才读档，核对确认后有第二次同步回执。重开逐字节检查成绩和录像。旧记录不会因玩家确认而被删除，下一局可能再次提示。
6. 另从三作游戏标题画面选 Quit。游戏自行保存并发出正常退出通知后，确认网页提示先关旧单人页。按 Esc 后确认两把锁仍在。实际关闭旧单人页后确认，核对已回到书库、两把锁均释放、网页没有再次发送同步或启动命令。重开核对新成绩和录像仍在。无旧记录时应直接回书库。

#### 多人模式下同时打开两页

在独立浏览器配置中用本地房间和测试存档验证 th08、th09、th10。按[存档与录像](../design/runtime.md#存档与录像)核对每页实际获得的权限。可先从仓库根目录运行下列检查。

```sh
node --test tests/runtime/temporary-save.test.mjs
cd launcher
bun --bun run vitest run tests/react-main/runtime-service.test.mjs
bun --bun run vitest run tests/react-main/browser-session-mounted.test.mjs -t 'temporary multiplayer saves|legacy multiplayer save warnings'
```

1. 同源开两页。第一页保存标记文件，第二页进入房间。先看预览前的提示，再核对全屏标记和设置里的说明。第二页应能读到已保存的标记。
2. 两页都进入游戏。第一页再保存一个文件，第二页改动同名文件，切到后台后退出。重开检查两份文件，不得丢失或被临时页覆盖。交换退出顺序，确认原写入页先关时临时页仍不回写。
3. 冻结第一页后打开另两页。分别在有无 Web Locks 的环境中检查，同一时刻最多一个页面能保存。空的协调库名称以 `eagler:multiplayer-save:` 开头，实际文件留在各作品的 IDBFS 库。检查挂载、主动同步、页面隐藏和退出时的真实事务。
4. 用不支持临时副本的完整旧程序复验占用提示。第二页应当没有游戏文档或写入。用未声明写前复核的程序作为第一页。浏览器没有 Web Locks 时，应在准备前看到覆盖风险提醒，仍能正常保存。全屏、设置和退局后的预览都要核对。启用 Web Locks 或换到已声明复核的程序后，提醒应消失。第二页使用临时副本时只显示不回写的说明。
5. 只在隔离配置中强制关闭测试协调库。让旧页在读取文件列表后暂停，另开一页写入标记，再放行旧页。新版程序须拒绝失去写入权的同步。没有原生锁又缺少复核的旧程序仍可能覆盖新标记，分别记录两页的文件字节和写入次数。
