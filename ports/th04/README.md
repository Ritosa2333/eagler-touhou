# th04 | 从主启动器进入

[验收指南](../../docs/adaptation/README.md) | [初次接入记录与存档位置](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/docs/migration/th04-eagler-20261025.md)

普通版和两人、三人合作共用这个目录。主启动器管理安装与房间。要直接运行原仓库的网页，见[独立试玩](README-UPSTREAM.md)。

## 在仓库根目录启动

准备与[导入清单](source-import.json)匹配的游戏盘、音乐和素材。默认读取 `../th04-coop-lab/web`。资源放在别处时，把 `PC98_ASSETS_DIR` 设为该 `web` 目录。仅检出代码无法生成完整资源包。

首次启动或修改启动器界面后，先运行 `npm --prefix launcher run build:ui-rewrite`。再运行 `node ports/th04/scripts/dev.mjs`。脚本构建游戏并启动本地服务。打开 <http://127.0.0.1:18340/?test=th04>，选择单人入口或在大厅建房。按 Ctrl+C 关闭服务。

只构建时运行 `node ports/th04/scripts/build-eagler.mjs --assets=../th04-coop-lab/web`。程序、数据和本次输入记录分别在本目录的 `build-eagler/`、`content/th04.data` 和 `content/source.json`。许可信息见 `build-eagler/NOTICE.html`。

需要重新生成封面时，运行 `python launcher/scripts/prepare-pc98-cover-artwork.py --games th04`。脚本从 THBWiki 下载原版包装图，把卡片和来源记录写入 `ports/th04/artwork/`。

## 单人练习

按 F12 或点“练习 / 辅助”选择机体、难度和起点。打开完整面板时游戏暂停，面板和结果窗会暂时隐藏触控键。用 Backspace 展开辅助菜单，Tab 切换统计。展开辅助菜单后，Shift+F 从已确认的目标重试，沿用最新辅助选项。

## 检查结果

构建完成后，在仓库根目录运行下列检查。测试文件在 `ports/th04/tests/`，用 `node` 运行。

| 要检查的结果 | 入口 |
| --- | --- |
| 两版模块与存档隔离、多人二维画布恢复和回滚后清除旧帧 | `node tests/pc98/packaged-shell.mjs th04 ports/th04/build-eagler`，在临时 Chromium 会话中模拟画布丢失与恢复 |
| 资源、存档和结束同步 | `contracts.mjs`、`transport.mjs` |
| 真实模拟器与本地中继通信 | `browser.mjs` |
| 从主启动器安装、入房、退出并在同房再开一局 | 保持开发服务运行，执行 `launcher-browser.mjs` 和 `launcher-room-browser.mjs` |
| 练习跳转、暂停与重试 | `node launcher/tests/browser/test-pc98-practice-load.mjs th04` 和 `node launcher/tests/browser/test-pc98-native-pause-retry.mjs th04` |

`browser.mjs` 可用 `PC98_TEST_PLAYERS=3` 验三人，用 `PC98_TEST_RELAY=1` 强制中继，用 `PC98_TEST_ROLLBACK=1` 开启回滚。
