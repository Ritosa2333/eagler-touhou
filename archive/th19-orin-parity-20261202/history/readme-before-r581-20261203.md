# 历史快照：r581 整理前记录

以下内容保留当时的构建与阶段，不代表当前验收结果。

# 火焰猫燐：自然跨轮对拍与原版妖气、蓄力条

## r417 自动攻击调度顺序

候选 `41e5fd5399a29f30ccb92a3424d151343a581711207186b2457e65b287bc7912` 依据[原版调用顺序](../evidence/r417-automatic-orin-order-root-cause.json)调整自动攻击初始化阶段；[目标生成证据](../evidence/r415-target-generation-timing-evidence.json)将 28521 帧到达对应至 28446 帧生成。[r418 前缀验证](../evidence/r418-prefix-validation.json)覆盖 28540 帧、主随机/CPU/位置一致，敌弹微差上限 0.0200043；[r419 真回滚](../evidence/r419-prefix-and-rollback-proof.json)状态及整图通过。[r421 当前构建妖气与蓄力条复验](../r421-current-visual-prefix-proof.json)覆盖 8578 帧、敌弹严格零差异及四张已核看左右图。[r420 旧十六组](../evidence/r420-results.json)各 36000 帧、玩法终审 16/16，[原始门槛结果](../evidence/r420-strict-results.json)保留；[六帧场外弹审计](../evidence/r420-offfield-bullet-micro-r342-971111434.json)、[九帧击退输入审计](../evidence/r420-repel-input-2005309001.json)及[当前构建同帧状态补证](../evidence/r429-current-web-repel-direct-proof.json)分别提供受限范围的独立依据。[B4全新五组r423首跑](../evidence/r423-b4-results.json)各36000帧、玩法终审3/5，[严格原始结果](../evidence/r423-b4-strict-results.json)保留。首组7819帧CPU/位置及第五组20493帧主RNG继续按实质差异修复；[首组出生圆形区域阶段证据](../evidence/r432-birth-circle-phase-evidence.json)对应候选51e274的r438前缀验证，尚待完整回归及全新五组验收。

[此前十六组完整回归](../evidence/r389-results.json)与[严格记录](../evidence/r389-strict-results.json)保留 14/16 结果；[第二组九帧直接状态证据](../evidence/r414-native-web-repel-input-direct-proof.json)记录原版只读击退状态与网页同坐标匹配，副随机差异另行保留。

## r383 出生接触、逻辑蓄力与半速转换

当前冻结候选 `65794b7dc2ef03f9cb565e3d2065027af8ae30ed8e6256a30539a9be8995b7ef` 沿用共用容量冻结修复，按原版 EX 登记坐标执行同步接触，在下一次 CPU 访问前清零逻辑蓄力，并保留妖气减速转换首步的半速门禁。[首差原版依据](../evidence/r371-birth-contact-charge-evidence.json)、[完整调用根因](../evidence/r371-primary-sequence-root-cause.json)与[半速坐标证据](../evidence/r383-guarded-conversion-halfstep-evidence.json)分别对应机制修复。

[首组前一候选完整验证](../evidence/r379-prefix-results.json)达到 36000 帧，主随机、CPU、位置一致，[敌弹严格差异为 0](../evidence/r379-full-bullet-audit.json)。[当前第三组前缀](../evidence/r384-prefix-validation.json)覆盖 6885 帧、敌弹严格与真实回滚；[第五组前缀](../evidence/r385-prefix-results.json)覆盖 18890 帧、主副随机/CPU/位置一致。r389 十六组完整回归及当前构建明确视觉复验完成后，启动 B4 全新五组首跑。

[B3 首跑原始批次](../evidence/r340-b3-results.json)为 1/5，[严格结果](../evidence/r340-b3-strict-results.json)保留；修复后的旧种子回归与下一批全新种子首跑分开记录。公网左右图已补首组 16800 帧及第三组 6871 帧修复前后窗口。

## 当前容量冻结修复与验收

当前冻结 WASM `e30b097d888d39fe42e2e12c77a642a840879f9ac92e95419f6e52a0aca59067` 按原版警告冻结门禁更新共用灵体容量时钟。累计 34332 帧原版与网页均为容量上限 60、时钟 29462；34400 帧主随机、CPU、位置一致，真实冻结回滚通过。敌弹原始审计保留 29977～29982 六帧差异，完整回归后继续核查。[容量证据](../evidence/r333-capacity-warning-freeze-evidence.json)、[时钟及回滚](../evidence/r334-clock-and-rollback-gate.json)、[修复前后左右图证明](../r339-capacity-before-after-paired-proof.json)可复核对应身份。

