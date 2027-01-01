# 妖精大战争 · Web 多人联机

[适配检查](ADAPTATION.md)

多人模式以独立的合作 Runtime 与作者 Launcher 的联机大厅对接。双人、三人共享同一个原生战场，机体、干劲、Z 蓄力和完美冻结各自独立。四档主线、A/B/C 路线和 Extra 使用原作关卡；Extra 无需单机解锁。房主选择后续路线，挑战模式独立设置。多人入口不加载 thprac。

主站开启「测试版功能」后，可在「多人游戏」的原作列表选择《妖精大战争》。单机和联机共用本机导入的资源，联机大厅通过站点配置的公共 Relay 创建房间、邀请玩家和接入观众。

移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPL-3.0-or-later](LICENSE)。原作程序、素材和第三方代码各自适用原有条款。

## 房间与游戏规则

- Boss 每段开始时按可操作人数确定实际血量：一人 ×1.0、双人 ×1.5、三人 ×2.0。只增加原阶段阈值以上的生命预算，不改变原版阶段条件、时限或现有受伤系数；中途有人变幽灵不重算本段血量。普通敌人、冻结奖励和单人规则保持原样。
- 「高刷新率」是每个浏览器自己的游戏设置；开启时插值，关闭时锁 60。网络输入、战斗与录像仍走同一套 60 Hz 逻辑。
- 手柄 Start、方向、确认与取消进入原版暂停和团灭菜单。触控使用 ESC、摇杆／按键，或上下划选择、单击确认、双指返回；保留快速划动在联机采样前松手时的战斗输入。
- 支持推把投票的房间里，玩家在暂停或团灭菜单选择「从头开始」或按 R 即可发起投票。全员同意后由房间统一开局，观战者跟随。拒绝或超时后仍可操作原菜单。

- **冻结干劲**默认 ×1.0，按单机原版的实际冰伤结算；可选 ×2.5、×2.0、×0.75、×0.5。实际单次冻结面积达到 5% 时，施放者与每位队友各获得同一份倍率后的奖励；不足 5% 时只有施放者获得。普通命中与冰星另计。累计冻结面积与冻结技能奖励仍使用既有 2P ×0.8、3P ×0.75 系数。
- 原版标题、对话、关卡提示、暂停、全队团灭、结局与录像界面接入同一合作流程。录像、冰伤倍率和染色保持本局设定。房间的独立观战者可以补齐已确认输入后观看，也能独立暂停、回到直播和保存录像，不控制玩家。
- 对局和观战保留同一局的 216000 个已确认帧，相当于 60 FPS 下 60 分钟的游戏时间。计时随战场推进，到达上限后各端结算并保留完整录像。中途加入的观战者可以先看到已确认的画面，再补算到直播位置。
- 机体耗尽干劲后为半透明幽灵，仍获得共享奖励、不受攻击，也不因干劲增长自动复活。下关或队友送命复活。高速停火靠近队友短按 Shift 五次送 100% 干劲、短点 Z 五次送 100% 完美冻结。
- 每人最多存 200% 完美冻结。按 X 施放扣除施放者 100%，技能期间全队存活角色无敌。同一帧按座位顺序接受第一个满足条件的施放。显示最终冻结百分比和奖励分数后，下一帧可重新按 X。结算期间的按键无效。同期普通冻结照常计分，提示排在完美冻结之后。
- 房间启用回滚时，对局从第一个到期帧起允许预测，最多预测两帧。联机音效、观战和录像使用已确认的输入。
- 随机染色为可选房间规则。P1 原色，P2/P3 在本局固定且配色互异。六套 `CRP1` 记录只含用户绘制的差异像素；运行时对各端本地导入的机体贴图应用编辑。完整原版纹理、游戏数据、音乐、录像和个人档案不入库。

## 修改多人 C++ 源码

在仓库根目录使用 Node.js 24、Git 和支持 C++20 的编译器。测试默认用 `g++`，也可用 `CXX` 指定编译器。

1. 运行 `npm run mp -- edit th128`。打开命令打印的仓库外 `src` 目录，直接改里面的 C++。再次运行会保留未保存的编辑。
2. 运行 `npm run mp -- test th128`。工具用当前编辑运行随机数、移动、掉落、冻结、受击和 Boss 血量用例，并检查其余编译单元。关卡和观战验收见下方测试入口。
3. 运行 `npm run mp -- save th128`。工具只更新 [多人补丁](native/world-coop.patch)，在新目录重新应用，再逐文件核对内容。用 `git diff -- ports/th128-mp/native` 审查提交范围。

新增多人专属逻辑直接写在仓库的 [native](native/) 目录。编辑器的头文件搜索路径用展开的 `src` 和仓库的 `ports/th128-mp/native`。两种构建共用 [源码展开过程](tools/coop-source.mjs)。新文件、少文件和未参加编译的单人实现都会在保存前报错。

