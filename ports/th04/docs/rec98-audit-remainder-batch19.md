# TH04 Windows 移植 · Batch 19 后剩余项逐函数复核

- 日期：2026-12-12。移植对象：`touhou_eagler/th04-port` 修复副本，未切换至独立的原工作树。该副本没有可用的 Git HEAD；取样 SHA-256 前缀见末尾。原版参照：`touhou0405_ReC98/ReC98`，提交 `b6ba5b0`，`GAME=4`。
- 范围：修复账本上次留下的 #254–275 与 #297，共 23 条。按函数入口、修改的状态字段和原版调用顺序重新核对，不把旧 HTML 的行号当成当前行号。另跟查 Windows 输入适配层一条新问题，用 WIN-01 暂编号。已完成的是上述范围的静态复核，不是全仓重新扫描，也不代表所有平台适配或运行分支通过。
- 结论：21 条静态差异仍存在（#255、#256 有特定触发条件）；1 条已不成立（#266）；1 条仍部分对齐（#297）。不修改游戏源码，不改原账本的历史记录。

## 1. 视觉、判定与 HUD（#254–267）

| 编号 / 函数 | 当前判定与可验收现象 | 证据：移植 / ReC98 |
|---|---|---|
| #254 · CBossStageEx::DrawCel / StepGengetsu | 仍在。振幅 64 时，用错的是查表及右移位数，不只是初相。读取两份实表计算：角度 64 的横移原版 63、移植 64；相位模 16 为 0/4/8/12 时，每 16 行的坐标差异为 7/5/4/5 行。只证实几何差异，透明像素不计为必然可见。 | BossStageEx.cpp:529–545,681–713；OriginalMath.h:5–8 / th04_main.asm:10024–10060；libs/master.lib/super_wave_put.asm:80–94 与 sin7[data].asm |
| #255 · CBossStageEx::Step / StepMugetsu / AdvanceDamage | 条件性仍在。梦月阶段 0 首次更新若 Bomb 有效，移植先写 32、减到 31，再走保护判定；原版同样写减后在相位帧 0 再清零，图样 128 是普通受击。只证明给定入口状态会分叉；没有在正式 Extra 进场用自然输入实测。 | BossStageEx.cpp:71–87,122–132,269–278,656–670 / th04_main.asm:18059–18135 |
| #256 · CBossStageEx::AdvanceDamage / DrawBoss | 条件性仍在。一次命中对应一次绘制时，闪白交替一致；同一逻辑帧白闪后再次绘制，原版已清伤害，移植保留到下次 Step，仍可能白闪。不要按每次普通帧都错处置。 | BossStageEx.cpp:122–132,656–661,716–732 / th04_main.asm:7527–7578,10064–10126 |
| #257 · CBossStage4::Step / StepDefeat / DrawBackground / LoadBackdropIndexZero | 仍在。移植只给 Boss 背景槽 16 单独补索引 0，原版更改全局索引 0；BB 前半仍用地图，移植没有把同色变化应用到那部分地图和其他未补色层。地面边色用索引 1，不是这个问题。 | BossStage4.cpp:963–977,998–1010,1091–1147 / th04_main.asm:419–423,16566–16569,16805–16807,27280–27350,27839–27841 |
| #258 · CBossStage4::DrawBoss | 仍在。残影调用 RGB 乘色 (0,0,1)，把红绿分量抹去；原版用角色遮罩在底图上置蓝与高亮位，保留底图红绿位，例如底图索引 2 变 11。 | BossStage4.cpp:1052–1062 / th04_main.asm:9917–9933；libs/master.lib/super_put_1plane.asm:54–91 |
| #259 · CBossStage4::StepDefeat / DrawBoss | 仍在。中心击破图样 4–11 仍走普通绘制；原版该中心动画用 super_large_put 放大 2 倍。基类另画的外圈不会补齐中心尺度。 | BossStage4.cpp:950–968,1087；StageResource.cpp:483–489（放大入口可作对照） / th04_main.asm:4116–4163,9974–9993；libs/master.lib/super_large_put.asm:78–83,133–143 |
| #260 · CBossStage4::StepBits / DrawBoss | 仍在。致死命中同帧 bit.hit 为真，且 killAge=0；死亡支路画图样 4 时没传 hit，原版该槽即使转入击破动画，也会在通过裁剪时白闪一次。 | BossStage4.cpp:513–539,1081–1084 / th04_main.asm:4063–4091,15024–15043,15083–15099 |
| #261 · CBossStage4::DrawBoss / CStageResource::DrawLine | 仍在。移植将子像素浮点坐标交给 GL_LINES，原版先算术右移 4 位存整数端点。1023 子像素给出的局部 X 是 63.9375 对 63；不把坐标差异等同于每条线必然差一个像素。 | BossStage4.cpp:1069–1080；StageResource.cpp:817 起 / th04_main.asm:4007–4055,15128–15144 |
| #262 · CBossStage4::Step / StepDefeat / StepOrbs / StepBits | 仍在。进入大爆炸的那轮已保留 homing 坐标；附属物仍受内层 phase < BigExplosion 限制而少更新一次。原版在切相位当轮还分别调用阴阳玉/使魔更新，下一轮才走纯击破回调。附属物不再绘制，不等于可以少跑碰撞和得分。 | BossStage4.cpp:962–977,998,1025–1040 / th04_main.asm:16794–16826,27827–27859 |
| #263 · CBossStage4::Step / DrawStatistics | 仍在。带血超时，移植 DrawStatistics 从大爆炸当轮隐藏血条。原版当轮仍把血量写入文字显存；例如灵梦满长 9100、剩 900，收敛血条为 13 格。不要再改数值换算，应处理可见性/保存时点。 | BossStage4.cpp:1029–1040,1150–1162 / th04_main.asm:16783–16826,27800–27859；th04/main/hud/hp.cpp:10–26 |
| #264 · CBossStageEx::StartGengetsu / Step / CBoss::StepHPGauge | 仍在，但旧报告帧值过时。以梦月血量 3700 且已收敛为例，原版共享血条为 51，幻月首次更新变 52。移植换人清零，且换人同轮就跑新的单位格算法，更新后是 **1 格**，不是旧报告的 0 格；下一次更新为 2。 | BossStageEx.cpp:97–110,630–645,669–674；Boss.cpp:42–59 / th04_main.asm:18364–18369,29044–29050,29487–29489；th04/main/boss/boss.cpp:269–306；th04/main/hud/hp.cpp |
| #265 · CMidBossStage1::Step / DrawStatistics | 仍在。阶段 0 的前 287 次移植不推进也不画。原版走尾部 HUD，每帧加 1 格，第 128 次到满。当前移植第 288 次开盖后首次推进为 **1 格**，不是旧报告的 0 格。 | MidBossStage1.cpp:182–211,248–251；MidBoss.cpp:49–65 / th04_main.asm:10353–10357,10540–10541 |
| #266 · CMidBoss::StepHPGauge / DrawHPGaugeAndExtStrEnemy | **旧缺陷已不成立。** 先把原始 HP 转为 0–128 格，再以格数 /32 查五项颜色。对显示格数 0–128 及 HP 0–800 枚举，最大颜色下标 4。不是通过压低实际 HP 避免越界；无需再修。 | MidBoss.cpp:49–79 / th04/main/hud/hp.cpp:10–26；th04/main/hud/element_put.asm:28–52 |
| #267 · CMidBossStage4::StartEncounter / Step | 仍在。第一次带血离场并保持满条时，原版 5600 帧重新启动后沿用 128 格；移植 StartEncounter(true) 清零，首个更新是 **1 格**。第一次正常击破后条归零时不应假定有继承差异。 | MidBossStage4.cpp:32–44,186–203,224–241 / th04_main.asm:12426–12446；th04/main/midboss/midboss.cpp:5–25；th04/main/hud/hp.cpp |

