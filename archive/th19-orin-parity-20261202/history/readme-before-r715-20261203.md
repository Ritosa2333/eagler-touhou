# 火焰猫燐：自然跨轮对拍与原版妖气、蓄力条

火焰猫燐（角色 7）vs 火焰猫燐、Lunatic CPU vs CPU、无能力卡，在同一冻结构建上完成默认及 B1～B5 共 **26 组、每组自然跨轮累计 36000 帧**，玩法独立审计 **26/26 通过**。[完整结果](../evidence/r562-results.json)、[冻结计划](../evidence/r562-plan.json)与[证据清单](../evidence/r578-old26-batch-evidence-manifest.json)分别记录通过范围、种子和文件身份。

上述 26 组回归构建 WASM SHA-256：`d7d9c04f71daca4b5734c3e4fc8b5c366b95e822c3735a2e4027d8685b31ae8e`。[源码快照](../evidence/r558-d7d9-source/manifest.json)及[补丁](../evidence/r558-d7d9-source/candidate-vs-seiran.patch)对应当前候选。

## 当前验收阶段

[r568 最终门槛](../evidence/r568-old26-current-build-final-gate.json)确认旧 26 组各 36000 帧通过。B6 五个全新种子已在该冻结构建上各采满 36000 帧，玩法审计 **2/5**；[本批完整证据](../evidence/r616-b6-final-evidence-manifest.json)与原始首跑记录保留。第二、第三、第五组有实质分叉，本批不计为新五组一轮通过。

[r601 候选补丁](../evidence/r601-pending-birth-aura-candidate.patch)按原版出生接触返回值修复受击待定时的蓄力停区和首步位移门禁。候选 WASM `16a8f3d304d709e62aeeb489dbc5762fc445e34440636421ab46a4485a77190a` 在[第二组 17700 帧前缀](../evidence/r602-pending-birth-prefix-proof.json)中通过主随机、CPU、位置、敌弹容差及真实状态/整图回滚；[修复前 17579 帧](../../th19-marisa-multiseed-20261112/screenshots/orin-b6-second-r588-before-20261203/frame-17579.png)与[修复后同帧](../../th19-marisa-multiseed-20261112/screenshots/orin-b6-second-r602-after-20261203/frame-17579.png)显示输入分叉消除。[旧构建全部 106 个源码输入](../evidence/r600-d7d9-full-sources/manifest.json)独立冻结。

当前继续第二组完整 36000 帧回归、第五组首差窗口和第三组原版接触/击退取证。全部机制修复后，以同一最终构建回归默认及所有旧随机组共 31 组，复验妖气与蓄力条，再对全新 B7 五组各运行 36000 帧首跑；有实质差异则继续修复并换全新一批。本次猫燐改动保留本地，等待明确的上传指示。

## 玩法与严格原始结果

26 组主随机、玩家位置与换轮时钟全程一致。副随机短窗均要求在同轮恢复，轮边界前后及最终主副随机精确一致；后续出怪和玩法不以覆盖波次表、随机数或网页状态实现对齐。

[严格原始结果](../evidence/r562-strict-results.json)与[严格逐组状态](../evidence/r562-strict-status.json)保留审计前的比较值。四组各至多六帧的场外小弹生命周期微差分别有逐颗坐标及玩家距离证据：[919452275](../evidence/r562-offfield-bullet-micro-r342-919452275.json)、[971111434](../evidence/r562-offfield-bullet-micro-r342-971111434.json)、[127366721](../evidence/r562-offfield-bullet-micro-r342-127366721.json)、[1907814783](../evidence/r562-offfield-bullet-micro-r342-1907814783.json)。它们均超出场地边界 64 余量，窗口前后恢复；其他敌弹由完整逐帧检查覆盖。

种子 2005309001 的九帧击退输入差异有[独立审计](../evidence/r562-repel-input-2005309001.json)和[当前构建同帧状态补证](../evidence/r566-current-web-repel-direct-proof.json)：双方坐标逐位一致，原始输入仍完整保留。

批跑汇总曾遇 Windows 临时文件替换拒绝访问；[恢复证据](../evidence/r577-old26-runner-summary-recovery.json)逐一核对全部真实报告、完整覆盖与冻结哈希后恢复汇总，采集记录和审计条件保持一致。

## 当前机制修复

已有猫燐敌人转换为 pl07b19 身体时，构造阶段即发布真实素材缩放后的身体边界，按原版顺序先退休场外敌人再执行攻击。该路径限定已有敌人 `age > 0`，保留出生阶段的同步接触门禁。终局蓄力粒子门禁覆盖死亡计时 30 及之后，防止额外特效抽取消耗影响下一轮波次。

[r558 前缀与真实回滚证据](../evidence/r558-conversion-vs-birth-strict-prefix-proof.json)验证 12720 帧主副随机、CPU、位置和敌弹严格一致。[12614 帧修复后左右图](../../th19-marisa-multiseed-20261112/screenshots/orin-b5-114202390-r558-after-20261202/frame-12614.png)保留累计帧和差异帧数。18321 帧窗口的最终构建修复后配对图在全部机制修复后补采；此前等待 B6 通过的旧任务已退役。

## C4 妖气与蓄力条

[r563 当前构建视觉复验](../r563-current-visual-prefix-proof.json)覆盖 8578 帧主副随机、CPU、位置和敌弹严格一致，8557→8558 真实回滚状态及整图通过。3444、5853、8562、8568 四张同帧左右图已经实际核看，C4 红色半透明妖气和蓄力条按原版素材、位置、形状、颜色、层级及数值对应时序验收；[5853 帧左右图](../../th19-marisa-multiseed-20261112/screenshots/orin-r563-current-gauge-youki-20261202/frame-5853.png)展示当前构建。完整场景中的其他动画按各自证据保留，不作全场景逐像素完全相等的结论。

[普通版与 MP 共用输入核验](../evidence/r571-normal-mp-shared-inputs.json)证明当前 14 个编译单元、参数和输入哈希一致，资源 DAT 与原版一致；网络端到端验证另按多人模式范围执行。

## 历史与续接

[整理前完整记录](readme-before-r581-20261203.md)保留此前构建及实验，[交接文档历史](handoff-before-r581-20261203.md)保留早期角色与工具流程；[迁移清单](r581-history-migration-manifest.json)提供逐字原文及 SHA，迁移后的 Markdown 链接按新位置修正。当前续接入口为[对拍交接](../../../ports/th19/docs/PARITY_HANDOFF.md)。
