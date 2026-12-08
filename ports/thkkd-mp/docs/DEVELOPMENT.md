# 海恵堂多人开发

多人源码位于 `ports/thkkd-mp`，单机源码位于 `ports/thkkd`。两目录从 r9 建立同步基线，产品、构建和存储独立，玩家导入的原版素材共用。规则见 [MULTIPLAYER_RULES.md](MULTIPLAYER_RULES.md)，同步来源见[登记](../../../docs/migration/thkkd-multiplayer-local.md)。

## 工具与构建

使用 Node.js 24、Bun 1.4.4、Python 3.14 和 Emscripten 6.0.9。在仓库根目录运行：

```powershell
node ports/thkkd-mp/scripts/build-eagler.mjs
powershell -ExecutionPolicy Bypass -File ports/thkkd-mp/scripts/build-site.ps1
```

本地站点默认连接 `ws://127.0.0.1:8175/` 的 Relay，组装时可用 `-RelayUrl` 指定本轮专用服务地址。AI 测试构建使用 `node ports/thkkd-mp/scripts/build-eagler.mjs --ai-probe`，输出独立 `ai-probe.mjs/wasm`；正式 Runtime 保持原多人入口。

站点同时组装 `ports/thkkd/runtime` 的单机程序和 `ports/thkkd-mp/runtime` 的多人程序。`-SkipCompile` 复用编译产物前核对 C++ 输入、编译参数、工具链和产物哈希；输入变化时先重新编译。`rules.json` 在构建前生成 `src/multiplayer/Rules.generated.hpp` 与 `web/multiplayer-rules.mjs`，两侧登记相同的规则身份。公共联机实现作为编译输入保存哈希。

## 核心实施

`CooperativeState.hpp` 持有逐席位玩家、子机、射击和 Bomb 存储，集中实现共享资源、道具归属、奖励、救援、送 Power、伤害系数与团灭等待。道具结算调用原生 `update_item_pickup`，按实际收取机体计算增量，统一发放团队奖励。

`World.hpp` 已把玩家更新、命中、碰撞、拾取和道具移动接入同一世界。世界中的敌人、弹幕和关卡按一次逻辑帧推进，逐席位阶段只负责各自玩家对象；席位切换必须通过原地址映射同步字段别名，进入关卡脚本与剧情前恢复房主角色。帧结束后，全部席位与世界状态交给确认输入、回滚、录像和旁观层。

`MultiplayerSimulation` 组合原生完整快照与平台快照，保留十二帧恢复窗口。`ConfirmedEffects` 为音频、视频和原生文件写入保存逐帧队列，确认后提交，重演时替换预测事件。音效状态使用原始 WAV 时长和逻辑帧计时。`Network.cpp` 接入公共 `BrowserPeerTransport`、`SessionChannel`、`RollbackCore` 与纯延迟开局测量；`NetworkSession` 负责一次采样、恢复重演、核对确认输入以及驱动模拟。

## 局末收尾与原生保存

联机局末统一为三种终局：正常结局（场景 101／102）、EX 终局（阶段 25 的第 511 帧回到标题）和团灭（`World::finish` 在团灭等待满 180 帧后把 `a78e2c` 置为结束菜单）。`NetworkSession` 在 `simulate` 中记录终局帧，此后不再采样新对局输入，只维护已记录帧的输入确认。本地确认终局帧后调用 `thkkd_net_finish` 进入收尾 fence，再调用 `thkkd_mp_finish_local` 关闭虚拟输入并进入本地结局或团灭菜单；各端的结局、片尾和后续操作互不依赖。

终局确认阶段有玩家退出时，`NetworkSession::finishTruncated` 用最后一个已确认帧完成本地收尾，已断开的录像按确认前缀截断，结局与保存仍在本机完成。终局确认前的普通断线继续按失败退场并保存已确认前缀，两者分别处理。收尾 fence 只要求终局输入确认，不要求其他玩家在退出前保持在线。

联机保存复用单机版原生 `MenuReplay`：`thkkd_mp_finish_local` 在初始摘要计算之后晚绑定 Replay 状态并初始化同一套 UI 文字，`return_menu_title` 依据 `MenuTitleReturnContext::multiplayer_save` 进入保存询问。提问、列表、命名三步的状态仍是 `b41215` 的 3 → 1 → 2；保存动作改由 `MultiplayerReplayUi` 平台服务处理，不再写单机版 Replay footer。

