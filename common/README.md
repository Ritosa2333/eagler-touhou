# common/

`common/` 是仓库内共享源码的默认维护位置。它提供 C++ 联机与回滚组件、浏览器模块、客户端和服务端共用的 JavaScript 契约，以及可复用的测试工具。

C++ 手柄输入可包含 `<eagler/input/BrowserGamepad.hpp>`，同步读取 Launcher 的标准化动作并合并到本作键盘／扫描码路径。该入口使用共用浏览器桥头，供各作品直接接入。

合作作品共用 [`gameplay/CooperativeRules.hpp`](include/eagler/gameplay/CooperativeRules.hpp) 的五次连按、24 帧间隔和标准化 Power 比较。各作在自身的回滚状态中保存手势计数。

旁观重建使用 [`audio/ReplayMusicScope.hpp`](include/eagler/audio/ReplayMusicScope.hpp) 保留原生音乐载入、切曲和停止命令，历史音效独立静音。

动态文字复用 [`text/RuntimeFontRaster.hpp`](include/eagler/text/RuntimeFontRaster.hpp)，从字体文件按实际用字栅格化并限制缓存大小。`glyphView` 和 `unicodeGlyphView` 供作品接续自己的排版与颜色合成。字体由 Host 共享，CP932 编码表由 [`createCp932Map`](tools/cp932.mjs) 生成。原版及语言包遵守[字体约定](fonts/README.md)。

## 开始

构建需要 CMake 3.20 以上和 C++17 编译器。运行 JavaScript 测试还需要 Node.js 22 以上。从主仓库根目录执行以下命令。单独导出 common 后将 `-S common` 改为 `-S .`。

```sh
cmake -S common -B build/common -DEAGLER_COMMON_BUILD_TESTS=ON
cmake --build build/common --config Release
ctest --test-dir build/common -C Release --output-on-failure
```

默认只测独立库。在主仓库检查单作时，给第一条命令加 `-DEAGLER_COMMON_TEST_GAME=th10`。默认检查两种模式，单独检出多人版时再加 `-DEAGLER_COMMON_TEST_VARIANT=multiplayer`，普通版用 `normal`。

完整检出用 `-DEAGLER_COMMON_TEST_GAME=all` 检查所有作品的生成文件和跨作调用。另用 `node --test "tools/ports/common/*.test.mjs"` 验证作品入口、启动器目录与 Relay。

PC-98 练习与网络暂停分别由各作 `patches/` 提供原作接口，通用逻辑位于 [families/pc98](families/pc98/)。CTest 自动发现系列 JavaScript 测试。全仓模式下，找到 Python 和 NASM 才添加[网络暂停补丁对照](tests/test_pc98_pause_overlays.py)，Python 能加载 Unicorn 时再运行 16 位客机测试。也可通过 `EAGLER_COMMON_NASM` 指定汇编器。

### Windows 运行包

SDL 3.4.12 在 Windows 上反复初始化设备通知会泄漏事件句柄。使用 SDL 提交 `f87239e71e42da91ca317a12eefb82cfbf3393eb`，在独立 SDK 目录应用[热插拔补丁](third_party/sdl3/windows-hotplug.patch)并重建共享库。复用游戏构建目录时，显式更新 `-DSDL3_DIR=<SDK>/lib/cmake/SDL3`。仅改搜索前缀可能继续使用缓存中的旧 SDK。

安装 `NativeRuntime` 组件时，已链接的共享目标提供确切的 DLL，其他依赖再按运行目录查找。两个目标提供同名 DLL 且路径不同时安装失败。既有运行包需重新安装并验收。用下面的模拟作品验证安装、DLL 身份和设备通知退出。将 `SDK` 换成安装前缀。

```sh
cmake -S common/tests/windows-runtime -B build/runtime-test -DCMAKE_PREFIX_PATH=SDK -DCMAKE_BUILD_TYPE=Release
cmake --build build/runtime-test --config Release
ctest --test-dir build/runtime-test -C Release --output-on-failure
```

## 组件位置

