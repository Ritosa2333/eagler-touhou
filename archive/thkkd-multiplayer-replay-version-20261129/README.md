# 海惠堂联机 Replay 版本 0.4 验收（2026-11-29）

联机录像不再保存精确构建号，改为保存联机玩法版本。当前版本为 `0.4`，只有联机游戏逻辑、机制或数值变化时才递增；界面、渲染、启动器、文档和纯构建变化不递增。

## 文件格式

`.thkkdmpr` 的 JSON 头包含：

- `schema: "thkkd/multiplayer-replay/1"`
- `version: "0.4"`
- 房间参数、初始资源、随机状态和初始摘要
- 连续确认输入

录像头不再包含 `buildId`。

## 播放规则

- 联机版本相同：允许打开和播放。
- 联机版本不同：拒绝打开，提示“多人录像联机版本不匹配”。
- 文件损坏、长度或校验失败：仍按原规则拒绝。

## 测试

- 构建：`ports/thkkd-mp/scripts/build-eagler.mjs`，Runtime WASM SHA-256 `c2908842efa2f1b13a8adaf6fe154a2d0bc7091402e6aa4a9a57249ea2de0972`，`thkkd.mjs` 174,976 字节。
- MP 单元测试：43 项通过。
- T17 `multiplayer-replay-browser.mjs`：2P／3P、Normal／EX 四组各 600 帧，版本校验、损坏拒绝、同帧状态、定位、原字节导出全部通过。
- `launcher-replay-browser.mjs`：使用当前版本样例，十步导入、完整播放、暂停、定位、下载、重命名、删除确认、刷新持久化全部通过。
- `tools/ports/check.mjs --game=thkkd --variant=multiplayer`：9/9 通过。

启动器录像站点使用测试 Relay 构建：

```powershell
powershell -ExecutionPolicy Bypass -File ports/thkkd-mp/scripts/build-site.ps1 -SkipCompile -Output ports/thkkd-mp/build/site-replay-version -RelayUrl ws://127.0.0.1:18175/
node ports/thkkd-mp/tests/launcher-replay-browser.mjs
```

## 样例

`launcher-replay-browser.mjs` 默认使用：

- `ports/thkkd-mp/build/ai-adapter/adapter.thkkdmpr`
- `ports/thkkd-mp/build/playability-easy-segment/player-0.thkkdmpr`

这两份样例由当前源码重新录制，头部版本均为 `0.4`。每次递增联机版本都必须重新生成它们。
