# TH04 敌弹审计 · Codex

2026-12-12，修复副本 touhou_eagler/th04-port。对照 ReC98 b6ba5b0 的 GAME=4 路径。使用独立编号供 Gemini 合并到[总清单](th04-rec98-audit.html)，未修改[修复账本](rec98-audit-status.md)。本轮仅静态核验，未改游戏代码。

## EB-01　Hard 四面魔理沙模式 5 的第二颗星弹晚三次更新完成转向

**确认有偏差，待修复。** 保留至少一只使魔，进入模式 5，取前段任意一次四方向齐射。假定同方向两颗星弹都成功分配且未被清除。速度单位为 1/16 像素每帧。

| 路径 | ReC98 TH04 | 修复副本 |
|---|---|---|
| 固定速度 92 的单发星弹，Hard 调为两层叠弹，间距 6 | th04_main.asm:624,15967–16011；th04/main/bullet/add.cpp:48–60,180–184 | Game/Stage/Boss/BossStage4.cpp:101–107,623–638,661–666,780–792；Game/Stage/EnemyBullet/EnemyBullet.cpp:123–131 |
| 生成各层初始向量，保存运动状态 | th04/main/bullet/add.cpp:277–290,383–407,489–505,568–596 | Game/Stage/EnemyBullet/EnemyBullet.cpp:239–261,478–501,519–540 |
| 先更新特殊运动再移动 | th04/main/bullet/update.cpp:57–59,144–165,301–317 | Game/Stage/EnemyBullet/EnemyBullet.cpp:583–607,750–773；Game/Stage/EnemyBullet/EnemyBullet.h:153–155 |

原版 bullet_velocity_and_angle_set 仅在局部 speed 上加层差。bullet_init_from_template 将两颗的 speed_cur 和 speed_final 都置为 92。移植 FillRecordSpeedAndAngle 将第二层速度 98 写入 curSpeed，Shoot 只为 EST13 随机速度组恢复模板速度，叠弹的 origSpeed 也保留 98。第 45 项只处理了随机速度组，不能覆盖此处。

| 第二层检查点 | 原版 | 修复副本 |
|---|---:|---:|
| 初始化向量使用的速度 | 98 | 98 |
| 首次特殊运动重算向量使用的速度 | 92 | 98 |
| 减速后首次低于 32，开始收敛角度 | 第 31 次 | 第 34 次 |
| 速度归零后进入锁定目标角分支 | 第 47 次 | 第 50 次 |
| 转向完成后恢复速度 | 92 | 98 |

复核方法为每次以当前速度先算向量，再减 2，下限 0。进入更新时已为 0 才完成转向。以上按特殊运动调用次数计，未使用实机帧号。首层两边均为 92，可作对照。修复时须保留分层初始向量，避免把普通直行叠弹的层间速度差抹掉。建议同时回归第 276 项的切向蓝球数量和直行速度。

## 同轮核对边界

- BG_STACK 的提前终止比较模板基础速度是否至少 160，双方相符。见 th04/main/bullet/add.cpp:383–395 与 Game/Stage/EnemyBullet/EnemyBullet.cpp:255–260。仅指原版几何路径。
- 同时触及两条反弹边界时先 X 后 Y，两次分别累加次数。见 th04/main/bullet/update.cpp:61–109 与 Game/Stage/EnemyBullet/EnemyBullet.cpp:610–620,644–663。
- 重力在关卡奇数帧生效。见 th04/main/bullet/update.cpp:184–188 与 Game/Stage/EnemyBullet/EnemyBullet.cpp:622–627。未据此认定所有特殊弹参数都一致。
