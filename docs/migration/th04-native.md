# TH04 原生版与本机合作

## Eagler 本地房间

三端手动验收：完成下方打包后，在 `ports/th04` 执行 `node scripts/netplay-lab/serve.mjs`，打开 [演示页](http://127.0.0.1:18424/)。三个本机回环地址分别运行独立的 TH04 实例，通过 WebRTC 互连。1P 手动操作，2P 和 3P 自动移动、射击。默认各方向给数据包附加 75 至 125 ms 延迟。可在局内更换预设、选择受影响的设备、调整延迟与抖动、丢弃快速通道的数据包或暂时阻断链路。各视角上方依次显示最近一秒的确认帧率、到两位队友中较高的探测 RTT、输入排队帧数和当前确认帧。探测 RTT 包含浏览器调度开销。

配置 EMSDK 后，在 `ports/th04` 下运行 `node scripts/build-eagler.mjs --assets=<本地原版目录>`。该目录需包含自备的 `東方幻想.郷` 和 `幻想郷ED.DAT`，也可将两份文件放进本地 `resources/` 并省略参数。脚本将运行时写入 `build-eagler/`，将两份资源打包为 `content/th04.data`。未提供原版文件时只构建运行时。共享字体位于仓库根目录的 `common/fonts/`。只改房间脚本时运行 `node scripts/package-managed.mjs` 即可。

首次启动单人版时，游戏从浏览器的 `/savesth04` 读取旧版 `MIKO.CFG` 和 `GENSOU.SCR`，已有原生设置和成绩优先。旧版模拟器的 `.th04r` 录像与原生版 `.rpy` 格式不同。

在已安装依赖并构建 React 前端的 Eagler 根目录，用两个 PowerShell 窗口分别启动中继和开发站：

```powershell
$env:EAGLER_NETPLAY_RELAY_HOST='127.0.0.1'
$env:EAGLER_NETPLAY_RELAY_PORT='18415'
node services/relay/src/netplay-relay.mjs
```

```powershell
$env:EAGLER_DEVELOPMENT_GAMES='th04'
$env:EAGLER_TOUHOU_NETPLAY_RELAY='ws://127.0.0.1:18415/'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT=(Resolve-Path common/fonts/unifont.otf).Path
node launcher/scripts/serve.mjs 18414
```

从 [单机游戏库](http://127.0.0.1:18414/?game=th04) 安装并启动东方幻想乡，或从 [本机大厅](http://127.0.0.1:18414/lobby.html) 创建东方幻想乡房间，各玩家在独立浏览器会话中加入、选机、准备。每秒 56 帧。默认开启回滚，本机按键在采样当帧执行，远端方向最多延续 2 帧，射击和低速沿用最近输入。模拟最多领先确认帧 12 帧，输入不符时从最近的原生快照恢复并重算。队友贴图从上次显示的位置向修正后的位置移动。关闭回滚后按确认输入推进，起始延迟为 3 帧。每 120 帧比较已确认的游戏状态，观战端用房主确认的输入重演。浏览器联调在 `ports/th04` 运行 `uv run --with playwright python scripts/check-eagler-room.py`。

三人联机压测在仓库根目录执行 `node ports/th02/tests/turn-udp-lab.mjs 140 6 30 th04 udp`，参数依次为附加 RTT（毫秒）、每段抖动幅度（毫秒）、采样秒数、作品和路径。路径支持 `direct`、`udp`、`tcp`、`tls`、`relay`。UDP 通过本机代理给公网 TURN 数据包添加延迟；直连、TURN/TCP 和 TURN/TLS 在数据通道发送前加延迟，浏览器 ICE RTT 不含这部分；WebSocket 中继在本机转发时加延迟。各端记录确认帧率、校验帧、帧间隔和 2P 按 Bomb 到库存变化的时间。

联机决死按各席位采样时的游戏帧判定，保留原版 8 帧窗口。Bomb 在本机当帧执行，队友收到输入后按对应游戏帧重算。

在 `ports/th04` 运行 `python scripts/check-local-coop.py --deathbomb --players 3 2` 检查胡桃狙击的决死边界。三人压测前设置 `TH04_DEATHBOMB=1`，会在 2P 中弹后按 X，核对三端的生命、Bomb 和状态校验帧。

## 单机与同屏

[th04-port](https://github.com/IxinorTyan/th04-port) 的源码基点为 `aef6a48124bef3ffb903df4dd9821af82ea2a7d2`。子树连接点 `b8ba944e651eb0cad5c65fcc33125fbbcbba61af` 在 `ports/th04/native` 保留原始目录树。后续迁至 `ports/th04`，替换旧 PC-98 模拟器。来源见 [source-import.json](../../ports/th04/source-import.json)。

在 `ports/th04` 配置 EMSDK，执行 `node scripts/build-eagler.mjs`。构建完成后执行 `python scripts/play-local.py --players 3`。参数支持 1、2、3 人，默认单人。浏览器检查使用 `python scripts/check-local-coop.py`，需要 Chrome、Playwright 和 Pillow。

三进程合作：在 `ports/th04` 构建后运行 `uv run --with playwright python scripts/play-processes.py`，使用本机 Chrome。三个窗口分别运行一份游戏，默认使用各自的个人视角。1P 操作标题菜单。每个窗口都能用方向键、Z、X 和左 Shift 操作自己的角色；聚焦 1P 窗口时，也可以用下表三套键位同时操作。关闭任一窗口结束这场对局。进程使用临时浏览器配置，存档不跨次保留。

启动器通过本机管道向三个实例提交相同的逐帧输入，收齐三端的帧号、场景、状态校验值和帧时长后继续。任一端停顿时其余端等待，状态不一致时报告出错帧。使用 `uv run --with playwright python scripts/play-processes.py --check` 自动检查独立进程、混队选机、移动、暂停传输和炸弹结算。

| 玩家 | 移动 | 射击 | 炸弹 | 低速 |
| --- | --- | --- | --- | --- |
| 1P | 方向键 | Z | X | 左 Shift |
| 2P | WASD | F | G | H |
| 3P | IJKL | U | O | P |

1P 操作主菜单和暂停。多人选机时，各玩家用自己的左右键选角色、上下键切换 A/B，射击键确认，炸弹键取消确认。允许重复选机，全员确认后开局。四面 Boss 由 1P 决定：灵梦遇到魔理沙，魔理沙遇到灵梦。任一玩家均可用射击键推进剧情。运行 `python scripts/check-local-coop.py --mixed` 检查选机和对话。

灵梦和魔理沙分别按席位顺序分配原色、蓝色、绿色，A/B 共用同一套顺序。例如灵梦 A、魔理沙 A、灵梦 B 对应原色灵梦、原色魔理沙、蓝色灵梦。出局和复活保留开局配色。

玩家各自结算残机、炸弹和火力，共用分数。达到 TH04 原版分数门槛或拾取 1UP 时，全队奖命并消弹 20 帧。点道具照常计分，数量不触发奖命。存活者加一残，幽灵以一条生命、一颗炸弹和 192 帧无敌复活。正常过关进入下一面时也按此状态复活幽灵，保留各人火力，不扣队友库存。全员出局后进入续关。

幽灵不能拾取道具。Bomb 吸附期间，每件道具飞向最近的可操作玩家。炸弹道具奖励所有存活玩家。双人小 P 按接收者分别交替加 1、2，大 P 加 15；三人小 P 加 2，大 P 加 20。满火力玩家拾取大小 P 时转给火力最低的存活队友，同火力优先距道具最近者，全员满火力按原版溢出计分。Full Power 只补满拾取者。

停火并靠近队友至 48 像素以内，连续点按低速键五次（间隔不超过 24 帧）转移一条残机。救活幽灵时救援者炸弹减半。

侧栏将玩家编号、机型、残机和炸弹放在同一行，下方用 128 像素长的火力条和右侧小字 `n/128` 显示火力。点、弹、梦分别占一行。残机和炸弹使用 TH04 原版侧栏图标。Boss 战显示阶段、原生计时、血量与转阶段阈值。四面魔理沙的四颗球按两行两列固定排列，各自显示原图标、当前血量/满血和独立血条，击破后原位变暗。单人与合作分别挂载 `/savesth04` 和 `/savesth04mp`。合作对局不写入单人录像。

多人默认 2 残、3 Bomb，参数 `spares` 和 `bombs` 设置初始数量。残机和炸弹可继续累积。释放炸弹只扣除施放者的库存，存活玩家共享无敌时间。`challenge=1` 关闭炸弹、奖命和转命，改为记录各人 Miss 次数。

道中和关底 Boss 按命中时的存活人数结算伤害：一人 100%，两人 60%，三人 40%。幽灵不计入人数，救活后重新计入。魔理沙的天仪和幽香的十字同样减伤，每个目标独立累计不足 1 点的伤害。魔理沙本体先结算天仪护盾，幽香分身与本体共用血量。

自机狙按发射位置选择最近的可操作玩家，转向弹从当前弹位重选。幽灵和复活过渡中的玩家不参与索敌。二面胡桃在对话前向每位有效玩家各发一颗。运行 `python scripts/check-local-coop.py --kurumi` 检查单人、双人、三人的弹数和方向。

本地启动页使用 `?players=3&view=split` 并排查看三位玩家的个人视角；`view=1`、`view=2`、`view=3` 选择单一视角，`view=all` 使用公共视角。个人视角按与本机的距离淡化队友及其射弹。运行 `python scripts/check-local-coop.py --players 3 --elimination` 验证分屏、独立扣命及续关。

`python scripts/generate-coop-art.py <ghost-preview目录>` 从自机、幽灵 PNG 和 TH04 专用射弹图集生成 `Game/Stage/CoopArt.inc`。自机和射弹保留未换色区域的关卡调色板。
