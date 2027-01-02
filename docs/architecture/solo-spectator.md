# 单人公开旁观

支持 th13、th15、th16、th17 的普通单机运行时。th15 只发布传统模式和原生能录制的练习。没有原生录像的玩法暂不发布输入，包括 th15 完全无缺和 th13 关闭录制器的自定义练习。只提供控制台和 UI 可调用的接口。

## 控制台

本地启动器指向本机账号服务与 relay，两端使用同版本的同一作品。账号服务先执行数据库迁移 0024。沿用多人身份票据与内部服务连接配置。用已验证账号在启动器页面执行下面的命令，游客只需要观众端命令。

```js
await spectator.settings()
await spectator.configure('public', '练习一面')
```

开游戏时自动读取设置。标题界面也可以开启。默认关闭，关闭期间已经打出的内容不会因中途开启而补发。若正在录制，等下一局，状态中的 `waitingForRun` 为真。关闭立即停止本页发布，其他页面的权限由服务端复查。

```js
await spectator.configure('off')
```

观众可先查表，再打开对应的单人游戏，在标题界面加入。将示例中的房名替换为主播给出的名字。实际 UI 使用列表中的直播 ID，房名可以重复。

```js
const rooms = await spectator.list()
console.table(rooms)
const room = rooms.find(r => r.title === '练习一面')
await spectator.join(room.id)
const unsubscribe = spectator.subscribe(s => console.log(s))
spectator.pause()
spectator.seek(Math.max(0, spectator.state().position - 120))
spectator.setRate(2)
spectator.play()
spectator.goLive()
unsubscribe()
spectator.leave()
```

- `list()` 返回 `id, game, title, nickname, username?, viewers, current`。空房名回退到昵称。未开局和无录像时 `current` 为 null。只返回公开直播。
- `current` 使用本作编号。关卡 `stage` 从 1 起，难度 `difficulty` 为 0～4，机体 `character` 从 0 起。副机体、季节或动物用 `variant`。原生 `mode` 的低两位分别表示关卡练习、符卡练习。`spell` 无符卡时为 -1。`section` 和 `phase` 取实际生效的练习选择，0 表示未指定。前端按作品翻译编号。
- `state()` 包含角色 `role`、直播 ID `room`、游戏 `game`、主播最新的 `current` 和观众当前播放的 `stage`。`position` 与 `received` 以当局已经消费、已接收的原生录像输入条数计。一次游戏更新不一定消耗一条输入。
- `seek` 只接受 0 到 `received` 的整数。定位异步执行，通过订阅看进度。暂停仍然收数。倍速范围为 0.25～8，实际追赶速度受浏览器性能限制。已到结算时可以回退重播。`goLive` 追上后恢复 1 倍速。
- `buffering` 表示等待输入或下一关的关头。`finished` 表示原生回放已到结算，播放调度停止。文件可能还有结算用的尾部输入，所以 `position` 可以小于 `received`。房主仍可开下一局。
- 续关后的局面无法用这四作的原生录像重建。主播确认续关后，房间保留，`current` 清空，中继清掉当局历史。观众可以看完已收部分，下一次原生开局自动跟上。连续重开也无需重新加入。
- `leave()` 断开本次连接。持久关闭用 `configure('off')`。重连需再次查询、加入。没有正式服配置或发布动作。

## 模块图

```mermaid
flowchart LR
    launch[启动器 browser-session] -->|首帧和游戏退出| browser[solo-spectator]
    browser -->|读写设置与身份票据| api[账号服务]
    api --> db[(solo_broadcast)]
    recorder[原生录制器] -->|只读| capture[四作 ReplayStream 适配器]
    capture --> delta[公共录像增量]
    delta --> browser
    browser -->|公开后才发布| relay[netplay-relay 连接入口]
    relay --> multiplayer[原多人大厅与对战]
    relay --> solo[solo-broadcasts]
    solo -->|会话与公开状态| api
    solo --> history[当局历史与公开列表]
    viewer[观众浏览器] -->|游客查询或加入| solo
    history -->|历史和实时增量| viewer
    viewer -->|隔离的内存文件系统| replay[原生录像播放]
```

### relay

同一 WebSocket 地址以 `solo=publish|list|watch` 分流。握手与连接数、开房限额、消息限速、发送积压保护复用现有 relay。发布者用已有账号挑战取得票据，relay 经内部接口检查账号、会话、过期时间和公开开关。列表、加入和每 5 秒复查一次，查询失败时关播。公开观众不需要账号，也没有输入权限。房间 ID 每次开播重新分配，不占用多人席位。

