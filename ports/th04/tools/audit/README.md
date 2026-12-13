# TH04 Windows 原版自动对照

适用于本机提供的零售版和 ReC98 GAME=4 b6ba5b0。使用 Python 3.10+、NumPy、Visual Studio 2022 C++ x64 工具链，工作目录为 th04-port。只在本地使用原版文件和采集结果，不随工具发布。

## Windows 逻辑复核和重绘回归

[R10 路线、修复与复测记录](fix-results-r10.md) 覆盖四机体、五档难度、敌方激光、六面十字与安全圈、各关 Boss 私有状态、续关和结局入口。用 `route_matrix.py` 可独立生成新增的 29 条路线，无需真人 REP。暂停与对白期间的胡桃动画由 `th04-round2` 回归测试。

| 轮次 | 复测范围 |
| --- | --- |
| [R5](fix-results-r5.md) | 七条固定路线 |
| [R6](fix-results-r6.md) | 四面两条路线 |
| [R7](fix-results-r7.md) | 二面、三面和共用提示 |
| [R8](fix-results-r8.md) | 文字层与显示时序 |
| [R9](fix-results-r9.md) | 五面、六面击破画面 |
| [R10](fix-results-r10.md) | 37 条逻辑路线与暂停、对白重绘 |

## 六面和 Extra 的帧内对照

[逐项修复复测](fix-results.md) 保留每一步的消除与新增像素数、最终残差和复查命令。打开本机 `traces/fix-review/index.html` 可查看修复前后的同帧画面。

[绘制对照与第二层检查](detail-analysis.md) 记录了本机两条完整路线的差异分类、复现命令和已知盲区。独立报告位于 `traces/draw-review/s6/index.html` 和 `traces/draw-review/s7/index.html`，可跳转到同帧的画面和对象槽。默认构建不开启这组采集。

## 任意单关采集与对照

先按下节命令构建带采集功能的 DOSBox-X 和 Windows 移植版。以下命令在项目根目录执行，每轮使用新的输出目录。

```powershell
# 一面完整测试路线。两次运行原版，校验状态、画面和退出原因。
python tools/audit/capture_stage.py ../th04-recorder-kit/GENSO traces/s1-source --stage 1 --stage1-route ../th04-port-replay/replay01.rpy --repeat
python tools/audit/run_stage.py traces/s1-source traces/s1-check --exe build/th04-port.exe
Start-Process -FilePath (Resolve-Path traces/s1-check/index.html)

# 六面独立开局，测试前 600 个逻辑帧。没有提供按键时默认按住射击。
python tools/audit/capture_stage.py ../th04-recorder-kit/GENSO traces/s6-source --stage 6 --frames 600 --rank 2 --seed 318 --power 64 --repeat
python tools/audit/run_stage.py traces/s6-source traces/s6-check --exe build/th04-port.exe
```

- `--stage 1..7` 对应一至六面和 Extra。普通关 `--rank 0..3`，Extra 使用 4 和 Turbo。可指定 `--player 0/1`、`--shot 0/1`、`--lives`、`--bombs`、`--power`、`--turbo`、`--seed`。每次都是独立开局，不包含前一面的分数、动态难度和其他继承状态。
- 输入源互斥。`--keys` 接受每个逻辑帧一个小端 uint16 的 Windows 按键字。`--rpy` 提取旧版非练习 v1 回放中指定关的输入和初始参数，保留旧版对白期间按屏幕刷新计数的按键，因此不能保证重现原通关结果。`--stage1-route` 仅适用于本机指定 SHA-256 的 replay01.rpy，取灵梦 A、Lunatic，设为 5 残机、3 Bomb，删去 251 个对白刷新输入，保留 7,150 个逻辑帧，接着按住 Z+X 至切关或 12,800 帧上限。路线只控制开局和按键。
- `--frames` 可截断输入，最多 65,535 帧。采集成功表示达到了记录边界。请看 `capture.json` 的 `termination`，`input_end` 只说明输入用尽，`next_stage` 才是正常切关。直接进入 MAINE 的末尾不完整循环单独写入 `terminal.bin`，不充作完整帧。六面好结局与 Extra 另行校验入口，未采集 MAINE 内部的剧情画面。
- 默认加速，`--realtime` 关闭加速。`--logic-only` 跳过画面采集或对照。原版始终在临时副本运行，保留相邻的 `-repeat` 目录供复验。对照可带 `--previous traces/s1-check`，要求关卡输入及长度相同。每帧统计此前和当前相对同一原版画面减少、新增的差异像素。复测只需重跑移植版。
- `index.html` 按原版阶段列出差异和峰值，可离线点入 `viewer/index.html`。Shift 点击选择附近的对象，或手动切换对象池和槽位。保留原始 RGB 与每通道高 4 位的比较，均包含全屏 HUD。逻辑不一致或采集异常返回非零，画面差异独立报告。
- Windows 可选环境变量 `TH04_PC98_FONT` 指向用户已有的 2048×2048 PC-98 字库。单关工具自动尝试与采集端相同的 `../th04-recorder-kit/dosbox-x/FREECG98.bmp`，未提供时仍使用系统字体。网页端不受影响。本地字库、游戏、录制画面、内存转储和回放不随工具分发。