`WebHost` 实现 `MultiplayerReplayUi`，通过有限的 EM_JS 调用读取网页层准备的列表行与保存状态。列表来自 `/savesthkkd-multiplayer/replay/*.thkkdmpr`，按文件修改时间倒序取最近 13 份；每行显示人数、名称、各席位机体与武器、难度、输入帧数和结束状态。头部解析使用网页侧同步读取函数，版本不是当前联机版本（`0.14`）、长度不符或头部损坏的文件显示为不可用行，不能被选择保存。选择已有行覆盖该文件；选择空行时用原生输入的名称生成 `replay/mp-<名称>.thkkdmpr`，重名时追加序号。

保存时网页层以当前 `MultiplayerRecording` 调用 `encode` 生成当前版本（`0.14`）字节并同步 IndexedDB。结局和 EX 结束写 `ending: complete`，团灭写 `ending: stopped`，截断前缀写 `ending: disconnected`；新增可选的 `result` 字段区分 `ending`、`extra-clear` 和 `gameover`，旧文件缺少该字段时按 `ending` 与难度显示。保存等待期间原生界面显示进度并逐帧轮询结果；失败时保留当前界面并显示错误，不创建空文件。

## 对局中玩家断开

正常推进时一名玩家关闭页面或退出，共享 `BrowserPeerTransport` 保留当前世界并标记 `disconnected`。`shell.mjs` 不再以 `exit failure` 立即返回房间：它取消逻辑与呈现循环、暂停音频并清空输入，页面停留在最后一帧；这条路径不写任何录像文件。产品登记把 `__thkkdPeerTransport` 交给启动器，启动器据此显示既有的联机连接窗口（“联机连接已断开”“本局已暂停，请返回房间重新开始”和“返回房间”按钮），玩家确认后才关闭 Runtime 回到房间。

这个处理与 TH07／TH08／TH10 一致：断线只冻结已开始的对局并交给启动器连接界面，不自动生成录像；录像仍只在正常终局的原生保存询问中写入。终局已经确认后，同伴退出属于正常收场；`completeMultiplayer` 清空 `__thkkdPeerTransport`（保留底层 `__eaglerPeerTransport` 完成收尾退场），避免连接窗口覆盖结局、片尾或原生保存。

验收脚本 `network-disconnect-browser.mjs` 检查两种通道下断线画面冻结、不自动生成录像、连接视图字段和旁观中断；`launcher-room-browser.mjs --spectator --disconnect` 检查启动器连接窗口的标题、暂停画面、返回房间按钮和不出现错误 Toast。

入房、刷新、版本校验、推把投票与资源重载全部沿用公共房间流程，不在公共启动器或中继中添加海恵堂专属特判：房间链接按加入处理，原席位由 Relay 快照恢复；失去席位后，在大厅选择空位，在已运行房间申请旁观。旁观初始化直接校验开局 checkpoint 携带的权威机体配置与契约哈希（与 TH08 一致），不受大厅空席影响。资源导入与重试接续当前局次已经获准的旁观启动。暂停菜单的重新开始与 R 键接入公共 `Netplay::RequestRoomRestart()`，托管房间内统一走推把投票而非局内本地重开；暂停切换由 `room-pause-vote.ts` 的串行脉冲队列下发，避免快速切换丢边沿。

Runtime 按 TH08 的就绪、标题初始化、键盘映射隔离与预览确认顺序接入。启动时固定读取当前目录代次或 `manifest.json` 的版本身份；输入类命令绕过异步队列直通，启用启动器键盘映射时原生键盘事件不再回落注入，旁观与预览期间屏蔽玩家输入。`prepare-room` 与 `return-room` 复用同一个标题入口，断线或旁观异常时冻结局内循环并上报状态，保留 iframe 以支持返回房间与推把重开。`pagehide`／`pageshow` 与 TH08 一样只清理输入、同步存档并挂起／恢复音频，网络与逻辑循环由当前局次持有，关闭会话统一由返回房间或退出处理。联机首帧以开局验证完成、世界已经推进且实际绘图呈现为准，清屏不计入开局确认；首帧前的连接失败立即通过标准 `error` 事件结束启动等待。

