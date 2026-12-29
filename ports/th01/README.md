# TH01 主项目适配

[验收指南](../../docs/adaptation/README.md) · [来源迁移](../../docs/migration/th01-eagler-20261025.md)
[原仓库说明](README-UPSTREAM.md) · [来源与子树维护](../../docs/migration/th01-eagler-20261025.md)

`ports/th01` 将 TH01 的原生 C++／WebAssembly 核心接入 Eagler Touhou 主启动器。单人分数存于主项目 `/savesth01`，多人分数与单人隔离；建房、落座、准备、开局、Relay/WebRTC 传输和离开由主项目负责。游戏内模拟与多人同步继续使用 TH01 原有核心。

在 monorepo 根目录运行：

```powershell
npm --prefix launcher run build:ui-rewrite
node ports/th01/scripts/dev.mjs
```

打开 `http://127.0.0.1:18310/?test=th01`。脚本从本目录代码与相邻 `../th01-multiorb-lab/web` 资源 构建 `build-eagler/` 和本地 `content/th01.data`，并启动主 Launcher 与 Relay。单人存档文件为 `scores.dat`；多人使用独立 `/savesth01mp` 命名空间。该核心不使用 PC-98 模拟器。

可重复验证：

```powershell
node ports/th01/tests/contracts.mjs
node ports/th01/tests/transport.mjs
node ports/th01/tests/browser.mjs
node ports/th01/tests/launcher-browser.mjs
node ports/th01/tests/launcher-room-browser.mjs
```

在仓库根目录运行 `node tests/pc98/packaged-shell.mjs th01 ports/th01/build-eagler`，使用独立的 Chromium 会话检查两版模块装载、首次开局前导入成绩和退出重开后的存档隔离。此检查使用实际 WASM 和合成数据包。

`browser.mjs` 使用实际 WASM 和资源包检查单人呈现、存档协议与多人帧同步；Launcher 测试从主项目验证安装和房间入口。`PC98_TEST_PLAYERS=3` 可将 Runtime 测试切换至三人，`PC98_TEST_RELAY=1` 强制使用 Relay。运行日志和截图写入忽略目录 `.cache/`。

入口仍标记为 `testOnly`。当前适配保留原生游戏和输入同步；主项目录像播放工作台与原生命令录像编解码不在此适配中。原始实验仓库不被构建脚本修改。来源提交与 Git 子树状态见 [迁移登记](../../docs/migration/th01-eagler-20261025.md)。

本地验收覆盖主 Launcher 单人安装与呈现、双人建房与加入、座位、预载、游戏检查、准备开局、键盘按下与释放、协议结束后同房再开，以及离开房间。真实 WASM 三人 Relay 对局已推进超过 480 个确认帧。游戏原生暂停菜单退出、移动设备与远程网络另作验收。

封面采用 THBWiki 原版外包装扫描，来源链接与 SHA-256 保存在 `artwork/cover-source.json`。原生逻辑来源包括 ReC98 `debloated` 提交 `28d59d31331e27fcbe61d1b65bd8c0cd618757d8`；构建产物 `NOTICE.html` 保留这一来源和图标许可。

构建器默认使用当前 `ports/th01/web` 的代码；通过 `--assets=<原运行时 web 目录>` 提供游戏资源和预编译核心。`PC98_ASSETS_DIR` 可覆盖开发脚本默认的资源路径。源码基线与资源清单见 [source-import.json](source-import.json)，每次构建的实际输入哈希写入 `content/source.json`。

### 原版开场

用原运行时资源和 [PC-98 合集盘](https://archive.org/details/pc98-touhou-cd) 的 `pc98-touhou-cd.iso` 构建含 ZUN Soft 与标题演出的新版 `th01.data`：

```sh
node ports/th01/scripts/build-eagler.mjs --assets="<原运行时 web 目录>" --original-disc="<pc98-touhou-cd.iso>"
```

开发启动脚本也接受环境变量 `PC98_TH01_ORIGINAL_DISC`。原盘素材只写入本地资源包，开发 Launcher 通过同一安装入口读取新包。未包含开场素材的旧资源包继续直接进入标题菜单；选关练习与多人房间直接入场。

单人开场在 HIT KEY 后从中线展开标题菜单框，边框到位后显示选项。START 以 16 级调色板渐隐切入神社，保留关卡逐字演出与原音效。最后一命耗尽后先播放灵梦倒地、交替滚屏与五向粒子，再显示续关。倒地和粒子取自原盘 `MIKO.PTN`，随同新版资源包装入。

单人标题菜单的 ABOUT 展示同人改编来源与免责声明。联机玩家从各自视角看到约 75% 不透明的队友角色，自己的角色仍以全不透明绘制在最上层；观战保留原绘制。

TH01 核心依次应用 [风转场](scripts/patch-sariel-wind.cjs)、[暂停调色板](scripts/patch-pause-palette.cjs)、[开球重置](scripts/patch-orb-reset.cjs)、[标题选项与联机视角](scripts/patch-player-view.cjs) 补丁。提交 `7b84957d6` 中的 `ports/th01/web/game.wasm` 已包含前两步，可直接作为开球重置补丁的输入：

```sh
npm ci --prefix ports/th01/scripts
node ports/th01/scripts/patch-orb-reset.cjs <输入.wasm> <重置版.wasm>
node ports/th01/scripts/patch-player-view.cjs <重置版.wasm> <输出.wasm>
```

四位调色板与渐变时间步使用 [PC-98 浏览器框架](../../common/browser/pc98-palette.mjs)；GRP 导入使用 [Pi 像素流解码器](../../common/families/pc98/pi-image.mjs)。TH01 自己定义原盘文件位置、过场编排与原生暂停／关卡／球规则。WASM 补丁绑定到对应的 TH01 核心。

## 主项目输入控制

主项目在构建目录中编译单人与房间各自的输入控制模块。使用带有 wasm-ld 的 clang++，通过 `TH01_WASM_CXX` 指向编译器或先启用 Emscripten 环境。复用预构建的 `solo-controls.wasm` 和 `room-controls.wasm` 时，以 `TH01_CONTROLS_BUILD` 指向它们所在的目录。独立调试页保留原有输入实现，供主项目做逐帧对照。

将 `TH01_TEST_RUNTIME` 指向新生成的 `build-eagler` 后，运行 `node --test tests/th01/*.test.mjs`，可核对两人和三人输入、单人结果等待、浏览器 Worker 回滚与副作用发布。