[r319旧六组](../evidence/r319-gameplay-results.json)各 36000 帧玩法通过；[B2首跑](../evidence/r321-b2-gameplay-results.json)为 4/5。[r337 十一组完整回归](../evidence/r337-results.json)各 36000 帧、玩法审计 11/11，通过的副随机窗口均在同轮恢复，场外微差逐颗核实；[严格原始结果](../evidence/r337-strict-results.json)同步保留。B3 全新五组已以同一冻结构建启动网页首跑。

[当前视觉复验](../r338-current-visual-prefix-proof.json)覆盖 8578 帧、四个关键同帧左右图及真实状态/整图回滚，保留 r186 原版妖气与蓄力条证据。

## r304 清场时序完整回归

冻结构建 `38e605ecb6d0c7cbcf4eded07b9ae735d5f2480597ffd404398121c239b5fd44` 按原版每席玩家回调先清场、后访问反击计量器。默认及旧五组各 36000 帧完整回归中，默认、旧第一、第二、第三组通过玩法审计（4/6）。两组副随机短窗差异均在同轮恢复，换轮前后双方随机精确相同，整场主随机、CPU、位置和敌弹审计一致。[完整玩法审计](../evidence/r307-gameplay-results.json)与[严格原始结果](../evidence/r307-strict-results.json)同时保存。

第四组的实质首差为 33893 帧新生 EX 提前转换；第五组清场首差修复后推进至第二轮 29721 帧的新首差。r317 按出生位移暂缓状态细化注册保护条件，验证范围以后续证据为准；B2 新五组网页首跑尚未开始。


火焰猫燐（角色 7）对火焰猫燐，Lunatic CPU 对战、无能力卡。原版采用只读观察器，网页自然生成换轮状态，逐帧比较主随机、CPU 输入、自机位置、轮时钟与敌弹。普通版与 MP 使用相同的 C++/WASM 核心与检查点实现。

## 已验证的默认种子

默认双种子 `3058262 / 424182232` 在 r187 基线构建自然跨三轮累计 36000 帧，36001 个状态完整覆盖。主随机、CPU 输入、自机位置、轮时钟全程一致；35998 个敌弹可比帧中，超过既定 0.021 坐标容差的帧数为 0，最大坐标差 0.02001953125。四处副随机严格差异分别位于 18886、19240、24760、24965 帧，均为孤立单帧且下一帧恢复，原始记录保留。

[完整默认验收](../evidence/r187-default-gameplay-validation.json)和[敌弹独立审计](../evidence/r187-bullet-audit.json)对应 WASM `dc67887a63413616d05ae482a53f2c75711e83ae565988dfb7a7c46c169af670`。

同构建清兰默认种子完成 36000 帧共用机制回归，主随机、CPU 输入、自机位置一致，敌弹最大坐标差 0.0006103515625，见[回归结果](../evidence/seiran-shared-r183-results.json)。

## 原版妖气与蓄力条证据

C4 妖气以原版 ECL621、effect.anm107/104/105/106 和 eff_aura 素材为依据，核实 17×17 网格、颜色、半径、坐标映射、三角带顺序及透明度首采样。蓄力条核实原版 aura.anm 根节点、刻度前景/光晕、副轴插值、126 个粒子位置颜色样本及物理一像素框线；检查点保存刻度每帧执行标记，实际 WASM 状态与整图回放一致。

[证据目录清单](../evidence-manifest.json)保留每份原始验收文件的 SHA-256。最终构建已补齐达到阈值后下方等级文字显隐与 Skill 原版白色文字；[明确视觉要求验收](../evidence/r186-explicit-visual-validation.json)和[8578 帧前缀及真实检查点验证](../evidence/r186-visual-prefix-validation.json)保存同构建、同帧证据。结算尾迹检查点已完成状态与整图回放验证；全新随机五组随后完成首跑，保留首差并继续修复。

## 全新随机五组