`launcher-room-browser.mjs --recovery --site=<站点> --relay-port=0` 覆盖资源恢复、席位恢复和失去席位后的旁观；增加 `--player-only --offline-ms=500` 选择短离线。测试站点清单指向本次临时 Relay。当前接入及编译记录见[房间集成](../../../archive/thkkd-multiplayer-room-integration-20261207/README.md)，mpr24 的历史测试见[房间恢复验收](../../../archive/thkkd-multiplayer-recovery-20261207/README.md)。

## 验收入口

```powershell
node ports/thkkd-mp/tests/multiplayer-core.mjs
node --test ports/thkkd-mp/tests/confirmed-effects.test.mjs
node --test ports/thkkd-mp/tests/room-options.test.mjs
node ports/thkkd-mp/tests/rollback-browser.mjs
node ports/thkkd-mp/tests/multiplayer-lifecycle-browser.mjs
node ports/thkkd-mp/scripts/build-eagler.mjs --multiplayer-probe
node ports/thkkd-mp/tests/multiplayer-boundary-browser.mjs
node ports/thkkd-mp/tests/network-browser.mjs
node ports/thkkd-mp/tests/network-admission-browser.mjs
node ports/thkkd-mp/tests/multiplayer-replay-browser.mjs
node ports/thkkd-mp/tests/room-launch-browser.mjs
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs --endings
node ports/thkkd-mp/tests/multiplayer-gameover-browser.mjs
node ports/thkkd-mp/tests/cooperation-browser.mjs
node ports/thkkd-mp/tests/multiplayer-presentation-browser.mjs
node ports/thkkd-mp/tests/launcher-room-browser.mjs --spectator
node ports/thkkd-mp/tests/launcher-room-browser.mjs --three --delay --relay
powershell -ExecutionPolicy Bypass -File ports/thkkd-mp/scripts/build-site.ps1 -SkipCompile -Output ports/thkkd-mp/build/site-replay-version -RelayUrl ws://127.0.0.1:18175/
node ports/thkkd-mp/tests/launcher-replay-browser.mjs
node ports/thkkd-mp/tests/singleplayer-regression.mjs
node ports/thkkd-mp/tests/spectator-browser.mjs
node ports/thkkd-mp/tests/network-disconnect-browser.mjs
node ports/thkkd-mp/tests/launcher-room-browser.mjs --spectator --disconnect
node --test services/relay/tests/test-spectator-stages.mjs
python -X utf8 -B ports/thkkd-mp/tests/test_release_source_inventory.py
node tools/ports/check.mjs --game=thkkd --variant=multiplayer
```

T15 的 `multiplayer-core.mjs` 运行 343 条资源、原生拾取、碰撞、五面泡泡／间幕对话多席位边界和合作手势断言，包含定向赠送与满池边界；`multiplayer-world-browser.mjs` 验证两／三人九机体、世界单次推进、绘制身份、1800 帧三人战斗和实时输入隔离。生命周期脚本检查各席位暂停、按键边沿与重开，边界脚本构造五次关卡衔接并检查写档、资源切换和幽灵复活。

T16 的恢复脚本比较完整原生字节与平台逻辑状态，并检查预测上限、重复开局、确认后提交及本机显示独立性。网络脚本启动临时本地 Relay，为每名玩家创建隔离浏览器数据，覆盖两／三人、WebRTC／显式 WebSocket 回退、回滚／实测纯延迟。RTC 输入通道注入延迟、乱序和丢包，WebSocket 路径使用 Relay 的延迟、抖动与丢包配置。完成尾帧后继续维护输入确认，直到各端完成。T17 多人 Replay、T18 旁观、T19 AI 自然通关分别登记，现有六份单机长录像使用单机目录的 `replay-completion-browser.mjs`，每轮正式验收实际完整播放。

AI 源码固定在 `tests/vendor/avoidance-ai`，保留上游 MIT 许可与文件哈希。正式编译入口扫描 `src` 和测试宿主所需头文件，AI 仅在测试专用构建中链接。