| 目录 | 用途 |
| --- | --- |
| [`include/eagler/`](include/eagler/) | 公开 C++ 接口，作品按能力选择依赖 |
| [`core/netplay/`](core/netplay/) | 输入历史、预测、回滚、会话和有序交付，不链接宿主 SDK |
| [`platform/native/netplay/`](platform/native/netplay/) 与 [`platform/web/netplay/`](platform/web/netplay/) | 原生房间与大厅、浏览器私有绑定 |
| [`transport/`](transport/) | UDP、WebRTC 与 WebSocket 的具体实现，含按协议选择的私有源 |
| [`src/`](src/) | 输入、浮层、文件读取等运行时实现 |
| [`browser/`](browser/README.md) | 浏览器输入、回放、旁观时间轴和启动画面模块 |
| [`contracts/`](contracts/README.md) | Launcher、Relay 与客户端共用的产品和协议规则 |
| [`families/pc98/`](families/pc98/) | PC-98 作品共用的回滚、音频和练习功能 |
| [`testkit/presentation-lab/`](testkit/presentation-lab/README.md) | 固定步模拟与绘制纯度检查 |
| [`testkit/replay-verifier/`](testkit/replay-verifier/README.md) | 标准化 Replay 轨迹采集与比较 |
| [`tests/`](tests/) 与 [`tools/`](tools/) | C++/浏览器行为测试和生成工具 |
| [`cmake/NativeCompiler.cmake`](cmake/NativeCompiler.cmake) 与 [`NativeGles.cmake`](cmake/NativeGles.cmake) | th08、th11、th13、th14、th15、th17 普通版与联机版共用的编译策略、架构识别和 GLES 包接线 |
| [`cmake/NativeRuntime.cmake`](cmake/NativeRuntime.cmake) | 由作品的 CMake 入口调用。安装 Windows 运行包时收集依赖并检查架构，Linux 目标按各自声明安装可执行文件。 |
| [`input/SdlWindowInput.hpp`](include/eagler/input/SdlWindowInput.hpp) | SDL 游戏循环在分派输入和关窗请求前核对窗口编号。失焦只清理本窗输入，应用进入后台时取消所有手势。触控层按上次绘制的窗口编号拒收已销毁窗口的事件 |
| [`io/SdlReadFile.hpp`](include/eagler/io/SdlReadFile.hpp) | th11 两版、th15 多人入口及原生准备的限额 SDL 文件读取，分配前检查大小，独立关闭每个流；调用方先解析资源别名或传入本机文件路径 |
| [`io/NativeRuntime.hpp`](include/eagler/io/NativeRuntime.hpp) 与 [`src/io/`](src/io/) | th11、th15 多人版共用的准备声明、文件哈希、运行模块绑定与输出路径检查 |
| [`wasm/Export.hpp`](include/eagler/wasm/Export.hpp) | 平台接口的 Wasm 导出声明，支持 Emscripten、WASI，原生编译使用普通 C++ 声明 |
| [`compiler/Intrinsics.hpp`](include/eagler/compiler/Intrinsics.hpp) | th08、th10 共用的编译器原语，接入终止、不可达和非零位扫描 |
| [`presentation/SdlLinkedGles.hpp`](include/eagler/presentation/SdlLinkedGles.hpp) | 直接链接 GLES 的入口在 SDL 初始化前选择对应驱动，th08 两版同时用于 Windows 与 Linux |
| [`third_party/imgui/`](third_party/imgui/) 与 [`third_party/libdatachannel/`](third_party/libdatachannel/README.md) | 练习界面所用的 ImGui 源码，以及原生 WebRTC 使用的依赖补丁 |

## 接入与依赖方向

| 改动 | 修改入口 | 检查 |
| --- | --- | --- |
| 新增作品 | 在 [产品目录](contracts/product-catalog.mjs) 声明能力，在多人源码中用相对路径引用 `NetplayTransportConfig.hpp`。在主仓库根目录运行 `node common/tools/transport-profiles.mjs --game=th10`，将 th10 换成作品编号。原生和浏览器共用生成的 `Profile` | `node common/tools/transport-profiles.mjs --check` |
| 新增平台 | 平台构建选择所需的 CMake 目标，宿主管理窗口、资源与输入生命周期。公开头只暴露所需类型，平台相关依赖限于宿主目标，协议实现放在 `transport/` | 在空构建目录编译宿主和消费者测试 |
| 新增联机模式 | 已有传输可复用时，由作品实现房间扩展、状态恢复和回放。新增线协议需要同时修改收发端、Relay 与兼容性样本 | 检查新旧版本、错误身份、迟加入场、换房和关闭 |

### 历史要求与回归入口

