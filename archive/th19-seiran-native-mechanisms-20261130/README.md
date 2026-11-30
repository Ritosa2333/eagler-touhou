# 清兰：全新随机五组首跑通过

清兰对清兰、Lunatic CPU 对战、无能力卡，在同一份 r66 冻结构建上完成全新随机五组首跑玩法验证：**5/5 通过，每组自然跨轮累计 36000 帧**。本批没有中途修改构建，没有重新运行种子。

| 主种子 | 副种子 | 累计帧 | 首跑玩法结果 |
| --- | --- | --- | --- |
| 395437044 | 106795801 | 36000 | 通过 |
| 695281453 | 8322535 | 36000 | 通过 |
| 846617611 | 1078669807 | 36000 | 通过 |
| 474961380 | 806819604 | 36000 | 通过 |
| 300902142 | 2126832279 | 36000 | 通过 |

五组主随机、CPU 输入、自机位置全程一致；敌弹以原有 0.05 坐标精度独立审计，差异均为 0 帧。五组均使用只读原版观察器，不改原版 CPU 障碍半径；网页自然生成换轮波次，不覆盖波次表、随机状态或网页模拟状态。纯动画及不影响后续玩法的微差按既定口径处理，严格原始差异仍保留。

## 原版机制修复

清兰 EX 初始化按原版读取难度与对手场地等级，保留构造动画的随机抽取顺序；补齐子机环绕与死亡恢复、蓄力释放边界、炸弹清除中心和反击到达时序。

共用机制同步修复出生接触、回收弹幕槽位和换轮加载/超时结算顺序。原版 `0x4f5359` 的保护期物理接触不会进入擦弹分支：网页此前在第 15277 帧多抽取两次副随机，改变下一轮波次。修复后该帧副随机抽取由 296 次恢复为原版的 294 次；此前第二轮的主随机、CPU 与敌弹分叉恢复一致，完整 36000 帧回归通过。普通版和 MP 由同一套 C++ 源文件构建，共享上述修复。

## 默认及历史回归

默认种子 `3058262/424182232` 已完成累计 36000 帧验证；旧 16 组在同一 r66 构建上全部通过独立终审。默认种子及关键换轮种子采用只读原版参考，其余 14 组沿用已记录的历史半径兼容采集条件。全新五组全部使用只读原版参考。

## 同帧左右对照

图片左侧为网页版，右侧为只读原版，标注累计帧和截至该帧的差异帧数。累计 35389 帧的修复前后对照：

![累计35389帧修复前：左网页、右原版，累计138个差异帧](../th19-marisa-multiseed-20261112/screenshots/seiran-r66-native-before/frame-35389.png)

![累计35389帧修复后：左网页、右原版，累计0个玩法差异帧](../th19-marisa-multiseed-20261112/screenshots/seiran-r66-native-after/frame-35389.png)

同组还保留累计 35182、35253 帧的修复前后截图。

## 可核查证据

- [五组独立终审](fresh-five-r66-independent-complete.json)与[完整逐组结果](fresh-five-r66-results.json)。
- [冻结构建及种子计划](fresh-five-r66-plan.json)、[源码冻结校验](fresh-five-r66-source-freeze.json)和[只读原版参考校验](fresh-five-r66-native-references.json)。
- [旧16组独立终审](r66-old16-independent-complete.json)、[默认种子明细](r66-old16-verified-3058262.json)、[关键换轮种子明细](r66-old16-verified-1802985292.json)。
- [保护期接触修复证据](protected-contact-r66-proof.json)与[逐项目标验收](goal-completion-audit-r66.json)。
- [验证程序快照](verification-snapshot/)保存本次运行器、审计逻辑和只读观察器来源。快照中的路径指向本次 Windows Server 实测数据目录；源文件及 WASM 哈希用于核实构建身份。

WASM SHA-256：`05136f4225510c47fec4d5c193cb1d425cf3d005434882d6bc3571a77ba6d6af`。

## 验证

- `node --test tests/parity-native-trace.test.mjs`: 5/5 PASS.
- `node tests/world-limits.mjs`: PASS (Windows MinGW32 SSE; CXX and PATH configured).
- `npm run docs:index` / `npm run docs:check`.
- [Normal / MP shared inputs](normal-mp-shared-inputs-r66.json).
