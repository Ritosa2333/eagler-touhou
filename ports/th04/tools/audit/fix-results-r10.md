# R10 · Windows 逻辑复核与暂停、对白重绘

2026-12-13。基准为零售版 MAIN.EXE 与 ReC98 TH04（GAME=4，b6ba5b0）。共 37 条独立路线、254,784 个完整逻辑帧，已映射字段差异为 0。最终 Windows 构建的 37 份逐帧记录与修正重绘前逐字节相同。所有涉及 MAINE 的 7 个出口又用最终构建复测一次。没有使用对照端逐帧状态去纠正 Windows。

## 逐项修复和复测

| 样本 | 定位与修改 | 复测 |
|---|---|---|
| 六面 Normal 魔理沙 B | 跳过绘制时，十字消失计时停止，槽位无法及时复用。第 10,746 帧首次出现火花偏差，第 11,118 帧原版 5,432,970、Windows 5,432,930，随后出现 RNG、HP 和弹幕分歧。BossStage6.cpp 按 MAIN 8113–8123、20868 在生成检查后推进消失计时并保留本帧图案，修正击破时帧龄 | 12,435 帧，正常绘制与跳过绘制一致，已映射偏差归零 |
| Extra 灵梦 B 第一处 | 第 13,960 帧起出现 3,918 个子弹图案字段差异。BossStageEx.cpp 按 MAIN 17939–17944 保留梦月随机蓝色小弹的图案号 57，按 17968、29402 恢复姿态结束和幻月第八阶段的状态 | 图案差异消除后，首处分歧推迟到第 19,141 帧 |
| Extra 灵梦 B 第二处 | 幻月第三阶段切换姿态时，已发射子弹仍读取共用反弹上限。第 19,146 帧可见底边多反弹，影响延续到第 19,353 帧。按 MAIN 28289、28362 在切换时更新上限，见 BossStageEx.cpp 和 EnemyBullet.h | 29,494 帧归零，旧 Extra 路线同样通过 |
| 普通敌人、二面对话前的胡桃 | Enemy.cpp 原来每次 Draw 都可能增加动画序号并消耗闪白。暂停或对白停在切换点就会连续切图。按 th04/main/enemy/render.asm 17–85 的顺序，在 CStage::FinishFrame 调用 PrepareRender，每逻辑帧生成一次可见列表。先判断上一帧 Y，再切图，最后裁剪当前位置并消耗闪白。重绘只读列表 | 普通敌人重复绘制 127 次，含闪白与裁剪测试。用原版二面第 7,030 帧的胡桃状态（年龄 200、图案 146、4 张、间隔 8）构造回归测试。实际暂停菜单和对白各推进并绘制 33 次，全程保持图案 147。正常播放一、二、六面共 34,685 帧与 R9 画面逐字节一致 |

六面和 Extra 在前三项修复后复看了 39,204 帧，画面与 R9 逐字节相同，4 位色阶的差异像素累计仍为 199,257 和 98,791。前后两组复测的六面重复，不可相加。原始记录因新增字段而与 R9 不同，画面一致性看 validation.json 中的 baseline_video_identical，逻辑一致性看原版对照的 logic.json。

## 这次实际测了什么

- 旧八条完整单关路线 121,409 帧。灵梦 A Lunatic 一到六面、魔理沙 A Lunatic 四面和魔理沙 A Extra。旧六面与 Extra 沿用上轮原版基准，没有新增独立复采凭据。
- 新增八条过关路线。Normal 一面灵梦 B、三面灵梦 A、六面魔理沙 B，Hard 二面魔理沙 A、四面魔理沙 B，Easy 五面灵梦 B，Lunatic 一面魔理沙 B，Extra 灵梦 B。
- 新增两条耗尽残机的路线。一面 Normal 魔理沙 B 连续续关三次再结束，六面 Normal 灵梦 B 进入坏结局。
- 新增 19 条短路线。一面四档难度各四机体各测 950 帧，Extra 的灵梦 A、魔理沙 A/B 各测 1,200 帧。Extra 灵梦 B 已有完整路线。
- 对照敌方粗激光两个槽位、追踪十字 31 个槽位、安全圈，以及按关卡和阶段区分的 34 个 Boss 私有字段。分别采到 3,232、11,864、1,351 条活动对象记录和 543,939 次私有字段值。同一对象可以跨帧重复计入。
- 结局检查使用 MAIN:E7FD 的未显示末次更新，单独验证退出类型、关卡、分数、位置、残机、Bomb、火力、续关、失误和输入，先核完整帧前缀，末次更新不算一帧。覆盖普通结束 0、坏结局 254、好结局 255、Extra 253。

这批路线不能证明所有难度、机体、关卡组合相同。没有全程验证各机体从一面开始的跨关继承、所有碰撞边界、每个内部变量或 MAINE 图片与 Staff Roll 时序。真人 REP 可补充这些实际操作与跨关路径。Web 本轮没有构建或实测。

## 复现

先按 README 准备审计版 DOSBox-X、原版资源和 Windows 构建。下例生成新增 29 条路线，另测指定路线的全绘制逻辑。完整独立复采建议预留 25 GB 以上，可用 --routes 分批运行。每次生成需使用新的输出目录。

```powershell
python -B tools/audit/route_matrix.py traces/new-gold traces/new-win --capture --exe build/audit-clean/th04-port.exe --jobs 4
python -B tools/audit/route_matrix.py traces/new-gold traces/new-draw --exe build/audit-clean/th04-port.exe --draw --routes normal6mb extra7rb
```

首次由原版按键引导或固定空输入得到完整按键计划，再关闭引导独立回放，要求输入、原始内存、完成标志和适用的出口记录逐字节一致。Windows 只读初始条件与输入，阻塞菜单模拟按下和释放射击。--draw 会执行绘制，不导出视频。

若原版两次采集不一致，脚本会停止，不跳过字节。本次 lunatic1mb 首对快照的 199 个不同字节位于 DGROUP +CD89 至 +CDB4，原因未定。保留两组共四份原始采集，第二组首次采集与第一组关闭引导的复采完全相同，按 verify_repeat 校验这两份。另两份也分别对照 Windows，已映射差异均为 0。

Windows 干净构建未见警告。th04-round2、128 项 Python 测试和 check_parity_runtime.py 通过，包含四段 DEMO 各 3,996 帧。项目内的自动化测试在 tools/test_extended_audit.py、tools/round2_runtime.cpp。本机打开 traces/r10-view/index.html 查看逐路线统计和六面逐帧对照。原始结果分布在 traces/r10-final、r10-more、r10-paired，最终复测在 r10-frozen、r10-final-exit、r10-freeze-picture。游戏资源和本地录像不随文档发布。
