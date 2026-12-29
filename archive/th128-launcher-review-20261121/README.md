# TH128 单机 Launcher 预览验收 · 2026-11-21

| 字段 | 记录 |
| --- | --- |
| 源码 | `ports/th128`；验收的 C++ / 页面源码保存在 `f079ad6680aac2d3b1183c88e3f94b5ef0bbb00a`，接入连接 `362fbec04c1165ffa9a5e65fdcbb829a1dba14a5`。 |
| 构建 | 单机，Launcher 1499／Runtime 1521（Core127）。没有以桌面或多人模式代替。 |
| 工具链 | Emscripten 4.0.22、83 个生产 C++ 单元、228 个导出；Launcher 用 Node.js 24 和 Bun 1.4.4。 |
| Core 代次 | `242292f417b20db60234b7f21604d6e5a0e06d6dca25fc885835844d459491ba` |
| Core WASM SHA-256 | `0ac44b48f08ca6afac2ad9d7cbd52424ec4b04da6d402931137df11e41397621` |
| 本机预览 Runtime 清单 SHA-256 | `fd7027e05162e3306f7484a8c6017e6ed163c24c4c69b9dc5cea0f69fa3de611` |
| 环境 | Windows，本机作者 Launcher。体验者确认最终预览，未登记浏览器详细版本、设备刷新率。 |

- **BUILD-04 / BUILD-05、RUNTIME-01～05、PACKAGE-01～02**：使用自有 DAT＋OGG 和同一安装代次进入作者 Launcher 的 TH128 单机预览。目录入口及实际资源回调有同源、取消、过期代次拒绝、退出回归。体验者确认可玩版；自动检查为源码与离线边界。
- **DISPLAY-01～03、INPUT-04、TOUCH-12/16**：单机采用 60 Hz 游戏逻辑与独立显示，1280×960。真实游戏后续仍按设备检查菜单、帧率与输入。当前源码回归覆盖高刷不会多推进游戏、原版菜单的手柄输入、触控生命周期以及重放完成的滑动选择。
- **PRACTICE-03～05、REPLAY-03～07**：使用已有 B1-3 练习 RPY，实际 Core127 每轮消费 3137 帧，二轮共 6274 帧。到末帧只推进原 `front.anm` 重放完毕菜单；实证从同一录像选择重新播放、开头 120 帧一致、确认回原标题。另有保存、Esc 跳过和回读的离线记录。
- **AUDIO-01～03、LANG**：预览为已安装的简中原资源通道；练习界面支持中、日、英。整曲 OGG 和明确选择关闭的配置分别验证。音源设备、额外语言包、MIDI、全量原版长录像对照和常显判定点在各自项目登记。

原 DAT、OGG、翻译包、录像、成绩和存档不在投稿。无全量还原、完整桌面移植或发布站点验收的完成声明。单机适配入口：[检查表](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/ADAPTATION.md)。
