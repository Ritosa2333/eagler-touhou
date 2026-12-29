# th09 联机实验记录

本目录保存 [9a76e45bee 的 154 份记录](https://github.com/YomotsuHisami/eagler-touhou/tree/9a76e45bee39414bfe603c098899fc3a3afd88d8/ports/th09/docs/multiplayer)。2026-10-18 是导入整理日期，各次实验的版本、环境与结论以原记录为准。

- [回滚实验](rollback-evidence.json) | [联机传输](transport-health-chain-evidence.json) | [敌机索引验证](rollback-enemy-index-final-verification.json)
- [移动端验证计划](rollback-mobile-validation-plan.json) | [执行清单](rollback-mobile-execution-index.json) | [最终核验](rollback-mobile-final-verification.json)
- [节拍分析计划](rollback-information-pacing-shadow-plan.json) | [分析结果](rollback-information-pacing-shadow-evidence.json) | [摘要](rollback-information-pacing-shadow-summary.json)

[4ce9164576](https://github.com/YomotsuHisami/eagler-touhou/commit/4ce91645761942ce245e86e7f55cb31efa3246f3) 将部分记录里的 `th09_web` 路径改为 `web`，改变了文件哈希。`locked/` 单独保留 [7cb9b0a65b](https://github.com/YomotsuHisami/eagler-touhou/tree/7cb9b0a65b39018b10190f53254ec28d2aa0ed3b/ports/th09/docs/multiplayer) 的[网络节拍约定](locked/rollback-chain-network-pacing-contract-evidence.json)、[中继传输记录](locked/rollback-chain-release-relay125-transport-evidence.json)和[节拍分析原件](locked/rollback-information-pacing-shadow-evidence.json)，供逐字节校验。

在仓库根目录运行 `node tests/th09/web/multiplayer/summarize-information-pacing-shadow.mjs` 可离线重算摘要。新报告默认写入 `artifacts/th09/multiplayer/`。重跑采样需要原始浏览器日志和实验构建。移动端最终核验还依赖验证计划所列的三个外部工作区，按当时的文件名、字节和提交核对。