五组只读原版参考均已采齐 0～36000 帧且无缺帧，B1 网页首跑五组各 36000 帧已完成，首差诊断见下表；原版准备覆盖见[原版覆盖审计](../evidence/native-coverage-audit.json)。原版采集完成数与网页通过数分别记录。

## 最终构建同帧截图

图片左侧网页版、右侧只读原版，记录累计帧和差异帧数。3444 与 5853 帧核对达到阈值后的文字显隐，8568 帧核对原版白色 Skill 文字与 C4 妖气。

![累计3444帧，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-r186-gauge-final-20261202/frame-3444.png)

![累计5853帧，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-r186-gauge-final-20261202/frame-5853.png)

![累计8568帧，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-r186-gauge-final-20261202/frame-8568.png)

## 随机批次首差定位

B1 五组使用同一 r187 冻结构建、每组 36000 帧首跑，源码与验证程序在批次内保持冻结。逐组[完整结果](../evidence/fresh-b1-results.json)、[构建计划](../evidence/fresh-b1-plan.json)与[首差摘要](../evidence/fresh-b1-first-differences.json)保留严格原始差异。

| 主种子 | 副随机首差 | 主随机首差 | CPU 首差 |
| --- | --- | --- | --- |
| 1210072085 | 1770 | 8719 | 8960 |
| 2047386543 | 6047 | 8015 | 8099 |
| 1003612404 | 9998 | 10394 | 10433 |
| 598859749 | 19908 | 23084 | 23125 |
| 1126684886 | 19674 | 23167 | 23701 |

首组全渲染只读原版复采与原始基准状态一致。原版 ECL 与原子 VM 记录表明出生保护访问后 Aura 转换在 1760 帧发生，网页在 1759 帧提前重绑动画，导致 1770 帧多抽 5 次副随机。r196 在直接 C2 圈扫描补齐原版同帧保护门控，1770 帧恢复为两端均 139 次副随机抽取。6047、9998 帧的副随机首差会自行恢复，按玩法验收口径保留严格记录。第二组真正主随机首差位于 8015 帧。

![种子1210072085累计1770帧首差，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-seed1210072085-first1770-r189-20261202/frame-1770.png)

## C2 期间保留妖气矩形的转换判定

原版 `0x50909d` 通过妖气活动查询 `0x41cba0` 判断 C2 是否生效；`0x41ca9e` 在圆形范围未命中时继续检查保留矩形。r202 为敌人转换补齐此路径，第二组 `2047386543 / 328060284` 的 8015 帧主随机差异消除，至 8030 帧主随机、CPU 输入、自机位置一致。见[原版调用证据](../evidence/r201-retained-rectangle-evidence.json)与[8030 帧复测](../evidence/r202-second-seed-prefix8030.json)。

r202 WASM 为 `234bcada428b78b3487feb3500cf4011216434dcc012d8872566bd1688d8067b`。[默认 36000 帧验证](../evidence/r202-default36000-validation.json)覆盖完整自然跨轮状态；主随机、CPU 输入、自机位置和换轮时钟一致，35998 个敌弹可比帧均在既定 0.021 坐标容差内。默认加 B1 旧五组的完整回归使用两路任务与同一冻结构建；B2 全新五组网页首跑在回归确认后启动。

![种子2047386543累计8015帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-first8015-r202-after-20261202/frame-8015.png)

## 场地边界尾迹方向

原版 `0x54afc0` 从 `Player+0x20f4` 读取尝试横向运动，贴住左右边界仍保留 6° 尾迹偏角。r204 将猫燐 init17 的方向来源还原为这一语义，网页不再把夹紧后零位移作为静止方向。首组提前击杀造成的 8719 帧主随机差异消除，[8750 帧复测](../evidence/r204-first-seed-prefix8750.json)主副随机、CPU 输入、自机位置全程一致；第二组[17530 帧复测](../evidence/r204-second-seed-prefix17530.json)主随机、CPU 输入和位置一致。对应 WASM 为 `ca695118dc227b2c52a8910499e1395599c28afb64c6c5120723ecf999163bc0`，默认与旧五组完整回归独立记录。

![首组累计8719帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-first8719-r204-after-20261202/frame-8719.png)

## 独立灵容量时钟与当前构建回归