### 取样与判断范围

`TH04_STAGE` 单独启用 `th04_stage.inc`。原版通过 MAIN 模块 +AB25 选择初始参数、+AF4A 设置关卡和火力，保留正常模式初始化，demo_num 始终为 0。+AB9E 记录初始态，+ABA7 和 +ABBE 分别在脚本更新前后写入同一按键。对白阻塞期间仅模拟按下与释放，不计新逻辑帧。+AC8B 标记翻页，+ACF7 记录本帧结束的 DGROUP 和 resident。画面取翻页后首个完整扫描输出，可能包含后续文字层写入。不能用整段图像移帧来消除差异。

`run_stage.py` 只向 Windows 输入初始记录和每帧按键，不按原版结果逐帧回写。除 DEMO 字段外，对照切关、背景滚动、Boss 和 16 槽圆环。见 `compare.py` 的字段定义。原版保留 64 KiB DGROUP 和 256 字节 resident，双方映射的字段只是其中一部分。未单独验收阻塞对白内部的每次刷新、音频、结局和跨关继承状态。

### 2026-12-12 单关实测

- 一面 `traces/stage1-original` 两次原版均在第 10,669 个逻辑帧结束时进入 Q_NEXT_STAGE。原版状态文件 SHA-256 为 `1f3b439f76202b3058f182c30b59be25d1fd2599dbcd6f8e1e6edaf4210cef42`，画面为 `f947c5aed4a4118be746fb9006211cb80c0222aecef5ff60e1d9700f01e211f2`。
- Windows 本地报告 `traces/stage1-r6/index.html`。初始态、44 个字段和九类对象中的 405,178 条记录全部对齐。灵梦 A 路线上自机激光为零条。最终显示分数 7,103,520，3 次失误。修复涉及橙进场锁定、弹幕模板、击破与结算、背景停滚、共享圆环颜色、文字与遮罩、调色板及点绘制。参见 ReC98 的 th04_main.asm:6455–6498、7850–7969、20365–20634，th04/main/boss/boss.cpp、explode.cpp、circle.cpp 和 hud/overlay.cpp。
- 全屏高 4 位一致 9,191 帧，游戏区一致 9,708 帧。差异像素从中间版本 R2 的 4,651,548 降至 R6 的 122,857，包含 16,647 个新差异。按 8 位原始 RGB 严格比较仅 1,196 帧一致。剩余差异应先看第 6,497、10,179、10,180 帧的对白框与场景交界，再查 HUD、闪烁和边缘像素。比较器没有跳过这些帧。
- 开局短片 `traces/stage-start-final/index.html`。各关采用 `--stage N --rpy ../th04-port-replay/replay01.rpy --frames 144 --repeat`，Extra 改用 replay02.rpy。七关复采逐字节一致，Windows 逻辑均通过。一至四、六和 Extra 的开头每帧高 4 位全屏一致。五面第 23、31、39、47、55 帧共 233 个像素有差异，恰逢进入遮罩切换，原因仍待查证。
- 本地报告位于忽略目录。复查时以各目录的 `run.json`、`logic.json`、`visual.json` 和原版 `repeat.json` 为准。后续全关验证见下节。

## 从开局到切关或结局入口

打开本地 `traces/all-stages/index.html`。关卡名进入分阶段报告，橙色时间轴每格对应 1% 的进度，点一下跳转到该区间差异最大的帧。逐帧页可播放、暂停、前后步进、切换颜色比较口径，或查看对象槽。Extra 的梦月与幻月有单独入口。`stages.json` 列出每关的首个 Boss 帧、换人帧、画面与逻辑统计、可执行文件和按键指纹。

### 2026-12-12 全关实测

