# TH03 选人观战、胜利演出与独立录像

2026-12-09，Windows Chromium、本地 WebRTC 直连、真实 Relay、原生 th98port WASM 与 TH03 DATA。验收覆盖 [MP-06、MP-07、MP-09、MP-11](../../ports/th03/ADAPTATION.md#多人接入与规则)。

两位玩家通过大厅开房，第三位观众在第一局已经移动光标后加入。连续两局均观察到选人背景在无输入时更新，两个座位的光标和锁定随输入变化。逐帧记录显示观战画面按选人 → 原生入场 → 确认战斗的顺序呈现，无额外黑屏或回到上一局。小局认输后，时间轴新增第 2 回合刻度；整局认输后，观众看到完整 WIN 动画和最终台词画面，再进入下一局选人。

两个玩家保存的同局确认输入一致。两局分别保存 884 和 901 帧，压缩文件分别为 900 和 897 字节；第二局不含第一局输入。全新运行实例读取第二局文件，直接进入该局战斗，并能回到第 0 帧。这是短局样本。

复测：按 [TH03 开发入口](../../ports/th03/README.md) 构建原生核心和 Runtime；从 `launcher` 运行以下命令。两个路径参数分别指向该构建的 `build-eagler` 目录和 `content/th03.data`。

```powershell
$env:ROOM_RUNTIME_GAME = 'th03'
$env:ROOM_RUNTIME_ROOT = '<Runtime 目录>'
$env:ROOM_RUNTIME_DATA = '<本机 DATA 文件>'
$env:TH03_TEST_SELECTION_REPLAY = '1'
node tests/browser/test-th03-native-spectator-browser.mjs
```
