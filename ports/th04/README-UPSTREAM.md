# th04 | 独立试玩

这里的脚本直接读取本目录的 `web/`。要使用主启动器、打包资源或进入公共大厅，见[主项目运行方法](../../docs/games.md#th04)。

先按[导入清单](source-import.json)补齐 `web/` 内缺少的游戏盘、音乐和素材。独立脚本不会读取 `PC98_ASSETS_DIR`。准备 Python 3，单人和本地双人还需要支持 WebAssembly JSPI 的浏览器。

| 玩法 | 在本目录运行 | 默认页面 |
| --- | --- | --- |
| 单人 | `start-solo.bat` | <http://127.0.0.1:9867/solo.html> |
| 同机双人 | `start.bat` | <http://127.0.0.1:9867/local.html> |
| 两台或三台设备 | `start-lan.bat` | [局域网试玩](#lan-试玩说明) |

以服务窗口显示的地址为准。单人可按 F12 选练习起点。用 Backspace 展开辅助菜单，按 F1 至 F5 切换受击不死、锁残机、无限 Bomb、锁当前火力和锁阶段超时。U 切换敌人无敌。Shift+F 重试已选目标。

[旧版实验和部署记录](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/ports/th04/README-UPSTREAM.md)使用当时的完整试玩包。当前目录只包含部分重建工具。模拟器来源和许可见 [DOSBox-X 说明](web/vendor/dosbox-x/NOTICE.md)与[许可证](web/vendor/dosbox-x/LICENSE)。

## LAN-试玩说明

1. 房主运行 `start-lan.bat`，保持窗口打开。在 <http://localhost:9868/lan.html> 创建房间，选择两人或三人。
2. 队友打开房主窗口显示的局域网地址，输入房间码。队友使用房主的局域网 IP，`localhost` 指向自己。
3. 每人选择不同的座位和机体。房主选好难度、生命、炸弹和回滚设置。改设置后需要重新准备。
4. 全员点“准备”，再由房主点“房主开始游戏”。每台设备分别启用本机声音，点回画面后操作。

用方向键移动，Z 射击，X 发动 Bomb，Shift 低速，Esc 暂停。赠送与救援规则见房间页的“合作玩法与救援”。

### 手柄或连接不可用

手柄连接后先按一下按钮。若浏览器提示需要安全上下文，房主可从 `localhost` 进入。队友可用受信任的 HTTPS 地址或改用键盘。

房间页打不开时，先核对服务窗口的地址，并确认设备之间可以互访。能进房却无法直连时，房主先用 `install-relay.bat` 安装本地中继依赖，再重启服务。全员改选 WebSocket 并重新建房。这里使用独立试玩包的中继。
