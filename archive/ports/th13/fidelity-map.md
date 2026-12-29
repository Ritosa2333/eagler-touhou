# TH13 保真地图

C++ 单元与原版 th13.exe（v1.00c，SHA256 `f12760ca…80d`）的对应关系。三部分内容各自有固定的来源：

- **子系统入口**：`web/cpp/rebuild/AddressMap.hpp` 的登记表，逐条带证据。
- **逐文件映射**：提交 `089c4066c` 的快照，由当时源码里的地址与 Ghidra 导出的函数索引生成。
- **已对齐项、已知分歧与未决项**：对照反编译与直调探针逐条核对的结论，写明地址。

## 证据链

保真由三层证据支撑，强度依次递增：

1. **地址引用真实**。源码引用的每个原版地址都逐个核对过类别：导出函数的入口、函数体内的指令边界、跳转表、回调入口或数据地址。两个端口的分类表（1464 + 1467 个地址，全部归类）保存在仓库根的 `archive/th13-address-snapshot-20261124/`。直调探针 `tools/oracle/probes.py` 在容器内调用原版函数取证（用法见 [原版对照](../../../docs/games/th13.md#原版对照)）。反编译索引用 `tools/decomp/export.sh` 在容器内导出（见 [DECOMP.md](DECOMP.md)），2291 个函数全部反编译成功。
2. **录像样本对照**。回归摘要门禁在 10 份录像、35 关、58 万帧上，每 60 帧对状态池、事件流与绘制清单取滚动摘要，与金标逐行比对（用法见 [回归摘要](../../../docs/games/th13.md#回归摘要)）。摘要有差异时，先从首个不一致的采样区间查起。
3. **原生套件**。`anm`、`ecl`、`ui`、`replay`、`items`、`score`、`audio`、`combat` 等套件按子系统用原版资产夹具断言行为，共 900 余项。

## 子系统入口

| 子系统 | 原版入口 | C++ 对应物 | 定位证据 |
|---|---|---|---|
| RNG | `0x47bba2` | `game/Rng.hpp` | 常量对在二进制中唯一出现；oracle 序列已对齐 |
| supervisor | `0x439ee0` | `sdl/ApplicationState::step` | 每帧调 `0x460dd0` 音乐、`0x46e510` ANM 资源装载、`0x43c1c0` 场景分发 |
| ANM 虚拟机 | `0x462450` | `game/AnmInterpreter.cpp` | 指令解释器主体，84 个调用者 |
| ECL 线程 | `0x4772a0` | `game/EclContext.cpp` | 线程 step；取参 `0x478e60`/`0x478ee0` 对过反汇编 |
| ECL 指令分发 | `0x41b260` | `game/StageCommands.cpp` | 17.6KB 的主分发，经 `0x41b250` 调用 |
| 敌机管理器 | `0x418e00` | `game/StageSim.cpp` | `0x418e2c` 在逐机调用 `0x41a8a0` 前保存后继节点，尾节点退场时创建的敌机下一趟才首次进入遍历。妖梦 Normal 原版回放第一关的消弹范围在第 2783 次输入后为 16，第 2785 次输入后为 26 |
| 弹管理器 | `0x40e360` | `game/StageSim.cpp` | 遍历弹表，逐发 `0x40db10` |
| 道具管理器 | `0x42e380` | `game/ItemManager.cpp` | 每帧序逐槽步进 0..0xa57 |
| 自机 | `0x443240` | `game/StageBattle.cpp` | 自机状态机，常规更新 `0x442960` |
| 神霊 | `0x438660` | `game/ItemManager.cpp` | 256 槽每帧序，逐槽 `0x438730`；灵界激活在 `0x405a20` |
| 录像 | `0x448c40` | `game/ReplayFile.cpp` | 装载 `0x448c40`、保存 `0x4484d0` |
| 对话 | `0x428ae0` | `game/MsgPlayer.cpp` | 装载 `0x424fd0`、文本解密 `0x42a340` |
| 关终了 | `0x42cd40` | `game/PostGameFlow.cpp` | 每关奖 `0x42abf0`、六面四式 `0x42ce96`–`0x42ced0` |
| 覆盖层 | `0x43dbc0` | `game/PostGameFlow.cpp` | 31 态分发：结算A `0x43e780`、GameOver `0x43fa90`、结算B `0x440960` |
| 结局 | `0x416130` / `0x416a10` | `game/EndingScene.cpp` | 初始化与脚本解释器，op 表 `0x4171e8` |
| 场景调度 | `0x43c1c0` | `sdl/ApplicationState::apply_destination` | supervisor 的 `0xf`/`0x10` 分支 |
| 存档 | `0x449e50` | `sdl/FileStore.cpp` | `scoreth13.dat` 序列化，`0x4723a0` 加密 |

supervisor 与敌机、道具、自机、神霊四个管理器的入口没有直接调用者，由调度器经函数指针每帧调用。

## 逐文件映射

快照时源码共引用 1464 个不同的原版地址、4231 处引用，全部落在映像内：2613 处恰好是函数入口，1128 处落在函数体内（函数内的具体指令），388 处是数据地址，102 处在代码节内但不在导出的函数体内。下面每个文件列出它引用的原版函数（按引用次数，最多六个）。路径省略 `web/cpp/` 前缀。

| C++ 文件 | 原版函数数 | 主要入口 |
|---|---:|---|
| portable/sdl/FrameRateMeter.hpp | 1 | 0x424990×1 |
| game/AnmCamera.cpp | 2 | 0x4681b0×7 0x4977c0×1 |
| game/AnmCoordinates.cpp | 1 | 0x467e80×3 |
| game/AnmDrawSchedule.cpp | 2 | 0x43bbc0×1 0x467350×1 |
| game/AnmDrawSchedule.hpp | 2 | 0x43b900×1 0x4679a0×1 |
| game/AnmEnvironment.hpp | 3 | 0x406680×2 0x401730×1 0x4243e0×1 |
| game/AnmInterpreter.cpp | 3 | 0x462450×5 0x461a60×1 0x4732c0×1 |
| game/AnmManager.cpp | 13 | 0x462450×3 0x46f820×3 0x46fab0×3 0x46f240×2 0x46f990×2 0x402ff0×1 |
| game/AnmManager.hpp | 13 | 0x46f820×4 0x403800×3 0x438730×2 0x4418b0×2 0x45bf10×2 0x46f170×2 |
| game/AnmOverlay.hpp | 2 | 0x402ff0×1 0x42b990×1 |
| game/AnmRegistry.cpp | 7 | 0x46f240×2 0x46f3f0×2 0x46f690×2 0x46f990×2 0x46f170×1 0x46fca0×1 |
| game/AnmRegistry.hpp | 8 | 0x46f170×3 0x46f3f0×2 0x42e380×1 0x462450×1 0x46f240×1 0x46f690×1 |
| game/AnmRenderer.cpp | 7 | 0x43b900×2 0x467350×2 0x406d90×1 0x407310×1 0x45d2f0×1 0x46ef60×1 |
| game/AnmRenderer.hpp | 6 | 0x43b900×1 0x43bbc0×1 0x467350×1 0x467960×1 0x4679a0×1 0x467a80×1 |
| game/AnmResource.hpp | 2 | 0x46e0b0×1 0x46e230×1 |
| game/AnmVariables.hpp | 5 | 0x461e80×1 0x4621b0×1 0x4622c0×1 0x462380×1 0x472c90×1 |
| game/AnmVisualState.cpp | 1 | 0x472f30×1 |
| game/AnmWindTrail.cpp | 1 | 0x401730×1 |
| game/AsciiFrame.hpp | 2 | 0x403930×2 0x424a90×1 |
| game/AsciiText.cpp | 2 | 0x4042a0×1 0x424a90×1 |
| game/AsciiText.hpp | 1 | 0x4042a0×1 |
| game/BossPresentation.cpp | 13 | 0x4265a0×46 0x42b510×2 0x42b530×2 0x472fc0×2 0x403800×1 0x412890×1 |
| game/BossPresentation.hpp | 13 | 0x4265a0×18 0x425170×4 0x427910×4 0x46fc30×3 0x42b510×2 0x42b530×2 |
| game/BulletAppearance.hpp | 1 | 0x40f030×2 |
| game/DialogueText.cpp | 11 | 0x428ae0×9 0x45aef0×5 0x46fc30×4 0x4282b0×3 0x424ba0×1 0x429d00×1 |
| game/DialogueText.hpp | 8 | 0x428ae0×21 0x4282b0×6 0x46e8f0×3 0x45aef0×2 0x46fc30×2 0x429d00×1 |
| game/DrawCapture.cpp | 1 | 0x4679a0×1 |
| game/DrawCapture.hpp | 2 | 0x45d2f0×1 0x46f380×1 |
| game/EclContext.cpp | 9 | 0x478e60×4 0x478ee0×4 0x477030×2 0x479a20×2 0x479a60×2 0x420380×1 |
| game/EclContext.hpp | 13 | 0x4793e0×2 0x41b250×1 0x41b260×1 0x420380×1 0x420b80×1 0x420d00×1 |
| game/EclFile.hpp | 1 | 0x4793e0×1 |
| game/EclInterpreter.cpp | 6 | 0x4772a0×3 0x472e10×1 0x479480×1 0x4794d0×1 0x479540×1 0x4977aa×1 |
| game/EclResource.cpp | 1 | 0x4795b0×1 |
| game/EclResource.hpp | 2 | 0x4795b0×1 0x4797d0×1 |
| game/EclThreads.cpp | 5 | 0x478db0×1 0x4793e0×1 0x479480×1 0x4794b0×1 0x4797d0×1 |
| game/EclThreads.hpp | 3 | 0x478db0×1 0x4793e0×1 0x4797d0×1 |
| game/EndingScene.cpp | 21 | 0x416a10×30 0x416130×7 0x416610×4 0x46fc30×3 0x4016c0×2 0x4163b0×2 |
| game/EndingScene.hpp | 23 | 0x416a10×16 0x416130×6 0x416610×4 0x4163b0×3 0x416570×3 0x4165f0×2 |
| game/EnemyFog.cpp | 1 | 0x41a3d0×1 |
| game/GameHud.cpp | 19 | 0x425170×8 0x42b030×5 0x42b990×3 0x439ce0×3 0x439730×2 0x4398e0×2 |
| game/GameHud.hpp | 10 | 0x42b030×4 0x424f00×2 0x425170×2 0x4265a0×2 0x46e620×2 0x413270×1 |
| game/GameHudDraw.cpp | 8 | 0x427910×27 0x4038a0×2 0x403da0×2 0x42a370×2 0x4042a0×1 0x42b030×1 |
| game/GameHudFrame.cpp | 3 | 0x4265a0×6 0x424f00×2 0x42c550×1 |
| game/GameKeyboard.hpp | 1 | 0x4525b0×1 |
| game/GameRandom.hpp | 1 | 0x472c90×1 |
| game/Interpolation.cpp | 1 | 0x473a40×8 |
| game/Interpolation.hpp | 3 | 0x466180×3 0x417450×1 0x4772a0×1 |
| game/ItemManager.cpp | 34 | 0x42e380×20 0x438ec0×9 0x443f60×9 0x438730×7 0x413bf0×4 0x42f020×3 |
| game/ItemManager.hpp | 27 | 0x438730×18 0x438ec0×16 0x42e380×15 0x42f020×5 0x43d210×4 0x43d480×4 |
| game/LaserPresentation.cpp | 3 | 0x403800×1 0x433260×1 0x461cb0×1 |
| game/ManualViewer.hpp | 3 | 0x42d740×1 0x42d940×1 0x42da10×1 |
| game/MsgPlayer.cpp | 12 | 0x428ae0×30 0x460bc0×2 0x46fc30×2 0x4016c0×1 0x424ba0×1 0x4265a0×1 |
| game/MsgPlayer.hpp | 16 | 0x428ae0×25 0x42b3f0×4 0x4265a0×3 0x428820×3 0x43af70×3 0x42cd40×2 |
| game/MsgPresentation.cpp | 7 | 0x428ae0×10 0x46fc30×5 0x46f3f0×2 0x429d00×1 0x429f10×1 0x46f4a0×1 |
| game/MsgPresentation.hpp | 7 | 0x428ae0×20 0x46fc30×3 0x46fca0×2 0x424310×1 0x429d00×1 0x429f10×1 |
| game/PauseMenu.cpp | 3 | 0x43fa90×14 0x43e780×10 0x440960×1 |
| game/PauseMenu.hpp | 2 | 0x440960×5 0x43f570×1 |
| game/PauseState.hpp | 6 | 0x440960×2 0x43e780×1 0x43f570×1 0x43f8f0×1 0x454050×1 0x4549d0×1 |
| game/PostGameFlow.cpp | 14 | 0x42cd40×5 0x42c550×3 0x43d820×2 0x43e5a0×2 0x43f570×2 0x43f720×2 |
| game/PostGameFlow.hpp | 12 | 0x42abf0×2 0x42cd40×2 0x43dbc0×2 0x43f570×2 0x428820×1 0x42c550×1 |
| game/ReplayEntityState.hpp | 2 | 0x419950×1 0x419a90×1 |
| game/ReplayFile.cpp | 13 | 0x458c30×12 0x459160×5 0x4484d0×3 0x448c40×3 0x458f30×3 0x4593f0×2 |
| game/ReplayFile.hpp | 11 | 0x448200×5 0x4484d0×3 0x448c40×3 0x458f30×3 0x4480a0×2 0x458c30×2 |
| game/ReplayRecorder.cpp | 7 | 0x4484d0×31 0x4549d0×2 0x424990×1 0x43fa90×1 0x447900×1 0x4480a0×1 |
| game/ReplayRecorder.hpp | 7 | 0x4484d0×12 0x4549d0×4 0x43e780×3 0x43fa90×3 0x424990×1 0x440960×1 |
| game/ReplaySession.cpp | 2 | 0x449070×2 0x447900×1 |
| game/ReplaySession.hpp | 11 | 0x447900×2 0x449070×2 0x401000×1 0x40e840×1 0x40f030×1 0x417b10×1 |
| game/Rng.hpp | 5 | 0x472e10×2 0x47bba2×2 0x449070×1 0x472c20×1 0x472c90×1 |
| game/RunPause.cpp | 14 | 0x43de80×7 0x43e3f0×4 0x43e700×3 0x429d00×2 0x429f10×2 0x43d6b0×2 |
| game/RunPause.hpp | 10 | 0x43e3f0×3 0x43e700×2 0x43f570×2 0x415030×1 0x429d00×1 0x429f10×1 |
| game/RunScene.cpp | 56 | 0x428ae0×22 0x4265a0×12 0x438730×9 0x424f00×6 0x445900×4 0x41b260×3 |
| game/RunScene.hpp | 19 | 0x428ae0×5 0x424f00×4 0x415650×3 0x4282b0×2 0x42cd40×2 0x4265a0×1 |
| game/RunTransitionEffect.hpp | 6 | 0x4035e0×4 0x42c550×3 0x402ff0×2 0x403260×1 0x415650×1 0x46fc30×1 |
| game/SceneMatrices.cpp | 3 | 0x43ba20×6 0x404140×1 0x43bbc0×1 |
| game/ScoreBoard.hpp | 2 | 0x42cd40×10 0x42abf0×2 |
| game/ScoreDat.cpp | 1 | 0x449cd0×1 |
| game/ScorePopups.cpp | 5 | 0x44aa20×2 0x405010×1 0x44a970×1 0x44ad60×1 0x467350×1 |
| game/ScorePopups.hpp | 3 | 0x44a970×1 0x44aa20×1 0x44ad60×1 |
| game/ScreenViews.cpp | 8 | 0x43b900×4 0x43cf40×1 0x45cef0×1 0x45d2f0×1 0x45d570×1 0x45dc80×1 |
| game/SessionState.hpp | 34 | 0x42b990×21 0x42d3c0×6 0x405b80×4 0x42b030×3 0x42cd40×3 0x43d530×3 |
| game/SpellElapsedTime.hpp | 2 | 0x412ee0×3 0x412760×1 |
| game/SpellPresentation.cpp | 17 | 0x427910×16 0x413270×11 0x413a60×7 0x413080×5 0x42a430×4 0x43d530×3 |
| game/SpellPresentation.hpp | 10 | 0x413a60×5 0x42a430×5 0x43d530×5 0x413270×3 0x427910×3 0x403800×1 |
| game/StageBattle.cpp | 59 | 0x419a90×20 0x444140×9 0x405a20×8 0x405b80×7 0x441dd0×7 0x443240×7 |
| game/StageBattle.hpp | 39 | 0x42e380×5 0x438730×5 0x446000×4 0x4057f0×3 0x405a20×3 0x419a90×3 |
| game/StageCommands.cpp | 35 | 0x41b260×59 0x41fe80×7 0x4243e0×5 0x419450×4 0x41fcc0×4 0x4772a0×4 |
| game/StageGvars.cpp | 10 | 0x420380×6 0x420d00×4 0x472e10×4 0x401190×1 0x401310×1 0x401730×1 |
| game/StageMath.hpp | 7 | 0x473a40×25 0x472f30×4 0x472e90×3 0x473780×3 0x41b260×2 0x474f00×2 |
| game/StagePresentation.cpp | 51 | 0x419450×27 0x442960×22 0x438ec0×16 0x4464d0×12 0x445c40×10 0x46f170×10 |
| game/StagePresentation.hpp | 30 | 0x438730×5 0x4464d0×5 0x42b6d0×4 0x438ec0×4 0x441b00×4 0x442960×4 |
| game/StageScenery.cpp | 7 | 0x4076c0×14 0x406120×5 0x4080b0×4 0x406d90×1 0x407310×1 0x43b900×1 |
| game/StageScenery.hpp | 3 | 0x406d90×1 0x407310×1 0x4076c0×1 |
| game/StageScript.cpp | 1 | 0x408390×2 |
| game/StageSim.cpp | 69 | 0x40f030×31 0x40e840×22 0x422f80×14 0x4234b0×11 0x40db10×10 0x4183f0×8 |
| game/StageSim.hpp | 63 | 0x419450×16 0x40f030×13 0x41b260×13 0x40db10×11 0x41fe80×8 0x40e840×6 |
| game/TextureImage.cpp | 6 | 0x43e5a0×1 0x4418b0×1 0x46cf10×1 0x46d600×1 0x46d8f0×1 0x46dc10×1 |
| game/TitleFrame.cpp | 15 | 0x44c570×11 0x454050×2 0x4554f0×2 0x43c1c0×1 0x44dd00×1 0x44fcc0×1 |
| game/TitleFrame.hpp | 3 | 0x452c30×1 0x4554f0×1 0x4560a0×1 |
| game/TitleKeyConfigMenu.hpp | 2 | 0x44c570×2 0x44fcc0×1 |
| game/TitleMainMenu.cpp | 16 | 0x44cd10×17 0x44c570×9 0x44bb80×2 0x450fb0×2 0x415030×1 0x416130×1 |
| game/TitleMainMenu.hpp | 6 | 0x44cd10×3 0x44c570×2 0x416130×1 0x450fb0×1 0x451450×1 0x4525b0×1 |
| game/TitleManualMenu.cpp | 2 | 0x42d860×1 0x455330×1 |
| game/TitleManualMenu.hpp | 5 | 0x42d740×4 0x42d940×4 0x42d860×2 0x42da10×2 0x44c570×2 |
| game/TitleMusicRoomMenu.cpp | 1 | 0x4554f0×9 |
| game/TitleMusicRoomMenu.hpp | 6 | 0x4554f0×10 0x43adc0×4 0x461830×4 0x44c570×2 0x43ae40×1 0x4724c0×1 |
| game/TitleOptionsMenu.cpp | 4 | 0x44ed70×5 0x44dd00×2 0x462450×2 0x46fca0×1 |
| game/TitleOptionsMenu.hpp | 4 | 0x44c570×2 0x44ed70×2 0x4613c0×1 0x476230×1 |
| game/TitlePlayerDataMenu.cpp | 1 | 0x453170×1 |
| game/TitlePlayerDataMenu.hpp | 1 | 0x44c570×1 |
| game/TitleReplayMenu.cpp | 12 | 0x4525b0×31 0x452c30×30 0x417370×2 0x447900×2 0x4172e0×1 0x42c550×1 |
| game/TitleReplayMenu.hpp | 7 | 0x452c30×5 0x4525b0×3 0x417370×1 0x42c550×1 0x4417c0×1 0x44c570×1 |
| game/TitleResultEntry.cpp | 6 | 0x454050×15 0x4549d0×11 0x454690×2 0x4484d0×1 0x44bb80×1 0x453db0×1 |
| game/TitleResultEntry.hpp | 6 | 0x454050×6 0x4549d0×6 0x44bb80×1 0x44c570×1 0x454690×1 0x454f90×1 |
| game/TitleResultView.hpp | 4 | 0x454050×2 0x43d6b0×1 0x453db0×1 0x4549d0×1 |
| game/TitleScene.cpp | 18 | 0x44c570×11 0x453170×3 0x454050×2 0x4549d0×2 0x4560a0×2 0x4576c0×2 |
| game/TitleScene.hpp | 6 | 0x454050×5 0x4549d0×3 0x43f8f0×1 0x44c570×1 0x44fcc0×1 0x4576c0×1 |
| game/TitleSelectionMenu.cpp | 17 | 0x451450×31 0x450fb0×22 0x46fc30×7 0x46f4a0×4 0x46fca0×3 0x44bac0×1 |
| game/TitleSelectionMenu.hpp | 6 | 0x451450×2 0x451cb0×2 0x416130×1 0x44c570×1 0x46fc30×1 0x46fca0×1 |
| game/TitleSpellPracticeMenu.cpp | 2 | 0x456af0×1 0x4576c0×1 |
| game/TitleSpellPracticeMenu.hpp | 6 | 0x456650×3 0x4576c0×3 0x4560a0×2 0x456af0×2 0x44c570×1 0x4564c0×1 |
| game/TitleSpellPracticeView.cpp | 4 | 0x456650×16 0x4560a0×7 0x4576c0×4 0x46fca0×1 |
| game/TitleState.hpp | 16 | 0x44c570×9 0x454050×5 0x4549d0×3 0x4525b0×2 0x453170×2 0x44dd00×1 |
| game/Types.hpp | 3 | 0x4971f0×2 0x477030×1 0x478e60×1 |
| game/YoumuBomb.cpp | 5 | 0x40cb50×9 0x4016c0×2 0x40c910×2 0x40cf70×1 0x46fb90×1 |
| game/YoumuBomb.hpp | 7 | 0x40cb50×6 0x4457e0×4 0x4016c0×2 0x40c910×2 0x4119c0×2 0x472e10×2 |
| rebuild/AddressMap.hpp | 44 | 0x42cd40×4 0x416130×3 0x416570×2 0x43c1c0×2 0x405a20×1 0x40db10×1 |
| sdl/Application.cpp | 66 | 0x42b990×13 0x42c550×11 0x42bfa0×10 0x449070×4 0x4525b0×4 0x46fc30×4 |
| sdl/ApplicationGame.cpp | 35 | 0x42b990×4 0x412ee0×3 0x43d6b0×3 0x4549d0×3 0x424990×2 0x42d3c0×2 |
| sdl/ApplicationState.hpp | 60 | 0x453170×5 0x42bfa0×4 0x4560a0×4 0x42b990×3 0x42c550×3 0x416570×2 |
| sdl/ApplicationTitle.cpp | 23 | 0x42b990×6 0x42da10×3 0x451450×3 0x42d3c0×2 0x43adc0×2 0x415650×1 |
| sdl/AudioDevice.cpp | 6 | 0x4613c0×7 0x460bc0×4 0x460c50×4 0x460dd0×4 0x4971f0×2 0x460d40×1 |
| sdl/AudioDevice.hpp | 8 | 0x4613c0×3 0x4460d0×2 0x460dd0×2 0x44dd00×1 0x44ed70×1 0x460c50×1 |
| sdl/BrowserRuntime.cpp | 18 | 0x42cd40×3 0x461e80×3 0x46f170×3 0x439ce0×2 0x40e840×1 0x40f030×1 |
| sdl/FileStore.cpp | 7 | 0x42bfa0×1 0x4399e0×1 0x43a040×1 0x449a30×1 0x449b00×1 0x449cd0×1 |
| sdl/FileStore.hpp | 10 | 0x416130×1 0x43a040×1 0x449a30×1 0x449b00×1 0x449cd0×1 0x44bec0×1 |
| sdl/FontDevice.cpp | 4 | 0x45aef0×3 0x4282b0×1 0x428ae0×1 0x46e8f0×1 |
| sdl/FontDevice.hpp | 5 | 0x45aef0×2 0x4282b0×1 0x428ae0×1 0x45ac90×1 0x46e8f0×1 |
| sdl/GraphicsDevice.cpp | 5 | 0x43e3f0×1 0x4418b0×1 0x45bf10×1 0x45d7d0×1 0x4692d0×1 |
| sdl/GraphicsDevice.hpp | 3 | 0x4418b0×1 0x45bf10×1 0x45d7d0×1 |
| sdl/SceneDisplay.cpp | 3 | 0x43c4b0×3 0x45bf10×1 0x45d7d0×1 |
| sdl/SceneDisplay.hpp | 1 | 0x45bf10×1 |
| sdl/StageAssetStager.hpp | 1 | 0x42b990×2 |
| sdl/StageTransitionClock.hpp | 5 | 0x42b990×7 0x409270×3 0x42c550×3 0x45f430×2 0x409380×1 |
这一节是提交 `089c4066c` 的快照：两个端口当时引用的 1464 + 1467 个原版地址逐个归类并通过核查，分类表见 `archive/th13-address-snapshot-20261124/`。新增或移动的入口查[地址表](../../../ports/th13/web/cpp/rebuild/AddressMap.hpp)。

## 已对齐项

原「已知分歧」表里的条目消除后登记于此：每条写明原版依据、移植实现与验收。

| # | 范围 | 原版依据 | 移植实现 | 验收 |
|---|---|---|---|---|
| A | 自机受击碰撞门、圆判定数值语义与判定尺寸（原分歧 1–3） | 四条碰撞包装 `0x444140`（圆弹）、`0x444260`（盒弹）、`0x443fd0`（激光）、`0x44750`（敌机本体）；状态写入 `0x444a10`、`0x444ca0`；`0x441dd0:70-84`；`DAT_004c0ba8…bd8` | 接触后的结算门与原版同构：死亡、原版阶段 3、受击待决（`+0x65c` 的 2、3、4）与对话中返回 0——不调受击处理、不消弹；其余接触在 `+0x14688<1` 时结算受击，并无条件消弹。灵界位对圆弹与盒弹统一前置，擦弹分支不带阶段门。距离平方与两条阈值经 `rebuild/X87.hpp` 按 80 位（64 位有效数字）各舍入一次后比较。判定尺寸 `kPlayerHitSize` 与 `DAT_004c0ba8` 逐值一致（2、3、3、3） | Unicorn 直调 `0x444140` 的 18 格状态×无敌矩阵与三组距离扫描（[collision.json](../../../archive/th13-fidelity-20261125/collision.json)）；`tests/combat/player_collision_oracle_test.cpp` 锁定边界值（接触 2.23/2.24、擦弹 42.011/42.012）、64 位舍入点，并在 x86 宿主上以 20 万组固定种子与 x87 `long double` 逐位对照 |
| B | ANM 变量表：读值、随机流与写目的地（原分歧 5） | 浮点读 `0x461e80`（跳转表 `0x462120`，id−10000 索引）、整型读 `0x4621b0`（字节表 `0x4622a0`）、浮点写目的地 `0x4622c0`（字节表 `0x462358`，id−10004 索引）、整型写目的地 `0x462380`（字节表 `0x4623ec`）；随机函数 `0x472de0`（[0,1)）与 `0x472e10`（[−1,1)）各取一次 `0x472c90`；摄像机块 `0x4dcaf4`–`0x4dcb44`；角度归一 `0x472f30` | `game/AnmVariables.cpp` 的读表与原版逐项相同：10000–10009 本地变量、10010–10012 视觉流、10013–10015 位置、10022 取模随机、10023–10025 旋转、10027–10029 随机参数、10030–10032 游戏流；`AnmInterpreter.cpp` 处理 10016–10021（摄像机块）与 10026（父旋转求和后归一）。浮点写目的地：10004–10007→`floats`、10013–10015→`position`、10023–10025→`rotation`、10027→`random_scale`、10028→`random_angle`，其余落指令参数槽；整型写目的地：10000–10003、10008/10009、10029 | Unicorn 直调四个函数的 37 个 id 全表与每条随机流消费后的种子、计数（[anm-variables.json](../../../archive/th13-fidelity-20261126/anm-variables.json)）；[`anm_variables_oracle_test.cpp`](../../../tests/th13/anm/anm_variables_oracle_test.cpp) 逐位锁定读值、随机流与写目的地 |
| C | etEx `0x400000` 缩放补间与插值终值的 x87 单次舍入（原分歧 1、未决 2 的插值部分） | `0x40e4d0:24-29`：置 behavior 位 `0x400000`，`+0x12f4/+0x12f8` 存起止值，`+0x131c/+0x1320` 存原始帧数与缓动，`flags(+0x20) \|= 0x40`；弹更新在 `duration==0` 清位；插值 `0x4120f0` 默认路径 `(end-start)*weight+start` 在 x87 扩展精度里只舍入一次（游戏内 `0x472de0/0x472e10` 的 FINIT 把 FPCW 置 0x37F，PC=64） | `game/StageSim.cpp`：`StageBullet::scale_tween`（`FloatInterpolation<1>`）在 `case 0x400000` 置位、起止与原始帧数，`step_bullet_behaviors` 以 `step(rate)` 推进 `hit_scale`，`duration==0` 清位、终值 1.0 再清 `0x40`。`Interpolation.hpp`/`.cpp` 的非角路径改为 `(float)((long double)(end-start)*weight+start)`，终值与 `0x4120f0` 逐位相同 | [`ecl_bullet_scale_test.cpp`](../../../tests/th13/ecl/ecl_bullet_scale_test.cpp) 锁定置位、帧数、逐帧缩放与清位；[`anm_interpolation_oracle_test.cpp`](../../../tests/th13/anm/anm_interpolation_oracle_test.cpp) 以 `0x4120f0` 直调数值（线性 30 帧、平方 20 帧、正弦 10 帧、1 帧）同时锁定 `FloatInterpolation<1>` 与 `EclInterpolation`（[interpolation.json](../../../archive/th13-fidelity-20261126/interpolation.json)） |
| D | 结局 BGM 第二参数与 5 个文本 VM（原分歧 2） | op 10（`0x416a10:210-237`）：`0x43adc0(0, name)` 播放后把音乐名与 `0x4aaaf4` 的 `bgm/th13_18` 比较，调 `0x43ae40(0, 0xf)` 或 `0x43ae40(0, 0x10)`；`0x43ae40` 向 BGM 通道发请求并置 `save[0x1b27a + idx] = 1`（音乐室已听标记）。op 3（`0x416a10:51-92`）：5 个文本 VM 在 `+0x40…+0x4c`，行号 `+0x78` 到 5 回绕，行号为 0 时 5 个 VM 先写白色空格；`0x46e8f0` → `0x45aef0` 以 GDI `TextOutA` 写字（正文色 `+0x7c` 在 (0,2)，描边色 0 在 (±2,0)/(±2,4)），`0x45a3c0` 反相、`0x45a080` 取邻域均值后上传贴图 | `EndingScene::op_music` 以同一比较取 0xf/0x10，经 `record_music_unlocked` 写 `heard_mask`；`ApplicationState` 建 5 个文本 VM（脚本 68–72），`ending_page_line` 以 MS Gothic 栅格化后 2 倍渲染、0.5 倍重采样进 VM 的 512×20 精灵区并 `interrupt(2)`，`ending_page_reset` 写白色空格并 `interrupt(3)`；`op_page_line` 实现同一行号复位与回绕 | `tests/ui/ending_scene_test.cpp`、`ending_fast_forward_test.cpp`、`ending_staff_cue_test.cpp` 锁定 op 分发、行号回绕与 VM 复位；字形由平台字体引擎栅格化（原版 GDI，移植运行时栅格），不在逐位锁定范围 |
| E | 结算B 的 BClear 落档与 `0x414fc0` 降级（原分歧 3） | `0x43d820` 唯一调用点在结算B 态 `0x1f`（`0x440960:549-560`），该态要求 `DAT_004be830 >> 4 & 3 == 1` 且 `GameInf+0x74 == 0`；`.text` 对 `0x4be830` 的 90 处引用里写 `0x30` 位的只有回放装载（`0x447cd2` 置 `0x20`、`0x447ce5` 清 `0x30`）与标题回放入口（`0x44cd80` 清 `0x30`），`0x10` 位没有任何写入方；`+0x74` 在对局场景为 0、练习/回放/重试为 1，模式位非零的运行恒为 1，全部被 `0x42cd40` 送往结算A。`0x414fc0` 在 `+0x5bc & 0x2000` 时把请求改写为 2，而 `0x4dcc5c` 与 `+0x5bc` 都没有置 `0x2000` 的指令（`0x439e10` 只清位） | 两处都是不可达路径，移植侧不实现即对齐：`PostGameFlow` 按请求值直通，`0x43d820` 的分数落档没有对应实现 | 二进制扫描：`.text` 内对 `0x4be830` 的 90 处引用与对 `0x4dcc5c`/`+0x5bc` 的全部写入逐条核对（见归档记录） |
| F | 存档镜像的练习行坐标与通过旗（原分歧 4） | `0x42b990` 写游玩旗 `score+0x7fd+8*stage+64*d`，`0x42cd40` 写通过旗 `score+0x7fc+8*stage+64*d`（stage 取 1 起）；直调 `0x449e50` 生成镜像后两个字节落在列内 `0x7fd/0x7fc`，关卡分数在 `0x7f8`（[practice-rows.json](../../../archive/th13-fidelity-20261126/practice-rows.json)、[save-image.json](../../../archive/th13-fidelity-20261126/save-image.json)） | `ScoreDat::kProgressRowsOff = 0x7F8`，`set_progress_row_flag(column, d, stage−1, 0/1)` 分别落通过旗与游玩旗；`FileStore::practice_cleared[16]`，`RunScene::msg_stage_clear` → `record_stage_passed`（普通版直接落盘，多人版 `PendingFileEvent::StagePass`）；`TH13SAVE` v8 的 `CLR1` 段 | `tests/score/filestore_score_mapping_test.cpp`、`tests/score/filestore_score_test.cpp` 锁定坐标、v8 往返与 v7 升级；`tests/ui/run_scene_test.cpp` 锁定过关写入、回放与演示位不写、失败回传 |
| G | ECL 全局变量供给（原分歧 5） | 整型读 `0x420380`（跳转表 `0x420a04`，94 项）、浮点读 `0x420d00`（跳转表 `0x4214f8`，超范围返回 0.0f）、整型写槽 `0x420b80`、浮点写槽 `0x421670`；整型结果全部过 `0x4971f0` 截断。敌机侧：`+0x1230` 主位置、`+0x1264/+0x1268` 本帧位移、`+0x1274` vel 子位置、`+0x128c/+0x1290/+0x1294` vel 的 speed/angle/radius、`+0x12b8` pos 子位置、`+0x12d0/+0x12d4/+0x12d8` pos 的 speed/angle/radius、`+0x1474..+0x1480` 自变量 int、`+0x1484..+0x14a0` 自变量 float、`+0x14a4` 相位时钟 Timer（−9988）、`+0x5138` life（−9954）、`+0x521c` bit25（−9986，超时结束时为 1）、`+0x11e4/+0x11e8` 敌机 id/创建者 id。管理器：`+0x5c` Boss 槽 0、`+0xb8` 链表数、`+0xc0` 最近创建 id、`+0x10/0x14/0x18` 可读写 int、`+0x2c..+0x38` 共享 int、`+0x3c..+0x58` 共享 float；`0x443f60` 自机方位角、`0x423e20` 距离、`0x417e90` 存活计数、`0x46ff10` 主 ANM 的 `+0x4aa` 脚本号、`0x4be7e8` 残机数、`0x4be7d4` 符卡号、`0x4be7b8`/`0x4be7bc` 关号与难度；距离 `0x423e20` 先把平方和 `fstp` 成 float、再 `fld` 进开方包装 `0x4977c0`；浮点读对负的敌机 id 与创建者 id 先 `fild`，负数加 `0x4aeab0`（2³²）后返回 | `game/StageGvars.cpp` 的 `integer`/`floating` 按两张跳转表逐 id 供给同一来源（当前敌机、Boss 槽 0、自机三者各自可区分）；写槽按 `0x420b80`/`0x421670`：−9949..−9947 读写同槽、−9943..−9940 与 −9939..−9936 有 Boss 写 Boss 否则写当前敌机、−9914 只读、−9995..−9992 可写子位置；`StageSim::player_lives`（−9930）由 `StageBattle` 在装载、受击与残机变化时同步；`distance_to_enemy` 同样先把平方和舍入到 float 再开方——53 位与 64 位中间量的差别至多让平方和差 1 ULP，经开方后不足根的 1/4 ULP，−9944 的浮点与整型读逐位不变；负 id 的浮点读经 `float_script` 加 2³² | [`ecl_stage_gvars_oracle_test.cpp`](../../../tests/th13/ecl/ecl_stage_gvars_oracle_test.cpp)以 [stage-gvars.json](../../../archive/th13-fidelity-20261126/stage-gvars.json) 逐位锁定 94 个整型读、94 个浮点读与随机流抽取后的种子、计数；`distance_rounding` 与 `negative_ids` 两组变体锁定 −9944 的先舍入再开方（整型 409、浮点 bits 1137487844）与负 id 的 2³² 浮点读 |
| H | 插值角路径与 Bezier 的中间量（未决 2 的剩余部分） | 角度插值 `0x4662e0`：mode 7 `wrap(start + ctrl2)`；mode 17 `wrap(start + ctrl2)` 后 `wrap(end + ctrl2)`；mode 8 的四个基函数在 x87 里算好后转 float，乘控制点、转 float、`wrap`，按 end、start、ctrl1、ctrl2 累加，每次累加转 float 再 `wrap`；默认缓动 `wrap(float(wrap(float(w × d)) + start))`，`d` 为 `0x438220` 的角差经 `wrap`；`0x472f30` 的归一是 33 次上限的 2π 循环、每圈转 float。`0x4120f0` mode 8：四个基函数各转 float，四项在 x87 累加后一次舍入 | `Interpolation.hpp` 的 `retail_wrap` 复刻 `0x472f30`；`FloatInterpolation<N, Angle>::evaluate` 与 `EclInterpolation::evaluate` 的 mode 7/17/8 与默认缓动按同一序列计算，`duration==0` 返回 `end`（原版完成分支返回 `+0x4`） | [`anm_interpolation_oracle_test.cpp`](../../../tests/th13/anm/anm_interpolation_oracle_test.cpp)以 [interpolation-angle.json](../../../archive/th13-fidelity-20261126/interpolation-angle.json) 锁定 mode 7、17、8、0、1、18、22 的逐帧值，`scalar_bezier_matches_retail_oracle` 锁定 `0x4120f0` 的 mode 8 |
| I | Boss 血环的槽循环（原未决 1） | 血环段入口的五个门（`0x426694`–`0x4266cc`）：计时 ≥ 0、槽内有 Boss、`mgr+0x7c & 1 == 0`、`HUD+0x198 == 0`、管理器非空；槽循环从 `0x426910` 的计数 0 起，`0x42732f`–`0x42733b` 取槽、`INC EAX`、`CMP EAX,1; JL 0x426918` 只回到第一条，每帧只画一个槽 | `game/BossPresentation.cpp` 的单环即原版行为 | 二进制核对：`0x426910` 置 0 与 `0x42732f`–`0x42733b` 的单次回边 |
| J | 直线激光断开后的尾段 | 矩形裁切 `0x4321d3` 与圆形裁切 `0x432c92` 都复制原始发射参数，替换尾段起点和长度后调用 `0x430370` 初始化。擦弹分支 `0x431a1a` 可在命中当帧计入尾段 | `StageSim::split_laser` 以原始角度、速度、宽度、偏移和行为队列初始化尾段 | [`ecl_laser_split_test.cpp`](../../../tests/th13/ecl/ecl_laser_split_test.cpp) 核对尾段初始化与首次加速。魔理沙 Hard 原版回放第五关第 2622 次输入后，尾段坐标和擦弹数与两版一致 |
| K | 魔理沙魔炮转向 | 移动更新 `0x442d5a` 在限制坐标前记录横向速度。魔炮 `0x40a90d` 以速度的符号决定转向，受击停顿期间沿用上次移动的速度 | `StageBattle::move_player` 保留横向速度，`StageBattle::step_bomb` 用它计算魔炮角度。多人版同步保存每席速度和回滚摘要 | `tests/ui/stage1_player_state_test.cpp` 核对按反方向触发决死时沿用受击前方向。魔理沙 Normal 原版第二关第 7400 次输入时，外侧消弹框角度为 −1.38492155，消弹道具在该帧生成 |
| L | 妖梦连续灵击的斩击寿命 | `0x40caf0`–`0x40cb3c` 重置生成计时与槽序。`0x40cd72`–`0x40cee4` 继续处理上一轮仍有动画句柄的斩击 | `YoumuBomb::begin` 保留斩击槽，新斩击接管对应槽。`StagePresentation::sync_youmu_slash` 随原动画结束撤销伤害区 | `tests/combat/youmu_bomb_test.cpp` 核对槽接管、保留尺寸、续计时与退场。EME 的 Hard 妖梦录像第六关第 14396–14398 次输入后，新旧斩击同时存在。第六关 18,557 个输入后的分数、残机与游戏 RNG 均与原版一致 |

### Lunatic 与 Extra 录像复验（v1.00c）

| 现象 | 原版入口与复现点 | 实现与核对 |
| --- | --- | --- |
| 开场和换关时读盘文字过早消失 | 标题 Replay 和关末读盘层使用 `ascii.anm` 脚本 17，进场后进入标签 1。leo 妖梦 Lunatic 第 1 面游标 10 仍有提示，第 12 游标提示区已清空 | `TitleScene`、`ApplicationState` 保留现有 VM 和子树，跨资源清理后向同一实例发送中断。回归走正常 Replay 菜单并读取网页画布 |
| 灵界敌弹和自机 | 普通与灵界敌弹注册 `0x40d25a–0x40d2ca`，绘制 `0x40e7b0–0x40e83b`。灵界姿态 `0x405b27–0x405b5d`，移动姿态 `0x442cb2–0x442d36` | `RunScene` 按优先级 31 与 16 分别调度。`StagePresentation` 在灵界敌弹绘制期间设置 `0x80505050`，结束时恢复，灵界自机使用脚本 5–9。leo 第 3 面游标 3600 的三处弹芯均为 RGB (159,159,159) |
| 灵界倒计时 | `0x405940–0x405a10` 以 (224,112) 居中绘制整串。剩余 30–89 帧时，低三位为零才闪红。低于 30 帧时奇数帧闪红 | `GameHudDraw` 调用已有字宽与对齐逻辑。`tests/ui/hud_test.cpp` 覆盖 10 秒降至 9 秒时的字宽切换、90 帧与 30 帧边界；leo 第 4、5 面游标 7200 为网页画布检查点 |
| 敌弹与复归自机直接接触 | `0x4441f0–0x444253` 接受阶段 0 的直接接触，阶段 2、3、4 或对话期间跳过结算。无敌时也会进入消弹分支 | `StageBattle::collide_player_bullet` 与 `tests/combat/bullet_collision_boundary_test.cpp`。leo 第 5 面游标 13181 擦弹 8602 |
| 灵梦对神灵的吸引 | `0x438998–0x4389d3`，神灵从状态 4 转回下落的同一帧继续检查灵梦吸引距离平方 12544。#74700 游标 3054 的四个神灵均应处于状态 2 | `ItemManager` 与 [`items_core_test.cpp`](../../../tests/th13/items/items_core_test.cpp)。四份灵梦 Lunatic 的关内分数与最大得点，以及灵梦 Extra #74700 的结算用于复验 |
| 普通神灵开始追踪 | `0x438868–0x438892` 保留 x87 中间精度，距离平方在 `0x438881` 一次存为单精度，再与 9216 比较。Miduki 灵梦 Hard 第四关第 6062 次输入后，蓝色神灵仍处于状态 1 | 两版 `ItemManager` 对平方和舍入一次。[`items_core_test.cpp`](../../../tests/th13/items/items_core_test.cpp) 核对边界和圈内的状态。第 6082 次输入后分数为 448,869,430，第四关结束为 687,569,960。 |
| 减速时的受击计时与神灵生成 | 受击将敌机计时设为 30，伤害跨过神灵生成门槛时检查当前整数是否至少为 20。#74329 游标 35730 原版计时为 23，下一帧应生成两枚神灵 | `StageSim` 依 `time_rate()` 推进 `Timer`，多人回滚摘要包含小数部分。`tests/combat/enemy_hit_feedback_test.cpp` 核对半速后恢复常速 |
| 魔理沙僚机导弹命中后的动画 | 命中回调 `0x4475b0` 在 `0x447601` 调用 `0x46fc30` 向原 VM 发中断。脚本 16 在其更新链执行游戏 RNG 操作数。#74834 游标 32818 的二号僚机导弹可重现 | `StageBattle` 在实际命中点按弹的生成编号通知 `StagePresentation`，同步阶段对同一代弹保持幂等。#69 与 #74834 的 4774 个原版采样游标分别核对了分数、残机及游戏 RNG |
| 换关录像恢复与场景位 | `0x43b280` 启动加载线程，`0x42b9e7` 等待 60 ms，`0x42bdc5` 调用 `0x449070` 恢复录像槽。播放分支 `0x449125–0x44914d` 重设两路种子并仅清零游戏 RNG 计数。`0x418a1e` 与 `0x46df9e` 等 ANM 渲染任务，`0x46e0b0` 每次提交一个 ANM 条目。`0x42bed7` 排入旧曲停止，`0x42bee8` 与 `0x42bef9` 预载关卡曲和 Boss 曲，`0x42bf24` 等命令队列清空，`0x42bf52` 清位 4，`0x42c6f3` 单独处理场景位 0x800 | 浏览器正常回放按单调时钟推进恢复，显式逐帧和联机锁步沿用确定性更新。两份原版录像的十次加载等待测得 60.049–60.846 ms，清零所在的输入游标会随呈现节奏变化。单席换关按关卡标题、STD 背景、ECL 的 ANIM 表和神灵动画的顺序逐条准备资源，沿用已装载的敌弹动画。BGM 命令在本次音频更新后移交，队列清空后清位 4，新关启用时播放槽 0。多人锁步按确认帧提交音频，不用本端音频队列控制场景状态 |

灵界覆盖层模式 2 在 `0x40332a` 打开独立 Alpha 混合清除目标 Alpha，`0x4034ff` 关闭独立 Alpha，`0x403579` 绘制四个面板，`0x40359e` 绘制第五个面板。绘制测试检查清除矩形启用独立 Alpha，其余面板按各自的普通混合方式提交。

Extra 结算后，场景更新在 `0x42cacd` 调用 `0x42a370` 推进 HUD 计分，在 `0x42cad5` 才检查结算场景位 0x10。结算覆盖层冻结输入和战斗，右侧计分按原有增量继续更新。第 6 面仍保留 `0x42c562–0x42c571` 的 0x4010 提前返回条件。

ECL 指令 81 的极坐标偏移在 `0x4786ff` 调用 `0x472f30` 将角度归一化为浮点数，再由 `0x478731` 调用 `0x479540` 计算位移。#74085 第 4 面游标 16,541 的子弹出生点受这一步的浮点舍入影响，随后编号 2532 的消弹道具在游标 16,632 的 Y 坐标为 121.499985，下一帧才超过拾取框边缘。普通版与多人版共用现有角度归一化与极坐标计算。

第 3 面背景的六个飘带对象在 ANM 指令 508 调用 `0x402a52` 时，各消费两步视觉 RNG。#74143 的原版实机在第 2 面输入游标 13,733 同批创建六个对象。换关预加载保存 STD 和 ANM，`RunScene::start_transition` 开启背景切换时才初始化这些对象。

附属子动画由 `0x46365a` 进入 `0x46f990`，经 `0x403800` 复制已预热模板，重置计时器并保留指令地址，在 `0x46fa04` 开始运行。#74880 第 1 面的 64 号圆形光效由此直接进入半径与颜色插值。灵界罩层在四个内嵌面板陆续结束后仍能继续绘制第 5 面板。ANM 指令 1 在 `0x46299a` 清空指令地址和可见位并以 1 返回，下一帧已结束的 VM 以 0 返回。`0x403260` 只按当前帧的返回值判断是否结束罩层。`0x4032ed` 只在模式 2 清 Alpha 并绘制第 5 面板。#74880 第 1 面游标 7,200 的三组清除与绘制分别来自本关的三次灵界。`0x40316b–0x4031d1` 复制已预热的第 5 面板并立即执行一次，保留预热时累计的旋转。#74880 和 #74852 游标 7,200 的旋涡四边坐标与原版相同。

第 1 面妖精的红、蓝光环由 `enemy.anm` 的附属脚本 86、87、92、93 绘制。`0x46f990` 在赋父层号后调用 `0x403800` 复制预热模板，以模板第 4 层画光环，再在第 8 层画妖精本体。独立生成的动画在 `0x46fab0` 复制模板后采用父层号。

换面淡出与淡入分别由 `0x45f430`、`0x45ef50` 推进。`0x401400` 按游戏速率累加小数帧，透明度从 30 帧曲线截断为整数。淡出在场景位 0 或 2 置位时保持进度，`0x45f4c0` 在绘制优先级 11 覆盖 `(128,16)–(512,464)`。多人回滚保存淡幕的小数帧与当前透明度。原版 v1.00c 的魔理沙录像从第 1 面进入第 2 面时，保留正在退场的通关横幅，画面只显示战区淡幕与载入提示。关卡衔接释放仅用于从标题进入整局或重开的特效实例，横幅退场只触发一次。

#74852 第 7 面游标 7,200 的判定圈外圈由脚本 22 在第 12 层绘制，内圈由附属脚本 21 在第 16 层绘制。原版 `0x467350` 捕获核对了两层的几何。移植端保留内圈模板由指令 304 设定的层号，判定圈暂停测试同时锁定两层。

## 已知分歧

「已知分歧」表的 5 项全部消除：自机受击（A）、ANM 变量表（B）、etEx 缩放（C）、结局 BGM 与文本 VM（D）、结算B 死代码（E）各自对齐；存档练习行（F）、ECL 全局变量（G）随两轮取证一并登记；未决 1 的 Boss 血环（I）与未决 2 的 x87 中间量（C、H）同样关闭。

游戏指令（`0x41b260` 分发）里未实现的指令不会静默跳过：`game/StageCommands.cpp` 的兜底分支把指令号写进错误并返回 −2。

## 未决项

读反编译定不了结论、需要对原版实机取证的事项。在拿到证据之前保持现状，不猜。

| # | 事项 | 已知事实 | 需要的证据 |
|---|---|---|---|
| 1 | 绘制清单与原版的首次分歧帧 511 / 124 | 登记在 `tools/replay-verifier/golden/baseline.json` | 原版 draw log（本机缺席） |
| 2 | −9927 的模式位 | 整型读 `0x4206a9`：`[0x4c2194]+0x74 == 0` 且 `[0x4dcc30] != 0` 时返回 1，否则落到 −9928 的恒 0 分支（`0x4209f9`）；浮点读 `0x4213a3` 以同一条件给 1.0/0.0。两个输入在各模式下的取值未定；移植侧恒 0，随附 21 个 ECL 引用的 23 个 id 不含 −9927 | 原版在普通、练习与录像回放下对 −9927 的实机读值 |
