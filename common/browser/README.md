# 浏览器共享模块

`browser/` 保存游戏 Runtime、Launcher 可复用的浏览器代码。模块源文件在这里维护；需要嵌入旧版独立 Shell 或目录 Runtime 时，用 `tools/` 中的同步脚本生成副本。

## 传输绑定

[路径选择](adaptive-peer-route.mjs)、[切换提示](route-switch-hud.mjs)和[观战录像](spectator-replay.mjs)分别维护。录像使用 [Relay 同款编解码器](../contracts/spectator-replay.mjs)。从仓库根目录运行 `node common/tools/sync-adaptive-peer-route.mjs` 更新私有绑定，传入 `--check` 检查产物。构建与旧版运行时更新工具都读取这份绑定。

## 开始

从仓库根目录进入 `common/`。模块使用原生 ECMAScript，无需安装包：

```sh
cd common
node --test browser/spectator-timeline-view.test.mjs
node --test tests/browser-keyboard-owners.test.mjs tests/keyboard-input-bridge.test.mjs tests/direct-input-bridge-test.mjs
```

## 组件与同步

| 组件 | 源码 | 生成到消费者 | 检查 |
| --- | --- | --- | --- |
| 游戏路径选路 | `browser/adaptive-peer-route.mjs` | `node common/tools/sync-adaptive-peer-route.mjs`（仓库根目录） | 同命令加 `--check`；`node common/tests/adaptive-peer-route.test.mjs` |
| 既有 Runtime 传输绑定 | `platform/web/netplay/BrowserPeerBridge.inc` | `node launcher/scripts/update-peer-runtime.mjs --input=OLD --output=NEW --receipt=JSON` | `node launcher/tests/test-peer-runtime-update.mjs`；运行包实际对局换路验证 |
| 键盘物理按键归属 | `browser/keyboard-owners.mjs`、`browser/keyboard-input-bridge.mjs` | `node tools/sync-browser-keyboard.mjs TARGET.html ...` | 同命令加 `--check`；运行 `node --test tests/browser-keyboard-owners.test.mjs tests/keyboard-input-bridge.test.mjs` |
| 目录 Runtime 键盘 | `browser/directory-keyboard.mjs` | `node tools/sync-directory-keyboard.mjs TARGET.mjs ...` | 同命令加 `--check` |
| PC-98 四位调色板与渐变 | `browser/pc98-palette.mjs` | 仓库根目录：`node common/tools/sync-pc98-palette.mjs ports/th01/web/pc98-palette.mjs` | 同命令加 `--check`；`node --test common/browser/pc98-palette.test.mjs` |
| 旁观时间轴 | `browser/spectator-timeline-view.mjs` | `node tools/sync-spectator-timeline-view.mjs --target TARGET.mjs` | 同命令加 `--check`；运行 `node --test browser/spectator-timeline-view.test.mjs` |
| th06–th09 启动画面 | `browser/startup-branding.mjs`、`browser/startup-wordmark.svg` | `node tools/sync-startup-branding.mjs TARGET ...` | 同命令加 `--check` |
| 启动构建日期与署名 | `browser/startup-developers.mjs`、`browser/StartupBranding.hpp` | `node tools/sync-startup-developers.mjs TITLE_REPOSITORY ...` | `node tools/sync-startup-developers.mjs --check` 核对主仓库所有目标。单作加 `--game=th10`，单模式再加 `--variant=multiplayer` 或 `--variant=normal` |

将 `TARGET` 替换为相应 Runtime 文件或 Shell 的路径。同步后把消费者改动与 common 源码一起检查；`--check` 用于确认生成副本没有漂移。

## 其他模块

- `playback-clock.mjs`、`spectator-playback.mjs`：回放时钟与旁观播放状态。
- `local-replay.mjs`、`local-replay-native.mjs`：浏览器与原生端的本地 Replay 桥接。
- `save-sync.mjs`：浏览器存档同步。
- `runtime-crash-reporter.js`：采集崩溃报告，交给 Launcher 原错误详情展示。已确认的联机超时、断连及明确任务取消只记录日志，各作原有停止、保存和返回流程继续处理；未知错误和 WASM 异常仍生成报告。
- `direct-input-bridge.mjs`、`browser-gamepad-input.hpp`：触摸与手柄输入桥接。

对应行为测试在 [`tests/`](../tests/)；需要确认所有接入副本时，运行相关同步脚本的 `--check`。

th10 普通版和 MP 打包时直接从共用源码生成本地 Replay 桥。本地 Shell 副本继续通过 `tools/sync-local-replay.mjs` 维护。产物回归实际执行生成桥，核对原生路径交接能力与播放状态。

下一步：[公共库开发入口](../../docs/README.md)。
