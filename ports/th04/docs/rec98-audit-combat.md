# TH04 修复副本复核 · 敌弹、激光、杂兵与特效

2026-12-12。对照 touhou_eagler/th04-port 当前工作区与 ReC98 b6ba5b0 的 GAME=4 路径。以下为静态差异，未改游戏代码，未跑原版实机。独立编号便于 Gemini 合入[总清单](th04-rec98-audit.html)，与[修复账本](rec98-audit-status.md)的旧编号分开。前一轮见 [EB-01 特殊叠弹速度](rec98-audit-enemy-bullets.md)。

## LAS-01　粗激光首次判定、扩张和释放晚一轮

幻月发射轮记作 0，假定槽空闲且未提前退场。原版分配后在同轮 Boss 更新尾部执行 sub_15DE8，计数由 0 变 1。移植先执行 CLaser::Step，再由 Boss 分配，轮末计数仍是 0。第 8 项的半径更新顺序已调整，此处差异在调用顺序。用预告 32、维持 48、初始半径 1、上限 64、步长 6 逐轮枚举得到下表。

| 事件 | TH04 | 修复副本 |
|---|---:|---:|
| 结束预告并开始判定 | 32 | 33 |
| 半径首次增至 7 | 33 | 34 |
| 自然释放 | 102 | 103 |

测试点取第 32 轮自机与光束同 X，在起点下方 8 像素，无无敌且排除其他攻击。原版写命中，移植仍在预告。

- 移植 Game/Stage/Stage.cpp:959–973，Game/Stage/Laser/Laser.cpp:26–45,182,253–313，Game/Stage/Boss/BossStageEx.cpp:467–470。
- 原版 th04_main.asm:13406–13439,13446–13477,13484–13591,28717–28728,29487–29489。

## LAS-02　粗激光直身三层右边各少一列

以整数中心、半径 64、内缩 16 为例。取圆帽下方且未被裁剪的横截面。原版 grcg_boxfill 两端包含，右端掩码用 EDGES 的下一项。移植传入宽度 2R，转为含端点坐标时右端减一。总宽 129→128，白芯 97→96。相对中心 +48、+56、+64 三列分别由白芯变内边、内边变外边、外边变背景。这里只比较绘制，碰撞另计。

- 移植 Game/Stage/Laser/Laser.cpp:431–465，Game/Stage/StageResource.cpp:887–895，gameLib/CommonFunction/CommonFunctionGraphic.cpp:300–335。
- 原版 th04_main.asm:3177–3190,3205–3225,3246–3282，libs/master.lib/grcg_boxfill.asm:113–145，libs/master.lib/edges[data].asm:13–17。

## EB-02　已擦过的小弹命中后仍进入普通绘制表

第 240 项修复后，普通小弹已按更新时收集的槽位绘制。若当轮命中，原版写移除标记后 continue，移植写 flag=2 和 m_bMiss 后仍收集该槽，白部与阴影绘制均不重查 flag。条件为无无敌、无清弹、已擦过、命中后当轮正常绘制。多提交一次，实际可见程度取决于遮挡。

- 移植 Game/Stage/EnemyBullet/EnemyBullet.cpp:779–816,903–918，Game/Stage/Stage.cpp:959–963,1068–1078。
- 原版 th04/main/bullet/update.cpp:327–337,366–374，th04_main.asm:9803–9813。

## EB-03　普通清弹刚启动时漏交仍存活的小弹

若敌弹更新完后 Boss 因击破切阶段并设置清弹，当轮已有小弹仍为普通运动状态。原版清弹绘制只检查 F_ALIVE，移植另要求运动状态至少为 4，因此这批小弹要等下一轮进入消散才会提交。以灵梦阶段 4 被击破且仍有小弹存活为例。这里只确认绘制调用差异，原版当轮取槽中旧图号，不保证图案可见。奖励清弹不受这个过滤条件影响。

- 移植 Game/Stage/Stage.cpp:962–973,1077，Game/Stage/Boss/BossStage4.cpp:385–401,431–451，Game/Stage/EnemyBullet/EnemyBullet.cpp:682–710,893–900。
- 原版 th04_main.asm:380–398,9803–9840,27507–27518，th04/main/boss/boss.cpp:175–193，th04/main/bullet/update.cpp:234–256。

## EN-01　脚本终止同轮被击破，少计一次离场

第 237 项修复了单纯终止时多计离场。若 0x00 标记移除后同轮仍可碰撞且撞到自机，或受致死伤害，原版击破路径仍同时增加 gone 与 killed。移植 EnemyDie 遇 flag=2 只增加 killed。举例，原有 100 离场、80 击破，触发后为 81/101 与 81/100。未确认零售脚本触发。

- 移植 Game/Stage/Enemy/Enemy.cpp:155–158,211–212,231–232,603–614,635–638，Game/Original/OriginalFeatures.cpp:40,47。
- 原版 th04_main.asm:13004–13007,13236,17062–17080,17115–17142。

## EN-02　杂兵高位血量的比较符号不同

0x10 写入 0x8000–0xFFFD 且有非零有效伤害。原版 cmp 后为有符号 jge，移植用正 int。以 0x8000 受 1 点伤害为例，原版进入击破，移植剩 32767。排除 0xFFFE、0xFFFF 特例。仅构造边界，不列为已知零售故障。

- 移植 Game/Stage/Enemy/Enemy.h:19，Game/Stage/Enemy/Enemy.cpp:353–360,614–642。
- 原版 th04_main.asm:13010–13019,13252,17084–17087,17109–17120。

## FX-01　幻月第三阶段首轮聚气复用了上一招的角度

模式 1 局部第 81 帧若全局帧整除 4，此前没有奇数帧双弹把角度写为 0。无其他模板写入时，原版可沿用模式 0 最后留下的 −96，16 发整环相当于轮换六个槽位。后期计数 18、20 时，追加环随机角还可能改变整圈朝向。修复副本原先用零初始化，此次在聚气入队时保存 TemplateAngle()。

移植 Game/Stage/Boss/BossStageEx.cpp:389–418，Game/Stage/GatherEffect/GatherEffect.cpp:50–54,93–109。原版 th04_main.asm:28313–28327,28347–28415,28992–29009,29147–29214，th04/main/gather.cpp:37–49,106–131。

## 修复进度

以上七项与 EB-01 均已在 Batch 19 修改。文中行号对应修改前的审计快照。LAS-01 用实际 StepTh04ThickLasers 函数体和模拟自机验证两槽的 32、33、102 三个边界。EB-03 按存活槽逆序提交，缺失贴图时跳过，未验证原版旧图号与移植资源完全相同。完整回归范围见修复账本。
