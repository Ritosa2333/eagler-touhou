# 火焰猫燐：自然跨轮对拍与原版妖气、蓄力条

火焰猫燐（角色7）vs 火焰猫燐、Lunatic CPU vs CPU、无能力卡。冻结构建 `f61efdacc4e50dab0438fcc2c52e981491aeb9fb82be417ba338d670325445cf` 已完成默认及旧40组 **41/41**完整回归，并以同一构建运行全新B9五组，**各自然跨轮36000帧、首跑玩法5/5通过**。新一批中途没有修改产品代码或验证工具。

## 验收结果

| 主种子 | 副种子 | 累计帧 | 自然轮数 | 结果 |
| --- | --- | --- | --- | --- |
| 234544318 | 1792329701 | 36000 | 3 | 首跑玩法通过 |
| 702984545 | 542052528 | 36000 | 2 | 首跑玩法通过 |
| 1985447360 | 1695790298 | 36000 | 2 | 首跑玩法通过 |
| 36263265 | 1055426196 | 36000 | 3 | 首跑玩法通过 |
| 1050003504 | 963991320 | 36000 | 2 | 首跑玩法通过 |

新五组主随机、CPU输入、玩家位置和轮时钟全程精确；副随机差异短窗均在同轮恢复，换轮前后和最终双随机精确。第五组1050003504的6帧场外小弹微差通过独立审计：单个小弹位于场外64像素余量之外、远离自机，差异前后立即恢复，CPU与后续玩法保持一致。按用户约定忽略这些无后续影响的动画/微差，完整严格记录保留。

[新五组最终门槛](evidence/r853-fresh-b9-final-gate.json)、[首跑证据与报告哈希清单](evidence/r859-b9-first-attempt-evidence-manifest.json)记录整批首次运行资格、冻结构建身份、自然换轮和独立审计。[旧41组最终门槛](evidence/r849-all41-current-build-final-gate.json)、[旧41组证据清单](evidence/r858-all41-final-evidence-manifest.json)记录默认及B1～B8各36000帧的完整回归。旧B8原始首跑仍为4/5，其修后复测与B9首跑分别统计。

## 出生接触与冷却时序

新生EX接触在原版先于ChargeInf的Playing门禁；网页延后处理该接触时，负冷却已提前推进一拍。[当前补丁](evidence/r846-birth-contact-negative-cooldown.patch)按同拍推进标记还原这一步，恢复阶段沿用正常蓄力输入。累计20619帧恢复冷却至6的事件，以及20667、33457两个恢复窗口的同构建整局验证保存在[36000帧严格证明](evidence/r842-birth-contact-full36000-and-late-prefix-proof.json)。[20618→20620真实回滚](evidence/r857-birth-contact-real-rollback-proof.json)直接跨越该修复点；33456→33458后段回滚也通过。

[106输入快照](evidence/r843-f61e-full-sources/manifest.json)固定当前源码；[普通版/MP共用输入](evidence/r844-f61e-normal-mp-shared-inputs.json)核对14个编译单元、参数和所有输入一致。猫燐完整运行数据保存在D盘，本归档提供PR验收证据与源码快照。

## 妖气、蓄力条与左右截图

当前构建已完成原版妖气和蓄力条的8578帧严格前缀、8557→8558真实状态/整图回滚与四张实际图核看；[当前视觉证明](r848-current-visual-prefix-proof.json)沿用原版素材、组件与数值时序契约。后段八张[修前](evidence/r831-late-before-inspection.json)、八张[修后](evidence/r845-late-after-inspection.json)、[18319～18323五图](evidence/r855-current18321-paired-proof.json)及[新五组代表图](evidence/r860-b9-five-accepted-seed-pairs.json)均已实际核看并发布至公网。图片左网页右原版，标注累计帧、轮内帧和严格差异累计数；视觉验收覆盖原版妖气和蓄力条的组件与数值时序，其他动画按既定规则审计。

## 出生接触与转换运动

