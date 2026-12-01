# 海恵堂联机对局中断线处理验收（2026-11-29）

正常推进时一名玩家关闭页面或退出房间，其余玩家不再被立即送回房间。Runtime 保留当前世界和最后一帧、暂停声音、清空输入，并交给启动器既有的“联机连接已断开 / 本局已暂停，请返回房间重新开始”连接窗口；玩家点击“返回房间”后才关闭 Runtime。这条路径不自动生成录像，录像仍只在正常终局的原生保存询问中写入。终局确认后的同伴退出按正常收场处理，不会在结局、片尾或原生保存界面上弹出连接窗口。

## 对照其他作品

- TH07：原生联机把断线作为连接结束处理，保留对局历史但不写入新录像。
- TH08／TH10：活动对局断线走启动器连接界面；录像只在原生终局结算时生成，传输断开不会自动保存确认前缀。
- 海恵堂原实现：立即 `stop('failure')`，Runtime 在启动器读到断线状态前就关闭，于是只剩房间页底部的一行失败小字。本次改为保留画面并暂停，同时复用启动器连接窗口，并去掉断线自动保存。

## 改动

- `ports/thkkd-mp/web/shell.mjs`：对已开始的玩家对局，断线时冻结逻辑与呈现循环、暂停音频、清空输入，不发送 `exit`，也不写录像。
- 共享 `BrowserPeerTransport` 已维护 `__thkkdPeerTransport` 真实状态，启动器按其 `disconnected` 和 peer 状态显示连接窗口；`publishNetplay` 只补充帧号、确认帧、回滚计数、包计数和输入模式。
- `completeMultiplayer` 在终局后建立本地已连接视图，屏蔽同伴退出造成的断开状态。
- 测试：`network-disconnect-browser.mjs` 验证冻结画面、**没有自动录像**与旁观中断；`launcher-room-browser.mjs --disconnect` 验证连接窗口标题、返回按钮、冻结帧和无错误 Toast。

## 验证

```powershell
node ports/thkkd-mp/tests/network-disconnect-browser.mjs
node ports/thkkd-mp/tests/launcher-room-browser.mjs --spectator --disconnect --site=ports/thkkd-mp/build/site-terminal-save-20261129
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs --quick
```

- 两种通道各 600 帧：玩家退出后余下玩家画面冻结在 600 帧、`__thkkdPeerTransport.disconnected=true`，断线后录像列表为空；旁观保留 600 帧尾帧并可重播。
- 启动器房间：同伴退出后出现“联机连接已断开”“本局已暂停，请返回房间重新开始。”和“返回房间”按钮，游戏帧保持不动，未出现底部错误 Toast；点击后正常回到房间。
- 终局测试确认：同伴在原生保存询问处退出后，`__thkkdPeerTransport.disconnected` 保持 false，连接窗口不遮挡结局与保存。
- 项目检查：`tools/ports/check.mjs --game=thkkd --variant=multiplayer` 9/9、`docs:check`、来源清单通过。

## 证据

- `network-disconnect/result.json`
- `launcher-room-disconnect/result.json`、`disconnect-window.png`
- `build-identity.json`