单人更新后，用 `node tools/ports/sync.mjs review th128 --watch core` [审查已提交的变化](../../docs/adaptation/port-sync.md#审查这次改动)，再重写受影响的多人差异。若展开产生 `.rej`，对应源码保留新单人内容和能应用的多人改动。逐项核对拒绝的差异，处理后移除对应的 `.rej`，再测试并保存。

编辑期间有同事更新了单人源码或多人补丁，工具会停下并保留你的编辑。给三个命令都加上 `--work ../th128-retry`，在新目录重新展开，只迁入你要改的多人逻辑。整份复制上次编辑的源码会把旧规则带回补丁。

## 在本机复测

此审阅入口需显式配置；不启用现有公共大厅，不改作者服务器环境。不同浏览器配置分别导入同一份本地资源包后，在作者页面入座、准备、开局。可再用一个配置中途加入观战。单机保留自己的程序和保存区。

1. 按 [单机开发说明](../th128/docs/DEVELOPMENT.md) 配置 Node 与 Emscripten 4.0.22。正常构建 `ports/th128/tools/build-runtime.mjs`，用 `ports/th128/tools/package-launcher-runtime.mjs --assets=<核心站点目录> --output=<normal>` 得到标准程序目录。不把 DAT／OGG 放进程序目录。
2. 从仓库根目录运行 · `node ports/th128-mp/tools/build-coop-core.mjs <native输出目录>`、`node ports/th128-mp/tools/build-coop-peer.mjs <传输输出目录>`。取两条命令输出中带回执的 `dst`。以仓库 Launcher 依赖中的 `acorn` 校验打包闭包：`node ports/th128-mp/tools/package-managed-runtime.mjs --normal <normal> --transport <peer-dst> --coop <core-dst> --output <现存空目录>`。
3. 以普通版 `runtime-files.json` 的 SHA-256 及上步返回的目录、代次运行 `node ports/th128-mp/tools/project-browser-programs.mjs --normal <normal> --normal-inventory-sha256 <sha256> --multiplayer <mp目录> --multiplayer-generation <代次> --output <新投影目录>`。将投影的 `multiplayer` 传入 `node ports/th128-mp/tools/stage-coop-launcher.mjs <multiplayer> <新Launcher目录>`，从现有工作区依赖按锁文件安装后，在输出的 `launcher` 内运行 `node scripts/build-launcher.mjs --force`。
4. 运行 `node ports/th128-mp/tools/stage-coop-palette-relay.mjs --source . <新Relay目录>`，在输出的 `services/relay` 运行 `npm ci --omit=dev`。用 `node ports/th128-mp/tools/prepare-local-handoff.mjs <新Launcher目录> <新投影目录> <新Relay目录> <作者单机导入站点清单> <封面目录> <新部署目录> <HTTP端口> <Relay端口>` 生成独立本机部署。可运行输出的 `Start-Coop.cmd` 或 `node serve-local-coop.mjs local.json`，用 `Stop-Coop.cmd` 或同一命令加 `--stop` 退出本部署。

## 测试入口

- 直接从源码运行输入测试前，激活 Emscripten 4.0.22，执行 `node ports/th128/tools/build-touch.mjs`。单机和多人 Launcher 打包入口都会编译同一份原生触控模块。
- `tests/coop-world.integration.mjs`：使用本地原版资源与合作核心检查双人和三人的非八方向滑动、松手停止、回滚复演及各座位独立移动。
- `node --test ports/th128-mp/tests/*.test.mjs`：双端确认、回滚、规则、准备、观战、录像、显示、染色和 UI。
- `tests/coop-freeze-threshold.integration.mjs`、`tests/coop-perfect.integration.mjs` 和 `tests/coop-route-choice.integration.mjs`：使用本地原版数据验证五档、5% 门槛、普通与完美冻结、跨关和房主地图选择。
- `tests/coop-skill-transfer.integration.mjs` 使用独立的原生测试核心，验证双人、三人的技能上限、全队无敌、结算后解锁、迟到输入回滚和赠送。
- `tests/coop-managed-package.integration.mjs` 和 `tests/coop-launcher-browser.integration.mjs`：使用本地作者资源包验证五难度、双人／三人开局、晚入观战、录像保存与复演。测试使用独立浏览器和回环 Relay，不访问生产服务。

普通版共享代码与多人专属补丁分开：`native/world-coop.patch` 只应用于多人编辑和构建目录。同场合作的滑动与自由摇杆保留任意角度，移动速度由各座位的角色控制，方向式摇杆仍按八方向输入。纯按键录像沿用 `th128-coop-replay/1`，含连续移动的录像使用 `th128-coop-replay/2`。两者都按原有规则核对核心与资源标识。旧 `parallel-stage` 录像保留在各自协议和构建，不当作同场合作。

### 原版资源导入

在启动器同时选择本地 1.00a 的 `th128.dat` 和 `thbgm.dat`。启动器按 DAT 曲目表保留十首原始 PCM 曲目的采样和循环点，单机和多人共用同一份 Package 安装。已有 Vorbis 资源包可继续使用，重新导入 `thbgm.dat` 可换成原始曲目。站点声明 `th128LanguagePacks` 时，单机启动取所选日文、简中或英文语言包，多人启动取专用合作语言包。启动器校验各分片和完整语言 ZIP 的 SHA-256，资源缓存在浏览器中。
