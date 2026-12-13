# TH04 第一轮 fixed 条目复核

## 二审后的修复与验证

二审重开的 16 项已修改。另 7 项已按可确认的调用路径处理，仍需区分逻辑验证和原机实测。下方“重开”和“待证”均为修改前的记录。

以 Windows MinGW 构建的 th04-round2 验证关键分支。使用 cmake --build build --target th04-round2 构建，在仅含两份原版资源包的临时工作目录运行生成的 th04-round2.exe。另跑 tools/check_parity_runtime.py，包含四个独立小键盘方向与 TST4 回放。以下为修改后的行号。

- **#20**　OP 初始种子改为1，重建成绩表时模拟10段各2个随机键。同一OP进程再次进入音乐室保留状态。依据 th04_op.asm:198、th04/hiscore/score_ld.cpp:109-118、th04/formats/scoredat/recreate.cpp:78-95、encode.cpp:12-13。　`Game/MusicRoom/MusicRoom.cpp:13-31、Game/TitleScreen/TitleScreen.cpp:61`
- **#21**　换曲后四组字形掩码各显示两轮，切换期间不缩放文字RGB。测试检查计数与绘制路径。　`Game/MusicRoom/MusicRoom.cpp:183-192,263-278`
- **#36**　移除脚本层重复音量衰减。仅合成器处理淡出。KAJA 真实衰减曲线尚无直接证据，保留合成器现有近似。　`Game/ED/Ending.cpp:400-407、desktop/desktop_host.cpp:410-419、desktop/pmd_synth.cpp:536-545`
- **#74**　结算闪烁与演示文字共用连续时钟。96/128占空比沿用移植值，未确认硬件初相。　`Game/Original/OriginalFeatures.cpp:37-44、Game/Stage/Summary/Summary.cpp:203-205`
- **#84**　按旧贴图记录两个恢复区，裁去交集。OpenGL 读回验证跨边界贴图只保留框外部分。　`Game/Stage/Dialogue/Dialogue.cpp:138-152,311-347`
- **#88**　更新全局色槽0，棋格以高4位扩展显示。测试检查奇数态脉冲15写入两通道。　`Game/Stage/Boss/BossStage6.cpp:772-784,930-938`
- **#108**　只把255解释为清除，其余按基址取已加载槽。测试检查Boss参数4解析为槽12。　`Game/Stage/Dialogue/Dialogue.cpp:138-151、Game/Stage/StageResource.cpp:451-461`
- **#109**　额外保留透明位置的颜色位，单独做OR。实际读回验证蓝底叠红变紫、空掩码不改底色。　`gameLib/th5DatFile/CD2CDG/CD2CDGFile.cpp:121-130、Game/Stage/StageResource.cpp:1024-1098`
- **#154**　纹理上传前保留BFT遮罩，主身与分身只置红位。测试读回验证蓝位保留。　`Game/Stage/Boss/BossStage6.cpp:870-875、Game/Stage/StageResource.cpp:402-411,1033-1098`
- **#158**　切入帧保留追尾目标、光束更新及实体尾处理。验证该轮发布目标、下一轮停止，未证明正常流程仍有活跃光束。　`Game/Stage/Boss/BossStage6.cpp:532-544,731-740、Game/Stage/Stage.cpp:1025-1029`
- **#162**　仅在控制状态重复时保护异常脚本。测试执行65536条循环指令后同轮抵达结束符。　`Game/Stage/Enemy/Enemy.cpp:227-245,511-534`
- **#182**　先检查上一轮空闲计数，选项页也累计。验证640轮后方向输入不再抑制演示。　`Game/TitleScreen/TitleScreen.cpp:162-173`
- **#183**　同次采样的确认或取消保留到两轮同步结束，等待期间不更新边沿。　`Game/SelectCharaScreen/SelectCharaScreen.cpp:95-102,125-131,146-152`
- **#194**　使用与结算一致的时钟，跨场景保留相位，按帧延迟倍率前进。硬件相位仍待实测。　`Game/Original/OriginalFeatures.cpp:37-44、Game/Stage/TextOverlay/TextOverlay.cpp:194-203`
- **#213**　黑出显式等待对齐。测试验证速度16时，1轮对齐后17档各16轮再交接。　`Game/Stage/Stage.cpp:803-816,1712-1722`
- **#219**　接通 SDL、虚拟键、扫描码及输入字。四方向分别验证每轴48子像素移动及回放，另检查SDL映射。　`desktop/desktop_host.cpp:124-137,177-182、portable/Platform.cpp:113-117、gameLib/CommonFunction/CommonFunctionInput.cpp:37-42`
- **#236**　实际编入的入口测量本轮逻辑与提交绘制的耗时，对照本轮等待倍率。测试验证一次挂起只累计一次。宿主计时不等于硬件VSync采样。　`portable/Game.cpp:113-135、Game/Original/OriginalFeatures.cpp:40-44`
- **#238**　Windows 普通游玩每轮绘制、换页、再提交音效，落后时限制积压。加速观察和无画面采样可跳帧。　`desktop/desktop_host.cpp:1061-1097、Game/Stage/Stage.cpp:1061-1079`
- **#251**　启动游戏当轮不提前加种子，取消选人返回时补增。测试检查启动分支。　`Game/TitleScreen/TitleScreen.cpp:162-173、Game/SchemeSwitcher.cpp:139-143`
- **#258**　保留背景索引解决同色歧义。验证两个同色索引中选取真实背景。其他叠加层若恰好重色仍有歧义。　`Game/Stage/Boss/BossStage4.cpp:1062-1063,1128-1142、Game/Stage/StageResource.cpp:1074-1098`
- **#294**　依据结局类型与Easy分流，分别测试六面全灭、成功通关。　`Game/SchemeSwitcher.cpp:62-71`
- **#300**　进入揭幕当轮即累计第一轮，验证两段揭幕各36轮，其中前4轮纯黑。　`Game/Stage/Stage.cpp:1265-1281,1330-1349,1377-1394`
- **#301**　初始计数即31，两段覆盖均验证为32轮，开头3轮不画遮罩。　`Game/Stage/Stage.cpp:1193-1204,1301-1338,1360-1375`

## 修复前的逐项静态复核

移植 75a9e7e 的本地工作树，ReC98 b6ba5b0，GAME=4。按编号去重，已登记 278 / 278。重开 16 项，待证 7 项，未见新偏差 255 项。

仅核原问题及相关调用链。未见新偏差只适用于表中检查点，不表示全函数等价或实机验证通过。待证不按已确认缺陷统计。原清单保留首轮说明和旧行号，以本表定位修改前实现。路径分别相对两个仓库根目录。

