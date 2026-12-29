# TH02 东方封魔录 · SoEW Native

[验收指南](../../docs/adaptation/README.md) · [原作还原清单](native-solo/PC98-FIDELITY.md) · [来源与子树维护](../../docs/migration/th02-eagler-20261025.md)

书库单人、二至三人合作和观战都运行 SoEW Native。单人的练习、设置、成绩和 `.rep` 在游戏内管理；合作从 Eagler 大厅开局。

## 构建与启动

按 [SoEW Native Web](native-solo/WEB.md) 构建 `soew-full` 并准备素材、字形和音源。在仓库根目录运行：

```powershell
uv run ports/th02/native-solo/tools/import_wiki_story.py ports/th02/native-solo/build-web/content
node ports/th02/scripts/build-eagler.mjs --native-build=ports/th02/native-solo/build-web
npm --prefix launcher run build:ui-rewrite
node ports/th02/scripts/dev.mjs
```

用 `TH02_NATIVE_BUILD` 可指定另一 SoEW 构建目录。脚本启动 Launcher 和 Relay，测试入口为 [书库](http://127.0.0.1:18320/?test=th02) 和 [联机大厅](http://127.0.0.1:18320/lobby.html?test=th02)。Runtime 包含 SoEW WASM，DATA 提供原生素材、字形和游戏音源，幺乐团录音由 Launcher 按曲下载。

Eagler DATA 内置简、繁中文剧情，单人、合作和观战在进入游戏前读取同一份 `chinese-story-v1.pack`。译文来源及许可见 [SoEW Native](native-solo/README.md#optional-inputs)。

普通版沿用 `/soew/save` 和 `/soew/rep`，多人版使用独立的 `/soew/savemp` 和 `/soew/repmp` 数据库。旧版的共享数据保留在普通目录，不自动迁移。房间预览和观战只读取多人数据库，退出后不写回。

在仓库根目录执行 `node tests/pc98/packaged-shell.mjs th02 ports/th02/build-eagler` 检查两版模块装载，再用 `node tests/th02/native-browser.mjs ports/th02/build-eagler` 检查实际 IDBFS 读写和画布重绘。后者用测试帧替代原版启动与步进，模拟画布恢复并核实没有重复采样或走步。

用 `node tools/ports/required-tests.mjs tests/pc98/native-input.test.mjs -t th02` 验证短按跨帧保留与复位。将 `TH02_TEST_BUILD` 指向含 `full.mjs` 的构建目录，`TH02_TEST_DATA` 指向自备的 `th02.data`，运行 `node tools/ports/required-tests.mjs tests/th02/confirmed-browser.mjs`。Chromium 对比玩家、纠正后的同伴与观众，核对每帧音效和暂停状态。

## 源码许可与部署审核

SoEW Native 自有代码按 [GPL-3.0-only](native-solo/LICENSE) 分发，保留上游 [MIT 版权声明](native-solo/LICENSE-MIT-ORIGINAL)。Runtime 随包发布许可证和 [NOTICE](native-solo/NOTICE)。NOTICE 登记编入 WASM 的 th98port 版本和组件；公开部署需要有对应的分发授权，以及与二进制匹配的源码。游戏 DATA、字体和独立音源的权利与代码许可证分开核对。

## 触控与网页设置

书库和联机大厅共用触控布局及设置。限速滑动可沿任意方向移动，松手停止追踪。单人滑动写入原生录像，联机滑动进入同步输入；房间禁止无限速时，滑动遵守机体限速。单人触控提供 Backspace 与 F12，打开后可直接点按练习器面板。玩家只看见自己的判定点，观战保留全员视角。网页语言、音乐音源、音乐与音效音量、常显判定点和联机本机定位线由原生运行时读取。

## 联机与观战

建房后选难度、机体并准备即可开局。房间默认启用高速连射，房主关闭后大厅特殊玩法显示「禁用连射」。普通房和挑战房使用同一个引擎。联机按约 56.4 Hz 推进，经 WebRTC 或 Relay 传输输入。

默认开启回滚。本机输入当帧生效（D0），远端输入最多预测 6 帧。到达上限后等待远端输入，恢复时直接读取当前操作。房主关闭回滚后使用原有的 3 帧输入延迟。

各席位按本机视角半透明绘制队友。观众接收已确认的输入，可在开局后入场、暂停、回拖和返回直播。

挑战房可以开启「Miss 不清屏」：中弹的那颗弹、场上的敌弹和激光继续运行，Miss 计数和复活照常。默认关闭，观战随对局使用同一规则。

任一席按 Esc 可暂停或继续全场。暂停期间仍交换已确认的输入，关卡时间停止。原生引擎在确认帧发布音效和曲目切换，浏览器独立驱动两个音轨。等待网络输入时 BGM 继续播放；观战赶进度和跳转时不播放历史音效。

安装 Launcher 和 Relay 的依赖，设置 `EAGLER_CHROME_PATH` 后运行：

```powershell
$env:PC98_LAUNCHER_URL='http://127.0.0.1:18320/'
node ports/th02/tests/launcher-native-browser.mjs
node ports/th02/tests/pixel-scale-browser.mjs
node ports/th02/tests/launcher-native-room-browser.mjs
node ports/th02/tests/launcher-native-browser.mjs --touch
node ports/th02/tests/launcher-native-browser.mjs --touch-menus
node ports/th02/tests/launcher-native-browser.mjs --limited-touch
node ports/th02/tests/launcher-native-browser.mjs --dialogue=lang_zh-hans
node ports/th02/tests/launcher-native-browser.mjs --touch-dialogue
$env:TH02_TEST_TOUCH='1'; node ports/th02/tests/launcher-native-room-browser.mjs
node --test ports/th02/tests/hosted-touch.test.mjs ports/th02/tests/native-coop-peers.test.mjs
$env:TH02_TEST_SEATS='3'; $env:TH02_TEST_ROUTE='relay'
node ports/th02/tests/native-coop-network-browser.mjs
```

大厅测试覆盖建房、开局、任一席暂停和中途观战；设 `TH02_TEST_AKYU=1` 验证按曲下载与音效并行播放。传输测试验证缺帧时关卡停表、BGM 不中断以及恢复后的状态一致性；设 `TH02_TEST_SEATS=2`、`TH02_TEST_ROUTE=rtc` 覆盖 WebRTC 直连。

## SDL 单机与本地双人

SDL 入口和 Web 共用 SoEW Native 的游戏循环、输入、回放和合作核心。构建需要 C++23、SDL3、SDL3_ttf、nlohmann_json、zlib 1.4 以及按 [bootstrap.ps1](native-solo/bootstrap.ps1) 准备的 th98port 源码，固定版本为 `5d7e1ba0b139c4b048478f62bdd0f027082c7d08`。本地依赖与游戏素材均放在工作树外。发行条件见 [NOTICE](native-solo/NOTICE)。

```sh
cmake -S ports/th02 -B "$BUILD" -DTH98PORT_DIR="$TH98PORT" \
  -DFETCHCONTENT_SOURCE_DIR_ZLIB="$ZLIB" -DBUILD_TESTING=ON -DTH02_TEST_DATA="$DATA/th02.data"
cmake --build "$BUILD" -j2
ctest --test-dir "$BUILD" --output-on-failure
"$BUILD/th02" --content "$DATA" --save "$SAVE/th02" --fonts common/fonts --language zh-CN
```

在另一个构建目录添加 `-DTH02_MULTIPLAYER=ON` 可构建 `th02-mp`，请传入单独的 `--save "$SAVE/th02mp"`。省略该选项时两个程序使用各自的 SDL 个人目录。普通版在 `user/` 和 `rep/` 保存设置与回放。本地双人从第一关开始，玩家一用方向键、Z、X、Shift，玩家二用 WASD、J、L、K。两个手柄可分别控制自己的角色。Android 库分别为 `th02` 和 `th02mp`。SDL 路径使用本地音源，未接入 Web 按曲加载的录音或远程房间。

在 `TH02_TEST_BUILD` 指定编译好的 Web 目录、`TH02_TEST_DATA` 指定本地数据包，运行 `node --test tests/th02/confirmed-browser.test.mjs` 可比较浏览器两席和观战者的状态、暂停与音效确认顺序。