测试席位使用各自的规划器参数：1P／2P／3P 的安全余量为 0.45／0.75／1.1，危险权重为 10／12／14，拾取权重为 3／2.6／4，攻击权重为 0.28／0.22／0.18。双人以目标横坐标两侧 44 像素、纵坐标 350／392 为站位偏好；三人横向间隔 64 像素、纵坐标 340／370／400。站位是路径代价的一部分，碰撞预测仍决定可行路线；安全圆引导阶段关闭站位偏好，沿用真实安全区域。参数不调用游戏 RNG、不改写世界状态，按帧缓存仍保存实际普通按键。

`ai-adapter-browser.mjs` 检查独立走位、只读状态和同帧缓存；`long-replay-browser.mjs --runs=目录列表 --diversity=1` 对完整录像逐帧统计每对席位的距离、16／32 像素内帧数与按键差异。统计排除开场 600 帧、对话及幽灵席位。当前样例从第零帧重新决策，四组正式文件分别覆盖双／三人 Lunatic 六面与 EX。

HUD 保留原版右侧的信息种类，团队得分与擦弹共享显示，每个席位单独显示 Player、Spell 和 Power；库存使用原版 16×16 黄／蓝星星。连续海底底图位于 `web/hud-background.png`，移除原大标题，为三组信息留出空间；标签沿用游戏字体，数值按原大小分段绘制。`multiplayer-hud-browser.mjs` 验证原星星、各席位库存及 Power、标签间距、最大库存和绘制只读；`multiplayer-presentation-browser.mjs` 验证 60～360 Hz 下的额外呈现。

视频转码接收普通版 `21c9eac7`，启动器共用 `launcher/third_party/thkkd-video` 的专用 FFmpeg 内核。多人 Runtime 同步 LGPL／libvpx 许可证与来源清单，构建和交付不再携带旧通用内核；组件与完整四视频对照见[专用内核验收](../../../archive/thkkd-video-core-20261127/README.md)。

T01 的 `singleplayer-regression.mjs` 可透传 `--unlimited-presentation=1 --case-timeout=3600000`，解除专用后台浏览器的呈现限频并延长单份等待时间。游戏仍逐输入执行 60 Hz 逻辑；报告记录这些参数，连续性、输入计数、末帧、结束与停止检查保持完整。

局末边界测试使用 `--multiplayer-probe` 构造六面和 EX 的原生结束前两帧，检查确认交接、各端独立推进、EX 结束直接进入保存询问、通关结局翻页与片尾后的原生保存，以及列表为空时按名称生成新文件。`--endings` 依次验证三个角色的结局画面与取消路径。`multiplayer-gameover-browser.mjs` 通过诊断入口触发 180 帧团灭，检查 `terminal.kind='gameover'`、原生团灭菜单、列表信息、覆盖已有文件，并在另一名玩家退出后完成保存。两者都检查保存文件版本为 `0.14`、结束状态正确、当前 Runtime 能重新打开。终局确认阶段的截断路径在终局测试中单独覆盖；网络断线测试继续覆盖终局前的失败退场与确认前缀保存。自然通关另由 T19 实际输入驱动完成。

旁观使用公共 `SpectatorStagePublisher`、`SpectatorStagePlayback` 和时间轴桥接。开局标量头配合全程确认输入重建状态，关卡与 Boss 事件作为定位标记。接收历史与播放游标独立，断线重入保留暂停位置；永久断线封闭本地连续前缀并记录中断状态。T18 覆盖两／三人、两种时序与两种玩家通道，比较玩家、旁观保存文件及独立重播的原字节和同帧状态。

海恵堂的通道策略启用 `retryEarlyReady`，在 READY 早于 HELLO 时等待匹配握手与准备包重传，开局契约仍先核对。公共 `session-channel-test.cpp` 同时验证默认拒绝行为和本作启用的重传路径。批量浏览器测试使用专用 Relay 容量配置，保留生产默认限额。

