# 萃梦想多人版开发

从仓库根目录运行：

```sh
npm run build:runtime -- --game=th075 --variant=multiplayer --emsdk=/path/to/emsdk
node ports/th075-mp/portable/package-eagler.mjs --multiplayer
node --test tests/th075/*.test.mjs
```

共享检查分别覆盖两席玩家的选角准备、观众直接接入和连续对局的回放边界。设置 `WASI_SDK_ROOT` 后运行 `node tests/th075/animation-presentation.mjs --variant=multiplayer` 核对多人版的实际动作帧。

源码位于 `web/cpp/`，浏览器 Shell 位于 `web/sdl-runtime/`。本作使用 `common/include/`、`common/core/netplay/` 和 `common/browser/adonis-calibration.mjs`；编译记录同时包含实际公共输入哈希，打包时重新核验。构建输出到 `web/artifacts/sdl3-multiplayer/`，打包输出到 `build-eagler-multiplayer/`。

启动器开发站将 `th075mp` 指向本目录的 `build-eagler-multiplayer/th075.html`，普通版使用 `ports/th075` 的独立输出。开发站清单检查逐项核对全部多人产品的 Runtime 归属。

录像工作区沿用普通版的[共享播放器接口](../../th075/docs/DEVELOPMENT.md#共享录像播放器)，与实时房间使用各自的启动入口。`replay/*.rep` 由现有原生记录流程生成，通过共用 `playback` 命令读取与播放。

## 联机房按需下载

当前发布使用下述完整资源目录，普通版、多人版和录像共用逐文件缓存。原生加载请求交给 Host，缺少资源时暂停逻辑推进，资源就绪后继续。每个资源通过 Package 声明校验 SHA-256，首次读取才下载。音乐关闭时不会读取 OGG。

Runtime 统一通过 Host 读取 Package Store，原版资源按内容哈希持久化。旧 `th075MultiplayerAssets` 直取分支已退出运行入口，更新时须同时发布新索引和兼容的普通版、多人版程序。

每个分片连续 30 秒没有收到数据时失败，开战资源屏障最多等待 10 分钟。该屏障持续处理连接状态，双方都加载完成后才推进下一帧，不能把正常的冷缓存下载套用对局输入超时。

下载文件的 SHA-256 校验容器完整性；联机内容兼容使用 `common/formats/th075-content.mjs` 的 `gameplayIdentity`，普通版与多人版通过各自的 `portable/content-bundle.mjs` 复用。后者按排序后的资源路径计算解压内容哈希，排除字体、音乐及已定义的剧情专用资源。因此压缩方式、字体来源不同的导入包与下载包仍可兼容，玩法资源变化则产生不同身份。导入转换在读取原始条目时记录身份，拆分工具将身份写入索引。Runtime 读取索引中的身份，缺失时拒绝该索引，不为计算身份提前下载整套资源。

### 完整资源目录

准备包含剧情图片和片尾曲的共用目录，可直接读取原版 `th075.dat`、`th075b.dat`，不生成中间 `.data`：

```sh
node ports/th075/portable/prepare-resources.mjs --original=/private/th075 --music=/private/th075-ogg --output=/private/publish/th075
```

`--scope=all` 是默认值。`--music` 可省略，此时读取原版目录下已有的 `music/`；没有 OGG 时只生成游戏资源。`--prepared` 可替代 `--original`，用于将已有 `.data` 转为相同目录。

完整索引采用 `eagler-touhou/th075-resources/1`。每个资源以压缩内容的 SHA-256 命名，扩展名为 `.z`，音乐沿用 `.ogg`，音乐目录使用 `.bin`。`.z` 为原始长度的小端 32 位整数加 zlib 内容，导入和发布统一使用已锁定的 fflate 与 `RESOURCE_COMPRESSION_OPTIONS`。索引最后写入，每个 `.z` 同时声明原始大小和原始 SHA-256。相同压缩字节只存一份，重复导入可按原始身份复用已压缩资源。

转换复用 `th075Resources`，可逐文件交给异步 `onResource`，写完后再处理下一文件。正式发布由 `launcher/scripts/prepare-th075-content.mjs` 生成 `th075.resources.json`，Package 的 base 仅包含索引和共享字体，资源、音乐为可选组件。发布器核验普通版与多人版 Shell 均声明 `th075Resources:1` 后才接受新资源格式。

旧 DATA 通过 Blob 读取并转换，成功安装前保留原代次。导入使用已有转换 Worker 压缩，不进行整套字形预生成。本地音乐先准备标题曲 `sys00_op.ogg` 与 `00a.ogg`，后续曲目在房间标题呈现后继续准备。缺失曲目时暂时静音，资源补齐后的下一次正常切歌可以播放。

动态文字遵循[共用字体契约](../../../common/fonts/README.md)。语言包使用 `th075-localization/2`，提供编码表和字体路径。共用 Unifont、Ume Gothic 不重复装入翻译包，其他字体须附许可证。新版 Runtime 和完整中英文语言包必须一起发布，旧 GG75 字库包不能混用。

`portable/input/KeyboardMap.inc` 与原生源码、渲染器和 common 头文件共同参与构建输入身份核对，按键映射更新会使对应编译缓存失效。

原生协议检查需要 WASI SDK，通过 `EAGLER_WASI_CXX` 指定 `clang++`，然后运行 `node ports/th075-mp/web/scripts/test-multiplayer.mjs`。检查覆盖 D=0/1/2/9、丢包重排、回滚修正和冲突状态中止。

真实双端标题预加载检查从 `launcher/` 运行 `node tests/browser/test-room-title-preload.mjs th075 0`，纯延迟模式用最后参数 `1`。通过 `ROOM_PREVIEW_RUNTIME`、`ROOM_PREVIEW_DATA`、`EAGLER_SHARED_GOTHIC`、`EAGLER_SHARED_UNIFONT` 显式提供当前 Runtime 和私有输入。测试比较不同等待时长后的对局状态、禁止 demo，并验证开局复用实例。

房间标题可使用本地键盘、手柄和触控进入 Options 并调整设置。原生采样保留方向与选项操作，标题中的开始对局和退出由房间接管。`launcher/tests/browser/test-room-options.mjs` 通过托管按键进入选项，再用聚焦后的物理按键调整设置，保存原生场景号和各阶段画面；通过 `ROOM_OPTIONS_INPUTS` 提供各作的 `runtime`、`data` 路径，通过 `ROOM_OPTIONS_GAMES=th075` 选择本作。

八作菜单检查与调整设置后的双端开局见[房间原生选项操作](../../../archive/th09-room-options-20261026/2026-10-26-room-options.md)。双端驱动增加 `ROOM_PREVIEW_OPTIONS=1`，分别进入原生选项、调整一端设置，再比较正式对局的同帧状态与实例复用。

历史验收按原始哈希核验，目录映射与普通版共用。原生协议、双端浏览器、手机设备和公网长时间对局按场景分别记录输入与结果。

旁观沿原生对局入口重放全席位已确认输入。Relay 使用 th075 独立的 `EPTM` 与 `EPNP` 标记核验时序和输入，双端浏览器驱动同时比较旁观者、玩家的同帧状态与暂停／重开流程。

新版多人 Runtime 通过 `EPTS` 声明支持中途旁观。Relay 从运行时声明能力起保留时序包，收到第 0 帧后开放中途入场，按序补发时序与开局输入，再发送实时确认帧。开局前登记的观众接入时也会保留这段历史。中继为每局保留最多 30 分钟的输入，达到上限后停止接受中途加入，已经追上实时流的观众可继续观看。观战端可暂停、拖动时间轴和回到直播。向后拖动会从对局初始状态重新模拟。

使用本地 Relay、新构建的诊断 Runtime 和已准备的 `th075.data` 做浏览器验收。启动 `web/tests/multiplayer/browser-host.mjs` 后，运行 `node ports/th075-mp/web/tests/multiplayer/browser-match.mjs --late-spectator`，检查零观众开局、中途加入、暂停时持续收帧、回拖后与玩家同帧状态一致，以及继续播放和追到直播。
