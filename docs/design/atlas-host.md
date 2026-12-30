# 启动、设备与一局的运行

先看 A 的两种调用。沿 F 找启动失败，再按 G、J、K、L、M 逐项核对设备交出的结果。

[六组必读](../migration.md#各组必读) | [验收与进度](acceptance.md) | [按图查研究依据](../../archive/architecture-20261230/README.md)

[A 宿主怎样调用游戏](atlas-host.md#a-宿主怎样调用游戏)、[F 启动失败与恢复](atlas-host.md#f-启动失败与恢复)、[G 普通时钟和游戏步](atlas-host.md#g-普通时钟和游戏步)、[J 输入、触控与焦点](atlas-host.md#j-输入触控与焦点)、[K 步内绘制与呈现](atlas-host.md#k-步内绘制与呈现)、[L 发声与设备供数](atlas-host.md#l-发声与设备供数)、[M 设置生效与保存](atlas-host.md#m-设置生效与保存)

## A 宿主怎样调用游戏

单人启动 th10。启动器挑程序，入口装配依赖，SDL 宿主在合适的时刻调用游戏。换成合作，只有公共联机主控能让游戏走战斗步。

```mermaid
flowchart TB
    Launch["启动器或<br/>独立入口"]
    Bind["游戏端入口<br/>页面或原生进程"]
    Files["资源服务与安装"]
    Server["房间服务"]
    Host["SDL 宿主<br/>设备与浮层"]
    Game["本作游戏核心"]
    Family["可选系列模块"]
    Engine["公共游戏引擎"]
    Play["公共联机主控"]
    Route["联机传输"]
    Desk["房间成员<br/>与操作权"]
    Launch -->|A1 启动与配置| Bind
    Bind -->|A2 首帧与退出| Launch
    Files -->|A3 已安装版本| Launch
    Bind -->|A4 交给宿主| Host
    Host -->|A5 GAME_DESC 单人整步| Game
    Game -->|A6 HOST 请求服务| Host
    Game -->|A7 按需共用| Family
    Game -->|A8 直接用| Engine
    Family -->|A9 基础操作| Engine
    Host -->|A10 设备服务| Engine
    Host -->|A11 多人运行机会| Play
    Play <-->|A12 整步与结果| Game
    Route <-->|A13 按席收发| Play
    Launch <-->|A14 大厅与席位| Server
    Server <-->|A15 成员与席位| Desk
    Bind -->|A16 装配房间| Desk
    Desk <-->|A17 本局参战资格| Play
    Desk <-->|A18 发言与操作| Host
    classDef product fill:#f2edff,stroke:#8461c5,color:#4F3386
    class Launch,Bind product
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Files,Server,Play,Desk check
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Host,Engine,Route host
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Game,Family game
```

**沿 A1 到 A6 读。** 安装决定有哪些完整版本，启动器选定其中一份。游戏端入口把平台通信接到这次实例。宿主可以连续播放两盘录像，设备不必随盘更换。本局会话只拥有这一盘的进度、输入、许可和未交付结果。[运行简图](runtime.md#谁决定什么)画的是寿命与责任，这里画的是调用方向。会话无需多包一层转发。

| 调用 | 调用者交出什么 | 接收方决定什么 |
| --- | --- | --- |
| A5 `GAME_DESC` | 作品提供初始化、完整一步、收尾及所需布局。宿主给出合法输入和运行机会 | 作品执行一步内必须完成的更新和绘制，报告完成、让出、退出或失败。宿主安排下一次机会 |
| A6 `HOST` | 作品提出切全屏、变更绑定、确认设置等请求 | 宿主核对实例，在安全时点操作窗口或设备，返回实际结果 |
| A7 至 A10 | 游戏直接用引擎操作图像、声音或文件。系列模块复用有相同语义的算法 | 作品给规则和顺序。宿主管设备寿命。引擎无需认识某作、某座或平台页面 |
| A11 至 A18 | 房间给本局参战资格，传输按席收发。宿主提供时间和操作机会 | 主控取已定输入，选择等、执行或重算。只通过 A12 推进战斗。旁观者沿 A18 可以发言 |

这两个英文名标识契约方向。C、C++、脚本的调用形式可以不同。验收时换一作，只换装配与作品能力。新作若仍要自写普通时钟、输入消费顺序或失联政策，就查公共接口缺了什么。脚本需要异步让出时，可由作品向同一主控取下一条指令并回报完成。两边各保留一份游标会使恢复时无法判断执行到了哪里。

**为什么选框架。** [PC-98 原生宿主](../../common/families/pc98/sdl/Host.cpp)已经能接多作。[th10 桌面入口](../../ports/th10/desktop/Main.cpp)虽用[公共计时函数](../../ports/th10/portable/sdl/FrameCadence.hpp)，仍自己驱动循环。[th128 合作](../../ports/th128-mp/runtime/coop-lockstep.mjs)还要从脚本恢复待处理输入。换到没有网页的设备就能暴露差别。[两作音频试接](../../archive/architecture-20261230/README.md#宿主能替游戏做什么)没有证明整套外部框架更省。沿用仓内公共模块，替换库时另核许可、撤掉的维护点和升级成本。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| A1 A3 | 甲 → 戊 | 同一作品装两代，指定旧代多人，抽走其中的资源 | 只开指定的完整组合。缺件报告给启动方，不能换代或开普通版 |
| A2 | 甲 → 乙 | 旧实例迟报首帧和退出 | 只有本次实际首帧解除等待。旧退出不关新局 |
| A4 | 甲 → 乙 | 同一入口连开两局，第二次不用网页存活的对象 | 设备可留，旧按键、声音和对局状态不留。两次都能操作 |
| A5 A6 | 乙 → 甲 | 把 th10 换为另一核心，步内请求全屏，故意让切换失败 | 核心不接设备循环。两作都只走一次，收到真实窗口结果，能继续或安全返回 |
| A7 A8 A9 | 丁 → 己 | 调换同优先级回调注册顺序，比较 th08 和 th13 的实际更新轨迹 | 保住两作各自顺序。共享算法不依赖作品目录，未选系列模块也能直接用引擎 |
| A10 | 乙 → 丙 | 设备重开，保留核心状态，重显上一步 | 资源可重建。不重复更新世界、扣减资源或发声 |
| A11 A12 | 己 → 乙 | 合作等一席，再到齐并纠正一次 | 等待不走普通步。执行次数与主控交付的一致，A5 不再多调 |
| A13 | 丁 → 己 | 三席分别迟发、重发，同一输入穿过换线 | 逐席只用一次。传输不能推进或放弃本局 |
| A14 A15 A16 | 甲 → 丁 | 旧作品邀请进入已换作房间，指定旁观，随后交还 | 以房间现状开正确作品。玩家席未被占，回大厅仍能操作 |
| A17 | 甲 → 己 | 旁观者发送战斗输入，下一局再投递旧席输入 | 两者都不能改变当前战斗。有效参战席可正常操作 |
| A18 | 丙 → 甲 | 旁观者打开面板发快捷语，再尝试投票 | 另一端实际收到一次消息。观众不能投票、结束比赛或抢占参战席 |

## F 启动失败与恢复

启动命令已经收到，玩家仍可能只看到黑屏。调用方要等本次实例的可用结果。联机还要等实际线路，纯文件操作则等文件结果。

```mermaid
flowchart TB
    Go["发起一次启动"]
    Ready["就绪与配置"]
    Open["创建本作状态"]
    First["首帧证据"]
    Route["联机路径可用"]
    Keep["交付给玩家"]
    Fail["取消或失败"]
    Stop["清理本次所得"]
    Recover["保留本局<br/>恢复显示"]
    Back["返回启动入口"]
    Go -->|F1 标明本次请求| Ready
    Ready -->|F2 绑定成功| Open
    Open -->|F3 等画面| First
    Open -->|F4 若要联机| Route
    First -->|F5 玩家可见| Keep
    Route -->|F6 满足条件| Keep
    Ready -->|F7 准备中断| Fail
    Open -->|F8 初始化失败| Fail
    Keep -->|F9 正常退出| Stop
    Fail -->|F10 已得才还| Stop
    Stop -->|F11 报告结果| Back
    Keep -->|F12 显示失效| Recover
    Recover -->|F13 从上一步复显| Keep
    Recover -->|F14 明确返回| Stop
    classDef product fill:#f2edff,stroke:#8461c5,color:#4F3386
    class Go,Keep,Back product
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Ready,Stop,Recover host
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Open,First game
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Route,Fail check
```

[浏览器会话](../../launcher/app/session/browser-session.ts)可以在同一页面先配置再开局。分别识别页面、运行实例和本次启动序号。预热期间仍能操作标题。Windows 既有独立程序也有 Flutter 拉起的子进程，Android 在同一应用的游戏进程运行。进程成功创建、结束码正常都不能推断玩家看到了第一帧。

F5 与 F6 在多人开战时要同时满足。[th12 合作只查录像](../../archive/architecture-20261230/README.md#宿主能替游戏做什么)时没有开战，不能卡在等首帧。F12 的显示失效又是另一种情况。设备可重建时先保留本局并继续收发。一步必须绘制又画不了时，停在安全处。进程已消失按 [P 的回座规则](atlas-session.md#p-失联退局与回座)处理。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| F1 F2 | 甲 → 乙 | 同页二次启动，上一轮配置晚到。另从 Flutter 与独立程序进入 | 只有本次请求绑定资源、偏好和操作权。预热不抢输入 |
| F3 F5 | 甲 → 丙 | 只发就绪信号，阻止第一次交换，再恢复。另跑只读录像查询 | 未见画面不报可玩。恢复后只报本次首帧，查询按文件结果结束 |
| F4 F6 | 甲 → 丁 | 交换首帧和线路就绪的到达顺序，另断开线路 | 两项齐备才交出战斗控制。单人不等房间，联机可取消 |
| F7 F8 | 乙 → 甲 | 分别在初始化之前、取得部分资源后取消或缺件 | 只归还本次实际取得的资源，原因可见。下次正常启动 |
| F9 F10 F11 | 乙 → 甲 | 连按退出，退出中让回调和写入完成 | 先停回调，每个所有者收尾一次。写入失败可辨认，回到正确入口 |
| F12 F13 F14 | 乙 → 丙 | Android 挂起或令上下文失效，再恢复或主动返回 | 恢复同一局面与输入进度，重建不多走一步。失败可返回，设备丢失不等于玩家放弃 |

## G 普通时钟和游戏步

把时钟停 100 毫秒，恢复后只给普通游戏一步。紧接着用相同时间再唤醒，应给零步。再过去一个正常周期才给下一步。

```mermaid
flowchart TB
    Event["宿主处理事件"]
    Due["本局会话<br/>处理本次机会"]
    Match["公共联机主控"]
    Step["本作完整一步"]
    Frame["最新可用画面"]
    Show["窗口提交"]
    Poll["设备与控制界面"]
    Back["交还给平台"]
    Event -->|G1 采设备与时间| Due
    Due -->|G2 普通到时| Step
    Due -->|G3 多人时| Match
    Match -->|G4 完整一步| Step
    Step -->|G5 报告完成| Frame
    Due -->|G6 无新一步| Frame
    Match -->|G7 等待或让出| Poll
    Frame -->|G8 呈现| Show
    Show -->|G9 处理设备| Poll
    Poll -->|G10 结束本次| Back
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Event,Due,Show,Poll,Back host
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Match check
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Step,Frame game
```

**G2 决定到没到时间。** th06、th07 的普通速度是参照。丢弃积压让玩家有反应时间。高刷下可以只呈现。限帧开关改变呈现机会，不能暗中引入第二个普通时钟。[旧 th13 和 th17](../../archive/architecture-20261230/README.md#为什么绿色测试仍会失败) 在四次回调里都走八步，分配却分别是 4、2、1、1 和 4、3、0、1。中间插入暂停就能看到分歧。只比较最后的步数会漏掉它。

**G3 决定用哪一步。** 联机等待、追赶、纠正、录像快进各有自己的进度。th05 联机每秒 56 步，半个 34 毫秒往返约 17 毫秒，按该周期向上取整为一步，套用 60 步会变两步。参战和旁观要用同一周期。一步内部的顺序由作品决定。不能为了统一外层时钟而删掉会改变下一步的绘制。

把 [th10](../../ports/th10/desktop/Main.cpp) 的到时判断和真正调用核心的地方一起查。已有[公共节拍](../../common/include/eagler/presentation/FrameCadence.hpp)只能证明计算被复用。复测 Web 时包含独立线程与页面回调两类入口。旧 th13 快进样本检查按住 Ctrl 取八帧、后段动画一次，这只说明该样本，不能用来定义其他作品。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| G1 | 乙 → 甲 | 60、120、144 Hz 各开关限帧，分别计唤醒、采样、逻辑步与呈现 | 高刷允许零步。等待结束后取这次输入，重复显示不消耗下个动作 |
| G2 | 乙 → 甲 | 普通速度从对齐的时刻停 100 毫秒，同刻再唤醒，再等一个周期 | 到期步数依次为 1、0、1。以后不补这段积压。挂起恢复也不补整个后台时段 |
| G3 G4 | 己 → 乙 | 同样停顿，再给迟到真输入。另跑纯延迟与预测耗尽 | 可等或按已定输入重算，普通单步上限不截断历史纠正 |
| G5 G6 | 己 → 丙 | 执行中途让出，再重复请求画面 | 完成才发布新状态。半步不能被后续观察者当作完整一步 |
| G7 | 己 → 乙 | 断输入时打开菜单并让声卡继续取数 | 可以选择继续等或返回，设备有服务。无新增战斗步 |
| G8 | 丙 → 乙 | 同一步要求呈现两次，再令交换失败 | 成功的显示分别计数。失败有原因且不增计数，游戏状态相同 |
| G9 G10 | 乙 → 己 | 长时间重算时插入窗口和退局事件 | 完整步之间能交回平台，处理设备与退出。本次让出后不重复采同一帧 |

## J 输入、触控与焦点

把回车改成射击，再按 Alt+Enter，先松 Alt。窗口应切全屏，角色不射击，录像不加速。只测按下的那一刻会漏掉松手时的误触。

```mermaid
flowchart TB
    Raw["键盘、手柄<br/>与触摸"]
    Owner["当前窗口和焦点"]
    Ui["SDL 局内控件"]
    Sys["全屏与快捷键"]
    Filter["未消费的输入"]
    Rule["设备分席与改键"]
    Play["本作有效动作"]
    Clear["取消与释放"]
    Pref["布局与个人设置"]
    Position["窗口尺寸<br/>与安全区"]
    Resolved["可见位置与命中"]
    Preview["启动前预览"]
    Raw -->|J1 原始变化| Owner
    Owner -->|J2 浮层可操作时| Ui
    Owner -->|J3 保留快捷键| Sys
    Sys -->|J4 扣除已用按键| Filter
    Ui -->|J5 扣除已用操作| Filter
    Filter -->|J6 剩余输入| Rule
    Rule -->|J7 本步动作| Play
    Owner -->|J8 失焦或挂起| Clear
    Clear -->|J9 清除未释放项| Filter
    Pref -->|J10 默认与覆盖| Resolved
    Position -->|J11 当前可用区域| Resolved
    Resolved -->|J12 预览| Preview
    Resolved -->|J13 触点归属| Owner
    Owner -->|J14 无人截取| Filter
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Raw,Owner,Sys,Filter,Position,Resolved,Rule host
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Ui,Clear,Pref,Preview check
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Play game
```

宿主先查窗口、焦点和当前输入归属。文字输入由面板处理，保留的组合键在改键前消费，持续到实体键释放。剩余输入按设备、来源和席位合成一次。作品判断此时能否开火或移动。[网页键盘桥](../../common/browser/keyboard-input-bridge.mjs)可以保留两次采样间的短按，回滚用已采到的值。切到输入法、回房和手柄拔出分别验证。

[触控](../../common/include/eagler/input/TouchController.hpp)曾只能记 C 的按下次数，试接 th075 时还缺 D。动作需要表达持有和取消。th11 的旧布局只按保存，C 就遮住 Bomb 一角。保存玩家改过的部分，预览和游戏共用布局计算。[三作 910 次点按](../../archive/architecture-20261230/README.md#同一帧在不同出口的结果)对照中，故意只在一端移动 C 键，出现 93 次不同动作。两端都能显示按钮仍可能错。

局内增强面板、触控和[聊天](../../common/src/overlay/RoomChat.cpp)交 SDL 与 ImGui。网页处理权限、输入法与焦点交还。Android 由游戏进程采集，避免先绕回启动器。旧版普通录像在 60、90 Hz 各对齐 39,111 个实战游标，只能支持逻辑一致。低延迟要追到[实际可见响应](acceptance.md#延迟和成本)。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| J1 J6 J7 | 乙 → 己 | 两来源同时射击，松开一处。th075 同按四键只取消 C。th15 两次采样间点按 | 另一来源仍有效，A、B、D 保持。短按只被正确席位消费一次，重演不重采 |
| J2 J4 J5 J14 | 丙 → 乙 | 开聊天打字并点关闭，按住确认回游戏，切换输入法 | 文字、关闭点击和未松的确认不漏进战斗。松开再按才触发，无面板时能操作 |
| J3 | 乙 → 丙 | 按开头的组合键，调换松键顺序，再从最大化、不同 DPI 的屏幕往返 | 只切一次。窗口、边框和命中还原。显示信息不可用也不套用无效坐标 |
| J8 J9 | 乙 → 甲 | 射击中拔一只手柄，失焦、快速回焦再按方向。让迟到的旧失焦事件到达，另试挂起和重开 | 拔出只清该来源。失焦清临时输入。已同步清键并回焦时保留新键。旧手势、过期短按与上一局长按不能再消费 |
| J10 J11 J12 | 乙 → 丙 | 仅改一键，预览后保存，旋转、缩放、换屏再点同一位置 | 只保存有效改动。预览、可见键和实际动作相符，画面外按钮以窗口换算 |
| J13 | 乙 → 己 | 移动指一直按住，另指低速、双击 Bomb，期间禁移、复活，再取消副指 | 保留主指，从当前位置继续。检查实际位移、扣减和决死边界。旧尺寸的手势不能击中新布局 |

## K 步内绘制与呈现

th143 拍照要拿这一刻的画面。等逻辑又走一步才读回，照片会拍到未来。设备能多刷一帧，也不能重做这次拍照。

```mermaid
flowchart TB
    Step["本作完整一步"]
    Paint["必需绘制"]
    Grab["截图或读回"]
    Frame["已发布画面"]
    Cache["纹理与离屏目标"]
    Blend["可插值命令"]
    Swap["窗口交换"]
    Ack["实际呈现结果"]
    Step -->|K1 按本作顺序| Paint
    Paint -->|K2 绘制指令| Cache
    Paint -->|K3 指定时点| Grab
    Cache -->|K4 发布| Frame
    Frame -->|K5 原样显示| Swap
    Frame -->|K6 明确可插值| Blend
    Blend -->|K7 额外画面| Swap
    Swap -->|K8 成功才算| Ack
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Step,Paint game
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Grab check
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Frame,Cache,Blend,Swap host
    classDef product fill:#f2edff,stroke:#8461c5,color:#4F3386
    class Ack product
```

K1 到 K3 保留作品在步内必做的绘制、读回和顺序。K4 交出已完成画面，窗口可重显。K6 仅给能证明连续的对象插值。th11 试验中，额外绘制后下一张固定画面与对照相同，但额外那一张[差了 224 像素](../../archive/architecture-20261230/README.md#同一帧在不同出口的结果)。恢复绘制状态后差异才归零。只验最终截图不足以确认安全。

显示上下文归设备。增强面板与练习窗口分别核字体、纹理和销毁。交换间隔读回与实际显示时间分开记录，参见[原生画面提交](runtime.md#原生画面提交)。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| K1 K2 | 丙 → 己 | 同种子跑正常、快进、纠正，临时跳过一段步内绘制 | 保留改变下一步的操作。对照脚本、随机数和实际图像，跳过必要操作应检出差异 |
| K3 | 丙 → 丁 | th143 拍照后马上要求下一步，再改为晚一步读回 | 照片与当步参考相符。晚读样本能暴露错帧，恢复后不重复拍照 |
| K4 K5 | 丙 → 乙 | 同一状态连续显示，暂停后恢复，销毁一个界面上下文 | 重复画面和下一步都与参考相符。世界不前进，剩余界面可用 |
| K6 K7 | 丙 → 己 | 连续移动后瞬移、回滚或复用同一池槽 | 只在同一对象的连续位置之间插值。换对象或恢复后不跨旧端点 |
| K8 | 乙 → 丙 | 区分无新帧、正常交换、交换失败与首次恢复 | 成功才增加提交计数，失败传回原因。另查屏幕真正显示的帧与时间 |

## L 发声与设备供数

决定一声 Bomb 能不能响，与声卡来取样本时有没有数据，是两件事。前者依赖本局历史，后者在等队友时也要继续。

```mermaid
flowchart TB
    Op["作品发声或停音"]
    Rule["本局确认和去重"]
    Mix["音乐、短音与合成"]
    Pull["原生回调"]
    Pump["主循环或后台续填"]
    Store["音频流与缓冲"]
    Device["设备消费"]
    State["暂停、恢复与关闭"]
    Op -->|L1 普通游戏| Mix
    Op -->|L2 可回滚时| Rule
    Rule -->|L3 首次或已确认| Mix
    Device -->|L4 请求样本| Pull
    Pull -->|L5 按需取数| Mix
    Pump -->|L6 低水位补货| Mix
    Mix -->|L7 可提交样本| Store
    Store -->|L8 连续取用| Device
    State -->|L9 重开与销毁| Device
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Op,Mix game
    classDef check fill:#fff3de,stroke:#af7421,color:#74390a
    class Rule check
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Pull,Pump,Store,Device host
    classDef product fill:#f2edff,stroke:#8461c5,color:#4F3386
    class State product
```

L1 至 L3 按事件分类。th07 迟到的 Bomb 需要补第一次有效招式声，已播过的通用声不能重放，第二次纠正还可以取消未播的声音。th09 同编号的两个声像都可能有效。仅靠编号去重会吞声。持续音恢复位置和状态，不能靠回滚时全局静音解决。

L4、L5 是设备拉取，L6 至 L8 是主动续填。th09 [受控请求 4,096 帧](../../archive/architecture-20261230/README.md#同一帧在不同出口的结果)，停掉续填后预灌只交出 1,536 帧。只查流打开成功会错过后半段。对照 [th16 的回调和 th20 的主动供数](runtime.md#声音)，宿主统一设备寿命和错误。作品提供混音、解码及有理由保留的供数策略。还要查绑定的设备是否真的消费。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| L1 | 乙 → 丙 | 播放音乐和短音，关闭音乐、缺一首可选曲、补回，再给损坏的必需资源 | 音效独立可用，旧曲停，补回能重试。坏件有原因，不能继续报播放成功 |
| L2 L3 | 己 → 乙 | 迟到 Bomb，二次改判撤销未来事件，同编号双声像 | 首次有效声音各一次，旧声不重播，撤销的未播声为零。持续音落在正确游标 |
| L4 L5 | 乙 → 己 | 回调路径用不同请求长度，等输入、定位和暂停后恢复 | 实际取到对应样本，静音与暂停符合设置，定位后无旧尾音或越界 |
| L6 L7 L8 | 乙 → 己 | 主动路径停在等待画面，取超过预灌量的样本，再故意停掉续填 | 正常能持续消费。停填组暴露短供。分别报请求、交付、欠供和延迟 |
| L9 | 乙 → 甲 | 制造开流失败，打开后挂起、重开，关闭时再触发旧回调 | 保留设备错误。就绪再恢复，成功取得的设备关闭一次。旧回调不访问新局 |

## M 设置生效与保存

启动时音乐、音效都是 100。等待资源时确认音乐 49，旧回执带回 12、31。当前游戏和重开都应拿到 49、31。

```mermaid
flowchart TB
    Pref["当前范围<br/>已确认的设置"]
    Open["本次生效值"]
    Menu["启动器或<br/>游戏内菜单"]
    Live["设备实际输出"]
    Gate["偏好管理<br/>逐项核准"]
    Write["保存的偏好"]
    Game["本作设置和进度"]
    Late["游戏回传的值"]
    Pref -->|M1 启动前取值| Gate
    Open -->|M2 实际应用| Live
    Menu -->|M3 临时试听| Live
    Menu -->|M4 只交确认项| Gate
    Gate -->|M5 只存获准项| Write
    Write -->|M6 重开读取| Pref
    Gate -->|M7 启动传值| Open
    Menu -->|M8 本作独有| Game
    Late -->|M9 核对来源| Gate
    classDef product fill:#f2edff,stroke:#8461c5,color:#4F3386
    class Pref,Gate,Write product
    classDef host fill:#e9f2ff,stroke:#3166AD,color:#143F76
    class Open,Live,Late host
    classDef game fill:#e7f6f0,stroke:#298870,color:#0c5f4b
    class Menu,Game game
```

[早期隔离试验](../../archive/architecture-20261230/README.md#同一帧在不同出口的结果)里，存储已经是 49、31，桌面子进程和 Android 启动调用却都拿到 12、31。只读保存文件看不出错误。启动前读取、局内确认、迟到的写回都要按来源与字段核对。把音乐先改为 49 再确认 100，值虽然回到了起点，后一次确认仍然有效。

沿[偏好管理](../../native/lib/features/game/data/game_preferences.dart)查启动参数、实际设备、保存内容以及下次启动。确认音效不能把正在试听的音乐一起保存。普通和多人可主动共享设置。成绩、录像、练习临时值与房间状态按各自寿命处理。滑块曾漏掉两次呈现间的松手，公共实现改一次后仍要查各目标是否真的重建，见[图 U](atlas-release.md#u-改动影响与验包)。

| 连线 | 交付 → 复验 | 实际操作与反例 | 通过条件 |
| --- | --- | --- | --- |
| M1 M7 | 乙 → 甲 | 不改、只确认音乐 49、再确认回 100。均注入旧回执 12、31 | 按音乐、音效次序，三次启动收到 (12, 31)、(49, 31)、(100, 31) |
| M2 M3 | 乙 → 丙 | 试听音乐，单独确认音效。房间音乐响起、缓冲再停 | 临时压低只影响播放，恢复按最新值与游标。试听未确认不持久化 |
| M4 M5 M6 | 乙 → 甲 | 两次显示之间松开滑块，制造写入失败再重试 | 确认值与下次读取一致，取消保留原值，失败不假报已保存 |
| M8 | 乙 → 丁 | 普通版改共享音量，切多人做练习，再回普通 | 仅主动共享的范围沿用。普通玩法、成绩、槽位和房间资格不受影响 |
| M9 | 乙 → 甲 | 换账号、换局或退出后再送旧回执，另送有效未冲突字段 | 来源失效不写入。仍获准的字段独立更新，不整份覆盖新值 |
