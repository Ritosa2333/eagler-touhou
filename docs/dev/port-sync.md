# 普通版修复怎样进入多人版

先用[构建计划](../design/delivery.md#选源码和模式)确认多人版真正编译了哪份文件。两个目录也可能共用同一份实现。做决定时看改动是否进入实际执行路径。

| 多人版怎样取得源码 | 普通版修复后怎样核对 |
| --- | --- |
| 直接编译普通版源码 | 重建两版，用同一复现输入核对多人调用仍走修复后的路径 |
| 普通版源码加补丁 | 看补丁应用后的代码。比如 [th128 构建器](../../ports/th128-mp/tools/build-coop-core.mjs)在临时目录应用补丁。即使自动应用成功，也要核对覆盖范围和最终行为 |
| 两版分别维护副本 | 查普通版基线和多人版接收记录。按下面的步骤比较、合并和验证 |

## 查普通版新增了什么

在有完整来源历史的仓库根目录运行。以 th10 为例，先查整个普通版，再查看练习功能的单独进度。

```sh
node tools/ports/sync.mjs status th10 --all
node tools/ports/sync.mjs log th10
node tools/ports/sync.mjs diff th10 --watch practice
node tools/ports/sync.mjs log th10 --watch practice
```

[同步工具](../../tools/ports/sync.mjs)对整个目录和每个监控范围分别记录基线。存在监控时，裸 `status th10` 只列已监控路径。用 `--all` 找出范围外的修改，再对照局部记录排除已处理项。两边都改过时，比较触发条件、更新顺序和最终结果。用真实场景确认差异有意保留。

首次建立目录配对才使用 `init th10 --base COMMIT`。新建局部监控可用 `watch th10 --name gameplay --path web/cpp/game --base COMMIT`，路径相对普通版，可重复指定。把 `COMMIT` 换成首项待查修改之前、总仓库历史中的提交。已有基线从原记录接续。

## 三方同步

只同步内容时，下面两条命令分别预览局部和整目录。选一条执行，`COMMIT` 是包含所需普通版修改的总仓库提交，须继承对应基线。

```sh
node tools/ports/sync.mjs merge th10 --watch practice --from COMMIT
node tools/ports/sync.mjs merge th10 --all --from COMMIT
```

工具比较基线、来源提交与多人版当前文件。确认范围正确且无冲突后，在所选命令末尾加 `--apply --note "具体接收内容"` 才会写文件并推进该基线。二进制、增删冲突、链接和特殊文件模式人工核对。已手动处理完所选范围时，用 `record` 代替 `merge` 并附 `--note`，它直接推进记录，不替你改代码。复验两版，把处理记录和对应修改一起提交。

## 原分支历史投影

独立导出需要保留普通版祖先时，要把两版各自的目录历史投影为分支，合并后再写回总仓库。先查[来源登记](../migration/README.md)与 `node tools/ports/sync.mjs log th10 --original`。浅克隆或缺少共同来源时，先补历史并核对来源关系，不能只凭当前文件相同推定已经合并。

以下命令在历史完整的隔离克隆根目录执行。将 `BASE` 固定为接收结果的总仓库提交，报告写到仓库外。生成投影后，先核对两侧独有提交和内容。

```sh
python tools/ports/project-history.py --repo . --head BASE --game th10 --write-refs --report ../projection.json
git rev-list --left-right --count port-history/th10...port-history/th10mp
git log --oneline port-history/th10mp..port-history/th10
```

第一列是普通版独有提交数，第二列是多人版独有提交数。确认要保留的差异后，在多人分支合并普通版。遇到冲突时先解决并完成合并。投影分支只含对应作品的文件，切回总仓库才能使用写回工具。

```sh
git switch -c maintenance/th10mp port-history/th10mp
git merge --no-ff port-history/th10 -m "同步普通版修改"
git switch --detach BASE
python tools/ports/project-history.py --repo . --head BASE --game th10 --prepare-writeback maintenance/th10mp --report ../plan.json
```

核对计划中的目标目录、两个父提交与内容树。在最后一条命令追加 `--create-commit --message "同步十代多人历史"` 生成候选。核对候选的多人目录与合并结果相同、其他目录未变，复跑两版。回到仍指向 `BASE` 的干净目标分支，按审核结果用 `git merge --ff-only CANDIDATE` 接收报告中的 `candidateCommit`。用接收后的新提交刷新投影，验证普通版来源为多人版祖先。涉及独立导出时再用 `git subtree split` 核对来源和导出树。

需要对账时，用 `npm run ports:audit -- --game th08 --report ../report.json --markdown ../report.md` 生成新的对照。保留已有审核记录。