- 新观众先收当局的连续历史，再收实时增量。转关沿用同一局，重开时丢弃旧历史，主播断线关房。服务端不保存录像文件。
- 同时最多 32 个直播，每房最多 32 名观众。每局最多 4 MiB，全服务历史最多 32 MiB，每包另计 128 字节开销。超限关闭连接，不截掉开头伪装成完整录像。不会向新观众补发已结束的对局。离线重连和回看都从本局第一段重演。
- 每包按小端写入五个 32 位整数，依次为包长、段号、首条下标、条数、段头字节数。首次发本作原生单段空录像作为段头。之后只发新增内容。每条使用录制好的三个 16 位值，保留独立 FPS 采样及作品实际记录的触控、练习工具和动物灵事件。每批最多 256 条。中继检查次序和长度，接收端用原生文件读取及事件约束再检查。
- `GET/POST /api/v1/me/solo-broadcast` 读写账号开关和最多 48 字的房名。`POST /api/internal/solo/status` 只对现有内部服务开放，登录票据沿用 `/api/v1/me/room-nickname`。不返回账号 ID、会话 ID 给游客。

### 各作的接入点

| 位置 | 负责的行为 |
| --- | --- |
| `common/include/eagler/replay/Stream.hpp` | 判断录制是否换局，跟踪段号和已传下标，区分等待、前进与结算 |
| `common/include/eagler/replay/Delta.hpp` | 将新增输入、帧率、按帧记录的事件分批写出和追加 |
| `common/include/eagler/replay/Packed.hpp` | th15 和 th17 的连续字节布局、触控、段头读写和原生文件入口 |
| `ports/thxx/web/cpp/sdl/ReplayStream.inc` | 从本作录制器定位段头、事件、原生播放游标和切关条件。作为同一编译单元的一部分访问 SDL 宿主 |
| `ports/thxx/web/sdl-runtime/shell.mjs` | 向同源启动器提供已有模块、画布和加载器地址 |
| `common/browser/solo-spectator.mjs` | 发布、查询、播放调度、控制台接口及状态通知 |

### 换面和重开

浏览器每 150 毫秒轮询一次。公共读取器先找上次传到的段，读完它的新内容，再读后面的段。原生局数、该段关头已有的种子或长度回退都可以识别重开。这样新局在两次轮询之间超过旧游标也能被识别。种子仅作本机比较，不向游戏回写。若作品不增加局数、复用了同一种子、没有观察到退出或长度回退，单靠这三个量无法辨别两局。

| 作品 | 观众端等关头的位置 | 原生入口 |
| --- | --- | --- |
| th13 | `stage_transition_loading` | SDL 从内存中的 ReplayStage 取段 |
| th15 | `pending_load` 进入换面 | `start_replay`，沿用原生延迟加载 |
| th16 | `scene_request` 或 `supervisor.requested` 请求 NextStage | 标题资源已加载，按 `PracticeFromTitle` 顺序选段、结束标题、进入游戏，避免重复加载启动资源 |
| th17 | 出关帧内 `flow.pending` 请求 NextStage、调用 `advance_flow()` 之前 | 有关头照常切换。缺关头时 SDL 允许停在指定场景切换前，到包后只执行待处理的切换，出关帧不重跑 |

th17 的 SDL `ApplicationState::step` 为此多了可选参数 `stop_before`，默认未指定。普通单人和多人调用保持原顺序，只有观众适配器传入待停场景。四作的关卡脚本、录像编解码、计分和随机数实现均不依赖直播。

### 复用边界

[多人流式旁观](spectator-replay.md)和 `services/relay/src/spectator-stages.mjs` 依赖多人席位、已确认的多方输入与开局授权。`common/contracts/spectator-replay.mjs` 传的是已知长度的文件。`common/browser/local-replay.mjs` 管理已打开的本地文件。单人直播所需的持续增长、空读等待、观众独立游戏实例由公共单人模块管理。四作均直接使用同一份增量和浏览器控制代码。

新增作品先核对原生输入布局、帧率采样、事件和切关时机。th10、th11、th14 已用真实六面文件验证原生空关头和公共增量读写，均未接入公开列表。各自的 `ReplaySave.cpp` 或 `ReplayRecorder.hpp` 负责生成本作关头。th10 使用链式输入缓冲，th11 和 th14 的写入及取段接口更接近，待有实际调用方时再决定是否共享这一层。其余作品见[逐作试验范围](../../archive/solo-spectator-20270102/followup.md)。

播放器单独装入同版本的游戏模块和所需素材，不挂载玩家存档。th13 使用内存中的 ReplayStage，th16 使用原生关卡段，th15、th17 在观众的临时 MEMFS 中按原生菜单方式载入开头，后续追加至已解析的末段。旧段读完前可以准备好下一段。播放时使用中性外部输入。倒退时重建独立实例，离开时销毁并恢复本地游戏。无额外随机数同步、存档注入或游戏规则修正。

关闭状态下，启动器在首帧向账号服务读取一次开关，不开发布连接、不启动取数定时器、不调用原生增量导出、不创建观众实例。原录制器照常负责本地存录像。构建产物增加了导出和代码体积。[首轮双浏览器验证](../../archive/solo-spectator-20270102/README.md)覆盖开发构建和同输入对照。[复验](../../archive/solo-spectator-20270102/followup.md)覆盖四作启动器打包入口、关闭时连续重开、六面录像和断线重进。