同一 Windows 可执行文件 `5c4dd34603827166b94622e68fe6422c336d4b19449c65f8396e8fb97493360f`，每关一条固定路线，均无续关。原版状态、画面和按键在各关保留的两次采集中逐字节一致。Windows 初始化与逐帧对照覆盖 44 个字段和 9 类对象，未发现已映射字段差异。二至六面和 Extra 共 94,506 帧、9,567,790 条对象记录，加上一面共 105,175 帧、9,972,968 条。这里只统计实际激活的对象。没有覆盖所有难度、机体、Boss 分支、敌方激光私有状态或连续通关的跨关继承。

| 关卡 | 完整帧 | 全屏高 4 位相同帧 | 差异像素占比 | 最大差异帧 | 最后完整帧显示分数 | 失误 |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 10,669 | 9,191 | 0.0045% | 10180 | 7,103,520 | 3 |
| 2 | 9,962 | 7,735 | 0.0364% | 9414 | 7,245,030 | 0 |
| 3 | 13,703 | 9,264 | 0.0784% | 13179 | 10,821,010 | 2 |
| 4 | 18,146 | 12,010 | 0.1370% | 5523 | 13,878,840 | 0 |
| 5 | 13,491 | 10,342 | 0.0517% | 13001 | 9,333,780 | 0 |
| 6 | 14,054 | 5,005 | 1.1924% | 13578 | 13,640,390 | 0 |
| Extra | 25,150 | 9,105 | 0.8161% | 14581 | 43,349,030 | 1 |

七关高 4 位全屏相同 62,652 帧，差异像素占 0.3989%。相对基线目录 `traces/series-final`（本轮最后一次画面修改前，逻辑已对齐），差异像素从 192,573,457 降至 107,393,985，包含 284,367 个新增差异。原始 RGB 仍有 2,311,790,937 个差异像素。不同颜色口径不可混为一项。六面与 Extra 合计占剩余高 4 位差异的 88.87%。优先检查六面第 5350 帧进场遮罩、第 13578 帧击破和 Bomb 叠加、Extra 第 14581 帧和第 20878 帧的对象绘制。新增差异峰值分别见六面第 13812 帧与 Extra 第 23053 帧。三面第 13270 帧和五面第 13100 帧的结算亮度修正可直接在 `visual.json` 复核。

### 重跑已冻结的路线

下面的命令只重跑当前 Windows 程序。保留原版采集目录和相邻的 `-repeat`，指定新的输出目录。两份原版采集的输入、全部内存记录、画面和退出文件必须按字节一致。汇总会拒绝缺失复采凭据、不同的 Windows 程序或未走到预期终点的样本。

```powershell
$gold = @('stage1-original','series-c/s2','series-d/s3','series-c/s4','series-b/s5','series-b/s6','series-b/s7')
$out = 'traces/all-stages-recheck'
foreach ($n in 1..7) {
    $src = Join-Path traces $gold[$n-1]
    python tools/audit/run_stage.py $src "$out/s$n" --exe build/th04-port.exe --previous "traces/all-stages/s$n"
    if ($LASTEXITCODE -and !(Test-Path "$out/s$n/summary.json")) { throw "Stage $n failed" }
}
python tools/audit/stage_index.py $out
```

### 重新采集

```powershell
# 从开局参数和固定按键重新采集，不启用引导
python tools/audit/capture_stage.py ../th04-recorder-kit/GENSO traces/check-s3 --stage 3 --plan traces/series-d/s3/stage.bin --repeat
# 从用户本地回放的开局部分探索路线，保存按键，再关闭引导复采
foreach ($n in 2..7) {
    $rpy = if ($n -eq 7) { 'replay02.rpy' } else { 'replay01.rpy' }
    python tools/audit/capture_stage.py ../th04-recorder-kit/GENSO "traces/new-s$n" --stage $n --stage-route "../th04-port-replay/$rpy" --repeat
    if ($LASTEXITCODE) { throw "Stage $n failed" }
}
```

