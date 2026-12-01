# 海恵堂联机终局收尾与原生录像保存验收（2026-11-29）

联机通关、EX 结束和团灭现在先在本地确认终局帧并结束同步，再各自进入原生结局或团灭菜单。返回标题时复用单机版原生 `MenuReplay`：保存询问 → 联机 Replay 列表 → 名称输入，不再使用游戏外 DOM 弹窗。联机 Replay 版本保持 `0.4`。

## 行为

- 终局分为正常结局、EX 终局和团灭。团灭以团灭等待满 180 帧后 `a78e2c` 进入结束菜单为准，不再只依赖外层场景离开 100／99。
- 本地确认终局帧后调用 `thkkd_net_finish` 进入收尾 fence，再调用 `thkkd_mp_finish_local` 关闭虚拟输入。各端独立进入结局、片尾、团灭画面和保存，不再等待其他玩家在线。
- 终局确认阶段有玩家退出时，`finishTruncated` 用最后一个确认帧完成本地收尾；录像按确认前缀保存为 `disconnected`。终局前的普通断线仍按失败退场处理。
- 一名玩家在终局后退出不会断开其他玩家；其他玩家仍能看完结局或团灭画面并保存。
- 团灭菜单在联机收尾时只保留返回标题项，不再提供会重新开局的选项。

## 原生保存

- 保存询问、列表和命名沿用单机 `MenuReplay`，状态仍是 `b41215` 的 3 → 1 → 2。
- 列表读取 `/savesthkkd-multiplayer/replay/*.thkkdmpr`，按修改时间倒序显示最近 13 份；显示人数、名称、各席位机体与武器、难度、帧数和结束状态。
- 版本不是 `0.4`、长度不符或头部损坏的文件显示为不可用行，不能被选择保存。
- 选择已有行覆盖该文件；选择空行时用原生输入的名称新建 `replay/mp-<名称>.thkkdmpr`，重名追加序号。
- 保存使用当前 `MultiplayerRecording` 调用 `encode`，写入 MP 保存根并同步 IndexedDB；失败时保留原生界面并显示错误，不创建空文件。
- 结局和 EX 写入 `ending: complete`，团灭写入 `ending: stopped`，截断前缀写入 `ending: disconnected`；可选 `result` 字段区分 `ending`、`extra-clear` 和 `gameover`。

## 测试

```powershell
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs
node ports/thkkd-mp/tests/multiplayer-terminal-browser.mjs --endings
node ports/thkkd-mp/tests/multiplayer-gameover-browser.mjs
node ports/thkkd-mp/tests/cooperation-browser.mjs
node ports/thkkd-mp/tests/network-disconnect-browser.mjs
node ports/thkkd-mp/tests/multiplayer-replay-browser.mjs
node ports/thkkd-mp/tests/spectator-browser.mjs
```

- 终局矩阵：两／三人、Normal／EX、回滚／纯延迟、WebRTC／Relay 共 16 组，全部完成原生收尾、独立结果和返回房间。
- `--endings`：三个房主角色的结局翻页、片尾与保存取消路径通过；0 号角色完成新文件保存。
- 终局测试中的截断分支：确认帧停在 0 时保存 1 帧前缀，`ending: disconnected`，原生保存界面可用。
- 团灭测试：180 帧进入 `gameover`，原生列表显示 `2P seed R1 M2 Normal 6 STOP`，覆盖已有文件后保存为 `stopped`／`gameover`，另一名玩家先退出仍可完成。
- 断线测试：终局前普通断线保留画面，旁观端保留尾帧并重播一致；同日的[对局中断线处理验收](../thkkd-multiplayer-live-disconnect-20261129/README.md)进一步改为启动器连接窗口并取消断线自动录像。
- T17／T18 直连测试：600 帧 Replay 四组、旁观 900 帧四组通过。
- 启动器录像十步（导入、完整播放、参数、尾帧、定位、下载、重命名、删除、刷新）通过；启动器房间两人、旁观时间轴、原生暂停菜单保存回房间、同房间再次开局通过。
- T19 双人 Lunatic 6000 帧片段：逐帧 AI 普通按键、零无效采样、两席位摘要一致，46.4 秒完成；完整四组自然通关按模拟与输入代码未变复用 mp-r4 记录。

Runtime 身份：`thkkd.wasm` SHA-256 `4cd269e857c040b710af834a349b2f525ae7d0446e4a5f339abe257f50f8b2d4`，`thkkd.mjs` SHA-256 `c8a7e6c7d6d1a35505c1c08c15da20bb286941625db4c0c66f0449a5f5b87093`。

## 证据

- `multiplayer-terminal/result.json`、`ending-branches/result.json`、`multiplayer-gameover/result.json`
- `network-disconnect/result.json`、`cooperation/result.json`、`multiplayer-replay/result.json`、`spectator/result.json`
- `launcher-replay/result.json`、`launcher-room-spectator/result.json`、`t19-segment/result.json`、`build-identity.json`
- 原生界面截图：`multiplayer-terminal/native-prompt.png`、`native-list.png`、`native-name.png`、`multiplayer-gameover/native-list.png`