|编号|首轮条目|二审|检查点与结果|移植|ReC98 TH04|
|---:|---|---|---|---|---|
|1|Boss · Orange 第三阶段移动|未见新偏差|以 192 分左右，纵速查表，32/352 越界只反向|Game/Stage/Boss/BossStage1.cpp:339-355|th04_main.asm:20019|
|2|Boss · Orange 第三阶段超时|未见新偏差|超过 128 换模式清计时，超过 1500 超时|Game/Stage/Boss/BossStage1.cpp:331-335,387-398|th04_main.asm:20442|
|3|Boss · Orange 第三阶段随机数调用|未见新偏差|左右各取图样与角，调参只在左侧|Game/Stage/Boss/BossStage1.cpp:371-383|th04_main.asm:20101、th04_main.asm:20118|
|4|敌弹 · 六面幽香重力弹的生成状态|未见新偏差|born=0，按帧余数用 0 或 SmallRed 分池，不走云起手|Game/Stage/Boss/BossStage6.cpp:263-269、Game/Stage/EnemyBullet/EnemyBullet.cpp:69-73,445-447|th04_main.asm:21755、th04_main.asm:30203、th04/main/bullet/add.cpp:469|
|5|激光 · 粗激光预告线|未见新偏差|索引 15，宽 1，到 y=367|Game/Stage/Laser/Laser.cpp:424-429|th04_main.asm:3162|
|6|激光 · 粗激光圆头中心|未见新偏差|先取整原点再加当前半径|Game/Stage/Laser/Laser.cpp:421-434|th04_main.asm:3172|
|7|激光 · 粗激光填色半径|未见新偏差|三层半径取 d=min(r/4,16)，半档整除|Game/Stage/Laser/Laser.cpp:435-473|th04_main.asm:3183、th04_main.asm:3278|
|8|激光 · 粗激光碰撞与收尾|未见新偏差|逐态计数，缩至一释放，半径扣边后含等号碰撞|Game/Stage/Laser/Laser.cpp:261-313|th04_main.asm:13515、th04_main.asm:13543、th04_main.asm:13548|
|9|激光 · 粗激光槽位分配（普通流程复核通过）|未见新偏差|首空槽优先，满则不写，仍计入 278，保留撤回史|Game/Stage/Laser/Laser.cpp:26-47|th04_main.asm:13446–13477、th04_main.asm:13446、th04_main.asm:13484、th04_main.asm:14157|
|10|中Boss／场地 · 二面和四面中Boss击破震动|未见新偏差|两处击破均请求12轮震动|Game/Stage/MidBoss/MidBossStage2.cpp:163、Game/Stage/MidBoss/MidBossStage4.cpp:177、Game/Stage/Stage.h:91-95|th04_main.asm:11797、th04_main.asm:12379、th04_main.asm:403|
|11|道具／特效 · 道具溅射槽位分配|未见新偏差|先推进环游标，占用槽不覆写|Game/Stage/Item/Item.cpp:63-76|th04/main/item/splash_u.cpp:23|
|12|道具／特效 · 道具溅射点的坐标|未见新偏差|定点三角定位，裁剪后落整像素|Game/Stage/Item/Item.cpp:203-212|th04/main/item/splashes_render.asm:24|
|13|计分浮字 · 记录容量及淘汰规则|未见新偏差|白黄各200，独立环形覆盖|Game/Stage/PopupNumber/PopupNumber.h:6-8、Game/Stage/PopupNumber/PopupNumber.cpp:28-39|th04/main/pointnum/pointnum[bss].asm:12、th04/main/pointnum/add.asm:8|
|14|计分浮字 · Bomb 倍分标记|未见新偏差|记录倍增前数字并另画乘二|Game/Stage/Chara/Chara.cpp:288-296、Game/Stage/PopupNumber/PopupNumber.cpp:58,104-110|th04_main.asm:25462、th04/main/pointnum/add.asm:42、th04/main/pointnum/render.asm:87|
|15|计分浮字 · 到期和上边界|未见新偏差|上沿与年龄36后的删除条件|Game/Stage/PopupNumber/PopupNumber.cpp:75-83|th04/main/pointnum/inv_upd.asm:73|
|16|HUD · 通知浮字显示时间|未见新偏差|检查128轮寿命和64轮替换门槛|Game/Stage/TextOverlay/TextOverlay.cpp:149-175|th04/main/hud/overlay.cpp:409、th04/main/hud/overlay.cpp:457、th04/main/hud/overlay.cpp:484|
|17|对话 · 对话脚本震动的作用范围|未见新偏差|震动作用于已绘制场地，文字随后绘制|Game/Stage/Dialogue/Dialogue.cpp:283-286、Game/Stage/Stage.cpp:1141-1168|th04/main/dialog/dialog.cpp:64、th03/formats/script.hpp:145|
|18|选人 · 方向、确认和取消的同帧优先级|未见新偏差|先应用方向，再确认后返回，最后才判断取消|Game/SelectCharaScreen/SelectCharaScreen.cpp:120-166|th04/m_char.cpp:490、th04/m_char.cpp:535|
|19|音乐室 · 再次进入时的粒子状态|未见新偏差|首次初始化，更新后回写静态数组供重进|Game/MusicRoom/MusicRoom.cpp:41-51,179-184|th04/op_music.cpp:1、th02/op/m_music.cpp:383|
|20|音乐室 · 粒子随机数|待证|乘数与掩码相同，初始种子 0x5a17 的来源仍需核 OP 进程前序取数|Game/MusicRoom/MusicRoom.cpp:13,133-149|th02/op/m_music.cpp:362、libs/master.lib/random.asm:47、libs/master.lib/rand[data].asm:3|
|21|音乐室 · 换曲后的曲评渐入|重开|四级渐入只调低文字 RGB，未按四种位掩码逐步显出笔画。换曲等待计数不能代替字形遮罩|Game/MusicRoom/MusicRoom.cpp:84-86,169-174,247-254|th04/op_music.cpp:1、th02/op/m_music.cpp:555-565、th04/hardware/grppsafx.h:3-17、th04/hardware/grppsafx.asm:41-48|
|22|排行榜 · 九位数分数导入|未见新偏差|八位累加允许最高位超九，绘制允许第九位|Game/GlobalVariableAndStatistics.cpp:397-407、Game/HighScoreScreen/HighScoreScreen.cpp:241-244|th04/hiscore/view.cpp:160、th04/main/hiscore.cpp:39|
|24|一面 Boss · 出场后的三圈弹幕初始角度|未见新偏差|出场以零角调一次，三圈减速不改角|Game/Stage/Boss/BossStage1.cpp:104-118|th04_main.asm:20339、th04_main.asm:20348|
|25|一面 Boss · 第二阶段移动速度与落点精度|未见新偏差|子像素目标整数除 64，16 至 69 按速度步进|Game/Stage/Boss/BossStage1.cpp:132-145|th04_main.asm:19744、th04_main.asm:19766|
|26|一面 Boss · 第二阶段初次选招与重复选招|未见新偏差|模式加一避开前招，计数到 16 当轮退出|Game/Stage/Boss/BossStage1.cpp:85,297-307|th04_main.asm:20333、th04_main.asm:20379|
|27|杂兵脚本 · 0x23 写入发射点时的上一帧坐标|未见新偏差|指令首帧保存前坐标|Game/Stage/Enemy/Enemy.cpp:418-427|th04_main.asm:12861、th04/main/enemy/render.asm:23|
|28|杂兵脚本 · 0x2C 自动射击间隔下限|未见新偏差|高性能分支设16下限|Game/Stage/Enemy/Enemy.cpp:464-480|th04_main.asm:12927、th04_main.asm:12947、th04_main.asm:12953|
|29|自机与自机弹 · 中弹时魔理沙 A 型激光收束|未见新偏差|Miss 分支收束激光计时|Game/Stage/Chara/Chara.cpp:324-326、Game/Stage/CharaBullet/CharaBullet.cpp:212-218|th04_main.asm:7396、th04_main.asm:7035|
|30|自机与自机弹 · 最后一命的 Miss 闪屏|未见新偏差|闪白受剩余生命限制|Game/Stage/Chara/Chara.cpp:387-400|th04_main.asm:7322、th04_main.asm:7348|
|31|自机与自机弹 · 被 Boss 附属物吸收的子弹缺少命中分|未见新偏差|附属物碰撞后计入命中分|Game/Stage/Boss/BossStage3.cpp:121-122、Game/Stage/Boss/BossStage4.cpp:207-208,529-530|th04_main.asm:23319、th04_main.asm:26583、th04_main.asm:15083|
|32|Bomb 与圆环 · 自机 Bomb 的圆环和 Boss 特效不共享池|未见新偏差|Bomb 写入舞台共用圆环池|Game/Stage/Chara/Chara.cpp:519-528|th04_main.asm:6485、th04_main.asm:6598、th04_main.asm:19777|
|33|HUD · 原生中 Boss 与 Boss 血条换算|未见新偏差|血量映射至128格，增加每次一格|Game/Stage/Boss/Boss.cpp:48-70|th04/main/hud/hp.cpp:10、th04/main/hud/hp.cpp:20、th04/main/hud/element_put.asm:39|
|34|背景 · 四面地毯的光照写入范围|未见新偏差|地毯环按列更新并维护双页脏区|Game/Stage/Background/Background.cpp:165-207|th04/main/stage/stages.cpp:145、th04/main/stage/stages.cpp:184、th04/main/stage/stages.cpp:206|
|35|结局脚本 · 定时等待前的文字框转场耗时|未见新偏差|即使无新字也设置四层遮罩时长|Game/ED/Ending.cpp:270-281|th03/cutscene/cutscene.cpp:486、th03/cutscene/cutscene.cpp:494、th03/cutscene/cutscene.cpp:652|
|36|结局脚本 · 音乐淡出命令的实现|待证|Windows 已转发淡出，但合成器仍用4.7/速度秒线性衰减。ReC98 仅见 KAJA 调用，不能判曲线等价|Game/ED/Ending.cpp:400-409、desktop/desktop_host.cpp:410-413、desktop/pmd_synth.cpp:536-545,607-608|th03/cutscene/cutscene.cpp:724-737|
|37|二面 Boss · 双侧射线的槽位和弹幕生成次序|未见新偏差|普通双侧右先，重复段左先，按槽遍历|Game/Stage/Boss/BossStage2.cpp:249-266,313-326|th04_main.asm:18805、th04_main.asm:18474、th04_main.asm:18517|
|38|一面中 Boss · 致死一击的音效请求|未见新偏差|先扣血，致死不再请求音4|Game/Stage/MidBoss/MidBossStage1.cpp:160-177|th04_main.asm:10503、th04_main.asm:10514、th04_main.asm:10522|
|39|标题／设置 · 同帧移动和确认|未见新偏差|主、设置菜单均先更新选项再处理确认|Game/TitleScreen/TitleScreen.cpp:295-314,327-364|th04/op/m_main.cpp:367、th04/op/m_main.cpp:464|
|40|标题／设置 · SE 关闭立即生效|未见新偏差|SE 仅改选项，BGM 切换或重置时才更新生效档|Game/TitleScreen/TitleScreen.cpp:342-351、portable/Platform.cpp:148-153|th04/op/m_main.cpp:504、th04/op/m_main.cpp:544、th02/snd/se.cpp:59|
|41|成绩登记 · 同帧方向键与输入字符|未见新偏差|方向与确认独立，使用移动后的字符|Game/HighScoreScreen/HighScoreScreen.cpp:187-209|th04_maine.asm:2541、th04_maine.asm:2596|
|42|道具 · Miss 掉落池满时仍消耗随机数|未见新偏差|先查空槽再取随机数|Game/Stage/Item/Item.cpp:105-110|th04/main/item/miss_add.asm:41、th04/main/item/miss_add.asm:65、th04/main/item/miss_add.asm:96|
|43|道具／HUD · Dream 拾取浮字使用黄字|未见新偏差|Dream 保留默认白字|Game/Stage/Chara/Chara.cpp:212-246|th04_main.asm:25280、th04_main.asm:25366、th04_main.asm:25475|
|44|道具／HUD · 单关点道具数超过 255|未见新偏差|单关计数按字节回绕|Game/Stage/Chara/Chara.cpp:239-240|th04_main.asm:25359、th04_main.asm:4490、th04_main.asm:30133|
|45|敌弹 · 随机速度弹的减速终值|未见新偏差|随机速度分支保留抽到的速度|Game/Stage/EnemyBullet/EnemyBullet.cpp:530-539|th04/main/bullet/add.cpp:363、th04/main/bullet/add.cpp:489、th04/main/bullet/add.cpp:554|
|46|Extra 幻月 · 第四阶段心形弹使用了 TH05 精确直线运动|未见新偏差|心形弹使用默认运动类型0|Game/Stage/Boss/BossStageEx.cpp:560-570|th04_main.asm:28446、th04_main.asm:28467、th04/main/bullet/update.cpp:190|
|47|敌弹 · 旧特殊弹是否沿用后来写入的转向上限|未见新偏差|旧弹更新读全局转向上限|Game/Stage/EnemyBullet/EnemyBullet.cpp:512-516,570,653-662|th04/main/bullet/update.cpp:61、th04/main/bullet/update.cpp:83、th04_main.asm:28289|
|48|一面 Boss Orange · 第四阶段回中、蓄力与开火时机|未见新偏差|96 聚、112 圈，超过 128 交接，回中仍判击破|Game/Stage/Boss/BossStage1.cpp:405-448,502-518|th04_main.asm:20487、th04_main.asm:20497、th04_main.asm:20502|
|49|一面 Boss Orange · 第四阶段小弹的起始角与难度弹量|未见新偏差|过阶段不重置角，每轮减七后单发调参|Game/Stage/Boss/BossStage1.cpp:467-477、Game/Stage/Boss/Boss.cpp:342-346|th04_main.asm:20055、th04_main.asm:20459、th04_main.asm:20177|
|50|一面 Boss Orange · 第四阶段追加大弹的出射角|未见新偏差|以最后一组角取负减 32，再加 128|Game/Stage/Boss/BossStage1.cpp:479-496|th04_main.asm:20214、th04_main.asm:20223、th04_main.asm:20232|
|51|六面 Boss 幽香 · 追踪十字的出界与击破动画状态|未见新偏差|越界释放，击破槽保留到 32 次绘制|Game/Stage/Boss/BossStage6.cpp:439-460,475-483,891-896|th04_main.asm:20796、th04_main.asm:20806、th04_main.asm:8113|
|52|六面 Boss 幽香 · 追踪十字和分身的伤害分遗漏|未见新偏差|十字与分身均将伤害加入分数，击破另加 3000|Game/Stage/Boss/BossStage6.cpp:469-477,662-664|th04_main.asm:20854、th04_main.asm:20866、th04_main.asm:22516|
|54|六面 Boss 背景 · 入场棋盘首次出现的格线位置|未见新偏差|初值零，保存绘制偏移后才推进四像素|Game/Stage/Boss/BossStage6.cpp:43,556,763-765,927-933|th04_main.asm:9590、th04_main.asm:9597、th04_main.asm:29860|
|55|六面 Boss 背景 · 入场切攻击这一帧的背景图形|未见新偏差|前置快照决定本轮 BB 与棋盘|Game/Stage/Boss/BossStage6.cpp:552-563,924-944、Game/Stage/Stage.cpp:998-1002|th04_main.asm:9580、th04_main.asm:9599、th04_main.asm:9605|
|56|关卡与结局调色板 · PaletteTone 的颜色换算|未见新偏差|黑白两段按4位整数计算，个别局部颜色见88|gameLib/CommonFunction/CommonFunctionGraphic.cpp:214-241、Game/ED/Ending.cpp:759,839|libs/master.lib/palette_show.asm:55、libs/master.lib/palette_show.asm:70、libs/master.lib/palette_show.asm:84|
|57|结局解释器 · \vp 的显示页语义|未见新偏差|显示页0与1分别取已显示和全部文字|Game/ED/Ending.cpp:378-380,775-779|th03/cutscene/cutscene.cpp:705、th03/cutscene/cutscene.cpp:710、th03/cutscene/cutscene.cpp:712|
|58|结局解释器 · \@ 后恢复文字框底图的行为|未见新偏差|清页后保留文字框底图供恢复|Game/ED/Ending.cpp:248,325,358-363,630-649|th03/cutscene/cutscene.cpp:619、th03/cutscene/cutscene.cpp:796、th03/cutscene/cutscene.cpp:802|
|59|结局解释器 · \g 震屏的边缘回绕|未见新偏差|按400行取模回绕|Game/ED/Ending.cpp:793-834|th03/cutscene/cutscene.cpp:745、th03/formats/script.hpp:145、th03/formats/script.hpp:149|
|60|四面灵梦 · 第八阶段对向蓝球变成普通减速弹|未见新偏差|双向蓝球强制特殊发射|Game/Stage/Boss/BossStage4.cpp:358-365|th04_main.asm:27147、th04_main.asm:27150、th04_main.asm:27191|
|61|四面魔理沙 · 无使魔时模式 4 的红球漏难度调参|未见新偏差|无使魔分支先调参，再逐发复制并用特殊发射|Game/Stage/Boss/BossStage4.cpp:763-775|th04_main.asm:15893、th04_main.asm:15896、th04_main.asm:15897|
|62|四面魔理沙 · 模式 6 从两壁与顶部发出的星弹会额外减速|未见新偏差|墙顶星弹显式选择特殊发射路径|Game/Stage/Boss/BossStage4.cpp:812-822|th04_main.asm:16196、th04_main.asm:16199、th04_main.asm:16224|
|63|四面魔理沙 · 模式 1 无使魔四扇的发射顺序|未见新偏差|四扇依次加6、64、64、64并保留末角|Game/Stage/Boss/BossStage4.cpp:690-693|th04_main.asm:15432、th04_main.asm:15435、th04_main.asm:15437|
|64|Extra 幻月 · 阶段 2–6 的波动起始角提前一格|未见新偏差|波形先存绘制角再加4|Game/Stage/Boss/BossStageEx.cpp:856-857,891-892|th04_main.asm:10024、th04_main.asm:10037、th04_main.asm:10054|
|65|Extra 击破 · 结算达到第 416 帧时等待分数追上|未见新偏差|416轮直接转黑出，不等待滚分|Game/Stage/Boss/BossStageEx.cpp:832-836|th04/main/boss/boss.cpp:320、th04/main/boss/boss.cpp:328、th04/main/boss/boss.cpp:332|
|66|四面与 Extra Boss 击破 · 大爆炸头 12 帧的场地震动|未见新偏差|大爆炸阶段 1 至 12 取四像素震幅|Game/Stage/Stage.cpp:1147-1155|th04_main.asm:16812、th04_main.asm:27846、th04_main.asm:18358|
|67|三面 Boss 背景 · Elly 提前把索引 0 改成蓝色|未见新偏差|在阶段0回调写蓝色|Game/Stage/Boss/BossStage3.cpp:403-406|th04_main.asm:24151、th04_main.asm:24156、th04_main.asm:24222|
|68|Extra Boss 背景 · CDG 内部索引 0 与画面下方使用同色|未见新偏差|图内索引0不透明，下方用索引1|Game/Stage/Boss/BossStageEx.cpp:50-75,964-966|th04_main.asm:1427、th04_main.asm:1429、th04_main.asm:9670|
|69|结局图片 · 即刻清空图片区写死黑色|未见新偏差|清图使用调色板0|Game/ED/Ending.cpp:657-661|th03/cutscene/cutscene.cpp:849、th03/cutscene/cutscene.cpp:894、th03/cutscene/cutscene.cpp:899|
|70|结局图片 · \== 完成后多停一个脚本更新|未见新偏差|遮罩计数结束可继续取指|Game/ED/Ending.cpp:595-598,623-627|th03/cutscene/cutscene.cpp:910、th03/cutscene/cutscene.cpp:913、th03/cutscene/cutscene.cpp:916|
|71|结局图片 · \== 的缺省和超范围象限取值|未见新偏差|叠化非1至3归首象限|Game/ED/Ending.cpp:444-448|th03/cutscene/cutscene.cpp:849、th03/cutscene/cutscene.cpp:910、th03/cutscene/cutscene.cpp:913|
|72|Staff Roll · 卡片退场后留给下一段的旋转角|未见新偏差|退场累计64次，入场63次|Game/ED/Ending.cpp:543-545|th04_maine.asm:509、th04_maine.asm:533、th04_maine.asm:535|
|73|Staff Roll · 淡入淡出的 VSync 对齐与静态节拍交接|未见新偏差|开场205、换页单段69，完成后循环检查下一节拍|Game/ED/Ending.cpp:36,499-514,540-551,719-734|th04_maine.asm:720、th04_maine.asm:721、th04_maine.asm:744|
|74|普通关结算 · Bomb Extend 闪烁的时钟|待证|结算改用关卡帧加退出偏移，仍需核硬件时钟及暂停时相位|Game/Stage/Summary/Summary.cpp:204-207、Game/Stage/Stage.cpp:992|th04_main.asm:24933|
|75|敌弹云状起手 · 非蓝系弹的云图颜色|未见新偏差|蓝色集合含定向弹半开区间|Game/Stage/EnemyBullet/EnemyBullet.cpp:879-885|th04_main.asm:9759、th04_main.asm:9760、th04_main.asm:9764|
|76|敌弹云状起手 · 场地边缘按弹心剔除|未见新偏差|中心剔除仅限云图|Game/Stage/EnemyBullet/EnemyBullet.cpp:873-892|th04_main.asm:9737、th04_main.asm:9750、th04_main.asm:9757|
|77|敌弹绘制 · 同类弹的槽位覆盖顺序|未见新偏差|同池大弹倒序绘制|Game/Stage/EnemyBullet/EnemyBullet.cpp:869-892|th04_main.asm:9729、th04_main.asm:9734、th04_main.asm:9746|
|78|标题入场 · 转入标题底图时省略全白状态|未见新偏差|重载置 -1，首画全白才开始黑色槽渐变|Game/TitleScreen/TitleScreen.cpp:98,190-205|th04/op/title.cpp:78、th04/op/title.cpp:87、th04/op/title.cpp:88|
|79|启动 Logo · 按键快进时的黑场退出帧|未见新偏差|跳过后每轮减二，零值下一轮退出|Game/OP/Opening.cpp:74-86|th04/zunsoft.asm:422、th04/zunsoft.asm:430、th04/zunsoft.asm:456|
|81|杂兵脚本 · 0x8F 把显存偏移解释成素材编号|未见新偏差|0x8F 按显存偏移换算地块|Game/Stage/Enemy/Enemy.cpp:566-568、Game/Stage/Background/Background.cpp:509-523|th04_main.asm:13164、th04_main.asm:13167、th04_main.asm:13379|
|82|杂兵绘制 · 受击闪白标记的清除时点|未见新偏差|存活槽绘出白色蒙版才清标记|Game/Stage/Enemy/Enemy.cpp:587-591,713-719|th04_main.asm:17146、th04/main/enemy/render.asm:58、th04/main/enemy/render.asm:65|
|83|对话文字 · 字形按对话框边界裁掉|未见新偏差|按字形位置绘制，无框内裁切|Game/Stage/Dialogue/Dialogue.cpp:329-341|th04/main/dialog/dialog.cpp:221、th04/main/dialog/dialog.cpp:226、th04/main/dialog/shared.cpp:154|
|84|对话图层 · 立绘替换不能覆盖先前的脚本贴图|重开|仅完全落入128×128框的旧贴图被剔除。局部相交时仍整张重画，清除立绘时框内交集残留。原版从背页恢复整个矩形|Game/Stage/Dialogue/Dialogue.cpp:145-151,314-325|th04/main/dialog/dialog.cpp:79-92、th04/main/dialog/shared.cpp:350-364|
|85|对话图层 · 释放 CDG 时立即隐藏两张立绘|未见新偏差|已画立绘保留至对话结束才销毁|Game/Stage/Dialogue/Dialogue.cpp:167-170,95-99、Game/Stage/StageResource.cpp:481-496|th04/main/dialog/dialog.cpp:79、th04/main/dialog/dialog.cpp:86、th04/main/dialog/dialog.cpp:92|
|87|对话调色板 · 白入时序和零等待参数|未见新偏差|白入先对齐，零间隔直达目标|Game/Stage/Dialogue/Dialogue.cpp:183-191,240-253|th04/main/dialog/dialog.cpp:53、th04/main/dialog/dialog.cpp:56、th03/formats/script.hpp:135|
|88|六面 Boss 背景 · 奇数状态漏写调色板蓝通道|重开|奇数态红蓝已同值，但只改局部 RGB 并直接填棋格，未写全局槽 0，也未按 4 位硬件量化。例 pulse=15 时直接送 15/255，原版高四位为零|Game/Stage/Boss/BossStage6.cpp:772-779,932-933|th04_main.asm:9063-9096、libs/master.lib/palette_show.asm:55-103|
|89|六面 Boss 背景 · 背景图形改用颜色 9 提前一帧|未见新偏差|本轮颜色在状态递进前决定|Game/Stage/Boss/BossStage6.cpp:772,783-789|th04_main.asm:9059、th04_main.asm:9061、th04_main.asm:9083|
|91|火花绘制 · 火花左上角保留子像素|未见新偏差|横纵按16子像素截位|Game/Stage/SparkEffect/SparkEffect.cpp:79-82|th04/main/sparks.asm:62、th04/main/sparks.asm:64、th04/main/sparks.asm:66|
|92|聚气尾迹 · 第 4 帧重新指定颜色|未见新偏差|尾环沿用模板色|Game/Stage/GatherEffect/GatherEffect.cpp:58-77|th04/main/gather.cpp:19、th04/main/gather.cpp:67、th04/main/gather.cpp:73|
|93|聚气出弹 · 聚完后的共用敌弹模板|未见新偏差|聚完恢复射击模板|Game/Stage/GatherEffect/GatherEffect.cpp:108|th04/main/gather.cpp:85、th04/main/gather.cpp:89、th04/main/gather.cpp:91|
|94|小爆炸 · 普通共用实现满池时丢弃新爆炸|未见新偏差|槽零忙则覆盖槽一|Game/Stage/Boss/Boss.cpp:200-206|th04/main/boss/explode.cpp:19、th04/main/boss/explode_small.asm:61、th04/main/boss/explode_small.asm:62|
|95|一面与 Extra 小爆炸 · 图样从原版 68 换成 164|未见新偏差|小爆炸从 68 取图|Game/Stage/Boss/Boss.cpp:285-288|th04/sprites/main_pat.h:52、th04/main/boss/explode.cpp:59、th04/main/boss/explode.cpp:87|
|96|一面与 Extra 小爆炸 · 生成当帧已扩大一个半径步长|未见新偏差|初始半像素，增量在更新阶段生效|Game/Stage/Boss/Boss.cpp:209-212,248-256|th04/main/boss/explode_small.asm:8、th04/main/boss/explode_small.asm:9、th04/main/boss/explode_small.asm:10|
|97|关底大爆炸 · 一面、四面与 Extra 用同一圆形扩张|未见新偏差|按类型区分圆环、负32相位和13/7椭圆|Game/Stage/Boss/Boss.cpp:224-242、Game/Stage/Boss/BossStage1.cpp:538、Game/Stage/Boss/BossStage4.cpp:964、Game/Stage/Boss/BossStageEx.cpp:19,791|th04_main.asm:16793、th04_main.asm:18341、th04_main.asm:20602|
|98|关底大爆炸 · 一面、四面与 Extra 闪白的起相和时长|未见新偏差|亮度用 age+1 算奇数闪白与后半回落|Game/Stage/Boss/Boss.cpp:267-277|th04/main/boss/explode.cpp:145、th04/main/boss/explode.cpp:147、th04/main/boss/explode.cpp:148|
|99|二、三、五、六面爆炸 · 小爆炸和大爆炸使用同一宽松裁剪|未见新偏差|小图与大图使用各自左上裁剪范围|Game/Stage/Boss/Boss.cpp:299-303,321-325|th04/main/boss/explode.cpp:85、th04/main/boss/explode.cpp:87、th04/main/boss/explode.cpp:109|
|100|Extra 大爆炸 · 启动时另生成一轮小爆炸|未见新偏差|第32轮只新建大爆炸|Game/Stage/Boss/BossStageEx.cpp:787-794|th04_main.asm:18334、th04_main.asm:18336、th04_main.asm:18339|
|101|BFT 图样 · 透明色固定为索引 0|未见新偏差|读取扩展头0x10的透明索引|Game/Stage/StageResource.cpp:364-380,408|libs/master.lib/super_entry_bfnt.asm:86、libs/master.lib/super_entry_bfnt.asm:94、libs/master.lib/super_entry_bfnt.asm:97|
|102|BFT 图样 · 内嵌调色板只跳过字节|未见新偏差|允许应用内嵌色表时按通道重排|Game/Stage/StageResource.cpp:386-391|libs/master.lib/super_entry_bfnt.asm:100、libs/master.lib/super_entry_bfnt.asm:108、libs/master.lib/bfnt_palette_set.asm:61|
|104|STD 杂兵表 · 计数字节为 0 的记录含义|未见新偏差|校验及生成均将零计数解释为256|Game/Stage/StageResource.cpp:52-55、Game/Stage/Enemy/Enemy.cpp:194-206|th04_main.asm:16967、th04_main.asm:16972、th04_main.asm:16976|
|105|MAP 地块源地址 · 非标准地块地址自动换成第 0 块|未见新偏差|非标准偏移按显存位置拼接|Game/Stage/StageResource.cpp:937-978、Game/Stage/Background/Background.cpp:509-523|th04/formats/map.hpp:3、th04/formats/map.hpp:26、th04/formats/map.hpp:27|
|107|关卡调色板 · 显示和淡变缺少硬件 4 位阶梯|未见新偏差|调色板显示按高四位扩展|Game/Stage/StageResource.cpp:971-973,1001-1003,1044-1046|th04/formats/mpn_l_i.cpp:10、th04/formats/mpn_l_i.cpp:12、th04/formats/mpn_l_i.cpp:13|
|108|CD2 立绘 · 读入张数由槽位上限限定|重开|装载按头部张数，但对白仍以自机6、Boss 4截断。扩展素材中 Boss 第5张已装入槽12，参数4却被转成-1。原版仅排除255再加基址|Game/Stage/StageResource.cpp:448-458、Game/Stage/Dialogue/Dialogue.cpp:138-151|th04/formats/cdg_load.asm:124、th04/main/dialog/dialog.cpp:79-92|
|109|CD2 立绘 · 透明位外的颜色位是否参与合成|重开|透明位外非零颜色改为完全不透明覆盖，仍非位面 OR。底色索引1叠加颜色位2且掩码0，原版为3，移植为2。限非规范素材|Game/Stage/StageResource.cpp:437-444、gameLib/th5DatFile/CD2CDG/CD2CDGFile.cpp:114-129|th04/formats/cdg_put.asm:74-115、th04/main/dialog/dialog.cpp:86-92|
|110|Extra 解锁 · 未通关值 25 被当成 A 型通关|未见新偏差|清除大于 3 的值，只用 1–3 难度解锁|Game/GlobalVariableAndStatistics.cpp:110-118,411-416|th04/formats/scoredat/scoredat.hpp:11、th04/formats/scoredat/scoredat.hpp:12、th04/formats/scoredat/recreate.cpp:30|
|111|默认排行榜 · 占位名字和到达关数表|未见新偏差|8 个 0xC4 和 5−行号/2，实际关数字形由 HighScoreScreen:17-22 转换|Game/GlobalVariableAndStatistics.cpp:343-352|th04/formats/scoredat/recreate.cpp:30、th04/formats/scoredat/recreate.cpp:63、th04/formats/scoredat/recreate.cpp:67|
|112|续关与排行榜 · 继续前的成绩没有登记为 CONTINUE|未见新偏差|达标先插入 CONTINUE 再清分|Game/Stage/Stage.cpp:1210-1238,1248|th04_main.asm:3674、th04_main.asm:3677、th04_main.asm:3688|
|116|MIKO.CFG 导入 · 越界音频档位保留移植默认值|未见新偏差|校验和通过才解析，越界音乐、音效置零|Game/GlobalVariableAndStatistics.cpp:150-163|th04/formats/cfg.cpp:31、th04/formats/cfg.cpp:34、th04/formats/cfg.cpp:35|
|118|设置输入 · 左右同时按只做一次切换|未见新偏差|右和左独立执行，不互斥|Game/TitleScreen/TitleScreen.cpp:363-364|th04/op/m_main.cpp:488、th04/op/m_main.cpp:491、th04/op/m_main.cpp:492|
|119|排行名字登记 · 同帧移动和确认的处理顺序|未见新偏差|四向独立，再确认、删字、取消|Game/HighScoreScreen/HighScoreScreen.cpp:187-209|th04_maine.asm:2541、th04_maine.asm:2547、th04_maine.asm:2552|
|121|四面中 Boss 击破 · 环形爆炸退化为单张中心图样|未见新偏差|环形爆炸走16枚共用绘制|Game/Stage/MidBoss/MidBossStage4.cpp:256、Game/Stage/MidBoss/MidBoss.cpp:108-114、Game/Stage/Boss/BossStage2.cpp:147-158|th04/main/midboss/m4.cpp:31、th04/main/midboss/m4.cpp:37、th04/main/midboss/m4.cpp:38|
|122|一、三面中 Boss 击破 · 共用击破阶段没有 12 帧震动|未见新偏差|共用击破首轮请求12帧震动|Game/Stage/MidBoss/MidBoss.cpp:90、Game/Stage/Stage.cpp:1149|th04_main.asm:10538、th04_main.asm:10911、th04_main.asm:403|
|123|一、三面中 Boss 爆炸 · 旋转初相由共用变量改成局部计时|未见新偏差|旋转初相取共享变量，半径封顶后推进|Game/Stage/MidBoss/MidBoss.cpp:103-114、Game/Stage/MidBoss/MidBossStage4.cpp:217-218|th04_main.asm:1586、th04_main.asm:1624、th04_main.asm:7987|
|124|一面中 Boss 开盖 · 进入第三阶段时额外显示图样 147|未见新偏差|阶段切换按全局帧选图|Game/Stage/MidBoss/MidBossStage1.cpp:109-116|th04_main.asm:25743、th04_main.asm:10353、th04_main.asm:10354|
|125|一面中 Boss 入场 · 舱盖写入对象和当帧可见性|未见新偏差|先快照再写环，延后可见|Game/Stage/Stage.cpp:998、Game/Stage/Background/Background.cpp:488-506、Game/Stage/MidBoss/MidBossStage1.cpp:39-46|th04_main.asm:367、th04_main.asm:382、th04_main.asm:10342|
|126|三面中 Boss 击破 · 爆炸期间停止发表追尾目标|未见新偏差|击破分支返回前写追踪坐标|Game/Stage/MidBoss/MidBossStage3.cpp:119-125|th04_main.asm:10727、th04_main.asm:10729、th04_main.asm:10730|
|127|四面第二次中 Boss · 第 5600 帧阻止刷怪的时点|未见新偏差|5600轮先禁刷再处理STD|Game/Stage/Stage.cpp:687-695,994-996|th04_main.asm:363、th04_main.asm:364、th04_main.asm:12427|
|128|四面中 Boss 攻击 · 模式 2 和 3 用本地角代替共用模板|未见新偏差|发射前读取共用角并回写|Game/Stage/MidBoss/MidBossStage4.cpp:129-155|th04_main.asm:381、th04_main.asm:382、th04_main.asm:11981|
|129|四面中 Boss 入场绘制 · 中心尚在上边界之外时仍画出下沿|未见新偏差|中心Y不大于0时整图剔除|Game/Stage/MidBoss/MidBossStage4.cpp:250-256|th04/main/midboss/m4.cpp:17、th04/main/midboss/m4.cpp:18、th04/main/midboss/m4.cpp:24|
|130|一面中 Boss 爆炸绘制 · 轨道使用浮点坐标并省略逐枚裁剪|未见新偏差|逐枚定点极坐标和边界测试|Game/Stage/Boss/BossStage2.cpp:147-158|th04_main.asm:8006、th04_main.asm:8007、th04_main.asm:8015|
|131|三面 Elly 击破 · 中心动画省略两倍放大|未见新偏差|中心图样两倍显示|Game/Stage/Boss/BossStage2.cpp:590-593、Game/Stage/Boss/BossStage3.cpp:470-473|th04_main.asm:8383、th04_main.asm:8387、th04_main.asm:8415|
|132|二、三面 Boss 击破 · 大爆炸画在自机和自机弹之上|未见新偏差|Boss 前景先于自机弹和自机|Game/Stage/Stage.cpp:1115-1129、Game/Stage/Boss/BossStage2.cpp:571-615、Game/Stage/Boss/BossStage3.cpp:470-473|th04_main.asm:388、th04_main.asm:390、th04_main.asm:391|
|133|二、三面 Boss 击破 · 缺少每次更新等待两个 VSync|未见新偏差|击破请求因子2，桌面步长读取倍率。实际换页另见238|Game/Stage/Boss/BossStage2.cpp:544、Game/Stage/Boss/BossStage3.cpp:438、portable/Game.cpp:116、desktop/desktop_host.cpp:1056|th04/main/boss/boss.cpp:224-233、th04_main.asm:419|
|134|二、三面 Boss 击破 · 缺少头 12 次更新的场地震动|未见新偏差|大爆炸1至12轮按全局帧奇偶及模4取正负4|Game/Stage/Stage.cpp:1147-1155|th04/main/boss/boss.cpp:224-233、th04/main/playfld.cpp:66-91|
|135|二面 Kurumi 入场 · HP 渐满阶段省略全局索引 0 的红色|未见新偏差|HP填充首轮写全局红96|Game/Stage/Boss/BossStage2.cpp:459|th04_main.asm:8666、th04_main.asm:8695、th04_main.asm:8696|
|136|二面 Kurumi 双侧射线 · 普通双侧招式的两道预告环顺序|未见新偏差|普通双侧先右后左|Game/Stage/Boss/BossStage2.cpp:307-308|th04_main.asm:18783、th04_main.asm:18786、th04_main.asm:18791|
|137|二面 Kurumi 射线末端 · 过阶段后从私有快照读取弹组|未见新偏差|端点发射时取当前共用模板|Game/Stage/Boss/BossStage2.cpp:277-286,329-332|th04_main.asm:381、th04_main.asm:383、th04_main.asm:18503|
|138|二面 Kurumi 射线绘制 · 射线端点保留子像素且晚于自机绘制|未见新偏差|按有符号整除得到端点，自机前绘制|Game/Stage/Boss/BossStage2.cpp:609-613、Game/Stage/Stage.cpp:1115-1129|th04_main.asm:388、th04_main.asm:391、th04_main.asm:392|
|139|三面 Elly 模式 6 · 首轮调参改为每轮重新调参|未见新偏差|第16轮调参后复用|Game/Stage/Boss/BossStage3.cpp:257-282,314-318|th04_main.asm:23993、th04_main.asm:23996、th04_main.asm:23999|
|140|三面 Elly 模式 4 · 两向蓝色正向云弹失去共用模板状态|未见新偏差|从共用模板发双向云弹并回写角度|Game/Stage/Boss/BossStage3.cpp:262-272,297-310|th04_main.asm:382、th04_main.asm:383、th04_main.asm:23860|
|141|一面 Orange 入场 · 三圈小弹附加角被改为 0、5、10|未见新偏差|同一模板三次发射，角保持零|Game/Stage/Boss/BossStage1.cpp:109-118|th04_main.asm:20339、th04_main.asm:20347、th04_main.asm:20354|
|142|一面 Orange 入场 · BB 阶段的受弹半宽从 16 扩为 24 像素|未见新偏差|BB 交界用横纵 16 像素命中框|Game/Stage/Boss/BossStage1.cpp:96-122|th04_main.asm:20326、th04_main.asm:20348、th04_main.asm:20354|
|143|一面 Orange 第二阶段 · 随机直线运动变成向整像素目标做缓动|未见新偏差|两次随机分量使用 320×16 与 96×16|Game/Stage/Boss/BossStage1.cpp:132-145|th04_main.asm:19742、th04_main.asm:19746、th04_main.asm:19749|
|144|一面 Orange 第二阶段 · 模式在第 118、128 帧交接的区别|未见新偏差|四招 118 判发后退出，第十六招跳过受击|Game/Stage/Boss/BossStage1.cpp:189-190,225-226,249-250,278-279,304-307|th04_main.asm:19866、th04_main.asm:19926、th04_main.asm:19963|
|145|一面 Orange 旋转双环 · 随机旋向、对径和难度弹量改写|未见新偏差|86 帧抽方向，双组对径角差 5，步幅正负 11|Game/Stage/Boss/BossStage1.cpp:163-186|th04_main.asm:19815、th04_main.asm:19818、th04_main.asm:19827|
|146|一面 Orange 双扇弹 · 锁定瞄准改成逐轮跟踪，并重复调参|未见新偏差|86 帧锁角，速度 16，负 32 后正 32 且一调两发|Game/Stage/Boss/BossStage1.cpp:198-223|th04_main.asm:19887、th04_main.asm:19895、th04_main.asm:19897|
|147|一面 Orange 双侧小弹环 · 初角重置且右侧弹量二次调参|未见新偏差|共用角加八，右侧只改原点|Game/Stage/Boss/BossStage1.cpp:258-278|th04_main.asm:19992、th04_main.asm:19995、th04_main.asm:19998|
|148|一面 Orange 第四阶段 · 追加白色大弹继承的难度发射组丢失|未见新偏差|追加白弹沿用调后弹组，仅改速度图样和角|Game/Stage/Boss/BossStage1.cpp:473-496|th04_main.asm:20180、th04_main.asm:20187、th04_main.asm:20214|
|149|一面 Orange 击破 · 回中阶段触发击破和退场运动遗漏|未见新偏差|退场仍调用 MoveTowardCenter，16 与 32 帧爆炸|Game/Stage/Boss/BossStage1.cpp:502-538|th04_main.asm:20533、th04_main.asm:20544、th04_main.asm:20559|
|150|一面 Orange 背景 · 入场蓝色及末段红色只绑定背景填色|未见新偏差|全局槽零按阶段提交|Game/Stage/Boss/BossStage1.cpp:60,287,401,549|th04_main.asm:20270、th04_main.asm:20275、th04_main.asm:20278|
|151|五面幽香 背景 · 灰底和红底的索引 0 没有提交给全局调色板|未见新偏差|灰、红、黑均写入全局槽|Game/Stage/Boss/BossStage5.cpp:335,371,407|th04_main.asm:14373、th04_main.asm:14377、th04_main.asm:14380|
|152|一、五面 Boss 击破 · 缺少大爆炸的前 12 帧震动及双 VSync 节拍|未见新偏差|两轮节拍请求与前十二次震动分开处理|Game/Stage/Boss/Boss.cpp:392、Game/Stage/Boss/BossStage5.cpp:429、Game/Stage/Stage.cpp:1147-1155|th04_main.asm:419、th04_main.asm:428、th04_main.asm:14697|
|153|六面追踪十字 · 无敌剩 1 帧时丢失接触命中|未见新偏差|十字写命中，下一轮先减无敌再判|Game/Stage/Boss/BossStage6.cpp:461-464、Game/Stage/Chara/Chara.cpp:306-324|th04_main.asm:378、th04_main.asm:383、th04_main.asm:7383|
|154|六面幽香及分身 · 受击着色由红色位面改成红通道乘色|重开|红色遮罩在兼容层映射为 GL_ADD，片元着色器输出白色乘红色，覆盖底图。原版 PLANE_PUT OR GC_R 只置红位，已有蓝等位面应保留|Game/Stage/Boss/BossStage6.cpp:870-872、Game/Stage/StageResource.cpp:1016-1019、gameLib/Graphic/2DImage.cpp:155-184、portable/Graphics.cpp:163,225|th04_main.asm:8208-8311、libs/master.lib/super_put_1plane.asm:59-66|
|155|六面幽香及分身 · 受击闪烁由绘制消费改成逻辑推进|未见新偏差|DrawBoss 用旧奇偶决定闪白再消费标记，跳绘另查|Game/Stage/Boss/BossStage6.cpp:876-887|th04_main.asm:8208、th04_main.asm:8210、th04_main.asm:8249|
|156|六面幽香末段 · 分离全局弹模板和局部双环角状态|未见新偏差|两次反向计算读写模板，双环后按模板加八|Game/Stage/Boss/BossStage6.cpp:418-428|th04_main.asm:22379、th04_main.asm:22381、th04_main.asm:22389|
|157|六面幽香双激光 · 激光绘制移到玩家角色和玩家弹之后|未见新偏差|粗激光在自机弹前，普通激光另绘|Game/Stage/Stage.cpp:1113-1132|th04_main.asm:388、th04_main.asm:390、th04_main.asm:391|
|158|六面幽香击破 · 进入大爆炸当帧跳过自定义实体更新|待证|切入帧继续更新十字与安全圈，但清空了光束，需判定是否有活跃槽可达|Game/Stage/Boss/BossStage6.cpp:537-541,731-734、Game/Stage/Stage.cpp:1025-1029|th04_main.asm:22979-23011|
|159|六面幽香击破 · 大爆炸缺少原版震动和双 VSync 节拍|未见新偏差|大爆炸请求双节拍与十二轮震动|Game/Stage/Boss/BossStage6.cpp:713-717、Game/Stage/Stage.cpp:1147-1155|th04_main.asm:419、th04_main.asm:428、th04_main.asm:22999|
|162|杂兵脚本 · 单帧即时指令上限截断长循环|重开|255 条限制已放宽，但 while(++safetyGuard<65536) 仍有上限，原版即时指令直接回取指。例如串联256条偏移0、次数255的0x81自循环，需65536次取指。仅解释器边界差异，首轮所测脚本最长12条，不影响该样本|Game/Stage/Enemy/Enemy.cpp:226-234,508-517|th04_main.asm:13174-13205|
|163|杂兵脚本 · 0x8B 相对位移失去 16 位坐标回绕|未见新偏差|相对位移显式转回16位|Game/Stage/Enemy/Enemy.cpp:553-559|th04_main.asm:13102、th04_main.asm:13105、th04_main.asm:13106|
|165|杂兵绘制 · 重画同一年龄时额外阻止推进动画格|未见新偏差|以低字节年龄判断，每次绘制推进|Game/Stage/Enemy/Enemy.cpp:684-695|th04/main/enemy/render.asm:23、th04/main/enemy/render.asm:29、th04/main/enemy/render.asm:31|
|166|杂兵槽位 · 复用时清掉上次弹图样并重译出生样式|未见新偏差|保留原始图样字段，改出生类型时重译|Game/Stage/Enemy/Enemy.cpp:115,144-150,414-415|th04_main.asm:12808、th04_main.asm:12809、th04_main.asm:12855|
|167|杂兵发射 · BST_GATHER_ONLY 且图样零时选错弹池|未见新偏差|类型0强制大弹池|Game/Stage/Enemy/Enemy.cpp:74-78、Game/Stage/EnemyBullet/EnemyBullet.cpp:433|th04_main.asm:12805、th04_main.asm:12809、th04_main.asm:12827|
|168|杂兵出界 · 超大坐标进入有效范围的判定位宽不同|未见新偏差|有符号短整累加后按无符号判界|Game/Stage/Enemy/Enemy.h:80-92|th04_main.asm:12475、th04_main.asm:12477、th04_main.asm:12484|
|169|粗激光碰撞 · 无敌剩 1 帧时未保留接触标记|未见新偏差|光束范围内先写命中，无敌剩一由下一轮处理|Game/Stage/Laser/Laser.cpp:297-311、Game/Stage/Chara/Chara.cpp:306-324|th04_main.asm:378、th04_main.asm:383、th04_main.asm:7383|
|170|五面幽香粗激光 · 进入大爆炸立即清掉仍活跃的光束|未见新偏差|大爆炸不清空，按切入前状态更新，前景保留|Game/Stage/Boss/BossStage5.cpp:331-339、Game/Stage/Stage.cpp:1025-1029,1113-1118|th04_main.asm:3964、th04_main.asm:3966、th04_main.asm:3968|
|171|五面与 Extra 粗激光 · 光束与玩家、玩家弹的叠放顺序互换|未见新偏差|五面与 Extra 粗光束先于自机和自机弹|Game/Stage/Stage.cpp:1113-1132|th04_main.asm:388、th04_main.asm:391、th04_main.asm:392|
|172|Extra 幻月落弹预告 · 十六根预告线与粗激光的绘制次序互换|未见新偏差|光束后画分列预告|Game/Stage/Stage.cpp:1117-1118、Game/Stage/Boss/BossStageEx.cpp:939-948|th04_main.asm:10140、th04_main.asm:10143、th04_main.asm:10144|
|173|Extra 幻月落弹预告 · 分列 X 交给绘制前没有取整|未见新偏差|X 除 16 截断后还原为子像素|Game/Stage/Boss/BossStageEx.cpp:946-948|th04_main.asm:10169、th04_main.asm:10171、th04_main.asm:10174|
|174|DAT 成员加载 · 一个未用成员的读取失败能够中止整包加载|未见新偏差|单个解码返回失败不再终止整包|gameLib/th5DatFile/th5DatFile.cpp:178-181|libs/master.lib/pfint21.asm:114、libs/master.lib/pfint21.asm:121、libs/master.lib/pfint21.asm:122|
|175|DAT 成员查找 · 目录成员必须是大写才能匹配查询|未见新偏差|目录名和查询名均折叠ASCII大小写|gameLib/th5DatFile/th5DatFile.cpp:283-295|th03/formats/pfopen.asm:120、th03/formats/pfopen.asm:124、th03/formats/pfopen.asm:129|
|176|DAT 成员查找 · 缺失成员时不搜索同名独立资源|未见新偏差|Windows 目录未命中可回退散文件|gameLib/th5DatFile/th5DatFile.cpp:293-318、gameLib/th5DatFile/th5DatFile.h:24|libs/master.lib/pfint21.asm:300、libs/master.lib/pfint21.asm:306、libs/master.lib/pfint21.asm:324|
|177|DAT 生命周期 · Windows 启动要求两包同时可读|未见新偏差|主包失败改告警；实读本机 ED/OP 包目录，首项即 GAMEFT.BFT|portable/Game.cpp:40-60|th04/op/m_main.cpp:572、th04/end/entry.cpp:112、th04_main.asm:299|
|178|音频资源查找 · 跨归档和扩展名回退|未见新偏差|曲目只查指定包和所选扩展名|gameLib/CommonFunction/CommonFunctionMusicSE.cpp:37-51|th04/snd/load.cpp:38、th04/snd/load.cpp:39、th04/snd/load.cpp:42|
|179|DAT 流式适配器 · 连续 Childfread 不推进成员游标|未见新偏差|成功读取推进成员字节位置|gameLib/th5DatFile/th5DatFile.cpp:264-275|libs/master.lib/pfread.asm:45、libs/master.lib/pfread.asm:62、libs/master.lib/pfread.asm:64|
|180|标题与设置 · 同时按上下只走上方向|未见新偏差|上下分别执行并跳过禁项|Game/TitleScreen/TitleScreen.cpp:295-302|th04/op/m_main.cpp:283、th04/op/m_main.cpp:287、th04/op/m_main.cpp:294|
|181|设置菜单 · 同帧左右或取消会改变选项提交顺序|未见新偏差|确认或右先执行，左后执行，退出项确认提前返回|Game/TitleScreen/TitleScreen.cpp:327-368|th04/op/m_main.cpp:466、th04/op/m_main.cpp:483、th04/op/m_main.cpp:488|
|182|标题演示 · 空闲达到 640 的当次就请求切换|重开|计满 640 后当轮有方向键会直接清零。原版先检查旧计数再依据本轮输入清零，且在设置页也累计空闲时间|Game/TitleScreen/TitleScreen.cpp:162-177|th04/op/m_main.cpp:631-662|
|183|选人及射击型 · 光标刷新省去两次显存页同步等待|重开|方向键设两帧同步，但同帧确认或取消会清零延时，单独移动的等待中也提前更新 m_lastKey。原版同步两页后才继续判断同一次采样|Game/SelectCharaScreen/SelectCharaScreen.cpp:95-110,121-136,140-166|th04/m_char.cpp:492-564、th04/op/impl.hpp:7-17|
|184|续关确认 · 得分追加残机进度在续关后继续累计|未见新偏差|续关同时重置追加残机进度和滚分|Game/Stage/Stage.cpp:1244-1252|th04_main.asm:3674、th04_main.asm:3677、th04_main.asm:3688|
|185|续关转场 · 恢复状态改到两段转场结束后才提交|未见新偏差|确认当轮即提交续关状态|Game/Stage/Stage.cpp:1322-1324,1241-1252|th04_main.asm:3517、th04_main.asm:3520、th04_main.asm:3523|
|186|续关拒绝 · 跳过拒绝后的覆盖动画并改用共用退出节拍|未见新偏差|拒绝先走覆盖再以速度4启动黑出，覆盖边界另见301|Game/Stage/Stage.cpp:1329-1338,1711-1722,803-814|th04_main.asm:3517、th04_main.asm:3520、th04_main.asm:3523|
|187|音乐室 · 方向、确认及取消的同帧顺序|未见新偏差|上下独立，再确认与取消|Game/MusicRoom/MusicRoom.cpp:115-131|th02/op/m_music.cpp:857、th02/op/m_music.cpp:860、th02/op/m_music.cpp:924|
|188|音乐室 · 换曲和离开省去原版的音频淡出请求|未见新偏差|换曲发 32，退出松键后发 16|Game/MusicRoom/MusicRoom.cpp:84-86,156-174|th02/op/m_music.cpp:956、th02/op/m_music.cpp:959、th02/op/m_music.cpp:978|
|189|自动演示输入 · 单按 Shift 或 Ctrl 也会退出演示|未见新偏差|退出检查剔除 Shift 和 Ctrl 位|Game/Original/OriginalFeatures.cpp:152-159|th04/main/demo.cpp:46、th04/main/demo.cpp:50、th04/main/demo.cpp:52|
|190|自动演示入场 · 关卡开场图等待期间可提前退出|未见新偏差|Logo 等待提前返回|Game/Stage/Stage.cpp:876-884,916-929|th04_main.asm:320、th04_main.asm:321、th04_main.asm:343|
|191|自动演示结束 · 按键与录制结束改走 50 次更新的共用淡出|未见新偏差|退出走速度10的调色板淡出|Game/Stage/Stage.cpp:925-927,803-814|th04/main/demo.cpp:46、th04/main/demo.cpp:50、th04/main/demo.cpp:56|
|192|自动演示对话 · 原版等实时按键，移植自动快进|未见新偏差|对话阶段采实键|Game/Stage/Stage.cpp:916-923|th04_main.asm:351、th04_main.asm:353、th04_main.asm:362|
|193|自动演示对话 · 开启对话那次更新可能丢掉已取的录制输入|未见新偏差|对话退出恢复保存的录制键|Game/Stage/Stage.cpp:929,976-980|th04/main/demo.cpp:52、th04/main/demo.cpp:53、th04/main/dialog/shared.cpp:233|
|194|演示文字层 · DEMO PLAY 以舞台帧重建硬件闪烁及可见状态|待证|独立时钟已接入，96/128 的亮灭占比缺硬件相位证据|Game/Stage/TextOverlay/TextOverlay.cpp:78-90,194-205、Game/Stage/Stage.cpp:798-799|th04/main/hud/overlay.cpp:145、th04/main/hud/overlay.cpp:147、th04/main/hud/overlay.cpp:148|
|195|Extra 幻月第 4 阶段 · 超时追加环会覆盖下一次扩宽扇使用的模板|未见新偏差|扩宽扇持续段读取追加环覆盖后的组别及速度|Game/Stage/Boss/BossStageEx.cpp:381-389,594-604|th04_main.asm:28542、th04_main.asm:28559、th04_main.asm:28562|
|196|四面等关底的特殊敌弹 · 加速量和转向次数共用一个字节|未见新偏差|加速度与转向上限共用字段|Game/Stage/EnemyBullet/EnemyBullet.cpp:516,585,626|th04/main/bullet/update[bss].asm:2、th04/main/bullet/update[bss].asm:3、th04/main/bullet/update.cpp:141|
|197|正常通关随机数 · 下一关填随机环时重置 PRNG 起点|未见新偏差|跨关用当前 seed 重填环|Game/Stage/Stage.cpp:162-174、Game/Original/OriginalFeatures.cpp:109-112|th04_main.asm:301、th04_main.asm:302、th04_main.asm:320|
|198|结局图片转场 · 转场开始后按取消键可跳过余下遮罩|未见新偏差|遮罩开始后不重新读取消键|Game/ED/Ending.cpp:454-458,595-598|th03/cutscene/cutscene.cpp:913、th03/cutscene/cutscene.cpp:916、th03/cutscene/cutscene.cpp:931|
|199|Staff Roll · 换页和卡片读入相对于音乐的时点|未见新偏差|首卡在黑入结束载入，换页在黑出后读图|Game/ED/Ending.cpp:494-511,530-538,551|th04_maine.asm:718、th04_maine.asm:719、th04_maine.asm:721|
|200|普通关底 Boss 奖分 · 每单位从 1,280 变成 1,000|未见新偏差|每单位内部加 1280，浮字乘十|Game/Stage/Boss/Boss.cpp:108-118|th04/main/boss/boss.hpp:13、th04/main/boss/boss.hpp:16、th04/main/midboss/defeat.cpp:24|
|201|普通关底 Boss 奖分浮字 · 省略横向坐标钳位|未见新偏差|X 限定在 0 至 384 像素|Game/Stage/Boss/Boss.cpp:116-118|th04/main/midboss/defeat.cpp:12、th04/main/midboss/defeat.cpp:13、th04/main/midboss/defeat.cpp:19|
|202|火花跨关初始化 · 原版只清火花槽游标的低字节|未见新偏差|按16字节槽换算保留高字节|Game/Stage/Stage.cpp:342-346,861、Game/Stage/SparkEffect/SparkEffect.cpp:17-33|th04_main.asm:320、th04_main.asm:325、th04_main.asm:946|
|203|计分浮字 · 整串数字相对中心右移 4 像素|未见新偏差|数字基点减4像素|Game/Stage/PopupNumber/PopupNumber.cpp:98-110|th04/main/pointnum/render.asm:43、th04/main/pointnum/render.asm:46、th04/main/pointnum/render.asm:61|
|204|六面幽香背景／Bomb · Bomb 遮住背景时仍推进图形状态和取数|未见新偏差|Bomb 遮底时不调用图形更新与重生取数|Game/Stage/Stage.cpp:998-1002、Game/Stage/Boss/BossStage6.cpp:552-563|th04_main.asm:365、th04_main.asm:372、th04_main.asm:6654|
|205|六面幽香背景 · 状态 10 和 11 的图形回到中央后起速太慢|未见新偏差|进入状态 10 即时 16，重生用 64|Game/Stage/Boss/BossStage6.cpp:815-820,845-850|th04_main.asm:8946、th04_main.asm:8959、th04_main.asm:9043|
|206|灵梦 A 型跨关追踪弹 · 首次射击重新瞄向 (0,0) 并可能多取随机数|未见新偏差|过关保留追尾目标及有效位|Game/Stage/Stage.cpp:325-334,862-864、Game/Stage/CharaBullet/CharaBullet.cpp:116-118|th04_main.asm:322、th04_main.asm:325、th04_main.asm:378|
|207|魔理沙 A 型跨关激光 · 首帧激光弹圈改用新关自机位置|未见新偏差|首轮取保留的子机位置|Game/Stage/Stage.cpp:317-320,867-868、Game/Stage/CharaBullet/CharaBullet.cpp:155-163|th04_main.asm:324、th04_main.asm:925、th04_main.asm:1975|
|208|自机弹绘制 · 普通弹和命中动画保留子像素坐标|未见新偏差|弹体及命中图使用整像素|Game/Stage/CharaBullet/CharaBullet.cpp:275-288|th04_main.asm:7073、th04_main.asm:7084、th04_main.asm:7086|
|210|结局文字框等待 · Shift 本身会确认或阻止松键|未见新偏差|等待和确认屏蔽 Shift|Game/ED/Ending.cpp:561-566,613-617|th03/cutscene/cutscene.cpp:158、th03/cutscene/cutscene.cpp:600、th03/cutscene/cutscene.cpp:785|
|211|结局瞬时亮度 · 白闪和下一条整图覆盖之间多一次更新边界|未见新偏差|延后一轮设亮度并继续解释|Game/ED/Ending.cpp:382-391,569-573|th03/cutscene/cutscene.cpp:716、th03/cutscene/cutscene.cpp:719、th03/cutscene/cutscene.cpp:721|
|212|结局脚本淡变 · 黑入、黑出和白入的首个亮度档缺少 VSync 对齐|未见新偏差|单独对齐首档后才按间隔推进|Game/ED/Ending.cpp:573-588|th03/cutscene/cutscene.cpp:655、th03/cutscene/cutscene.cpp:728、th03/formats/script.hpp:135|
|213|关卡转入结局 · 进入 MAINE 前的黑出启动时点和长度不同|待证|五面坏结局、六面及 Extra 已改速度16，尚需核初始对齐和交接轮的实际换页|Game/Stage/Boss/Boss.cpp:419-435、Game/Stage/Boss/BossStageEx.cpp:832-836、Game/Stage/Stage.cpp:803-814,1711-1722|th04/main/boss/boss.cpp:266,320-341、th04_main.asm:1021,1042,1062、libs/master.lib/palette_black_out.asm:40-68|
|214|结局评价 · 漏道具后的气合补正改用宿主随机数状态|未见新偏差|气合使用标题种子与直接取数，种子累计另见 #251|Game/Original/OriginalFeatures.cpp:51-54|th04_maine.asm:1097、th04_maine.asm:1099、th04_maine.asm:1200|
|215|Staff Roll · 启用 BGM 但 STAFF 曲目无法载入时的节拍门槛|未见新偏差|仅关音乐时用固定等待；载入失败按小节0处理|Game/ED/Ending.cpp:519-527|th04_maine.asm:717、th04_maine.asm:724、th04_maine.asm:730|
|216|Boss 掉落 · Windows MinGW 构建互换 X、Y 的随机偏移|未见新偏差|掉落拆成 X、Y 顺序取数|Game/Stage/Boss/Boss.cpp:194-196|th04/main/boss/boss.cpp:113、th04/main/boss/boss.cpp:163、th04/main/boss/boss.cpp:166|
|218|结局文字时序 · 文字遮罩或定时等待开始后仍可用 Esc 跳过|未见新偏差|锁定开始时的快进状态|Game/ED/Ending.cpp:257-281,599-623|th03/cutscene/cutscene.cpp:486、th03/cutscene/cutscene.cpp:494、th03/cutscene/cutscene.cpp:594|
|219|原版轨迹输入 · 数字小键盘的独立斜向位传到 Windows 后未参与移动|重开|轨迹高位已能驱动移动。实键只接 2/4/6/8，1/3/7/9 无映射，输入字也不产生位 8–11|Game/Stage/Chara/Chara.cpp:69-75、desktop/desktop_host.cpp:124-178、portable/Platform.cpp:113-114、gameLib/CommonFunction/CommonFunctionInput.cpp:24-39|th04/hardware/input_s.asm:71-105、th04/main/player/move.cpp:19-39|
|223|二面 Kurumi 超时退场 · 大爆炸开始时提前隐藏残余血条|未见新偏差|大爆炸仍绘制正血条|Game/Stage/Boss/BossStage2.cpp:540,638-639|th04_main.asm:19613、th04_main.asm:19616、th04_main.asm:19619|
|224|四面第一次中 Boss · 带血离场时血条提前消失|未见新偏差|首次离场保留正血条|Game/Stage/MidBoss/MidBossStage4.cpp:242-244,266-271|th04_main.asm:12344、th04_main.asm:12353、th04_main.asm:12359|
|225|HUD 最高分通知 · 首次追平或超过最高分时没有原版通知|未见新偏差|首次追平阈值登记提示|Game/Stage/Stage.cpp:642-648|th04_main.asm:4305、th04/main/scoreupd.asm:150、th04/main/scoreupd.asm:155|
|226|关卡分数步进 · 本帧得分到下一次关卡更新才开始滚动|未见新偏差|道具等更新后同轮推进滚分，换页相位另见238|Game/Stage/Stage.cpp:1049-1066|th04_main.asm:383、th04_main.asm:384、th04_main.asm:429|
|227|六面与 Extra 结局计分 · 结局登记包含原版尚未入账的余额|未见新偏差|结局移交使用已滚动分数|Game/Stage/Stage.cpp:837-843|th04_main.asm:25159、th04_main.asm:25160、th04/main/boss/boss.hpp:156|
|228|关卡切换／Dream · 上一关的 Dream 加分带进下一关|未见新偏差|普通进关重建 Dream 奖分|Game/Stage/Stage.cpp:183-185|th04_main.asm:319–325、th04_main.asm:319、th04_main.asm:700、th04_main.asm:934|
|229|同关续关／Dream · 固定把原版暂时保留的 Dream 加分归零|未见新偏差|仅清计数保留奖分缓存|Game/Stage/Stage.h:337、Game/Stage/Stage.cpp:1244|th04_main.asm:7292–7303、th04_main.asm:7292、th04_main.asm:7339、th04_main.asm:3674|
|231|Staff Roll 卡片散开 · 横向散开的两层改为上下移动|未见新偏差|横向分离时纵向偏移为0|Game/ED/Ending.cpp:703-706|th04_maine.asm:339–443、th04_maine.asm:339、th04_maine.asm:730、th04_maine.asm:759|
|232|Staff Roll 卡片散开 · 逐位面横坐标被吸附到 8 像素网格|未见新偏差|逐层传完整横坐标|Game/ED/Ending.cpp:697-710|th04_maine.asm:94–119、th04_maine.asm:94、th04_maine.asm:248、th04_maine.asm:361|
|233|成绩评价与庆祝画面 · 单按 Shift 或 Ctrl 能确认离开|未见新偏差|前后输入都剔除 0xC0|Game/Original/OriginalScenes.cpp:41-57|th04/end/entry.cpp:73–87、th04/end/entry.cpp:73、th04_maine.asm:1631、th04/hardware/input_w.cpp:6|
|234|Extra 梦月转幻月／评价统计 · 梦月退场的擦弹累计缺失|未见新偏差|换人对白前累计本关擦弹|Game/Stage/Boss/BossStageEx.cpp:814-822|th04_main.asm:18358–18361、th04_main.asm:18358、th04_main.asm:29473、th04/main/boss/boss.cpp:248|
|235|关后评价／关卡到达率 · 停止卷轴后的最后一轮从进度计数中剔除|未见新偏差|停卷未进战仍计入进度|Game/Stage/Stage.cpp:725-742,986-992|th04_main.asm:361–364、th04_main.asm:361、th04_main.asm:427、th04_main.asm:871|
|236|关后评价／低速率 · 低速帧的计数判定和采样点不同|重开|Windows 实际入口固定 RenderTiming(false)，正常帧即使超过等待门槛也不会累计低速帧，影响评价。计时判断写在被 CMake 排除的 Game/Game.cpp:354|CMakeLists.txt:43-50、Game/Game.cpp:354、portable/Game.cpp:112、Game/Original/OriginalFeatures.cpp:33-37,56,73|th04_main.asm:403-419,3769-3772、th04/main/slowdown.cpp:4-10、th04_maine.asm:1346-1359,1552-1558|
|237|杂兵离场／结局评价 · 脚本结束的杂兵被计入击破率分母|未见新偏差|脚本消失与移动离场分开统计|Game/Stage/Enemy/Enemy.cpp:213-214,234,243|th04_main.asm:12480–12508、th04_main.asm:12480、th04_main.asm:13004、th04_main.asm:13236|
|238|关卡音效／杂兵脚本 · 音效提交从画面翻页后移到绘制前|重开|末轮交换后提交已接通。正常追帧的中间轮走 tick(0)，仍在交换前调用 PostPresent，音效先于本批唯一一次换页提交|Game/Stage/Stage.cpp:1061-1076、portable/Game.cpp:112-114、desktop/desktop_host.cpp:1072-1087|th04_main.asm:403-434,13045-13049|
|239|敌弹绘制／反向云弹 · 生成帧的 16×16 实弹图被跳过|未见新偏差|大弹绘制直接扫当前活动池|Game/Stage/Stage.cpp:1011-1028,1137、Game/Stage/EnemyBullet/EnemyBullet.cpp:869-892|th04_main.asm:378–385、th04_main.asm:378、th04_main.asm:9734、th04_main.asm:26796|
|240|敌弹绘制／普通小弹 · 新入池小弹在移植里提前一轮显示|未见新偏差|小弹按更新时保存的槽表绘制|Game/Stage/EnemyBullet/EnemyBullet.cpp:815-818,912-920|th04_main.asm:378–398、th04_main.asm:378、th04_main.asm:9803、th04_main.asm:26827|
|241|敌弹绘制／弹图重叠 · 16×16 弹的槽位覆盖顺序反向|未见新偏差|大弹从末槽向前覆盖|Game/Stage/EnemyBullet/EnemyBullet.cpp:869-892|th04_main.asm:9729–9747、th04_main.asm:9729、th04_main.asm:9796、th04/formats/z_super_roll_put_tiny.asm:286|
|242|奖励清弹／仍处于云态的 16×16 弹 · 冻结中的云图被立即替换成 16×16 奖励图|未见新偏差|清弹状态下仍先判云图阶段|Game/Stage/EnemyBullet/EnemyBullet.cpp:873-896|th04_main.asm:9734–9794、th04_main.asm:9734、th04_main.asm:11409、th04_main.asm:11775|
|245|Extra 梦月、幻月／Boss 对话切换 · 同一首 Boss 曲在对话结束后重新起播|未见新偏差|对白起播后切人处只变更提示|Game/Stage/Dialogue/Dialogue.cpp:172-177、Game/Stage/Stage.cpp:742-774、Game/Stage/Boss/BossStageEx.cpp:131-146|th04/main/dialog/dialog.cpp:105–110、th04/main/dialog/dialog.cpp:105、th03/formats/script.hpp:109、th04/main/dialog/shared.cpp:233|
|246|四面灵梦、魔理沙及 Extra 梦月、幻月／预爆 · 过早停止写入 Boss 追踪坐标|未见新偏差|按更新前阶段保留预爆末轮目标，波幅非零除外|Game/Stage/Boss/BossStageEx.cpp:854-862、Game/Stage/Boss/BossStage4.cpp:999,1032-1038|th04_main.asm:378–383、th04_main.asm:378、th04_main.asm:4813、th04_main.asm:16784|
|247|结局图片转场／执行前已按住 Esc · 首张遮罩仍占用一次更新|未见新偏差|快进不启动遮罩计时|Game/ED/Ending.cpp:454-458|th03/cutscene/cutscene.cpp:908–942、th03/cutscene/cutscene.cpp:908、th03/cutscene/cutscene.cpp:1014、th04/end/entry.cpp:91|
|248|结局图片资源／Staff Roll 交接 · 已替换或释放的 PI 仍占用解码内存并反复重传|未见新偏差|换图和释放路径回收无引用图像|Game/ED/Ending.cpp:311-335,488|th03/cutscene/cutscene.cpp:54、th03/cutscene/cutscene.cpp:811、th02/formats/pi.h:13|
|249|结局文字等待／开始前已按住 Esc · 已快进的暂停仍被留到下一次更新处理|未见新偏差|快进直接清等待并返回继续执行|Game/ED/Ending.cpp:257-268|th03/cutscene/cutscene.cpp:486–501、th03/cutscene/cutscene.cpp:486、th03/cutscene/cutscene.cpp:594、th03/cutscene/cutscene.cpp:652|
|250|结局有时限的确认等待 · 松键采样当轮即消耗一帧等待|未见新偏差|松键当轮直接返回|Game/ED/Ending.cpp:613-619|th03/cutscene/cutscene.cpp:156–160、th03/cutscene/cutscene.cpp:156、th03/cutscene/cutscene.cpp:594、th03/cutscene/cutscene.cpp:777|
|251|普通及 Extra 开局随机数 · 标题菜单累计值改成系统时间取种|重开|进入开始游戏的确认轮也预增种子。原版在菜单处理后才递增，成功选机时 execl 进入 MAIN 不再返回循环尾。同起始值、同样普通菜单轮数下多加一次|Game/TitleScreen/TitleScreen.cpp:162-163,302-310、Game/GlobalVariableAndStatistics.cpp:536-550、Game/Stage/Stage.cpp:174|th04/op/m_main.cpp:367-374,631-662、th04/op/start.cpp:9-25、th04/op/start.hpp:16-35、th04_main.asm:299-302|
|252|游戏中的成绩档处理／随机数 · 成绩档重建及续关写榜缺少原版直接取数|未见新偏差|重建及续关写榜分别推进直接随机数|Game/GlobalVariableAndStatistics.cpp:536-550、Game/Stage/Stage.cpp:1236-1238|th04_main.asm:589–591、th04_main.asm:589、th04_main.asm:702、th04_main.asm:939|
|254|Extra 幻月阶段 2–6 · 波形逐行横移改用精确 `SinTable7`（`>>7`）|未见新偏差|波形以SinTable7乘振幅右移7|Game/Stage/Boss/BossStageEx.cpp:878-892|libs/master.lib/super_wave_put.asm:80–94、th04_main.asm:250、th04_main.asm:10024、th04_main.asm:27992|
|255|Extra 梦月入场 · 阶段 0 首帧在 `AdvanceDamage` 前清零炸弹保护|未见新偏差|首轮扣血判定前清保护|Game/Stage/Boss/BossStageEx.cpp:401-402,702-703|th04_main.asm:18059–18135、th04_main.asm:26053、th04_main.asm:18059、th04_main.asm:18096|
|256|Extra 梦月与幻月 · 受击闪白翻转与伤害清零移入 `DrawBoss`|未见新偏差|普通绘制消耗受击标志，重复绘制不再闪白|Game/Stage/Boss/BossStageEx.cpp:922-932|th04_main.asm:7527–7578,10064–10126、th04_main.asm:7527、th04_main.asm:10064、th04_main.asm:30142|
|257|四面灵梦、魔理沙背景 · 索引 0 脉冲同步提交 `SetGlobalPalette0`|未见新偏差|脉冲提交全局槽0并按硬件位宽填边|Game/Stage/Boss/BossStage4.cpp:977-978,1041,1153-1155|th04_main.asm:419–423,16566–16569,27280–27350、th04_main.asm:419、th04_main.asm:8788、th04_main.asm:16566|
|258|四面灵梦冲刺 · 残影改用 `DrawStageObjectImagePlaneOR(0x09)` 置 B+I 位面|待证|已按掩码置位9，但从RGB反查最近索引，重色时无法确定原有位面|Game/Stage/Boss/BossStage4.cpp:1059-1062、Game/Stage/StageResource.cpp:1056-1070|th04_main.asm:9917-9935、libs/master.lib/super_put_1plane.asm:54-91|
|259|四面灵梦、魔理沙击破 · 中心击破动画改 2× `super_large_put`（64×64）|未见新偏差|击破中心以两倍绘制|Game/Stage/Boss/BossStage4.cpp:1095-1099|th04_main.asm:4116–4163,9974–9993、th04_main.asm:734、th04_main.asm:4116、th04_main.asm:4150|
|260|四面魔理沙使魔 · 致死命中当轮击破图样 4 传入 `bit.hit` 白闪|未见新偏差|致死图样沿用bit.hit|Game/Stage/Boss/BossStage4.cpp:532,1088-1090|th04_main.asm:4063–4091,15083–15099、th04_main.asm:4063、th04_main.asm:15024、th04_main.asm:15083|
|261|四面魔理沙使魔 · 连接线端点算术右移 4 位取整像素|未见新偏差|线段端点算术右移取整|Game/Stage/Boss/BossStage4.cpp:1075-1077|th04_main.asm:4007–4055,15128–15144、th04_main.asm:4007、th04_main.asm:15047、th04_main.asm:15128|
|262|四面灵梦与魔理沙 · 过渡进大爆炸当轮继续更新阴阳玉/使魔|未见新偏差|预爆最后一轮仍调用附属物更新|Game/Stage/Boss/BossStage4.cpp:999,1032-1037|th04_main.asm:16794–16826,27827–27859、th04_main.asm:16794、th04_main.asm:15009、th04_main.asm:27827|
|263|四面灵梦、魔理沙超时退场 · 大爆炸期间保留 TRAM 残余血条|未见新偏差|转入帧更新血条，后续保留正值|Game/Stage/Boss/BossStage4.cpp:990-993,1042,1171-1174|th04_main.asm:16783–16826,27800–27859、th04_main.asm:16707、th04_main.asm:16783、th04_main.asm:27684|
|264|Extra 梦月转幻月 · `StartGengetsu` 保留跨人共享血条 `m_lastDrawnHP`|未见新偏差|换人未重置共享显示格数|Game/Stage/Boss/BossStageEx.cpp:119-135,828,858|th04_main.asm:18364–18369,29044–29050、th04_main.asm:18127、th04_main.asm:18262、th04/main/boss/bx1.asm:15|
|265|一面中 Boss 舱盖阶段 · 阶段 0 同步推进并显示原生血条|未见新偏差|阶段0也推进并显示血条|Game/Stage/MidBoss/MidBossStage1.cpp:203-208,246-248|th04_main.asm:10353–10357,10540–10541、th04_main.asm:25741、th04_main.asm:10326、th04_main.asm:10387|
|267|四面第二次中 Boss · 5600 帧重装保留首次逃逸残余血条|未见新偏差|第二次激活不清显示格数|Game/Stage/MidBoss/MidBossStage4.cpp:45,204-206|th04_main.asm:12426–12446、th04_main.asm:363、th04_main.asm:12219、th04_main.asm:12344|
|268|幻月阶段 2 模式 1 · 读写共用 `SharedTemplate()` 保留追加环组别|未见新偏差|起招后双扇不恢复组别|Game/Stage/Boss/BossStageEx.cpp:381-389,510-522|th04_main.asm:28218–28253,28992–29009、th04_main.asm:28203、th04_main.asm:28992、th04_main.asm:29028|
|269|幻月阶段 4 模式 0 · 蓄力四层读写共用模板保留追加环覆写|未见新偏差|四层蓄力持续操作共用数量和角间距|Game/Stage/Boss/BossStageEx.cpp:559-576|th04_main.asm:28445–28486,28992–29009、th04_main.asm:28093、th04_main.asm:28445、th04_main.asm:28517|
|270|幻月阶段 4 模式 0 · 持续段仅写出生方式，继承追加环覆写|未见新偏差|持续段只重写出生方式|Game/Stage/Boss/BossStageEx.cpp:578-588|th04_main.asm:28487–28505,28992–29009、th04_main.asm:28487、th04_main.asm:28517、th04_main.asm:28992|
|271|幻月阶段 5 模式 0 · 读写共用模板保留追加环与 `128-a`/`a-8` 写回|未见新偏差|两侧共用角依次作128减角和120减角|Game/Stage/Boss/BossStageEx.cpp:609-622|th04_main.asm:28599–28621,28992–29009、th04_main.asm:28583、th04_main.asm:28992、th04_main.asm:29313|
|272|幻月阶段 5 模式 1 · 落弹列后保留最右列原点供同帧追加环沿用|未见新偏差|最后一列原点保留到追加环|Game/Stage/Boss/BossStageEx.cpp:499,651-661,381-389|th04_main.asm:28732–28769,28992–29009、th04_main.asm:28647、th04_main.asm:28731、th04_main.asm:28992|
|273|Extra 梦月阶段 2 模式 0 · 读写共用模板，追加环后发 32 发小弹环|未见新偏差|共用环数量可继承32，下一轮重置小弹出生方式|Game/Stage/Boss/BossStageEx.cpp:294-308,381-389|th04_main.asm:17655–17703,18034–18046、th04_main.asm:17655、th04_main.asm:18034、th04_main.asm:18106|
|274|Extra 梦月阶段 2 模式 2 · 持续段不重写 `BT_angle`，继承追加环随机角|未见新偏差|持续双发不重置瞄准角|Game/Stage/Boss/BossStageEx.cpp:337-348|th04_main.asm:17740–17786,18034–18046、th04_main.asm:17740、th04_main.asm:18034、th04_main.asm:18196|
|275|Extra 梦月阶段 2 模式 3 · 持续段不重置组别，追加环后发两组 32 发转向黄球|未见新偏差|仅起招设置单弹，转向黄球可继承32发环|Game/Stage/Boss/BossStageEx.cpp:352-370,381-389|th04_main.asm:17846–17896,18034–18046、th04_main.asm:17846、th04_main.asm:18034、th04_main.asm:18181|
|276|四面魔理沙模式 7／Hard · 剩一至两只使魔时，每只切向蓝球从五发变为两发|未见新偏差|先调参，剩余不超两只时覆盖两种数量为5|Game/Stage/Boss/BossStage4.cpp:551-562,847-850|th04_main.asm:624、th04_main.asm:15164、th04_main.asm:15340|
|277|四面魔理沙无使魔模式 4、7 转模式 11 · 慢转环没有继承上一招最后写入的角度|未见新偏差|模式11不重置先前留下的角度|Game/Stage/Boss/BossStage4.cpp:673-676,773-775,858-859,867-874|th04_main.asm:15893–15945、th04_main.asm:15893、th04_main.asm:16316、th04_main.asm:16465|
|278|五面幽香 Defeat / DrawBackground · 转入大爆炸当轮仍以末段红色填边|未见新偏差|转入大爆炸先清槽0，填边读当前色|Game/Stage/Boss/BossStage5.cpp:335-337,486-496|th04_main.asm:365–383,419–431,1401–1418,8907–8912,14668–14693,25968–25974、th04_main.asm:365|
|279|结局 ReadFilename / PictureOp / StepScript · 图片和曲名的读取上限与反斜杠处理不同|未见新偏差|上限12字节，反斜杠不作为分隔符|Game/ED/Ending.cpp:51,148-157|th04/cutscene.cpp:1、th03/cutscene/cutscene.cpp:810、th03/formats/script.hpp:33|
|280|结局 PictureOp / StepScript · 移植额外识别大写的图片、淡变和显示子命令|未见新偏差|图片、显示和黑淡变子命令保留大小写|Game/ED/Ending.cpp:313-332,355,378-402|th04/cutscene.cpp:1、th03/cutscene/cutscene.cpp:199|
|281|自机／Miss 爆炸 · 爆炸图样使用浮点三角且缺少边界整图裁剪|未见新偏差|整数极坐标与整图边界检查|Game/Stage/Chara/Chara.cpp:447-452|th04/main/player/render.asm:78–123、th04/main/player/render.asm:78、th04/main/player/player.inc:28|
|282|自机 Bomb／圆环 · 第 48..80 帧未覆写全局圆环色且第 226 帧未复位|未见新偏差|前段设置共用环色，226恢复13|Game/Stage/Chara/Chara.cpp:555,582-585|th04_main.asm:6457,6529,6716、th04_main.asm:6457|
|283|六面幽香背景 · fadeFinished 缺少 8 位无符号回绕|未见新偏差|递增后掩成八位再比较 254|Game/Stage/Boss/BossStage6.cpp:786-789|th04_main.asm:9114–9116,9170–9172,9219–9221,9274–9276,9364–9366、th04_main.asm:9114|
|284|六面幽香背景 · 单色背景图形 121..127 未漂白导致乘色混入原色|未见新偏差|六面 121 至 127 先漂白，透明按索引保留|Game/Stage/StageResource.cpp:400-408|th04_main.asm:9488、th04/formats/z_super_put_16x16_mono.asm:1|
|285|二面 Kurumi、三面 Elly 背景 · 阶段切换当帧残留 1 帧旧索引 0 填边色|未见新偏差|更新后填边读当前色表|Game/Stage/Boss/BossStage2.cpp:526,628-630、Game/Stage/Boss/BossStage3.cpp:163,495-496|th04_main.asm:383,420–423,19685–19686,24257–24258、th04_main.asm:383|
|286|WebGL 地块图集 · Emscripten 端 m_tileAtlas 未同步全局索引 0 变色与动态合成地块|未见新偏差|合并图集以数量和48字节调色板判断重建|Game/Stage/Background/Background.cpp:314-352|th04_main.asm:420–423、th04_main.asm:420|
|287|一至五面 Boss 击破对白 · 战后对白前缺少 60% 画面压暗|未见新偏差|击破先设60，对话准备恢复100，与 dialog_pre 顺序一致|Game/Stage/Boss/Boss.cpp:410-416、Game/Stage/Dialogue/Dialogue.cpp:363-376、Game/Stage/Summary/Summary.cpp:105|th04/main/boss/boss.cpp:248-267、th04/main/dialog/shared.cpp:168-173|
|288|跨关状态／敌弹模板 · 连续过关清除了持久的 _bullet_template.BT_angle|未见新偏差|保留并恢复共用模板角|Game/Stage/Stage.cpp:148,166,339-340|th04_main.asm:910–955,8465–8516、th04_main.asm:910|
|289|关卡调色板加载顺序 · 后加载的 BFT/BMT 调色板会覆盖先加载的关卡 MPN 调色板|未见新偏差|有关卡MPN时不让后加载的BFT覆盖色表|Game/Stage/StageResource.cpp:170-180,629-642|th04_main.asm:720–860,29592、th04_main.asm:720、th04/formats/mpn_l_i.cpp:32|
|290|关卡发挥值周期递增 · playperf_raise(1) 位于分数奖命之后而非之前|未见新偏差|按下一帧号与残机求模，先调发挥再 StepScore|Game/Stage/Stage.cpp:992,1063-1066|th04_main.asm:434–476、th04_main.asm:434|
|291|前端共用菜单输入 · op::Cancel 将 X 键（INPUT_BOMB）当作取消键|未见新偏差|Cancel 只取 ESC，登记删字另行处理 X|Game/OP/ScreenSupport.h:22-24|th04/hardware/inputvar.h:14,20、th04/hardware/inputvar.h:14、th04/hardware/input_s.asm:113、th04/op/m_main.cpp:404|
|292|前端开场与菜单 · 未从输入字屏蔽 Shift（0x40）与 Ctrl（0x80）|未见新偏差|MenuKeys 屏蔽 0xC0，前端调用经此入口|Game/OP/ScreenSupport.h:22|th04/hardware/input_s.asm:142–151、th04/hardware/input_s.asm:142|
|293|前端音效开关 · op::Sound 读取配置 m_seMode 而非运行态 m_activeSeMode|未见新偏差|读取活动模式而非待生效档位，蜂鸣器另属 #23|Game/OP/ScreenSupport.h:26-29、portable/Platform.cpp:148-153|th04/op/m_main.cpp:417–430,504–517,544–549、th04/op/m_main.cpp:417|
|294|六面全灭坏结局 · EndStage 未置位 endSequence=2 与 complete 导致三处连锁偏差|重开|已设置 ES_BAD 与 complete，但未续关到六面全灭时仍会因 stage==5 且继续次数为零进入祝贺图。原版只对 ES_GOOD 或 Easy 显示|Game/Stage/Stage.cpp:1196,837-843、Game/Original/OriginalFeatures.cpp:38、Game/SchemeSwitcher.cpp:65-70,275-281,309-312|th04_main.asm:1033-1048,3450-3462、th04/end/entry.cpp:127-148|
|295|Easy 通关标记与未入榜保存 · Easy 通关永不置位通关星标，未入榜也不落盘标记|未见新偏差|Easy、Extra、Good 标记写到星标块，未入榜也保存|Game/HighScoreScreen/HighScoreScreen.cpp:140-147,175-181、Game/GlobalVariableAndStatistics.cpp:443-452,491-493|th04_maine.asm:2437–2482,2737–2739、th04_maine.asm:2437、th04/hiscore/view.cpp:499|
|296|排行登记未入榜等待 · 仅认确认/取消且允许连发跳过|未见新偏差|未入榜先松开再接受任意非零菜单输入|Game/HighScoreScreen/HighScoreScreen.cpp:175-182|th04_maine.asm:2737–2739、th04_maine.asm:2737|
|297|排行浏览退出转场 · 已接入退场黑出、返回标题黑入与原生 `CPMDPlayer::FadeOut(1)`|未见新偏差|退出发淡出 1，回标题黑入后等松键再播 OP|Game/HighScoreScreen/HighScoreScreen.cpp:164-169、Game/SchemeSwitcher.cpp:338-343、Game/TitleScreen/TitleScreen.cpp:85-87,145-158|th04/hiscore/view.cpp:419–443、th04/hiscore/view.cpp:419|
|298|排行登记绘制与清字 · 低速警告阴影与前景交错叠加，黑出前未清 TRAM 字母表|未见新偏差|退出隐藏字母表，警告先两遍阴影再两遍前景|Game/HighScoreScreen/HighScoreScreen.cpp:265-280|th04_maine.asm:2433–2434,2742–2745、th04_maine.asm:2433|
|299|结局评价气合（気合い） · 零道具生成时未优先判相等且随机数种子来源不同|未见新偏差|相等时 missSpan 为零，使用常驻标题值，累计边界见 #251|Game/Original/OriginalFeatures.cpp:47-55|th04_maine.asm:1098–1099,1172–1205、th04_maine.asm:1098|
|300|续关／Game Over 揭幕遮罩 · 对齐 36 帧（开头 4 帧纯黑 + `0x3F..0x38`）|重开|转入 1/7 当轮 timer=0 已绘制黑屏，后续 1..4 又绘制四次，合计五次。原版 0..3 四次后即画 0x3F|Game/Stage/Stage.cpp:1186-1187,1265-1279,1332-1348,1376-1393|th04_main.asm:3303-3372,3450-3488,3517-3549|
|301|续关／Game Over 盖幕遮罩 · 对齐前 3 帧空、`0x39..0x3F` 与末尾纯黑|重开|确认后切入 6 当轮仍以 32 绘制，与 31、30、29 合计四轮无遮罩。原版首轮即递减至 31，只有三轮空白|Game/Stage/Stage.cpp:1186-1201,1302-1332,1359-1373|th04_main.asm:3379-3448,3450-3488,3517-3549|
|302|成绩登记（高分入榜） · 名字登记底层阴影同步渲染实时 `entry.name`|未见新偏差|阴影与输入前景都取实时 entry.name|Game/HighScoreScreen/HighScoreScreen.cpp:225-239|th04_maine.asm:2079–2167,2780–2850、th04_maine.asm:2079、th04_maine.asm:2671|
|303|关卡开场 Eyecatch · 按难度切换加载 `EYE0.CDG`–`EYE4.CDG`|未见新偏差|常规难度索引 0–3、Extra 4，实际绘制取 m_pImgLogo|Game/Stage/StageResource.cpp:677-685、Game/Stage/Stage.cpp:1444|th04/main/ems.cpp:64–73,133–152、th04/main/ems.cpp:64、th04/shiftjis/fns.hpp:6|