[r601](evidence/r601-pending-birth-aura-candidate.patch)将原版成功受击待定返回值传回出生访问，同步停止逻辑蓄力和 Aura 门禁。[r655 原版只读角度证据](evidence/r655-third-native-contact-angle-root-cause.json)证明接触读取组合坐标，运动保留独立绝对坐标；[r674](evidence/r674-contact-aura-marker-candidate.patch)使接触源与 Aura 出生标记使用同一份组合坐标。[r693](evidence/r693-conversion-absolute-origin-candidate.patch)按原版绝对运动记录积分转换位移。[r714 同帧直接核验](evidence/r714-fifth-conversion-fix-direct-proof.json)确认原第五组首差累计 31367 帧、第 2 轮 1742 帧的全部 8 个 CPU 障碍、读取位置与阻挡位图一致。

第三组修复前后配对图保留累计帧和原首差：[30824 帧修复前](../th19-marisa-multiseed-20261112/screenshots/orin-b6-third-r607-before-20261203/frame-30824.png)、[a515 修复后](../th19-marisa-multiseed-20261112/screenshots/orin-b6-third-r692-after-20261203/frame-30824.png)。两批各 8 张均已实际核看，[修后图核验](evidence/r695-third-after-paired-inspection-complete.json)限定其构建；当前 3ece 第三组整局验证独立记录。第五组修复前 8 张也已实际核看：[31367 帧](../th19-marisa-multiseed-20261112/screenshots/orin-b6-fifth-r646-before-20261203/frame-31367.png)、[核验记录](evidence/r664-fifth-before-paired-inspection-complete.json)；当前构建修后 8 张配图已实际核看：[31367 帧修后](../th19-marisa-multiseed-20261112/screenshots/orin-b6-fifth-r712-after-20261203/frame-31367.png)、[核验记录](evidence/r721-fifth-current-after-paired-inspection-complete.json)。18321 帧窗口的最终构建修后图已完成实际核看，见 r855 当前证明。

## C4 妖气与蓄力条

[r702 当前构建视觉复验](r702-current-visual-prefix-proof.json)覆盖默认种子 8578 帧，主副随机、CPU、位置和敌弹严格一致，8557→8558 真实状态及整图回滚通过。3444、5853、8562、8568 四张左右图已实际核看，延续 [r186 原版组件契约](evidence/r186-explicit-visual-validation.json)：红色半透明妖气使用原版 effect.anm107、104/105/106 子 VM、原素材及网格/透明度/合成层级；蓄力条沿用原版 aura.anm、ASCII 字体图集、标记 VM、颜色、单像素轮廓和数值对应时序。[5853 帧当前图](../th19-marisa-multiseed-20261112/screenshots/orin-r701-current-gauge-youki-20261203/frame-5853.png)展示当前构建。完整场景的其他动画分别保留原始差异，不据此宣称整幅场景逐像素相等。

[r700 普通版与 MP 输入核验](evidence/r700-normal-mp-shared-inputs.json)确认当前 14 个编译单元、编译参数和输入哈希一致；网络端到端验证按多人模式范围执行。

## 原版参考与严格原始记录

原版只读采集，网页自然推进；不覆盖波次表、随机数、位置或网页状态。重采参考必须与旧基准主副随机、CPU、位置、敌弹全流一致后才用于定位或配图。成功采集的第五组 [r645](evidence/r645-native-baseline-proof.json)及只读 CPU [r672](evidence/r672-angle-native-baseline-proof.json)保留验证身份；其他不一致诊断均保留，不替换基准。

副随机短窗、场外生命周期微差与击退期间禁用输入，均保留严格原始记录，并以完整后续玩法、同轮恢复、换轮边界和最终双随机的独立审计判定。31 组回归的原始 FAIL 不能直接等同实质玩法失败，也不能在独立审计前计通过。

## 已验证的历史范围

旧 d7d9 构建完成默认及 B1～B5 共 26 组、各 36000 帧玩法审计 26/26：[最终门槛](evidence/r568-old26-current-build-final-gate.json)、[完整清单](evidence/r578-old26-batch-evidence-manifest.json)。其 B6 全新五组原始首跑玩法为 2/5：[B6 完整证据](evidence/r616-b6-final-evidence-manifest.json)。这些成绩保持原构建和原首跑范围，不并入当前构建的新批次。

[此前阶段记录](history/readme-before-r715-20261203.md)、[此前交接](history/handoff-before-r715-20261203.md)与[更早完整历史](history/readme-before-r581-20261203.md)保存各自的证据入口。当前续接见[对拍交接](../../ports/th19/docs/PARITY_HANDOFF.md)。
