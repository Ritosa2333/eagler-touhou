# TH04 续审 · RPY 回放、练习与进度隔离

日期：2026-12-12。工作树：touhou_eagler/th04-port 修复副本。对象是 Windows 当前可用的 RPY 录放路径，不把独立的零售 DEMO 或 DOSBox trace 当成 RPY。仅新增报告；不改实现。各项区分真实 Windows 程序复现与源代码分析。

## 结论与行号

| 编号 | 性质 | 证据、触发条件与后果 | 建议验收 |
|---|---|---|---|
| RPY-01 | 高，实测 | F4 锁 Bomb 能存出有效 RPY，但回放关闭实时辅助。Practice.cpp:27–43 的 MarkAssisted 只标记，不禁止保存；Chara.cpp:148–164 的锁 Bomb 会改变消耗；Stage.cpp:906–909 只录按键，Replay.cpp:140–176 没有该状态，portable/Game.cpp:127 也没检查。锁 Bomb 的录放在关内帧号 86 首次相异：bombs 8 对 7，程序两边均返回 0。实测的是 F4；无敌、锁残、锁时等是同类设计风险，不是逐个实测。 | 第一阶段可阻止录制使用了不可重放辅助的录像，并让 UI、CLI、网页导出一致说明原因。长期若要支持，增加状态事件或快照并做版本升级；不要一刀切禁掉可完整重放的自定义分段练习。 |
| RPY-02 | 高，实测 | 桌面调试跳关可保存并接受回放，但不记录跳关。portable/Game.cpp:228–242 先 Initialize／打开录像记录，再调用 DebugWarp；Stage.cpp:396–451 随后直接改帧、视图和战斗状态。非练习的一面 Boss 跳转，实测第一条录下的关内 body 是 6653，而回放第一条 body 是 0，两次都退出 0。相比之下，练习菜单版的跳关实现会随 TPC5 保存并重建，不能把两种跳关视为同一功能。 | 调试入口不得生成标为正常的 RPY；可支持快照版调试录像或提示用练习模式。新录像与回放第一条 body、Boss 阶段、RNG 一致才通过。 |
| RPY-03 | 高，静态 | 普通流程跨关续用 LCG、模板角、射击累计、火花环位置、归巢与子机状态；仅从正常连续过关才记录/消费这些临时字段。Stage.cpp:133–143,273–295,801–816；OriginalFeatures.cpp:99–115。回放在这两处被显式排除，改用 m_randomSeed。Replay.cpp:282–305 存的是全局数组中该关的种子，不是刚到关尾、即将重新填环时的 LCG；关卡种子数组在 OnBeginGame 的 488–489 行统一初始化。既有自动对照都是每一关单独启动，不能证实“录完第一关继续第二关”能重放。**本轮未实际打完一关，也没有量化触发频率。** | 做一条普通、无辅助、跨两关的录放，一次从头播放、一次从第二关直接点开；对照切关前和下一关初始化的 LCG/随机环、初始模板角、命中计数与子机位置。应在每关入口实际采集确定性状态，而非照抄初始种子。旧格式没有这些状态时，不能宣称精确还原。 |
| RPY-04 | 中，实测 | 短跑还没进入关内就能生成“有第一关”的空录像。Stage.cpp:221–227 在开场 Logo 之前打开录像；CloseStage(false) 无条件标出未通关槽；Replay.cpp:97–139 接受长度为 0；portable/Game.cpp:127 的命令行导出也无输入数检查。只运行 1 个外层 tick 后，产物为 371 字节、stage0flag=1、stage0keys=0；回放返回 0，但没有任何关内 body，只有初始化记录。 | 没有可重放输入的关卡不标记可播；没有任何有效关卡的临时录像不写文件或明确提示。保留已经存有布置好关卡数据的旧录像浏览。 |
| RPY-05 | 中，静态 | 游戏里的命名保存页忽略 CReplay::SaveFile 的返回值，仍退出命名、更改默认名并播完成音；写文件直接以 wb 覆盖槽，且不检查 fclose 的结尾错误。失败可能被当成成功，已有录像还可能被截断。位置：SelectReplayScreen.cpp:137–155；Replay.cpp:97–103,172–178。此处不同于前一轮通用存档和截图发现，涉及实际录像 UI 与已有录像槽。 | 使用临时文件加完整校验再替换；失败时留下原槽与待保存的录像，页面保留编辑状态并展示原因。验收时分别检查不可写目录、短写、关闭失败，确认不播成功音。 |
| RPY-06 | 中，静态 | 录像选择时，Step 只看换页时缓存的 stageFlag，既不检查当前槽缓存是否加载有效，也没用刚读入文件的实际 stageFlag 重新确认；初始化又忽略 OpenStage 返回值。菜单打开后若同槽文件合法替换成不含所选关卡的录像，菜单仍可进入不会播放的场景。基础 RPY 与 TPC5 的元数据检查也不对称，建议在加载边界统一验证范围，再让列表和运行入口消费同一份成功结果。位置：SelectReplayScreen.cpp:86–97,261–280；Replay.cpp:182–251,282–290；Stage.cpp:221–227。未修改或构造异常用户文件。 | 回放菜单只接受有效槽，随后把验证过的临时 CReplay 交给场景；OpenStage 失败留在菜单，明确显示原因。可用两份有效但含不同关卡的录像测试换页缓存。 |
| PRA-01 | 中，实测 | 真正的练习路径目前能隔离正常练习解锁；但普通 CLI 调试跳关身份混在正常入口里。portable/Game.cpp:228–242 把指定关卡当正常游戏启动，Stage.cpp:324 上报进入，GlobalVariableAndStatistics.cpp:244–252 当场解锁并写盘。临时空配置中，直接启动第三索引（STAGE 4）只运行 1 tick 就写入练习解锁位 0x08；同一关加 --practice 后全零，两个样本的通关位均全零。旧 WIN-02 是结局预览直接写通关位，本项是关卡调试入口写练习进度。 | 给调试启动独立的会话标志，入口进度/成绩/回放都据此决定是否可持久化。真实流程正常初次进入该关仍应解锁；练习和调试不应把它归到正式档。 |

