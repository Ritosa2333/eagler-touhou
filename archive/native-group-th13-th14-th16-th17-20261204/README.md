# th13 / th14 / th16 / th17 原生多平台验收记录

核心静态库、共享预设与原生运行包身份此前覆盖 th08、th09、th10、th12、th15、th17；th13 与 th14 把游戏和宿主源码编在同一程序里，th16 没有原生桌面入口。本记录的七个目录补上这一段：th13、th14、th16 拆出核心静态库并接入共享预设与参考用例，th16 新增原生桌面入口，三个多人版接入已安装包的身份校验，七个目录进入 [Native ports](../../.github/workflows/native-ports.yml) 的 Windows/Linux x64、arm64 检查。源码提交 `08bc105b5` 在 GitHub Actions 上 60 项检查全部通过，七个核心在 Linux x64、Linux arm64、Windows x64、Windows arm64 上分别以 g++ 与 MSVC 构建并通过参考用例。本机复验最硬的结果是同一份录像在 x64 与 arm64 上逐帧一致，th13 回归摘要在 wasm32、x64、arm64 与 #304 最新头部之间逐字节相同，三个多人版的观战者在真实房间里看到正在进行的对局。

## 结果

- **GitHub Actions 60 项全部通过**（[运行 47495602242](https://github.com/Ritosa2333/eagler-touhou/actions/runs/47495602242)，[ci-check-runs.json](ci-check-runs.json)）：七个核心的 “Game cores” 作业覆盖 Linux x64、Linux arm64、Windows x64、Windows arm64，每个目标上 25 项参考用例全部通过；Windows 两列是 MSVC 19.44（x64）与 MSVC 19.52（arm64）。另外通过的有七个目录在 Linux x64 与 arm64 上的完整宿主、Windows x64 与 arm64 的宿主构建与房间 TLS、MinGW x64 的原生文件身份、Source history 与 scope。
- **逐帧一致**：th13 4,048 帧、th14 8,030 帧、th17 6,407 帧、th16 1,274 帧录像，Linux x64 与 Linux arm64（QEMU）的完整宿主各播一遍（th16 的 arm64 一遍带光栅化，th13、th14、th17 的 arm64 一遍关闭光栅化），stage、cursor、score 序列逐帧相同。x64 的正常节拍与纯逻辑回放取同样的序列；th16 的节拍回放每个宿主帧记一行，追帧的一拍推进两个游标，写出的行在全部共有游标上取值相同、结束状态相同。th13 回归摘要的 353 份逐帧行在 wasm32、x64、arm64 与 #304 最新头部之间逐字节相同。
- **十四个完整宿主各自的 CTest 全部通过**：x64 上 29 项、arm64 上 27 项（按 CI 的环境变量运行）。本机另有 clang-cl 近似下的 14 次核心构建与 Wine 下的参考用例，与 GitHub Actions 的结果一致。
- **三个多人版在本机中继的真实房间跑通六个环节**：开局、迟加入观战、自然结算、断线、退出、录像回放，共 12 个场景；观战的暂停、回看与直播逐项断言，观战窗口在关键步骤抓屏；th17-mp 两端与观战端的房间状态逐帧相同。
- **逻辑帧时与软件光栅帧时分开计量**：纯逻辑 P99 为 th13 0.88、th14 1.20、th16 0.49、th17 0.68 ms；正常节拍 P99 为 th13 12.35、th14 20.21、th16 11.28、th17 18.16 ms（llvmpipe 软件光栅与游戏逻辑共用四个核）。
- **th16 有了原生桌面入口**：X11 窗口与 Web 入口走完同一段从标题、实战、暂停到保存录像的操作，Web 端按逻辑帧推进同一份按键序列。

## 源码基线

| 字段 | 内容 |
| --- | --- |
| 提交 | `08bc105b58c813f016ded25ad74568633b3cae78`（代码）。其后的提交只含文档与本目录的证据 |
| 源码 | `ports/th13`、`ports/th13-mp`、`ports/th14`、`ports/th14-mp`、`ports/th16`、`ports/th17`、`ports/th17-mp` |
| 构建 | normal：th13、th14、th16、th17；multiplayer：th13-mp、th14-mp、th17-mp。Release（`-O3 -DNDEBUG`），按共用预设配置；可执行文件 SHA-256 见 [hosts.json](hosts.json) |
| 上游 | 目标分支 `codex/native-multiplatform-20261202` 的 `aaa780145`（合并提交 `275e3a7d9`）；主线到 `bbecd9163` 为止随 PR #304 的头部 `108961e71` 经合并提交 `f636d347e` 进入 |
| 环境 | Debian 13 云主机，AMD EPYC 9B14，4 vCPU，无 GPU。Mesa 25.0.7 llvmpipe 软件光栅化；回放用 SDL offscreen 视频与 dummy 音频，交换间隔 0；窗口与键盘验收用 Xvfb 与 xdotool，观战窗口同样开在 Xvfb 上；Web 用无头 Chromium 156（SwiftShader 的 WebGL2） |
| 原生 SDK | g++ 14.2.0（x64 与 aarch64 交叉），CMake 3.31.6，SDL 3.2.10（Debian `libsdl3-dev`）；arm64 程序经 qemu-aarch64 10.0.13 运行；Web 用 emsdk 6.0.9，WASI 用 wasi-sdk 34 |
| GitHub Actions | Linux x64 作业在 ubuntu-24.04、Linux arm64 作业在 ubuntu-24.04-arm，都在 Debian trixie 容器里用 g++ 14.2.0；Windows x64 作业在 windows-2022，MSVC 19.44.35230，Windows SDK 10.0.26100；Windows arm64 作业在 windows-11-vs2026-arm64，MSVC 19.52.37029 |
| 本机 Windows 近似 | clang-cl 19.1.7（`--driver-mode=cl`）加 MSVC CRT 与 Windows SDK 10.0.26100 的头文件、导入库（xwin），x64 与 arm64 各构建七个核心（宿主关闭，参考用例开启）；x64 的参考用例在 Wine 10.0 下执行 |
| 网络 | 房间用本机中继（`services/relay/src/netplay-relay.mjs`，127.0.0.1），玩家间走本机 UDP，不注入延迟与抖动。两名玩家与观战者各占一个核，中继与驱动占第四个核 |
| 检查编号 | th16 的 [ADAPTATION.md](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th16/ADAPTATION.md)“运行验收记录” |
| 操作 | 各节写明步骤、输入与样本；驱动脚本、按键序列、预载库与容器镜像定义在证据包的 `drivers/`，预处理对照在 `drivers/preprocess/` |
| 结果 | 见[结果](#结果)与各节的逐项数字；相对基线的差异写在 th13 回归摘要与 Web wasm32 回归两节 |
| 附件 | 本目录的 JSON 与截图；驱动脚本、日志、逐帧 CSV 等见 [native-group-th13-th14-th16-th17-20261204-evidence.zip](native-group-th13-th14-th16-th17-20261204-evidence.zip) |

th13 与 th13-mp 以 #304 的最新头部 `108961e71` 为基线：先是 `e991ee05c`（合并提交 `b01be80fb`），其后头部推进，经双亲合并提交 `f636d347e` 进入本分支，#304 的提交父链保持原样。

## 对齐 #304 最新头部

#304 在 `e991ee05c` 之后有 105 个提交，其中 #304 自己的 10 个修正 th13 妖精光环、灵界重开、换面淡幕与神灵追踪距离，th13-mp 同步特效层次、重开清理和淡幕进度，多人契约测试跟进玩法兼容版本 6，中继在恢复加载超时后保留观众入场资格；其余是主线到 `bbecd9163` 的提交（[merge.json](merge.json)）。

- **th13 两个目录**：#304 在基线之后改动这两个目录的 25 个文件，没有新增或删除，全部在最终树里：合并后 21 个与 `108961e71` 逐字节相同，另外 4 个（两版的 `sdl/Application.cpp` 与 `ApplicationState.hpp`）同时带有原生接入的改动，#304 的补丁逐行相同。最终树里与 `108961e71` 不同的文件，`ports/th13` 有 22 个、`ports/th13-mp` 有 31 个：原生接入的改动（构建、入口、渲染器、运行路径与音频设备回调），以及多人版 `multiplayer/NetplayRuntime.hpp`、`NetplayRuntime.cpp`、`sdl/BrowserRuntime.cpp` 里目标分支已有的原生房间传输开关（`TH13_NATIVE_ROOM`）；前两个文件另按 `.clang-format` 重新排了版，`NetplayRuntime.hpp` 的一处判断改成先赋给局部变量再返回。普通版与多人版 `web/cpp` 之间新出现差异的只有 `game/PauseMenu.cpp`：多人版带有主线的推把投票 4 行，普通版沿用 #304 的暂停菜单行为。
- **13 个冲突按两侧意图合并**：`common/tools/cp932.mjs` 两侧各自新增，合并后同一张两字节小端映射表导出 `createCp932Map` 与 `cp932Map`，输出与两侧逐字节相同；`RuntimeFontRaster.hpp` 保留 #304 的主字体、共享字体、回退字体路径参数，与主线的按需初始化、`glyphView` 入口并存；th17 的 `package-eagler.mjs` 取主线的动态载入写法，th17-mp 沿静态导入；th14-mp 的 `RoomTh14.cpp`、`RoomTh14.hpp` 与 `Application.cpp` 采用主线的观战关卡记录（schema 4），接入本分支的原生传输开关与 `bounded_beams` 描述；中继的四个测试用例取主线的连接时序；`record-template.md`、`docs/INDEX.md` 与 `port-sync.json` 合并两侧的记录。
- **th14 的目录历史**：普通版与多人版的 MSVC 修正同时落在两侧后，从多人版投影分支合并普通版投影分支并写回（`bb93b11b0`、`08bc105b5`，各保留两个父提交，目录树不变）。th14 的目录历史里普通版不再领先，`check-history.py` 通过。

## 构建矩阵与参考用例

<!-- table:cores -->
| 目录 | Web 模块 SHA-256 前 12 位 | Linux x64 | Linux arm64 | Windows x64 | Windows arm64 |
| --- | --- | ---: | ---: | ---: | ---: |
| `th13` | c73edebdbb0b | 6 项通过 | 6 项通过 | 6 项通过 | 6 项通过 |
| `th13-mp` | 54b121d7a736 | 7 项通过 | 7 项通过 | 7 项通过 | 7 项通过 |
| `th14` | 2be88b404ae6 | 1 项通过 | 1 项通过 | 1 项通过 | 1 项通过 |
| `th14-mp` | 740f63feb419 | 3 项通过 | 3 项通过 | 3 项通过 | 3 项通过 |
| `th16` | bc851886c680 | 4 项通过 | 4 项通过 | 4 项通过 | 4 项通过 |
| `th17` | aee21898cb1e | 1 项通过 | 1 项通过 | 1 项通过 | 1 项通过 |
| `th17-mp` | 7030ff3e8040 | 3 项通过 | 3 项通过 | 3 项通过 | 3 项通过 |
<!-- /table:cores -->

参考用例由各入口的 `BUILD_TESTING` 生成：th13 的录像录制、录像会话、实体状态、输入、帧调度与帧率计量，th13-mp 另有会话建立的线格式；th14 的脚本引用，th14-mp 另有弹幕规则与房间描述；th16 的随机数、录像、分数与混音；th17 的录像布局，th17-mp 另有会话与队伍灵。上列四个目标是 GitHub Actions 上核心构建（宿主关闭）的 CTest 结果，同一目录在四个目标上注册的用例相同。打开 SDL 宿主后，两个 th14 入口另注册音乐预备用例（`th14.music-prepare`）；x64 的两个 th17 宿主在配置时带有原版资源目录，另跑 th17 的音频设备用例（[cores.json](cores.json)、[hosts.json](hosts.json)）。

Web 一列是 emsdk 6.0.9 下七个入口的模块摘要，逐项字节数与产物路径见 [web.json](web.json)。

## 宿主、运行包身份与入口门禁

十四个完整 SDL 宿主（七个目录各 x64 与 arm64）全部构建。多人版从 CMake 安装后的准备包启动：三个作品的 x64 与 arm64 包里，与清单一致的程序进入 SDL 初始化，文件条目与清单不符的程序被拒绝（[packages.json](packages.json)）。

<!-- table:gates -->
| 作品 | 目标 | 交换间隔 300 | 别名启动 | 数据目录缺失 | 参数错误 |
| --- | --- | --- | --- | --- | --- |
| th13 | Linux x64 | 通过（退出码 1） | 通过（退出码 1） | 通过（退出码 1） | 通过（退出码 1） |
| th13 | Linux arm64 | 通过（退出码 1） | 通过（退出码 1） | 通过（退出码 1） | 通过（退出码 1） |
| th14 | Linux x64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
| th14 | Linux arm64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
| th16 | Linux x64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
| th16 | Linux arm64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
| th17 | Linux x64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
| th17 | Linux arm64 | 通过（退出码 1） | 通过（退出码 2） | 通过（退出码 1） | 通过（退出码 2） |
<!-- /table:gates -->

四个普通版在两个目标上各过四项检查：交换间隔 300 由预载库在第 300 次呈现注入失败，程序以非零退出码结束；别名启动要求可执行文件名与产品一致；数据目录缺失被拒绝；参数错误打印用法。运行中的交换间隔读回均为 0。th13 的参数错误退出码是 1，其余三个入口是 2，沿用各入口原有约定。

## 录像：x64 与 arm64 逐帧一致

<!-- table:replays -->
| 作品 | 录像 | x64 全速帧数 | 结束分数 | x64 正常节拍 | x64 纯逻辑 | x64 全速含乐曲 | arm64（QEMU）完整宿主 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| th13 | `demo0.rpy` | 4,048 | 406,412 | 4,048 帧逐帧一致 | 4,048 帧逐帧一致 | — | 4,048 帧逐帧一致（不光栅化） |
| th14 | `demo0.rpy` | 8,030 | 17,820,300 | 8,030 帧逐帧一致 | 8,030 帧逐帧一致 | — | 8,030 帧逐帧一致（不光栅化）；带光栅化 409 个游标逐帧一致 |
| th16 | `th16-recorded-x11.rpy` | 1,274 | 9,364 | 1,263 个游标逐帧一致 | 1,268 个游标逐帧一致 | 1,274 帧逐帧一致 | 1,274 帧逐帧一致（带光栅化） |
| th17 | `demo1.rpy` | 6,407 | 3,442,820 | 6,407 帧逐帧一致 | 6,407 帧逐帧一致 | — | 6,407 帧逐帧一致（不光栅化）；带光栅化 608 个游标逐帧一致 |
<!-- /table:replays -->

每个入口用 `--replay` 加 `--frame-times` 把每一帧的 stage、cursor、score 写成 CSV，比较序列本身（[replays.json](replays.json) 里的 `stateTraceSha256` 是序列的摘要）。

- x64 的全速、正常节拍与纯逻辑是同一份录像的三次运行。th16 另用含 `thbgm.dat` 的原版目录跑全速与正常节拍，乐曲装载不改变任何一帧的状态。
- arm64 经 qemu-aarch64 运行完整宿主。整段对照用预载库让绘制、纹理上传与位块传送立即返回（纹理存储照常分配，启动检查照常执行），th13、th14、th17 各播完整段录像；th16 带光栅化播完整段。th14 与 th17 另取 600 秒限时的带光栅化回放，在各自写出的游标上与 x64 全速回放取值相同（th14 409 个游标逐帧一致、th17 608 个游标逐帧一致）。

## 帧时：逻辑与软件光栅分开计量

<!-- table:frames -->
| 作品 | 运行 | 实战帧 | 平均 ms | P50 ms | P95 ms | P99 ms | 最大 ms | 超过 16.67 ms 的帧 | 最长连续超限 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| th13 | 全速 | 4,046 | 8.92 | 8.63 | 11.50 | 12.65 | 90.91 | 12 | 1 |
| th13 | 正常节拍 | 4,046 | 8.73 | 8.53 | 11.37 | 12.35 | 34.98 | 3 | 1 |
| th13 | 纯逻辑 | 4,046 | 0.59 | 0.58 | 0.76 | 0.88 | 9.57 | 0 | 0 |
| th14 | 全速 | 7,974 | 11.36 | 10.77 | 15.97 | 20.71 | 56.17 | 328 | 75 |
| th14 | 正常节拍 | 7,974 | 11.21 | 10.61 | 15.94 | 20.21 | 45.44 | 335 | 85 |
| th14 | 纯逻辑 | 7,974 | 0.81 | 0.81 | 1.03 | 1.20 | 1.75 | 0 | 0 |
| th16 | 全速 | 1,273 | 5.87 | 5.04 | 8.87 | 11.20 | 236.67 | 7 | 2 |
| th16 | 正常节拍 | 1,263 | 5.54 | 4.75 | 9.08 | 11.28 | 110.97 | 5 | 2 |
| th16 | 纯逻辑 | 1,267 | 0.56 | 0.28 | 0.41 | 0.49 | 230.50 | 2 | 2 |
| th16 | 全速，含乐曲 | 1,273 | 6.07 | 5.04 | 8.95 | 11.36 | 354.12 | 8 | 2 |
| th16 | 正常节拍，含乐曲 | 1,258 | 5.88 | 4.82 | 9.09 | 11.78 | 352.72 | 9 | 3 |
| th17 | 全速 | 5,983 | 11.54 | 11.29 | 13.84 | 19.18 | 124.88 | 101 | 69 |
| th17 | 正常节拍 | 5,983 | 11.15 | 10.92 | 13.32 | 18.16 | 66.69 | 83 | 68 |
| th17 | 纯逻辑 | 5,983 | 0.43 | 0.42 | 0.55 | 0.68 | 2.09 | 0 | 0 |
<!-- /table:frames -->

`work_ns` 是主线程一帧内更新绘制、音频与呈现的耗时；实战帧取 `active_gameplay` 为 1 的行，装载与转场不计；超过 16.67 ms 记为超限。正常节拍是 60 Hz 软件节拍下的实际每帧耗时；全速是去掉等待后的连续运行；纯逻辑在正常节拍下预载让绘制、上传与位块传送立即返回的库，得到不含光栅化的逻辑耗时。全机软件光栅，llvmpipe 与游戏逻辑共用四个核。

四个入口的纯逻辑 P99 都在 1.3 ms 以内，纯逻辑回放里 th13、th14、th17 没有一帧超过 16.67 ms。正常节拍的数字是 llvmpipe 与逻辑争用四个核时的合计，th14 与 th17 的实战画面在这一环境里 P99 高于 16.67 ms。

## 房间：开局、迟加入观战、自然结算、断线、退出、录像回放

<!-- table:rooms -->
| 目录 | 迟加入观战与断线 | 观战的暂停、回看与直播 | 自然结算（纯延迟） | 自然结算（回滚） |
| --- | --- | --- | --- | --- |
| `th13-mp` | 通过：观战端推进到 312 帧 | 通过：暂停、回看与直播的断言通过 | 通过：离线回放 1,622 帧 | 通过：离线回放 1,623 帧 |
| `th14-mp` | 通过：观战端推进到 120 帧，离线回放 601 帧 | 通过：暂停、回看与直播的断言通过，离线回放 1,202 帧 | 通过：离线回放 1,143 帧 | 通过：离线回放 1,143 帧 |
| `th17-mp` | 通过：两端 602 帧状态相同，观战端 344 帧状态相同，观战端推进到 360 帧，离线回放 602 帧 | 通过：暂停、回看与直播的断言通过 | 通过：两端 1,467 帧状态相同，离线回放 1,467 帧 | 通过：两端 1,472 帧状态相同，离线回放 1,472 帧 |
<!-- /table:rooms -->

每个场景由本机中继加大厅建立房间，两名玩家开局后推进，观战者经大厅的观战入口加入正在进行的房间，播放位置推进到第 120 帧以后。三个多人版各跑四个场景。观战窗口在 Xvfb 上以 640×480 开窗。三个多人版的观战者加入后看到的对局（两名玩家同屏，右侧是两端的成绩）：[th13-mp](spectator-th13mp.png)、[th14-mp](spectator-th14mp.png)、[th17-mp](spectator-th17mp.png)；暂停、回看与直播时的窗口在证据包的 `rooms/` 里。

- **开局**：房间配置的字由各作网页入口自己的换算生成，th13 导入生产转换器，th14 与 th17 运行网页 shell 的 `openRoom`。与准备包一致的配置进入连接并开局。构建字改过一位的配置被拒绝：th13-mp 与 th14-mp 报告原因、停在标题，关闭后以 0 退出；th17-mp 报告原因并以 1 退出。
- **迟加入观战与断线**：观战者退出后两名玩家继续推进 120 帧以上，客机退出后房主回到标题。th17-mp 两名玩家各 602 帧、观战端 344 帧的房间状态（每帧 39 个字）逐帧相同。th14-mp 与 th17-mp 两席在离开房间时保存录像，房主席位的录像由同一程序离线全速播完，分别为 601 帧与 602 帧。
- **观战的暂停、回看与直播**：观战者按 F10 暂停、F10 继续、F11 回看五秒、F12 直播。入口处理每个按键后立即输出一条观战状态，驱动逐键核对：暂停与继续切换播放状态；回看的目标是按键时位置之前的 300 帧（th14-mp 从 775 帧回到 475 帧，th13-mp 从 347 帧回到 47 帧）；直播把前沿一次锁定为目标，到达后转为跟随：th14-mp 与 th17-mp 的观战端追到直播前沿（th14-mp 10 秒后落后 2 帧以内，th17-mp 落后 1 帧以内）；th13-mp 的观战端在 Xvfb 窗口里由 llvmpipe 光栅化，按自己的出帧率追赶，跟随直播时落后前沿 176 帧，10 秒后 63 帧。th14-mp 的观战者随主线的“从当前关卡开始”从关卡起点播放：加入时落后前沿 100 帧以内，由自己的出帧率追赶，F12 直播一次追平。随后观战者退出，双方继续推进，客机退出，房主回到标题。
- **自然结算**：难度取 Lunatic，中立输入到两端全灭，迟加入的观战者消费到末尾；纯延迟与回滚两种模式各跑一次：th13-mp 与 th14-mp 的房间配置由网页 shell 按延迟模式 1／0、预测窗口 0／12 生成，大厅回到所选模式后开局；th17-mp 回滚场景的房间配置里回滚标志为 1。th13-mp 两端各在结算菜单选“保存录像”、取 1 号槽、在名字输入处选“終了”，再回菜单选“返回标题”，房主席位的 1,622 帧录像离线播完。th14-mp 两端在结算与署名处确认后回到标题，1,143 帧录像离线播完。th17-mp 两端各 1,467 帧房间状态逐帧相同，1,467 帧录像离线播完，回放分数与录像记录相同。

## th13 回归摘要与门禁

回归摘要用 th13 的 WASI harness 录下四份演示录像的三种模式：整段回放、绘制摘要、全量绘制摘要，每份按段写成逐帧行。

| 对照 | 文件数 | 结果 |
| --- | ---: | --- |
| 最终源码的 wasm32 与 #304 最新头部 `108961e71` 的 wasm32 | 353 | 逐字节相同 |
| 同一份 harness 源码以 g++ 编到 x64 与 wasm32 | 353 | 逐字节相同 |
| 同一份 harness 源码以 aarch64 g++ 编译、qemu-aarch64 运行与 wasm32 | 353 | 逐字节相同 |

th13 与 th13-mp 各跑一轮 `tools/gate.mjs --group all`（[th13-gates.json](th13-gates.json)）。格式、无注释、WASI harness 与 Web 构建各步通过；th13 的 anm 74 项、ecl 189 项、ui 566 项、items 63 项、audio 28 项、e2e 4 项 全部通过，combat、bomb、js 三组退出码为 0；th13-mp 的 anm 74 项、ecl 189 项、ui 568 项、items 63 项、audio 28 项、e2e 4 项、contracts 9 项、multiplayer 56 项 全部通过。相对 #304 登记的基线记录（`archive/th13-refactor-baseline-20261124`），th13 修复 11 项，新增失败 8 项；th13-mp 修复 14 项，新增失败 8 项。新增的失败都在下面的样本里。

与 #304 的基线记录相比，两轮各有 8 项计入失败，另有 1 项没有计入，原因都在样本。#304 的作者机器上有私有样本：六份 `th13_01`、`th13_ud*` 录像和 `artifacts/score_golden` 下的成绩镜像，本机没有。

- score 的 7 项读取这些镜像，输出“缺 artifacts/score_golden/…”后失败。
- replay 的逐字节往返一项改用 dat 内四份演示录像与浏览器导出录像顶替：两份导出录像重编码后逐字节相同，四份演示录像都是原版录制，重编码后只有头部 0x10 起的 32 位字段不同（原版为 0，录制器写 `0x100`）。这一项的测试源码与录制、解码源码相对 #304 头部没有改动，在 `108961e71` 的检出上用同一组样本得到逐文件相同的结果。
- 没有计入的一项是 `real_replay_decode`：它读取署名 Kaz 的六关私有录像，样本被顶替后断言失败并在越界访问时段错误，进程没有输出结果行，门禁汇总里不出现。

回归摘要与金标 `3a2edeb90`（11 月 26 日登记）对照，事件流 265 行相同，状态行不同。最终源码的逐帧行与 #304 最新头部逐字节相同，这一差异随 #304 在金标登记之后的提交带入。

## Web wasm32 回归

七个入口在 emsdk 6.0.9 下重新构建；th17 两版的发布包打包、th14 两版的帧调度用例、th16 的 WASI harness 重建与回放对照各自通过（[web.json](web.json)、[th16.json](th16.json)）。受原生接入影响的六个入口按 Web 构建的实际编译参数做预处理对照：基线树是最终提交的树去掉原生接入的改动，th13 两版取 #304 头部 `108961e71`，th16 取接入前的 `663112a1a`，th14 两版与 th17-mp 在合并提交的基础上把原生接入的改动逐文件反向套用，主线到 `bbecd9163` 的改动保留（`reference-tree.py`，再把同一改动正向套用回去、逐文件核对与合并提交相同）。同一单元去掉行标后逐行比较，855 个翻译单元里 773 个逐行相同，其余的差异逐个写在表后。th17 的源码在本次接入里没有改动，只在合并 #304 头部时随主线把 `portable/package-eagler.mjs` 的码表载入改成动态导入。七个入口的构建脚本都不含 pthread 选项。

<!-- table:webpp -->
| 入口 | 翻译单元 | 预处理结果相同 | 有差异 | 最终树新增 | 只在基线 | 差异所在单元 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `th13` | 113 | 101 | 12 | 0 | 0 | sdl/Renderer.cpp、game/DrawCapture.cpp、game/PostGameFlow.cpp、game/RunScene.cpp、game/TitleFrame.cpp、sdl/Application.cpp、sdl/ApplicationGame.cpp、sdl/ApplicationTitle.cpp、sdl/AudioDevice.cpp、sdl/BrowserRuntime.cpp、sdl/FileStore.cpp、sdl/FontDevice.cpp |
| `th13-mp` | 130 | 115 | 15 | 0 | 1 | sdl/Renderer.cpp、game/DrawCapture.cpp、game/PostGameFlow.cpp、game/RunScene.cpp、game/TitleFrame.cpp、multiplayer/NetplayRuntime.cpp、multiplayer/Session.cpp、multiplayer/WorldState.cpp、sdl/Application.cpp、sdl/ApplicationGame.cpp、sdl/ApplicationTitle.cpp、sdl/AudioDevice.cpp、sdl/BrowserRuntime.cpp、sdl/FileStore.cpp、sdl/FontDevice.cpp、只在基线 DesktopSwarmTurn.cpp |
| `th14` | 153 | 150 | 3 | 1 | 0 | game/AnmGeometry.cpp、game/GameResources.cpp、game/Localization.cpp、新增 RuntimeHost.cpp |
| `th14-mp` | 164 | 161 | 3 | 1 | 0 | game/AnmGeometry.cpp、game/GameResources.cpp、game/Localization.cpp、新增 RuntimeHost.cpp |
| `th16` | 62 | 47 | 15 | 1 | 0 | sdl/Renderer.cpp、game/GameSession.cpp、game/Gui.cpp、game/Localization.cpp、game/ReplayRecording.cpp、game/Spellcard.cpp、game/TextPaint.cpp、game/TextRaster.cpp、game/TitleScene.cpp、sdl/Application.cpp、sdl/AudioDevice.cpp、sdl/BrowserRuntime.cpp、sdl/FontPainter.cpp、sdl/GraphicsDevice.cpp、sdl/ThpracUi.cpp、新增 ReplayDirectory.cpp |
| `th17-mp` | 233 | 199 | 34 | 0 | 0 | game/BulletDraw.cpp、game/BulletManager.cpp、game/BulletScene.cpp、game/EnemyCallbacks.cpp、game/EnemyCombat.cpp、game/EnemyDamage.cpp、game/EnemyDeath.cpp、game/EnemyManager.cpp、game/EnemyRuntime.cpp、game/GameBattle.cpp、game/GameDraw.cpp、game/LaserCommands.cpp、game/LaserScene.cpp、game/RunGameplay.cpp、game/RunInput.cpp、game/RunPause.cpp、game/RunStageObjects.cpp、game/StageAssets.cpp、game/StageGameplay.cpp、game/StagePauseActions.cpp、multiplayer/AnimationState.cpp、multiplayer/AppFrameState.cpp、multiplayer/PickupState.cpp、multiplayer/ProjectileState.cpp、multiplayer/StageEntry.cpp、multiplayer/StageState.cpp、sdl/Application.cpp、sdl/ApplicationEnding.cpp、sdl/ApplicationGame.cpp、sdl/ApplicationLoading.cpp、sdl/ApplicationTitle.cpp、sdl/AudioDevice.cpp、sdl/BrowserRuntime.cpp、sdl/SceneDisplay.cpp |
<!-- /table:webpp -->

- th13 的 12 个单元：`portable/sdl/Renderer.cpp` 的重采样着色器把变量 `packed` 改名 `packedColor`；`game/DrawCapture.cpp` 与 `TitleFrame.cpp` 只多出 `DrawCapture.hpp` 里随编译器选择的 `noinline` 宏留下的空行；`PostGameFlow.cpp` 把第六关通关的帧数写成常量 `stage6_clear_ticks`（380，判断与原先等价），`RunScene.cpp` 与 `ApplicationTitle.cpp` 随头文件多出这一行；`sdl/` 各单元多出 `RuntimePaths`（资源、存档与字体路径，Web 下仍是 `/assets`）与 `native_replay_dialog` 钩子，`BrowserRuntime.cpp` 的手柄采样改用共享的 `eagler::input::SampleJoystick`，`AudioDevice.cpp` 带入设备回调供数的曲目源与流锁（浏览器端仍是主线程补队列），`FontDevice.cpp` 的主字体路径取自 `runtime_paths.font`（缺省 `/msgothic.ttc`）。
- th13-mp 在这 12 个单元之外，`multiplayer/NetplayRuntime.cpp`、`Session.cpp`、`WorldState.cpp` 与 `sdl/Application.cpp`、`ApplicationGame.cpp`、`BrowserRuntime.cpp` 多出 `NetplayRuntime.hpp` 带进来的内容：声明相同、换行不同（这个头文件与 `NetplayRuntime.cpp` 按 `.clang-format` 重新排了版），以及目标分支已有的原生房间传输开关（`TH13_NATIVE_ROOM`）；`WorldState.cpp` 多出常量一行。只在基线里的 1 个单元是 `common/src/netplay/DesktopSwarmTurn.cpp`：#304 头部的构建把不带 `Native` 前缀的共享源文件全部编进来，原生接入改为名单（9 个文件）后不再编译它。
- th14 与 th14-mp：`AnmGeometry.cpp` 的两个常量加 `static`；两个游戏单元不再展开 `SDL3/SDL.h`，改调宿主层的 `RuntimeHost::FileExists` 与 `ReadFile`，这两个函数在新增的 `sdl/RuntimeHost.cpp` 里调用与原先相同的 `SDL_GetPathInfo` 与 `SDL_LoadFile`。
- th17-mp 的 34 个单元：`BulletManager.hpp` 与 `AnmCheckpoint.hpp` 里的三处 `__builtin_ctz` 换成 `BitScan.hpp` 的 `trailing_zero_bits`，`multiplayer/ProjectileState.cpp` 的 `__builtin_popcount` 换成 `population_count`；包含这两个头文件的单元随之多出一个内联函数与 `<cstdint>` 的类型定义，其中 `BulletDraw.cpp`、`BulletManager.cpp`、`BulletScene.cpp`、`LaserScene.cpp` 的差异主要是这些类型定义出现的位置不同。`sdl/BrowserRuntime.cpp` 另多两行：房间结算后停在标题时清零演示空闲计时。
- th16：`portable/sdl` 渲染器同 th13 的原生改动同步（帧缓冲完整性检查、`sdl_gl_checks` 导出与 GL 错误排查开关，重采样着色器的 `packed` 改名 `packedColor`），共享头把 GPU 结构的 `verified` 成员、`verify_framebuffer` 与 `sdl_gl_checks` 的声明带进 `GraphicsDevice.cpp`；`Localization` 的 thcrap 根路径从常量改成默认值相同的成员，`Gui.cpp`、`Spellcard.cpp`、`TextPaint.cpp`、`TextRaster.cpp` 只多出这一行；`GameSession` 新增从文件启动回放与回放状态查询；录像目录枚举移到新增的 `ReplayDirectory.cpp`，`TitleScene.cpp` 不再展开 `dirent`；字体与码表的路径查找移进 `th16::sdl::paths`（`FontPainter.cpp`）；`AudioDevice.cpp` 带入设备回调供数的曲目源与流锁，浏览器端仍是主线程补队列；`Application.cpp` 与 `BrowserRuntime.cpp` 的步进接口多出帧分段计时与录像参数；`ReplayRecording.cpp` 与 `ThpracUi.cpp` 只有空行差异。

结果与逐单元差异见 [web-preprocess.json](web-preprocess.json) 与证据包的 `web/preprocess/`。

## th16 原生桌面版

th16 的源码自上一版记录（`e1858c2a6`）以来没有改动，x64 与 arm64 两个原生可执行文件、Web 模块与 WASI harness 的 SHA-256 与当时相同（[hosts.json](hosts.json)、[web.json](web.json)、[th16.json](th16.json)）；下面各段的套件、抓屏与冒烟记录沿用当时的产物，x64 的回放、门禁与 CTest 在本版提交上重跑。

节点测试套件共 916 项，在同一个 x64 镜像里对两棵树各跑完整一轮：接入前的基线树与 `e1858c2a6`。两轮各 863 项通过、24 项失败、29 项跳过，逐项清单相同。失败的 24 项都是 `draw.test.mjs` 的深层顶点对照，跳过的 29 项是标题各画面与文字绘制的原版对拍 20 项和参考未按当前原版重采的长绘制流 9 项，它们都要读取镜像外的原版导出与 oracle 环境；通过的 863 项里有 28 例长绘制流与原版对拍。开发镜像补齐这些资源：在 `e1858c2a6` 上重建 harness，标题各画面与文字绘制的 20 项全部通过，深层顶点对照的 1 例通过；更早一轮在录像目录改动之前的树上整跑，已完成的 161 项全部通过，其中绘制结构 26 例、长绘制流 28 例与深层顶点 4 例是与原版逐帧对拍的原版对照（[th16.json](th16.json)）。

窗口与键盘：Xvfb 里用 xdotool 发物理键码，从标题经难度、自机、实战、符卡、暂停、保存录像回到标题，共 25 张 640×480 抓屏，结束时成绩文件、配置与录像落在存档目录（[X11 窗口的实战画面](th16-native-gameplay.png)）。同一份按键序列在无头 Chromium 的 Web 入口上重走一遍：启动页装载原版 `th16.dat` 与字体后 1,586 ms 进入标题，25 张抓屏各自记录场景、标题画面、光标与关卡状态，从实战、暂停菜单、录像槽与名字输入一路回到标题并退出（[Web 入口的实战画面](th16-web-gameplay.png)）；没有未捕获异常；控制台输出只有可选资源（缺省的字体、乐曲文件与站点图标）的 404，以及浏览器对 `ScriptProcessorNode` 的弃用提示（[th16.json](th16.json)）。这台机器的 WebGL2 由 SwiftShader 软件实现，逻辑帧率约 15.2 帧/秒，序列按逻辑帧推进等待。

音频：th16 的供数从每帧补队列改为音频设备回调，主线程对混音器的每次改动取 SDL 流锁。离线混音与迁移前逐块相同（参考用例 `th16-sound`）；X11 一轮里设备回调送出 3,393,536 帧、3,314 块，失败 0 次。ThreadSanitizer 构建下的 253 项检查通过。

录像目录：Windows 分支改用宽字符接口后，Wine 实测 `FindFirstFileW` 会先给出 `.` 与 `..`，已跳过；空目录串直接返回空列表。Linux 替身对照与 Wine 下六组目录（含中文与带重音的目录名）各三种顺序都与 POSIX 分支一致（[th16.json](th16.json)）。

## 本轮修正

- **Windows 核心的三处 MSVC 专用写法**：GitHub Actions 的 MSVC 构建 th14、th14-mp 时，`MsvcCompat.hpp` 里 `__builtin_assume_aligned` 的两个自定义重载与 `<intrin.h>` 自带的声明并存而二义，删除自定义声明；`AnmGeometry.cpp` 的两个无捕获 lambda 引用函数内的 `constexpr` 浮点常量，在 `/fp:strict` 下需要捕获，常量改为 `static constexpr`。th17-mp 的 `AnmCheckpoint.hpp`、`BulletManager.hpp` 与 `ProjectileState.cpp` 直接使用 `__builtin_ctz` 与 `__builtin_popcount`，改用 `BitScan.hpp` 的 `trailing_zero_bits` 与寄存器内的位计数。Linux x64 的 510 个 g++ 目标文件与 th14 两版的 emcc 单元逐字节不变，th17-mp 的 Web 模块在修正前后两次完整构建里 SHA-256 相同（233 个目标文件里 231 个逐字节相同，另外两个是改动所在单元的 thin LTO 位码；证据包 `builds/msvc-object-identity.txt`、`builds/web-objects/`）。
- **观战按键的取样**：th14-mp 的入口处理观战按键后立即输出一条观战状态（与 th13-mp 的入口一致），房间驱动按状态识别每个按键的结果。
- **Native ports 工作流**：arm64 矩阵六处模拟器取值带多余的引号，已修正；Linux 作业的稀疏检出补上 `ports/th14/tests/native`，th14-mp 的参考用例引用这里的源码。
- **th17-mp 自然结算**：结算后停在标题 30 秒切入单人演示时，联机席位构造失败。处于房间结算态时不再启动标题演示；纯延迟与回滚两个自然结算场景里，观战者消费到末尾后三端正常退出。
- **GLX 交换间隔**：GLX 没有交换间隔扩展时照常启动，读回 0。
- **th16 录像目录**：见上一节。
- **th13-mp 的共享源文件名单**：`common/src/netplay` 并入原生传输源文件后，Web 构建与 e2e、combat 套件按名单只编译用到的源文件。

## 验证范围

- Windows 的核心证据来自 GitHub Actions：七个核心在 windows-2022（MSVC 19.44）与 windows-11-vs2026-arm64（MSVC 19.52）上构建并通过参考用例。本机的 clang-cl 近似用于在 Wine 下执行 x86_64 的参考用例，它不编译 MSVC 专用的分支。Windows 完整宿主在真实显卡、声卡上的运行另按运行包验收。
- arm64 的全部运行都在 qemu-aarch64 的用户态模拟里，帧时数字取自 x64。th13 在 arm64 上的整段对照关闭了光栅化，带光栅化的呈现证据是交换间隔 300 门禁实际提交的 300 帧。
- 帧时是 llvmpipe 软件光栅下的数字，逻辑与光栅共用四个核。
- Web 的运行记录是 th16 一项；其余六个入口的证据是构建、现有测试套件与预处理对照。
- th13 门禁的样本说明见上文的回归摘要一节。

## 附件

| 文件 | 内容 |
| --- | --- |
| [ci-check-runs.json](ci-check-runs.json) | GitHub Actions 在源码提交 `08bc105b5` 上的检查运行，以及 “Game cores” 各作业里每个核心的编译器与 CTest 结果 |
| [cores.json](cores.json) | 七个核心在四个目标上的参考用例，本机 clang-cl 近似的构建与 Wine 下的参考用例 |
| [hosts.json](hosts.json) | 十四个完整 SDL 宿主的 CTest 与可执行文件 SHA-256 |
| [packages.json](packages.json) | 三个多人版准备包的身份校验与入口检查 |
| [replays.json](replays.json) | 回放输入摘要、逐帧状态摘要、跨运行对照与帧时统计 |
| [gates.json](gates.json) | 入口门禁四项检查 |
| [rooms.json](rooms.json) | 房间场景结果与观战窗口抓屏清单 |
| [th13-regression-digest.json](th13-regression-digest.json)、[th13-gates.json](th13-gates.json) | th13 回归摘要对照与两轮门禁 |
| [web.json](web.json)、[web-preprocess.json](web-preprocess.json) | Web 构建摘要与预处理对照 |
| [merge.json](merge.json) | #304 最新头部的合并：来源、th13 两个目录的到达情况、冲突与解法 |
| [th16.json](th16.json) | th16 套件、WASI 对照、录像目录、Web 冒烟与抓屏 |
| `spectator-th13mp.png`、`spectator-th14mp.png`、`spectator-th17mp.png` | 三个多人版的观战窗口 |
| `th16-native-gameplay.png`、`th16-web-gameplay.png` | th16 原生窗口与 Web 入口的实战画面 |
| `native-group-th13-th14-th16-th17-20261204-evidence.zip` | 驱动脚本、容器镜像定义、日志、逐帧 CSV、回归摘要、预处理差异与截图，附文件清单 |
