# 原生多平台架构详解

[各作共用约定](native-platforms.md) | [结构图](#结构与依赖) | [工程取舍](#工程选择与代价) | [逐项进度](#当前问题与进度) | [验证记录](../../archive/native-platform-audit-20261130/README.md)

## 审查范围

本轮审查覆盖 th08、th09、th10、th11、th12、th13、th14、th15、th17 的 Windows 原生候选，共 17 个构建目标，th09 在同一程序中提供单机和联机。候选已对齐审查时的远端 main。源码审查与已有产物的运行记录分别登记，源码合并后的产物需要重新构建验收。[审查基线与证据](../../archive/native-platform-audit-20261130/README.md)

th13、th14、th16、th17 的七个目录在本轮接入目标架构：核心静态库与共享预设、多人版的已安装包身份校验、Windows/Linux x64 与 arm64 的核心检查和 Linux 完整宿主检查，以及 Linux x64、Linux arm64（QEMU）与 Web wasm32 上的录像、房间和设备验收。[th13–th17 原生接入记录](../../archive/native-group-th13-th14-th16-th17-20261204/README.md)

th19、th20 及未合入的作品不在本轮范围。仓库内 th06、th07 的 Android、Apple 平台工程和 SDL 入口作为已有实现参照。CMake 中的目标分支表示源码接线，设备验收以实际运行记录为准。[th06 构建](../../ports/th06/CMakeLists.txt) | [th07 构建](../../ports/th07/CMakeLists.txt)

## 结构与依赖

目标架构是 Web wasm32、原生 x64 与 arm64。Windows 和 Linux x64 已有完整程序与运行证据，Linux arm64 已构建并安装 th08、th10 两版及 th09 的五个完整 SDL 程序，th13、th14、th16、th17 的七个完整 SDL 程序同样在 Linux arm64 构建，回放与设备按实际运行逐项验收。原生 CI 矩阵与共享预设统一选择 x64、arm64。已有 x86 程序用于历史对照，ARM32 不在目标内。[目标选择](../../archive/native-platform-audit-20261130/README.md#架构边界与目标) | [arm64 完整构建](../../archive/native-platform-audit-20261130/README.md#linux-arm64-完整宿主)

下图按职责表示主要依赖。当前源码复用了游戏逻辑，构建目标与设备边界尚未全部拆开。

```mermaid
flowchart TD
    Product[产品配置与运行包准备] --> Entry[作品宿主入口]
    Entry --> Game[本作应用与游戏状态]
    Entry --> Device[本作设备适配]
    Entry --> Transport[原生或浏览器传输]
    Game --> Shared[common 输入 录像 会话 回滚组件]
    Game --> Device
    Transport --> Shared
    Device --> SDK[SDL 图形后端 音频与文件库]
    Transport --> NetSDK[浏览器接口或原生联网库]
    Transport --> Relay[房间与观战中继]
```

| 层 | 当前代码入口 | 负责的状态与边界 |
| --- | --- | --- |
| 产品与准备 | [产品目录](../../common/contracts/product-catalog.mjs)、[原生包准备](../../launcher/lib/native-runtime-release.mjs) | 选择作品、模式、目标制品与兼容参照，校验安装内容。 |
| 作品宿主 | 各作 `desktop/Main.cpp`、Web shell 与 SDL Application；例见 [th13](../../ports/th13/desktop/Main.cpp) | 接收启动参数，拥有事件循环、输入采样、设备与应用的创建和退出。 |
| 游戏核心 | 各作游戏源码；例见 [th12 核心目标](../../ports/th12/CMakeLists.txt)、[th13 绘制接口](../../ports/th13/web/cpp/game/ZunGraphics.hpp) | 拥有世界、RNG、规则、录像语义和恢复后的状态。宿主调用同一套步进。 |
| 共用联机 | [SessionChannel](../../common/include/eagler/netplay/SessionChannel.hpp)、[PeerTransport](../../common/include/eagler/netplay/PeerTransport.hpp) | 管理输入消息、确认、重传与连接状态，各作执行模拟和恢复。网络时钟与队列位于回滚状态之外。 |
| 设备与资源 | 各作 SDL、Renderer、AudioDevice、文件及字体接入 | 将本作的绘制、声音和资源请求交给设备，游戏对象继续由本作管理。 |
| 原生服务 | [NativeRoomTransport](../../common/include/eagler/netplay/NativeRoomTransport.hpp)、[NativeRoomSocket](../../common/include/eagler/netplay/NativeRoomSocket.hpp)、[NativeLobby](../../common/include/eagler/netplay/NativeLobby.hpp)、[NativeRuntime](../../common/include/eagler/io/NativeRuntime.hpp) | 封装 SDK、工作线程、房间和制品读取。大厅与观战服务可独立构建，大厅接口公开依赖 JSON，传输接口使用标准 C++ 类型。 |
| 构建与安装 | [common CMake](../../common/CMakeLists.txt)、[编译策略](../../common/cmake/NativeCompiler.cmake)、[安装](../../common/cmake/NativeRuntime.cmake) | 按目标工具链组装依赖、程序与许可文件，记录实际入口及目标架构。 |

th08、th10、th12、th13、th14、th15、th17 两版、th16 及 th09 已有独立游戏库目标，th12 另有 `th12_sdl_host`。th08、th09、th10、th14、th15 的本地化与资源读取通过宿主接口接入。SDL 宿主默认开启，关闭选项用于独立编译核心、检查目标工具链和依赖边界。[核心编译](../adaptation/build.md#独立核心检查) | [th08 目标](../../ports/th08/CMakeLists.txt) | [th09 目标](../../ports/th09/CMakeLists.txt) | [th10 目标](../../ports/th10/CMakeLists.txt) | [th15 目标](../../ports/th15/CMakeLists.txt)

宿主导出使用共用 `EAGLER_WASM_EXPORT`，按 Wasm 目标启用属性，兼容 Emscripten 与 WASI。原生编译使用普通 C++ 声明。th08、th10 两版的 Web 构建将共用头纳入缓存指纹与输入清单。[导出边界与回归](../../archive/native-platform-audit-20261130/README.md#宿主导出与编译器边界)

th08、th09、th10 的 Web 与原生构建均启用 `TH_NATIVE_PLATFORM`。宿主分支按 `__EMSCRIPTEN__` 和目标工具链区分。

th08、th10 使用标准库内存操作和共用编译器原语，SoftFloat 原生辅助函数采用内部链接。Linux 共用预设通过 `CC`、`CXX` 选择初始编译器，后续配置采用 CMake 缓存中的 SDK 路径。[编译、数值与回放](../../archive/native-platform-audit-20261130/README.md#原生数值链接)

th10 的 `RuntimeHost` 复用现有虚拟路径读取和 SDL 日志，码表随内容根目录解析。核心目标公开传递模式与数据布局宏，SDL 宏和设备依赖归宿主。宿主链接完整核心对象集，共用源码组件在最终调用方编译。提示文件的小数读取使用固定版本 fast_float，许可随原生包安装。x64 与 Android arm64 核心已通过编译，Linux arm64 两版完整程序已构建并安装，回放与设备另验。[核心与回放](../../archive/native-platform-audit-20261130/README.md#th10-核心与宿主) | [arm64 宿主](../../archive/native-platform-audit-20261130/README.md#linux-arm64-完整宿主)

th08 的 `RuntimeHost` 接入现有文件与日志服务，纹理回滚引用无 SDK 的状态数据，GPU 日志实现在宿主编译。两版桌面宿主共用 `ports/th08/desktop`，原生构建需同时提供该目录。x64 与 Android arm64 核心已通过编译，渲染状态布局与拆分前一致。Linux arm64 两版已构建并安装完整程序，原生与 Web 回放按各自实际入口验收。[核心、布局与回放](../../archive/native-platform-audit-20261130/README.md#th08-核心与宿主) | [arm64 宿主](../../archive/native-platform-audit-20261130/README.md#linux-arm64-完整宿主)

th08 两版复用桌面录像诊断入口。多人录像按逻辑游标采样，脚本状态逐字段计算哈希，资源内偏移采用定宽值，避免将宿主指针和填充字节带入跨架构对照。

th09 的 `RuntimeHost` 复用 SDL 文件与日志，虚拟路径由宿主解析，原生仍按内容工作目录运行。画面采集沿现有 `ZunGraphics` 实例交接，替代全局采集指针。可选原生补帧宏限于呈现实现。桌面大厅、登录、开局进度和局内浮层共用 ImGui 帧循环。聊天绘制接收宿主提供的消息及位置。x64 与 Android arm64 核心、Windows/Linux 完整程序、Web 回放及原生房间分别验收。部分无 SDK 的绘制与节拍契约仍位于 `portable/sdl`，目录归属继续随全作约定收拢。[边界与回归证据](../../archive/native-platform-audit-20261130/README.md#th09-核心与宿主)

th11 的入口主要将游戏与宿主源码编入同一程序，继续沿实际调用方收拢依赖。th13 的游戏绘制接口引用 `portable/sdl` 下只含定宽状态的类型，核心库不链接 SDL，多人版中依赖传输实现的源码归宿主程序。th14 两版以 `RuntimeHost` 声明资源路径、文件存在与读取，实现放在宿主翻译单元，Web 与原生共用同一文件。th16 的原生桌面入口与 Web 共用同一份游戏内核和设备层，音频由 SDL 设备回调供数，`portable/sdl` 渲染器与 th13 同步。th13-mp、th14-mp、th17-mp 启动时读取已安装包的本机身份，房间配置的构建字不符即拒绝。[th13–th17 原生接入记录](../../archive/native-group-th13-th14-th16-th17-20261204/README.md)

## 运行链路与所有权

### 局内界面

新增平台时，各作沿用同一套游戏行为和交互。共用层实现跨作品的能力，作品提供规则、状态和布局参数，宿主接入输入设备、窗口和呈现。以现有 Web 行为提取验收用例。触控由玩家手动启用，触屏和笔按共用输入契约接入。

联机浮层由一个入口组合聊天、延迟、线路和回滚统计。作品提供可用状态与位置。Web 运行时覆盖现有局内交互后，移除网页中重复的局内组件。

同一画面上的触控和聊天可以各自持有 ImGui 上下文。共用 OpenGL 后端按上下文管理字体纹理等资源，避免一个组件的初始化或销毁影响另一个。

th09、th10mp 共用 ImGui 聊天与对局统计。观战隐藏玩家统计。双人房按对端座位显示线路。

| 读数 | 含义 |
| --- | --- |
| rb | 两次显示之间实际回退的最大帧数 / 当前回滚上限。缺输入数是预测前沿与已连续确认的远端输入之间的帧差，单独用于节拍控制。 |
| lt | 本地输入延迟帧数。 |
| ms | 线路往返时间。原生取 ENet 或 RTC，Web 取选中 ICE 候选对。 |
| plr | 原生 UDP 取 ENet 可靠包的平滑丢包估计，RTC 取当前线路的探测丢失率。无样本显示 `--`。两者均不能代表全部游戏包。 |

### 大厅与对局

Relay 维护房间成员、座位、准备、开局、观战和结算状态。Web、Flutter 和独立游戏的完整 ImGui 大厅读取同一房间快照并发送动作。作品提供能力、资源身份和开局格式，由运行时适配接收。每个平台的大厅布局共用于该平台的各作。

大厅和游戏通过一次性凭据交接房间 WebSocket。Relay 校验玩家身份、座位或观战角色及本局编号，确认新连接后关闭旧连接。输入同步和观战数据沿用对局传输。

- Relay 在房间快照中声明 `roomHandoff: 1`。当前连接用 `prepare-room-handoff` 申请交接，指定本局编号和接手方 `game` 或 `lobby`。
- 候选连接沿用原房间和玩家身份，以 `intent=handoff` 建连，再用首条 `complete-room-handoff` 文本消息提交一次性凭据。凭据有效期为 20 秒。
- 各 MP 作品提供开局参数和就绪信号。明确由外部大厅交接时，原生入口将 `lobbyClientId`、`roomHandoffTicket` 和现有对局地址交给共用 `NativeLobby`。独立游戏的大厅和对局共用同一连接时直接复用。
- 前端和局内都将动作交给当前持有者。Relay 继承发言身份与权限，两端收到成功回执后切换转发对象。凭据无效或旧连接仍有发言请求在途时，原连接继续服务。
- Web 作品通过产品目录声明房间连接归游戏。游戏文档建立候选连接，前端和局内聊天共用房间会话。游戏文档异常退出后，前端按原成员身份重新进入并报告本局已退出。每作先以实际资源验收对局与回房，再开启交接。
- Flutter 房间会话处理回房回执。Android 用 Binder 转发房间动作和更新，合并同次启动的进程死亡通知与 Activity 结果。Windows 和 Linux 确认运行包的兼容身份后，通过子进程管道交换开局参数与房间消息。旧连接先关闭时，启动器最多暂存本局一条尚未发送的聊天，接管成功后转交。
- Android 同包分别加载 th10 单人、多人运行库，复用同一份 DATA、SDL、ImGui 和触控。th09 与 th10mp 共用房间宿主、聊天、TLS 和网络依赖。各作适配自己的开局参数、就绪信号和聊天位置。[Android 构建](../../common/android/README.md)
- 桌面启动服务创建存档目录，按音乐设置传参。Windows th09 已验证仅有 DATA、另有 19 首 OGG 都能启动，损坏的 OGG 仍会报错。测试使用虚拟音频设备。

Windows x64 本地两席通过 Flutter 启动服务和测试 Relay 验过 th09、th10mp 的开局、交接前后发言、正常退出及单端进程终止后回原座发言。此轮仅用本机 UDP，直连失败时测试服务没有 Swarm 配额，跨网结果单列。

测试 Relay 上，Windows 与 TYH212U 通过 Flutter 进入 th09、th10 实战。两作均在 N4 超时后经真实 Swarm UDP 开局，启动器双向自由文字和 Android 局内发言通过。两作均验过正常回房，另分别验过 th09 的 Windows 游戏进程终止和 th10 的 Android 游戏进程崩溃，均恢复原座位。Windows 局内自由发言仍待用前台键盘验收。

本地 Web 生产构建以实际 DATA 和 Wasm 验过 th09、th10 开房、实战、大厅与局内 ImGui 中文发言、短语翻页和编辑触控后命中。两作正常退出和替换游戏文档后均能回原座发言。替换文档只模拟页面中断。

### 启动器设置

Web 和 Flutter 各自在本机保存设置。新作默认使用全局设置，编辑会影响所有继承作品。首次关闭时复制当前设置、键盘、手柄和横竖屏触控布局，再次关闭时恢复本作上次配置。旧单作配置默认独立。不同玩法只共享兼容的输入布局。

单机与多人共用选择。原生旧值冲突时暂存多人覆盖，修改该项后重新共享。同步、限帧与渲染倍率分平台保存。

th08、th09、th10、th10mp、th11 的原生启动器、Android 触控浮层与原作 Options 共用音乐和音效设置。两项各为 0–100，0 静音。由各作混音器按原作曲线计算增益，宿主不再叠乘。th10 与 th10mp 沿用原作 Options 的音乐调整量，同档位进入菜单时增益可能变化。音效按独立的音效值计算。

th08、th09、th10、th10mp、th11、th12、th15 全部七个已登记原生运行库均通过 `desktopTouch` 能力声明接入桌面触控浮层，桌面与 Android 共用布局、滑块、预览回调及 `LauncherVolume` 音量回写方式。th15-mp 同步接入桌面触控、共用视口、邻近缩放与选项音量刷新；th08-mp 与 th11-mp 原生宿主接入启动器键盘和手柄映射。

独立启动读取原作配置。桌面游戏在存档目录原子写入音量回执，启动器在退出或下次启动时恢复。桌面与 Android 核对全局或单作范围，逐项比对启动值，优先采用启动器的新设置。

原生游戏沿用启动器的手柄分席与映射。未启用自定义配置时走 SDL 默认路径。自定义配置按设备标识和同型号序号分席，失焦或断开后先回中再接受输入。th09 本地双人使用一个键盘和一个自定义手柄时，各自只控制所选席位，换席后随配置重新加载。

Web 首次打开邀请时，按路由已确认的地址恢复房间，避开补齐浏览器返回历史时的临时地址。结算或换局时清掉旧暂停浮层。th128 的本地合作版已验过双人开局、重开、观战中途加入、回放和原房间返回，观众和玩家保存的录像一致。[验证入口](../../ports/th128-mp/README.md#测试入口)

th06、th07、th075、th08、th11、th12、th13、th14、th15、th17 已接入同一套 Web 交接。十作均验过实战、游戏接手连接、正常退出及文档中断后的原座位恢复。th06、th075、th12、th13 通过 ZIP 导入，其余使用 DATA。th075 用正式大厅生成的六位房号开局，正常退出与文档中断后均能在原房间继续发言。th13 在测试版入口验收，主动回房关闭正在运行的对局，正常结算沿既有末尾状态发布路径。th12、th15 的网页构建显式选择共用房间协议和浏览器传输。

已接入统一原生准备的入口采用这条链路：选择本机包 → 校验产品、架构、入口和文件 → 取得本机兼容身份 → Ready/Start 与游戏握手 → 加载资源 → 帧零准入 → 实战。接入范围见[进度表](#当前问题与进度)。Web 沿现有 Runtime 清单、托管配置和单线程 Wasm 启动。[准备职责](#运行包身份与兼容版本)

实战输入在游戏采样点进入本作录像与联机会话。各作推进或恢复世界，确认后的声音、观战输入和录像沿各自输出前沿提交。渲染使用当前状态，固定逻辑步进与显示节拍分别计时。全速回放消费同一录制输入，实战帧时包含宿主实际工作。[联机时钟](netplay.md) | [呈现契约](../adaptation/presentation.md)

th08、th10 和 th10mp 的桌面录像入口默认从首个有效关卡播放，显式选关沿用本作编号，关卡不存在时报告错误。th10 两版沿用 Web 的标题就绪条件。读取前以 60 Hz 推进标题，进入录像后按所选速度播放。Windows 后台复验中，普通版 Extra 播完 39,112 帧，末分 864,641,590。多人录像播完 2,499 帧，2,500 行游标、画面状态和玩法哈希与 Linux 基线一致。后台全速回放的实战工作时长 P99 分别为 7.02 ms 和 0.82 ms，分别有 65 和 1 个采样达到 16.67 ms。显示器呈现节拍待验。

| 执行位置 | 拥有的工作 | 交接方式 |
| --- | --- | --- |
| 主线程 | 游戏状态、窗口事件、GL 与游戏命令 | 在现有加载、采样或消息边界接入结果，负责设备生命周期。 |
| 资源准备任务 | 文件、解码器和待接管数据 | 在锁外准备，在所属模块约定的边界接管。th09 原生预热每次由一个 SDL 工作线程持有压缩字节、解码器与结果，取消后等待线程退出再释放。创建失败沿既有分步解码。文件读取、资源表与 GL 由主线程持有。 |
| 音频设备回调 | 消费所属混音器的 PCM | 命令沿共用流锁提交。回调不读文件，销毁设备等回调退出后再释放混音资源。th12 待迁移。[逐作边界](#音频设备的线程与生命周期) |
| 原生连接工作线程 | 信令、连接建立与退役 | `Pump()` 在游戏线程接管就绪连接，宿主退出先 `Shutdown()` 再关闭 SDK 和 SDL。 |
| 原生观战发送线程 | 有界待发消息 | 游戏侧打包确认历史，按原顺序入队；拒绝入队后由调用方重试。发送器先退出，再关闭套接字。 |
| Web 游戏运行线程 | Wasm 步进、输入与浏览器接入 | 固定单线程、非共享内存，任务沿现有异步队列调度。 |

退出按资源依赖收拢：停止新任务和输出，结束发送与连接工作，等待音频回调退出，释放游戏与 GPU 资源，再关闭上下文和 SDL。应用仍拥有自己的状态机，具体关闭与中断场景按各作验收。[发送器](../../common/include/eagler/netplay/NativeRoomTransport.hpp) | [设备生命周期](#音频设备的线程与生命周期)

## Android 启动器接入

Android 接入采用[现有 Flutter 启动器](https://github.com/Ritosa2333/eagler-touhou/tree/native/flutter/native)，在同一 App 内用独立游戏进程运行各作 SDL 宿主。进程组织属于 Android 宿主，游戏核心继续供各平台复用。

运行库目录由 Gradle、CMake 和安装后的宿主共用，Flutter 从中生成可用设置。房间模式使用统一参数，th10 触控回执沿用旧目录。[目录和接入](../../common/android/README.md)

五库 APK 在 arm64、x64 均通过运行库、设置和调试符号校验。arm64 包加入 th11 后增加约 1.66 MiB。th08、th11 优先读取原生包合并码表的 CP932 部分，独立目录也支持单表。Web 沿用单表。

Android 11 的 TYH212U 用五库测试包导入 th11 DATA，进入 Normal 一面，验证了触控移动、后台恢复、旋转和退出回启动器。60 Hz 下两段各 126 个显示间隔均值为 44.56 和 47.34 ms，未达到帧时目标。缓冲区更新方式的候选改动尚待同机复验。

四库 arm64 APK 已通过安装验证。Android 11 上，th08 锁 60 Hz 在一面切出后恢复，th09 锁 60 Hz 与 th10 请求 90 Hz 在标题熄屏后恢复。三作均重建 Surface，在原进程恢复绘制并正常返回启动器。多人局中恢复、系统回收及实际显示间隔仍需独立验收。

Android 按作品合包，游戏和 ImGui 共用 `libSDL3_ttf.so` 内的 SDL_ttf、FreeType 与 HarfBuzz。FreeType 的导出表随固定版 SDL_ttf 维护，HarfBuzz 只供库内使用。th08、th09、th10、th10mp 在 arm64 和 x64 均已按 APK 的 Build ID 核对未剥离符号，两款联机运行库共用一份 OpenSSL。字体合并使 arm64 四库包从 83,426,045 字节降至 74,511,167 字节。x64 仍待设备验收。[构建与检查](../../common/android/README.md)

作品专用许可随构建目标登记。单独构建 th08 时，构建图与许可目录均不依赖 th10。[Android 构建入口](../../common/android/CMakeLists.txt)

刷新率声明归 Android 宿主，交付按实际扫描时间验收。正式默认采用 SDL3、GLES3、交换间隔 1，由同步交换负责节拍，宿主跳过软件限帧。Windows 使用交换间隔 0，Web 沿浏览器呈现。共用入口核验请求值，GLX 无控制扩展的离屏环境使用软件节拍。[呈现约定](../adaptation/presentation.md#原生画面提交) | [宿主约定](../../common/android/README.md)

Android 关闭同步时，th08、th10、th10mp 和 th11 共用合成期限调度。th09 沿用回滚时钟的相位校正，避免重复等待。高刷新率和取消垂直同步分别设置。[启动与呈现](../../common/android/README.md)

TYH212U 上，th10 在 60、90 Hz 均测得低于同机 osu! 对照的输入延迟，60 Hz 跨次启动仍可能多等一个刷新周期。该机已验证短时连续拖动和三次后台恢复，恢复后仍偶见长帧。其他作品和机型待实测。[旧机触控与恢复记录](../../archive/android-input-latency-20261210/tyh-sampling/README.md) | [同机输入对照](../../archive/android-input-latency-20261210/osu-comparison/README.md) | [输入测量与候选代价](../../archive/android-input-latency-20261210/README.md) | [非同步实验与 Swappy 归档](../../archive/android-unsynchronized-20261208/README.md)

th10 Android 的帧时间浮层复用触控 ImGui，显示实际扫描间隔及最近 3 秒的峰值、长间隔次数。采样归渲染线程，后台恢复重置历史，文件诊断结束不关闭窗口仍在使用的时间戳。平台不提供实际显示时间时明确标记。[开关与采样约定](../../common/android/README.md)

资源导入、设置、存档管理与大厅沿启动器现有入口。游戏进程持有模拟、绘制、音频与对局传输。共用生命周期接收 SDL 前后台和设备重置通知，由游戏线程清输入、重置节拍并暂停或恢复音频。设备重置后退出本次运行。保存、系统回收与联机恢复按入口实测。[共用生命周期](../../common/include/eagler/presentation/SdlAndroidLifecycle.hpp)

上游 th07 对照包与 th10 同用 SDL 3.4.12、GLES，但垂直同步、逾期步进、高刷画面和最终上屏方法不同。当前 th10 的共用节拍最多推进一步，高刷按条件外推；上游可补做多个逻辑步并插值。本仓库 th07、th10 已包含 [PR #155](https://github.com/Ritosa2333/eagler-touhou/pull/155) 的共用外推和边界保护，预测与宿主提交节拍分别验收。修改逻辑推进约定涉及录像与联机，需同作回归。[显示路径对照](../../archive/android-pacing-20261207/README.md#原版显示路径对照)

Android 的 `GameLauncher` 已接入 th08、th09、th10 普通版以及 th09、th10 的正式房间入口。th08 使用启动器导入的原作 DATA，从包内共用 CP932／CP936 表读取日文编码。Android 11 arm64 已运行 th08 一面并正常退出。th08 的多人房、完整录像、高刷和音乐设备继续验收。

| 代价与风险 | 接入和验收要求 |
| --- | --- |
| 启动与内存开销 | 额外创建进程与运行环境，分别测冷启动、连续启动和两个进程的内存；编译通过不提供耗时结论。 |
| 系统回收与崩溃 | 独立进程隔离游戏地址空间，系统内存压力仍可能影响整个 App。后台启动器被回收时，大厅连接也会中断，需验房间宽限期与重连行为。关键状态落盘不能依赖最后一次退出回调。[Android 进程生命周期](https://developer.android.com/guide/components/activities/activity-lifecycle) |
| 异步交接与文件写入 | 启动失败、正常退出和异常中断分别处理，迟到回执归原会话。资源和存档使用启动器提供的路径，核对并发写入与中断恢复。 |
| SDL 与设备生命周期 | Android 多进程和 SDL 接入已有平台实现，本项目的前后台、GPU 资源、音频与重复启动需真机验证。成熟依赖不能替代接入验收。 |
| 显示同步与提交阻塞 | 当前 Android 默认同步交换，宿主软件限帧跳过。显示间隔、交换阻塞和输入响应分别验收。AOSP 的零间隔异步队列调研及实验见[历史归档](../../archive/android-unsynchronized-20261208/README.md)。 |

th10 Android 的 osu! 同步候选由宿主管理显示回调、呈现时间戳和表面恢复。同包对照测得更低的呈现代理量，90 Hz 长间隔增多，候选归档，正式策略不升级。交换间隔 `0` 配合合成期限的 deadline 调度继续研究。SDL 交换间隔读回值不能证明实际等待或排队深度；输入到首次响应与帧起点到显示分别验收。[实验与测量范围](../../archive/android-osu-sync-20261210/README.md)

th10 普通版经共享 Flutter 启动器，在 Android 11 arm64 的 60、90 Hz 横屏完整回放 Extra，各有 39,111 个共同实战游标与参考一致并正常退出。正常速度录像复用共用游戏循环，额外显示帧不增加逻辑步。实际显示 P99 分别为 16.746、11.200 ms，长间隔与输入延迟的测量范围见[平台呈现验收](../../archive/th10-platform-pacing-20261208/README.md)。启动器每次创建独立游戏进程，退出后销毁；房间、GPU 重建和运行库分发继续按能力验收，设备重置事件结束本次运行。[设备接入](../../archive/android-presentation-20261205/README.md#设备验收)

## 键盘与手柄映射

启动器负责选择设备、编辑和保存全局或单作配置。输入槽表示本机玩家。th11 单人和联机只读第一个槽，加入第二个网络席位也一样。th09 本地双人可为两个槽分别指定设备。触控接管只改变触控和画布的归属。

Windows 和 Android 通过启动参数传入映射，由 [LauncherKeyboard](../../common/include/eagler/input/LauncherKeyboard.hpp) 和 [LauncherGamepad](../../common/include/eagler/input/LauncherGamepad.hpp) 消费。Web 目前沿用[键盘映射](../../launcher/app/services/player-keyboard.ts)和[手柄映射](../../launcher/app/services/player-gamepad.ts)。支持桥接的游戏在当前输入采样点同步读取动作位。旧运行包和不同引擎仍依赖该行为。

后续目标是把按键、死区、按住和释放规则统一到共用 C++。浏览器负责设备枚举、原始输入和页面焦点。先核对存量设备标识、按钮索引和轴方向，按游戏采样点批量传递状态，避免逐键跨语言调用。用相同输入比较逐帧动作、按住时改键、失焦、断开重连、th09 本地双人和联机第二席。记录采样耗时和首次响应帧，尚无证据表明迁移能降低延迟。

## 触控布局与运行时输入

在启动器中编辑、预览和保存，进入游戏验证。复用 Flutter 的 `TouchLayoutEditor`、`TouchPreferenceStore` 与启动参数中的 `TouchConfiguration`。普通作品共用布局，横竖屏分别保存。Android 11 已验 th08 横屏编辑预览、一面拖动、开火和暂停，th09 已验菜单确认和双画面实战蓄力，th10 已验单机布局及低速按放。th10mp 的同机布局和联机触控继续回归。

原生功能核对以现有 Web 的完整触控行为为参照，覆盖布局、移动模式、多指、按住与切换、练习快捷键、取消及会话输入权限。窗口控件的布局、命中与指针归属由共用宿主管理，各作沿既有输入入口消费动作。自动射击选择属于启动器会话，按住与拖动状态随取消清理，独立游戏进程需承接这组生命周期。[Web 控件状态](../../launcher/app/services/player-touch.ts) | [布局格式](../../launcher/src/launcher/touch-layout-model.mts)

Android 统一使用全屏、高像素密度窗口，布局预览和游戏都按全屏安全区换算。游戏进程接收资源、偏好和布局快照。音量预览在游戏线程生效，提交由后台任务保存自有字节，启动器按作品接收回执。指针取消恢复未提交的音量。沿用各作 Web 行为，th09 按住开火蓄力，th08、th10 切换自动射击。

音量回执在正常返回或下次启动时恢复。启动器已另存的新值优先，保存成功后才清除回执。文件准备使用 App 级单一 IO 队列，Activity 销毁不会增加第二个写入方。游戏运行期间由子进程写回执，退出后启动器读取；`AtomicFile` 保证完整提交，调用方仍需管理并发。[Android 文件接口](https://developer.android.com/reference/android/util/AtomicFile)

用户录像与游戏内标题演示分开判断。用户录像关闭玩法触控并提供返回入口，标题演示仍可操作菜单。触控层独立持有 ImGui 上下文、字体图集和 GL 纹理，在游戏及 thprac 之后绘制。Noto 按钮字号与基线沿用 Web CSS，兼容 ImGui 1.82 的 FreeType 尺寸规则，原练习器字体不改。

按钮允许跨过游戏图像边界，绘制与命中使用同一窗口安全区几何。SDL 安全区先由窗口坐标换算为像素，再按宿主密度换算成编辑器单位。输入先分配指针归属，再将游戏拥有的指针转换为游戏坐标；拖动跨界沿既有归属继续，抬起或取消时释放。三语按钮与音量文案从 Web 语言源生成。

设置面板所消费的按键持有到松开，避免同帧再次触发游戏暂停。鼠标与触摸分别标识，鼠标沿同一视口换算后交给原有练习器。

帧时记录覆盖录像和普通游戏。`work_ns` 是主线程一轮墙钟工作耗时，包含逻辑、绘制提交、触控、音频及交换阻塞；宿主主动限帧另计，当前直接 SDL 交换的历史兼容列 `pacing_wait_ns` 为 0。同步交换阻塞需结合逐帧交换起止时间分析。它不代表异步 GPU 完成时间，其他 GL 调用也可能等待缓冲，不能仅扣除交换调用就认定得到实际执行耗时。纹理上传、读回、绘制批次与编译计数逐帧记录，提交次数、玩家位置、缩放和平移、低速键状态用于对应实际操作。Android 可选诊断另采集回调起点、逐帧 EGL 完成、合成锁存和显示时间，缺失值单独标记，Android 11 已实测。进入后台结束本段采集，避免跨表面恢复混算；回调到显示的差值不能代替触摸到发光延迟。Android 私有启动快照的 `diagnostics` 可启用 `frameTimes`、`unpacedReplay`，并以 `replayStage` 显式传入现有 `--stage`。Web 由共用回放层检查元数据、确定关卡，再调用底层；游戏层默认行为不变。[设备验收入口](../../common/android/README.md)

双指缩放与触点换算沿 Web 行为，灵敏度按玩家的屏幕位移核对。同样的滑动在缩放前后应产生基本一致的屏幕位移，游戏坐标随倍率换算。移动距离与触控至显示的延迟分别测量，并比较持续游玩前后的响应。实测输入与结果见[Web 缩放对照](../../archive/touch-controls-20261206/web-zoom-response.json)。

布局描述位置、大小、层级与画面偏移，控件可见性沿已有选项和游戏能力确定。各作继续处理移动、录像和联机规则；触控动作进入逻辑输入，避免再次套用物理键位改绑。Bomb/ESC 沿既有序号脉冲接管。

仓库固定使用 Dear ImGui 1.82。其单鼠标交互入口不能直接承担多指手柄，绘制列表可供原生控件复用。th08、th10 的练习层当前绘制到 640×480 游戏纹理，画外控件需接入窗口合成阶段。th09 已有游戏图像合成后的覆盖层调用位置，可参考呈现顺序，具体绘制与裁剪范围仍按全窗口接入。[ImGui 版本](../../common/third_party/imgui/imgui.h) | [th10 绘制](../../ports/th10/portable/sdl/Renderer.cpp) | [th09 合成](../../ports/th09/portable/sdl/Renderer.cpp)

窗口覆盖层按 `IMGUI_USE_BGRA_PACKED_COLOR` 解释顶点颜色，纹理像素通道按各自资源格式处理。接入上游 GLES 后端时需核对这两种约定。[颜色配置](../../common/third_party/imgui/imconfig.h)

原生触控采用 ImGui 绘制列表，布局与选项由 Flutter 启动器编辑，游戏进程管理多指输入。按钮覆盖窗口安全区，可延伸到游戏图像外。第一版先接 th10。Web 各动作、辅助面板、缩放及编辑器均需逐项核对；浏览器全屏等适配功能另计。

当前 Web 实际组件采集、三语与窄屏编辑器截图，以及 Android 余项见[触控页面对照](../../archive/touch-controls-20261206/README.md)。

th10 Web 用真实双人房验证了编辑器到实战的布局。横竖屏分别调整并保存低速键，旋转后恢复各自的位置，实际触点按住和松开正常。固定游戏窗口禁止焦点变化引发内部滚动，编辑器与实战使用同一安全区。Flutter 编辑器在三种语言、四组视口通过对照检查。

Android 预览按系统手势区和屏幕内边距计算拖动与缩放，游戏沿 SDL 安全区消费已保存布局。th10 在 Android 11 上经真实启动器核对了编辑器、游戏画面和低速键按住、松开。编辑器也标出原生设置按钮占用的位置，便于发现布局重叠。

触控与 thprac 分别拥有 context、字体图集和 GPU 纹理，所有 ImGui 调用在呈现线程执行。创建 context 后必须立即选中，再修改 IO 或创建字体。触控在游戏与练习画面合成后绘制，调用结束恢复原 context 与 GL 状态。版本适配集中在共用后端，遵守仓库的 BGRA 顶点色与 32 位索引约定。[定制核对](../../archive/touch-controls-20261205/README.md#定制差异核对)

Android 11 探针已验证中文字体、颜色、层级、后台与熄屏恢复；开启 thprac 的完整录像 7057 行状态轨迹与既有结果一致。此验收尚不覆盖完整触控与正式启动器，实战耗时 P95 23.398 ms 仍未达标。[共存证据](../../archive/touch-controls-20261205/coexistence-check.json)

其余绘制候选与静态探针结果归档，不作为当前交付方案。[性能、维护与成熟度](../../archive/touch-controls-20261205/README.md#性能维护与成熟度)

绘制与布局模型按共用层维护，各作接呈现和动作入口；平台视图路线另维护平台适配。Flutter 预览的编辑行为需与运行时交互分开。额外 Flutter 引擎在静态宿主的整 App PSS 增量约 22 MiB；th10 十轮游戏对照中，九图块 ImGui 提交 P95 约 0.21 ms，各方案均已验证画外输出。无控件基线的实战帧 P95 仍约 22 ms，尚未达标。这组数据来自早期静态探针，未覆盖多指、布局保存或触摸延迟。完整触控现采用 ImGui，接入回归另记。[性能、维护与成熟度](../../archive/touch-controls-20261205/README.md#性能维护与成熟度)

Flutter 预览与原生绘制消费相同布局数据，分别实现外观。控件按窗口安全区计算逻辑尺寸、留边与重叠优先级，再换算物理像素。运行时游戏图像保持 4:3；编辑器沿 Web 使用完整窗口中的封面预览。工具栏横屏竖排、竖屏横排，浏览器全屏按钮不进入原生。竖屏工作台最多占窗口高度的一半，横竖屏分别记忆位置。

原生指针以设备、64 位触点和输入种类共同标识，再为游戏会话分配独立编号。音量设置沿用 ImGui 的按钮、滑块与键盘导航；面板消费的按键独占至抬起，失焦清理临时输入。th08、th10 已接触摸取消事件。触控录像沿用各作现有移动轨迹格式。[源码依据、参考项目与对照方法](../../archive/touch-controls-20261205/README.md)

## 工程选择与代价

Web 使用单线程，原生优先多线程。垂直同步在 Windows 默认关闭，其他原生平台默认开启。

| 选择 | 依据与收益 | 维护代价 |
| --- | --- | --- |
| 同作各平台共用核心，普通版与多人版分别维护来源 | 平台移植沿同输入对齐，模式差异经真实来源合并管理 | 共用修改回归相关平台和模式，逐项处理冲突。 |
| 先复用 SDL 与现有设备入口 | 窗口、事件、音频、文件和进程接入已有库 | 仍需处理各平台设备事件、依赖与退出，SDL 本身不能证明游戏一致。 |
| 复用当前 GLES 绘制路径 | 已有渲染与资源契约可直接回归 | 新平台要验证图形实现、着色器和提交，Apple 等目标的后端与制品接入另验。 |
| 各作混音语义由本作管理，共用设备供给边界 | th13 自有混音与其他作品的 miniaudio 可分别保持原有行为 | 每作测 PCM、暂停与销毁，游戏可写缓冲区需要专门交接。 |
| 玩家沿 WebRTC，房间与观战沿 WebSocket | 复用现有浏览器协议和消息格式，libdatachannel 留在原生实现内 | SDK、ICE 后端、TURN、代理和取消分别验收。替换观战传输库要保持顺序与反压。 |
| 分开制品身份与游戏兼容身份 | 可分别管理设备库更新和同房版本 | 兼容参照绑定具体制品，并用真实回放和房间证明。 |
| 文件与网络使用定宽格式，地址留在运行时 | wasm32 与两种原生 64 位 ABI 共用数据契约 | 位宽、编译器与浮点行为仍需实际输入对照。 |
| 公共化沿实际调用方推进 | 复用现有组件，减少重复平台接线 | 每次抽取都核对调用方语义，游戏专属布局和生命周期由本作负责。 |

## 当前实现与目标差距

| 结构问题 | 当前证据 | 下一步边界 |
| --- | --- | --- |
| 核心与宿主的构建隔离不一致 | th08、th09、th10、th12、th13、th14、th15、th16、th17 已拆库，th11 等仍为混合源码目标，部分游戏目录直接引用宿主头文件 | 沿现有绘制、日志、文件和音频入口收拢依赖，再独立构建核心；逐作以回放证明行为。 |
| 原生资源准备仍有协作式调度 | th08 资源读取同步，th09 原生预热已后台解压、压缩字节仍同步读取，th10 标题、启动与片尾加载使用主线程任务 | 先分离文件与解码数据的所有权，再沿现有就绪点接管；游戏状态、资源表和 GL 由主线程持有。[th09 读取](../../ports/th09/web/cpp/sdl/Assets.cpp) \| [th10 加载](../../ports/th10/web/cpp/platform/Startup.cpp) |
| 原生准备覆盖与安装布局尚未统一 | 已接入入口复用本机文件读取器，桌面辅助入口假定 `bin/program` | 其余宿主沿统一准备接入，再按目标系统处理依赖与应用布局；移动平台沿现有 `ReadNativeRuntime` 入口提供根目录和模块。 |
| 桌面事件与图形路径尚未覆盖完整设备生命周期 | 已有失焦和退出接线，移动端前后台、低内存及 GPU 重建需实际设备 | 参考 th06、th07 的现有入口，逐项接入已有设备模块。 |
| arm64 与其他工具链的整作覆盖不足 | Linux arm64 已构建 th08、th10 两版、th09 及 th13、th14、th16、th17 的十二个完整 SDL 程序，完整运行证据以 Windows/Linux x64 为主 | 继续包准备、录像、房间与设备验收，构建和设备通过分别登记。 |

逐作音频迁移、资源入口、活跃状态探针和验收缺口统一维护在[问题与进度表](#当前问题与进度)。

## 新平台接入路径

1. 选择一个已能对照的作品和模式，先检查游戏库与宿主实际依赖。th10、th12、th15、th17 提供现有构建边界，th06、th07 提供移动平台入口参照。
2. 用目标 x64 或 arm64 工具链准备 SDL、图形、音频与联网依赖，复用公共编译和安装目标。固定宽度格式与宿主布局分开验证。[构建入口](../adaptation/build.md#原生目标与数据布局)
3. 在本作宿主接入文件、字体、存档、输入、画面和音频，补目标平台的前后台、内存与资源恢复事件。原生任务按上述所有权交接。
4. 通过现有发布清单和原生准备绑定本机制品。核对真实依赖与应用布局，再选择已经行为验证的兼容参照。[运行包](#运行包身份与兼容版本)
5. 全速播完真实录像并核对现有状态，单独测正常节拍实战帧时；实际房间覆盖开局、观战、结算、断线、保存和退出。受影响的 Web 继续验单线程路径。[完成条件](#推进与验收)

## 工程依据

ReallyPortable th07 的参考版本固定为已登记提交。它在同一组游戏源码上选择 Android 共享库、桌面程序和 Apple 应用资源，通过 SDL 接入设备。固定逻辑步进与画面呈现分别调度，音频由设备回调消费。后续接入优先复用仓库中的 SDL、miniaudio、libdatachannel 和已有平台工程。[构建](https://github.com/some100/th07/blob/7f16bd47c81abb3d10865022dcb722cd3e2cfb08/CMakeLists.txt) | [游戏步进](https://github.com/some100/th07/blob/7f16bd47c81abb3d10865022dcb722cd3e2cfb08/src/GameWindow.cpp#L55) | [音频回调](https://github.com/some100/th07/blob/7f16bd47c81abb3d10865022dcb722cd3e2cfb08/src/SoundPlayer.cpp#L365)

同作品确有迁移前的 x86 程序时，可用它对照运行行为。

工具链随配套 SDK 选择，验收登记实际编译器、CRT 和运行库，复用 CMake 缓存时核对工具链路径。当前 Windows 完整宿主以已验收的 MinGW-w64 SDK 为基线，Visual Studio 预设检查 MSVC 核心可移植性，用于发现游戏核心中的编译器专用操作。完整程序分别验收依赖和设备运行。[SDK 与线程退出](../../archive/native-platform-audit-20261130/README.md#工具链线程局部对象) | [当前构建](../../archive/native-platform-audit-20261130/README.md#th14-共用修复与来源历史)

本地 th09 的 Windows 构建补充工具链、运行库、输入及房间退出方面的经验。复用这些约定时核对目标架构、依赖版本及实际行为。[th09 开发指南](../../ports/th09/docs/DEVELOPMENT.md#windows-原生构建) | [回放与房间记录](../../archive/th09-windows-native-20261128/README.md)

### 共享边界与线程

| 职责 | 当前接入依据 | 实现要求 |
| --- | --- | --- |
| 游戏步进、RNG、录像输入、回滚 | 各作游戏核心与 common 联机逻辑 | 同输入检查逻辑帧、关卡、分数和状态。平台变化沿用同一行为契约。 |
| 窗口、事件、GL 上下文与画面提交 | SDL3 | 遵守接口的主线程约定。提交失败进入错误路径，成功提交才计数。 |
| 文件读取、解码、音频准备 | 现有资源与音频模块 | 独立任务可在工作线程准备数据，由所属模块按生命周期接入结果。 |
| 观战发送 | common 原生传输 | 有界队列按确认顺序发送，覆盖积压、终止、断线和销毁。 |
| 实时音频供给 | SDL 音频流、miniaudio | 核对独立设备节拍、命令所有权、暂停恢复与退出，测实际设备输出。 |

录像入口在标题加载任务完成后开放，再沿现有屏幕切换进入回放。th10 的标题加载负责退出启动签名图，普通版与多人版共用这一就绪判断。原生录像步进处理游戏音频命令与资源任务，设备回调独立混音。帧时记录主线程工作，设备供给另测。[入口与画面验证](../../archive/native-platform-audit-20261130/README.md#th10-录像启动与音频供给) | [当前设备边界](../../archive/native-platform-audit-20261130/README.md#th10-音频设备回调)

SDL3 的 `SDL_GL_SwapWindow` 返回成功与否，并要求在主线程调用。原生观战发送已有移出游戏线程的实测依据。音频、解码等任务按各自数据所有权评估，GL 线程安排遵守 SDL 的接口约定。[SDL 提交接口](https://wiki.libsdl.org/SDL3/SDL_GL_SwapWindow) | [th14 观战发送计时](../../archive/th14-windows-native-20261128/README.md#windows-房主观战发送计时)

上游 th07 关闭同步请求后会触发固定 60 帧的软件回退，候选改为按窗口显示模式安排画面截止时间，60 Hz 逻辑与预测独立运行。165 Hz 前台有效末段平均显示间隔约 6.06 ms。PresentMon 输入到显示中位数为上游同步请求版 27.59 ms、无同步高刷版 8.03 / 8.25 ms，提交到显示差约 19.8 ms。三轮 DXGI 同步间隔均为 0，此结果定位呈现路径差异，不能独立归因于 VSync，也不代表人物首次响应或物理输入延迟。[Windows 对照与测量边界](../../archive/android-pacing-20261207/README.md#windows-同源对照)

图形工厂将宿主创建失败传回入口。th10 两版核对有效句柄并释放失败的包装对象，未建成 GL 上下文时只清理窗口与 SDL，原始原因沿现有入口报告。[工厂](../../ports/th10/web/cpp/platform/GraphicsExports.cpp) | [失败与重开验收](../../archive/native-platform-audit-20261130/README.md#th10-图形初始化)

th09、th13 的 Web 构建也定义了 `TH_NATIVE_PLATFORM`。线程、文件和设备接线按实际宿主选择。th13 原生读取原版 PCM，Web 使用既有 OGG 资源契约。[宿主对照](../../archive/native-platform-audit-20261130/README.md#th13-音频设备回调)

Web 构建明确选择浏览器可用的共用网络单元，桌面辅助器由原生目标接入。[th13 构建边界](../../archive/native-platform-audit-20261130/README.md#th13-来源历史)

宿主与游戏模式分别选择。平台宏决定设备接入，普通版与多人版的功能宏决定状态和流程。th15 的多人专属字段及转场条件由 `TH15_MULTIPLAYER` 限定，同一 MP 目录的开发普通版、正式普通版与正式多人版分别验收。[构建与运行](../../archive/native-platform-audit-20261130/README.md#th15-来源历史)

Web 以浏览器兼容性和稳定性为准选择单线程 wasm32 与非共享内存，构建和组装只提供一套核心。原生采用 x64、arm64，不继承 Web 的线程数和地址宽度约束。Web 的启动、资源解码与恢复任务在同一运行线程中按现有异步队列执行。Windows、Linux、Android、Apple 等原生平台默认采用多线程，资源读取与解码、音频准备和网络发送按任务与设备边界安排。游戏状态、窗口与 GPU 资源沿现有所有权访问，工作线程在明确的加载或消息交接点提交结果。th14 的单人录像、双人 RTC、实战回滚、迟加入观战与保存录像在两种跨源隔离环境均通过，Wasm 堆均为 ArrayBuffer，Worker 创建数为 0。[当前构建与运行](../../archive/native-platform-audit-20261130/README.md#web-单线程接入) | [历史实验范围](../../archive/native-platform-audit-20261130/README.md#web-线程能力)

原生画面提交统一采用[按平台选择同步与节拍的约定](../adaptation/presentation.md#原生画面提交)。

th10 两版的图形缓冲上传复用 Web 已使用的逐批 `glBufferData`，移除原生专属的连续子区间更新与对应状态。该选择与单机、联机模式无关，绘制顺序和顶点数据不变。原生线程及生命周期继续由宿主管理。

th14 的原生键盘入口将按下事件保留到下一次游戏采样，持续按下仍读取 SDL 键盘状态。一次事件处理中同时收到按下和松开时，现有短按缓冲提供一个输入采样，失焦时一起清除。普通版与多人版复用相同规则，Web 沿用已有缓冲。

SDL 文件路径、设备回调及直接链接 GLES 的接入按 Emscripten 与原生宿主区分，具体系统 API 再限定到对应平台。当前 th09 发布入口生成单线程 Wasm，同源构建在正常与隐藏 SharedArrayBuffer 的浏览器环境均播完两份原版 demo，32,004 个游标及现有状态哈希与原生记录一致。该结果验收不依赖共享内存的单线程运行。[Web 构建参数](../../ports/th09/web/scripts/build-sdl.mjs) | [构建及逐帧比对](../../archive/native-platform-audit-20261130/README.md#th09-兼容版本分离)

SDL、RtMidi、libdatachannel 与 ENet 按各自接口接入。th08、th10、th11、th14、th15、th17 的十二个音频宿主在第三方头文件边界保存并恢复内联宏，应用已移除 `mincore` 链接，th10、th11 也移除了多余的 `winmm` 链接。ENet 的 Windows 后端使用 WinMM 计时，进程内存预算等系统接口由对应平台实现接入。[系统库与运行验证](../../archive/native-platform-audit-20261130/README.md#原生系统库依赖)

本地 TURN 辅助进程使用 SDL 3.2，录像上传与 th09 本机账户接口共用 libcurl。HTTP 组件可独立构建，Windows 系统代理选择留在平台接入中。应用组装完成后统一安装，运行库沿链接关系收集；ENet 等附带文件由所属组件声明。辅助器制品、实际转发及各平台 SDK 继续分别验收。[辅助进程](../../archive/native-platform-audit-20261130/README.md#原生辅助进程依赖) | [依赖文件约定](../../common/README.md#cmake-组件)

### 音频设备的线程与生命周期

th14、th17 的原生音频复用 th09 已使用的 SDL 设备回调。原生设备按需要的 PCM 帧数调用混音器，游戏线程在 SDL 流锁内提交播放、定位和音量变更。miniaudio 采用外部设备模式，内部线程关闭。混音器的并发访问由 SDL 流锁串行化。th09、th14 与 th17 共用这把锁，曲目、音效定义和游戏命令由各作品管理。Web 通过原有单线程队列补给。网页音效由 WebAudio 直接播放，测量 PCM 音效时须选择手动混音入口。[共用流锁](../../common/include/eagler/audio/SdlStreamLock.hpp) | [th17 设备](../../ports/th17/web/cpp/sdl/AudioDevice.cpp)

- SDL 调用回调时已经持有流锁。读音乐文件和初始化解码器在锁外进行，声音接入混音器时才持锁。暂停、恢复及销毁设备也在流锁外执行，避免设备线程与游戏线程以相反顺序等锁。
- 回调绑定创建它的混音器实例。重开设备时，旧流销毁并等到回调退出，才释放声音、解码器和引擎。回调写入的计数也在取样时复制，调用方读取同一份快照。
- th11、th15、th17 打开设备时仍会为 WebAudio 上传准备音效 PCM，分别覆盖最多 56、77、80 个声部，原生上传接口直接返回。该工作发生在加载阶段，启动与首次混音的成本尚未分段测量，实战帧时单独统计。[音效上传接口](../../common/include/eagler/audio/WebSfx.hpp)
- th14 在主线程接管后台准备的混音器后绑定回调。多人版的外层音效增益受同一流锁保护。跨曲恢复先移出停止的声音节点，在锁外准备压缩数据与解码器，再接回混音器。后续定位或切歌释放缓存。Windows、Linux x64 两版已验证独立供给、暂停恢复、接管与重开，Windows 两个程序的单人流程还通过实际 Continue。Linux 界面操作、可听音质与设备中断继续验收。[设备与 PCM 验收](../../archive/native-platform-audit-20261130/README.md#th14-音频设备回调) | [后续输入与 Linux 验收](../../archive/native-platform-audit-20261130/README.md#th14-原生输入与-linux-设备回调)
- th14 的 Web 异步音频恢复携带请求版本，等待设备恢复后核对当前请求与页面状态。后续暂停、停止或新恢复使旧请求失效。[异步恢复对照](../../archive/native-platform-audit-20261130/README.md#th14-共用修复与来源历史)
- th13 的自有混音器复用 SDL 流锁，设备回调消费 PCM，主线程处理游戏命令及多人确认音效。当前曲目与灵界配对曲目在锁外读取，再交给混音器。按真实资源计算，曲目缓存的稳态载荷上界为 39.42 MiB，换曲准备时的保守上界为 78.83 MiB。回调绑定自身实例，设备销毁完成后再释放混音数据和公开音量状态。[两端 PCM、设备与房间验收](../../archive/native-platform-audit-20261130/README.md#th13-音频设备回调)
- th15 的音乐命令在主线程处理，文件读取和解码器准备在流锁外完成，接入引擎及整批音效应用时持锁。设备回调只操作所属混音器，主线程读取统计快照和错误。观战静音与输出清理使用同一把锁。Windows/Linux 两版已验证独立供给、暂停恢复、重开和错误发布，Web 音频目标文件逐字节相同。[设备与房间验收](../../archive/native-platform-audit-20261130/README.md#th15-音频设备回调)
- th11 缺省音乐的虚拟游标随 PCM 补给推进，资源写入通知触发主线程补齐。文件和解码器在流锁外准备，接入前取得最新游标并恢复暂停、淡出。原生设备错误由主线程交回现有更新失败路径。多人版沿用自身的无变调混音与音效诊断。Windows/Linux 两版的 PCM、设备交接、完整回放与实际房间已验证。[设备与房间验收](../../archive/native-platform-audit-20261130/README.md#th11-音频设备回调)
- th10 两版的 `Lock` 返回游戏侧 PCM 暂存区，`Unlock` 在共用流锁内发布更新段，复制声部共用已发布存储。设备回调按最多 1,024 帧切片混音并累计通知，原有游戏任务负责文件、解码、游戏命令及约 4 秒音乐环的补齐。miniaudio 成功短读产生的静音尾部按完整请求交付。多人版分别处理调用方暂停和定位静音，恢复输出时同时核对两者。原生按缓冲区语义识别音效，定位时停止已有声部并抑制跳过帧的新声部，带通知的音乐流继续推进。[缓冲区与通知](../../ports/th10/web/cpp/sdl/AudioHost.cpp) | [PCM 与设备验收](../../archive/native-platform-audit-20261130/README.md#th10-音频设备回调) | [定位回归](../../archive/native-platform-audit-20261130/README.md#th10-原生定位音效)

th17 的旧宿主在游戏线程等待 250 ms 时停止补给。Windows 和 Linux x64 两版现已验证游戏线程停顿、设备暂停、恢复与重开，手动混音的 120 个 PCM 块逐块匹配各自旧版。Windows 普通版在 WASAPI 上以游戏音乐音量 0 验证了回调推进和退出，可听音质、首声音延迟及移动设备中断恢复尚待实机测量。[输入与运行证据](../../archive/native-platform-audit-20261130/README.md#th17-音频设备回调)

### 网络协议与实现

原生房间的公开接口使用标准 C++ 类型。大厅与观战归独立的 `eagler::native_room_services`，玩家房间自动接入，作品调用不变。`NativeRoomSocket` 收发文本、二进制消息并在析构时释放未读队列。SDK 的配置、候选、描述、证书及关闭逻辑留在原生实现内，libdatachannel 是组件的私有依赖。直接使用 SDK 的测试单独链接它，游戏负责协议打包。[组件与依赖](../../common/README.md#cmake-组件) | [分层与验收范围](../../archive/native-platform-audit-20261130/README.md#独立大厅与观战服务)

观战输入、游标和检查点的格式由游戏与共用协议负责。当前原生观战流和房间信令使用 libdatachannel 的 WebSocket，浏览器使用 WebSocket 接口，两端交付相同的应用消息，传输经过 TCP、可选 TLS 与 WebSocket，未使用 ICE。libdatachannel 不定义观战消息格式，替换原生 WebSocket 实现时沿用这些消息及顺序、反压、取消和关闭约定。[th09 观战流](../../ports/th09/desktop/SpectatorStream.cpp) | [共用观战传输](../../common/platform/native/netplay/NativeStagePeerTransport.cpp) | [浏览器观战传输](../../common/platform/web/netplay/BrowserPeerTransport.cpp)

TLS 证书链与主机名由 SDK 校验，Windows 宿主提供系统根证书，证书不可用时拒绝连接。Windows 房间构建要求包含校验补丁的 SDK，已有运行包需随 SDK 重建并按候选验收。[依赖接入](../../common/third_party/libdatachannel/README.md) | [证书与关闭验收](../../archive/native-platform-audit-20261130/README.md#原生-websocket-证书校验)

th09 的 [MatchServices](../../ports/th09/desktop/MatchReplayUpload.cpp) 配对授权和文件，复用 HTTP 服务处理地址与重试。[RoomService](../../common/include/eagler/netplay/RoomService.hpp) 通过原连接交付回执。上传函数可能从连接或游戏线程调用，任务拥有数据，后台完成时只提交回执。默认连接入口关闭此能力。[房间接口](../../common/include/eagler/netplay/NativeRoomTransport.hpp) | [行为与构建验收](../../archive/native-platform-audit-20261130/README.md#th09-宿主录像上传)

玩家的 WebRTC DataChannel 需要兼容浏览器的 SCTP、DTLS 与 ICE 协议栈。libdatachannel 提供这一实现，其他兼容实现也可承载相同的应用消息。其 ICE 后端可选择 libjuice 或 libnice。libnice 本身负责 ICE，并引入 GLib 依赖，单独使用时还需接入 DTLS、SCTP 与 DataChannel 协商才能连接浏览器。后端选择按目标网络能力与交付成本验收，现有 libnice 混合平台结果见下表。[DataChannel 标准](https://www.rfc-editor.org/rfc/rfc8831.html) | [后端选项](https://github.com/paullouisageneau/libdatachannel/blob/master/BUILDING.md) | [libnice](https://libnice.freedesktop.org/)

待开局记录由大厅中的原玩家席位持有，临时断网沿用已有重连宽限期。观战接入期限与玩家加载期限分别管理，玩家离房或双方返回后及时释放记录。[共用中继约定](../../services/relay/docs/protocol.md#等待室消息) | [Web 与原生慢启动验收](../../archive/native-platform-audit-20261130/README.md#th14-慢启动与中继清理)

th14 的纯延迟房间通过模式关闭回滚。Start 请求中的 `predictionLimit` 按游戏能力校验，原生运行描述中的预测窗口按所选模式设为 0。接入时分别处理启动参数校验与实际运行配置。[现有启动校验](../../services/relay/src/netplay-relay.mjs) | [实际房间范围](../../archive/native-platform-audit-20261130/README.md#th14-原生输入与-linux-设备回调)

th10 的实战断线先完成既有连接恢复，再由原生入口返回房间。本地结算继续处理接收与会话退役，连接结束时沿用已生成的结果菜单。[运行时边界](../../ports/th10-mp/web/cpp/multiplayer/NetplayRuntime.cpp) | [实际强退与界面验收](../../archive/native-platform-audit-20261130/README.md#th10-断线恢复与原生界面)

原生自适应路径的活跃状态由现有会话状态提供，等待远端输入时继续探测，观战、回放和结算时关闭。th08-mp、th10-mp 在网络 Pump 前经 Stage 转交该状态，沿用各自路径确认策略。[th08 接线](../../ports/th08-mp/web/cpp/multiplayer/NetworkConnection.cpp) | [th10 接线](../../ports/th10-mp/web/cpp/multiplayer/NetplayRuntime.cpp)

### 运行包身份与兼容版本

原生准备沿用发布文件校验，并在启动前确定下列结果。现有 Web Runtime generation 继续按 HTML 入口及其文件集合工作，原生入口按自己的目标平台选择。

| 责任 | 接入依据 | 原生准备要求 |
| --- | --- | --- |
| 安装文件完整性 | `release-manifest`、`deployment.json`、文件大小与 SHA-256 | 校验实际安装文件，记录程序、随包运行库及外部系统依赖的范围。复用现有流式读取与发布清单。 |
| 产品、目标及启动入口 | 产品目录、CMake 目标和安装结果 | 核对产品模式、目标平台与架构，入口须属于已验证文件集合。安装器保留目标平台的入口执行权限。通用发布校验器将这些字段视为来源元数据，原生适配负责选择及约束。 |
| 同房和录像兼容版本 | 各作游戏 ABI、构建字及实际行为验收 | 兼容声明绑定已经验证的制品。文件集合哈希用于标识集合，源码指纹用于发现输入变化；两者都不能独立证明跨平台游戏行为一致。 |

同一作品按联机行为协议准入。输入编码、同步包格式、确定性模拟规则和状态校验约定一致时，允许不同平台和构建版本同房。仅调整界面、打包或显示调度时，复验相同输入的逐帧结果和跨包握手后沿用协议。改变同步语义时更新协议身份。

本机先校验制品，再用行为协议身份完成准备、开局与信令校验。传输能力按实际席位另行检查。全原生房允许支持和关闭 WebRTC 的构建通过原生通道互联，混合房须具备所需的浏览器互通能力。原生宿主用同一准备结果核对房间与录像，游戏层继续执行已有 ABI 和回放检查。宿主采用的协议身份应来自已准备制品，不能由收到的房间或录像反向决定。

原生准备核对 CMake 安装回执中的编译目标和最终入口，C++ 宿主再核对 Windows/Linux 文件及实际模块。每个目标有各自 `releaseId`，原生制品集合使用 `generation`。发布配方可显式选择已准备的原生包或冻结的网页程序作为兼容参照，房间使用另行确定的 `runtimeGeneration` 与游戏构建字。工具复用现有文件校验，并将参照绑定到新制品集合；未选择参照的包按精确集合准入。原生参照的准备与运行均可独立于网页构建。[准备流程](../adaptation/build.md#原生运行包准备) | [参照与实际房间](../../archive/native-platform-audit-20261130/README.md#th09-兼容版本分离)

Linux 校验期间持有运行程序的文件句柄，避免模拟器路径别名混入宿主文件属性。th08、th10 多人版的 Linux CI 从已准备目录进入初始化，同时检查不同文件入口的拒绝行为。[实现](../../common/src/io/NativeRuntime.cpp) | [入口检查](../../tools/ports/check-native-entry.mjs)

文件别名通过共用文件身份接口识别。Windows 实现封装文件 ID 查询，公共头文件只暴露标准 C++ 类型；录像、诊断输出与运行程序校验复用该接口，覆盖扩展名不同的硬链接。[文件身份](../../common/include/eagler/io/FileIdentity.hpp) | [Windows 整包入口验收](../../archive/native-platform-audit-20261130/README.md#windows-文件身份识别)

th09 桌面房间宿主持有 `NativeLobby`，负责房间会话、开局和线路偏好。大厅和局内浮层共用 ImGui。本机 `Host` 校验 th09mp 安装文件并取得兼容代号和构建号，供准备、开局、观战和 UDP 直连使用。[本机校验](../../ports/th09/desktop/Host.cpp) | [桌面房间宿主](../../ports/th09/desktop/RoomLobby.cpp)

Relay 的 `runtimeGeneration` 原本用于精确冻结程序准入，th09 的游戏握手另使用 96 位构建字，th11、th15 使用四个 32 位字。网页参照同时绑定冻结程序代号与实际 Wasm 的构建字，原生参照从已校验包取得这两个值，沿用 Ready、Start、信令及游戏协议。各新增制品按实际行为验收登记兼容范围。

th14 接收共用玩法修复时，沿用录像自带的规则版本。普通录像通过既有 USER 扩展声明激光规则，未标记的原版录像使用旧规则。多人房间复用 32 字节描述的版本字节：版本 1 使用旧回退，版本 2 使用有界回退，既有游戏 ABI 哈希随描述变化。描述编解码独立于 SDL 和传输 SDK，由原生与 wasm32 共用。观战检查点的外层版本独立管理。构建身份校验继续生效，规则兼容与跨构建准入分别验收。[编码与规则](../../ports/th14-mp/runtimes/th12/th12_web/cpp/multiplayer/RoomSetupTh14.cpp) | [来源与回归](../../archive/native-platform-audit-20261130/README.md#th14-共用修复与来源历史)

th08、th10、th11、th15 多人入口核对房间外层 `runtimeGeneration`，th08 另核对四个构建字。th10 默认回滚沿用不含构建字的版本 3 封套，版本 4、5 再比对四字；重读房间使用本次启动校验的本机身份。[入口与房间回归](../../archive/native-platform-audit-20261130/README.md#th08th10-原生准备入口)

其余宿主与桌面外层目录准备继续迁移。外层房间配置携带完整程序代号，旧目录准备仍按目录字段选包，桌面壳集成按独立构建验收。同架构不同 ABI、外部系统依赖和其他应用布局继续按目标 SDK 接入。

## 当前问题与进度

表中“源码确认”表示已追到实际构建或运行入口，“旧产物实测”表示证据来自记录内的既有程序。“待验证”表示影响还需要相应平台、故障条件或设备验证。处理完成时在本表更新结果及证据链接。

| 优先级 | 问题 | 当前状态 | 下一步与完成条件 |
| --- | --- | --- | --- |
| 先处理 | 工具链的线程局部对象析构错误 | 旧 UCRT64 SDK 已独立复现，新 x64 SDK 通过实际回归 | GCC 15.2 与 CRT 13 的组合在线程退出时读到已释放对象。GCC 16.2、CRT 14 及配套标准库重建 th14 与 C++ 网络依赖后，通过调试堆下的 RTC 上传、40 项 HTTP 回归、录像和三端退出。旧 SDK 产物及其他架构继续迁移，头文件搜索目录也按选定 SDK 隔离。[对照与覆盖范围](../../archive/native-platform-audit-20261130/README.md#工具链线程局部对象) |
| 先处理 | 原生平台的交换间隔与启动校验 | 已接入 17 个候选入口，th11、th12 两端已验证；th13、th14、th16、th17 的 Linux x64 与 arm64 入口各通过四项检查 | 原生入口共用 SDL 交换间隔检查，当前 Windows 请求 0，其他原生平台请求 1。下列离屏结果来自原交换间隔 0 的构建，非 Windows 实体显示需按新默认复验。th11、th12 的 Windows 与 Linux 离屏运行读回 0，Windows EGL 窗口最小间隔为 0。其余作品及真实显示器后端按各自构建复验。th13、th14、th16、th17 的离屏运行读回 0，预载库在第 300 次呈现注入失败时均以非零退出码结束，别名、数据目录缺失与参数错误三项同样通过；GLX 没有交换间隔扩展时照常启动。[共用检查](../../common/include/eagler/presentation/SdlSwapInterval.hpp) \| [复测记录](../../archive/native-platform-audit-20261130/README.md#原生-sdl-复测) \| [四项检查](../../archive/native-group-th13-th14-th16-th17-20261204/README.md#宿主运行包身份与入口门禁) |
| 先处理 | 提交失败的错误传递 | 17 个候选已接入检查，13 个 Windows 候选通过故障对照 | th08、th09、th10、th11、th13、th14、th15 的 13 个候选在第 300 次提交失败时均报告原因、返回 1，成功提交数为 299。宿主同时覆盖实时循环与独立录像入口，干净包另通过真实录像和房间回归。th12 已有 Linux 故障证据，th12、th17 的 Windows 窗口故障继续验收。[提交约定](../adaptation/presentation.md#原生画面提交) \| [前后对照](../../archive/native-platform-audit-20261130/README.md#呈现错误与长帧复核) \| [th14 故障复验](../../archive/native-platform-audit-20261130/README.md#原生系统库依赖) |
| 先处理 | 计时输出能够覆盖输入录像 | 16 个目标重建及别名入口检查通过 | 复用共用平台文件标识，解析参数和写入前均检查，写入检查包含最终关闭结果。16 个目标的同路径、硬链接共 32 项入口检查通过。Windows th12、th14 各 7 项场景及 Linux th12 的 4 项别名场景通过，录像哈希未变。Linux th12、th09 和 th10 多人版在完整回放后写满输出均返回 1，输入录像未变。其余入口的写入故障继续验收。[共用校验](../../common/include/eagler/io/OutputPath.hpp) \| [复测证据](../../archive/native-platform-audit-20261130/README.md#录像输出路径) \| [写入故障](../../archive/native-platform-audit-20261130/README.md#录像输出写入故障) |
| 持续验证 | 观战后台发送与末尾消费 | 共用发送器与 th09 两端续局、积压重试已有回归 | `NativeSpectatorSender` 统一有界队列与线程销毁，各作负责打包与终局消费。Stage 结算覆盖有序状态包、2 MiB 录像及关闭、释放、取消，Windows x64 th14、th09 已有自然结算和退房证据。th09 的计时优先、输入及尾包在 Windows/Linux 逐字节一致，单局自然结算时两种观战均完整消费第 11,122 帧末尾并正常退房。实时续局和同帧暂停重试中，原生与网页均播完旧输入才切场，暂停、积压和续局迟加入已有实际房间证据。th13-mp、th14-mp、th17-mp 的迟加入观战在本机房间消费到自然结算末尾，暂停、回看与直播逐项断言，观战窗口抓屏留档。各作按平台与实际场景验收。[末尾交付](../../archive/native-platform-audit-20261130/README.md#原生房间复测) \| [th09 自然结算](../../archive/native-platform-audit-20261130/README.md#th09-自然结算与末尾观战) \| [续局边界](../../archive/native-platform-audit-20261130/README.md#th09-续局末尾消费) \| [两端重试](../../archive/native-platform-audit-20261130/README.md#th09-两端重试接入) \| [th13–th17 多人版房间](../../archive/native-group-th13-th14-th16-th17-20261204/README.md#房间开局迟加入观战自然结算断线退出录像回放) |
| 先处理 | RTC 未读队列阻塞连接销毁 | 共用原生层已修复，Windows 与 Linux 回归通过 | 结果菜单停止消费后，SDK 收包线程可能阻塞在满队列上，销毁线程继续等待回调锁。关闭时先停止数据通道并消费遗留消息，再释放连接。独立双端测试在修复前超时，修复后通过 Windows 30 轮及 Linux 5 轮。实际 x64 房间停留结果菜单 110 秒后，三端约 0.4 秒正常退出。[源码与复验](../../archive/native-platform-audit-20261130/native-peer-close-validation.json) |
| 先处理 | WebSocket 未读队列阻塞关闭 | 房间、观战与大厅共用关闭入口，两端满队列检查通过 | 关闭前切换为消费回调。`NativeLobby` 先结束轮询线程，再关闭目录与房间连接。实际大厅公开入口的旧实现超时，新实现连续三轮正常销毁，Windows/Linux 的共用 CMake 回归均通过。[传输对照](../../archive/native-platform-audit-20261130/README.md#th09-原生平台接入) \| [大厅验收](../../archive/native-platform-audit-20261130/README.md#原生大厅准备) |
| 先处理 | 原生命令行未处理开局测量终态 | th08、th10、th11、th12、th15 宿主已修复 | 共用测量耗尽重试后，由原生入口输出原因并返回已有房间。th08、th10、th11、th15 的实际双人丢包对照均复现旧版停于第 0 帧，新版约 16–20 秒回房；干净包另通过双人开局、迟加入观战及三端退出。th08 普通版代码与数据未变。th12 另有 537 个共同游标状态哈希对照。[源码及前后对照](../../archive/native-platform-audit-20261130/README.md#原生开局终态与网络实验) |
| 先处理 | Windows 重复安装跳过不完整运行库 | 共用安装组件已修复，17 个候选复验通过 | 安装完成前按来源内容修复程序与所收集的动态库，并核对最终哈希。17 个目标的同时间戳空 SDL 库及截断程序共 34 项恢复正确内容，程序哈希未变。独占锁定时返回失败，解锁后恢复安装；清单、重复安装、strip 及原有拒绝条件通过检查。修复包从实际入口播完真实录像。[安装完整性证据](../../archive/native-platform-audit-20261130/README.md#安装目标完整性) |
| 先处理 | 长录像中的连续实战长帧 | th14 第五、六关历史超限均未在原游标稳定复现 | 从第五关进入的长录像有 27 个实战采样达到 16.67 ms。最终安装包单独播完第六关，19,769 个实战采样最高 9.95 ms，历史 159.65 ms 停顿的游标为 1.23 ms。定位时连同入口、制品和实战区间复验。[逐关帧时](../../archive/native-platform-audit-20261130/README.md#th14-第五关至结算) |
| 先处理 | 原生回放节拍与完成契约 | th17 联机版已对齐已有回放约定，其他入口继续核对 | 全速实战按固定时间步消费录制输入，呈现与耗时使用实际时钟。th17 同一份 1,709 帧多人录像由 31.7 秒缩短至 5.19 秒，修改前后正常节拍及新全速的 1,657 个实战游标一致。正常节拍 P99 为 3.17 ms，最大 6.36 ms，均低于 16.67 ms。完整消费才返回成功，提前关闭返回失败。[源码与前后对照](../../archive/native-platform-audit-20261130/native-runtime-matrix-validation.json) |
| 接入下一平台时 | 命令行依赖 Windows 参数重建 | th17 两版与 th11 多人版已修复并从实际入口验证 | `main` 将收到的 `argc/argv` 传给 SDL。th11 另分开资源虚拟路径与命令行文件路径，Windows/Linux 均从真实入口播完录像。th10 多人入口随平台迁移复验。[调用约定](https://wiki.libsdl.org/SDL3/SDL_RunApp) \| [th11 证据](../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入) \| [th17 证据](../../archive/native-platform-audit-20261130/README.md#th17-原生平台接入) |
| 接入下一工具链时 | 编译器接线与依赖 SDK 配套 | 核心 CI 按作品分五组并行，th13、th14、th16、th17 的七个目录纳入 Windows/Linux x64、arm64 检查；七个核心目标通过 Windows/Linux x64、arm64 CI，th10、th15 两版在四种系统与架构组合通过 60 项 Release/Debug 参考检查 | 完整 arm64 SDL 宿主沿 QEMU 验证，Windows 完整宿主使用已验收的 MinGW-w64 SDK。th08、th10 多人版及 th09 当前候选另通过后台回放与六组原生房间，完整显示与物理音频设备继续验收。[runner 验收](../../archive/native-platform-audit-20261130/README.md#原生-ci-runner-验收) \| [原语接线](../../archive/native-platform-audit-20261130/README.md#编译器原语与-softfloat) \| [后台验收](../../archive/native-platform-audit-20261130/README.md#windows-后台回放与房间)。其他组见 [th14](../../archive/native-platform-audit-20261130/README.md#th14-渲染接口与编译器)和 [th17](../../archive/native-platform-audit-20261130/README.md#th17-原生平台接入)。 |
| 接入下一平台时 | 工具链、依赖和架构判断耦合 | th08、th10、th11、th12、th13、th14、th15、th17 两版 Linux 已运行 | th08、th11、th13、th14、th15、th17 的十二个入口共用编译策略、架构识别和 GLES 包接线。th11 经运行时引用迁移后通过 Windows/Linux x64 回放及各自 RTC 房间。th10 两版也已改用共用编译策略与 GLES 接线，Windows x64 完整程序通过录像回归，Linux 普通版已播完 Extra 与六关输入，多人版完整消费 2,499 帧录像。[th10](../../archive/native-platform-audit-20261130/README.md#th10-整作原生位宽) \| [th11](../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入) \| [th13](../../archive/native-platform-audit-20261130/README.md#th13-原生平台接入) \| [th14](../../archive/native-platform-audit-20261130/README.md#th14-linux-原生入口) \| [th15](../../archive/native-platform-audit-20261130/README.md#th15-原生平台接入) \| [th17](../../archive/native-platform-audit-20261130/README.md#th17-原生平台接入) |
| 接入下一平台时 | 运行制品依赖环境中的 DLL 搜索顺序 | 17 个 Windows 候选统一安装，真实入口已分组复验 | 共用 CMake 收集程序与运行库。初次安装矩阵核对 9 个 x64、8 个 x86 目标的 DLL 架构，随后 th10、th11、th15、th17 两版均已迁移并实测 x64 包，当前 17 个 Windows 目标都有完整 x64 程序运行记录。15 个目标从含中文与空格的安装路径播完真实录像，观察到的收集依赖均从包内加载。th08、th11、th17 的实际 RTC、观战操作与三端退出通过，th09 以真实数据和字体启动后正常退出。各平台按实际依赖交付方式验收。[运行包矩阵](../../archive/native-platform-audit-20261130/native-runtime-matrix-validation.json) |
| 接入下一平台时 | 运行时指针参与固定的 32 位布局 | th10 两版 Windows/Linux x64 录像通过 | 文件偏移、数值标识与宿主指针分别处理。th10 的 SHT 目录采用固定宽度偏移，文本字符串按宿主指针宽度传递，存档字节从固定设置记录定位。运行时对象采用宿主布局，文件格式断言持续生效。Extra 的既有状态字段与原版 JIT 参考一致，多人录像的既有诊断状态哈希与 Web 一致。实际房间、设备与其他工具链分别验收。[th10 整作接入](../../archive/native-platform-audit-20261130/README.md#th10-整作原生位宽) \| [th11](../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入) \| [th14](../../archive/native-platform-audit-20261130/README.md#64-位引用链路) |
| 接入下一平台时 | 原生能力按平台接入 | Linux 回放覆盖九作，专有联网能力继续按平台验收 | th08 通过 RtMidi 接入 MIDI，th12、th13、th14 已有普通与多人录像和房间证据。th11 两版分别通过实际回放，Linux 双人 RTC 正常退出，普通版的 4,962 条实战游标及末分与 Windows、旧 x86 一致。th17 两版的 7,912、1,657 个共同实战游标及分数一致，多人录像另有 1,671 个共同帧的 RNG 与世界哈希对照。th09 的两份原版 demo 在两端完整回放，16,002 条顺序记录的游标、双端分数和已有状态哈希一致。th15 两版另对照 6,268、1,756 个实战采样，新房间的 2,211 帧录像在两端完整消费，2,209 个实战游标与分数一致。Linux 双人 RTC 与 Windows 迟加入观战通过，跨主机玩家 RTC 继续验收。th10 普通版的 Extra 与六关输入分别对照 39,112、84,959 个游标的关卡、分数和 RNG，多人版 2,499 帧既有诊断哈希也与 Windows 相同。各作实际能力、输入和构建范围随证据登记。SDL 辅助进程宿主与 libcurl HTTP 已接入 Windows/Linux，辅助器制品及实际转发继续验收。[th11](../../archive/native-platform-audit-20261130/README.md#th11-原生平台接入) \| [th12](../../archive/native-platform-audit-20261130/README.md#th12-linux-联机入口) \| [th13](../../archive/native-platform-audit-20261130/README.md#th13-原生平台接入) \| [th14](../../archive/native-platform-audit-20261130/README.md#th14-linux-原生入口) \| [th17](../../archive/native-platform-audit-20261130/README.md#th17-原生平台接入) |
| 接入下一平台时 | 回滚内存预算依赖宿主统计口径 | Windows 与 GNU Linux 已分别接线，设备预算待校准 | th14 原生沿用 1,280 MiB 保护线与 144 MiB 检查点预算。Windows 读取进程私有提交量，GNU Linux 读取分配器统计，两者覆盖范围不同。按实际设备与检查点峰值核对预算，验证内存不足时的回收和等待。Linux 离线录像未覆盖预测检查点。[实现与范围](../../archive/native-platform-audit-20261130/native-th14-linux-validation.json) |
| 接入下一平台时 | 图形后端选择分散 | 15 个 Windows 入口统一选择已链接 GLES，th08、th09 复用到 Linux | 直接链接 GLES 函数的入口曾在 SDL 默认 WGL ES 上下文中启动失败。现于 SDL 初始化前选择对应驱动，15 个目标重建通过，th13、th14 四个运行包已实播。th08 两版已移除手工查找 EGL.dll 的接线，在 SDL 初始化前使用相同的共用驱动选择。th12 通过 SDL 动态解析函数，沿用已有 GLES 与桌面 GL 尝试。继续核对目标驱动的着色器、扩展与批次上传，回读实际画面并测提交时间。[驱动选择与复验](../../archive/native-platform-audit-20261130/README.md#windows-运行包) \| [th12 后端选择](../../ports/th12/portable/sdl/Application.cpp) \| [th17 批次回归](../../archive/th17-windows-native-20261128/README.md#windows-贴图) |
| 接入下一平台时 | 应用生命周期缺少共同接入约定 | 源码确认接线差异，待设备验证 | Windows 候选主要处理窗口失焦，所查 th12、th14、th17 入口未接完整的移动端前后台、低内存及设备重建流程。参考仓库 th07 的 SDL 应用事件，覆盖清输入、暂停音频、停止提交、恢复节拍和资源恢复。[th07 事件](../../ports/th07/src/main.cpp) \| [SDL Android 生命周期](https://wiki.libsdl.org/SDL3/README-android) |
| 持续整理 | 相同平台实现沿普通版与联机版复制 | th11、th13、th14、th15 来源已接收 | 按实际调用方收敛平台边界。四作经双父合并保留来源历史，普通版独有提交数均为 0。th13 本轮 Windows/Linux 完整回放、各自 RTC 房间及 Web 普通页面、双人和三人 RTC 已验收。[th13 来源与范围](../../archive/native-platform-audit-20261130/README.md#th13-来源历史) \| [目录同步](../adaptation/port-sync.md) |
| 待处理 | th12、th14 目录历史投影 | 当前分支在旧合并缺少目录来源锚点 | 投影工具在 `67522639a5c` 报未锚定目录历史，相关引用未改写。由对应组核对导入记录与目录归属。[投影工具](../../tools/ports/project-history.py) \| [th12 来源](../migration/th12-eagler-20261020.json) \| [th14 来源](../migration/th14-eagler-20261113.json) |
| 待处理 | th15 普通 Web 回放的完成状态 | stage=0 可打开录像，末帧完成标志未发布 | 正式普通构建以 demo2 运行 12,000 步，游标停在 6,268、声明总量 6,269，结束标志为 0。普通源与合并前 MP 的宿主判定相同。沿已有回放结束与暂停接口核对完成状态，游戏末帧行为按原有规则处理。[输入与复现](../../archive/native-platform-audit-20261130/README.md#th15-来源历史) |
| 持续整理 | 原生资源入口和功能选择分散 | th11 文件读取、th09 字体加载已修复，其余按入口核对 | th11 两版共用限额 SDL 读取，资源调用先解析虚拟路径，命令行直接使用本机路径。th11 原生多人构建关闭练习，网页普通构建可单独启用；th17 原生构建关闭练习适配。来源合并按实际构建选择功能，平台资源、存档产品名、字体与导入入口逐项核对。[共用读取](../../common/include/eagler/io/SdlReadFile.hpp) \| [th11 构建选择](../../ports/th11-mp/docs/DEVELOPMENT.md#普通版修改同步) \| [th17 构建](../../ports/th17/CMakeLists.txt) \| [th09 字体](../../archive/native-platform-audit-20261130/README.md#th09-字体读取与生命周期) |
| 待验证 | 发送线程取消与销毁的时间上界 | Windows TLS 反压与双向满队列已验收，跨平台上界继续验证 | 先结束观战发送线程，再退役玩家传输与关闭观战连接。反向顺序的对照程序复现堆损坏，当前顺序 30 轮未出现。完整补发、取消、断线及 15 秒期限退出均通过，TLS 计时另包含 Stage 析构和连接线程等待。接收队列满且发送受阻时仍正常退出。各平台 SDK 上界和实际游戏房间分别验收。[传输生命周期与范围](../../archive/native-platform-audit-20261130/README.md#原生房间复测) \| [TLS 结果](../../archive/native-platform-audit-20261130/native-spectator-backpressure-validation.json) |
| 待验证 | th09 游戏内偶发长帧 | 主线合并包通过两份原版 demo 和一轮 60 帧对照 | 全速逐帧结果与 Linux x64 基线一致。demo0 在隔离桌面按正常节拍回放，7,995 个实战采样的工作耗时 P99 为 3.88 ms，最大 9.97 ms。可见窗口与实际显示间隔继续验收。[主线对齐复测](../../archive/native-platform-audit-20261130/README.md#2026-12-12-主线对齐后的-th09-复测) \| [历史分段](../../archive/native-platform-audit-20261130/README.md#th09-原生长帧分段) |
| 持续验收 | th10 完整宿主帧时 | 当前 Windows x64 MP 包完成后台全速及正常节拍回放 | 2,499 帧录像在两种节拍的 2,498 个实战游标及既有哈希均匹配参考。后台正常节拍 P99 为 5.23 ms，两个孤立超限位于游标 1、4，最大 95.33 ms，原因未确认。普通版新候选的完整 Extra、实体显示及音频另验。Linux 两份普通录像及多人录像已有有序状态对照，交换间隔为 0。[当前后台记录](../../archive/native-platform-audit-20261130/README.md#windows-后台回放与房间) \| [定位与 Linux 记录](../../archive/native-platform-audit-20261130/README.md#th10-原生定位音效) |
| 持续验收 | 音频供给依赖游戏帧 | th12 两版待迁移 | th08 已有 SDL 回调，th09、th10、th11、th13、th14、th15、th16、th17 已验证独立供给。th16 的离线混音与迁移前逐块相同。th10 两版的 Windows/Linux PCM、暂停恢复与重开通过，实际 WASAPI 验证 250、600 ms 游戏线程停顿时继续供给。th10 房间完整交互、音质与设备丢失继续验收。[设备所有权](#音频设备的线程与生命周期) \| [th10 范围与证据](../../archive/native-platform-audit-20261130/README.md#th10-音频设备回调) |
| 接入下一平台时 | ICE 后端能力未纳入原生交付约定 | libnice 两端已通过 th12 混合平台房间，能力矩阵继续验收 | SDK 的 libnice 后端在 Windows/Linux 默认配置下选中 UDP，完成开局、射击、迟加入观战与三端退出。玩家 147 个共同状态及观战 135 个共同状态一致。Windows 包含 31 个文件、约 48.1 MiB，基线 libjuice 包为 9 个文件、约 32.5 MiB。目标平台继续验收 TURN、代理与 NAT4，生产默认后端沿用基线。[SDK 与实验范围](../../archive/native-platform-audit-20261130/README.md#原生开局终态与网络实验) |
| 持续验收 | 原生自适应路径的活跃状态接线 | th08、th09、th10 已接入，其余 Stage 宿主待接线 | Stage 转交现有活跃状态接口，th08-mp、th10-mp 使用玩家会话状态，等待输入时继续恢复，观战、回放与结算关闭。真实 RTC 在普通与受信任 TLS 连接下均通过非活跃、活跃的往返切换，确认策略与有序应用消息保持一致。游戏实际房间及其余宿主继续验收。[th09 接线](../../ports/th09/web/cpp/sdl/Application.cpp) \| [对照与范围](../../archive/native-platform-audit-20261130/README.md#原生路径活跃状态) |
| 先处理 | 制品集合与游戏兼容版本耦合 | 公共准备已分离参照身份，th09 两类参照均通过实际房间 | 制品集合更新与兼容声明分别核验。网页参照通过 Windows 原生／网页 RTC 玩家及原生迟加入观战，原生参照通过新旧 Windows 程序的实际 Ready、Start 和 RTC。各作具体参照发布、桌面壳接入及跨 ABI 行为继续验收。[声明及边界](../../archive/native-platform-audit-20261130/README.md#th09-兼容版本分离) |
| 先处理 | 原生准备缺少产品、目标与入口约束 | th08、th09、th10、th11、th15 的 Windows/Linux x64 入口已接入，th08、th10 另通过 Linux arm64 入口检查，th09 arm64 已核对实际包身份；th13-mp、th14-mp、th17-mp 的 Linux x64 与 arm64 准备包已核对文件身份 | th08、th10 完成 84 项 x64、42 项 arm64 入口检查及 Linux x64 四种房间回归，默认回滚与固定延迟的跨架构观战四组通过。th08 新包完成 500 帧状态对照，th10 arm64 准备包完成 2,499 帧对照，th09 arm64 冻结包的首份原版 demo 已有 7,996 帧游标、分数与状态哈希对照，另一份继续验收，其余宿主沿共用准备接入。th13-mp、th14-mp、th17-mp 的 x64 与 arm64 准备包里，与清单一致的程序进入 SDL 初始化，文件条目与清单不符的程序被拒绝，房间配置的构建字不符时报告原因并拒绝开局。[x64 回归](../../archive/native-platform-audit-20261130/README.md#th08th10-原生准备入口) \| [arm64 入口与房间](../../archive/native-platform-audit-20261130/README.md#linux-运行程序文件识别) \| [大厅验收](../../archive/native-platform-audit-20261130/README.md#原生大厅准备) \| [th13–th17 准备包](../../archive/native-group-th13-th14-th16-th17-20261204/README.md#宿主运行包身份与入口门禁) |
| 持续验收 | 原生交付和回归覆盖不完整 | th11、th12、th13 两端与 th14 房间已复测，th13、th14、th16、th17 的录像在 x64 与 arm64 逐帧一致，其余覆盖继续扩展 | 原生 CI 分别检查 th08、th09、th10 的跨架构核心及 Linux 完整 SDL 宿主，Windows 宿主与设备回归按运行包验收。th12 三份真实录像在两端合计 154,774 个游标及分数一致，正常节拍存在偶发提交长帧。th13 本轮来源合并包的 demo2 有 4,044 个实战采样，P99 为 3.91 ms，最大 18.37 ms，一次孤立超限。实际观战保存的 2,600 帧录像已完整回放。th14 独立运行包的 demo2 有 5,582 个实战采样，P99 为 3.56 ms，最大 5.83 ms。th13、th14、th16、th17 的同一份录像在 Linux x64 与 arm64 逐帧一致（arm64 上 th16 带光栅化，其余三作只比较逻辑状态），合计 19,759 帧；三个多人版在本机中继的房间跑通开局、迟加入观战、自然结算、断线、退出与录像回放共 12 个场景。llvmpipe 软件光栅下 Linux x64 正常节拍 P99 为 th13 12.77、th14 23.12、th16 11.56、th17 18.93 ms，纯逻辑 P99 为 0.88、1.20、0.49、0.67 ms。继续核对其余功能、动态库与设备行为。[th12 复测](../../archive/native-platform-audit-20261130/README.md#原生-sdl-复测) \| [th13 来源与帧时](../../archive/native-platform-audit-20261130/README.md#th13-来源历史) \| [运行包复测](../../archive/native-platform-audit-20261130/README.md#windows-运行包) \| [th13–th17 验收记录](../../archive/native-group-th13-th14-th16-th17-20261204/README.md) \| [CI](../../.github/workflows/native-ports.yml) |
| 持续整理 | Web 构建缓存粒度过粗 | th08、th10 多人版及 th09 构建包含整个共用头目录 | 原生专属头变更会触发 Web 整作重编，三作 Wasm 与加载器输出均逐字节相同。后续按编译器实际依赖收敛缓存输入，同时验证头文件修改能正确失效。[th08 构建](../../ports/th08-mp/portable/build.mjs) \| [th09 构建](../../ports/th09/web/scripts/build-sdl.mjs) \| [th10 构建](../../ports/th10-mp/portable/build.mjs) |
| 持续整理 | 部分测试依赖完整工作区与已跟踪产物 | th13 两版的已跟踪测试程序已随 #304 基线移除，共用 CTest 的输入分类待定 | th13 两版原有的六个已跟踪测试程序随 #304 基线移除，原生参考用例由 CTest 从源码构建，其余套件的真实资源按外层工作区约定读取，每轮重新编译。共用 CTest 同时登记运行测试和需要 Git、其他作品源码的 Node 检查。明确各类输入与生成目录，独立宿主按已构建目标验收，仓库源码检查在完整工作区执行。[th13 范围](../../archive/native-platform-audit-20261130/README.md#th13-来源历史) \| [共用测试登记](../../common/tests/CMakeLists.txt) |

## 推进与验收

优先完成表中的直接正确性问题。后续平台沿 th12 已在 Windows 与 Linux 运行的游戏库和 SDL 宿主边界接入。平台选择以可获得的工具链与设备为依据，同时参考 th06、th07 的现有工程。th14 用来验证 64 位布局、后台发送和长帧，公共化以实际调用方的运行结果检查效果。[th12 SDL 宿主](../../ports/th12/portable/sdl/Host.cmake)

验收复用现有流程。真实录像全速播完，核对输入哈希、逻辑帧、分数和退出码。正常节拍下统计实战工作耗时，目标基本稳定低于 16.67 ms，并记录超限帧数、最长连续段、P95 和 P99。软件等待、更新、绘制、提交及音频分别解释，正常加载、对话、暂停、转场和结算按已有口径记录。[原生验收](../adaptation/validation.md#windows-原生验收)

跨架构行为、完整呈现与设备性能分别验收。QEMU 加软件渲染用于行为对照，耗时另记。后台 Windows 验收可沿隔离桌面使用正常图形后端，记录资源上限、音频后端及显示范围。[后台验收范围](../../archive/native-platform-audit-20261130/README.md#windows-后台回放与房间)

th14 的 `update_draw_ns` 包含 SDL 事件、游戏步进与绘制。`present_ns` 包含最后一次画面复制和窗口交换，`audio_ns` 记录提交后的主线程音频入口。Web 帧内补给计入主线程，原生混音在设备回调中单独验收。[宿主入口](../../ports/th14/runtimes/th12/th12_web/cpp/sdl/Application.cpp) | [帧时分段](../../archive/native-platform-audit-20261130/README.md#th14-第六关分段复测) | [设备验收](../../archive/native-platform-audit-20261130/README.md#th14-音频设备回调)

th08 两版共用原生阶段计时器，多人版沿原节拍记录逻辑、外层绘制、提交与主线程音频。提交耗时从包围阶段扣除。逻辑列包含网络与回放内部绘制，观战的外层绘制列可以为零。设备回调另验。[范围与回归](../../archive/native-platform-audit-20261130/README.md#th08-原生阶段计时)

多人宿主一次显示帧可能覆盖多个逻辑步，同一游标也可能连续呈现两次。帧时统计保留所有实战显示采样，录像行为按逻辑游标对照确认状态、分数和已有世界哈希。th17 正常节拍的 1,658 个显示采样与独立诊断中的 1,704 个逻辑状态分别计数。[显示采样与逻辑对照](../../archive/native-platform-audit-20261130/README.md#th17-音频设备回调)

th09 的 Windows 原生双端、原生与网页 Runtime 混合双端，在同机连续射击的 30 秒样本中，默认回滚及无回滚自动延迟均约为每秒 60 个确认帧。各组共同游标的现有状态哈希一致，原生进程正常退出。确认推进率与单帧工作耗时分别验收，手动延迟设置的对照与测量范围见[房间节拍记录](../../archive/native-platform-audit-20261130/README.md#th09-房间确认节拍)。

已有记录中，th14 在 1280×960 的自然结算房间有 25 个窗口提交长帧，th17 的 Intel UHD 房间样本有一次 120.80 ms 窗口交换，两轮都核对交换间隔为 0。这些数据用于继续定位提交路径。DXGI 与未证实的后端实验从相应归档查询。[th14 记录](../../archive/th14-windows-native-20261128/README.md) | [th17 记录](../../archive/th17-windows-native-20261128/README.md)

th10 的内置 demo 按标题轮播与原版逐帧轨迹验收。demo2 在 Windows 与 Web 的普通录像入口均消费 7,032 帧，末分为 5,827,130，比文件记录少 30；冻结 Linux arm64 候选的 7,055 个有序状态也与 x64 参考一致。该入口差异与用户录像的运行结果分别登记。[输入、游标及原版参考](../../archive/native-platform-audit-20261130/README.md#th10-脚本引用) | [arm64 对照](../../archive/native-platform-audit-20261130/README.md#原生数值链接)

联机通过实际入口覆盖开局、持续实战、自然结算、主动退出、客人断开及关窗，同时检查观战加入、回看、追帧和末尾消费。核对各端游戏状态、录像与进程退出。受影响的普通版、多人版和 Web 执行路径按构建身份复验。[房间验收](../adaptation/multiplayer.md#记录)

### th09 双原生房间

th09 和 th10 的双原生双人房统一走原生 UDP。房间信令分配本局参数，协调端用每席独立随机令牌观察 UDP 映射，并把对端地址发回已入座的连接。N4 确认路径后，原 UDP socket 交给 ENet。直连超时则分配两席 Swarm UDP 授权。两席确认同一条路径后开局。部署时须配套更新 Relay 与客户端。混合房及 th10 三人房沿用 WebRTC。

th09 启动器双人房可点击左下角延迟或按 Tab 开关选路列表。Tab 已绑定游戏动作时使用点击入口。两席都支持时，Relay 提供直连和可用的 Swarm 节点。任一方可发起切换，双方沿旧线继续游戏，候选线路完成双端 ENet 握手后交接。原线路最多保留 5 秒收完可靠消息。结果显示在双方局内聊天中。三人局需要按对手分别协商，不能沿用双人房的整局切换。

用两份 Windows 原生房间客户端完成开局并双向收发，两席均选择 N4，Swarm 分配为零。另用两侧独立的 Linux NAT 网关复测，按顺序分配的新映射三轮均完成 N4 和 ENet 双向收发，较慢一席从启动到收包用时 170～669 ms，随机分配的两轮均在约五秒后超时。

167 公网协调端从 Windows 和 TYH212U 均收到真实公网来源。Windows 八个 socket 各自对两个目的端的映射端口一致。TYH212U 的映射随目的端变化，同一目的端的八个样本连续加一。标准 N4 四轮都在约五秒后超时，手机直接探测 Windows 实测端口的对照也为 0/4。已知公网端口映射的主机对照中，两设备分别与主机完成两轮 N4 和 ENet 双向收发，用时 756～1,047 ms。公网双递增 NAT4 待验。

在正式房间信令中触发 N4 超时，两席均选中真实 Swarm worker 并收到 ENet 数据，用时约 5.7 秒。清空 TURN 配置复测结果相同。Windows 与 TYH212U 使用同一 worker 的独立传输对照也完成双向收发。实际游戏观战待验。

**选型建议** | 双原生房间沿用 ENet，把 N4 作为限时直连候选，真实 Swarm UDP 负责兜底。两轮跳过直连的 Windows 房间对照中，两席首次收到对方数据用时 0.67～0.79 秒。调整直连时限时，同时验收公网直连率和开局尾延迟。N4 上游采用 GPL-3.0，共享 C++ 层采用 MIT，合入前核对实现来源与分发许可。[N4 上游](https://github.com/MikeWang000000/n4) | [共享层许可](../../common/LICENSE)

**直连等待候选** | Windows 双席房间注入信令延迟、UDP 延迟及初始探测丢包。最慢的直连场景中，2.50 秒三轮均转中继，2.75 秒和 3.00 秒各三轮均选中 N4。Windows 与 TYH212U 经 167 交换公网映射，四轮均尝试 N4 后自动选中真实 Swarm。双方轮换主客，按较慢一席首次收到对方数据计，现有时限为 5.79～6.54 秒，3.00 秒候选为 3.78 秒。结果来自房间探针，公网直连长尾仍待测。

**部署与构建边界** | 2026-12-11 核对正在运行的生产和测试 Relay，两者均未部署原生 UDP 路由。Linux arm64 已有完整 th09 宿主构建。Android arm64 已从源码链接 th09 多人宿主与 libdatachannel、OpenSSL、curl、ENet。TYH212U 的房间探针直接加载该游戏库，与 Windows 尝试 N4 后经真实 Swarm 完成 ENet 双向收发，较慢一席用时 4.22 秒。[Android 构建入口](../../common/android/CMakeLists.txt)

**启动器入口** | Android 从 APK 获取 th09 兼容身份，经共用房间准备。Windows 与 Android 共用开局参数解析，Android 收到开局消息后启动独立游戏进程。独立测试 Relay 拒绝版本不匹配的准备请求。Gradle 已从源码构建并打包 arm64 多人运行时。[启动器构建目标](../../native/android/app/build.gradle.kts)

**账号** | th09 接入共用 ImGui 登录表单。已有 ImGui 帧循环的作品直接画表单，独立宿主可用 SDL/GLES 面板。独立登录会话仅保存在进程内，Flutter 复用自身会话。两端都向 Relay 提交当前房间的短时票据，开局参数只交接房间成员身份。[面板接口](../../common/include/eagler/overlay/AccountPanel.hpp) | [共用大厅](../../common/include/eagler/netplay/NativeLobby.hpp)

TYH212U 与 Windows x64 从房间入口开局。强制 N4 探测失败后，约 5.5 秒发放真实 Swarm UDP 授权，再过约 0.2 秒确认 ENet 路径。两端自然结算并退出，Android 保存录像、返回启动器，Relay 记录两席离开。手机经 USB 访问测试入口和 Swarm worker。双公网 NAT4 直连及已部署的 WSS 入口仍待复验。

隔离网对测中，双递增 NAT4 下 N4 和 FastP2P 2.0.203 均为 6/6，首次应用数据中位分别为 0.100 秒和 0.754 秒。双随机组两者均为 0/6。现有浏览器 WebRTC 加端口预测在两组均为 0/6。FastP2P 测试使用兼容实验网关，时间包括 QUIC 握手和转发，公网胜率待测。公开 SDK 提供隧道接口，接现有 ENet 需要另做 socket 交接并验收。[FastP2P 发行版](https://github.com/windows0041/fastp2p/releases/tag/fastp2p-client-v2.0.203) | [C SDK](https://github.com/windows0041/fastp2p/blob/7cfc756dc867508ab27abe2e3e506f899abc08cd/include/fastp2p.h)

普通 UDP 端点和可用时的 IPv6 属于直连候选。当前协调端和 ENet 路径只接 IPv4。若后续需要完整 ICE 候选管理，可评估 libnice 的直连 socket 交接，成本包括 GLib 与各平台句柄生命周期验证。libjuice 的公开接法由 ICE agent 负责 UDP 收发。混合房继续使用现有 WebRTC。[libnice 直连 socket](https://libnice.freedesktop.org/libnice/NiceAgent.html#nice-agent-get-selected-socket) | [libjuice 收发接口](https://github.com/paullouisageneau/libjuice/discussions/192)
