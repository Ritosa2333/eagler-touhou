# th13-mp 目录来源登记（仓内派生）

## 来源

- 派生方式：**仓内目录派生**（同 th075 先例，目录级提交历史；无外部源仓库）。
  2026-11-11 起补建标准子树连接：split `8a45a9f33972c89217368c9ca1c7e71209ea07fb`
  → join `24c6c26c53b7d2ad090e872de00ab0ebc01df669`，机器可读登记见
  [th13mp-eagler-20261108.json](th13mp-eagler-20261108.json)，目录内容零变化。
  来源校验以已验证的最新 split `156002536dc6a851e941a7fa189e77cd16045020` 为锚，
  用 `git subtree split --prefix=ports/th13-mp --ignore-joins --onto=156002536dc6a851e941a7fa189e77cd16045020` 导出。
  这样能保留原有普通版与多人版父链，同时跳过旧提交正文里失效的 split 引用。
- 来源目录：`ports/th13` @ monorepo 提交 `e1111b4daeb21296a5d0da526e2d512efc449aa2`
  （分支 `pr159-update` 尖端，2026-11-08）。
- 派生内容：SP tracked 树全量（web/portable/tests/docs/tools/container 与 meta
  文件），剔除 `archive/`；`web/sdl-runtime/assets` 以符号链接共享 SP 的资产
  目录（同一份游戏数据，不复制）；ignored 构建产物不携带。
- 派生提交：见 `git log ports/th13-mp` 首个提交。

## 同步与维护

- 同步对登记：`docs/adaptation/port-sync.json` 的 `th13` 条目。
  当前基线与专项接收记录随来源合并推进。SP→MP 接收流程与命令见
  [port-sync.md](../dev/port-sync.md)；MP 专属实现沿自身历史保留。
- 通用修复先落 SP 再 sync 进 MP；`portable/sdl` 共享后端与 th15 的漂移红线
  同样适用于本目录。
- [当时的合作规则](../../archive/th13-coop-20261226/RULES.md)和[阶段工单](../../archive/th13-coop-20261226/MP-DEVELOPMENT.md)保留原编号，供核对旧版机制和验收条件。当前验证见[多人开发指南](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th13-mp/docs/DEVELOPMENT.md#多人验证)。
- 2026-10-28 登记中「本次不建立 MP 目录」的边界自此由本登记更新：MP 目录为
  仓内派生，SP 目录继续独立维护。

## 产品身份

- th13 保持 `testOnly` 与 `buildOptIn`，普通版和多人版入口已在[产品目录](../../common/contracts/product-catalog.mjs)与[构建配置](https://github.com/Ritosa2333/eagler-touhou/blob/504eddff1e38dffc11d6ca4fb35eacd320aae487/launcher/config/runtime-builds.json)登记。
- 旧版多人存储目录和录像命名见[当时的开发记录](../../archive/th13-coop-20261226/MP-DEVELOPMENT.md)。