原版 `0x51b35b` 在管理器更新末尾检查容量时钟，`0x51aed2` 的绘制回调继续递增同一计时器；回合横幅和攻击警告冻结阶段也保留这两个访问。网页为该机制建立独立容量时钟，纳入真实检查点及状态摘要，无 GPU 呈现的重演照常推进。原版[只读容量采样](../evidence/r215-capacity-transition-evidence.json)记录第三组 10394 帧上限为 999；[采样轨迹复核](../evidence/r215-readonly-sampling-parity.json)确认两次采样各 10431 个状态的随机、输入和位置与基准一致。

当前 WASM `b4f7998044b9a090df97ba3ce44e13d0ee7291b08f8f32f35e8e9edf90d564bc` 的[默认 36000 帧回归](../evidence/r219-default-full36000-results.json)通过，主随机、CPU 输入、自机位置、换轮时钟一致，敌弹保持既定坐标容差。第三组的 10394 帧主随机分叉消除，[10430 帧与真实回滚验证](../evidence/r219-third10430-rollback-proof.json)包含 10393→10410 的状态与整图一致性。首组 15436 帧 Boss 伤害累计差异继续取证；B2 全新五组的原版参考已完成，网页首跑待当前旧种子修复及最终验收完成后启动。


## 炸弹末帧伤害区域寿命

原版猫燐炸弹在 `0x41c21f` 递增时钟，`0x41c265` 检查持续时间，只有活动分支 `0x41c4f8` 注册伤害区域。r227 保留结束帧位移和退出震屏，在时钟达到持续时间时结束区域注册。首组 14744 帧 Boss 血量恢复为两端均 544，消除多一次 20 点原始伤害及 15436 帧提前击杀产生的主随机分叉。

同一 WASM `a5cfe1c3761f77333141b42c7f2b0557199eb75d6d808d1ebaf1cb9b264e9211` 的局部验证覆盖至 14780、15500 帧；14743→14746 真实回滚的状态及整图一致。证据见 [末帧原版调用依据](../evidence/r227-orin-bomb-terminal-evidence.json)、[14780 帧验证](../evidence/orin-default-r227-20261201-results.json)及[15500 帧验证](../evidence/orin-default-r228-20261201-results.json)。默认种子在该构建的完整 36000 帧回归通过；默认及 B1 旧五组使用冻结构建继续完整回归，B2 全新五组首跑另行验收。

![首组累计15436帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-first15436-r227-after-20261202/frame-15436.png)


## 普通主炮出生首访取整

原版 `0x54ece5` 在构造时先从 SHT 发射偏移减去速度，出生首访再执行位移及 `0x4d4d41` 的百分之一坐标取整。r242 为猫燐普通主炮（init0、update0、非蓄力）补齐同一路径，保持年龄计数语义。第三组原版出生 X 为 -9.28，旧网页为 -9.2734375；首访取整恢复了边界接触对象，主炮继续命中 BossGirl，而不再提前消耗在另一敌人上。

[原版及网页血量证据](../evidence/r238-third-bossgirl-health-evidence.json)和[构造路径依据](../evidence/r242-orin-main-birth-floor-evidence.json)将血量首差定位到 12272 帧。修复构建 `eb92aaf1e908b66b8f89815b14f3bd56ea89d56607178bdf8db940f024028718` 在该帧两端均为 475 血；12558 帧死亡与主随机分叉消除。[12610 帧验证及真实回滚](../evidence/r243-third-main-birth-floor-proof.json)覆盖主随机、CPU 输入、自机位置和 12270→12273 状态与整图一致性。默认及 B1 旧五组的完整 36000 帧回归使用这一冻结构建；B2 首跑五组独立验收。

![第三组累计12558帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-third12558-r243-after-20261202/frame-12558.png)


## 接触后的妖气活动与弹幕读取阶段

原版只读采样记录第二轮 11439 帧受击时 Aura 蓄力计时由 1 清零，C2 计时为 0；新 EX 保持未转换状态。两次[原版轨迹复核](../evidence/r248-native-prefix-state-audit.json)及[妖气采样轨迹复核](../evidence/r249-native-prefix-state-audit.json)各覆盖 28088 个状态，主副随机、CPU 与自机位置均与旧基准一致；[采样证据](../evidence/r249-readonly-arrival-aura-evidence.json)保留采样前后帧号。