## 2. Extra 共用弹模板（#268–275）

原版多次发射操作是在同一结构上覆写部分字段；追加环会写入组别 Ring、数量 32、蓝色方向弹、速度 112 和随机角。当前 CBossStageEx::Shoot 每次从空的 ENEMY_SHOOT_INFO 组一份完整参数，虽然敌弹系统已提供 SharedTemplate()，以下支路仍不会保留它。应区分「请求数」与「成功生成数」，弹池满、消弹、难度调速都会影响后者。

| 编号 / 函数 | 原版 → 当前移植；最小验收点 | 证据：移植 / ReC98 |
|---|---|---|
| #268 · GengetsuPattern，阶段 2 模式 1 | 轮次计数 19/21：追加环覆盖组别后，主模式继续写当轮速度、数量 5–8 和两个角度，却不重置组别；两组是环。移植仍重造两个间隔 8 的扇。验收第一组覆盖后的偶数全局帧，形状改回环，数量仍是当轮随机数。 | BossStageEx.cpp:379–388,547 / th04_main.asm:28218–28253,28992–29009 |
| #269 · GengetsuPattern，阶段 4 模式 0 蓄力 | 轮次 19/21 的局部 24/40/56/72：追加环覆写图样和数量后，只重写出生方式及分层速度。原版四层 32 发蓝环，速度 16/36/56/76；移植四次仍分别按每层 2/4/6/8 发红心扇。保留特殊固定速发射调用。 | BossStageEx.cpp:421–431 / th04_main.asm:28445–28486,28992–29009,29273–29290 |
| #270 · GengetsuPattern，同模式持续段 | 局部 80 原版会显式重建八发瞄准叠弹，这本身正确；之后每 4 局部帧只写出生方式。追加环首次再覆盖后，原版发 32 发方向蓝环（模板速度 112），移植仍发 8 发蓝球叠弹（32、间隔 10）。验收必须覆盖 80 前后两次配置边界。 | BossStageEx.cpp:432,547 / th04_main.asm:28487–28505,28992–29009,29281–29290 |
| #271 · GengetsuPattern，阶段 5 模式 0 | 轮次 19/21：追加环后，奇偶门控不变，但原版发两组各 32 的蓝环，沿用模板速度；移植仍是两组 5 发扇、速度 90。原版两次发射之间做 128−角，结束写回原始基角−8；保留这两个写入时点。 | BossStageEx.cpp:454–461,547 / th04_main.asm:28599–28621,28992–29009,29351–29367 |
| #272 · GengetsuPattern，阶段 5 模式 1 / TimeoutRings | 轮次 18/20，且落弹列和追加环在同一全局模 8 帧：原版追加环原点停在最右一列（固定 X=372 或随机 [366,378)，Y=0）；移植在列循环后恢复 Boss 身边原点。只改这一路模板原点的生命周期，不要改变列坐标和 RNG 次序。 | BossStageEx.cpp:369–372,475–480,665–666 / th04_main.asm:28732–28769,28992–29009,29351–29367 |
| #273 · MugetsuPattern，阶段 2 计数 32 模式 0 | 追加环后，原版主攻击仅恢复小弹出生类型和 Boss 原点，继续用共享数量 32、追加环的速度和随机角，再各自累积；移植继续用局部 8 发、m_speed/m_angle。验收首个覆盖后的主发射：32 发小弹，而非 32 发蓝方向弹。 | BossStageEx.cpp:225–233,264–266,290–304 / th04_main.asm:17655–17703,18034–18046,18106–18111,18232–18251 |
| #274 · MugetsuPattern，阶段 2 计数 34 模式 2 | 原版起招时只写一次瞄准角；持续逐帧重写两发、扇形、蓝色图样、速度和扇宽，**不**重写模板基角。追加环的随机基角随后生效。移植一直读 m_angle。验证时不要把“随机角偶然等于旧瞄准角”的帧当作反证。 | BossStageEx.cpp:239–249 / th04_main.asm:17740–17786,18034–18046 |
| #275 · MugetsuPattern，阶段 2 计数 35 模式 3 | 模式启动原版写 Single 和减速后转向；追加环覆写数量和组别。之后同一随机原点上，原版两次特殊发射请求各 32 发黄球，方向 0/128、转角 +64/−64；移植显式重置为每次 1 发 Single。验证两次速度抽数及原点抽数次序不变。 | BossStageEx.cpp:252–258 / th04_main.asm:17846–17896,18034–18046；th04/main/bullet/add.cpp:335–338,489–496,576–599 |

