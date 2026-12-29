# 历史与迁移

[2026-10-23 普通版到 MP 全量同步](port-sync-20261023.md)记录四组真实合并、66 个普通版侧提交与逐项验证。四个普通版历史分支均已成为各自 MP 分支的祖先。

monorepo 的原仓库来源与导入提交记录在 [import-sources.json](../migration/import-sources.json) 和 [move-sources-20261018.json](../migration/move-sources-20261018.json)。当前开发目录见[工作区](../../WORKSPACE.md)。

th12 的 `eagler` 分支导入来源、提交与目录映射见 [2026-10-20 导入记录](../migration/th12-eagler-20261020.json)，开发入口为 [th12 附录](../games.md#th12)。

th12 的 Git 子树继承与独立历史导出见 [子树继承](../migration/th12-subtree-20261024.md)。

th12 PR #111 的 4× CPU 帧率、JS 提交基准及像素和音频对照见 [2026-10-24 性能测量](th12-performance-20261024.md)。

th12 菜单音效的 Edge A/B 听感与原采样率 PCM 验证见 [2026-10-24 音效对照](th12-audio-20261024.md)。
原仓库提交保留为当前仓库的祖先，可以按原提交查看作者、时间、说明和差异。普通版与 MP 的真实来源提交和共同祖先接入[目录监控与同步历史](../dev/port-sync.md)，`log <game> --original` 展示原提交图。工作区未提交修改与已提交历史分别保存。

[普通版与 MP 提交对账](port-sync-audit.md)逐项列出独有提交的补丁对应、拆分迁入和共同来源证据；完整文件与修改块映射见 [JSON 记录](port-sync-audit.json)，普通版、MP 与合并节点的逐项处理范围见[固定快照决定](port-sync-decisions.json)，待同步项附来源新增与目标缺失证据。

## 查找旧结论

[上轮的文档对照表](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/docs/history/INDEX.md)保留了整理前 498 份文档的固定版本及当时的去向。查历史依据时按提交阅读。当前实现从[项目架构](../README.md)、[作品差异](../games.md)和[迁移来源](../migration/README.md)进入。

## 转入旧分支改动

先确认旧提交属于启动器、普通版、MP 还是 common，再对照当前目录应用差异。共用源码改动同时检查对应模式；旧的根 CI 和嵌入启动器内容由当前根入口接替。

在改动说明中记录原仓库、原基线和迁入范围，随后执行当前组件的检查。

## 恢复来源历史

如果 rebase 或 squash 切断了来源提交的父链，从本地 reflog 或 PR 提交记录找回改写前通过 `Source history` 的提交。在修复分支合并该提交，核对作品目录并处理差异。最后运行 `python tools/ports/check-history.py --base <目标分支>`，验证祖先关系和导出目录。
