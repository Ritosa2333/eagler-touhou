# ReC98 TH04 审计修复状态账本（与 GPT 审计清单同步）

> **修复更新**　二审重开的 16 项已修改。另 7 项已按可确认的调用路径处理，仍需区分逻辑验证和原机实测。下方“重开”和“待证”均为修改前的记录。
>
> **2026-12-12 二审**　下方 fixed 保留首轮修复历史。278 个唯一编号中，16 项重开，7 项待证，255 项在原检查点未见新偏差。参见[原清单二审汇总](th04-rec98-audit.html#round2)和[逐项证据表](rec98-audit-round2.md)。
>
> **重开**　#21、#84、#88、#108、#109、#154、#162、#182、#183、#219、#236、#238、#251、#294、#300、#301
>
> **待证**　#20、#36、#74、#158、#194、#213、#258

## 同步基线与工作区说明

- **对应完整审计清单**：[th04-rec98-audit.html](th04-rec98-audit.html)（Pass 1–52 **ReC98 原版反汇编 100% 逐函数终审已完成**：`th04_main.asm` 323/323、`th04_maine.asm` 25/25、`th04/` 与 `Tupfile.lua` 全部非 DOS 硬件单元全覆盖；主清单共 `#1–#303` 条记录 / 299 条活跃静态差异）
- **ReC98 参考基线**：`ReC98` 提交 `b6ba5b0`（`GAME=4` / TH04 构建路径）
- **当前工作区**：`th04-port`（Batch 0–24 全量收口完成：主清单 `#1–#303` 及全部独立编号专项 `EB/LAS/EN/FX/WIN/RPY/PRA` 均已清零）
- **最新全量验证（Batch 20–24 全量收口后）**：
  - `cmake --build build --target th04-port`：**0 错误 0 警告**
  - `tools/check_parity_runtime.py`：**全绿通过**（`live0..live6` + `practice1/4/Ex` 字节级一致；`DEMO1..DEMO4` 全部 `3996/3996 miss=0` 且非 demo TST4 物理/RNG 完全一致；demo 拒存与 trace 初始化后恢复一致）
  - `python -m unittest discover -s tools -p 'test_*.py'`：**91 / 91 全部通过**
  - 专项收口实测（10 / 10 通过）：`WIN-02`（结局/Extra 预览零存档污染）、`PRA-01`（CLI `--stage` 零练习解锁污染）、`WIN-03`（未执行截图与写盘失败均返回非零）、`WIN-04`（显式 `--assets` 优先于当前目录坏档）、`WIN-05`（不可写目标报错且不留 `.tmp`）、`WIN-09`（畸形/未知 CLI 参数启动前报错退出）、`RPY-01`（F4 实时辅助拒存 RPY）、`RPY-02`（`--warp` 调试跳关拒存 RPY）、`RPY-04`（零帧空录像拒存）、`#303`（Normal `EYE1.CDG` 与 Extra `EYE4.CDG` 差异实测）
  - **真机 DOSBox-X 无损 ZMBV AVI 实测（DEMO1–DEMO4）**：普通卷轴帧零回退、Stage 4 地毯光照 `1.93%/2.69%`、四关中 Boss 击破震动窗口与 Bomb 立绘/全屏硬件白闪全部通过验证

## Batch 18–19 · 2026-12-12

- 恢复登记 #276、277。四面魔理沙 Hard 切向叠弹同步覆盖数量，无使魔模式 4、7 的末角传给模式 11。
- #278–286、289 修正填边色、脚本文件名与子命令、死亡爆炸、Bomb 圆环、六面图形、地块图集与调色板来源。#286 仅静态核验，未编译 WebGL。
- #287 按 th04/main/boss/boss.cpp:248 写延迟亮度 60。th04/main/dialog/dialog.cpp:234–239 与 shared.cpp:168–173 在对白入口立即恢复 100，不持续压暗。
- #288、290 连续过关恢复模板角，按递增后的帧号在奖命前检查发挥值。#294 六面全灭进入 ES_BAD。#299 仅气合修正先判相等，种子取标题累计值。图表仍按 th04_maine.asm:951–995 在分母为零时显示零。
- #291–293、295–298 修改菜单按键、音效、排行与登记转场。桌面 th04_score.dat 可选追加 18 字节 TH4CLR1 星标块，旧 1500 字节文件仍可读，未改原版 GENSOU.SCR。#297 已接入退场和返回黑入，NAME 淡出仍为近似线性，保留 partial。
- 另见[战斗专项](rec98-audit-combat.md)和[叠弹速度](rec98-audit-enemy-bullets.md)，独立编号不计入 299 条。
- Windows 构建通过，工具测试 91 项通过。live0–6、practice1/4/Ex 录放一致，四组演示各 3996 帧且 miss=0。回放验证不等价于原版逐帧画面对照。未实测全部菜单、存档迁移、结局及关底分支。

## Batch 20–24 · 2026-12-12（全量收口清零：`open = 0`, `partial = 0`）

- **Batch 20 — Extra Boss 共用弹模板、波形表、炸弹保护、受击闪白与跨人血条（`#254–#256, #264, #268–#275`，12 项）**：
  - `BossStageEx.{h,cpp}`：接入 `libs/master.lib/sin7[data].asm` 精确 256 项 7 位表（`>>7`）修复幻月波形横移（`#254`）；梦月阶段 0 首帧在 `AdvanceDamage` 前清零 `m_bombGuard`（`#255`）；将受击闪白翻转与 `m_bHitThisFrame` 清除移入 `DrawBoss`（`#256`）；`StartGengetsu` 保留跨人共享血条 `m_lastDrawnHP`（`#264`）；全部梦月/幻月招式与 `TimeoutRings` 统一直接读写 `SharedTemplate()` 并区分 `spawn_type`/`patnum`，完整复现 `#268–#275` 8 路模板覆写与最右列落弹原点延续。
- **Batch 21 — 四面 Boss 与一/四面中 Boss 视觉、更新与血条（`#257–#263, #265, #267`，9 项）**：
  - `StageResource.{h,cpp}` & `BossStage4.cpp`：四面背景脉冲提交 `SetGlobalPalette0` 覆盖 BB 前半地图与对决背景（`#257`）；新增 `DrawStageObjectImagePlaneOR(..., 0x09)` 精确实现 PC-98 `super_put_1plane(PLANE_PUT | GC_BI)` 蓝+高亮位面置位（`#258`）；大爆炸中心击破图样改 2× `super_large_put`（`#259`）；使魔致死命中当帧传入 `bit.hit` 白闪（`#260`）；使魔连线端点算术右移 4 位取整像素（`#261`）；过渡进大爆炸当帧继续执行 `StepOrbs`/`StepBits`（`#262`）；超时大爆炸保留 TRAM 残余血条（`#263`）。
  - `MidBossStage1.cpp` & `MidBossStage4.cpp`：一面中 Boss 阶段 0 同步推进并绘制血条（`#265`）；四面 5600 帧二号中 Boss 重装保留首次逃逸残余血条（`#267`）。
- **Batch 22 — Pass 51–52 终审收尾项（`#297` 转 `fixed`、`#300–#303`，5 项）**：
  - `HighScoreScreen.cpp` & `TitleScreen.cpp`：高分榜浏览退出改用原生 `CPMDPlayer::FadeOut(1)`（`#297` 完结）；名字登记底层阴影同步渲染实时 `entry.name`（`#302`）。
  - `Stage.cpp`：续关／Game Over 揭幕（`sub_E461` 36 帧含开头 4 帧纯黑）与盖幕（`sub_E4D1` 前 3 帧空、`0x39..0x3F` + 末尾纯黑）精确对齐（`#300, #301`）。
  - `StageResource.cpp`：关卡开场 Eyecatch 按难度切换 `EYE0.CDG`–`EYE4.CDG`（`#303`）。
- **Batch 23 — Windows 宿主、输入、图形、持久化与 CLI（`WIN-01..WIN-09`，9 项）**：
  - `desktop_host.cpp`：追踪物理扫描码状态防止 Z/J 等双键互顶释放（`WIN-01`）；完整核算全部 `--capture` 执行与 `fclose` 退出码（`WIN-03`）；显式 `--assets` 优先于当前目录（`WIN-04`）；SDL 鼠标经 4:3 信箱视口映射至 `th05_mouse` 并在失焦松开（`WIN-06`）；F11 忽略重复并按 `SDL_SetWindowFullscreen` 实际状态同步（`WIN-07`）；严格异常安全 CLI 解析并拒绝未知/畸形参数（`WIN-09`）。
  - `GlobalVariableAndStatistics.{h,cpp}` & `portable/Platform.cpp` & `portable/Game.cpp` & `HighScoreScreen.cpp`：引入 `m_bDebugSession` 彻底隔离结局/关卡预览与存档/进度/成绩（`WIN-02, PRA-01`）；`SaveConfig`/`SaveHighScore`/`WritePrivateProfileStringA` 改为临时文件写完校验后原子替换并上报失败（`WIN-05`）。
  - `portable/Graphics.cpp` & `portable/Game.cpp` & `desktop_host.cpp`：逐一校验全部 30 个 OpenGL 入口并输出缺失符号名与着色器链接日志，弹窗按真实失败原因分类提示（`WIN-08`）。
- **Batch 24 — RPY 回放、练习与进度隔离（`RPY-01..RPY-06, PRA-01`，7 项）**：
  - `Practice.{h,cpp}` & `portable/Game.cpp` & `SchemeSwitcher.cpp`：区分可重放的自定义分段练习（`TPC5`）与不可重放的实时热键辅助（`LiveToolUsed()`），在 CLI/UI 层统一拒存含实时辅助或 `--warp` 调试跳关的录像（`RPY-01, RPY-02`）。
  - `Replay.{h,cpp}` & `Stage.cpp`：新增版本化可选块 `TCR4` v1 保存/恢复跨关确定性状态（LCG 活种子、模板角、射击计数、火花环偏移、追踪坐标、子机坐标、中 Boss 爆炸角与奖命/发挥进度），单关录像保持字节兼容（`RPY-03`）；零帧关卡不标可播、空录像拒存（`RPY-04`）；`SaveFile` 改为原子临时文件写入且 `SelectReplayScreen` 尊重返回值并保留现场（`RPY-05`）；`LoadFile` 统一校验元数据，`SelectReplayScreen` 与 `th05_replay_open` 经临时对象校验通过后再提交，`OpenStage` 失败安全退出（`RPY-06`）。

## 状态统计（主清单 `#1–#303` 与全部专项增量报告全部清零：`open = 0`）

| 状态 | 本轮收口 (`#1–#253`) | 全清单 (`#1–#303`) | 说明 |
|---|---:|---:|---|
| `fixed` | 229 | **278** | Batch 0–24 全部修复并验证（含 `#297` 转正；另含 24 条独立编号专项 `EB/LAS/EN/FX/WIN/RPY/PRA` 全部修复） |
| `partial` | 0 | **0** | 已全部清零 |
| `verified-already-equal` | 2 | 3 | 经 ReC98 反汇编复核一致/不再成立而关闭的编号（`#53, #160, #266`；另 `#9` 已在 Batch 2 修复且后由 GPT 撤回） |
| `by-design` | 17 | 17 | 现代桌面移植刻意保留的设计行为与旧 Windows 回放兼容分支（不回退） |
| `safe-ub` | 5 | 5 | 为避免原版除零/未初始化栈值/数组越界/EOF 越界读等未定义行为保留的安全防护（`#80, #161, #164, #209, #217`） |
| `open` | 0 | **0** | **全部清零！** |

---

## 批次变更日志（供 GPT 增量复核）

### Batch 0（2026-12-11）— 实机视觉差异收口（7 `fixed` + 2 `partial` + 10 `by-design` + 2 `safe-ub`）
- `fixed`：`#10, #34, #66, #121, #122, #130, #134`
- `partial`：`#56, #107`（已完成 Bomb `tone > 100` 全屏硬件 4 位白闪与 TRAM 透底掩码；尚差非 Bomb 淡变）
- 额外修复：魔理沙/灵梦 Bomb 立绘 `BB0/BB1.CDG` 在 `Palettes[14]` 改为粉色 `(240,176,192)` 后重新解码并套用 PC-98 4→6→8-bit DAC 扩展。

### Batch 1（2026-12-11）— 一面 Boss Orange 全量对齐（+18 `fixed` → 累计 25）
- `fixed`：`#1, #2, #3, #24, #25, #26, #48, #49, #50, #141, #142, #143, #144, #145, #146, #147, #148, #149`
- 涉及文件：`Game/Stage/Boss/BossStage1.h`, `Game/Stage/Boss/BossStage1.cpp`
- ReC98 依据：`th04_main.asm:19733-20650`（`@orange_update`, `orange_195E4..1998B`）与 `th04/main/boss/boss.cpp:90-111`。

### Batch 2（2026-12-11）— TH04 粗激光几何、碰撞、生命周期与绘制层次（+11 `fixed` → 累计 36）
- `fixed`：`#5, #6, #7, #8, #9, #157, #169, #170, #171, #172, #173`
- 涉及文件：`Game/Stage/Laser/Laser.{h,cpp}`, `Game/Stage/Stage.cpp`, `Game/Stage/Boss/Boss.h`, `Game/Stage/Boss/BossStage5.cpp`, `Game/Stage/Boss/BossStageEx.{h,cpp}`
- ReC98 依据：`th04_main.asm:3131-3296, 3964-3968, 10140-10184, 13446-13591, 14675-14708`。

### Batch 3（2026-12-11）— 敌弹、自机/Bomb、道具、计分浮字、HUD 与特效（+21 `fixed`, +1 `safe-ub` → 累计 57）
- `fixed`：`#11, #12, #13, #14, #15, #16, #29, #30, #32, #33, #42, #43, #44, #45, #47, #75, #76, #77, #91, #92, #93`
- `safe-ub`：`#80`（`shots_add.asm` 池尾占用计数越界读取保护）
- 涉及文件：`EnemyBullet.{h,cpp}`, `Chara.{h,cpp}`, `CharaBullet.{h,cpp}`, `Item.{h,cpp}`, `PopupNumber.{h,cpp}`, `StageResource.{h,cpp}`, `TextOverlay.cpp`, `Boss.cpp`, `MidBoss.cpp`, `SparkEffect.cpp`, `GatherEffect.{h,cpp}`
- ReC98 依据：`bullet/{add,update}.cpp`, `th04_main.asm:6485-6598, 7322-7399, 9729-9802, 25280-25485`, `pointnum/{add,inv_upd,render}.asm`, `pointnum.bmp`, `hud/{hp,overlay}.cpp`, `item/{miss_add,splash_u,splashes_render}`, `sparks.asm`, `gather.cpp`。

### Batch 4A（2026-12-11）— 共用 Boss 大小爆炸、双 VSync 节拍与二/三/四/五/六/Ex Boss（+30 `fixed`，含 `#152/#159` 转正 → 累计 87）
- `fixed`：`#4, #31, #37, #52, #55, #60, #61, #62, #63, #64, #65, #88, #89, #94, #95, #96, #97, #98, #99, #100, #131, #132, #133, #136, #138, #139, #152, #153, #158, #159`
- 涉及文件：`OriginalFeatures.{h,cpp}`, `Boss.{h,cpp}`, `BossStage1.cpp`, `BossStage2.cpp`, `BossStage3.{h,cpp}`, `BossStage4.{h,cpp}`, `BossStage5.cpp`, `BossStage6.{h,cpp}`, `BossStageEx.{h,cpp}`
- ReC98 依据：`boss/{boss,explode}.cpp`, `slowdown.cpp`, `playfld.hpp`, `th04_main.asm:7780-8453, 9059-9621, 10024-10059, 15083-16258, 18783-18805, 20815-24014, 26583-27197`。

### Batch 4B（2026-12-11）— 排行榜/九位数导入、Extra 解锁、配置导入、前台输入优先级与中 Boss（+13 `fixed` → 累计 100）
- `fixed`：`#18, #22, #38, #39, #41, #110, #111, #116, #118, #119, #124, #126, #129`
- 涉及文件：`GlobalVariableAndStatistics.cpp`, `TitleScreen.cpp`, `SelectCharaScreen.cpp`, `HighScoreScreen.cpp`, `MidBossStage1.cpp`, `MidBossStage3.cpp`, `MidBossStage4.cpp`
- ReC98 依据：`formats/{cfg,scoredat/recreate}.cpp`, `hiscore/view.cpp`, `op/m_main.cpp`, `m_char.cpp`, `th04_maine.asm:2541-2694`, `th04_main.asm:10450-10732`, `midboss/m4.cpp`。

### Batch 5（2026-12-11）— 杂兵脚本虚拟机与敌弹池（+11 `fixed`, +1 `verified-already-equal` → 累计 111）
- `fixed`：`#27, #28, #81, #82, #104, #162, #163, #165, #166, #167, #168`
- `verified-already-equal`：`#160`（经 ReC98 `b6ba5b0` `th04/main/bullet/add.cpp:370-376` 核验 `BG_RANDOM_CONSTRAINED_ANGLE_AIMED` 无 `GAME==5` 保护，原版即按 `nWay` 结束）
- 涉及文件：`Enemy.{h,cpp}`, `EnemyBullet.{h,cpp}`, `StageResource.cpp`, `Background.{h,cpp}`

### Batch 6（2026-12-11）— Boss/中 Boss 共用弹模板、全局调色板索引 0、卷轴地块环与六面细节（+17 `fixed` → 累计 128）
- `fixed`：`#46, #51, #54, #67, #68, #123, #125, #127, #128, #135, #137, #140, #150, #151, #154, #155, #156`
- 涉及文件：`2DImage.{h,cpp}`, `StageResource.{h,cpp}`, `GlobalVariableAndStatistics.{h,cpp}`, `EnemyBullet.{h,cpp}`, `Background.{h,cpp}`, `Stage.cpp`, `MidBoss.cpp`, `MidBossStage4.{h,cpp}`, `BossStage1.cpp`, `BossStage2.{h,cpp}`, `BossStage3.cpp`, `BossStage5.cpp`, `BossStage6.{h,cpp}`, `BossStageEx.{h,cpp}`

### Batch 7（2026-12-11）— 资源加载器 BFT / MAP / CD2 对齐（+5 `fixed` → 累计 133）
- `fixed`：`#101, #102, #105, #108, #109`
- 涉及文件：`StageResource.{h,cpp}`, `Background.{h,cpp}`, `CD2CDGFile.cpp`

### Batch 8（2026-12-11）— 对话系统、结算闪烁、续关入榜、标题/启动与音乐室（+13 `fixed` → 累计 146）
- `fixed`：`#17, #19, #20, #21, #40, #74, #78, #79, #83, #84, #85, #87, #112`
- 涉及文件：`Dialogue.{h,cpp}`, `StageResource.cpp`, `Stage.cpp`, `Summary.cpp`, `MusicRoom.{h,cpp}`, `GlobalVariableAndStatistics.{h,cpp}`, `Platform.cpp`, `TitleScreen.cpp`, `Opening.cpp`

### Batch 9（2026-12-11）— 结局剧本、Staff Roll 与全局 4 位硬件 PaletteTone（+12 `fixed`，含 `#56/#107` 转正 → 累计 158，Pass 1–16 清零）
- `fixed`：`#35, #36, #56, #57, #58, #59, #69, #70, #71, #72, #73, #107`
- 涉及文件：`Ending.{h,cpp}`, `CommonFunctionGraphic.{h,cpp}`, `MPNFile.cpp`, `StageResource.cpp`, `Stage.cpp`, `desktop_host.{hpp,cpp}`, `Platform.cpp`, `Audio.hpp`

### Batch 10（2026-12-11）— DAT 归档加载/查找/生命周期与音频查找（+6 `fixed` → 累计 164）
- `fixed`：`#174, #175, #176, #177, #178, #179`
- 涉及文件：`th5DatFile.{h,cpp}`, `CommonFunctionMusicSE.cpp`, `portable/Game.cpp`
- ReC98 依据：`pfopen.asm`, `pf_str_ieq.asm`, `pfint21.asm`, `pfread.asm`, `th04/op/m_main.cpp:572`, `th04/snd/load.cpp:38-53`。

### Batch 11（2026-12-11）— 共享模板/特殊弹、跨关状态延续、奖分/浮字/自机弹对齐与评价 PRNG（+13 `fixed` → 累计 177）
- `fixed`：`#195, #196, #197, #200, #201, #202, #203, #204, #205, #206, #207, #208, #214`
- 涉及文件：`BossStageEx.cpp`, `EnemyBullet.cpp`, `OriginalFeatures.{h,cpp}`, `Boss.cpp`, `PopupNumber.cpp`, `Chara.h`, `BossStage6.cpp`, `CharaBullet.cpp`, `Stage.cpp`
- ReC98 依据：`th04_main.asm:320-381, 6654-7487, 8946-9321, 28542-29286`, `bullet/update.cpp`, `midboss/defeat.cpp`, `pointnum/render.asm`, `th04_maine.asm:1097-1223`。

### Batch 12（2026-12-11）— 标题/设置/选人/音乐室、续关流程与自动演示全链路（+15 `fixed` → 累计 192）
- `fixed`：`#180, #181, #182, #183, #184, #185, #186, #187, #188, #189, #190, #191, #192, #193, #194`
- 涉及文件：`TitleScreen.cpp`, `SelectCharaScreen.{h,cpp}`, `MusicRoom.{h,cpp}`, `OriginalFeatures.{h,cpp}`, `TextOverlay.{h,cpp}`, `Dialogue.cpp`, `Stage.{h,cpp}`
- ReC98 依据：`th04/op/m_main.cpp`, `th04/m_char.cpp`, `th02/op/m_music.cpp`, `th04_main.asm:320-383, 3517-3695`, `demo.cpp`, `overlay.cpp`, `dialog/shared.cpp`。

### Batch 13（2026-12-11）— 结局脚本、Staff Roll 懒加载与关卡→MAINE 黑出转场（+6 `fixed`, +1 `safe-ub` → 累计 198）
- `fixed`：`#198, #199, #210, #211, #212, #213`
- `safe-ub`：`#209`（`_ED010.TXT` 末尾半条命令 `\` 越过 EOF 读未初始化内存的边界保护）
- 涉及文件：`Ending.{h,cpp}`, `Boss.cpp`, `BossStageEx.cpp`, `Stage.cpp`
- ReC98 依据：`cutscene.cpp:158-215, 655-728, 913-1037`, `th04_maine.asm:710-770`, `boss.cpp:261-346`, `th04_main.asm:1012-1068`, `palette_black_{in,out}.asm`。

### Batch 14（2026-12-11）— Pass 24–32：掉落顺序、分数步进/结局分/Dream 缓存、小键盘斜向、残余血条与 Staff 散开（+13 `fixed`, +1 `safe-ub`, +4 `by-design` → 累计 211）
- `fixed`：`#215, #216, #218, #219, #223, #224, #225, #226, #227, #228, #229, #231, #232`（并顺带修复二/三/四/五/六面 Boss 血条 0..128 单位缩放）
- `safe-ub`：`#217`（Easy 最低发挥值 0 发瞄准环原版除零异常保护）
- `by-design`：`#220, #221, #222, #230`（旧 Windows `.rpy` 回放修订 0–2 兼容分支）
- 涉及文件：`Boss.cpp`, `BossStage2.cpp`, `BossStage4.cpp`, `MidBossStage4.cpp`, `Chara.cpp`, `Summary.cpp`, `TextOverlay.{h,cpp}`, `Stage.{h,cpp}`, `Ending.{h,cpp}`
- ReC98 依据：`boss.cpp:163-169`, `inputvar.h:9-27`, `player/move.cpp:19-39`, `th04_main.asm:319-476, 3679-3747, 4305, 12344-12446, 19613-19701`, `scoreupd.asm:150-295`, `cutscene.cpp:486-668`, `delaymea.cpp`, `th04_maine.asm:339-443`, `cdg_p_pl.asm:36-89`。

### Batch 15（2026-12-11）— 结局评价输入与统计、音效翻页后提交、Extra 音乐与预爆追踪坐标（+8 `fixed` → 累计 219）
- `fixed`：`#233, #234, #235, #236, #237, #238, #245, #246`
- 涉及文件：`OriginalScenes.cpp`, `OriginalFeatures.cpp`, `Game/Game.cpp`, `Scheme.h`, `portable/Game.cpp`, `desktop_host.cpp`, `Stage.{h,cpp}`, `Enemy.cpp`, `BossStage4.cpp`, `BossStageEx.cpp`

### Batch 16（2026-12-11）— 敌弹渲染顺序、反向云弹、小弹绘制队列与奖励清弹云态（+4 `fixed` → 累计 223）
- `fixed`：`#239, #240, #241, #242`
- 涉及文件：`EnemyBullet.{h,cpp}`

### Batch 17（2026-12-11）— 结局快进/PI 释放/松键时序、标题与成绩档 RNG 及旧回放定性（+6 `fixed`, +3 `by-design` → 累计 229，`#1–#253` 全量清零！）
- `fixed`：`#247, #248, #249, #250, #251, #252`
- `by-design`：`#243, #244, #253`（旧 Windows `.rpy` 回放战斗修订 0–1 兼容分支）
- 涉及文件：`Ending.{h,cpp}`, `GlobalVariableAndStatistics.{h,cpp}`, `TitleScreen.cpp`, `Stage.cpp`

---

## 已处理与定性条目明细（`fixed` / `partial` / `verified-already-equal` / `by-design` / `safe-ub`）

| 编号 | 状态 | 批次 | 模块与现象 | 涉及文件 | ReC98 首要依据 | 处理说明与验证 |
|---:|---|---|---|---|---|---|
| #1 | `fixed` | Batch 1 | Boss · **Orange 第三阶段移动** | `Game/Stage/Boss/BossStage1.{h,cpp}` | `th04_main.asm:20019` | 已按 th04_main.asm:20019-20070 改为相对中心选 ±16 横速、查表累加纵速并在 48..96 改向、越界 32/352 反转不钳位 |
| #2 | `fixed` | Batch 1 | Boss · **Orange 第三阶段超时** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20442` | 已按 th04_main.asm:20440-20454 实现 mode 0 >128 帧清零再切 mode 1 并从 0 计 1500 帧超时 |
| #3 | `fixed` | Batch 1 | Boss · **Orange 第三阶段随机数调用** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20101` | 已按 th04_main.asm:20101-20132 左右各取一次弹型与角度、仅左侧调参一次后右侧沿用 |
| #4 | `fixed` | Batch 4A | 敌弹 · **六面幽香重力弹的生成状态** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:21755` | 已按 th04_main.asm:21755 将六面幽香重力弹改为 sf%8==0 走 BST_PELLET、sf%8==4 走普通 BST_BULLET16（无云状起手） |
| #5 | `fixed` | Batch 2 | 激光 · **粗激光预告线** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3162` | 已按 th04_main.asm:3154-3164 将粗激光预告线改为白色（调色板 15）1 像素竖线 |
| #6 | `fixed` | Batch 2 | 激光 · **粗激光圆头中心** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3172` | 已按 th04_main.asm:3172-3176 将粗激光圆头中心设为 (origY>>4) + radiusCur |
| #7 | `fixed` | Batch 2 | 激光 · **粗激光填色半径** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3183` | 已按 th04_main.asm:3183-3282 实现 d=min(r/4,16)、halfD=d/2 三层整数嵌套圆与矩形（白芯 r-d） |
| #8 | `fixed` | Batch 2 | 激光 · **粗激光碰撞与收尾** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:13515` | 已按 th04_main.asm:13501-13578 先更新状态/半径再以新值判定碰撞，收缩 <=1 释放 |
| #9 | `fixed` | Batch 2 | 激光 · **粗激光槽位分配（普通流程复核通过）** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:13446–13477` | 已按 th04_main.asm:13446-13477 改为从槽 0 扫描首个空槽分配，池满直接返回不播 SE 5 |
| #10 | `fixed` | Batch 0 | 中Boss／场地 · **二面和四面中Boss击破震动** | `PlayfieldShake.{h,cpp}, Stage.{h,cpp}, MidBossStage2/4.cpp` | `th04_main.asm:11797` | 已按 th04_main.asm:403,11797,12379 与 playfld.cpp:58-92 补齐 12 帧 ±2px 震动；DEMO1/DEMO4 实机 AVI 验证通过 |
| #11 | `fixed` | Batch 3 | 道具／特效 · **道具溅射槽位分配** | `Game/Stage/Item/Item.{h,cpp}` | `th04/main/item/splash_u.cpp:23` | 已按 splash_u.cpp:22-40 改为循环游标 m_splashLastId 先递增、目标槽忙则跳过 |
| #12 | `fixed` | Batch 3 | 道具／特效 · **道具溅射点的坐标** | `Game/Stage/Item/Item.cpp` | `th04/main/item/splashes_render.asm:24` | 已按 splashes_render.asm:23-47 改用整数三角表 vector2_at + 边界剔除 + 算术右移取整坐标 |
| #13 | `fixed` | Batch 3 | 计分浮字 · **记录容量及淘汰规则** | `Game/Stage/PopupNumber/PopupNumber.{h,cpp}` | `th04/main/pointnum/pointnum[bss].asm:12` | 已按 pointnum/add.asm:8-27 改为 200 白 + 200 黄独立双环形槽并支持游标覆盖 |
| #14 | `fixed` | Batch 3 | 计分浮字 · **Bomb 倍分标记** | `StageResource.{h,cpp}, PopupNumber.{h,cpp}, Chara.cpp` | `th04_main.asm:25462` | 已按 pointnum.bmp 与 render.asm:87-94 补齐 8×8 '×'/'2' 粒子位图并在 Bomb 吸道具浮字后追加 ×2 |
| #15 | `fixed` | Batch 3 | 计分浮字 · **到期和上边界** | `Game/Stage/PopupNumber/PopupNumber.cpp` | `th04/main/pointnum/inv_upd.asm:73` | 已按 pointnum/inv_upd.asm:72-85 补齐 y <= -4px 上界移除且 Draw 跳过 flag!=1 对象 |
| #16 | `fixed` | Batch 3 | HUD · **通知浮字显示时间** | `Game/Stage/TextOverlay/TextOverlay.cpp` | `th04/main/hud/overlay.cpp:409` | 已按 overlay.cpp:409-520 将通知持续时长对齐 128 帧即时擦除，新通知始终覆盖待切换 ID 并在 64 帧后仅切不同项 |
| #17 | `fixed` | Batch 8 | 对话 · **对话脚本震动的作用范围** | `Dialogue.{h,cpp}, Stage.cpp` | `th04/main/dialog/dialog.cpp:64` | 已按 th04/main/dialog/dialog.cpp:64 将对话 \g 震动统一交由 CStage::Draw 对整块图形平面执行垂直偏移（含背景与角色） |
| #18 | `fixed` | Batch 4B | 选人 · **方向、确认和取消的同帧优先级** | `Game/SelectCharaScreen/SelectCharaScreen.cpp` | `th04/m_char.cpp:490` | 已按 th04/m_char.cpp:490,535 改为先独立处理方向、再处理确认并早退、最后处理取消 |
| #19 | `fixed` | Batch 8 | 音乐室 · **再次进入时的粒子状态** | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th04/op_music.cpp:1` | 已按 th02/op/m_music.cpp:383 持久化音乐室多边形粒子位置/速度/角度状态，重进保留上次画面 |
| #20 | `fixed` | Batch 8 | 音乐室 · **粒子随机数** | `Game/MusicRoom/MusicRoom.cpp` | `th02/op/m_music.cpp:362` | 已按 libs/master.lib/random.asm:47 音乐室粒子 PRNG 切换为 master.lib 15 位 LCG (0x015A4E35, +1) |
| #21 | `fixed` | Batch 8 | 音乐室 · **换曲后的曲评渐入** | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th02/op/m_music.cpp:555` | 已按 th02/op/m_music.cpp:555,615 初次进入直接显示曲评，换曲触发 4 阶段（8 帧）曲评渐入 |
| #22 | `fixed` | Batch 4B | 排行榜 · **九位数分数导入** | `Game/GlobalVariableAndStatistics.cpp` | `th04/hiscore/view.cpp:160` | 已按 th04/hiscore/view.cpp:160 解码 GENSOU.SCR 最高位 >= 0xAA（含 1 亿分以上）并使用 64 位累加 |
| #23 | `by-design` | Batch 0 | 音效 · **Windows 蜂鸣器模式走 FM 音效** | `portable/Platform.cpp, desktop/pmd_synth.cpp` | `th04/snd_se.cpp:1` | Windows 端无独立 PC-98 8253 蜂鸣器合成器，当前统一走 PMD FM 音效；如需蜂鸣器合成器另行立项 |
| #24 | `fixed` | Batch 1 | 一面 Boss · **出场后的三圈弹幕初始角度** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20339` | 已按 th04_main.asm:20339-20362 改为基准角 0 调参一次后连发 64/48/32 三圈 |
| #25 | `fixed` | Batch 1 | 一面 Boss · **第二阶段移动速度与落点精度** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19744` | 已按 th04_main.asm:19744-19771 第 16 帧从子像素范围抽目标并有符号整除 64 沿固定速度移动到第 69 帧 |
| #26 | `fixed` | Batch 1 | 一面 Boss · **第二阶段初次选招与重复选招** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20333` | 已按 th04_main.asm:20333,20379 进 Phase2 时置 mode=0，由下次更新循环重抽直至不同于 m_lastMode |
| #27 | `fixed` | Batch 5 | 杂兵脚本 · **0x23 写入发射点时的上一帧坐标** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12861` | 已按 th04_main.asm:13031-13044 操作码 0x23 写坐标前先复制至 prev |
| #28 | `fixed` | Batch 5 | 杂兵脚本 · **0x2C 自动射击间隔下限** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12927` | 已按 th04_main.asm:13224-13241 操作码 0x2C 仅在参数 >16 时钳位至 <16 |
| #29 | `fixed` | Batch 3 | 自机与自机弹 · **中弹时魔理沙 A 型激光收束** | `CharaBullet.{h,cpp}, Chara.cpp` | `th04_main.asm:7396` | 已按 th04_main.asm:7396-7399 中弹时将魔理沙 A 激光剩余时长钳位至 LASER_COOLDOWN+1（33） |
| #30 | `fixed` | Batch 3 | 自机与自机弹 · **最后一命的 Miss 闪屏** | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:7322` | 已按 th04_main.asm:7322-7338 仅在剩余命数 > 1（或无限命练习）时执行 Miss 闪屏 |
| #31 | `fixed` | Batch 4A | 自机与自机弹 · **被 Boss 附属物吸收的子弹缺少命中分** | `BossStage3.cpp, BossStage4.cpp` | `th04_main.asm:23319` | 已按 th04_main.asm:23319,26583,15083,7235 为 Elly 镰刀、四面灵梦球体、四面魔理沙使魔命中补齐伤害计分 |
| #32 | `fixed` | Batch 3 | Bomb 与圆环 · **自机 Bomb 的圆环和 Boss 特效不共享池** | `Chara.{h,cpp}, Circle.{h,cpp}` | `th04_main.asm:6485` | 已按 th04_main.asm:6485,6598 与 circle.cpp 移除自机独立 Bomb 圆环池，统一走共用 16 槽 CCircle 与共用颜色 |
| #33 | `fixed` | Batch 3 | HUD · **原生中 Boss 与 Boss 血条换算** | `Boss.cpp, MidBoss.cpp` | `th04/main/hud/hp.cpp:10` | 已按 hud/hp.cpp:10-26 改为先将 HP 换算为 0..128 格（未满 +1）再逐帧最多 +1 格 |
| #34 | `fixed` | Batch 0 | 背景 · **四面地毯的光照写入范围** | `Game/Stage/Background/Background.{h,cpp}` | `th04/main/stage/stages.cpp:145` | 已按 stages.cpp:123-226 与 redraw.asm 实现 25×24 地块环、50×24 半块脏标记、双页扫描线历史与同帧显示采样；DEMO1 f1663..1728 均值 1.93%/峰值 2.69% |
| #35 | `fixed` | Batch 9 | 结局脚本 · **定时等待前的文字框转场耗时** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:486` | 已按 th03/cutscene/cutscene.cpp:486-494,657-658 非快进下 \w/\wk 即使无新增文字也完整执行 4 次文字框遮罩转场 |
| #36 | `fixed` | Batch 9 | 结局脚本 · **音乐淡出命令的实现** | `Ending.cpp, desktop_host.{hpp,cpp}, Platform.cpp, Audio.hpp` | `th03/cutscene/cutscene.cpp:724` | 已按 cutscene.cpp:734-737 取消 8 位截断（仅 1..255 有效）并经 CPMDPlayer::FadeOut 直接驱动 PmdSynth 原生淡出 |
| #37 | `fixed` | Batch 4A | 二面 Boss · **双侧射线的槽位和弹幕生成次序** | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:18805` | 已按 th04_main.asm:18805 将 Kurumi 普通双侧射线第 64 帧改为先右后左分配 |
| #38 | `fixed` | Batch 4B | 一面中 Boss · **致死一击的音效请求** | `Game/Stage/MidBoss/MidBossStage1.cpp` | `th04_main.asm:10503` | 已按 th04_main.asm:10503-10522 一面中 Boss 仅在扣血后仍存活时请求受击音 4 |
| #39 | `fixed` | Batch 4B | 标题／设置 · **同帧移动和确认** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:367` | 已按 th04/op/m_main.cpp:367,464 主菜单与设置菜单均先处理上下移动再处理同帧确认/取消 |
| #40 | `fixed` | Batch 8 | 标题／设置 · **SE 关闭立即生效** | `GlobalVariableAndStatistics.{h,cpp}, TitleScreen.cpp, portable/Platform.cpp` | `th04/op/m_main.cpp:504` | 已按 th04/op/m_main.cpp:504,544 区分配置 m_seMode 与现行 m_activeSeMode，设置页切换 SE 不立即重载运行态 SE，切 BGM/重置/开局时同步 |
| #41 | `fixed` | Batch 4B | 成绩登记 · **同帧方向键与输入字符** | `Game/HighScoreScreen/HighScoreScreen.cpp` | `th04_maine.asm:2541` | 已按 th04_maine.asm:2541-2596 排行名字登记改为四方向独立判定（对向抵消）后再判确认 |
| #42 | `fixed` | Batch 3 | 道具 · **Miss 掉落池满时仍消耗随机数** | `Item.{h,cpp}, Chara.cpp` | `th04/main/item/miss_add.asm:41` | 已按 item/miss_add.asm:41-103 改为先扫描空槽再按空槽逐件抽取 Miss 掉落类型随机数 |
| #43 | `fixed` | Batch 3 | 道具／HUD · **Dream 拾取浮字使用黄字** | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:25280` | 已按 th04_main.asm:25280,25366,25475 将 Dream 拾取浮字恢复为白色（移除 popupNumberColor=1） |
| #44 | `fixed` | Batch 3 | 道具／HUD · **单关点道具数超过 255** | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:25359` | 已按 th04_main.asm:25359 将单关点道具计数 m_curNPointItem 改为 8 位回绕 (& 0xff) |
| #45 | `fixed` | Batch 3 | 敌弹 · **随机速度弹的减速终值** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/add.cpp:363` | 已按 bullet/add.cpp:496-505 随机速度组用随机速度算初始向量，并将模板基本速度写入 origSpeed/curSpeed |
| #46 | `fixed` | Batch 6 | Extra 幻月 · **第四阶段心形弹使用了 TH05 精确直线运动** | `Game/Stage/Boss/BossStageEx.{h,cpp}` | `th04_main.asm:28446` | 已按 th04_main.asm:28446,28467 幻月第四阶段心形弹改为 BSM_NONE (motion=0) + 特殊发射 |
| #47 | `fixed` | Batch 3 | 敌弹 · **旧特殊弹是否沿用后来写入的转向上限** | `Game/Stage/EnemyBullet/EnemyBullet.{h,cpp}` | `th04/main/bullet/update.cpp:61` | 已按 bullet/update.cpp:61-89 改为读取全局 m_globalSpecialTurnsMax（对应 bullet_special.turns_max） |
| #48 | `fixed` | Batch 1 | 一面 Boss Orange · **第四阶段回中、蓄力与开火时机** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20487` | 已按 th04_main.asm:20487-20534 实现 ±24/±12 边界速度回中、96 帧聚气、112 帧缩圈、>128 帧切攻击 |
| #49 | `fixed` | Batch 1 | 一面 Boss Orange · **第四阶段小弹的起始角与难度弹量** | `Game/Stage/Boss/BossStage1.{h,cpp}` | `th04_main.asm:20055` | 已按 th04_main.asm:20055,20177-20188 继承 Phase3 末角、每轮先减 7 再对 BG_SINGLE 调参后定速发射 |
| #50 | `fixed` | Batch 1 | 一面 Boss Orange · **第四阶段追加大弹的出射角** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20214` | 已按 th04_main.asm:20214-20242 从第 4 路角度取 (-ang - 0x20) 即 32-a 与其反向 +0x80 |
| #51 | `fixed` | Batch 6 | 六面 Boss 幽香 · **追踪十字的出界与击破动画状态** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:20796` | 已按 th04_main.asm:20796-20806,8113-8123 追踪十字移动后即判越界释放（同帧仍完成碰撞/伤害），击破动画计数移至 DrawBoss 推进 |
| #52 | `fixed` | Batch 4A | 六面 Boss 幽香 · **追踪十字和分身的伤害分遗漏** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:20854` | 已按 th04_main.asm:20854,22516,7235 为六面追踪十字与分身命中补齐伤害计分 |
| #53 | `verified-already-equal` | Pass 11 | 四面中 Boss · **模式 0 连射音效复核通过** | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04_main.asm:11894` | GPT 第 11 轮已复核通过并从活跃差异扣除 |
| #54 | `fixed` | Batch 6 | 六面 Boss 背景 · **入场棋盘首次出现的格线位置** | `Game/Stage/Boss/BossStage6.{h,cpp}` | `th04_main.asm:9590` | 已按 th04_main.asm:29860 与 checkerb.cpp 将棋盘初值偏移由 -4 改为 0，首帧顶行满高 32px、底行半高 16px，绘制后再滚动 |
| #55 | `fixed` | Batch 4A | 六面 Boss 背景 · **入场切攻击这一帧的背景图形** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:9580` | 已按 th04_main.asm:9599-9621 入场遮罩分支绘制后立即返回，且飞出图形与背景图改用 m_backgroundPhase |
| #56 | `fixed` | Batch 9 | 关卡与结局调色板 · **PaletteTone 的颜色换算** | `CommonFunctionGraphic.{h,cpp}, Stage.cpp, StageResource.{h,cpp}, Ending.cpp` | `libs/master.lib/palette_show.asm:55` | 已按 palette_show.asm:55-115 实现通用 4 位硬件阶梯 ApplyHardwarePaletteTone（tone<100 与 tone>100 均取高四位整数运算并经 PC-98 DAC 扩展），全量接入 Bomb、普通关卡 PlayAreaFade 与 Ending/前台 ScreenFade |
| #57 | `fixed` | Batch 9 | 结局解释器 · **\vp 的显示页语义** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:705` | 已按 cutscene.cpp:705-713 实现 \vp 双显存显示页（0/1）切换，支持切回第 0 页隐藏未揭示的第 1 页文本 |
| #58 | `fixed` | Batch 9 | 结局解释器 · **\@ 后恢复文字框底图的行为** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:619` | 已按 cutscene.cpp:619,796-802 独立保留 m_boxBgSnapshot，\@ 后再次清框时恢复文字框底图快照 |
| #59 | `fixed` | Batch 9 | 结局解释器 · **\g 震屏的边缘回绕** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:745` | 已按 cutscene.cpp:745 与 script.hpp:145-157 为 \g 震屏实现 400 行显存上下边缘 ±4px 回绕滚动 |
| #60 | `fixed` | Batch 4A | 四面灵梦 · **第八阶段对向蓝球变成普通减速弹** | `Game/Stage/Boss/BossStage4.{h,cpp}` | `th04_main.asm:27147` | 已按 th04_main.asm:27147-27197 四面灵梦第八阶段对向蓝球改走 BSM_NONE 特殊发射器 |
| #61 | `fixed` | Batch 4A | 四面魔理沙 · **无使魔时模式 4 的红球漏难度调参** | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:15893` | 已按 th04_main.asm:15893-15945 四面魔理沙模式 4 无使魔改为单次调参 BG_SINGLE_AIMED + 32 次 BSM_NONE 特殊发射 |
| #62 | `fixed` | Batch 4A | 四面魔理沙 · **模式 6 从两壁与顶部发出的星弹会额外减速** | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:16196` | 已按 th04_main.asm:16196-16258 四面魔理沙模式 6 两壁与顶部星弹改走 BSM_NONE 特殊发射器 |
| #63 | `fixed` | Batch 4A | 四面魔理沙 · **模式 1 无使魔四扇的发射顺序** | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:15432` | 已按 th04_main.asm:15432-15448 四面魔理沙模式 1 无使魔四扇逐次累加 +64 回写 m_angle（留末角 +192） |
| #64 | `fixed` | Batch 4A | Extra 幻月 · **阶段 2–6 的波动起始角提前一格** | `Game/Stage/Boss/BossStageEx.{h,cpp}` | `th04_main.asm:10024` | 已按 th04_main.asm:10024-10059 幻月波形先快照当前 m_waveDrawAngle 绘制再递增 +4 |
| #65 | `fixed` | Batch 4A | Extra 击破 · **结算达到第 416 帧时等待分数追上** | `Game/Stage/Boss/BossStageEx.cpp` | `th04/main/boss/boss.cpp:320` | 已按 boss.cpp:320-347 幻月击破第 416 帧直接淡出离开，不再回退帧等待分数滚完 |
| #66 | `fixed` | Batch 0 | 四面与 Extra Boss 击破 · **大爆炸头 12 帧的场地震动** | `PlayfieldShake.{h,cpp}, Stage.{h,cpp}` | `th04_main.asm:16812` | 已按 boss.cpp:224-229 与 playfld.cpp:58-92 为四面与 Extra Boss 大爆炸头 12 帧补齐 ±4px 场地震动 |
| #67 | `fixed` | Batch 6 | 三面 Boss 背景 · **Elly 提前把索引 0 改成蓝色** | `BossStage3.cpp, StageResource.{h,cpp}` | `th04_main.asm:24151` | 已按 th04_main.asm:24151-24257 Elly 进入长入场即通过 SetGlobalPalette0(0,0,128) 更新全局索引 0 并重涂地图，BB 结束后清零 |
| #68 | `fixed` | Batch 6 | Extra Boss 背景 · **CDG 内部索引 0 与画面下方使用同色** | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:1427` | 已按 th04_main.asm:1427,9670 梦月/幻月 CDG 底图改为不透明（alpha=255），图内索引 0 保留原色 |
| #69 | `fixed` | Batch 9 | 结局图片 · **即刻清空图片区写死黑色** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:849` | 已按 cutscene.cpp:899-906 \= 缺省或 >=4 时以当前 m_palette[0] 填充 320×200 图片区，响应后续 \pp 换色 |
| #70 | `fixed` | Batch 9 | 结局图片 · **\== 完成后多停一个脚本更新** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:910` | 已按 cutscene.cpp:913-942 \== 第四层遮罩结束当帧不再空停一帧，直接继续解析下一条剧本命令 |
| #71 | `fixed` | Batch 9 | 结局图片 · **\== 的缺省和超范围象限取值** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:849` | 已按 cutscene.cpp:849,910-934 \== 缺省参数 4 与超范围参数均映射至左上象限 0 |
| #72 | `fixed` | Batch 9 | Staff Roll · **卡片退场后留给下一段的旋转角** | `Game/ED/Ending.cpp` | `th04_maine.asm:509` | 已按 th04_maine.asm:598-603,666-671 单卡/双卡退场更新 64 次旋转角（±512 ≡ 0 mod 256），与下一段卡片初角对齐 |
| #73 | `fixed` | Batch 9 | Staff Roll · **淡入淡出的 VSync 对齐与静态节拍交接** | `Game/ED/Ending.cpp` | `th04_maine.asm:720` | 已按 th04_maine.asm:720-802 与 palette_black_{in,out}.asm 补齐 1 VSync 对齐（205/69 帧）与段末同帧节拍交接循环 |
| #74 | `fixed` | Batch 8 | 普通关结算 · **Bomb Extend 闪烁的时钟** | `Game/Stage/Summary/Summary.cpp` | `th04_main.asm:24933` | 已按 th04_main.asm:24933 Bomb Extend 闪烁改用自由运行的 GDC TX_BLINK 时钟 (blinkFrame & 127) < 96 |
| #75 | `fixed` | Batch 3 | 敌弹云状起手 · **非蓝系弹的云图颜色** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9759` | 已按 th04_main.asm:9759-9780 将蓝云白名单精确限定为 54/55/57 及蓝方向弹 76..91，其余走红云 |
| #76 | `fixed` | Batch 3 | 敌弹云状起手 · **场地边缘按弹心剔除** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9737` | 已按 th04_main.asm:9750-9758 云状起手分支按弹心 [0,384)×[0,368) 剔除越界绘制 |
| #77 | `fixed` | Batch 3 | 敌弹绘制 · **同类弹的槽位覆盖顺序** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9729` | 已按 th04_main.asm:9729-9802 将 16×16 大弹绘制循环改为从高槽位向低槽位逆序遍历 |
| #78 | `fixed` | Batch 8 | 标题入场 · **转入标题底图时省略全白状态** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/title.cpp:78` | 已按 th04/op/title.cpp:87-123 滚动入场结束后先展示全白过渡帧 (m_introFrame=-1)，再逐帧压暗索引 0 |
| #79 | `fixed` | Batch 8 | 启动 Logo · **按键快进时的黑场退出帧** | `Game/OP/Opening.cpp` | `th04/zunsoft.asm:422` | 已按 th04/zunsoft.asm:422-468 快进减到 tone=0 当帧仍完成一轮粒子/音效/绘制后再于下帧退出 |
| #80 | `safe-ub` | Batch 3 | 自机弹分配 · **接近满池时使用不同的扫描终止条件** | `Game/Stage/CharaBullet/CharaBullet.cpp` | `th04/main/player/shots_add.asm:6` | 原版 shots_add.asm 按占用计数终止在池尾会产生数组越界读取（UB）；移植保留 m_nextSlot < 68 边界保护防止越界 |
| #81 | `fixed` | Batch 5 | 杂兵脚本 · **0x8F 把显存偏移解释成素材编号** | `Enemy.cpp, Background.{h,cpp}` | `th04_main.asm:13164` | 已按 th04_main.asm:13162-13167 与 tile/set.cpp:21 将操作码 0x8F 接入 SetTileRingVO 写入卷轴地块环 |
| #82 | `fixed` | Batch 5 | 杂兵绘制 · **受击闪白标记的清除时点** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:17146` | 已按 th04_main.asm:997-1025 改为仅在杂兵被绘制时清除受击闪烁标志 |
| #83 | `fixed` | Batch 8 | 对话文字 · **字形按对话框边界裁掉** | `Game/Stage/Dialogue/Dialogue.cpp` | `th04/main/dialog/dialog.cpp:221` | 已按 th04/main/dialog/dialog.cpp:221-226 移除 240px / 3 行字形裁剪，由剧本换行控制 |
| #84 | `fixed` | Batch 8 | 对话图层 · **立绘替换不能覆盖先前的脚本贴图** | `Game/Stage/Dialogue/Dialogue.{h,cpp}` | `th04/main/dialog/dialog.cpp:79` | 已按 th04/main/dialog/dialog.cpp:79-102 统一立绘与 \b 贴图时序栈，后续 \= 恢复立绘矩形覆盖先前重叠 \b 图案 |
| #85 | `fixed` | Batch 8 | 对话图层 · **释放 CDG 时立即隐藏两张立绘** | `Dialogue.cpp, StageResource.cpp` | `th04/main/dialog/dialog.cpp:79` | 已按 th04/main/dialog/dialog.cpp:135-142 \d 释放 CDG 槽但通过保留贴图维持已显示立绘直至被覆盖或离场 |
| #86 | `by-design` | Batch 0 | 对话等待 · **按住 Ctrl 跳过释放及重新确认** | `Game/Stage/Dialogue/Dialogue.cpp` | `th04/main/dialog/dialog.cpp:144` | 现代移植保留 Ctrl 快进对话便捷特性 |
| #87 | `fixed` | Batch 8 | 对话调色板 · **白入时序和零等待参数** | `Game/Stage/Dialogue/Dialogue.{h,cpp}` | `th04/main/dialog/dialog.cpp:53` | 已按 palette_white_in.asm:52-69 对齐 \wi/\wo/\fi/\fo 首次 VSync 对齐与 0 间隔即时完成 |
| #88 | `fixed` | Batch 4A | 六面 Boss 背景 · **奇数状态漏写调色板蓝通道** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:9063` | 已按 th04_main.asm:9063-9079 六面背景奇数状态同时将脉冲值写入 Palettes[0] 红/蓝两通道 |
| #89 | `fixed` | Batch 4A | 六面 Boss 背景 · **背景图形改用颜色 9 提前一帧** | `Game/Stage/Boss/BossStage6.{h,cpp}` | `th04_main.asm:9059` | 已按 th04_main.asm:9059-9085 在背景状态切换前快照图形色索引 m_bgDrawColor（14/15→16 首帧保持索引 8） |
| #90 | `by-design` | Batch 0 | 六面 Boss 背景 · **额外支持全图 CDG 覆盖棋盘** | `BossStage6.cpp, StageResource.cpp` | `th04_main.asm:9546` | 保留可选扩展背景 ST05BK/ST05BK2.CDG 支持；零售原版资源包中无该文件，不改变原版表现 |
| #91 | `fixed` | Batch 3 | 火花绘制 · **火花左上角保留子像素** | `Game/Stage/SparkEffect/SparkEffect.cpp` | `th04/main/sparks.asm:62` | 已按 sparks.asm:62-70 将火花绘制坐标算术右移取整像素后再提交 |
| #92 | `fixed` | Batch 3 | 聚气尾迹 · **第 4 帧重新指定颜色** | `Game/Stage/GatherEffect/GatherEffect.{h,cpp}` | `th04/main/gather.cpp:19` | 已按 gather.cpp:67-83 维护模板颜色，三重尾迹第 4 帧沿用当前模板色而非重读参数 |
| #93 | `fixed` | Batch 3 | 聚气出弹 · **聚完后的共用敌弹模板** | `GatherEffect.cpp, EnemyBullet.{h,cpp}` | `th04/main/gather.cpp:85` | 已按 gather.cpp:85-130 聚气完成发弹前经 RestoreTemplate 回写共用敌弹模板字段 |
| #94 | `fixed` | Batch 4A | 小爆炸 · **普通共用实现满池时丢弃新爆炸** | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/explode.cpp:19` | 已按 explode_small.asm:61-67 共用小爆炸池满时由槽 1 覆写，不再丢弃新爆炸 |
| #95 | `fixed` | Batch 4A | 一面与 Extra 小爆炸 · **图样从原版 68 换成 164** | `Game/Stage/Boss/Boss.cpp` | `th04/sprites/main_pat.h:52` | 已按 explode.cpp:88 共用小爆炸图样修正为 PAT_EXPLOSION_SMALL (68) |
| #96 | `fixed` | Batch 4A | 一面与 Extra 小爆炸 · **生成当帧已扩大一个半径步长** | `Boss.cpp, BossStage1.cpp, BossStageEx.cpp` | `th04/main/boss/explode_small.asm:8` | 已按 explode.cpp:81-97 将 StepExplodeEffect 移至阶段逻辑前，小爆炸首帧以初始半径 8 绘制再推进 |
| #97 | `fixed` | Batch 4A | 关底大爆炸 · **一面、四面与 Extra 用同一圆形扩张** | `Boss.{h,cpp}, BossStage1/4/Ex.cpp` | `th04_main.asm:16793` | 已按 explode.cpp:103-160 接入独立分型 m_bigExplodeEffect（一面 ET_CIRCLE、四面/梦月 ET_SW_NE、幻月 ET_HORIZONTAL）与 64×64 锚点 |
| #98 | `fixed` | Batch 4A | 关底大爆炸 · **一面、四面与 Extra 闪白的起相和时长** | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/explode.cpp:145` | 已按 explode.cpp:145-154 对齐大爆炸首帧 150、前 7 帧奇亮偶暗、8..15 帧 196-6f 亮度节拍 |
| #99 | `fixed` | Batch 4A | 二、三、五、六面爆炸 · **小爆炸和大爆炸使用同一宽松裁剪** | `Boss.cpp, BossStage2.cpp` | `th04/main/boss/explode.cpp:85` | 已按 explode.cpp:85-139 与 playfld.hpp:110-134 区分小爆炸 16×16 small 裁剪与大爆炸 64×64 large 整图裁剪 |
| #100 | `fixed` | Batch 4A | Extra 大爆炸 · **启动时另生成一轮小爆炸** | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18334` | 已按 th04_main.asm:18341,29456 Extra 第 32 帧改为调用 AddBigExplodeEffect，不再额外生成小爆炸 |
| #101 | `fixed` | Batch 7 | BFT 图样 · **透明色固定为索引 0** | `Game/Stage/StageResource.cpp` | `libs/master.lib/super_entry_bfnt.asm:86` | 已按 bfnt_header_analysis.asm:82-100 解析 BFNT 扩展头 ID 0x10 低四位作为透明色索引 |
| #102 | `fixed` | Batch 7 | BFT 图样 · **内嵌调色板只跳过字节** | `Game/Stage/StageResource.cpp` | `libs/master.lib/super_entry_bfnt.asm:100` | 已按 bfnt_palette_set.asm:61-76 在 col bit 7 置位时读取 48 字节 B/R/G 调色板并转换为 R/G/B 写入 m_palette |
| #103 | `by-design` | Batch 0 | BFT 图样 · **文件后半截不完整时连完整图样也跳过** | `Game/Stage/StageResource.cpp` | `libs/master.lib/bfnt_entry_pat.asm:117` | 对截短/损坏的 BFT 文件整份拒绝加载，避免半残图样；零售资源不触发 |
| #104 | `fixed` | Batch 5 | STD 杂兵表 · **计数字节为 0 的记录含义** | `Enemy.cpp, StageResource.cpp` | `th04_main.asm:16967` | 已按 th04/formats/std.cpp 将 STD 生成计数 0 解释为 256 并同步放行 ValidSTD 校验 |
| #105 | `fixed` | Batch 7 | MAP 地块源地址 · **非标准地块地址自动换成第 0 块** | `StageResource.{h,cpp}, Background.{h,cpp}` | `th04/formats/map.hpp:3` | 已按 th04/formats/map.hpp 保留原始 16 位 MAP 显存地址，新增 ResolveMapTileVRAMOffset 按 640×400 显存页动态合成非标准偏移地块 |
| #106 | `by-design` | Batch 0 | Boss 入场 BB · **短 BB 文件的处理** | `Game/Stage/StageResource.cpp` | `th04/formats/bb.h:3` | 对短于 2048 字节的损坏 BB 文件安全回退为空蒙版；零售资源不触发 |
| #107 | `fixed` | Batch 9 | 关卡调色板 · **显示和淡变缺少硬件 4 位阶梯** | `MPNFile.cpp, StageResource.cpp, CommonFunctionGraphic.{h,cpp}, Stage.cpp` | `th04/formats/mpn_l_i.cpp:10` | 已按 mpn_l_i.cpp 与 palette_show.asm 将 MPN 地块色与全局 Palettes[0] 重涂统一量化至 PC-98 4 位硬件 DAC，并将所有关卡淡变接入 4 位硬件阶梯 |
| #108 | `fixed` | Batch 7 | CD2 立绘 · **读入张数由槽位上限限定** | `Game/Stage/StageResource.cpp` | `th04/formats/cdg_load.asm:124` | 已按 cdg_load.asm:129-144 LoadSpriteBank 按 CD2 文件头 image_count 连续加载全部图像 |
| #109 | `fixed` | Batch 7 | CD2 立绘 · **透明位外的颜色位是否参与合成** | `gameLib/th5DatFile/cd2cdg/CD2CDGFile.cpp` | `th04/main/dialog/dialog.cpp:86` | 已按 cdg_put.asm:74-115 在 alpha==0 且色位非零时保留色平面参与合成，不再丢弃为透明 |
| #110 | `fixed` | Batch 4B | Extra 解锁 · **未通关值 25 被当成 A 型通关** | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/scoredat/scoredat.hpp:11` | 已按 scoredat.hpp:11-12 与 view.cpp:491-497 将 GENSOU.SCR 中 cleared > 3（含未通关默认值 25）清零，修复误解锁 Extra |
| #111 | `fixed` | Batch 4B | 默认排行榜 · **占位名字和到达关数表** | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/scoredat/recreate.cpp:30` | 已按 scoredat/recreate.cpp:63-69 默认排行榜全难度改用 8 个圆点 0xC4 与 5,5,4,4,3,3,2,2,1,1 到达关数表 |
| #112 | `fixed` | Batch 8 | 续关与排行榜 · **继续前的成绩没有登记为 CONTINUE** | `Game/Stage/Stage.cpp` | `th04_main.asm:3674` | 已按 th04/main/hiscore.cpp:23-94 接受续关清分前在 Turbo 模式下将入榜成绩以 CONTINUE 登记当前关数并立即保存 |
| #113 | `by-design` | Batch 0 | 排行榜写回 · **改为另存整个移植版排行榜** | `GlobalVariableAndStatistics.cpp` | `th04/hiscore/score_sv.cpp:8` | 将 GENSOU.SCR 视为只读导入源，现代移植独立保存 th04_score.dat，不覆写用户原版 DOS 存档 |
| #114 | `by-design` | Batch 0 | 排行榜修复 · **检测到坏段后的修复范围** | `GlobalVariableAndStatistics.cpp` | `th04/hiscore/score_ld.cpp:84` | 导入 GENSOU.SCR 遇到个别坏段时仅跳过坏段、保留完好段，避免清空玩家其他难度成绩 |
| #115 | `by-design` | Batch 0 | 首次启动设置 · **跳过初次设置页面及 FM26 默认项** | `GlobalVariableAndStatistics.cpp, SchemeSwitcher.cpp` | `th04/res_huma.cpp:17` | 桌面移植首次缺省配置默认 Normal + FM86 并跳过 PC-98 声卡初次设置页，保证开箱即玩 |
| #116 | `fixed` | Batch 4B | MIKO.CFG 导入 · **越界音频档位保留移植默认值** | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/cfg.cpp:31` | 已按 formats/cfg.cpp:31-49 MIKO.CFG 导入越界 BGM/SE 档位时置 0 (Off) |
| #117 | `by-design` | Batch 0 | 设置写回 · **写回时机和常驻字段** | `TitleScreen.cpp, GlobalVariableAndStatistics.cpp` | `th04/op/m_main.cpp:432` | 离开设置页即时写回 th04_game.cfg，防止异常退出丢失用户设置 |
| #118 | `fixed` | Batch 4B | 设置输入 · **左右同时按只做一次切换** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:488` | 已按 th04/op/m_main.cpp:488,524 设置菜单左右键独立判定，同按先右 +1 再左 -1 |
| #119 | `fixed` | Batch 4B | 排行名字登记 · **同帧移动和确认的处理顺序** | `Game/HighScoreScreen/HighScoreScreen.cpp` | `th04_maine.asm:2541` | 已按 th04_maine.asm:2541-2694 排行名字登记同帧先移动光标再确认录入新位字符，再依次判定 X 退格与 ESC 保存 |
| #120 | `by-design` | Batch 0 | 排行榜浏览 · **切难度时从内存切表** | `HighScoreScreen.cpp` | `th04/hiscore/view.cpp:374` | 浏览榜单切难度直接切内存表，无需每次重复读盘 |
| #121 | `fixed` | Batch 0 | 四面中 Boss 击破 · **环形爆炸退化为单张中心图样** | `MidBossStage4.cpp, MidBoss.cpp, BossStage2.{h,cpp}` | `th04/main/midboss/m4.cpp:31` | 已按 m4.cpp:37-38 与 th04_main.asm:7984-8047 接入共用 16 枚环形大爆炸绘制；DEMO1 f3387 实机 AVI 验证通过 |
| #122 | `fixed` | Batch 0 | 一、三面中 Boss 击破 · **共用击破阶段没有 12 帧震动** | `MidBoss.cpp, Stage.{h,cpp}, PlayfieldShake.{h,cpp}` | `th04_main.asm:10538` | 已按 defeat.cpp:45-58 与 playfld.cpp:58-92 为一、三面中 Boss 击破补齐 12 帧 ±2px 震动；DEMO2/DEMO3 实机 AVI 验证通过 |
| #123 | `fixed` | Batch 6 | 一、三面中 Boss 爆炸 · **旋转初相由共用变量改成局部计时** | `GlobalVariableAndStatistics.{h,cpp}, MidBoss.cpp, MidBossStage4.cpp, BossStage2.cpp` | `th04_main.asm:1586` | 已按 th04_main.asm:7984-8047 改为全局持久 m_midbossExplodeAngle（>=48 帧递增，跨关延续、开局归零），绘制直接读取不再推导局部角 |
| #124 | `fixed` | Batch 4B | 一面中 Boss 开盖 · **进入第三阶段时额外显示图样 147** | `Game/Stage/MidBoss/MidBossStage1.cpp` | `th04_main.asm:25743` | 已按 th04_main.asm:10450-10466,1544-1549 一面中 Boss 切入 Phase3 当帧立即按全局帧号计算顶部图样 147..151 |
| #125 | `fixed` | Batch 6 | 一面中 Boss 入场 · **舱盖写入对象和当帧可见性** | `Background.{h,cpp}, Stage.cpp` | `th04_main.asm:367` | 已按 tile.hpp 与 tile/set.cpp 实现 25×24 卷轴地块环覆写与演前快照 SnapshotPreActor，舱盖写入下帧可见并随滚入清除 |
| #126 | `fixed` | Batch 4B | 三面中 Boss 击破 · **爆炸期间停止发表追尾目标** | `Game/Stage/MidBoss/MidBossStage3.cpp` | `th04_main.asm:10727` | 已按 th04_main.asm:10727-10732 三面中 Boss 移至阶段判断前发布追尾目标，覆盖击破动画全程 |
| #127 | `fixed` | Batch 6 | 四面第二次中 Boss · **第 5600 帧阻止刷怪的时点** | `Stage.cpp, MidBossStage4.{h,cpp}` | `th04_main.asm:363` | 已按 th04_main.asm:363-364,12427-12431 在第 5600 帧 CheckMidBoss（STD 之前）直接重装待机中的四面二号中 Boss 并置 m_noAddEnemy=true |
| #128 | `fixed` | Batch 6 | 四面中 Boss 攻击 · **模式 2 和 3 用本地角代替共用模板** | `MidBossStage4.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:381` | 已按 th04_main.asm:11981-12187 四面中 Boss 模式 2 与模式 3 直接读写共用模板角并在发弹后写回 |
| #129 | `fixed` | Batch 4B | 四面中 Boss 入场绘制 · **中心尚在上边界之外时仍画出下沿** | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04/main/midboss/m4.cpp:17` | 已按 midboss/m4.cpp:24-28 补齐 64×64 small-roll 裁剪，中心 Y<=0 时整张剔除 |
| #130 | `fixed` | Batch 0 | 一面中 Boss 爆炸绘制 · **轨道使用浮点坐标并省略逐枚裁剪** | `MidBoss.cpp, BossStage2.{h,cpp}` | `th04_main.asm:8006` | 一面中 Boss 爆炸已统一切换至整数三角表与逐枚边界裁剪（th04_main.asm:7984-8047） |
| #131 | `fixed` | Batch 4A | 三面 Elly 击破 · **中心动画省略两倍放大** | `Game/Stage/Boss/BossStage3.cpp` | `th04_main.asm:8383` | 已按 th04_main.asm:8415-8422 三面 Elly 大爆炸中心 32×32 图样以 2× super_large_put 放大至 64×64 |
| #132 | `fixed` | Batch 4A | 二、三面 Boss 击破 · **大爆炸画在自机和自机弹之上** | `BossStage2.cpp, BossStage3.cpp` | `th04_main.asm:388` | 已按 th04_main.asm:388-392 二、三面 Boss 大爆炸与中心击破图样改由 DrawBoss 在自机/自机弹之前绘制 |
| #133 | `fixed` | Batch 4A | 二、三面 Boss 击破 · **缺少每次更新等待两个 VSync** | `OriginalFeatures.{h,cpp}, BossStage2/3.cpp` | `th04_main.asm:419` | 已按 boss.cpp:231 与 slowdown.cpp 为二、三面 Boss 大爆炸阶段接入 RequestSlowdown(2) 双 VSync 节拍 |
| #134 | `fixed` | Batch 0 | 二、三面 Boss 击破 · **缺少头 12 次更新的场地震动** | `Stage.{h,cpp}, PlayfieldShake.{h,cpp}` | `th04_main.asm:403` | 已按 boss.cpp:224-229 为二、三面 Boss 大爆炸头 12 帧补齐 ±4px 场地震动 |
| #135 | `fixed` | Batch 6 | 二面 Kurumi 入场 · **HP 渐满阶段省略全局索引 0 的红色** | `BossStage2.cpp, StageResource.{h,cpp}` | `th04_main.asm:8666` | 已按 th04_main.asm:19266-19274 Kurumi 首帧更新即调用 SetGlobalPalette0(96,0,0) 重涂地图索引 0，大爆炸清零 |
| #136 | `fixed` | Batch 4A | 二面 Kurumi 双侧射线 · **普通双侧招式的两道预告环顺序** | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:18783` | 已按 th04_main.asm:18783-18798 将 Kurumi 普通双侧招式第 48 帧预告缩环改为先右后左分配 |
| #137 | `fixed` | Batch 6 | 二面 Kurumi 射线末端 · **过阶段后从私有快照读取弹组** | `BossStage2.{h,cpp}, EnemyBullet.{h,cpp}` | `th04_main.asm:381` | 已按 th04_main.asm:18503-18518 Kurumi 射线碰边改为读取共用 SharedTemplate()，仅覆写原点与速度 |
| #138 | `fixed` | Batch 4A | 二面 Kurumi 射线绘制 · **射线端点保留子像素且晚于自机绘制** | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:388` | 已按 th04_main.asm:7780-7838 将 Kurumi 射线移至 DrawBoss 前景层（自机前）并整除 16 取整像素端点 |
| #139 | `fixed` | Batch 4A | 三面 Elly 模式 6 · **首轮调参改为每轮重新调参** | `Game/Stage/Boss/BossStage3.{h,cpp}` | `th04_main.asm:23993` | 已按 th04_main.asm:23993-24014 三面 Elly 模式 6 改为第 16 帧单次调参并复用于后续每 16 帧发射 |
| #140 | `fixed` | Batch 6 | 三面 Elly 模式 4 · **两向蓝色正向云弹失去共用模板状态** | `BossStage3.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:382` | 已按 th04_main.asm Elly 模式 4 第 16 帧配置调参共用 SharedTemplate()，发弹时读模板角并在发后写回 (ang-3)&255 |
| #141 | `fixed` | Batch 1 | 一面 Orange 入场 · **三圈小弹附加角被改为 0、5、10** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20339` | 已按 th04_main.asm:20339-20362 移除 0/5/10 附加角偏移，三圈共用基准角 0 与单次调参 |
| #142 | `fixed` | Batch 1 | 一面 Orange 入场 · **BB 阶段的受弹半宽从 16 扩为 24 像素** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20326` | 已按 th04_main.asm:20326-20366 改为先发三圈再执行 16×16 无敌受弹判定 |
| #143 | `fixed` | Batch 1 | 一面 Orange 第二阶段 · **随机直线运动变成向整像素目标做缓动** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19742` | 已按 th04_main.asm:19742-19770 将随机移动改为子像素抽样 + 有符号整除 64 固定速度直线 |
| #144 | `fixed` | Batch 1 | 一面 Orange 第二阶段 · **模式在第 118、128 帧交接的区别** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19866` | 已按 th04_main.asm:19866-20423 对齐四种模式第 118 帧发弹后退回 mode 0 及第 16 轮跳过伤害直接转阶段 |
| #145 | `fixed` | Batch 1 | 一面 Orange 旋转双环 · **随机旋向、对径和难度弹量改写** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19815` | 已按 th04_main.asm:19815-19864 第 86 帧 1-bit 随机旋向 0/128 与 ±11 步幅，发两组未调参 2-ring（+5 偏移） |
| #146 | `fixed` | Batch 1 | 一面 Orange 双扇弹 · **锁定瞄准改成逐轮跟踪，并重复调参** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19887` | 已按 th04_main.asm:19887-19925 第 86 帧锁角、速度 16 起 +6 递增，-0x20/+0x20 单次调参并经 BSM_NONE 特殊发射 |
| #147 | `fixed` | Batch 1 | 一面 Orange 双侧小弹环 · **初角重置且右侧弹量二次调参** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19992` | 已按 th04_main.asm:19992-20002 发射前对共享模板角 +8，单次调参后左右共用 |
| #148 | `fixed` | Batch 1 | 一面 Orange 第四阶段 · **追加白色大弹继承的难度发射组丢失** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20180` | 已按 th04_main.asm:20227-20242 保留四路小弹调参后的发射组配置供第 320 帧追加白色大弹继承 |
| #149 | `fixed` | Batch 1 | 一面 Orange 击破 · **回中阶段触发击破和退场运动遗漏** | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20533` | 已按 th04_main.asm:20533-20600 补齐回中阶段伤害击破判定、48 枚环形火花及退场 32 帧回中运动 |
| #150 | `fixed` | Batch 6 | 一面 Orange 背景 · **入场蓝色及末段红色只绑定背景填色** | `BossStage1.cpp, StageResource.{h,cpp}` | `th04_main.asm:20270` | 已按 th04_main.asm:20270-20466 Orange 入场(0,0,96)、三阶段(112,0,112)、四阶段(144,0,32) 与大爆炸(0,0,0) 同步提交 SetGlobalPalette0 |
| #151 | `fixed` | Batch 6 | 五面幽香 背景 · **灰底和红底的索引 0 没有提交给全局调色板** | `BossStage5.cpp, StageResource.{h,cpp}` | `th04_main.asm:14373` | 已按 th04_main.asm 五面幽香第 32 帧(64,64,64)、末段(128,64,64) 与大爆炸(0,0,0) 同步提交 SetGlobalPalette0 |
| #152 | `fixed` | Batch 4A | 一、五面 Boss 击破 · **缺少大爆炸的前 12 帧震动及双 VSync 节拍** | `OriginalFeatures.{h,cpp}, Boss.cpp, BossStage5.cpp, Stage.cpp` | `th04_main.asm:419` | 已完成前 12 帧 ±4px 震动（Batch 0）并补齐一、五面 Boss 大爆炸 RequestSlowdown(2) 双 VSync 节拍 |
| #153 | `fixed` | Batch 4A | 六面追踪十字 · **无敌剩 1 帧时丢失接触命中** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:378` | 已按 th04_main.asm:20815-20823 六面追踪十字接触无条件置 m_bMiss=true，不再受剩余 1 帧无敌拦截 |
| #154 | `fixed` | Batch 6 | 六面幽香及分身 · **受击着色由红色位面改成红通道乘色** | `2DImage.{h,cpp}, StageResource.{h,cpp}, BossStage6.cpp` | `th04_main.asm:8208` | 已按 PC-98 红色位面遮罩新增 DrawRedPlaneMask / DrawStageObjectImageRedMask，替换红通道乘色 |
| #155 | `fixed` | Batch 6 | 六面幽香及分身 · **受击闪烁由绘制消费改成逻辑推进** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:8208` | 已按 th04_main.asm:8208 将六面幽香与分身受击闪烁的奇偶翻转与命中消费移至 DrawBoss() |
| #156 | `fixed` | Batch 6 | 六面幽香末段 · **分离全局弹模板和局部双环角状态** | `BossStage6.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:22379` | 已按 th04_main.asm:22379-22403,22940-22941 六面末段直接基于共用 TemplateSpawnType (3-st) 与 TemplateAngle (130-a / 128-a / +8) 交替发弹 |
| #157 | `fixed` | Batch 2 | 六面幽香双激光 · **激光绘制移到玩家角色和玩家弹之后** | `Game/Stage/Laser/Laser.{h,cpp}, Stage.cpp` | `th04_main.asm:388` | 已按 th04_main.asm:388-392 拆分 DrawTh04ThickLasers 并在 Boss 绘制后、敌人/自机弹/自机之前绘制 |
| #158 | `fixed` | Batch 4A | 六面幽香击破 · **进入大爆炸当帧跳过自定义实体更新** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:22979` | 已按 th04_main.asm:22979-23011 六面阶段 17→0xfe 过渡当帧补跑一次 StepCrosses/StepSafetyCircle/StepHPGauge |
| #159 | `fixed` | Batch 4A | 六面幽香击破 · **大爆炸缺少原版震动和双 VSync 节拍** | `OriginalFeatures.{h,cpp}, BossStage6.cpp, Stage.cpp` | `th04_main.asm:419` | 已完成前 12 帧 ±4px 震动（Batch 0）并补齐六面幽香大爆炸 RequestSlowdown(2) 双 VSync 节拍 |
| #160 | `verified-already-equal` | Batch 5 | 杂兵脚本 · **受限随机瞄准弹组的停止条件（撤回）** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/add.cpp:267` | 已核对 ReC98 commit b6ba5b0 th04/main/bullet/add.cpp:370-376：BG_RANDOM_CONSTRAINED_ANGLE_AIMED 明确执行 last_bullet_in_group 结束条件且无 GAME==5 宏保护，移植 nWay 数量与原版一致 |
| #161 | `safe-ub` | Batch 0 | 杂兵脚本 · **保留及超出表范围的指令统一移除敌机** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12568` | 原版保留/越界操作码会读取未初始化栈值（UB）；移植显式安全移除实体，防止未定义行为 |
| #162 | `fixed` | Batch 5 | 杂兵脚本 · **单帧即时指令上限截断长循环** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13174` | 已按 th04_main.asm:13358 将操作码 0x89 等待上限扩展至 65536 |
| #163 | `fixed` | Batch 5 | 杂兵脚本 · **0x8B 相对位移失去 16 位坐标回绕** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13102` | 已按 th04_main.asm:13375 操作码 0x8B 速度累加补齐 16 位有符号回绕 |
| #164 | `safe-ub` | Batch 0 | 杂兵脚本 · **0x85 将零动画间隔强制改为一帧** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13037` | 原版 0x85 写入 0 动画间隔会在绘制阶段触发除零崩溃；移植钳位为 1 防止崩溃 |
| #165 | `fixed` | Batch 5 | 杂兵绘制 · **重画同一年龄时额外阻止推进动画格** | `Game/Stage/Enemy/Enemy.{h,cpp}` | `th04/main/enemy/render.asm:23` | 已按 th04_main.asm:1011-1023 移除每帧绘制去重，改为随每次绘制推进杂兵动画帧 |
| #166 | `fixed` | Batch 5 | 杂兵槽位 · **复用时清掉上次弹图样并重译出生样式** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12808` | 已按 th04_main.asm:13114 槽位复用保留上次 th04BulletPat 且取消 0→52 回退 |
| #167 | `fixed` | Batch 5 | 杂兵发射 · **BST_GATHER_ONLY 且图样零时选错弹池** | `Enemy.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:12805` | 已按 bullet/add.cpp:255 为所有非小弹发射类型（含 0）启用 forceBullet16Pool 走 200 槽大弹池 |
| #168 | `fixed` | Batch 5 | 杂兵出界 · **超大坐标进入有效范围的判定位宽不同** | `Game/Stage/Enemy/Enemy.h` | `th04_main.asm:12475` | 已按 th04_main.asm:910-960 MoveAndTestLeave 补齐 16 位坐标回绕与无符号边界判定 |
| #169 | `fixed` | Batch 2 | 粗激光碰撞 · **无敌剩 1 帧时未保留接触标记** | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:378` | 已按 th04_main.asm:13578 碰撞时无条件置 m_bMiss=true，交由下帧玩家更新先减无敌再处理 |
| #170 | `fixed` | Batch 2 | 五面幽香粗激光 · **进入大爆炸立即清掉仍活跃的光束** | `Game/Stage/Boss/BossStage5.cpp, Laser.cpp` | `th04_main.asm:3964` | 已按 th04_main.asm:14675-14708,3966-3968 移除五面 Defeat 清池并在 phase>=0xfe 冻结推进、保留绘制至 0xff |
| #171 | `fixed` | Batch 2 | 五面与 Extra 粗激光 · **光束与玩家、玩家弹的叠放顺序互换** | `Game/Stage/Laser/Laser.{h,cpp}, Stage.cpp` | `th04_main.asm:388` | 五面与 Extra 粗激光已随 DrawTh04ThickLasers 统一移至 Boss 前景层（自机与自机弹之前） |
| #172 | `fixed` | Batch 2 | Extra 幻月落弹预告 · **十六根预告线与粗激光的绘制次序互换** | `Game/Stage/Boss/Boss.h, BossStageEx.{h,cpp}, Stage.cpp` | `th04_main.asm:10140` | 已按 th04_main.asm:10140-10178 新增 DrawPostLaserForeground 在粗激光之后、自机之前绘制幻月 16 根预告线 |
| #173 | `fixed` | Batch 2 | Extra 幻月落弹预告 · **分列 X 交给绘制前没有取整** | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:10169` | 已按 th04_main.asm:10171-10177 对幻月分列 X 做有符号整除 16 取整像素后再提交 DrawLine |
| #174 | `fixed` | Batch 10 | DAT 成员加载 · **一个未用成员的读取失败能够中止整包加载** | `gameLib/th5DatFile/th5DatFile.cpp` | `libs/master.lib/pfint21.asm:114` | 已按 pfopen.asm:113-224 跳过个别压缩类型不支持或短读的未用成员，不再中止整包归档加载 |
| #175 | `fixed` | Batch 10 | DAT 成员查找 · **目录成员必须是大写才能匹配查询** | `gameLib/th5DatFile/th5DatFile.cpp` | `th03/formats/pfopen.asm:120` | 已按 pf_str_ieq.asm:25-40 对查询名与目录成员名双方执行 ASCII 大小写折叠比较 |
| #176 | `fixed` | Batch 10 | DAT 成员查找 · **缺失成员时不搜索同名独立资源** | `gameLib/th5DatFile/th5DatFile.{h,cpp}, portable/Game.cpp` | `libs/master.lib/pfint21.asm:300` | 已按 pfint21.asm:300-335 在归档未命中成员时经 OpenAssetFile 回退查找同名磁盘独立文件（m_modDat 保持关闭） |
| #177 | `fixed` | Batch 10 | DAT 生命周期 · **Windows 启动要求两包同时可读** | `portable/Game.cpp` | `th04/op/m_main.cpp:572` | 已按 th04/op/m_main.cpp:572 与 initop.cpp 改为启动时仅强依赖 ED/OP 包，关卡包按需加载，仅有 ED/OP 包即可进入标题 |
| #178 | `fixed` | Batch 10 | 音频资源查找 · **跨归档和扩展名回退** | `gameLib/CommonFunction/CommonFunctionMusicSE.cpp` | `th04/snd/load.cpp:38` | 已按 th04/snd/load.cpp:38-53 严格限定当前音频模式单一扩展名（.M26/.M86）且仅查调用方归档及同名独立文件 |
| #179 | `fixed` | Batch 10 | DAT 流式适配器 · **连续 Childfread 不推进成员游标** | `gameLib/th5DatFile/th5DatFile.cpp` | `libs/master.lib/pfread.asm:45` | 已按 pfread.asm:45-75 在 Childfread 读取后按 nRead * size 推进成员流游标 m_childFilePointer |
| #180 | `fixed` | Batch 12 | 标题与设置 · **同时按上下只走上方向** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:283` | 已按 th04/op/m_main.cpp:283-299,367,464 标题与设置菜单改为独立顺次判定上键与下键，同按各走一次光标与音效 |
| #181 | `fixed` | Batch 12 | 设置菜单 · **同帧左右或取消会改变选项提交顺序** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:466` | 已按 th04/op/m_main.cpp:466-558 设置菜单同帧严格按上→下→确认/右→左→取消顺序提交 |
| #182 | `fixed` | Batch 12 | 标题演示 · **空闲达到 640 的当次就请求切换** | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:631` | 已按 th04/op/m_main.cpp:631-662 标题空闲计时改为先检查 >= 640 再递增，对齐第 641 轮触发演示 |
| #183 | `fixed` | Batch 12 | 选人及射击型 · **光标刷新省去两次显存页同步等待** | `Game/SelectCharaScreen/SelectCharaScreen.{h,cpp}` | `th04/m_char.cpp:492` | 已按 th04/m_char.cpp:492-564 选人/射击型切换光标时补齐 2 帧显存页同步等待（m_syncDelay） |
| #184 | `fixed` | Batch 12 | 续关确认 · **得分追加残机进度在续关后继续累计** | `Game/Stage/Stage.cpp` | `th04_main.asm:3674` | 已按 th04_main.asm:3689,4286-4304 续关清分时同步将 m_extendsGained 归零，恢复从首个分数残机门槛重新累计 |
| #185 | `fixed` | Batch 12 | 续关转场 · **恢复状态改到两段转场结束后才提交** | `Game/Stage/Stage.{h,cpp}` | `th04_main.asm:3517` | 已按 th04_main.asm:3517-3690 抽取 CommitContinueAccept 在 Yes 分支立即提交火力/Dream/残机/Bomb/得分/续关数更新 |
| #186 | `fixed` | Batch 12 | 续关拒绝 · **跳过拒绝后的覆盖动画并改用共用退出节拍** | `Game/Stage/Stage.{h,cpp}` | `th04_main.asm:3517` | 已按 th04_main.asm:3517-3558 续关拒绝完整执行 32 帧覆盖动画后触发 KAJA_SONG_FADE(4) + palette_black_out(4) |
| #187 | `fixed` | Batch 12 | 音乐室 · **方向、确认及取消的同帧顺序** | `Game/MusicRoom/MusicRoom.cpp` | `th02/op/m_music.cpp:857` | 已按 th02/op/m_music.cpp:857-1008 音乐室改为顺次独立判定上→下→确认→取消 |
| #188 | `fixed` | Batch 12 | 音乐室 · **换曲和离开省去原版的音频淡出请求** | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th02/op/m_music.cpp:956` | 已按 th02/op/m_music.cpp:956-1040 换曲先发 FadeOut(32) 并经 8 帧曲评过渡后再装载新曲；离开在松键后发 FadeOut(16) |
| #189 | `fixed` | Batch 12 | 自动演示输入 · **单按 Shift 或 Ctrl 也会退出演示** | `Game/Original/OriginalFeatures.cpp` | `th04/main/demo.cpp:46` | 已按 th04/main/demo.cpp:46-53 与 input_s.asm:142-150 演示退出判定掩码排除 Shift(0x40) 与 Ctrl(0x80) |
| #190 | `fixed` | Batch 12 | 自动演示入场 · **关卡开场图等待期间可提前退出** | `Game/Stage/Stage.cpp` | `th04_main.asm:320` | 已按 th04_main.asm:320-353 移除开场图等待期间的实时按键退出演示判断，完整走完开场图再进入演示主循环 |
| #191 | `fixed` | Batch 12 | 自动演示结束 · **按键与录制结束改走 50 次更新的共用淡出** | `Game/Stage/Stage.{h,cpp}` | `th04/main/demo.cpp:46` | 已按 th04/main/demo.cpp:56-61 与 palette_black_out.asm 演示结束改走 SetQuitPaletteBlackOut(STAGE_END_PLAYER_QUIT, 10, 0) |
| #192 | `fixed` | Batch 12 | 自动演示对话 · **原版等实时按键，移植自动快进** | `Game/Stage/Stage.cpp` | `th04_main.asm:351` | 已按 th04_main.asm:351-362 与 dialog/shared.cpp:233-244 演示进入对话时改用实时按键等待，不再注入 Ctrl 快进 |
| #193 | `fixed` | Batch 12 | 自动演示对话 · **开启对话那次更新可能丢掉已取的录制输入** | `Game/Original/OriginalFeatures.{h,cpp}, Game/Stage/Stage.{h,cpp}` | `th04/main/demo.cpp:52` | 已按 th04/main/demo.cpp:52-53 DemoInput 按 stage_frame 直接索引 DemoBuf 且对话返回恢复当帧输入，避免丢帧错位 |
| #194 | `fixed` | Batch 12 | 演示文字层 · **DEMO PLAY 以舞台帧重建硬件闪烁及可见状态** | `Game/Stage/TextOverlay/TextOverlay.{h,cpp}, Dialogue.cpp, Stage.cpp` | `th04/main/hud/overlay.cpp:145` | 已按 overlay.cpp:145-162 与 dialog/shared.cpp:257 锁存 m_demoLabelActive 并在对话结束永久清除，闪烁改走自由 VSync 计数 |
| #195 | `fixed` | Batch 11 | Extra 幻月第 4 阶段 · **超时追加环会覆盖下一次扩宽扇使用的模板** | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28542` | 已按 th04_main.asm:28542-29286 幻月第四阶段模式 1 读写并递增共用 SharedTemplate()，超时追加环 sf%8==0 覆写后下发沿用 |
| #196 | `fixed` | Batch 11 | 四面等关底的特殊敌弹 · **加速量和转向次数共用一个字节** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/update[bss].asm:2` | 已按 bullet/update[bss].asm:2-3 与 update.cpp:141,184 加速弹/重力弹改为每帧读取共用 m_globalSpecialTurnsMax |
| #197 | `fixed` | Batch 11 | 正常通关随机数 · **下一关填随机环时重置 PRNG 起点** | `Game/Original/OriginalFeatures.{h,cpp}, Game/Stage/Stage.cpp` | `th04_main.asm:301` | 已按 th04_main.asm:320-325,943 正常连续过关沿用当前活 PRNG 状态重填随机环（RefillStageRngFromLivePrng） |
| #198 | `fixed` | Batch 13 | 结局图片转场 · **转场开始后按取消键可跳过余下遮罩** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:913` | 已按 cutscene.cpp:913-918,1017 在 \== 开始时快照 m_pictureFadeFast，转场中途新按 Esc 不再提前跳过余下遮罩 |
| #199 | `fixed` | Batch 13 | Staff Roll · **换页和卡片读入相对于音乐的时点** | `Game/ED/Ending.{h,cpp}` | `th04_maine.asm:718` | 已按 th04_maine.asm:710-770 Staff Roll 启动仅先读 SFF1.PI 并播放 STAFF；黑入后按节拍懒加载各卡片，第 19 小节黑出后再读 SFF2.PI |
| #200 | `fixed` | Batch 11 | 普通关底 Boss 奖分 · **每单位从 1,280 变成 1,000** | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/boss.hpp:13` | 已按 boss.hpp:13-16 与 midboss/defeat.cpp:24-41 将一/二/三/五/六面关底共用奖分由 1,000 修正为 1,280（浮字 12,800） |
| #201 | `fixed` | Batch 11 | 普通关底 Boss 奖分浮字 · **省略横向坐标钳位** | `Game/Stage/Boss/Boss.cpp` | `th04/main/midboss/defeat.cpp:12` | 已按 midboss/defeat.cpp:12-19 在 AddDefeatScoreAndPopupNumbers 中对浮字横向中心钳位至 [0, 384*16] |
| #202 | `fixed` | Batch 11 | 火花跨关初始化 · **原版只清火花槽游标的低字节** | `Game/Stage/Stage.cpp` | `th04_main.asm:320` | 已按 th04_main.asm:946 与 sparks.asm:114-119 连续过关保留火花槽游标高字节仅清低字节（carriedSparkRingOffset & ~15） |
| #203 | `fixed` | Batch 11 | 计分浮字 · **整串数字相对中心右移 4 像素** | `Game/Stage/PopupNumber/PopupNumber.cpp` | `th04/main/pointnum/render.asm:43` | 已按 pointnum/render.asm:43-72 先对坐标右移 4 位取整像素再居中偏移，消除整串数字右偏 4px 与子像素余数 |
| #204 | `fixed` | Batch 11 | 六面幽香背景／Bomb · **Bomb 遮住背景时仍推进图形状态和取数** | `Game/Stage/Chara/Chara.h, Game/Stage/Stage.cpp` | `th04_main.asm:365` | 已按 th04_main.asm:6654-6697 在 Bomb 遮挡背景期间（第 48..175 帧）暂停六面背景图形推进与随机数抽取 |
| #205 | `fixed` | Batch 11 | 六面幽香背景 · **状态 10 和 11 的图形回到中央后起速太慢** | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:8946` | 已按 th04_main.asm:8946-9321 六面背景转入状态 10 时当前图形以 16 起速，同时将出界重生速度 m_bgSpeed 设为 64 |
| #206 | `fixed` | Batch 11 | 灵梦 A 型跨关追踪弹 · **首次射击重新瞄向 (0,0) 并可能多取随机数** | `Game/Stage/Stage.cpp` | `th04_main.asm:322` | 已按 th04_main.asm:322-381 与 homing_target[bss].asm 连续过关延续上一关追踪目标状态（carriedHomingExist/X/Y） |
| #207 | `fixed` | Batch 11 | 魔理沙 A 型跨关激光 · **首帧激光弹圈改用新关自机位置** | `Game/Stage/Chara/Chara.h, Game/Stage/Stage.cpp` | `th04_main.asm:324` | 已按 th04_main.asm:324,1975-1987,7474-7487 连续过关沿用上一关自机选项坐标（carriedOptionValid/X/Y）供首帧射击使用 |
| #208 | `fixed` | Batch 11 | 自机弹绘制 · **普通弹和命中动画保留子像素坐标** | `Game/Stage/CharaBullet/CharaBullet.cpp` | `th04_main.asm:7073` | 已按 th04_main.asm:7073-7091 对自机弹/激光弹圈/命中动画绘制坐标执行算术右移 4 位取整像素 |
| #209 | `safe-ub` | Batch 13 | 结局剧本结束 · **灵梦 B 好结局的文件末尾只有半条命令** | `Game/ED/Ending.cpp` | `th04/end/entry.cpp:63` | 零售 _ED010.TXT 末字节为半条命令 \，ReC98 无界读越过 EOF 进入未初始化/BSS 内存属 UB；移植保留成员边界检查并安全转入 Staff Roll |
| #210 | `fixed` | Batch 13 | 结局文字框等待 · **Shift 本身会确认或阻止松键** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:158` | 已按 cutscene.cpp:158,600,785 与 input_s.asm:142-146 结局 \s/\k 松键与确认判定排除左 Shift (0x40) |
| #211 | `fixed` | Batch 13 | 结局瞬时亮度 · **白闪和下一条整图覆盖之间多一次更新边界** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:716` | 已按 cutscene.cpp:716-722 非快进 \t 先等待 1 次 VSync 再应用亮度并于同帧继续执行下条命令（如 \p=），消除多余白闪帧 |
| #212 | `fixed` | Batch 13 | 结局脚本淡变 · **黑入、黑出和白入的首个亮度档缺少 VSync 对齐** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:655` | 已按 palette_{black,white}_{in,out}.asm \fi/\fo/\wi/\wo 先等待 1 次 VSync 对齐再提交首个亮度档并步进 ±6 |
| #213 | `fixed` | Batch 13 | 关卡转入结局 · **进入 MAINE 前的黑出启动时点和长度不同** | `Game/Stage/Boss/Boss.cpp, BossStageEx.cpp, Stage.cpp` | `th04/main/boss/boss.hpp:157` | 已按 boss.cpp:261-346 与 th04_main.asm:1012-1068 六面/Extra 过关第 416 帧及五面/六面坏结局统一调用 SetQuitPaletteBlackOut(..., 16, 4) |
| #214 | `fixed` | Batch 11 | 结局评价 · **漏道具后的气合补正改用宿主随机数状态** | `Game/Original/OriginalFeatures.cpp` | `th04_maine.asm:1097` | 已按 th04_maine.asm:1097-1223 结局评价漏道具气合补正改用 master.lib LCG IRandom()（由常驻种子驱动）替换 std::rand() |
| #215 | `fixed` | Batch 14 | Staff Roll · **启用 BGM 但 STAFF 曲目无法载入时的节拍门槛** | `Game/ED/Ending.cpp` | `th04_maine.asm:717` | 已按 th03/snd/delaymea.cpp:6-14 仅在 BGM 模式为 Off 时走帧数回退分支，启用 BGM 时保持 PMD 小节等待分支 |
| #216 | `fixed` | Batch 14 | Boss 掉落 · **Windows MinGW 构建互换 X、Y 的随机偏移** | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/boss.cpp:113` | 已按 th04/main/boss/boss.cpp:163-169 在 DropItem 中显式先抽 X 再抽 Y 偏移，消除 MinGW 从右到左求值互换 |
| #217 | `safe-ub` | Batch 14 | 二面 Kurumi／敌弹环组 · **Easy 最低发挥值触发的零弹量** | `Game/Stage/Boss/BossStage2.cpp, EnemyBullet.cpp` | `th04_main.asm:600` | Easy 最低发挥值 4 触发 0 发瞄准环时原版以 0 作除数引发 CPU 除零异常；移植保底 1 发避免崩溃 |
| #218 | `fixed` | Batch 14 | 结局文字时序 · **文字遮罩或定时等待开始后仍可用 Esc 跳过** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:486` | 已按 cutscene.cpp:486-494,594-605,652-668 在指令进入时快照 m_textFadeFast/m_waitFast/m_shakeFast，中途按 Esc 不跳过已开始的文字遮罩与固定等待 |
| #219 | `fixed` | Batch 14 | 原版轨迹输入 · **数字小键盘的独立斜向位传到 Windows 后未参与移动** | `Game/Stage/Chara/Chara.cpp` | `th04/hardware/input_s.asm:71` | 已按 inputvar.h:9-27 与 player/move.cpp:19-39 在 MoveChara 中支持数字小键盘独立斜向位 0x0100/0x0200/0x0400/0x0800 |
| #220 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–2） · **相反方向由后写方向覆盖** | `Game/Stage/Chara/Chara.cpp, Game/Replay.cpp` | `th04_main.asm:7412` | 仅旧 Windows .rpy 回放（战斗修订 0–2）使用的历史兼容分支，保证旧回放可复现；正常游玩与新回放已走原版逻辑 |
| #221 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–2） · **擦弹的区域和无敌筛选沿用旧规则** | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04/main/bullet/update.cpp:215` | 仅旧 Windows .rpy 回放（战斗修订 0–2）保留的擦弹区与无敌筛选兼容分支；正常游玩与新回放已走原版逻辑 |
| #222 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–1） · **Orange 入场环弹使用浮点角和正向分配** | `Game/Stage/Boss/BossStage1.cpp, EnemyBullet.cpp` | `th04_main.asm:20339` | 仅旧 Windows .rpy 回放（战斗修订 0–1）保留的 Orange 入场环弹浮点角/正序分配兼容分支；正常游玩与修订 2+ 已走原版整数逻辑 |
| #223 | `fixed` | Batch 14 | 二面 Kurumi 超时退场 · **大爆炸开始时提前隐藏残余血条** | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:19613` | 已按 th04_main.asm:19613-19701 在转入 0xfe 当帧补跑最后一次 StepHPGauge，并在超时带血退场期间保留 TRAM 残余血条绘制（同时修正 0..128 血条单位缩放） |
| #224 | `fixed` | Batch 14 | 四面第一次中 Boss · **带血离场时血条提前消失** | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04_main.asm:12344` | 已按 th04_main.asm:12344-12446 四面首次中 Boss 带血离场后保留 TRAM 残余血条直至 5600 帧二号中 Boss 重装 |
| #225 | `fixed` | Batch 14 | HUD 最高分通知 · **首次追平或超过最高分时没有原版通知** | `Game/Stage/Stage.{h,cpp}, TextOverlay.{h,cpp}` | `th04_main.asm:4305` | 已按 th04/main/scoreupd.asm:150-158,267-295 与 th04_main.asm:4305 在 StepScore 首次追平或超过最高分时置位 m_hiscorePopupShown 并投递 HISCORE ENTRY，续关清零、跨关延续 |
| #226 | `fixed` | Batch 14 | 关卡分数步进 · **本帧得分到下一次关卡更新才开始滚动** | `Game/Stage/Stage.cpp` | `th04_main.asm:383` | 已按 th04_main.asm:432-476 将 StepScore 移至 FinishFrame 帧尾（实体/道具/结算/音效之后），使当帧新增分当帧起滚 |
| #227 | `fixed` | Batch 14 | 六面与 Extra 结局计分 · **结局登记包含原版尚未入账的余额** | `Game/Stage/Stage.cpp` | `th04_main.asm:25159` | 已按 th04_main.asm:3720-3747 转入 MAINE（六面/Extra 通关、五面坏结局、全灭）时将已入账显示分 m_drawScore 交接给结局与排行，不混入未滚完余额 |
| #228 | `fixed` | Batch 14 | 关卡切换／Dream · **上一关的 Dream 加分带进下一关** | `Game/Stage/Stage.{h,cpp}, Chara.cpp, Summary.cpp` | `th04_main.asm:319–325` | 已按 th04_main.asm:319-325,934-945 正常进新关时同步清零 Dream 拾取数与 Dream 加分缓存 m_dreamScore |
| #229 | `fixed` | Batch 14 | 同关续关／Dream · **固定把原版暂时保留的 Dream 加分归零** | `Game/Stage/Stage.{h,cpp}, Chara.cpp, Summary.cpp` | `th04_main.asm:7292–7303` | 已按 th04_main.asm:3679 独立维护 m_dreamScore 缓存，续关仅清 m_curDream 拾取数并保留 Miss 后的 Dream 加分直至下次拾取或再 Miss 刷新 |
| #230 | `by-design` | Batch 14 | 旧 Windows 回放／道具吸附 · **Bomb 拉取方向用浮点角截断** | `Game/Stage/Item/Item.cpp, Game/Replay.cpp` | `th04_main.asm:25619–25632` | 仅旧 Windows .rpy 回放（战斗修订 0–2）保留的道具吸附浮点 atan2 兼容分支；正常游玩与新回放已走原版整数 iatan2 |
| #231 | `fixed` | Batch 14 | Staff Roll 卡片散开 · **横向散开的两层改为上下移动** | `Game/ED/Ending.cpp` | `th04_maine.asm:339–443` | 已按 th04_maine.asm:339-443（sub_B144）将 Staff Roll 横向散开四层修正为纯水平 ±distance/4、±distance/2（dy=0） |
| #232 | `fixed` | Batch 14 | Staff Roll 卡片散开 · **逐位面横坐标被吸附到 8 像素网格** | `Game/ED/Ending.cpp` | `th04_maine.asm:94–119` | 已按 th04/formats/cdg_p_pl.asm:36-89 移除 DrawStaffCard 横坐标 &~7 截断，保留完整像素 X |
| #233 | `fixed` | Batch 15 | 成绩评价与庆祝画面 · **单按 Shift 或 Ctrl 能确认离开** | `Game/Original/OriginalScenes.cpp` | `th04/end/entry.cpp:73–87` | 已按 th04/hardware/input_w.cpp 与 input_s.asm 在评价与庆祝画面按键释放/确认判定中排除 Shift(0x40) 与 Ctrl(0x80) |
| #234 | `fixed` | Batch 15 | Extra 梦月转幻月／评价统计 · **梦月退场的擦弹累计缺失** | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18358–18361` | 已按 th04/main/boss/boss.cpp:248-250 将擦弹累计移入退场对白入口，使梦月与幻月退场均累计当前关擦弹 |
| #235 | `fixed` | Batch 15 | 关后评价／关卡到达率 · **停止卷轴后的最后一轮从进度计数中剔除** | `Game/Stage/Stage.cpp` | `th04_main.asm:361–364` | 已按 th04_main.asm:361-364,871-879 改为在 !m_bInBossBattle 期间均累加 stdFrames，包含停滚后等待偶数帧进对白的奇数帧 |
| #236 | `fixed` | Batch 15 | 关后评价／低速率 · **低速帧的计数判定和采样点不同** | `Game/Original/OriginalFeatures.cpp, Game/Game.cpp` | `th04_main.asm:404–419` | 已按 th04_main.asm:404-419 与 slowdown.cpp 仅在等待前耗时达 slowdown_factor 时计低速帧，不再因请求 2 帧节拍无条件计慢，并在补音频前采样 |
| #237 | `fixed` | Batch 15 | 杂兵离场／结局评价 · **脚本结束的杂兵被计入击破率分母** | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12480–12508` | 已按 th04_main.asm:12480-12508,13004-13007 仅在 MoveAndTestLeave 越界离场计入 enemies_gone，脚本 0x00 正常结束不计入分母 |
| #238 | `fixed` | Batch 15 | 关卡音效／杂兵脚本 · **音效提交从画面翻页后移到绘制前** | `Scheme.h, Stage.{h,cpp}, portable/Game.cpp, desktop_host.cpp, Game/Game.cpp` | `th04_main.asm:13045–13049` | 已按 th04_main.asm:403-432 将 Stage::UpdateSound 延迟至 Draw 与 SwapWindowBuffers 之后的 PostPresent 提交 |
| #239 | `fixed` | Batch 16 | 敌弹绘制／反向云弹 · **生成帧的 16×16 实弹图被跳过** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:378–385` | 已按 th04_main.asm:9737-9738 移除 bornStageAndGrazeFlag==3 的跳过逻辑，反向云弹生成帧正常绘制 16×16 实弹图 |
| #240 | `fixed` | Batch 16 | 敌弹绘制／普通小弹 · **新入池小弹在移植里提前一轮显示** | `Game/Stage/EnemyBullet/EnemyBullet.{h,cpp}` | `th04_main.asm:378–398` | 已按 bullet/update.cpp:214,366-374 在 Step 中收集本轮更新的小弹绘制列表 m_pelletRenderSlots，新入池小弹下帧起绘 |
| #241 | `fixed` | Batch 16 | 敌弹绘制／弹图重叠 · **16×16 弹的槽位覆盖顺序反向** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9729–9747` | 已按 th04_main.asm:9729-9813 与 pellet_r.asm 16×16 弹高槽→低槽逆序绘制（Batch 3），小弹改为先绘制全部白色上半部再绘制全部灰色下半部 |
| #242 | `fixed` | Batch 16 | 奖励清弹／仍处于云态的 16×16 弹 · **冻结中的云图被立即替换成 16×16 奖励图** | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9734–9794` | 已按 th04_main.asm:9734-9794 移除 16×16 绘制循环中 m_noEnemyBullet 提前绕过云图分支的逻辑，奖励清弹时云态弹保留冻结云格并按新图样选色 |
| #243 | `by-design` | Batch 17 | 旧 Windows 回放／四面灵梦加速蓝环 · **加速量在计算本轮位移之前应用** | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:26796–26805` | 仅旧 Windows .rpy 回放（战斗修订 0–1）保留的四面加速蓝环兼容分支；正常游玩与修订 2+ 已走原版顺序 |
| #244 | `by-design` | Batch 17 | 旧 Windows 回放／六面幽香重力弹 · **垂直加速的帧奇偶相反** | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:434–445` | 仅旧 Windows .rpy 回放（战斗修订 0–1）保留的六面重力弹帧奇偶兼容分支；正常游玩与修订 2+ 已走原版奇数帧加速 |
| #245 | `fixed` | Batch 15 | Extra 梦月、幻月／Boss 对话切换 · **同一首 Boss 曲在对话结束后重新起播** | `Game/Stage/Boss/BossStageEx.cpp` | `th04/main/dialog/dialog.cpp:105–110` | 已按 th04/main/boss/boss.cpp:268-309 移除 Initialize 与 StartGengetsu 中重复的 PlayMusic("ST06B"/"ST06C")，避免对话结束后重播曲首 |
| #246 | `fixed` | Batch 15 | 四面灵梦、魔理沙及 Extra 梦月、幻月／预爆 · **过早停止写入 Boss 追踪坐标** | `Game/Stage/Boss/BossStage4.cpp, Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:378–383` | 已按 th04_main.asm:16784-16824,18305-18369,27805-27858,29420-29485 在四面预爆第 32 帧及 Extra 梦月/幻月预爆全程（波幅为 0 时）继续写入 Boss 追踪坐标 |
| #247 | `fixed` | Batch 17 | 结局图片转场／执行前已按住 Esc · **首张遮罩仍占用一次更新** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:908–942` | 已按 cutscene.cpp:908-942,1014-1037 在 \== 入口检测 m_fast（Batch 13 起已实现）：进入前已按住 Esc 时跳过遮罩计时不额外占用一帧 |
| #248 | `fixed` | Batch 17 | 结局图片资源／Staff Roll 交接 · **已替换或释放的 PI 仍占用解码内存并反复重传** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:54` | 已按 cutscene.cpp:54,811-845 与 th04_maine.asm:710-754 新增 PruneUnusedImages，在 \p,/\p-/\@/StartStaff/换页时即时释放无引用的旧解码 PI 缓冲 |
| #249 | `fixed` | Batch 17 | 结局文字等待／开始前已按住 Esc · **已快进的暂停仍被留到下一次更新处理** | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:486–501` | 已按 cutscene.cpp:486-501,594-794 当进入 \s/\k/\w/\wm 前已按住 Esc 时，ShowText 立即完成显隐/清框并返回 false，同帧继续解析后续命令 |
| #250 | `fixed` | Batch 17 | 结局有时限的确认等待 · **松键采样当轮即消耗一帧等待** | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:156–160` | 已按 th04/hardware/input_w.cpp:6-34 在有超时 \sN/\kN 等待中首次采样到松键当轮返回 0，下一轮才开始递减 m_wait |
| #251 | `fixed` | Batch 17 | 普通及 Extra 开局随机数 · **标题菜单累计值改成系统时间取种** | `GlobalVariableAndStatistics.{h,cpp}, TitleScreen.cpp` | `th04/op/m_main.cpp:631–662` | 已按 th04/op/m_main.cpp:631-662 与 start.cpp:9-42 维护标题菜单累计种子 m_titleRandSeed，正常/Extra 开局由此取种替代 time(NULL) |
| #252 | `fixed` | Batch 17 | 游戏中的成绩档处理／随机数 · **成绩档重建及续关写榜缺少原版直接取数** | `GlobalVariableAndStatistics.{h,cpp}, Stage.cpp` | `th04_main.asm:589–591` | 已按 score_ld.cpp/recreate.cpp/hiscore.cpp 在新局成绩段缺失重建时推进 20 次 LCG，Turbo 续关入榜写 CONTINUE 时推进 2 次 IRandom() |
| #253 | `by-design` | Batch 17 | 旧 Windows 回放／一面 Orange 第三阶段 · **Easy 零弹量时两侧随机弹消失** | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:20071–20132` | 仅旧 Windows .rpy 回放（战斗修订 0–1）保留的一面 Orange 第三阶段 Easy 零弹量兼容分支；正常游玩与修订 2+ 已走原版单发处理 |

---

## 全量 299 条索引表（按 `#1–#299` 对齐）

| 编号 | 状态 | 批次 | 模块与现象 | 移植端首要位置 | ReC98 首要依据 |
|---:|---|---|---|---|---|
| #1 | `fixed` | Batch 1 | Boss · Orange 第三阶段移动 | `Game/Stage/Boss/BossStage1.{h,cpp}` | `th04_main.asm:20019` |
| #2 | `fixed` | Batch 1 | Boss · Orange 第三阶段超时 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20442` |
| #3 | `fixed` | Batch 1 | Boss · Orange 第三阶段随机数调用 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20101` |
| #4 | `fixed` | Batch 4A | 敌弹 · 六面幽香重力弹的生成状态 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:21755` |
| #5 | `fixed` | Batch 2 | 激光 · 粗激光预告线 | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3162` |
| #6 | `fixed` | Batch 2 | 激光 · 粗激光圆头中心 | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3172` |
| #7 | `fixed` | Batch 2 | 激光 · 粗激光填色半径 | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:3183` |
| #8 | `fixed` | Batch 2 | 激光 · 粗激光碰撞与收尾 | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:13515` |
| #9 | `fixed` | Batch 2 | 激光 · 粗激光槽位分配（普通流程复核通过） | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:13446–13477` |
| #10 | `fixed` | Batch 0 | 中Boss／场地 · 二面和四面中Boss击破震动 | `PlayfieldShake.{h,cpp}, Stage.{h,cpp}, MidBossStage2/4.cpp` | `th04_main.asm:11797` |
| #11 | `fixed` | Batch 3 | 道具／特效 · 道具溅射槽位分配 | `Game/Stage/Item/Item.{h,cpp}` | `th04/main/item/splash_u.cpp:23` |
| #12 | `fixed` | Batch 3 | 道具／特效 · 道具溅射点的坐标 | `Game/Stage/Item/Item.cpp` | `th04/main/item/splashes_render.asm:24` |
| #13 | `fixed` | Batch 3 | 计分浮字 · 记录容量及淘汰规则 | `Game/Stage/PopupNumber/PopupNumber.{h,cpp}` | `th04/main/pointnum/pointnum[bss].asm:12` |
| #14 | `fixed` | Batch 3 | 计分浮字 · Bomb 倍分标记 | `StageResource.{h,cpp}, PopupNumber.{h,cpp}, Chara.cpp` | `th04_main.asm:25462` |
| #15 | `fixed` | Batch 3 | 计分浮字 · 到期和上边界 | `Game/Stage/PopupNumber/PopupNumber.cpp` | `th04/main/pointnum/inv_upd.asm:73` |
| #16 | `fixed` | Batch 3 | HUD · 通知浮字显示时间 | `Game/Stage/TextOverlay/TextOverlay.cpp` | `th04/main/hud/overlay.cpp:409` |
| #17 | `fixed` | Batch 8 | 对话 · 对话脚本震动的作用范围 | `Dialogue.{h,cpp}, Stage.cpp` | `th04/main/dialog/dialog.cpp:64` |
| #18 | `fixed` | Batch 4B | 选人 · 方向、确认和取消的同帧优先级 | `Game/SelectCharaScreen/SelectCharaScreen.cpp` | `th04/m_char.cpp:490` |
| #19 | `fixed` | Batch 8 | 音乐室 · 再次进入时的粒子状态 | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th04/op_music.cpp:1` |
| #20 | `fixed` | Batch 8 | 音乐室 · 粒子随机数 | `Game/MusicRoom/MusicRoom.cpp` | `th02/op/m_music.cpp:362` |
| #21 | `fixed` | Batch 8 | 音乐室 · 换曲后的曲评渐入 | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th02/op/m_music.cpp:555` |
| #22 | `fixed` | Batch 4B | 排行榜 · 九位数分数导入 | `Game/GlobalVariableAndStatistics.cpp` | `th04/hiscore/view.cpp:160` |
| #23 | `by-design` | Batch 0 | 音效 · Windows 蜂鸣器模式走 FM 音效 | `portable/Platform.cpp, desktop/pmd_synth.cpp` | `th04/snd_se.cpp:1` |
| #24 | `fixed` | Batch 1 | 一面 Boss · 出场后的三圈弹幕初始角度 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20339` |
| #25 | `fixed` | Batch 1 | 一面 Boss · 第二阶段移动速度与落点精度 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19744` |
| #26 | `fixed` | Batch 1 | 一面 Boss · 第二阶段初次选招与重复选招 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20333` |
| #27 | `fixed` | Batch 5 | 杂兵脚本 · 0x23 写入发射点时的上一帧坐标 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12861` |
| #28 | `fixed` | Batch 5 | 杂兵脚本 · 0x2C 自动射击间隔下限 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12927` |
| #29 | `fixed` | Batch 3 | 自机与自机弹 · 中弹时魔理沙 A 型激光收束 | `CharaBullet.{h,cpp}, Chara.cpp` | `th04_main.asm:7396` |
| #30 | `fixed` | Batch 3 | 自机与自机弹 · 最后一命的 Miss 闪屏 | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:7322` |
| #31 | `fixed` | Batch 4A | 自机与自机弹 · 被 Boss 附属物吸收的子弹缺少命中分 | `BossStage3.cpp, BossStage4.cpp` | `th04_main.asm:23319` |
| #32 | `fixed` | Batch 3 | Bomb 与圆环 · 自机 Bomb 的圆环和 Boss 特效不共享池 | `Chara.{h,cpp}, Circle.{h,cpp}` | `th04_main.asm:6485` |
| #33 | `fixed` | Batch 3 | HUD · 原生中 Boss 与 Boss 血条换算 | `Boss.cpp, MidBoss.cpp` | `th04/main/hud/hp.cpp:10` |
| #34 | `fixed` | Batch 0 | 背景 · 四面地毯的光照写入范围 | `Game/Stage/Background/Background.{h,cpp}` | `th04/main/stage/stages.cpp:145` |
| #35 | `fixed` | Batch 9 | 结局脚本 · 定时等待前的文字框转场耗时 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:486` |
| #36 | `fixed` | Batch 9 | 结局脚本 · 音乐淡出命令的实现 | `Ending.cpp, desktop_host.{hpp,cpp}, Platform.cpp, Audio.hpp` | `th03/cutscene/cutscene.cpp:724` |
| #37 | `fixed` | Batch 4A | 二面 Boss · 双侧射线的槽位和弹幕生成次序 | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:18805` |
| #38 | `fixed` | Batch 4B | 一面中 Boss · 致死一击的音效请求 | `Game/Stage/MidBoss/MidBossStage1.cpp` | `th04_main.asm:10503` |
| #39 | `fixed` | Batch 4B | 标题／设置 · 同帧移动和确认 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:367` |
| #40 | `fixed` | Batch 8 | 标题／设置 · SE 关闭立即生效 | `GlobalVariableAndStatistics.{h,cpp}, TitleScreen.cpp, portable/Platform.cpp` | `th04/op/m_main.cpp:504` |
| #41 | `fixed` | Batch 4B | 成绩登记 · 同帧方向键与输入字符 | `Game/HighScoreScreen/HighScoreScreen.cpp` | `th04_maine.asm:2541` |
| #42 | `fixed` | Batch 3 | 道具 · Miss 掉落池满时仍消耗随机数 | `Item.{h,cpp}, Chara.cpp` | `th04/main/item/miss_add.asm:41` |
| #43 | `fixed` | Batch 3 | 道具／HUD · Dream 拾取浮字使用黄字 | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:25280` |
| #44 | `fixed` | Batch 3 | 道具／HUD · 单关点道具数超过 255 | `Game/Stage/Chara/Chara.cpp` | `th04_main.asm:25359` |
| #45 | `fixed` | Batch 3 | 敌弹 · 随机速度弹的减速终值 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/add.cpp:363` |
| #46 | `fixed` | Batch 6 | Extra 幻月 · 第四阶段心形弹使用了 TH05 精确直线运动 | `Game/Stage/Boss/BossStageEx.{h,cpp}` | `th04_main.asm:28446` |
| #47 | `fixed` | Batch 3 | 敌弹 · 旧特殊弹是否沿用后来写入的转向上限 | `Game/Stage/EnemyBullet/EnemyBullet.{h,cpp}` | `th04/main/bullet/update.cpp:61` |
| #48 | `fixed` | Batch 1 | 一面 Boss Orange · 第四阶段回中、蓄力与开火时机 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20487` |
| #49 | `fixed` | Batch 1 | 一面 Boss Orange · 第四阶段小弹的起始角与难度弹量 | `Game/Stage/Boss/BossStage1.{h,cpp}` | `th04_main.asm:20055` |
| #50 | `fixed` | Batch 1 | 一面 Boss Orange · 第四阶段追加大弹的出射角 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20214` |
| #51 | `fixed` | Batch 6 | 六面 Boss 幽香 · 追踪十字的出界与击破动画状态 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:20796` |
| #52 | `fixed` | Batch 4A | 六面 Boss 幽香 · 追踪十字和分身的伤害分遗漏 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:20854` |
| #53 | `verified-already-equal` | Pass 11 | 四面中 Boss · 模式 0 连射音效复核通过 | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04_main.asm:11894` |
| #54 | `fixed` | Batch 6 | 六面 Boss 背景 · 入场棋盘首次出现的格线位置 | `Game/Stage/Boss/BossStage6.{h,cpp}` | `th04_main.asm:9590` |
| #55 | `fixed` | Batch 4A | 六面 Boss 背景 · 入场切攻击这一帧的背景图形 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:9580` |
| #56 | `fixed` | Batch 9 | 关卡与结局调色板 · PaletteTone 的颜色换算 | `CommonFunctionGraphic.{h,cpp}, Stage.cpp, StageResource.{h,cpp}, Ending.cpp` | `libs/master.lib/palette_show.asm:55` |
| #57 | `fixed` | Batch 9 | 结局解释器 · \vp 的显示页语义 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:705` |
| #58 | `fixed` | Batch 9 | 结局解释器 · \@ 后恢复文字框底图的行为 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:619` |
| #59 | `fixed` | Batch 9 | 结局解释器 · \g 震屏的边缘回绕 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:745` |
| #60 | `fixed` | Batch 4A | 四面灵梦 · 第八阶段对向蓝球变成普通减速弹 | `Game/Stage/Boss/BossStage4.{h,cpp}` | `th04_main.asm:27147` |
| #61 | `fixed` | Batch 4A | 四面魔理沙 · 无使魔时模式 4 的红球漏难度调参 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:15893` |
| #62 | `fixed` | Batch 4A | 四面魔理沙 · 模式 6 从两壁与顶部发出的星弹会额外减速 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:16196` |
| #63 | `fixed` | Batch 4A | 四面魔理沙 · 模式 1 无使魔四扇的发射顺序 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:15432` |
| #64 | `fixed` | Batch 4A | Extra 幻月 · 阶段 2–6 的波动起始角提前一格 | `Game/Stage/Boss/BossStageEx.{h,cpp}` | `th04_main.asm:10024` |
| #65 | `fixed` | Batch 4A | Extra 击破 · 结算达到第 416 帧时等待分数追上 | `Game/Stage/Boss/BossStageEx.cpp` | `th04/main/boss/boss.cpp:320` |
| #66 | `fixed` | Batch 0 | 四面与 Extra Boss 击破 · 大爆炸头 12 帧的场地震动 | `PlayfieldShake.{h,cpp}, Stage.{h,cpp}` | `th04_main.asm:16812` |
| #67 | `fixed` | Batch 6 | 三面 Boss 背景 · Elly 提前把索引 0 改成蓝色 | `BossStage3.cpp, StageResource.{h,cpp}` | `th04_main.asm:24151` |
| #68 | `fixed` | Batch 6 | Extra Boss 背景 · CDG 内部索引 0 与画面下方使用同色 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:1427` |
| #69 | `fixed` | Batch 9 | 结局图片 · 即刻清空图片区写死黑色 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:849` |
| #70 | `fixed` | Batch 9 | 结局图片 · \== 完成后多停一个脚本更新 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:910` |
| #71 | `fixed` | Batch 9 | 结局图片 · \== 的缺省和超范围象限取值 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:849` |
| #72 | `fixed` | Batch 9 | Staff Roll · 卡片退场后留给下一段的旋转角 | `Game/ED/Ending.cpp` | `th04_maine.asm:509` |
| #73 | `fixed` | Batch 9 | Staff Roll · 淡入淡出的 VSync 对齐与静态节拍交接 | `Game/ED/Ending.cpp` | `th04_maine.asm:720` |
| #74 | `fixed` | Batch 8 | 普通关结算 · Bomb Extend 闪烁的时钟 | `Game/Stage/Summary/Summary.cpp` | `th04_main.asm:24933` |
| #75 | `fixed` | Batch 3 | 敌弹云状起手 · 非蓝系弹的云图颜色 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9759` |
| #76 | `fixed` | Batch 3 | 敌弹云状起手 · 场地边缘按弹心剔除 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9737` |
| #77 | `fixed` | Batch 3 | 敌弹绘制 · 同类弹的槽位覆盖顺序 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9729` |
| #78 | `fixed` | Batch 8 | 标题入场 · 转入标题底图时省略全白状态 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/title.cpp:78` |
| #79 | `fixed` | Batch 8 | 启动 Logo · 按键快进时的黑场退出帧 | `Game/OP/Opening.cpp` | `th04/zunsoft.asm:422` |
| #80 | `safe-ub` | Batch 3 | 自机弹分配 · 接近满池时使用不同的扫描终止条件 | `Game/Stage/CharaBullet/CharaBullet.cpp` | `th04/main/player/shots_add.asm:6` |
| #81 | `fixed` | Batch 5 | 杂兵脚本 · 0x8F 把显存偏移解释成素材编号 | `Enemy.cpp, Background.{h,cpp}` | `th04_main.asm:13164` |
| #82 | `fixed` | Batch 5 | 杂兵绘制 · 受击闪白标记的清除时点 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:17146` |
| #83 | `fixed` | Batch 8 | 对话文字 · 字形按对话框边界裁掉 | `Game/Stage/Dialogue/Dialogue.cpp` | `th04/main/dialog/dialog.cpp:221` |
| #84 | `fixed` | Batch 8 | 对话图层 · 立绘替换不能覆盖先前的脚本贴图 | `Game/Stage/Dialogue/Dialogue.{h,cpp}` | `th04/main/dialog/dialog.cpp:79` |
| #85 | `fixed` | Batch 8 | 对话图层 · 释放 CDG 时立即隐藏两张立绘 | `Dialogue.cpp, StageResource.cpp` | `th04/main/dialog/dialog.cpp:79` |
| #86 | `by-design` | Batch 0 | 对话等待 · 按住 Ctrl 跳过释放及重新确认 | `Game/Stage/Dialogue/Dialogue.cpp` | `th04/main/dialog/dialog.cpp:144` |
| #87 | `fixed` | Batch 8 | 对话调色板 · 白入时序和零等待参数 | `Game/Stage/Dialogue/Dialogue.{h,cpp}` | `th04/main/dialog/dialog.cpp:53` |
| #88 | `fixed` | Batch 4A | 六面 Boss 背景 · 奇数状态漏写调色板蓝通道 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:9063` |
| #89 | `fixed` | Batch 4A | 六面 Boss 背景 · 背景图形改用颜色 9 提前一帧 | `Game/Stage/Boss/BossStage6.{h,cpp}` | `th04_main.asm:9059` |
| #90 | `by-design` | Batch 0 | 六面 Boss 背景 · 额外支持全图 CDG 覆盖棋盘 | `BossStage6.cpp, StageResource.cpp` | `th04_main.asm:9546` |
| #91 | `fixed` | Batch 3 | 火花绘制 · 火花左上角保留子像素 | `Game/Stage/SparkEffect/SparkEffect.cpp` | `th04/main/sparks.asm:62` |
| #92 | `fixed` | Batch 3 | 聚气尾迹 · 第 4 帧重新指定颜色 | `Game/Stage/GatherEffect/GatherEffect.{h,cpp}` | `th04/main/gather.cpp:19` |
| #93 | `fixed` | Batch 3 | 聚气出弹 · 聚完后的共用敌弹模板 | `GatherEffect.cpp, EnemyBullet.{h,cpp}` | `th04/main/gather.cpp:85` |
| #94 | `fixed` | Batch 4A | 小爆炸 · 普通共用实现满池时丢弃新爆炸 | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/explode.cpp:19` |
| #95 | `fixed` | Batch 4A | 一面与 Extra 小爆炸 · 图样从原版 68 换成 164 | `Game/Stage/Boss/Boss.cpp` | `th04/sprites/main_pat.h:52` |
| #96 | `fixed` | Batch 4A | 一面与 Extra 小爆炸 · 生成当帧已扩大一个半径步长 | `Boss.cpp, BossStage1.cpp, BossStageEx.cpp` | `th04/main/boss/explode_small.asm:8` |
| #97 | `fixed` | Batch 4A | 关底大爆炸 · 一面、四面与 Extra 用同一圆形扩张 | `Boss.{h,cpp}, BossStage1/4/Ex.cpp` | `th04_main.asm:16793` |
| #98 | `fixed` | Batch 4A | 关底大爆炸 · 一面、四面与 Extra 闪白的起相和时长 | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/explode.cpp:145` |
| #99 | `fixed` | Batch 4A | 二、三、五、六面爆炸 · 小爆炸和大爆炸使用同一宽松裁剪 | `Boss.cpp, BossStage2.cpp` | `th04/main/boss/explode.cpp:85` |
| #100 | `fixed` | Batch 4A | Extra 大爆炸 · 启动时另生成一轮小爆炸 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18334` |
| #101 | `fixed` | Batch 7 | BFT 图样 · 透明色固定为索引 0 | `Game/Stage/StageResource.cpp` | `libs/master.lib/super_entry_bfnt.asm:86` |
| #102 | `fixed` | Batch 7 | BFT 图样 · 内嵌调色板只跳过字节 | `Game/Stage/StageResource.cpp` | `libs/master.lib/super_entry_bfnt.asm:100` |
| #103 | `by-design` | Batch 0 | BFT 图样 · 文件后半截不完整时连完整图样也跳过 | `Game/Stage/StageResource.cpp` | `libs/master.lib/bfnt_entry_pat.asm:117` |
| #104 | `fixed` | Batch 5 | STD 杂兵表 · 计数字节为 0 的记录含义 | `Enemy.cpp, StageResource.cpp` | `th04_main.asm:16967` |
| #105 | `fixed` | Batch 7 | MAP 地块源地址 · 非标准地块地址自动换成第 0 块 | `StageResource.{h,cpp}, Background.{h,cpp}` | `th04/formats/map.hpp:3` |
| #106 | `by-design` | Batch 0 | Boss 入场 BB · 短 BB 文件的处理 | `Game/Stage/StageResource.cpp` | `th04/formats/bb.h:3` |
| #107 | `fixed` | Batch 9 | 关卡调色板 · 显示和淡变缺少硬件 4 位阶梯 | `MPNFile.cpp, StageResource.cpp, CommonFunctionGraphic.{h,cpp}, Stage.cpp` | `th04/formats/mpn_l_i.cpp:10` |
| #108 | `fixed` | Batch 7 | CD2 立绘 · 读入张数由槽位上限限定 | `Game/Stage/StageResource.cpp` | `th04/formats/cdg_load.asm:124` |
| #109 | `fixed` | Batch 7 | CD2 立绘 · 透明位外的颜色位是否参与合成 | `gameLib/th5DatFile/cd2cdg/CD2CDGFile.cpp` | `th04/main/dialog/dialog.cpp:86` |
| #110 | `fixed` | Batch 4B | Extra 解锁 · 未通关值 25 被当成 A 型通关 | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/scoredat/scoredat.hpp:11` |
| #111 | `fixed` | Batch 4B | 默认排行榜 · 占位名字和到达关数表 | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/scoredat/recreate.cpp:30` |
| #112 | `fixed` | Batch 8 | 续关与排行榜 · 继续前的成绩没有登记为 CONTINUE | `Game/Stage/Stage.cpp` | `th04_main.asm:3674` |
| #113 | `by-design` | Batch 0 | 排行榜写回 · 改为另存整个移植版排行榜 | `GlobalVariableAndStatistics.cpp` | `th04/hiscore/score_sv.cpp:8` |
| #114 | `by-design` | Batch 0 | 排行榜修复 · 检测到坏段后的修复范围 | `GlobalVariableAndStatistics.cpp` | `th04/hiscore/score_ld.cpp:84` |
| #115 | `by-design` | Batch 0 | 首次启动设置 · 跳过初次设置页面及 FM26 默认项 | `GlobalVariableAndStatistics.cpp, SchemeSwitcher.cpp` | `th04/res_huma.cpp:17` |
| #116 | `fixed` | Batch 4B | MIKO.CFG 导入 · 越界音频档位保留移植默认值 | `Game/GlobalVariableAndStatistics.cpp` | `th04/formats/cfg.cpp:31` |
| #117 | `by-design` | Batch 0 | 设置写回 · 写回时机和常驻字段 | `TitleScreen.cpp, GlobalVariableAndStatistics.cpp` | `th04/op/m_main.cpp:432` |
| #118 | `fixed` | Batch 4B | 设置输入 · 左右同时按只做一次切换 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:488` |
| #119 | `fixed` | Batch 4B | 排行名字登记 · 同帧移动和确认的处理顺序 | `Game/HighScoreScreen/HighScoreScreen.cpp` | `th04_maine.asm:2541` |
| #120 | `by-design` | Batch 0 | 排行榜浏览 · 切难度时从内存切表 | `HighScoreScreen.cpp` | `th04/hiscore/view.cpp:374` |
| #121 | `fixed` | Batch 0 | 四面中 Boss 击破 · 环形爆炸退化为单张中心图样 | `MidBossStage4.cpp, MidBoss.cpp, BossStage2.{h,cpp}` | `th04/main/midboss/m4.cpp:31` |
| #122 | `fixed` | Batch 0 | 一、三面中 Boss 击破 · 共用击破阶段没有 12 帧震动 | `MidBoss.cpp, Stage.{h,cpp}, PlayfieldShake.{h,cpp}` | `th04_main.asm:10538` |
| #123 | `fixed` | Batch 6 | 一、三面中 Boss 爆炸 · 旋转初相由共用变量改成局部计时 | `GlobalVariableAndStatistics.{h,cpp}, MidBoss.cpp, MidBossStage4.cpp, BossStage2.cpp` | `th04_main.asm:1586` |
| #124 | `fixed` | Batch 4B | 一面中 Boss 开盖 · 进入第三阶段时额外显示图样 147 | `Game/Stage/MidBoss/MidBossStage1.cpp` | `th04_main.asm:25743` |
| #125 | `fixed` | Batch 6 | 一面中 Boss 入场 · 舱盖写入对象和当帧可见性 | `Background.{h,cpp}, Stage.cpp` | `th04_main.asm:367` |
| #126 | `fixed` | Batch 4B | 三面中 Boss 击破 · 爆炸期间停止发表追尾目标 | `Game/Stage/MidBoss/MidBossStage3.cpp` | `th04_main.asm:10727` |
| #127 | `fixed` | Batch 6 | 四面第二次中 Boss · 第 5600 帧阻止刷怪的时点 | `Stage.cpp, MidBossStage4.{h,cpp}` | `th04_main.asm:363` |
| #128 | `fixed` | Batch 6 | 四面中 Boss 攻击 · 模式 2 和 3 用本地角代替共用模板 | `MidBossStage4.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:381` |
| #129 | `fixed` | Batch 4B | 四面中 Boss 入场绘制 · 中心尚在上边界之外时仍画出下沿 | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04/main/midboss/m4.cpp:17` |
| #130 | `fixed` | Batch 0 | 一面中 Boss 爆炸绘制 · 轨道使用浮点坐标并省略逐枚裁剪 | `MidBoss.cpp, BossStage2.{h,cpp}` | `th04_main.asm:8006` |
| #131 | `fixed` | Batch 4A | 三面 Elly 击破 · 中心动画省略两倍放大 | `Game/Stage/Boss/BossStage3.cpp` | `th04_main.asm:8383` |
| #132 | `fixed` | Batch 4A | 二、三面 Boss 击破 · 大爆炸画在自机和自机弹之上 | `BossStage2.cpp, BossStage3.cpp` | `th04_main.asm:388` |
| #133 | `fixed` | Batch 4A | 二、三面 Boss 击破 · 缺少每次更新等待两个 VSync | `OriginalFeatures.{h,cpp}, BossStage2/3.cpp` | `th04_main.asm:419` |
| #134 | `fixed` | Batch 0 | 二、三面 Boss 击破 · 缺少头 12 次更新的场地震动 | `Stage.{h,cpp}, PlayfieldShake.{h,cpp}` | `th04_main.asm:403` |
| #135 | `fixed` | Batch 6 | 二面 Kurumi 入场 · HP 渐满阶段省略全局索引 0 的红色 | `BossStage2.cpp, StageResource.{h,cpp}` | `th04_main.asm:8666` |
| #136 | `fixed` | Batch 4A | 二面 Kurumi 双侧射线 · 普通双侧招式的两道预告环顺序 | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:18783` |
| #137 | `fixed` | Batch 6 | 二面 Kurumi 射线末端 · 过阶段后从私有快照读取弹组 | `BossStage2.{h,cpp}, EnemyBullet.{h,cpp}` | `th04_main.asm:381` |
| #138 | `fixed` | Batch 4A | 二面 Kurumi 射线绘制 · 射线端点保留子像素且晚于自机绘制 | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:388` |
| #139 | `fixed` | Batch 4A | 三面 Elly 模式 6 · 首轮调参改为每轮重新调参 | `Game/Stage/Boss/BossStage3.{h,cpp}` | `th04_main.asm:23993` |
| #140 | `fixed` | Batch 6 | 三面 Elly 模式 4 · 两向蓝色正向云弹失去共用模板状态 | `BossStage3.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:382` |
| #141 | `fixed` | Batch 1 | 一面 Orange 入场 · 三圈小弹附加角被改为 0、5、10 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20339` |
| #142 | `fixed` | Batch 1 | 一面 Orange 入场 · BB 阶段的受弹半宽从 16 扩为 24 像素 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20326` |
| #143 | `fixed` | Batch 1 | 一面 Orange 第二阶段 · 随机直线运动变成向整像素目标做缓动 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19742` |
| #144 | `fixed` | Batch 1 | 一面 Orange 第二阶段 · 模式在第 118、128 帧交接的区别 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19866` |
| #145 | `fixed` | Batch 1 | 一面 Orange 旋转双环 · 随机旋向、对径和难度弹量改写 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19815` |
| #146 | `fixed` | Batch 1 | 一面 Orange 双扇弹 · 锁定瞄准改成逐轮跟踪，并重复调参 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19887` |
| #147 | `fixed` | Batch 1 | 一面 Orange 双侧小弹环 · 初角重置且右侧弹量二次调参 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:19992` |
| #148 | `fixed` | Batch 1 | 一面 Orange 第四阶段 · 追加白色大弹继承的难度发射组丢失 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20180` |
| #149 | `fixed` | Batch 1 | 一面 Orange 击破 · 回中阶段触发击破和退场运动遗漏 | `Game/Stage/Boss/BossStage1.cpp` | `th04_main.asm:20533` |
| #150 | `fixed` | Batch 6 | 一面 Orange 背景 · 入场蓝色及末段红色只绑定背景填色 | `BossStage1.cpp, StageResource.{h,cpp}` | `th04_main.asm:20270` |
| #151 | `fixed` | Batch 6 | 五面幽香 背景 · 灰底和红底的索引 0 没有提交给全局调色板 | `BossStage5.cpp, StageResource.{h,cpp}` | `th04_main.asm:14373` |
| #152 | `fixed` | Batch 4A | 一、五面 Boss 击破 · 缺少大爆炸的前 12 帧震动及双 VSync 节拍 | `OriginalFeatures.{h,cpp}, Boss.cpp, BossStage5.cpp, Stage.cpp` | `th04_main.asm:419` |
| #153 | `fixed` | Batch 4A | 六面追踪十字 · 无敌剩 1 帧时丢失接触命中 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:378` |
| #154 | `fixed` | Batch 6 | 六面幽香及分身 · 受击着色由红色位面改成红通道乘色 | `2DImage.{h,cpp}, StageResource.{h,cpp}, BossStage6.cpp` | `th04_main.asm:8208` |
| #155 | `fixed` | Batch 6 | 六面幽香及分身 · 受击闪烁由绘制消费改成逻辑推进 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:8208` |
| #156 | `fixed` | Batch 6 | 六面幽香末段 · 分离全局弹模板和局部双环角状态 | `BossStage6.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:22379` |
| #157 | `fixed` | Batch 2 | 六面幽香双激光 · 激光绘制移到玩家角色和玩家弹之后 | `Game/Stage/Laser/Laser.{h,cpp}, Stage.cpp` | `th04_main.asm:388` |
| #158 | `fixed` | Batch 4A | 六面幽香击破 · 进入大爆炸当帧跳过自定义实体更新 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:22979` |
| #159 | `fixed` | Batch 4A | 六面幽香击破 · 大爆炸缺少原版震动和双 VSync 节拍 | `OriginalFeatures.{h,cpp}, BossStage6.cpp, Stage.cpp` | `th04_main.asm:419` |
| #160 | `verified-already-equal` | Batch 5 | 杂兵脚本 · 受限随机瞄准弹组的停止条件（撤回） | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/add.cpp:267` |
| #161 | `safe-ub` | Batch 0 | 杂兵脚本 · 保留及超出表范围的指令统一移除敌机 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12568` |
| #162 | `fixed` | Batch 5 | 杂兵脚本 · 单帧即时指令上限截断长循环 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13174` |
| #163 | `fixed` | Batch 5 | 杂兵脚本 · 0x8B 相对位移失去 16 位坐标回绕 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13102` |
| #164 | `safe-ub` | Batch 0 | 杂兵脚本 · 0x85 将零动画间隔强制改为一帧 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:13037` |
| #165 | `fixed` | Batch 5 | 杂兵绘制 · 重画同一年龄时额外阻止推进动画格 | `Game/Stage/Enemy/Enemy.{h,cpp}` | `th04/main/enemy/render.asm:23` |
| #166 | `fixed` | Batch 5 | 杂兵槽位 · 复用时清掉上次弹图样并重译出生样式 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12808` |
| #167 | `fixed` | Batch 5 | 杂兵发射 · BST_GATHER_ONLY 且图样零时选错弹池 | `Enemy.cpp, EnemyBullet.{h,cpp}` | `th04_main.asm:12805` |
| #168 | `fixed` | Batch 5 | 杂兵出界 · 超大坐标进入有效范围的判定位宽不同 | `Game/Stage/Enemy/Enemy.h` | `th04_main.asm:12475` |
| #169 | `fixed` | Batch 2 | 粗激光碰撞 · 无敌剩 1 帧时未保留接触标记 | `Game/Stage/Laser/Laser.cpp` | `th04_main.asm:378` |
| #170 | `fixed` | Batch 2 | 五面幽香粗激光 · 进入大爆炸立即清掉仍活跃的光束 | `Game/Stage/Boss/BossStage5.cpp, Laser.cpp` | `th04_main.asm:3964` |
| #171 | `fixed` | Batch 2 | 五面与 Extra 粗激光 · 光束与玩家、玩家弹的叠放顺序互换 | `Game/Stage/Laser/Laser.{h,cpp}, Stage.cpp` | `th04_main.asm:388` |
| #172 | `fixed` | Batch 2 | Extra 幻月落弹预告 · 十六根预告线与粗激光的绘制次序互换 | `Game/Stage/Boss/Boss.h, BossStageEx.{h,cpp}, Stage.cpp` | `th04_main.asm:10140` |
| #173 | `fixed` | Batch 2 | Extra 幻月落弹预告 · 分列 X 交给绘制前没有取整 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:10169` |
| #174 | `fixed` | Batch 10 | DAT 成员加载 · 一个未用成员的读取失败能够中止整包加载 | `gameLib/th5DatFile/th5DatFile.cpp` | `libs/master.lib/pfint21.asm:114` |
| #175 | `fixed` | Batch 10 | DAT 成员查找 · 目录成员必须是大写才能匹配查询 | `gameLib/th5DatFile/th5DatFile.cpp` | `th03/formats/pfopen.asm:120` |
| #176 | `fixed` | Batch 10 | DAT 成员查找 · 缺失成员时不搜索同名独立资源 | `gameLib/th5DatFile/th5DatFile.{h,cpp}, portable/Game.cpp` | `libs/master.lib/pfint21.asm:300` |
| #177 | `fixed` | Batch 10 | DAT 生命周期 · Windows 启动要求两包同时可读 | `portable/Game.cpp` | `th04/op/m_main.cpp:572` |
| #178 | `fixed` | Batch 10 | 音频资源查找 · 跨归档和扩展名回退 | `gameLib/CommonFunction/CommonFunctionMusicSE.cpp` | `th04/snd/load.cpp:38` |
| #179 | `fixed` | Batch 10 | DAT 流式适配器 · 连续 Childfread 不推进成员游标 | `gameLib/th5DatFile/th5DatFile.cpp` | `libs/master.lib/pfread.asm:45` |
| #180 | `fixed` | Batch 12 | 标题与设置 · 同时按上下只走上方向 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:283` |
| #181 | `fixed` | Batch 12 | 设置菜单 · 同帧左右或取消会改变选项提交顺序 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:466` |
| #182 | `fixed` | Batch 12 | 标题演示 · 空闲达到 640 的当次就请求切换 | `Game/TitleScreen/TitleScreen.cpp` | `th04/op/m_main.cpp:631` |
| #183 | `fixed` | Batch 12 | 选人及射击型 · 光标刷新省去两次显存页同步等待 | `Game/SelectCharaScreen/SelectCharaScreen.{h,cpp}` | `th04/m_char.cpp:492` |
| #184 | `fixed` | Batch 12 | 续关确认 · 得分追加残机进度在续关后继续累计 | `Game/Stage/Stage.cpp` | `th04_main.asm:3674` |
| #185 | `fixed` | Batch 12 | 续关转场 · 恢复状态改到两段转场结束后才提交 | `Game/Stage/Stage.{h,cpp}` | `th04_main.asm:3517` |
| #186 | `fixed` | Batch 12 | 续关拒绝 · 跳过拒绝后的覆盖动画并改用共用退出节拍 | `Game/Stage/Stage.{h,cpp}` | `th04_main.asm:3517` |
| #187 | `fixed` | Batch 12 | 音乐室 · 方向、确认及取消的同帧顺序 | `Game/MusicRoom/MusicRoom.cpp` | `th02/op/m_music.cpp:857` |
| #188 | `fixed` | Batch 12 | 音乐室 · 换曲和离开省去原版的音频淡出请求 | `Game/MusicRoom/MusicRoom.{h,cpp}` | `th02/op/m_music.cpp:956` |
| #189 | `fixed` | Batch 12 | 自动演示输入 · 单按 Shift 或 Ctrl 也会退出演示 | `Game/Original/OriginalFeatures.cpp` | `th04/main/demo.cpp:46` |
| #190 | `fixed` | Batch 12 | 自动演示入场 · 关卡开场图等待期间可提前退出 | `Game/Stage/Stage.cpp` | `th04_main.asm:320` |
| #191 | `fixed` | Batch 12 | 自动演示结束 · 按键与录制结束改走 50 次更新的共用淡出 | `Game/Stage/Stage.{h,cpp}` | `th04/main/demo.cpp:46` |
| #192 | `fixed` | Batch 12 | 自动演示对话 · 原版等实时按键，移植自动快进 | `Game/Stage/Stage.cpp` | `th04_main.asm:351` |
| #193 | `fixed` | Batch 12 | 自动演示对话 · 开启对话那次更新可能丢掉已取的录制输入 | `Game/Original/OriginalFeatures.{h,cpp}, Game/Stage/Stage.{h,cpp}` | `th04/main/demo.cpp:52` |
| #194 | `fixed` | Batch 12 | 演示文字层 · DEMO PLAY 以舞台帧重建硬件闪烁及可见状态 | `Game/Stage/TextOverlay/TextOverlay.{h,cpp}, Dialogue.cpp, Stage.cpp` | `th04/main/hud/overlay.cpp:145` |
| #195 | `fixed` | Batch 11 | Extra 幻月第 4 阶段 · 超时追加环会覆盖下一次扩宽扇使用的模板 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28542` |
| #196 | `fixed` | Batch 11 | 四面等关底的特殊敌弹 · 加速量和转向次数共用一个字节 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04/main/bullet/update[bss].asm:2` |
| #197 | `fixed` | Batch 11 | 正常通关随机数 · 下一关填随机环时重置 PRNG 起点 | `Game/Original/OriginalFeatures.{h,cpp}, Game/Stage/Stage.cpp` | `th04_main.asm:301` |
| #198 | `fixed` | Batch 13 | 结局图片转场 · 转场开始后按取消键可跳过余下遮罩 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:913` |
| #199 | `fixed` | Batch 13 | Staff Roll · 换页和卡片读入相对于音乐的时点 | `Game/ED/Ending.{h,cpp}` | `th04_maine.asm:718` |
| #200 | `fixed` | Batch 11 | 普通关底 Boss 奖分 · 每单位从 1,280 变成 1,000 | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/boss.hpp:13` |
| #201 | `fixed` | Batch 11 | 普通关底 Boss 奖分浮字 · 省略横向坐标钳位 | `Game/Stage/Boss/Boss.cpp` | `th04/main/midboss/defeat.cpp:12` |
| #202 | `fixed` | Batch 11 | 火花跨关初始化 · 原版只清火花槽游标的低字节 | `Game/Stage/Stage.cpp` | `th04_main.asm:320` |
| #203 | `fixed` | Batch 11 | 计分浮字 · 整串数字相对中心右移 4 像素 | `Game/Stage/PopupNumber/PopupNumber.cpp` | `th04/main/pointnum/render.asm:43` |
| #204 | `fixed` | Batch 11 | 六面幽香背景／Bomb · Bomb 遮住背景时仍推进图形状态和取数 | `Game/Stage/Chara/Chara.h, Game/Stage/Stage.cpp` | `th04_main.asm:365` |
| #205 | `fixed` | Batch 11 | 六面幽香背景 · 状态 10 和 11 的图形回到中央后起速太慢 | `Game/Stage/Boss/BossStage6.cpp` | `th04_main.asm:8946` |
| #206 | `fixed` | Batch 11 | 灵梦 A 型跨关追踪弹 · 首次射击重新瞄向 (0,0) 并可能多取随机数 | `Game/Stage/Stage.cpp` | `th04_main.asm:322` |
| #207 | `fixed` | Batch 11 | 魔理沙 A 型跨关激光 · 首帧激光弹圈改用新关自机位置 | `Game/Stage/Chara/Chara.h, Game/Stage/Stage.cpp` | `th04_main.asm:324` |
| #208 | `fixed` | Batch 11 | 自机弹绘制 · 普通弹和命中动画保留子像素坐标 | `Game/Stage/CharaBullet/CharaBullet.cpp` | `th04_main.asm:7073` |
| #209 | `safe-ub` | Batch 13 | 结局剧本结束 · 灵梦 B 好结局的文件末尾只有半条命令 | `Game/ED/Ending.cpp` | `th04/end/entry.cpp:63` |
| #210 | `fixed` | Batch 13 | 结局文字框等待 · Shift 本身会确认或阻止松键 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:158` |
| #211 | `fixed` | Batch 13 | 结局瞬时亮度 · 白闪和下一条整图覆盖之间多一次更新边界 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:716` |
| #212 | `fixed` | Batch 13 | 结局脚本淡变 · 黑入、黑出和白入的首个亮度档缺少 VSync 对齐 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:655` |
| #213 | `fixed` | Batch 13 | 关卡转入结局 · 进入 MAINE 前的黑出启动时点和长度不同 | `Game/Stage/Boss/Boss.cpp, BossStageEx.cpp, Stage.cpp` | `th04/main/boss/boss.hpp:157` |
| #214 | `fixed` | Batch 11 | 结局评价 · 漏道具后的气合补正改用宿主随机数状态 | `Game/Original/OriginalFeatures.cpp` | `th04_maine.asm:1097` |
| #215 | `fixed` | Batch 14 | Staff Roll · 启用 BGM 但 STAFF 曲目无法载入时的节拍门槛 | `Game/ED/Ending.cpp` | `th04_maine.asm:717` |
| #216 | `fixed` | Batch 14 | Boss 掉落 · Windows MinGW 构建互换 X、Y 的随机偏移 | `Game/Stage/Boss/Boss.cpp` | `th04/main/boss/boss.cpp:113` |
| #217 | `safe-ub` | Batch 14 | 二面 Kurumi／敌弹环组 · Easy 最低发挥值触发的零弹量 | `Game/Stage/Boss/BossStage2.cpp, EnemyBullet.cpp` | `th04_main.asm:600` |
| #218 | `fixed` | Batch 14 | 结局文字时序 · 文字遮罩或定时等待开始后仍可用 Esc 跳过 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:486` |
| #219 | `fixed` | Batch 14 | 原版轨迹输入 · 数字小键盘的独立斜向位传到 Windows 后未参与移动 | `Game/Stage/Chara/Chara.cpp` | `th04/hardware/input_s.asm:71` |
| #220 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–2） · 相反方向由后写方向覆盖 | `Game/Stage/Chara/Chara.cpp, Game/Replay.cpp` | `th04_main.asm:7412` |
| #221 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–2） · 擦弹的区域和无敌筛选沿用旧规则 | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04/main/bullet/update.cpp:215` |
| #222 | `by-design` | Batch 14 | 旧 Windows 回放（战斗修订 0–1） · Orange 入场环弹使用浮点角和正向分配 | `Game/Stage/Boss/BossStage1.cpp, EnemyBullet.cpp` | `th04_main.asm:20339` |
| #223 | `fixed` | Batch 14 | 二面 Kurumi 超时退场 · 大爆炸开始时提前隐藏残余血条 | `Game/Stage/Boss/BossStage2.cpp` | `th04_main.asm:19613` |
| #224 | `fixed` | Batch 14 | 四面第一次中 Boss · 带血离场时血条提前消失 | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04_main.asm:12344` |
| #225 | `fixed` | Batch 14 | HUD 最高分通知 · 首次追平或超过最高分时没有原版通知 | `Game/Stage/Stage.{h,cpp}, TextOverlay.{h,cpp}` | `th04_main.asm:4305` |
| #226 | `fixed` | Batch 14 | 关卡分数步进 · 本帧得分到下一次关卡更新才开始滚动 | `Game/Stage/Stage.cpp` | `th04_main.asm:383` |
| #227 | `fixed` | Batch 14 | 六面与 Extra 结局计分 · 结局登记包含原版尚未入账的余额 | `Game/Stage/Stage.cpp` | `th04_main.asm:25159` |
| #228 | `fixed` | Batch 14 | 关卡切换／Dream · 上一关的 Dream 加分带进下一关 | `Game/Stage/Stage.{h,cpp}, Chara.cpp, Summary.cpp` | `th04_main.asm:319–325` |
| #229 | `fixed` | Batch 14 | 同关续关／Dream · 固定把原版暂时保留的 Dream 加分归零 | `Game/Stage/Stage.{h,cpp}, Chara.cpp, Summary.cpp` | `th04_main.asm:7292–7303` |
| #230 | `by-design` | Batch 14 | 旧 Windows 回放／道具吸附 · Bomb 拉取方向用浮点角截断 | `Game/Stage/Item/Item.cpp, Game/Replay.cpp` | `th04_main.asm:25619–25632` |
| #231 | `fixed` | Batch 14 | Staff Roll 卡片散开 · 横向散开的两层改为上下移动 | `Game/ED/Ending.cpp` | `th04_maine.asm:339–443` |
| #232 | `fixed` | Batch 14 | Staff Roll 卡片散开 · 逐位面横坐标被吸附到 8 像素网格 | `Game/ED/Ending.cpp` | `th04_maine.asm:94–119` |
| #233 | `fixed` | Batch 15 | 成绩评价与庆祝画面 · 单按 Shift 或 Ctrl 能确认离开 | `Game/Original/OriginalScenes.cpp` | `th04/end/entry.cpp:73–87` |
| #234 | `fixed` | Batch 15 | Extra 梦月转幻月／评价统计 · 梦月退场的擦弹累计缺失 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18358–18361` |
| #235 | `fixed` | Batch 15 | 关后评价／关卡到达率 · 停止卷轴后的最后一轮从进度计数中剔除 | `Game/Stage/Stage.cpp` | `th04_main.asm:361–364` |
| #236 | `fixed` | Batch 15 | 关后评价／低速率 · 低速帧的计数判定和采样点不同 | `Game/Original/OriginalFeatures.cpp, Game/Game.cpp` | `th04_main.asm:404–419` |
| #237 | `fixed` | Batch 15 | 杂兵离场／结局评价 · 脚本结束的杂兵被计入击破率分母 | `Game/Stage/Enemy/Enemy.cpp` | `th04_main.asm:12480–12508` |
| #238 | `fixed` | Batch 15 | 关卡音效／杂兵脚本 · 音效提交从画面翻页后移到绘制前 | `Scheme.h, Stage.{h,cpp}, portable/Game.cpp, desktop_host.cpp, Game/Game.cpp` | `th04_main.asm:13045–13049` |
| #239 | `fixed` | Batch 16 | 敌弹绘制／反向云弹 · 生成帧的 16×16 实弹图被跳过 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:378–385` |
| #240 | `fixed` | Batch 16 | 敌弹绘制／普通小弹 · 新入池小弹在移植里提前一轮显示 | `Game/Stage/EnemyBullet/EnemyBullet.{h,cpp}` | `th04_main.asm:378–398` |
| #241 | `fixed` | Batch 16 | 敌弹绘制／弹图重叠 · 16×16 弹的槽位覆盖顺序反向 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9729–9747` |
| #242 | `fixed` | Batch 16 | 奖励清弹／仍处于云态的 16×16 弹 · 冻结中的云图被立即替换成 16×16 奖励图 | `Game/Stage/EnemyBullet/EnemyBullet.cpp` | `th04_main.asm:9734–9794` |
| #243 | `by-design` | Batch 17 | 旧 Windows 回放／四面灵梦加速蓝环 · 加速量在计算本轮位移之前应用 | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:26796–26805` |
| #244 | `by-design` | Batch 17 | 旧 Windows 回放／六面幽香重力弹 · 垂直加速的帧奇偶相反 | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:434–445` |
| #245 | `fixed` | Batch 15 | Extra 梦月、幻月／Boss 对话切换 · 同一首 Boss 曲在对话结束后重新起播 | `Game/Stage/Boss/BossStageEx.cpp` | `th04/main/dialog/dialog.cpp:105–110` |
| #246 | `fixed` | Batch 15 | 四面灵梦、魔理沙及 Extra 梦月、幻月／预爆 · 过早停止写入 Boss 追踪坐标 | `Game/Stage/Boss/BossStage4.cpp, Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:378–383` |
| #247 | `fixed` | Batch 17 | 结局图片转场／执行前已按住 Esc · 首张遮罩仍占用一次更新 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:908–942` |
| #248 | `fixed` | Batch 17 | 结局图片资源／Staff Roll 交接 · 已替换或释放的 PI 仍占用解码内存并反复重传 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:54` |
| #249 | `fixed` | Batch 17 | 结局文字等待／开始前已按住 Esc · 已快进的暂停仍被留到下一次更新处理 | `Game/ED/Ending.{h,cpp}` | `th03/cutscene/cutscene.cpp:486–501` |
| #250 | `fixed` | Batch 17 | 结局有时限的确认等待 · 松键采样当轮即消耗一帧等待 | `Game/ED/Ending.cpp` | `th03/cutscene/cutscene.cpp:156–160` |
| #251 | `fixed` | Batch 17 | 普通及 Extra 开局随机数 · 标题菜单累计值改成系统时间取种 | `GlobalVariableAndStatistics.{h,cpp}, TitleScreen.cpp` | `th04/op/m_main.cpp:631–662` |
| #252 | `fixed` | Batch 17 | 游戏中的成绩档处理／随机数 · 成绩档重建及续关写榜缺少原版直接取数 | `GlobalVariableAndStatistics.{h,cpp}, Stage.cpp` | `th04_main.asm:589–591` |
| #253 | `by-design` | Batch 17 | 旧 Windows 回放／一面 Orange 第三阶段 · Easy 零弹量时两侧随机弹消失 | `Game/Stage/EnemyBullet/EnemyBullet.cpp, Game/Replay.cpp` | `th04_main.asm:20071–20132` |
| #254 | `fixed` | Batch 20 | Extra 幻月阶段 2–6 · 波形逐行横移改用精确 `SinTable7`（`>>7`） | `Game/Stage/Boss/BossStageEx.cpp` | `libs/master.lib/super_wave_put.asm:80–94` |
| #255 | `fixed` | Batch 20 | Extra 梦月入场 · 阶段 0 首帧在 `AdvanceDamage` 前清零炸弹保护 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18059–18135` |
| #256 | `fixed` | Batch 20 | Extra 梦月与幻月 · 受击闪白翻转与伤害清零移入 `DrawBoss` | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:7527–7578,10064–10126` |
| #257 | `fixed` | Batch 21 | 四面灵梦、魔理沙背景 · 索引 0 脉冲同步提交 `SetGlobalPalette0` | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:419–423,16566–16569,27280–27350` |
| #258 | `fixed` | Batch 21 | 四面灵梦冲刺 · 残影改用 `DrawStageObjectImagePlaneOR(0x09)` 置 B+I 位面 | `Game/Stage/Boss/BossStage4.cpp, StageResource.{h,cpp}` | `th04_main.asm:9917–9933` |
| #259 | `fixed` | Batch 21 | 四面灵梦、魔理沙击破 · 中心击破动画改 2× `super_large_put`（64×64） | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:4116–4163,9974–9993` |
| #260 | `fixed` | Batch 21 | 四面魔理沙使魔 · 致死命中当轮击破图样 4 传入 `bit.hit` 白闪 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:4063–4091,15083–15099` |
| #261 | `fixed` | Batch 21 | 四面魔理沙使魔 · 连接线端点算术右移 4 位取整像素 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:4007–4055,15128–15144` |
| #262 | `fixed` | Batch 21 | 四面灵梦与魔理沙 · 过渡进大爆炸当轮继续更新阴阳玉/使魔 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:16794–16826,27827–27859` |
| #263 | `fixed` | Batch 21 | 四面灵梦、魔理沙超时退场 · 大爆炸期间保留 TRAM 残余血条 | `Game/Stage/Boss/BossStage4.cpp` | `th04_main.asm:16783–16826,27800–27859` |
| #264 | `fixed` | Batch 20 | Extra 梦月转幻月 · `StartGengetsu` 保留跨人共享血条 `m_lastDrawnHP` | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:18364–18369,29044–29050` |
| #265 | `fixed` | Batch 21 | 一面中 Boss 舱盖阶段 · 阶段 0 同步推进并显示原生血条 | `Game/Stage/MidBoss/MidBossStage1.cpp` | `th04_main.asm:10353–10357,10540–10541` |
| #266 | `verified-already-equal` | Batch 19 复核 | 一面中 Boss 原生血条 · 高血量时颜色下标超出数组范围（已按当前 0..128 格换算复核不成立，最大下标 4） | `Game/Stage/MidBoss/MidBoss.cpp:49–79` | `th04/main/hud/hp.cpp:10–26` |
| #267 | `fixed` | Batch 21 | 四面第二次中 Boss · 5600 帧重装保留首次逃逸残余血条 | `Game/Stage/MidBoss/MidBossStage4.cpp` | `th04_main.asm:12426–12446` |
| #268 | `fixed` | Batch 20 | 幻月阶段 2 模式 1 · 读写共用 `SharedTemplate()` 保留追加环组别 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28218–28253,28992–29009` |
| #269 | `fixed` | Batch 20 | 幻月阶段 4 模式 0 · 蓄力四层读写共用模板保留追加环覆写 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28445–28486,28992–29009` |
| #270 | `fixed` | Batch 20 | 幻月阶段 4 模式 0 · 持续段仅写出生方式，继承追加环覆写 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28487–28505,28992–29009` |
| #271 | `fixed` | Batch 20 | 幻月阶段 5 模式 0 · 读写共用模板保留追加环与 `128-a`/`a-8` 写回 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28599–28621,28992–29009` |
| #272 | `fixed` | Batch 20 | 幻月阶段 5 模式 1 · 落弹列后保留最右列原点供同帧追加环沿用 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:28732–28769,28992–29009` |
| #273 | `fixed` | Batch 20 | Extra 梦月阶段 2 模式 0 · 读写共用模板，追加环后发 32 发小弹环 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:17655–17703,18034–18046` |
| #274 | `fixed` | Batch 20 | Extra 梦月阶段 2 模式 2 · 持续段不重写 `BT_angle`，继承追加环随机角 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:17740–17786,18034–18046` |
| #275 | `fixed` | Batch 20 | Extra 梦月阶段 2 模式 3 · 持续段不重置组别，追加环后发两组 32 发转向黄球 | `Game/Stage/Boss/BossStageEx.cpp` | `th04_main.asm:17846–17896,18034–18046` |
| #276 | `fixed` | Batch 18 | 四面魔理沙模式 7／Hard · 剩一至两只使魔时，每只切向蓝球从五发变为两发 | `Game/Stage/Boss/BossStage4.cpp:29–43` | `th04_main.asm:624` |
| #277 | `fixed` | Batch 18 | 四面魔理沙无使魔模式 4、7 转模式 11 · 慢转环没有继承上一招最后写入的角度 | `Game/Stage/Boss/BossStage4.cpp:101–107` | `th04_main.asm:15893–15945` |
| #278 | `fixed` | Batch 19 | 五面幽香 Defeat / DrawBackground · 转入大爆炸当轮仍以末段红色填边 | `Game/Stage/Boss/Boss.h:49` | `th04_main.asm:365–383,419–431,1401–1418,8907–8912,14668–14693,25968–25974` |
| #279 | `fixed` | Batch 19 | 结局 ReadFilename / PictureOp / StepScript · 图片和曲名的读取上限与反斜杠处理不同 | `Game/ED/Ending.cpp:48,141–149,263–271,284–292,355,367–368` | `th04/cutscene.cpp:1` |
| #280 | `fixed` | Batch 19 | 结局 PictureOp / StepScript · 移植额外识别大写的图片、淡变和显示子命令 | `Game/ED/Ending.cpp:46,263–281,300–301,316–347,355` | `th04/cutscene.cpp:1` |
| #281 | `fixed` | Batch 19 | 自机／Miss 爆炸 · 爆炸图样使用浮点三角且缺少边界整图裁剪 | `Game/Stage/Chara/Chara.cpp:444–453` | `th04/main/player/render.asm:78–123` |
| #282 | `fixed` | Batch 19 | 自机 Bomb／圆环 · 第 48..80 帧未覆写全局圆环色且第 226 帧未复位 | `Game/Stage/Chara/Chara.cpp:519–529,553–584` | `th04_main.asm:6457,6529,6716` |
| #283 | `fixed` | Batch 19 | 六面幽香背景 · fadeFinished 缺少 8 位无符号回绕 | `Game/Stage/Boss/BossStage6.cpp:786` | `th04_main.asm:9114–9116,9170–9172,9219–9221,9274–9276,9364–9366` |
| #284 | `fixed` | Batch 19 | 六面幽香背景 · 单色背景图形 121..127 未漂白导致乘色混入原色 | `Game/Stage/StageResource.cpp:402–403` | `th04_main.asm:9488` |
| #285 | `fixed` | Batch 19 | 二面 Kurumi、三面 Elly 背景 · 阶段切换当帧残留 1 帧旧索引 0 填边色 | `Game/Stage/Boss/BossStage2.cpp:527,629–631` | `th04_main.asm:383,420–423,19685–19686,24257–24258` |
| #286 | `fixed` | Batch 19 | WebGL 地块图集 · Emscripten 端 m_tileAtlas 未同步全局索引 0 变色与动态合成地块 | `Game/Stage/Background/Background.cpp:79–91,356–374` | `th04_main.asm:420–423` |
| #287 | `fixed` | Batch 19 | 一至五面 Boss 击破对白 · 战后对白前缺少 60% 画面压暗 | `Game/Stage/Boss/Boss.cpp:407–416` | `th04/main/boss/boss.cpp:248–267` |
| #288 | `fixed` | Batch 19 | 跨关状态／敌弹模板 · 连续过关清除了持久的 _bullet_template.BT_angle | `Game/Original/OriginalFeatures.cpp:111` | `th04_main.asm:910–955,8465–8516` |
| #289 | `fixed` | Batch 19 | 关卡调色板加载顺序 · 后加载的 BFT/BMT 调色板会覆盖先加载的关卡 MPN 调色板 | `Game/Stage/StageResource.cpp:142–144,385–392,623–635` | `th04_main.asm:720–860,29592` |
| #290 | `fixed` | Batch 19 | 关卡发挥值周期递增 · playperf_raise(1) 位于分数奖命之后而非之前 | `Game/Stage/Stage.cpp:936–943,1006` | `th04_main.asm:434–476` |
| #291 | `fixed` | Batch 19 | 前端共用菜单输入 · op::Cancel 将 X 键（INPUT_BOMB）当作取消键 | `Game/OP/ScreenSupport.h:22` | `th04/hardware/inputvar.h:14,20` |
| #292 | `fixed` | Batch 19 | 前端开场与菜单 · 未从输入字屏蔽 Shift（0x40）与 Ctrl（0x80） | `Game/OP/Opening.cpp:81` | `th04/hardware/input_s.asm:142–151` |
| #293 | `fixed` | Batch 19 | 前端音效开关 · op::Sound 读取配置 m_seMode 而非运行态 m_activeSeMode | `Game/OP/ScreenSupport.h:24–28` | `th04/op/m_main.cpp:417–430,504–517,544–549` |
| #294 | `fixed` | Batch 19 | 六面全灭坏结局 · EndStage 未置位 endSequence=2 与 complete 导致三处连锁偏差 | `Game/Original/OriginalFeatures.cpp:38,71–72` | `th04_main.asm:1033–1048,3460–3462` |
| #295 | `fixed` | Batch 19 | Easy 通关标记与未入榜保存 · Easy 通关永不置位通关星标，未入榜也不落盘标记 | `Game/SchemeSwitcher.cpp:205–206,235–236` | `th04_maine.asm:2437–2482,2737–2739` |
| #296 | `fixed` | Batch 19 | 排行登记未入榜等待 · 仅认确认/取消且允许连发跳过 | `Game/HighScoreScreen/HighScoreScreen.cpp:125–128,162–165` | `th04_maine.asm:2737–2739` |
| #297 | `fixed` | Batch 19+22 | 排行浏览退出转场 · 已接入退场黑出、返回标题黑入与原生 `CPMDPlayer::FadeOut(1)` | `Game/HighScoreScreen/HighScoreScreen.cpp, TitleScreen.cpp` | `th04/hiscore/view.cpp:419–443` |
| #298 | `fixed` | Batch 19 | 排行登记绘制与清字 · 低速警告阴影与前景交错叠加，黑出前未清 TRAM 字母表 | `Game/HighScoreScreen/HighScoreScreen.cpp:243–258` | `th04_maine.asm:2433–2434,2742–2745` |
| #299 | `fixed` | Batch 19 | 结局评价气合（気合い） · 零道具生成时未优先判相等且随机数种子来源不同 | `Game/Original/OriginalFeatures.cpp:15,51–54` | `th04_maine.asm:1098–1099,1172–1205` |
| #300 | `fixed` | Batch 22 | 续关／Game Over 揭幕遮罩 · 对齐 36 帧（开头 4 帧纯黑 + `0x3F..0x38`） | `Game/Stage/Stage.cpp` | `th04_main.asm:3303–3372` |
| #301 | `fixed` | Batch 22 | 续关／Game Over 盖幕遮罩 · 对齐前 3 帧空、`0x39..0x3F` 与末尾纯黑 | `Game/Stage/Stage.cpp` | `th04_main.asm:3379–3448` |
| #302 | `fixed` | Batch 22 | 成绩登记（高分入榜） · 名字登记底层阴影同步渲染实时 `entry.name` | `Game/HighScoreScreen/HighScoreScreen.cpp` | `th04_maine.asm:2079–2167,2780–2850` |
| #303 | `fixed` | Batch 22 | 关卡开场 Eyecatch · 按难度切换加载 `EYE0.CDG`–`EYE4.CDG` | `Game/Stage/StageResource.cpp` | `th04/main/ems.cpp:64–73,133–152` |

---

## 独立编号专项增量索引（Codex 报告，不占用主表 `#1–#303` — 已全部修复）

| 报告文件 | 编号范围 | 数量 | 当前状态 |
|---|---|---:|---|
| [rec98-audit-enemy-bullets.md](rec98-audit-enemy-bullets.md) & [rec98-audit-combat.md](rec98-audit-combat.md) | `EB-01..03`, `LAS-01..02`, `EN-01..02`, `FX-01` | 8 | **Batch 19 已全部修复** |
| [rec98-audit-windows-host.md](rec98-audit-windows-host.md)（含 [rec98-audit-remainder-batch19.md](rec98-audit-remainder-batch19.md)） | `WIN-01..WIN-09` | 9 | **Batch 23 已全部修复**（Windows 宿主 / 输入 / GL / 存档 / CLI） |
| [rec98-audit-replay-practice.md](rec98-audit-replay-practice.md) | `RPY-01..RPY-06`, `PRA-01` | 7 | **Batch 24 已全部修复**（RPY 回放 / 跨关 `TCR4` / 练习 / 进度隔离） |