弹幕更新读取上一轮已注册的妖气范围，随后敌人与 CPU 查询读取停止后的活动状态。r265 保留这一顺序，并为妖气出生保护中暂缓的首次位移增加显式状态，纳入真实检查点和状态摘要。[默认首差原版复核](../evidence/r263-default-native-state-audit.json)覆盖 14553 个状态；[14550 帧验证](../evidence/r267-default-prefix-proof.json)的主副随机、CPU、自机和既定容差内敌弹一致。

冻结 WASM `259d8dd22aa6902940973766b6cd3dbf34d472a9514f1787a31f1878092e6c08` 的[默认 36000 帧完整回归](../evidence/r269-default36000-validation.json)通过。[首组 28080 帧窗口](../evidence/r268-first-prefix-proof.json)的 28079 个敌弹可比帧严格一致，CPU 与自机位置一致，28010→28013 的状态和整图回滚一致。原始记录保留 16250 帧一次主随机差异及副随机差异；后续完整回归继续核对其恢复与换轮影响。B1 旧五组与 B2 全新五组首跑分别验收。

![默认累计14446帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-default14446-r267-after-20261202/frame-14446.png)

![首组累计28011帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-first28011-r268-after-20261202/frame-28011.png)


## 蓄力粒子在EX出生接触时的停止

原版在猫燐被尚未完成出生位移的EX击退时停止 aura13 蓄力粒子发射器。网页版此前在累计 28010 帧多生成六个 aura14 粒子，多消耗 12 次副随机抽取。r290 使用已有的出生位移暂缓状态识别该接触，在当前绘制帧停止发射器并禁止重建，保持 r265 的妖气碰撞时序。[原版依据与修复范围](../evidence/r290-gauge-retirement-evidence.json)保留按脚本来源核对的记录及早期归因的纠正。

冻结 WASM `3c0c32784b29222f0373cceedf6121eb7b973508275177ad58349fdc3eac3ade` 的[首组 28080 帧前缀验证](../evidence/r291-gauge-prefix-proof.json)消除了该持续副随机分叉，28079 个敌弹可比帧严格一致，CPU 和自机一致，28010→28013 的状态及整图回滚通过。原始记录保留 16250 帧主随机和 19320 帧副随机的单帧恢复差异。[默认 14550 帧前缀](../evidence/r292-default-prefix-proof.json)的主副随机、CPU 和自机均一致，敌弹全部位于既定 0.021 坐标容差内。r293 以同一冻结构建双任务并行执行默认及 B1 旧五组各 36000 帧回归；B2 全新五组首跑独立验收。

![累计28010帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-first28010-r291-after-20261202/frame-28010.png)


## 救命炸弹使用原版运动向量

原版 `0x42fce0` 在战场边界裁剪前更新 Player+20f4 的横向运动向量，受击宽限阶段保留该向量；猫燐炸弹构造在 `0x41c120` / `0x41c14e` 读取该字段确定角度。第二旧种子 25417 帧原版炸弹向左偏 6°，旧网页因读取受击期间改变的显示朝向而向右偏 6°，留下了原版已消除的一颗边界弹。[原版轨迹审计](../evidence/r294-native-state-and-bullets-audit.json)覆盖 25520 帧，主副随机、CPU、自机及敌弹多重集均与旧原版基准一致。

[r297 运动向量修复](../evidence/r297-orin-deathbomb-motion-evidence.json)保留正常移动与击退移动的原版向量，由炸弹构造读取，并纳入状态摘要与已有 PlayerDamage 真实检查点。冻结 WASM `6af1155f971753d0ee6a8ef35f26d554930eec956af77c35f1a68d42a02cbc9c` 的[第二组 25470 帧前缀](../evidence/r298-prefix-proof.json)主随机、CPU、自机均一致，敌弹最大坐标差为 0.01001，25415→25419 状态和整图回滚通过；副随机保留 6047 帧的单帧恢复记录。

[默认 14550 帧回归](../evidence/r299-prefix-proof.json)和[首组 28080 帧回归](../evidence/r300-prefix-proof.json)以同一构建通过。r301 继续双任务完整回归默认及 B1 旧五组，每组自然跨轮 36000 帧；B2 全新五组网页首跑尚未开始。

![第二旧种子累计25424帧修复后，左网页右原版](../../th19-marisa-multiseed-20261112/screenshots/orin-b1-second25417-r298-after-20261202/frame-25424.png)
