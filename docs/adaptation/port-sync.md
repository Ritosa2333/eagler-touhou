# 普通版与多人版同步

普通版修了问题，先确认多人版怎样获得这段代码。查[作品目录](../../ports/README.md)、[构建配方](../../tools/ports/runtime-builds.json)和实际编译输入。目录数只能告诉你去哪找代码。

| 多人版的构建输入 | 普通版修复后要做什么 |
| --- | --- |
| 直接编译普通版源码 | 重建两版。用同一输入确认多人版执行了修复后的路径。 |
| 普通版源码加多人补丁 | 核对补丁应用后的代码。例如 [th128](../../ports/th128-mp/README.md#测试入口) 有两个目录，[构建器](../../ports/th128-mp/tools/build-coop-core.mjs)却在临时目录应用补丁。检查多人改写是否覆盖了修复。 |
| 两边各自维护同一段源码 | 对照[同步登记](port-sync.json)确认基线，按下文合并普通版历史，核对多人专属逻辑。 |

th12 普通版在 `ports/th12` 维护，多人版在 `ports/th12-mp` 维护。两份 `eagler-source.json` 记录导入时的文件。后续修复按下文同步，独立导出见 [th12 子树继承](../migration/th12-subtree-20261024.md)。

## 下一次提交与同步

先在对应源码目录提交日常修改。同步维护者按改动范围查普通版新增的提交，确认多人版已接收哪些内容，再选择[合并目录历史](#原分支历史投影)或[同步指定文件](#按文件夹监控)。

- **查进度**。`status` 列出基线以来的修改，`log` 显示接收记录。按目录监控的作品要核对本次修改是否落在监控路径内。
- **核对行为**。针对原问题复现，验证普通版和多人版。两边各自改过同一段代码时，优先核实修复条件、状态更新顺序和最终结果。记录多人版保留差异的条件与原因。
- **交付**。源码、测试和接收记录一并提交。`record` 更新处理进度。需要保留普通版祖先的合并还要写回真实父链。合入方式见[贡献指南](../../CONTRIBUTING.md#5-提交与合并)。

```sh
node tools/ports/sync.mjs status th10
node tools/ports/sync.mjs log th10
```

## 原分支历史投影

普通目录只回推普通分支，多人目录只回推对应多人分支。每笔投影按实际目录写标题，重新生成 Monorepo-Source 与 Source-Prefix，移除继承的 git-subtree-* 控制标记和旧来源映射。独立连接提交通过子树导出验证后才能登记为新基点。

目录提交后在隔离副本刷新投影和上游。用 `python tools/ports/project-history.py --repo . --game <作品> --write-refs --track-normal` 和 `git branch -vv` 核对分支关系。在投影分支比较领先与落后。来源连接更新时实际运行 git subtree split，核对来源祖先和导出树。[th12 示例](../migration/th12-subtree-20261024.md)

目录投影把普通版和多人版各自的提交历史放在两条 Git 分支上，保留导入来源和已接收的父链。先核对[来源登记](../migration/README.md)。有些作品在仓内派生，例如 [th13 多人版](../migration/th13mp-derivation-20261108.md)。首次维护时先补全来源历史。

在历史完整的临时克隆里操作。将 `<temporary-clone>` 换成克隆路径，将 `<base>` 换成准备接收结果的总仓库分支或提交。下面以 th10 为例，生成报告前后应使用同一基准。

```sh
python tools/ports/project-history.py --repo <temporary-clone> --head <base> --game th10 --write-refs --report <report.json>
git -C <temporary-clone> rev-list --left-right --count port-history/th10...port-history/th10mp
git -C <temporary-clone> log --oneline port-history/th10mp..port-history/th10
```

`rev-list` 的两个数分别表示普通版和多人版独有的提交数。要在本地持续跟踪普通版，投影时加 `--track-normal`。如果报告显示 `aheadBehind` 为 `null`，先核对共同来源。浅克隆可能缺失祖先，独立迁入也可能让文件内容相同却没有合并记录。

在多人分支合入普通版，解决冲突后验证两个模式。再生成写回计划。

```sh
git -C <temporary-clone> switch -c maintenance/th10mp port-history/th10mp
git -C <temporary-clone> merge --no-ff port-history/th10 -m "同步普通版修改"
python tools/ports/project-history.py --repo <temporary-clone> --head <base> --game th10 --prepare-writeback maintenance/th10mp --report <plan.json>
```

核对计划中的文件范围、父提交和内容树。确认后，在最后一条命令加 `--create-commit --message "同步十代多人历史"` 生成候选提交。审阅通过后，在同一克隆中切回干净的总仓库目标分支，执行 `git merge --ff-only <candidateCommit>`。刷新投影，确认来源提交是多人版的祖先、多人目录内容与合并结果一致、其他目录未变。

## 按文件夹监控

监控项各有自己的路径和基线。下例只查看 th10 的练习功能。

```sh
node tools/ports/sync.mjs diff th10 --watch practice
node tools/ports/sync.mjs log th10 --watch practice
```

新建监控前先选定尚未接收的第一项修改之前的 `<commit>`。`--path` 相对普通版目录，可以重复指定。

```sh
node tools/ports/sync.mjs watch th10 --name gameplay --path web/cpp/game --base <commit>
```

## 三方同步

用下面两条命令分别预览练习功能和整个目录。按实际范围选择其一。将 `<commit>` 换成要接收的普通版来源提交。它必须继承相应基线。

```sh
node tools/ports/sync.mjs merge th10 --watch practice --from <commit>
node tools/ports/sync.mjs merge th10 --all --from <commit>
```

工具比较普通版基线、普通版来源提交和多人版当前文件。确认预览范围正确、没有冲突后，在选中的命令后加 `--apply --note "说明本次接收内容"` 写入文件并推进对应基线。整目录和各监控的进度独立。

二进制文件、增删冲突、链接和特殊文件模式需要人工核对。已手动接收或决定保留多人特例时，逐项核验所选范围。以下命令直接推进该监控的处理基线，执行前应把说明改为真实结论。

```sh
node tools/ports/sync.mjs record th10 --watch practice --from <commit> --note "已核对练习入口并保留多人会话分支"
```

## 基线与历史

首次登记一对独立目录时，用 `node tools/ports/sync.mjs init th10 --base <commit>` 指定普通版起点。已有基线的作品从[同步登记](port-sync.json)接续。有成对导入历史时，可用 `node tools/ports/sync.mjs log th10 --original` 查看原仓库父链。

## 同步前独有提交对账

用[提交对应表](../history/port-sync-audit.md)、[逐文件差异](../history/port-sync-audit.json)和[当时的处理决定](../history/port-sync-decisions.json)定位已手工迁入的修复。要重新核对，先刷新所选作品的目录历史，再把报告输出到新位置。

```sh
npm run ports:audit -- --game th08 --report <report.json> --markdown <report.md>
```

[2026 年 10 月的接收记录](../history/port-sync-20261023.md)和[构建身份](../history/port-sync-20261023.json)对应当时的四组目录。th12 重建前的基线见[历史登记](../../archive/th12-multiplayer-20261028/port-sync-before-rebuild.json)。多人专属修改的核对示例见 [th15 回滚快照与呈现](../../archive/th15-rollback-latency-performance-20261031/README.md)。
