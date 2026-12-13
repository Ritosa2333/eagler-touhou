# 六面与 Extra 的帧内状态和绘制对照

> 以下为修复前的诊断记录。后续各项修复和回归数据见[逐项修复复测](fix-results.md)。

本轮用同一套按键重跑原版和 Windows 版。此前比较的字段仍然零差异。新增采样发现六面背景时钟、幻月波形相位等状态并未对齐。另有一些差异只有在同一帧内区分更新、绘制和翻页才能看到。本轮只改采集和分析，未修正下列游戏行为。

报告由本机采集生成，不随源码分发。生成后打开六面 `traces/draw-review/s6/index.html` 或 Extra `traces/draw-review/s7/index.html`。点首差帧选项目，或输入下表帧号，再点“打开同帧画面对照”。左右键前后逐帧。画面差异按 640×400 全屏、RGB 每通道高 4 位计数。帧号从 0 开始。路径和帧号只适用于这两条固定路线。

| 分类 | 复查帧 | 观察结果 | 判断 |
|---|---|---|---|
| 背景状态 | 六面 #13575 | 56 个图形所在的背景系统停走 35 帧，状态差异持续 479 帧 | 确认更新条件不同 |
| Boss 前景 | Extra #15109 | 全部 2,587 个波形帧的相位相差 117 | 确认换人时的状态继承差异 |
| 绘制分支 | Extra #23054 | 13,376 个可比前景帧中 808 帧绘制方式不同 | 确认调用差异，需查受击标记的寿命 |
| 计分与消弹 | 六面 #7791、Extra #10070、#14581 | 加命当帧分别有 224、30、134 颗活跃小弹匹配 Windows 图案提交 | 高置信时序问题，原版消弹前分支尚未直接采样 |
| 输出调色板 | 六面 #5350 | 软件值一致，翻页时原版显卡与 Windows 推算颜色不同，共 193 帧 | 确认原版软件值和显卡生效值分离 |
| 线条光栅化 | Extra #20878 | 6,903 条可辨认的预警线均落在 Windows 提交坐标左侧一列 | 确认落点偏差，粗激光槽值一致 |
| 缩放锚点 | 六面 #13573 | 64 帧击破动画，推算的顶边相差 64 像素 | 需定位最终可见边界 |

## 证据与修复边界

下文 MAIN 指 ReC98 的 `th04_main.asm`，以 GAME=4、`b6ba5b0` 为准。地址为这份零售版的 DGROUP 偏移或装载后归一化的代码偏移。每项按可比较的帧独立统计，同帧可能命中多项。不得用命中帧的全屏像素和估算某一问题的修复收益。

### 1. 六面击破时的背景分派

- MAIN 362–375、6690 附近、9431–9490，`th04/main/boss/boss.cpp:222–234`。记录两个背景入口 4268h、426Ah，控制字节 BA90h、BA91h，BA92h 起 56 组位置、角度、速度，以及 BBE8h、BBEAh。Windows 侧见 `Game/Stage/Stage.cpp:1114–1117`。
- #13574 帧末，Bomb 期间的背景入口从 7DC9h 换成 20C8h。#13575–13609 原版背景时钟保持 0，Windows 仍在推进。#13610 恢复后，双方都画图形，位置或图案又连续错开 444 帧，直至路线结束。8,854 个可比帧中 479 帧状态不同。另有 803 帧提交与否不同，包含被 Bomb 遮挡的帧。
- #13578 两边亮度均为 162。136,083 个不同像素中有 120,570 个从原版 AAE 变成 Windows AAA。要查当前实际被分派的背景函数，单靠 Bomb 遮挡区间无法覆盖击破切换。
- 同时发生的缩放另列。见 `Game/Stage/Boss/BossStage6.cpp:923–930` 和 `gameLib/Graphic/2DImage.cpp:62`。MIKO32.BFT 的 32×32 图案放大三倍时，Windows 下边缘不动，推算上边缘比原版提交的 Y 高 64 像素。需单独验证原版缩放着色范围和裁剪，不能把这 64 帧都算作背景问题。

### 2. Extra 换人与受击闪白

- MAIN 18012–18022、10037–10060，`Game/Stage/Boss/BossStageEx.cpp:136,470–472,863–864`。梦月使用共享角度，原版 #14769、#14770 的 53DEh 都是 117。Windows 用独立的 `m_angle`，换人时把 `m_waveAngle` 清零。#15109 双方幅度为 2、波长为 78，提交相位分别为 117 和 0。所有可比波形帧的相位差取模 256 均为 117。应从状态传递入手，不能硬编码路线里的 117，也没有理由平移 Boss 碰撞中心。
- MAIN 10060–10125，`BossStageEx.cpp:851,933–938`。#23053 波形幅度仍为 1，原版 53DCh 残留伤害为 7。#23054 原版左右半身都走 `super_put_1plane`，掩码 FFC0h，Windows 走普通绘制。波形路径绕开清除操作，而 Windows 更新开始时清空 `m_bHitThisFrame`。这是首差帧的解释，尚未逐次验证全部 808 帧的触发来源。

### 3. 同帧加命与消弹

MAIN 387–400、425–476、4252–4261、9803–9831 将弹幕绘制放在计分加命之前。Windows 见 `Game/Stage/Stage.cpp:784,1214,1315` 和 `Game/Stage/EnemyBullet/EnemyBullet.cpp:901–911`，绘制时已能看到计分设置的清弹计时。两边帧末都可能是 20。