相邻路径也看了：幻月阶段 4 模式 1 已在 434–451 使用 SharedTemplate，不要用统一替换把已修的路径退回去。优先逐支路按原版写字段的顺序改，再做队列级轨迹对照；特别需要同时校验实际消耗的 RNG 值、发射请求、入池顺序和首几帧速度。

## 3. 排行返回标题（#297）

**仍是部分对齐。** CHighScoreScreen::Step（152–159）会先黑出并衰减 NAME；CTitleScreen::Initialize / Step（85–88、145–159）已有黑入、等松键、恢复音量再接 OP。剩余差异在 op::FadeNameMusic（Game/OP/ScreenSupport.h:34–38）用线性总音量逼近原版 KAJA_SONG_FADE(1)。原版 th04/hiscore/view.cpp:419–442 还记载 TH04 键盘重新感测会让等松键提前结束，移植按持续 held 等待。没有音频实测；不建议把该条重新登记成“整段转场缺失”。

## 4. Windows 路径增量发现（WIN-01）

**同一个动作的两枚实体键用同一个状态位，松开其一会取消仍按着的另一枚。** sdl_scancode_to_vk 将 Z/J、X/K、方向键/数字小键盘及 Enter/小键盘 Enter 映射到同一动作；SDL 事件循环直接把每次按下/松开传入 th05_key；web::SetKey 以 physical[key]=down 覆盖单个槽。只按一枚时没有问题。验收：按 Z，再按住 J，松开 Z；J 仍按住时 DIK_Z 应保持按下，等 J 也松开才释放。建议在 SDL 层保存各实体键的按下状态，动作取 OR，失焦时一并清空；不要去掉用户已经能用的别名。证据：desktop/desktop_host.cpp:120–148,929–953；portable/Game.cpp:102；portable/Platform.cpp:88–111。该问题属于 Windows 的输入适配，没有原版同名对应函数。本轮只核对事件状态路径，没有实机按键试验。

## 验证与处理顺序

1. 优先 #268–275：它们会改变弹幕的形状、数量、位置或速度，先对照发射请求，再看弹池；不靠 DEMO 全过证明晚阶段正确。
2. 然后 #255、#262、#264、#265、#267：检查首次更新、切换当轮、共享 HUD 边界。#266 从待处理队列剔除即可。视觉类和 NAME 衰减需在目标平台核对，不能以旧的 Windows 构建通过代替。
3. 本轮实际运行了正弦表及 HUD 边界的独立数值校验。没有重编 Windows/WebGL，也没有跑 DOSBox 画面、音频或全局回放。上轮 91 项工具测试和录放结果属于此前运行。

审计快照 SHA-256 前 12 位：账本 e00de06a8c86；BossStageEx 82d6da7c1984；BossStage4 f42aa97c670e；MidBoss 175048d44a89；MidBossStage1 9e9ec03702ae；MidBossStage4 f1b99ea25015；HighScoreScreen ede8bfb45987；TitleScreen 90df855b0387；desktop_host b5581173a6dc；Platform 558022569b14。
