# th128 接入前后的 Web 交付记录

这组材料保留 2026 年 11 月交接时的单机构建、练习、联机原型及测试数据。文中的“当前”、待办与授权只属于对应的历史版本。2026-11-18 的[反馈与勘误](STATUS.md)撤回了此前的完整还原结论。复查特定样例时请同时查看对应源码和输入范围。

| 查阅内容 | 现行入口 | 历史材料 |
|---|---|---|
| 构建和组装 | [开发指南](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/docs/DEVELOPMENT.md) | [旧源码快照](BUILD.md)与[本地 v8](RUNTIME116_V8.md) |
| 资源与存档 | [共用启动器](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/docs/WEB_DELIVERY.md) | [原 DAT 与 OGG 包](WEB_DELIVERY.md)、[早期页面](CURRENT_LAUNCHER_PAGE.md) |
| 行为与录像 | [单机验证范围](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/docs/STATUS.md) | [原版录像片段](original-replay617.md)、[单机流程记录](acceptance-20261115.json) |
| 练习与交互 | [适配检查](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128/ADAPTATION.md) | [早期功能范围](WEB_FUNCTIONAL_SCOPE.md)、[练习实现历次记录](THPRAC128_CONSUMER_MATRIX.md) |
| 多人 | [多人入口](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th128-mp/README.md) | [首版握手](MULTIPLAYER_RULES.md)、[逐帧输入](MULTIPLAYER_INPUT.md)、[重开](MULTIPLAYER_RESTART.md) |

[原作品说明](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/README.md)保留交接时的工具链、辅助测试、性能记录与旧路径。测试使用的选段表和触控来源仍在作品目录。

[早期核心研究](research/)记录各组件当时能运行的范围。原文中的目录以当时的源码为准。

- 暂停与音频 | [暂停切换](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/pause-owner/README.md)、[暂停回调](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/pause-callback/README.md)、[菜单音频](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/menu-audio-gate/README.md)
- 接关与录像 | [接关继承](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/continued-carry/README.md)、[续关分支](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/gameover-continue/README.md)、[原版录像](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/original-replay-compatibility/README.md)、[擦弹计数](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/replay-graze/README.md)
- 冰冻与符卡 | [受击蓄力音](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/held-window-sound/README.md)、[激活音](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/perfect-activation-sound/README.md)、[长按门槛](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/perfect-held-gate/README.md)、[实时模式](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/spell-live-mode/README.md)