Extra #14581 分数从 21,999,730 到 22,000,530，残机从 9 到 10。Windows 提交的 134 颗小弹均能按图案和中心一一匹配。可复查 152 号槽的图案 86，中心 (122,282)。全屏有 15,471 个像素不同。工具排除了上一帧已在消弹的情形，并按装载顺序和 BFNT 头恢复中心，包含 #10070 使用的 32×48 图案 0。原版绘制时的清弹标志来自执行顺序推断。下一步应在原版小弹分支入口直接采样并与加命前后对照，避免改变 Boss 主动消弹等其他路径。

### 4. 调色板及线条的实际输出

- MAIN 420–423，提交前检查位于 AC67h，待提交标志为 5393h。两关每帧翻页时，双方软件调色板高 4 位与亮度都一致。六面 #5198–5390 共 193 帧，原版显卡寄存器仍与按当前软件表计算的颜色不同。#5350 两边软件表对应色都为 FFF，原版实际为 FEE，Windows 为 FFF，这一对颜色占 110,742 个不同像素中的 110,520 个。#5391 恢复一致。原版读 DOSBox-X 的 `pc98_pal_analog`，Windows 表列是按亮度推算，页面另列实测像素对。
- MAIN 10143–10184，`BossStageEx.cpp:952`、`Game/Stage/StageResource.cpp:825` 附近。六面 36 帧及 Extra 517 帧预警线的提交坐标一致。工具在 X 左右各一列内要求只有一列过半高度同色、同时与两侧不同。六面 72 条和 Extra 6,831 条可判定的线全部是原版 X、Windows X−1。另有 1 条无法判定。#20878 可见 44→43、68→67。应单测垂直线的像素取样规则。
- MAIN 3131、13446 附近及 `th04/main/bullet/laser_t.hpp`。42F0h 起两个 24 字节敌方粗激光槽，比较活动标记、原点、计时、预警和保持时长、色号、最大半径、当前半径与增速。六面 124 帧、Extra 612 帧有活动槽，全程无状态差异。未使用槽的残留字节不比较。此结论不证明激光所有像素或其他路线一致，也不支持改碰撞半径。

## 仍未解释的部分

- 未命中上述任何观察项、但画面有差异的帧还有六面 1,519 帧、Extra 12,141 帧。查看页面中的“仅画面不同，未命中观察项”，可跳到最大样本 六面 #4968 和 Extra #19676。这两个样本分别有 28,569 和 13,619 个不同像素。命中某项的帧也可能还有其他原因。
- 六面 6,778 帧 Windows 前景含小数坐标，只作线索。入场 BB 蒙版的动画帧编号在六面 64 帧、Extra 128 帧一致，未逐位验证遮挡结果。梦月击破使用的 `super_large_put` 未配对。普通小弹位图、文字层、裁剪和所有纹理内部像素尚未完整采集。
- 优先复查六面背景分派、幻月相位继承和加命当帧的消弹分支。每次单独改动后，用相同按键重跑常规对照，检查首差帧、受影响区间及全关新增差异，再建立新的绘制对照。不得把沿用旧基线的采集一致性检查当作修复后的通过条件。

## 本机复现

本次完整路线是六面 14,054 帧、Extra 25,150 帧。原版的按键、内存、视频、结束标记和末尾快照与原来的重复采集逐字节相同。Windows 开启采集后的输入、逻辑和视频也与各自基线逐字节相同。旧字段重新核验无差异。常规对照中，判断幻月接管的地址已从 BCDCh 校正为 BCDEh，参照 `th04/main/boss/boss.cpp:268–310` 及原版代码 1E5B1h、1E821h。

环境与首次采集见 [README](README.md)。需要已重复验证、包含画面的完整单关基线。以 Windows x64 开发者 PowerShell 在项目根目录执行，保持基线使用的源码及资产版本。常规构建默认关闭 `TH04_DETAIL_AUDIT`。如仅重新生成页面，可用本机已有的 `traces/detail-gold/s6`、`traces/detail-win/s6`、`traces/all-stages/s6` 作为最后一条 Python 命令的前三个参数，Extra 换为 s7。输出必须是新目录。

```powershell
cmake -S . -B build/detail -G Ninja -DCMAKE_BUILD_TYPE=Release -DTH04_DETAIL_AUDIT=ON
if ($LASTEXITCODE) { throw 'CMake configure' }
cmake --build build/detail --target th04-port -j 7
if ($LASTEXITCODE) { throw 'Windows build' }
python -B tools/audit/build_dosbox.py
if ($LASTEXITCODE) { throw 'DOSBox-X build' }
$run = 'traces/recheck-' + (Get-Date -Format yyyyMMdd-HHmmss)
foreach ($n in 6,7) {
    $base = "traces/all-stages/s$n"
    $src = "$run/retail/s$n"
    $win = "$run/windows/s$n"
    python -B tools/audit/capture_stage.py ../th04-recorder-kit/GENSO $src --stage $n --plan "traces/series-b/s$n/stage.bin" --detail
    if ($LASTEXITCODE) { throw "Retail $n" }
    python -B tools/audit/detail_replay.py $base $win
    if ($LASTEXITCODE) { throw "Windows $n" }
    python -B tools/audit/detail_compare.py $src $win $base "$run/report/s$n"
    if ($LASTEXITCODE) { throw "Analysis $n" }
}
```

原版探针在 `th04_detail.inc`，Windows 记录器在 `Game/Stage/DetailAudit.h`。原始记录为 `detail.bin` 和 `native-detail.jsonl`，校验结果为 `summary.json`，逐帧数据为 `frames.jsonl`。已采集报告在 `traces/draw-review/s6`、`s7` 下。页面用本地分块脚本读取，无需服务器。请保留相对路径，画面对照依赖基线的 viewer 目录。所有采集数据及原版资源仅限本机。
