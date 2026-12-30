# 六组怎样把现有作品迁到三端

[各组必读](#各组必读) | [验收方法](design/acceptance.md) | [合入 #409 后各组从哪接手](../archive/architecture-20261230/validation.md#六组从哪里接手) | [目标架构](design/runtime.md) | [目录、命名和测试](design/runtime.md#共享代码归属) | [贡献指南](../CONTRIBUTING.md) | [协作 PR](https://github.com/Ritosa2333/eagler-touhou/pull/343)

每组负责一项跨作品的工作，再带一组作品走完迁移。比如 th12 有新的手柄问题，丁用 th12 复现。若另一作也需要同一修复，乙负责在公共输入处改一次，丁接回验证。不要在两个作品目录各修一遍。

## 领哪份工作

向 `codex/native-multiplatform-20261202` 交付。认领时说清组别、当前提交和准备接哪一笔。先看该分支已有的改动。与原负责人确认后开始写，前人交出在途差异并停写。未交接的在途工作仍由原人完成。每组一个执行者也能顺序完成，增加人手时按下表中的独立结果拆开。

| 组 | 共同实现和验收 | 负责接入并交付的作品 | 三端合计 |
| --- | --- | --- | ---: |
| 甲 | 启动到回大厅、断线恢复、运行身份、跨组集成 | th08、th09、th10 | 18 |
| 乙 | SDL 时钟与设备、原生启动、输入设置、触控和音频 | th11、th15、th17、th20 | 21 |
| 丙 | 文件、账号与结果、绘制和局内界面 | th13、th128、th16、th19 | 21 |
| 丁 | 单人与多人隔离、同步、网络选路、共用玩法、集中检查 | th06、th07、th12、th143 | 21 |
| 戊 | 构建、交付、离线包与自托管 | th05、th075、th14、thsss | 21 |
| 己 | 对局推进、回滚、PC-98 运行和跨作联机切换 | th01、th02、th03、th04 | 24 |

每作交 Web、Windows、Android。th143、th16、th20、thsss 在本轮只交普通，其余各交普通和多人。共 23 作、42 个模式、126 项。以[构建配方](../tools/ports/runtime-builds.json)的 `normal` 和 `multiplayer` 对账。开发、外接、仅导入、历史和 Linux 入口另查实际影响，不借机扩大对外发行。hsob 的导入和文件管理继续验证。

## 各组必读

先读[运行边界](design/runtime.md)和[联机规则](design/netplay.md)。所有组看 [A 宿主怎样调用游戏](design/atlas-host.md#a-宿主怎样调用游戏)、[O 迁移顺序与撤旧](design/atlas-release.md#o-迁移顺序与撤旧)、[T 从正式入口验游戏](design/atlas-game.md#t-从正式入口验游戏)。A 认清谁调用谁，O 判断何时可撤旧，T 判断检查是否验到了实际行为。再读本组要交付的图。接到别组的改动时，对照复验列找出交给自己的那一行。

| 组 | 还要读完哪些图 | 另在哪些图接收结果 | 交付项 | 复验项 |
| --- | --- | --- | ---: | ---: |
| 甲 | [F](design/atlas-host.md#f-启动失败与恢复)、[H](design/atlas-session.md#h-确认与外部效果)、[I](design/atlas-release.md#i-安装与分端发行)、[N](design/atlas-release.md#n-局中换版)、[P](design/atlas-session.md#p-失联退局与回座)、[Q](design/atlas-session.md#q-换线与传输) | [C](design/atlas-game.md#c-换关和重开)、[D](design/atlas-game.md#d-谁能改状态)、[E](design/atlas-game.md#e-录像同槽换片)、[G](design/atlas-host.md#g-普通时钟和游戏步)、[J](design/atlas-host.md#j-输入触控与焦点)、[L](design/atlas-host.md#l-发声与设备供数)、[M](design/atlas-host.md#m-设置生效与保存)、[U](design/atlas-release.md#u-改动影响与验包) | 24 | 31 |
| 乙 | [F](design/atlas-host.md#f-启动失败与恢复)、[G](design/atlas-host.md#g-普通时钟和游戏步)、[I](design/atlas-release.md#i-安装与分端发行)、[J](design/atlas-host.md#j-输入触控与焦点)、[K](design/atlas-host.md#k-步内绘制与呈现)、[L](design/atlas-host.md#l-发声与设备供数)、[M](design/atlas-host.md#m-设置生效与保存) | [B](design/atlas-game.md#b-单人独立交付)、[H](design/atlas-session.md#h-确认与外部效果)、[N](design/atlas-release.md#n-局中换版)、[P](design/atlas-session.md#p-失联退局与回座)、[S](design/atlas-session.md#s-两次纠正如何交叠)、[U](design/atlas-release.md#u-改动影响与验包) | 27 | 19 |
| 丙 | [C](design/atlas-game.md#c-换关和重开)、[D](design/atlas-game.md#d-谁能改状态)、[E](design/atlas-game.md#e-录像同槽换片)、[G](design/atlas-host.md#g-普通时钟和游戏步)、[H](design/atlas-session.md#h-确认与外部效果)、[I](design/atlas-release.md#i-安装与分端发行)、[J](design/atlas-host.md#j-输入触控与焦点)、[K](design/atlas-host.md#k-步内绘制与呈现) | [B](design/atlas-game.md#b-单人独立交付)、[F](design/atlas-host.md#f-启动失败与恢复)、[L](design/atlas-host.md#l-发声与设备供数)、[M](design/atlas-host.md#m-设置生效与保存)、[P](design/atlas-session.md#p-失联退局与回座)、[S](design/atlas-session.md#s-两次纠正如何交叠) | 30 | 19 |
| 丁 | [B](design/atlas-game.md#b-单人独立交付)、[Q](design/atlas-session.md#q-换线与传输)、[R](design/atlas-game.md#r-换核心与道具归属)、[U](design/atlas-release.md#u-改动影响与验包) | [C](design/atlas-game.md#c-换关和重开)、[D](design/atlas-game.md#d-谁能改状态)、[E](design/atlas-game.md#e-录像同槽换片)、[F](design/atlas-host.md#f-启动失败与恢复)、[H](design/atlas-session.md#h-确认与外部效果)、[I](design/atlas-release.md#i-安装与分端发行)、[K](design/atlas-host.md#k-步内绘制与呈现)、[M](design/atlas-host.md#m-设置生效与保存)、[P](design/atlas-session.md#p-失联退局与回座)、[S](design/atlas-session.md#s-两次纠正如何交叠) | 21 | 23 |
| 戊 | [B](design/atlas-game.md#b-单人独立交付)、[I](design/atlas-release.md#i-安装与分端发行)、[N](design/atlas-release.md#n-局中换版)、[U](design/atlas-release.md#u-改动影响与验包) | [Q](design/atlas-session.md#q-换线与传输) | 11 | 10 |
| 己 | [G](design/atlas-host.md#g-普通时钟和游戏步)、[H](design/atlas-session.md#h-确认与外部效果)、[L](design/atlas-host.md#l-发声与设备供数)、[P](design/atlas-session.md#p-失联退局与回座)、[Q](design/atlas-session.md#q-换线与传输)、[R](design/atlas-game.md#r-换核心与道具归属)、[S](design/atlas-session.md#s-两次纠正如何交叠) | [B](design/atlas-game.md#b-单人独立交付)、[C](design/atlas-game.md#c-换关和重开)、[D](design/atlas-game.md#d-谁能改状态)、[E](design/atlas-game.md#e-录像同槽换片)、[J](design/atlas-host.md#j-输入触控与焦点)、[K](design/atlas-host.md#k-步内绘制与呈现)、[N](design/atlas-release.md#n-局中换版) | 21 | 32 |

每张图下面都有输入、反例、通过条件和交接人。例如 G2 由乙交付，甲用 th10 停 100 毫秒，重复同一时刻，再等一个周期，核三次实际逻辑步数。计数指检查范围，不能用来比工时。每组仍对自己作品在三端的完整交付负责。

从[进度汇报](design/acceptance.md#进度怎么报)取本组清单。也可查[验收范围](design/acceptance.md)、[177 项玩家和开发动作](../archive/architecture-20261230/cases.md)和[合入后的验收](../archive/architecture-20261230/validation.md#还有多少)。按交付项、三端位置、联机合验和维护演练分别汇报。已交样本能覆盖本次真实差异的才可沿用。

## 每组先做什么，接着交什么

玩家帮助随版本发布。旧测试、帮助里的操作和现有代码可能描述不同版本，不能凭哪份好找就决定下一作的规则。

先查下面的场景在当前分支已经做到哪一步。已交付的接着验证，缺口才需要实施。每笔交一项可以独立复现、验证和撤回的结果，接收方用同一输入核对最终效果。

### 甲 | 打开哪一局，退出后回哪里

1. 从 [运行身份](../common/contracts/sdl-runtime-identity.mjs) 及 [浏览器会话](../launcher/app/session/browser-session.ts) 接手。先复跑 th08、th10 错包，连同 th16 冒充 th10。运行 `node --test tests/runtime/packaged-program.test.mjs`，再核实际包。核对实际程序、模式、资源代和诊断能力。再接其他装载者。旧版在局中更新不能偷换程序。
2. 用房间邀请进旁观席。链接里的旧作品不能覆盖房间现状。房主看到的参战席仍然空着。再验指定入座、房满、私密房和房间失效。沿网页和原生实际交接核准备、聊天、退出回大厅、重开和旧回调。断大厅仍能打，断输入能等、能选退出，重连不能串房。
3. 管理浏览器装卸和房间连接交接。保留浏览器权限、输入法和必要接线。等相应局内操作可用才移除旧控件。核 th09 普通版不读多人世界。接回共享文件的增量，复查站点导航、冷启动和同版回退。逐组汇总缺口，不接管未完成的分项。

### 乙 | 一次确认怎样传到设备和下一局

1. 沿 [原生游戏入口](../native/lib/features/game/) 的 `game_preferences.dart`、`game_launcher.dart` 和两端会话验证迟到回执。启动时音乐、音效均为 100。启动中分别不改、确认音乐 49、确认 49 再确认 100。回执为 12 和 31，重开应依次读到 12 和 31、49 和 31、100 和 31。再验未确认、写失败、旧局迟到。
2. 先用 th10 验普通节拍。与甲核对实际推进次数。完成 Windows 独立程序及 Flutter 启动、Android 游戏进程与低延迟路径。核真实安装、切后台、恢复、退出重开及设备丢失。低延迟要实测输入到画面，记录设备和负载。
3. 接通窗口、全屏、手柄、失焦还键、多点触控、改键和布局。验触控绘制与命中共用坐标。比较 th15、th16 与 th20 的回调和主动供数。测设备打开失败、暂停恢复、定位、关闭和重开。保留本作混音与确有差异的设备策略。

### 丙 | 从本机文件到画面和赛后结果

1. 在 [文件服务](../launcher/app/services/files.ts) 接通设置、文件管理两处只读导出。没有游戏运行且能唯一定位时，未安装也能拿到原文件。给 th07 普通档放入 `50 31 00 FF 4B`，多人档同名异文。核下载字节和文件名。缺档、读取中开局和切换语言不能误取或关闭新局。
2. 扩到 th15 检查点、hsob 多文件、录像伴随文件，再处理导入、恢复、配额、换号与云端。预览与覆盖分别授权。核实际发出的文件。用连续两盘和迟到回执验观众进出、录像、成绩与账号归属。甲负责房间身份，己给出确认帧，丙只提交一次有效结果。
3. 接回绘制、截图、字体、纹理、局内提示和 ImGui 操作。核 th143 拍照、等人时菜单、切换窗口和输入法。与乙共用视口，确认焦点和按键归还。用 th13 拾取、灵界和 th128 合作补丁验普通修复能进入多人。玩家资料、画面和图形检查一起迁。

### 丁 | 隔离源码，并消除重复规则

1. th12 旧安装入口已经移除，交付从实际构建开始。保留来源清单与原始归档。按[同步指南](dev/port-sync.md)验独立导出和正常修复写回。空目标、已有普通目录、错误配对与链接绕回都不能让多人改写普通目录。
2. 在 th06、th07 验单人能独立构建，移除多人专用依赖。再让两作同一段输入走同一套角色、道具与合作规则。核 th08 与 th13 等作的同优先级顺序，保留实际需要的差异。用 th07 结界和扣减检查验证真实状态变化。清掉不能发现游戏错误的旧断言。
3. 在[传输层](../common/transport/)接线路协商、局内切线、丢包与恢复，核原生、混合和浏览器的真实对端。切线不换对局。统一测试发现、必跑场景和失败报告。按[接入验法](design/netplay.md#接入验证)复核跨作行为与独立导出。

### 戊 | 这次实际交付哪些文件

1. 在 `launcher/` 运行 `node scripts/list-product-games.mjs --downloadable`。让[制作](../launcher/scripts/package-offline-game.mjs)和[验包](../launcher/scripts/verify-offline-game-package.mjs)共用产品资格。用现有离线样本的七字节 `content` 验 th06、th075、thsss，另验压缩。错作品、缺件、等长篡改、th99、th07mp 和仅导入目标都要拒绝。
2. 接到 [自托管制作](../launcher/host/lib/site-builder.mjs)和[验收](../launcher/scripts/inspect-host.mjs)。选 th06、th075、th128 时保住三作入口，只产出前两份 ZIP。用独立工具包验缺依赖、第二作失败、最终替换失败与重试。失败后旧包仍可读。
3. 贯通选源、真实编译依赖、生成物、站点和分端发行。核改公共头、署名、翻译或帮助时哪些必须重建。比较冷建和增量。核预编译、托管输入、thsss 脚本、th075 同屏和离线升级。验证游戏检查只返回本次实际运行的结果。丁接检查，甲核装载，乙核原生包。

### 己 | 同一局只能推进一次

1. 从 [th03 对战](../ports/th03/web/) 的锁步、回滚和确认驱动开始。每席独立保存射击状态。场景 9，输入 `[516,104]` 应传给核心 `[36,40,36,2]`。二席不蓄力时末项为 0。旁观直接用已换算的四个值。保住普通入口的依赖边界。核 `node ports/th03/scripts/build-eagler.mjs --print-inputs` 和实际包。
2. 用准时和迟到的同一段输入比对纠正后的核心、脚本状态、录像和观战。覆盖 PC-98 的启动、存档、设备恢复和退出。把影响下一步的网页状态带到原生。与乙核设备恢复不额外走步。
3. 先接丁交来的 th06、th07，再接另一类核心。在 [联机公共模块](../common/core/netplay/) 统一等待、预测、恢复和副作用提交，核生成的传输输入。各组接自己的作品。汇合后逐一验证 19 个多人目标。共同主控接齐才撤其余控制路径。

## 哪些能并行，哪些必须等

| 阶段 | 可以先做 | 切换入口前必须看到 |
| --- | --- | --- |
| 00、01、02、06C1 | 各组复现首笔。留真实入口、输入和旧证据。先验选源，再改生成和构建 | 选错源码、漏跑或零用例能失败。th09、th11 改头文件后加载新程序。能查清输入来自哪里 |
| 08、03、03X、06C2、06C3 | 按作整理，逐个查模式。并行核时钟、异构恢复和包的真实身份 | 选源通过才换目录。th09 先验重建，th13 先验拾取。构建、发行选择、实际装载逐层相符 |
| 04、05、06W、06A、09 | 已有入口先验设备和窗口。普通版先走。不同能力各自迁移 | 先证明单人隔离、宿主时钟和本端装卸。多人再验共同主控。触控等布局可用，房间控件等发言和还键可用 |
| 07 | 交接通过后分别验传输、重连、观众和结果 | 对端实际收到，退出能再开，失联不会误判退场。各作隔离和依赖的公共能力通过后再合验多人 |
| 09e、10 | 检查首轮清理后有无回填。单人可以先完成 | 所有实际入口都有证据，游戏测试退出作品目录，旧实现与写回工具已退出，四项维护演练通过 |

## 接收方用什么证明交接正确

| 共同结果 | 怎样验 |
| --- | --- |
| 甲、丙交接比赛 | 在同一房号、同一开局序号下开两场不同比赛。迟到的收据只能交给第一场。同一场重试不重复入账。[录像归属](design/netplay.md#对战与评分) |
| 丁、己交接推进 | 让输入迟到并跨越退关。实际执行结果没有纠正时，外部结果不能先确认。[确认边界](design/netplay.md#回滚与确认) |
| 丁与接入作品交接合作玩法 | 第五下换人，互换两名同命队友的远近，比较双方当步的命数。[送命规则](design/netplay.md#合作送命) |
| 乙、戊交接原生程序 | 只有 Windows 程序、没有 Android 库时，桌面仍能发现正确程序。缺多人包不能回退到普通版 |
| 丙交接云档结果 | 预览前核对玩家同意发出的内容。故意让首次写入和回滚都失败，必须能辨认原档是否恢复 |

## 共同改到一处时

- 戊接构建、产品选择和分发。丁接检查发现、必跑范围、来源证明和文档索引。作品组负责真实构建输入、单人隔离和本作行为样本，公共行为的判据由对应模块组接回。工作流同一处改动交戊合入，丁核漏选。
- 甲接 `browser-session.ts` 的生命周期、网页导航和共用装卸。乙负责偏好和设备，丙负责文件内容、用户身份与收据。戊处理站点文件和离线缓存。页面晚到的结果不得改写新局。
- 房间与本局身份归甲，传输归丁，推进归己，结果归丙。丁交前两作的单人隔离，己用这两作接主控。乙交公共时钟，甲用 th10 真实入口复验。能用当前调用复现的问题先交独立改动。
- 跨作推广前先由丁核对全仓游戏测试，作品组移出[游戏内测试](design/runtime.md#测试归属)和专用接线。保留能发现真实错误的行为样本。移除无效断言后，缺少的覆盖不能算作已验。

## 交回和完成

按[复验与汇报方法](design/acceptance.md#怎么交给下一组)交基线、提交、使用者、改前改后结果、反例、未验范围与退路。公共接口只在一处接回，其他组交调用增量。需要改变玩法、交互或越界修改时按 [Agent 协作](../AGENTS.md) 提出，继续做独立部分。任何一组换人都交最后的提交、未推差异、下一步命令和缺口。

逐端按[成品验收](design/acceptance.md#一格怎么验)交付。多人补[联机故障和组合](design/acceptance.md#联机有哪些反例)。最后做[四项维护演练](design/acceptance.md#四项维护演练)。丙复核文件和外部效果，甲核全表。