- `--stage-route` 校验源回放指纹，二至六面使用 Lunatic 灵梦 A，Extra 使用魔理沙 A。独立开局设为 6 残机、6 Bomb、128 火力和 Turbo。种子来自回放。前缀按关卡依次保留 1,800、1,600、1,900、1,200、1,400、1,600 帧的移动，再由 `TH04_GUIDE` 根据当前物体选取移动、射击与 Bomb 键。34,000 帧为输入上限。未修改敌人、碰撞、伤害、分数、计时和随机状态。该路线不代表原回放可通关。
- 第一次运行生成的 `stage.bin` 含完整按键。第二次原版运行和所有 Windows 对照均关闭引导。`--plan` 可直接读取该文件，拒绝关卡不符、头部计数错误或截断的输入。`--frames` 可截短测试。更换 DOSBox 构建后，按新构建独立复采两次。
- 二至四面早期尝试有少量内存字节不一致，画面文件相同。三面又出现过第 10,923 条记录的 DGROUP +0xCD8E 变化。原因未确定，没有屏蔽或归一化这些字节。保留早期样本，重新运行同一脚本，最终采用通过完整哈希校验的独立样本对。复采通过只说明这一对样本相同。
- 六面与 Extra 在 MAIN+0xE7FD 调用 GameExecl。该次不完整循环不翻页。Windows 单独多执行一个原始按键，先核验此前全部 JSONL 记录字节一致，再检查同一步触发通关、角色状态、按键及击破阶段。原版出口码和 Windows 检查结果见各自 `terminal.json`。未把这一步算作画面或完整逻辑帧。
- 本次修正参考 ReC98 GAME=4 的 `th04/main/midboss/defeat.cpp`（16 位乘积）、`th04/main/boss/boss.cpp:248–354`（同步对白、换人和结算）、`th04_main.asm:6455–6465,6527–6537,6695–6714,14175–14195`（调色板写入顺序）、`9480–9488`（六面单色图形）、`15211–16358,18783–19090,22162–22172,23498–24106,28448–28620`（圆环顺序、共享发射模板）。Extra 的更新函数以加载地址重定位，梦月切到幻月后仍继续核对同一 Boss 的槽位。

## 建立 DEMO 基准并复测

```powershell
python tools/audit/build_dosbox.py
cmake -S . -B build/audit-clean -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build/audit-clean --target th04-port
python tools/audit/run_audit.py --oracle traces/oracle01 --genso ../th04-recorder-kit/GENSO --rec build/round2-test --exe build/audit-clean/th04-port.exe --output traces/new-run
```

首次使用时指定一个尚不存在的基准目录。工具将原版复制到临时目录，启动带采集模块的 DOSBox-X 2023.05.01，等待自然播放 DEMO1 至 DEMO4。请勿向该窗口输入按键。模拟器退出后复用基准，只重新运行移植版。已有基准时可跳过构建模拟器。更换原版、配置或采集器后请指定新基准目录。基准和单次完整报告各需约 3 至 4 GiB 空间。

每次测试使用全新输出目录。可加 `--previous traces/new-run` 与上次同版本基准的移植版对照。可选的 `--rec` 指向已解包 DEMO1.REC 至 DEMO4.REC 所在目录，启用原版和移植版输入逐字节校验。未提供时双方仍独立播放包内输入。输出 index.html、issues.json 和各段的 logic.json、issues.jsonl、visual.json、viewer/index.html。逻辑不一致或采集错误会返回非零。画面按实际差异统计，逻辑通过不代表画面通过。

## 采样边界

- 原版只读采集由 TH04_AUDIT 打开。模拟器 normal 核心检查已重定位的模块位置、指令特征、resident 和 DEMO 编号。启动脚本校验 MAIN.EXE SHA-256。保留原始 DGROUP 64 KiB 和 resident 256 字节以便离线扩展字段。
- 原版模块 +AB9E 首次进入主循环时取初值，+ABA7 在 DemoPlay 返回后取输入，+AC8B 翻页写入后标记显示帧，+ACF7 计分返回后取结束状态。后者 stage_frame 已加一，故结束标签减一。第 3996 次结束对应逻辑帧 3995。
- 画面保存翻页后首个完整 RENDER_EndUpdate 的 640×400 RGB，不自动平移帧号。它包含 TRAM 文字与闪烁，不能据此断言 HUD 数值与上一逻辑步骤同步。会检查双路帧号完整性。旧 AVI 预览仍支持固定偏移，明确显示估算对齐。
- 移植版以独立 --demo 初始化和运行。TH04_AUDIT_OBJECTS 加 --dump-trace 输出额外对象，常规回放不启用。按槽位比较，保留已分配且正在消亡的对象。逐帧比较 39 个字段、440 个敌弹槽、32 个敌人槽、96 个火花槽、68 个自机弹槽、32 个道具槽，以及中 Boss 和自机激光的已映射属性。页面显示上述 39 个字段和七类对象。对象数是逐帧活跃槽位累计值，同一对象可以出现多次。精确 RGB 和高 4 位对照分别报告，后者用于诊断模拟器 DAC 扩展方式的影响。
- 查看器按空格播放，左右键逐帧，点图放大。切换对象池后，按 Shift 点击画面选取附近槽位。跳转链接用 #帧号。热图只辅助定位，不自动修正运行状态。

## 本轮发现

