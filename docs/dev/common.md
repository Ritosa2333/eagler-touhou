# 使用共享运行库

接入一项能力时，先弄清游戏需要给出什么，共用模块能替它完成什么。例如录制合作游戏时，作品知道关卡怎么恢复，输入核心知道哪些帧已经纠正，录像模块只负责保存这些帧。换一作时，关卡恢复要重新接，输入确认和文件格式可以沿用。

设计取舍见[运行边界](../design/runtime.md)和[联机设计](../design/netplay.md)。这里介绍已有实现。命令从仓库根目录执行，改完按[测试指南](testing.md)检查实际调用方。

## 组件位置

| 要解决的问题 | 从哪里接入 | 作品还要提供什么 |
| --- | --- | --- |
| 让启动器、游戏和服务理解同一种模式 | [跨端契约](#跨端契约) | 本作支持的模式与参数 |
| 记录按键并在回滚后重放 | [输入与模拟](../../common/core/netplay/) | 逻辑按键、状态恢复与单步执行 |
| 建房、传递输入、旁观 | [原生网络依赖](#原生网络依赖)、[浏览器模块](#浏览器模块与生成文件) | 本局身份、开局数据和回到大厅的时点 |
| 显示动态文字或练习面板 | [字体](#字体与编码)、[练习与触控](#练习与触控) | 本作排版、可调参数和生效条件 |
| 复用同一系列的实现 | [PC-98 组件](../../common/families/pc98/) | 连接原作内存及调用点的补丁 |

C++ 从[公开头](../../common/include/eagler/)选接口，在[构建定义](../../common/CMakeLists.txt)找对应的 `eagler::` 目标。只用逻辑按键的程序可以单独链接 `netplay_input`，通过 `netplay/NetplayInputConfig.hpp` 提供游戏写入入口。需要对局推进时用 `netplay_core`，需要作品协议时用 `netplay_base`。浏览器与原生传输分别在平台目标中选择。

[FrameDriver](../../common/include/eagler/netplay/FrameDriver.hpp)提供对局推进和时间线。[JournalTimeline](../../common/include/eagler/netplay/JournalTimeline.hpp)供逐帧持有快照的实现使用。收到对端输入后，先查已执行的帧是否需要纠正，只有模拟结果与全部确认输入一致的连续部分才能交付。各作在首帧等待、场景切换和绘制后的[确认时机](../design/netplay.md#确认时机)不同。

### 派发输入和完成模拟

同一套主控可接同步更新，也可把更新交给别的线程。派发后仍会收到迟到输入。到达时要检查是否推翻了本帧的预测，完成模拟并消除分歧后才能确认。下面三条路径尤其容易把收包、派发或重开误当成已经完成模拟。

| 接入点 | 何时推进和交付 |
| --- | --- |
| [PC-98 网页帧接口](../../common/families/pc98/rollback-bridge.cpp) | th02 在调用内完成单步，th03 区分锁步和显示后纠正，重演每席的蓄力状态。th01、th04 派给 Worker 后收到更正仍可触发重演，确认范围止于已完成且没有分歧的帧 |
| [th19 原生对战](../../ports/th19-mp/Versus.cpp) | 保留选角与 T19N 的 300 帧收包窗口。未来输入到达模拟帧才进入公共历史。战斗可预测短按，触控位移、炸弹和暂停只生效一次。纠正时遇到不可预测的场景边界就结束重演，逐帧提交已确认的音效和 T19S 观战记录。[网页双人版](../../ports/th19/web/sdl-runtime/rollback-session.mjs)也通过帧模块管理锁步和回滚，复验方法见[兽王园](../games.md#th19) |
| [th128 同场合作](../../ports/th128-mp/runtime/coop-lockstep.mjs) | 两至三席共用关卡快照，每次重开另建输入历史。[联机模块](../../ports/th128-mp/transport/frames.cpp)从首个分歧帧恢复，重演完成后逐帧发布确认效果。旧双人竞速有独立的传输与录像协议 |

## 跨端契约

[产品目录](../../common/contracts/product-catalog.mjs)描述玩家能选什么。构建配方和实际包决定端上能交付什么，见[选择源码与模式](../design/delivery.md#选源码和模式)。客户端和服务端都需要的规则放在 [contracts](../../common/contracts/) 的 ECMAScript 模块中，方便服务直接导入。改动同时核对同名 `.d.mts` 声明及使用该规则的客户端和服务端。

例如改动 th10 的传输能力后，用同一条产品声明更新原生端和浏览器使用的 `NetplayTransportConfig.hpp`。第二条命令对照仓库中全部生成结果，需要完整检出相应作品。

```sh
node common/tools/transport-profiles.mjs --game=th10
node common/tools/transport-profiles.mjs --check
```

共享 C++ 代码采用 [MIT](../../common/LICENSE)，跨端契约采用 [GPL-3.0-or-later](../../common/contracts/LICENSE)。随组件发布的其他依赖另附各自许可。

## 浏览器模块与生成文件

能直接导入的消费者使用 [browser](../../common/browser/) 中的源模块。需要内嵌到独立页面、Wasm 运行包或目录脚本时，改源模块后再同步。对下表命令追加 `--check` 可只读核对。将 `TARGET` 换成实际消费文件。

| 变动 | 从仓库根目录运行 |
| --- | --- |
| 选路、信令、通道、提示或旁观录像 | `node common/tools/sync-adaptive-peer-route.mjs` |
| 网页按键归属 | `node common/tools/sync-browser-keyboard.mjs TARGET.html` |
| 目录脚本按键 | `node common/tools/sync-directory-keyboard.mjs TARGET.mjs` |
| PC-98 调色板 | `node common/tools/sync-pc98-palette.mjs ports/th01/web/pc98-palette.mjs` |
| 旁观时间轴 | `node common/tools/sync-spectator-timeline-view.mjs --target TARGET.mjs` |
| 启动画面 | `node common/tools/sync-startup-branding.mjs TARGET` |

第一项把源码嵌入 [BrowserPeerBridge.inc](../../common/platform/web/netplay/BrowserPeerBridge.inc)。旧运行包用 `node launcher/scripts/update-peer-runtime.mjs --input=OLD --output=NEW --receipt=JSON` 生成新包并保存回执。用真实房间验证新包换路。启动署名单独用 `node common/tools/sync-startup-developers.mjs --check --game=th10` 检查。

## 多人输入录像

[InputReplay](../../common/include/eagler/netplay/InputReplay.hpp) 记录所有席位的确认输入。作品提供版本化说明和章节标签，负责启动、切关、重试和只读播放。原版单人录像沿用本作格式。

1. 在首帧前 `Begin`，指定作品、玩法 ABI、席位数和记录视角。
2. 纠正完成后用 `RollbackCore::ConfirmedInputs` 取整行，按全局帧序 `Append`。切关或重试时添加新章节。网络帧号重置时，录像帧号仍连续。
3. 用 `Encode` 保存。若只保存一段已确认的开头，按实际终点裁剪章节并告诉玩家录到哪里。
4. 菜单预览用 `Inspect`。播放前用 `Decode`，再核对作品说明、玩法 ABI 与资源。暂停、加速和视角由本地控制。

[第 1 版编解码器](../../common/core/netplay/InputReplay.cpp)使用小端序，总长不超过 16 MiB。40 字节的头之后依次是作品说明、章节索引、各帧按席位排列的输入。

| 字节偏移 | 内容 |
| --- | --- |
| 0 至 11 | 八字节签名 `EAGLRPY1`，32 位版本号 1 |
| 12 至 19 | 两个非零 32 位整数，作品 ID 和玩法 ABI |
| 20 至 23 | 席位数 2 或 3，记录视角小于席位数，后两字节为零 |
| 24 至 35 | 三个 32 位整数，说明字节数最多 16,384，章节数 1 至 64，输入帧数 1 至 250,000 |
| 36 至 39 | 全文件 FNV-1a-32 校验值，计算时跳过本字段 |

每章存一个唯一非零标签和起始帧，各占 4 字节。首章从零开始，后续起始帧严格递增且小于总帧数。每席每帧占 12 字节，依次为 16 位按键、8 位 `AnalogMode`、8 位标志及两个有限 binary32 坐标。标志低三位依次表示 `unlimited`、`touchUsed`、`touchBomb`，其余位为零。参见[往返与损坏样本](../../common/tests/input-replay-test.cpp)。

## 练习与触控

链接 `eagler::thprac`。脚本构建把 `common/include` 加入搜索路径，将用到的头和 `.inc` 计入缓存指纹。[公共工具](../../common/include/eagler/thprac/)负责输入、数值编辑、统计与调速。练习项目、脚本修改和录像辅助标记归作品。可选组件按功能开关引入 SDL 和 ImGui，保留 [Ack 的许可](../../common/include/eagler/thprac/THPRAC-LICENSE.txt)。

- SDL 练习页在输入就绪后、`ImGui::NewFrame` 前调用 `navigation::prepare`，在窗口内调用 `navigation::focus`。文本编辑、拖动和弹出列表交给 ImGui。
- 移动端用 `PracticeMobilePanels.hpp` 包装窗口。折叠时也要配对 `ImGui::End`。面板显隐只影响界面，统计和录像继续更新。
- `PracticePointer.hpp` 在按下时确定手势归属。游戏拖动经过面板仍控制游戏。失焦、取消或重置会话时清理手势。

核对公共抽取源用 `node common/tools/generate-purple-thprac.mjs SOURCE --check`，将 `SOURCE` 换成紫版源码路径。仅确认更新公共部分时改用 `--write`。各作的挂接与资源由对应工具生成。

## 字体与编码

[RuntimeFontRaster](../../common/include/eagler/text/RuntimeFontRaster.hpp)用 SDL_ttf 按需绘制 CP932 和 Unicode 字形，限制内存缓存。游戏决定排版与合成。Web 运行包和语言包共用[字体检查](../../common/contracts/runtime-fonts.mjs)，拒绝预生成字形位图。编码表、混色表和原有美术资源各有独立用途。

[共享字体目录](../../common/fonts/)里的 `msgothic.ttc` 是 [Ume Gothic 670](https://deb.debian.org/debian/pool/main/f/fonts-horai-umefont/fonts-horai-umefont_670.orig.tar.xz) 的 `ume-tgo4.ttf` 原文件，改名用于兼容。发布时附[原始许可](../../common/fonts/Umefont.LICENSE.html)。练习工具还使用 Unifont 15.1.05，附[字体许可](../../common/fonts/OFL-Unifont.txt)。混色和编码表取自 th10 运行包 `0361a3b200f1e7a5de9f9fdc78672e3a422b9e41fa443b479eb22b138a97d008`。

| 文件 | 来源文件 SHA-256 |
| --- | --- |
| msgothic.ttc | `46b4748d44e9038801c6d116ad7cc59271ef3c275785b385d541543e5db0f781` |
| unifont.otf | `7b62b50acbb186689dc30c446ce4367b87d79489e9907b83255f9fbe0dcfb9e1` |
| blend.bin | `c24db3025b9c40b898464f3fcbc0bd4c2da6d98f7cf9d869802f5269ab87ae94` |
| codepages.bin | `37bac4b17c210cc62858f8d88b6b94a7adc217d23d3bec9d8e54ced0ccba45c5` |

## 原生网络依赖

启动器交接房间时把本局身份和座位交给游戏。独立启动仍可自行登录、选房。工作线程允许替换或取消连接，交接完成后由接收方驱动会话。对照[连接生命周期](../../common/tests/native-room-lifecycle-test.cpp)和[th09 双人加旁观](../../tests/th09/launcher-room.mjs)检查。

[NativeRoomDependencies.cmake](../../common/cmake/NativeRoomDependencies.cmake) 默认支持浏览器与原生端同房。设置 `-DEAGLER_COMMON_NATIVE_WEBRTC=OFF` 后，对局数据只能走原生 UDP。大厅、交接和旁观仍用 WebSocket。只接大厅与旁观可独立启用 `EAGLER_COMMON_NATIVE_ROOM_SERVICES`，无需玩家传输。房间服务还依赖 JSON、线程、TLS 和具备 HTTPS 与线程安全能力的 libcurl 8.12 以上版本。

在独立依赖目录准备带子模块的 libdatachannel `bdc5ff28e9d3b863144c94a677ecf5bf043aaf15`，其中 libjuice 为 `b89c792e3612faf2f12cf35bcc56857313a06be3`。把源码绝对路径赋给 `$rtcSource`，在仓库根目录执行以下命令，再用该源码重建房间依赖。

```powershell
$patch = (Resolve-Path common/third_party/libdatachannel).Path
git -C $rtcSource apply "$patch/libdatachannel.patch"
git -C "$rtcSource/deps/libjuice" apply "$patch/libjuice.patch"
```

[这组补丁](../../common/third_party/libdatachannel/)支持 NAT4 观测和按需 TURN，处理 Windows 证书验证及 MinGW 线程退出问题。发布补丁时保留 [MPL-2.0 声明](../../common/third_party/libdatachannel/NOTICE)。Windows 需要带 `RTC_HAS_VERIFIED_WEBSOCKET_TLS` 的 SDK。仅用 WebSocket 时，[构建脚本](../../common/cmake/NativeWebSocket.cmake)在构建目录里应用 `websocket-only.patch`，仍需要上面的 libdatachannel 修复。

桌面端同时启用原生房间和 WebRTC 时，需要 SDL 3.2 以上版本启动本地 `eagler-swarm-turn`。启动失败会走既有 TURN 回退，验收时要核实实际选中的线路。套接字和工作线程的生命周期见[原生房间接口](../../common/include/eagler/netplay/NativeRoomSocket.hpp)。运行时请求关闭时，连接交给工作线程回收。退出程序时先等待回收结束，再销毁 SDL。

## Android 游戏宿主

Flutter 把资源、存档和偏好交给同一应用的 `:game` 进程。该进程按模式加载库，管理 SDL 窗口、输入、音频和 GL。退出后由 Binder 报告结果，下一局重新启动进程。

[运行库目录](../../common/android/assets/android-runtimes.json)记录 Android 的构建目标、房间策略和启动参数。[Gradle](../../native/android/app/build.gradle.kts)从中选择目标。例如 th10 单人和多人共用 DATA，分别加载 `libth10.so` 与 `libth10mp.so`。th09 的两种模式共用一个库。桌面入口与该目录的现有关联见[交付指南](../design/delivery.md#android)。

- 按[原生启动器](native.md#本地运行)准备 Flutter。应用使用 Android SDK 36、NDK 28.2.13676358、CMake 3.31.6、JDK 21 和 Node.js 22.18 以上版本。当前锁定的 JNI 插件另需 SDK 35 和 CMake 3.22.1。在 `native/` 运行 `flutter build apk --release --target-platform android-arm64`，默认打入 th10。
- 本地依赖可以在用户的 `gradle.properties` 中指定，也可单次传入 `-P名称=绝对路径`。th02 的 `TH98PORT_DIR` 指向 th98port 源码目录，从源码构建 zlib 时用 `FETCHCONTENT_SOURCE_DIR_ZLIB` 指向解压目录。th03 的 `TH03_SOURCE` 指向锁定版本的 Git 工作树或导出归档。需要 wasm2c 的目标用 `WABT_ROOT` 选择构建机上含 `bin/wasm2c`、头文件和运行库源码的 WABT 安装目录。
- Gradle 组合示例为 `-PeaglerAndroidPorts=th08,th08mp,th09,th10,th10mp`。需要房间的库还要传身份清单和依赖目录。
- 用 `node launcher/scripts/prepare-native-runtime.mjs android-<library>-room PACKAGE TARGET` 生成房间身份清单。将 `<library>` 换成运行库目录中支持房间的库名，例如共用入口 `th09` 或独立入口 `th10mp`。[准备工具](../../launcher/scripts/prepare-native-runtime.mjs)核对兼容包的多人产品和目标平台 `TARGET`。把标准输出保存为 JSON 文件，将文件绝对路径传给 Gradle，例如 `-PeaglerTh09RoomManifest=FILE` 或 `-PeaglerTh10mpRoomManifest=FILE`。
- `-PeaglerAndroidRoomDeps=DIR` 指向含已应用补丁的 `libdatachannel/` 和各 ABI 的 `openssl/`、`curl/` 的目录。游戏库共用 SDL 和字体库，依赖许可随 APK 分发。见[验包与真机检查](testing.md#android-真机)。

启动快照决定是否播放音乐。分组件加载资源的作品启用 `resourceComponents`，缺少外部音乐目录时关闭音乐。若曲目随 DATA 提供，还需声明 `embeddedMusic`，这样只挂载语言包也能播放内置曲目。玩家主动关闭时，两种来源都传 `--no-music`。音源导入和实机播放分别验证。