| 要求 | 原有问题 | 现行实现 | 验证入口 |
| --- | --- | --- | --- |
| 跨作品传输 | 客户端和 Relay 分别识别房间名 | 双人 UDP 由目录和双方协商共同决定，换路确认独立声明 | [模拟作品](tests/architecture.test.mjs)、[实际套接字](tests/native-stage-transport-test.cpp)、[Relay](../services/relay/tests/test-native-room-routing.mjs) |
| 大厅与比赛分离 | 传输持有战报、排位与上传状态 | 大厅扩展与每连接服务归作品管理 | [房间服务](../tests/th09/room-services.mjs) |
| 浏览器与观战 | UI 和录像与传输混写，个别作品构建时改写传输实现 | [私有绑定](platform/web/netplay/BrowserPeerBridge.inc) 嵌入浏览器模块，来源座位由 RTC 通道提供。录像与回执协议分别测试 | [收包](tests/browser-peer-receive-queue.test.mjs)、[录像](tests/browser-peer-spectator-replay.test.mjs)、[座位](../ports/th128-mp/tests/author-peer.test.mjs)、[编译产物](../ports/th128-mp/tests/check-peer-build.mjs) |
| 触控与练习 | 单作需求影响所有功能键，练习键按编号分支 | 目录定义触控行为，适配器提供按键布局和面板状态 | [功能键](../launcher/tests/test-touch-function-key.mjs)、[面板](../launcher/tests/react-main/player-touch.test.mjs)、[练习输入](tests/thprac-test.cpp) |
| 构建与目录 | 游戏重复列出共用实现，旧构建仍包含无效入口 | 通用静态库按构建目录复用，只有消费作品配置的协议与输入单元随目标编译。普通版和多人版共用的作品逻辑由该作品维护 | [消费者](tests/consumer-contract.py)、[构建清单](../tools/build/runtime-inputs.mjs) |

## 原生房间

作品使用 [NativeRoomDependencies.cmake](cmake/NativeRoomDependencies.cmake) 接入 SDK，默认支持混合房。指定 `-DEAGLER_COMMON_NATIVE_WEBRTC=OFF` 后，游戏数据只走原生 UDP。连接仍需 WebSocket 信令、房间交接和观战，TLS 使用 OpenSSL。此配置需要[固定版本的 SDK 源码与补丁](third_party/libdatachannel/README.md)。对端要求 WebRTC 时，纯原生客户端向宿主报告连接失败。

启动器持有大厅，游戏接管会话后沿用交接的身份和座位。独立运行仍可打开目录、登录和选房。连接工作线程接受替换或取消，交接成功后由使用方驱动会话。见[生命周期回归](tests/native-room-lifecycle-test.cpp)和[双人加观战验收](../tests/th09/launcher-room.mjs)。

## 对局推进

th01 至 th04 的 Web 玩家端通过 [PC-98 的帧接口](families/pc98/rollback-bridge.cpp)使用共同主控。th02 在当前调用内完成单步，th03 区分锁步与显示后纠正，并保留蓄力重演。th01 与 th04 还要处理派给 Worker 的输入。输入派发后才到达的更正可以触发重演，确认范围始终止于已完成且没有分歧的帧。运行 `node --test tests/pc98/frame-driver.test.mjs` 可核对随仓库提供的 WebAssembly。

th06 和 th07 的玩家端使用 [FrameDriver](core/netplay/FrameDriver.cpp)。每局重置输入核心与主控，收包后先调用 `Reconcile()`。分段重演未完成时可继续采集和发送本机输入，等待恢复后再调用 `Advance()`。首帧等全员到齐，后续可按作品的暂停、结束等状态要求完整输入。主控只在单步成功后记录输入和推进帧号。作品负责保存与恢复游戏状态、执行单步、提交纠正后的音效和已确认的结果，观战发送可以按独立游标重试。

th08 的[多人对局](../ports/th08-mp/web/cpp/multiplayer/RollbackDriver.cpp)把更新与绘制分开，使用同一套 [FrameDriver::Timeline](include/eagler/netplay/FrameDriver.hpp) 管理帧号、重演范围和连续确认。允许预测时，首帧仍须等一号位的准确路线，其他席位可以预测。绘制结束后由 `FinishFrame()` 记录本帧。分段重演追上原进度后，必须先调用 `EndCorrection()` 才能开始下一帧。遇到场景边界时，由作品明确结束这一段重演。

