# th04 | 独立试玩

这里的脚本直接读取本目录的 `web/`。要使用主启动器、打包资源或进入公共大厅，见[主项目运行方法](README.md)。

先按[导入清单](source-import.json)补齐 `web/` 内缺少的游戏盘、音乐和素材。独立脚本不会读取 `PC98_ASSETS_DIR`。准备 Python 3，单人和本地双人还需要支持 WebAssembly JSPI 的浏览器。

| 玩法 | 在本目录运行 | 默认页面 |
| --- | --- | --- |
| 单人 | `start-solo.bat` | <http://127.0.0.1:9867/solo.html> |
| 同机双人 | `start.bat` | <http://127.0.0.1:9867/local.html> |
| 两台或三台设备 | `start-lan.bat` | [局域网试玩](LAN-试玩说明.md) |

以服务窗口显示的地址为准。单人可按 F12 选练习起点。用 Backspace 展开辅助菜单，按 F1 至 F5 切换受击不死、锁残机、无限 Bomb、锁当前火力和锁阶段超时。U 切换敌人无敌。Shift+F 重试已选目标。

[旧版实验和部署记录](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/ports/th04/README-UPSTREAM.md)使用当时的完整试玩包。当前目录只包含部分重建工具。模拟器来源和许可见 [DOSBox-X 说明](web/vendor/dosbox-x/NOTICE.md)与[许可证](web/vendor/dosbox-x/LICENSE)。
