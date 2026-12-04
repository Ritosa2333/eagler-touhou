# 萃梦想多人版开发

从仓库根目录运行：

```sh
npm run build:runtime -- --game=th075 --variant=multiplayer --emsdk=/path/to/emsdk
node ports/th075-mp/portable/package-eagler.mjs --multiplayer
node --test ports/th075-mp/tests/eagler/*.test.mjs
```

源码位于 `web/cpp/`，浏览器 Shell 位于 `web/sdl-runtime/`。本作使用 `common/include/`、`common/src/netplay/` 和 `common/browser/adonis-calibration.mjs`；编译记录同时包含实际公共输入哈希，打包时重新核验。构建输出到 `web/artifacts/sdl3-multiplayer/`，打包输出到 `build-eagler-multiplayer/`。

启动器开发站将 `th075mp` 指向本目录的 `build-eagler-multiplayer/th075.html`，普通版使用 `ports/th075` 的独立输出。开发站清单检查逐项核对全部多人产品的 Runtime 归属。

录像工作区沿用普通版的[共享播放器接口](../../th075/docs/DEVELOPMENT.md#共享录像播放器)，与实时房间使用各自的启动入口。`replay/*.rep` 由现有原生记录流程生成，通过共用 `playback` 命令读取与播放。

## 联机房按需下载

从已准备的 `th075.data` 和同目录的 `music/` 生成联机房资源目录。游戏数据保留现有 zlib 字节，音乐沿用现有 OGG。

```sh
node ports/th075-mp/portable/prepare-split-content.mjs --prepared=/private/th075/assets-ogg --output=/private/publish/th075mp
```

将输出目录同源发布，例如放在 `/assets/th075mp/`。JSON 和 BIN 文件名包含 SHA-256，可以用长期缓存。部署新版多人 Runtime 后，在站点清单的 `games.th075` 写入 `th075MultiplayerAssets`，`path` 填索引的站内路径，`sha256` 填脚本返回的哈希。导入站点继续使用本地数据包。

房间先下载索引和音乐目录，字体由 Host 挂载共用的 `msgothic.ttc`、`unifont.otf`，按实际用字生成字形。旧索引中的 `original-glyphs.bin` 不参与加载，新索引不再包含字形位图库。发布房间就绪前，沿原生入口准备标题与三张选角图集，避免慢端开局后仍在加载选角画面而错过信令接入期限。角色、关卡和音乐沿实际读取顺序取用，音乐关闭时不会读取 OGG。角色脚本中共用的胜利对白随文件加载。剧情专用画面和片尾曲从联机索引排除。普通版、录像浏览和没有该清单字段的部署使用原有数据包入口。

每个分片连续 30 秒没有收到数据时失败，开战资源屏障最多等待 10 分钟。该屏障持续处理连接状态，双方都加载完成后才推进下一帧，不能把正常的冷缓存下载套用对局输入超时。

下载文件的 SHA-256 校验容器完整性；联机内容兼容使用 `common/formats/th075-content.mjs` 的 `gameplayIdentity`，普通版与多人版通过各自的 `portable/content-bundle.mjs` 复用。后者按排序后的资源路径计算解压内容哈希，排除字体、音乐及已定义的剧情专用资源。因此压缩方式、字体来源不同的导入包与下载包仍可兼容，玩法资源变化则产生不同身份。导入转换在读取原始条目时记录身份，拆分工具将身份写入索引。Runtime 读取索引中的身份，缺失时拒绝该索引，不为计算身份提前下载整套资源。

本地 DATA 通过现有 Blob 传输入口交接，只读取目录和场景需要的切片。导入使用已有转换 Worker 的快速 zlib 压缩，不进行整套字形预生成。本地音乐先准备标题曲 `sys00_op.ogg` 与 `00a.ogg`，后续曲目在房间标题呈现后继续准备。缺失曲目时暂时静音，资源补齐后的下一次正常切歌可以播放；不在后台完成瞬间强制重播。

动态文字遵循[共用字体契约](../../../common/fonts/README.md)。语言包使用 `th075-localization/2`，提供编码表和字体路径。共用 Unifont、Ume Gothic 不重复装入翻译包，其他字体须附许可证。新版 Runtime 和完整中英文语言包必须一起发布，旧 GG75 字库包不能混用。

`portable/input/KeyboardMap.inc` 与原生源码、渲染器和 common 头文件共同参与构建输入身份核对，按键映射更新会使对应编译缓存失效。

原生协议检查需要 WASI SDK，通过 `EAGLER_WASI_CXX` 指定 `clang++`，然后运行 `node ports/th075-mp/web/scripts/test-multiplayer.mjs`。检查覆盖 D=0/1/2/9、丢包重排、回滚修正和冲突状态中止。

真实双端标题预加载检查从 `launcher/` 运行 `node tests/browser/test-room-title-preload.mjs th075 0`，纯延迟模式用最后参数 `1`。通过 `ROOM_PREVIEW_RUNTIME`、`ROOM_PREVIEW_DATA`、`EAGLER_SHARED_GOTHIC`、`EAGLER_SHARED_UNIFONT` 显式提供当前 Runtime 和私有输入。测试比较不同等待时长后的对局状态、禁止 demo，并验证开局复用实例。

房间标题可使用本地键盘、手柄和触控进入 Options 并调整设置。原生采样保留方向与选项操作，标题中的开始对局和退出由房间接管。`launcher/tests/browser/test-room-options.mjs` 通过托管按键进入选项，再用聚焦后的物理按键调整设置，保存原生场景号和各阶段画面；通过 `ROOM_OPTIONS_INPUTS` 提供各作的 `runtime`、`data` 路径，通过 `ROOM_OPTIONS_GAMES=th075` 选择本作。

八作菜单检查与调整设置后的双端开局见[房间原生选项操作](../../th09/docs/records/2026-10-26-room-options.md)。双端驱动增加 `ROOM_PREVIEW_OPTIONS=1`，分别进入原生选项、调整一端设置，再比较正式对局的同帧状态与实例复用。

历史验收按原始哈希核验，目录映射与普通版共用。原生协议、双端浏览器、手机设备和公网长时间对局按场景分别记录输入与结果。

旁观沿原生对局入口重放全席位已确认输入。Relay 使用 th075 独立的 `EPTM` 与 `EPNP` 标记核验时序和输入，双端浏览器驱动同时比较旁观者、玩家的同帧状态与暂停／重开流程。

新版多人 Runtime 通过 `EPTS` 声明支持中途旁观。Relay 从运行时声明能力起保留时序包，收到第 0 帧后开放中途入场，按序补发时序与开局输入，再发送实时确认帧。开局前登记的观众接入时也会保留这段历史。中继为每局保留最多 30 分钟的输入，达到上限后停止接受中途加入，已经追上实时流的观众可继续观看。观战端可暂停、拖动时间轴和回到直播。向后拖动会从对局初始状态重新模拟。

使用本地 Relay、新构建的诊断 Runtime 和已准备的 `th075.data` 做浏览器验收。启动 `web/tests/multiplayer/browser-host.mjs` 后，运行 `node ports/th075-mp/web/tests/multiplayer/browser-match.mjs --late-spectator`，检查零观众开局、中途加入、暂停时持续收帧、回拖后与玩家同帧状态一致，以及继续播放和追到直播。