th10 的[多人对局](../ports/th10-mp/web/cpp/platform/Application.cpp)也使用这套主控。联网开局时，每席都要收到对方第一份实际采集的输入，延迟产生的中性输入不能解除等待。纠正时从存档点重新计算，遇到切屏才允许提前结束。音效、录像、观战和成绩使用共同确认的已模拟帧，重演未结束时暂缓提交。

[th09](../ports/th09/web/cpp/multiplayer/RollbackSession.cpp) 除按键和触控外，还会收到单独的蓄力结果。恢复时取两路最早的分歧帧。允许显示后再纠正时，`Recovery::AfterPresent` 允许在八帧历史范围内先模拟当前画面，重演期间不能走这条路径。两路输入都确认后才能提交。

[th11](../ports/th11-mp/web/cpp/multiplayer/NetplayRuntime.cpp) 和 [th12](../ports/th12-mp/src/multiplayer/NetplayRuntime.cpp) 共用 [JournalTimeline](include/eagler/netplay/JournalTimeline.hpp)。世界尚未准备好时等待完整输入。作品逐帧持有快照，重演从首个分歧帧开始。th11 在更新和绘制都完成、快照已释放后可以单独提交这一段，th12 等到整段重演结束。

[th13](../ports/th13-mp/web/cpp/multiplayer/Session.cpp)、[th15](../ports/th15-mp/web/cpp/sdl/BrowserRuntime.cpp) 和 [th17](../ports/th17-mp/web/cpp/multiplayer/Session.cpp) 逐帧交付记录。`ConfirmedPrefix()` 给出本机与所有对端都已确认、且本机已模拟的连续范围。刚收到的输入同时补齐了旧缺口、又推翻了后续预测时，只能交付分歧之前的记录。作品仍须逐帧核对实际采用的输入，按序交付音效、录像等副作用。th15 可以在场景切换时结束本段重演，复用已采集的本机输入。th17 的连续触控等待和每次重演预算由作品控制，重演未结束时不能退房。