EX Boss 的 Bomb 无敌判断使用 `multiplayer::any_bombing`；暂停、EX 与版本准备的改动及编译范围见[接入记录](../../../archive/thkkd-multiplayer-pause-ex-version-20261207/README.md)。多人录像使用 `.thkkdmpr`，保存联机玩法版本、人数、全部机体、房主、随机种子、初始资源和连续确认输入，并为完整文件附 SHA-256 校验；录像不再保存构建号，播放只接受相同联机版本。当前联机玩法版本为 `0.14`，仅在联机版游戏逻辑、机制或数值变化时递增，界面、渲染、启动器和纯构建变化不递增。局末新增的可选 `result` 字段只补充结局状态，不改变输入编码和播放语义。播放复用 `MultiplayerSimulation`，只读回放保留游戏内的数值结果；通关文件的外部写入关闭。网页 `playback` 命令沿用公共播放器的暂停、速度、定位、结束和文件重命名接口。

T19 的 `playability-browser.mjs` 通过 `--count=2|3 --difficulty=3|4` 运行四组自然通关，参数 `--prefix` 从第零帧连续执行已经确认的输入，然后每个新输入帧生成一次普通按键。`--segment=true --limit=6000` 用于独立记录 Easy、Hard、Lunatic 的短段；完整通关样例与短段分别计数。`long-replay-browser.mjs --runs=结果目录列表` 在正式 Runtime 重播自然通关，核对末帧、连续性、只读行为及定位状态。

`cooperation-browser.mjs` 通过诊断入口准备死亡和库存边界，随后执行正式世界帧，覆盖救援、送 Power、团队 Bomb 保护、挑战重生、团灭等待和决死窗口。`multiplayer-presentation-browser.mjs` 验证两三人模拟 60～360 Hz 的 24 组呈现配置；每逻辑帧比较额外呈现前后的完整状态与绘图快照。

正式页面的 `launcher-replay-browser.mjs` 使用多选文件选择器，检查导入、完整播放、暂停、速度、定位、下载、重命名、删除确认和刷新后重新播放。默认样例来自 `ai-adapter-browser.mjs` 的 `adapter.thkkdmpr` 与 `playability-browser.mjs --segment=true --limit=6000` 的 `player-0.thkkdmpr`；每次递增联机版本都必须用当前版本重新生成这两份样例，并断言样例头部版本等于当前联机版本。当前阶段实测见[旁观与自然通关验收](../../../archive/thkkd-multiplayer-playability-20261127/README.md)。

## 坐标输入与本地交付

`InputFrame.hpp` 与 `multiplayer-input.mjs` 定义按键和坐标的公共布局，`World` 保存每席位的 `DirectTouchState`。`multiplayer-touch-browser.mjs` 使用正式 Runtime 触控命令验证移动、首帧限速、取消、录像与定位；`multiplayer-touch-boundary-browser.mjs` 验证九机体高速／低速、限速与无限速下四面贴墙零死区与斜滑、复活后原触点续移、暂停和重开。网络、恢复和旁观脚本的 `--analog=1` 覆盖混合按键／坐标流。

诊断入口包含正式 `Main.cpp`；编译对象的缓存身份包含直接引用的 C++ 源文件，正式入口更新后会重新编译对应诊断对象。

`release-web.py` 同时生成源码 ZIP 和带 Node.js、固定版本 ws、Relay 的本地程序 ZIP。`--replay=路径` 可重复指定当前 Runtime 生成的多人录像；脚本核对联机版本和完整文件校验。包内使用 `local-launch.mjs` 管理网站与 Relay，实际运行参数见[本地运行](LOCAL_RUN.md)。`local-delivery.mjs --package=目录` 检查包内启动、Relay 房间、HTTP Runtime 身份、重复启动、远程 Relay、端口冲突与退出清理。

`long-spectator-browser.mjs --recording=当前多人录像 --join=帧号` 从第零帧通过真实RTC消费完整普通输入，在跨关之后加入观众。观众定位与暂停时玩家继续推进，最后比较完整尾帧和保存字节；正式时间轴控件由独立的Launcher测试覆盖。

核心数值的逐位探针位于 `ports/thkkd/tests/support/numeric_probe.cpp`，二进制协议与原程序、Windows、WASM、Android 对照身份见[数值验收](../../../archive/thkkd-numeric-20261207/README.md)。