1. th04_main.asm:418、434–476。过去在计分前轮询，造成显示分数及加残机的假差异。改用计分后采样后，DEMO1 的 3302 个显示分数差异及第 3399 帧残机差异消失。
2. th04/main/bullet/add.cpp:469–500、th04_main.asm:10762、11655、12254。弹池由 spawn_type 决定，小弹仍复制模板 patnum。修复 EnemyBullet 与三处中 Boss 模板保留逻辑，DEMO1/3/4 最早出现在 2875/1821/2711 帧的差异消失。
3. th04_main.asm:9740–9746、9807–9812、9824–9831 及 th04/main/scroll_y_1.asm。小弹上半部使用调色板 15，弹体绘制前用算术右移取整。仅修正绘制位置，不回写定点运动状态。
4. th04/main/enemy/enemy.hpp:18–21、th04_main.asm:17184。enemy_t.age 为单字节，移植版改为单字节回绕。四段 DEMO 首次差异分别为 655、855、815、3555 帧。

5. th04_main.asm:7001–7010、7073–7080、7156–7166。自机弹命中时立即把图案编号改成 40，之后每四步推进一次。此前绘制时临时计算正确，但状态中仍存储原图案。DEMO1 第 344 帧的 26 号槽是首例。
6. th04_main.asm:12421–12424。四面中 Boss 进入 0xff 时 HP 归零。DEMO1 第 3506 帧原版为 0，修复前为 -6。
7. th04/main/enemy/render.asm:70–85 和 th04_main.asm:1572–1578。受击遮罩用调色板 15。item/render.asm:15–25、player/render.asm:18–25、55–70、th04_main.asm:7985–8046 规定道具、自机、子机及中 Boss 爆炸在提交图像时取整。
8. th04_main.asm:374–397 和 th04/main/pointnum/{inv_upd,render}.asm。先建立本帧可见槽位清单，后生成的新得分数字通常下一帧才显示。DEMO3 第 1967 帧可以复查大量同步消弹时的结果。

## 比较口径

- 画面回归逐像素区分本次对齐和本次新增。DEMO PLAY 的 144×16 矩形单列计数，位置是 (144,192)。该数字包含穿过文字区域的物体，不能全部归因于闪烁。全屏统计始终包含该区域。
- 扩充字段后，旧 trace 缺少新槽位时会拒绝比较。可在修复前先用新字段采集，执行 compare.audit(..., video=False) 生成逻辑基线，再给 run_audit.py 同时传入 `--previous 旧画面目录 --previous-logic 修复前同字段目录`。两份基线须使用同一原版和输入。链接 `#344,3,26` 表示第 344 帧、自机弹池、槽位 26。帧号和池编号从零开始。
- 原版 DGROUP 表按零售版固定布局解析。shots 从 0xB55E 起每槽 18 字节，items 从 0xAF34 起每槽 20 字节。中 Boss 使用 0x46B2 活跃标志和 0x53B4 起的状态。自机激光使用 0x42C8 起的状态与 0x18DA 周期，仅在持续时间非零时比较。

常规 DEMO 对照尚未覆盖敌方激光池、Boss 私有攻击数据、各随机数调用点和未走到的攻击分支。六面和 Extra 的可选采集另查两个粗激光槽和部分 Boss 私有状态。显示差异仍需定位，单次采集也不足以证明所有硬件时序可重复。

## 四段 DEMO 验证记录（2026-12-12）

本机报告位于 `traces/audit-r4/index.html`。画面对照基线为 `traces/audit-r1`。扩充字段前后的逻辑比较使用 `traces/r2probe`，已核对该批次所有旧字段与 R1 一致，并校验解包后的 REC。各目录均为本机忽略的采集产物。

| DEMO | 关卡 | 已映射字段差异，修复前 → 后 | 4 位色阶差异像素，R1 → R4 | 其中新增 |
|---|---|---:|---:|---:|
| 1 | 四面 | 31,975 → 0 | 2,251,684 → 659,511 | 180 |
| 2 | 一面 | 4,786 → 0 | 1,896,769 → 1,211,978 | 45 |
| 3 | 三面 | 18,082 → 0 | 1,493,288 → 412,429 | 452 |
| 4 | 二面 | 14,065 → 0 | 2,627,826 → 1,237,549 | 234 |

四段各 3,996 帧。4 位色阶差异中 2,951,640 个像素在 DEMO PLAY 矩形内。严格 RGB 差异共 91,795,596 个像素。可复查 DEMO3 第 1967 帧，消弹帧 4 位色阶差异从 R1 的 9,427 降到 0。仍应复查 DEMO4 第 3122 帧，整屏 4 位色阶差异 19,641，画面形似纵向错开一像素，尚未证实属于移植逻辑或采集时序。未为任何特定帧添加渲染补丁。