[th19 原生对战](../ports/th19-mp/Versus.cpp) 保留选角和 T19N 的 300 帧收包窗口，未来输入到达模拟帧时才交给公共历史。战斗沿用连续确认的按键与短按预测，触控位移、炸弹和暂停只生效一次。更正后的帧遇到不可预测的场景边界时结束重演，已确认的音效和 T19S 观战记录才可逐帧交付。浏览器通过[独立帧模块](../ports/th19-mp/WebBattleInputs.cpp)调用相同的输入判定。锁步逐帧核实准确输入，预测模式纠正后再按序发布，复验方法见[作品构建](../ports/th19/README.md#构建)。

[th128 同场合作](../ports/th128-mp/runtime/coop-lockstep.mjs) 通过[联机模块](../ports/th128-mp/transport/frames.cpp)调用同一套主控。双人或三人共用一个关卡快照，每轮重开使用独立的输入历史。先恢复首个分歧帧，重演完成后再逐帧发布确认的效果。旧版双人竞速的传输模块与录像协议独立。真实 WebAssembly 与对照模型的运行方法见[作品测试入口](../ports/th128-mp/README.md#测试入口)。

在仓库根目录运行以下检查。需要 Node.js 和支持 C++20 的编译器。th17 的会话回归使用独立 CMake 构建目录。

```sh
node --test --test-concurrency=1 tests/th08/frame-driver.test.mjs tests/th09/frame-driver.test.mjs tests/th10/frame-driver.test.mjs tests/runtime/journal-frame-driver.test.mjs tests/th13/frame-driver.test.mjs tests/th15/frame-driver.test.mjs
cmake -S ports/th17-mp/web/tests/multiplayer -B artifacts/check-th17
cmake --build artifacts/check-th17 --target th17-multiplayer-session
ctest --test-dir artifacts/check-th17 -R '^th17-multiplayer-session$' --no-tests=error --output-on-failure
```

在仓库根目录运行 `node tests/runtime/frame-policy.mjs` 可复验公共规则的改动和撤回。脚本在临时目录把「允许预测」改为「等待远端确认」，依次核对原判据拒绝新行为、新判据接受新行为、撤回规则后新判据失效、恢复原判据后通过。每项都要打印 `advance wait advance`。th06 和 th07 使用各自的协议和同步推进接口，其他作品使用自己的会话或运行时。整个检查无需零售资源或房间服务。

[三席回归](tests/frame-driver-test.cpp)使用协议编解码传递输入，覆盖五帧迟到、重演期间收到更早的修正、重开与失败退出。在公共组件构建目录运行 `ctest -R eagler-common.frame-driver --output-on-failure`。传输配置用仓库根目录的 `node common/tools/transport-profiles.mjs --check` 核对。

## CMake 组件

| Target | 提供内容 |
| --- | --- |
| `eagler::netplay_headers` | 联机公共头文件 |
| `eagler::netplay_core` | 输入历史、[对局推进](include/eagler/netplay/FrameDriver.hpp)和会话握手，独立于套接字 |
| `eagler::websocket_transport` | WebSocket 传输适配 |
| `eagler::netplay_base` | 组合核心库与作品的 Protocol 配置 |
| `eagler::session_channel` | 基于 `PeerTransport` 的会话通道 |
| `eagler::rollback` | 通用回滚存储 |
| `eagler::browser_peer_transport` | 浏览器 Peer transport |
| `eagler::native_peer_transport` | 完整房间的连接与阶段控制。启用 WebRTC 时加入混合房与自适应选路 |
| `eagler::native_webrtc` 与 `eagler::native_udp_transport` | 各自链接数据通道与 ENet，可按构建选项单独启用 |
| `eagler::native_room_services` | 独立大厅、观战套接字与有界发送器，WebSocket 当前由 libdatachannel 实现 |
| `eagler::native_runtime` | 启用 `EAGLER_COMMON_NATIVE_RUNTIME` 时核对原生准备包，依赖 SDL、nlohmann-json 和 OpenSSL Crypto |
| `eagler::native_http` | libcurl 原生 POST，供录像上传与本机账户接口使用 |
| `eagler::netplay_input`、`eagler::input_replay` | 逻辑输入与 Replay 文件编解码 |
| `eagler::thprac` | 可选 THPrac 输入、HUD 和练习工具 |

共享实现放在这里；游戏专属的对象布局、状态覆盖、原生 Replay 语义和生命周期由对应游戏适配层维护。改动适配边界时，按 [开发指南](../docs/README.md) 找到对应组件的检查项。

原生 WebRTC 在实现目标内链接 libdatachannel 与 `Threads::Threads`，支持已安装的 SDK 包和调用方提供的源码目标。游戏通过原生房间接口访问传输，公开头文件使用标准 C++ 类型；描述、候选和连接配置留在实现目录。SDK 导出 OpenSSL 链接依赖时，共用构建负责发现对应包，调用方提供目标平台的依赖搜索路径。直接使用 SDK 服务端的测试单独声明其依赖。

`EAGLER_COMMON_NATIVE_ROOM_SERVICES` 可独立启用大厅与观战服务，依赖 libdatachannel 的 WebSocket、JSON、HTTP 和系统线程。玩家房间自动接入该组件。单独使用它不启用玩家 WebRTC、UDP 或 SDL 辅助器。

`EAGLER_COMMON_NATIVE_HTTP` 可独立启用 HTTP 组件，房间组件自动启用它。依赖 libcurl 8.12 及以上的 HTTPS、threadsafe 能力，通过 `CURL_DIR` 或 `CMAKE_PREFIX_PATH` 接入。调用方在已有工作线程同步发送并持有请求数据，组件负责 URL、代理、TLS 和有界响应。HTTPS 校验证书与主机名，明文 HTTP 限于 `127.0.0.1`。Windows 使用系统代理选择，显式代理环境变量交给 libcurl；本机账户请求关闭代理。[接口](include/eagler/netplay/NativeHttp.hpp) | [验证范围](../archive/native-platform-audit-20261130/README.md#原生-http-依赖)

原生安装在应用链接完成后登记。动态库目录由 CMake 的传递依赖提供；组件通过目标属性 `EAGLER_NATIVE_RUNTIME_FILES` 声明随应用交付的文件，安装入口按实际链接关系收集。HTTP 组件声明 curl 许可，UDP 组件声明 ENet 许可，作品界面接入声明自身资源与许可。

同时启用 `EAGLER_COMMON_NATIVE_ROOM` 和 `EAGLER_COMMON_NATIVE_WEBRTC` 时，额外依赖 SDL 3.2 及以上，用 SDL 进程和管道接口启动本地 Swarm TURN 辅助器。连接工作线程发送授权消息并等待就绪，支持取消和两秒超时。房间释放管道后，辅助器通过标准输入 EOF 退出。Windows 在程序目录查找 `eagler-swarm-turn.exe`，Linux 查找 `eagler-swarm-turn`；辅助器缺失或启动失败时沿用现有 TURN 回退。实际辅助器制品及转发链路按目标平台分别验收。[宿主与回归范围](../archive/native-platform-audit-20261130/README.md#原生辅助进程依赖)

运行期 `Close()` 将连接交给工作线程回收。宿主退出时调用 `Shutdown()` 等待该线程，再销毁 SDL；th09 的游戏关闭入口已按此顺序接入。

房间通过 [RoomService](include/eagler/netplay/RoomService.hpp) 交付协商结果与业务消息，发送时校验服务所属连接。th09 的 [MatchServices](../ports/th09/desktop/MatchServices.hpp) 按本局每盘的起始帧配对许可与录像。上传器接手后独立排队和重试，回执只回原局。同局重连保留配对，重新开局另建服务。大厅扩展只在受信任的站点查询排位。

`NativeSpectatorSender` 共用原生观战的有界发送队列，供 Stage 传输与 th09 流接入。工作线程调用 WebSocket SDK，拒绝入队时保留调用方的数据，便于按原顺序重试。调用方负责协议打包和结算消费，并在关闭套接字前销毁发送器、等待线程退出。[接口与生命周期](include/eagler/netplay/NativeRoomSocket.hpp)

大厅与观战通过 `NativeRoomSocket` 交换文本和二进制消息，SDK 套接字由其私有实现持有。析构先将轮询接收切换为丢弃回调，释放满队列中的接收线程，再强制关闭连接；`Close()` 用于请求正常关闭握手。房间内部信令复用同一证书和关闭实现。`NativeLobby` 与套接字归独立服务目标，公开 JSON 依赖随目标导出；销毁时先结束轮询线程，再释放目录与房间连接。原有房间包含路径与调用方式沿用。

连接摘要同时记录选中 ICE 候选的类型与 UDP／TCP 传输方式。SDK、构建选项和网络条件的验收范围见[原生网络记录](../archive/native-platform-audit-20261130/README.md#原生开局终态与网络实验)。

源码接入可通过 SDK 的 `USE_NICE=ON` 选择 libnice，并提供其 GLib、GnuTLS 依赖。Windows 安装通过 `EAGLER_NATIVE_RUNTIME_DIRS` 收集对应 DLL。后端选择分别核对 NAT4、TURN 与代理能力；th12 的 Windows/Linux 混合房间已有实际 UDP、状态对照及退出记录。

## 下一步

- 改客户端或服务端共用规则：先读 [`contracts/README.md`](contracts/README.md)。
- 改浏览器模块：按 [`browser/README.md`](browser/README.md) 运行生成检查和行为测试。
- 改诊断工具：先读对应 testkit 的 README 与契约。

C++ 共享库使用 [MIT License](LICENSE)。`contracts/` 沿用其 [`GPL-3.0-or-later`](contracts/LICENSE) 许可。

各作 thprac 共用的 ImGui 源码与许可证位于 `third_party/imgui/`，构建直接引用这一份源码。

## thprac 数值键盘

`PracticeKeyboard.hpp` 为练习菜单、暂停页和高级工具提供统一的数值与编辑键输入，SDL 接入使用 `PracticeSdlKeyboard.hpp`。作品按既有规则提供反应测试输入：th07 在键盘更新后写入游戏逻辑按键，保留手柄与触屏操作。可选 thprac 的 SDL／ImGui 引用位于功能条件编译块内，普通构建沿用自身依赖。

跨作键盘契约覆盖各作品的原生菜单源码。CI 稀疏检出 common 时，检查从当前 Git 提交读取未展开的作品文件，保持与完整工作区相同的覆盖范围。

原生准备工具复用现有发布文件校验，将精确制品集合与房间兼容参照分别确定，支持已准备的原生包及冻结的网页程序。C++ 宿主复核本机文件和实际模块，运行时无需 Node.js。th11、th15 多人版已通过安装包观战、自然结算和录像回放，th09 已通过两类参照的实际房间。Ready、Start、观战及 UDP 沿用各作游戏 ABI。[准备流程](../docs/adaptation/build.md#原生运行包准备) | [游戏入口验收](../archive/native-platform-audit-20261130/README.md#原生准备流程接入) | [大厅与兼容参照](../archive/native-platform-audit-20261130/README.md#th09-兼容版本分离)