## 实测对照

执行现有 Windows build/th04-port.exe，隐藏窗口、静音、独立临时工作目录，原版素材只读。每组录放比较 JSONL 整行，init 不算关内 body。未读或改写用户的正式录像、配置和成绩。

- 普通一面，600 外层 ticks，包含一次 Bomb：各 457 条（初始化 1 + 关内 456），逐行相同。
- 自定义一面第一个 Boss 分段，380 外层 ticks：各 381 条，逐行相同。
- F4 辅助：各 457 条，但第 87 条（关内帧号 86）开始 Bomb 数不同。
- 调试跳关：首个关内帧 6653 对 0。只据此断定无法重放调试起点，不用条数倒推战斗经过。
- 空录像：只有初始化，仍成功保存、加载。
- 练习进度：正常直接启动入口写位；真正练习入口保持空白。没有测试原版 DOSBox、触控录放的实机表现、所有跨关场景和所有辅助开关。对照里也没有验证正在登记的排行榜数据。

## 阅读范围和优先级

CReplay 的 Reset / GetRepFileInfo / SaveFile / LoadFile / OpenStage / CloseStage / GetNextData / PutNextdata / TouchMotion；Replay 列表的 Initialize / SwitchPage / StepEnterNameMode / Step / Draw 与相关绘制；练习配置的 Clamp / Valid / ValidReplay / StartSetup / DrawSetup、实时 Toggle / Assisted / ResetRun、快捷键及暂停；连到 CStage 的初始化、读/录输入、PracticeWarp、PracticeSection、DebugWarp、结束、重开及跨关调用链。计时、HUD、按键 APS 和浏览器专属适配未做全量动态校验，不算覆盖全部练习分支。

建议首先切断 RPY-01／02 的假成功，再设计 RPY-03 的可版本化跨关状态；RPY-05 与上一轮存档原子性可共用写入基础。RPY-04／06 可以同时在回放入口补齐，PRA-01 与 WIN-02 用同一个调试会话隔离标志处理。

快照（SHA-256 前缀）：Replay.cpp 5007A2BB5C6D；SelectReplayScreen.cpp A6601B1BA9FA；Practice.cpp B2CD94A93F24；Stage.cpp 45043E2B77BC；GlobalVariableAndStatistics.cpp 477CBE4565DC；portable/Game.cpp AFD4EAEB1789；测试 exe AD7A00846655。
