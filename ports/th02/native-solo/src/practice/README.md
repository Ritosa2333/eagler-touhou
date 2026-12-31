# TH02 练习器接入

移植同一作品时一起复制 `src/practice/` 和 `src/contract/`，保留相对目录。前者包含选关、数值编辑、面板、工具、配置和练习会话；后者提供语言、按键位、刷新率、火力等级和配置解析。两者均无需链接游戏内核、解码库或录像模块。

在空目录中放入这两个目录和 `tests/test_practice_module.cpp`，用 C++23 编译运行即可检查独立接入。仓库内对应 CTest 为 `soew_practice_module_contract`。

1. 宿主创建 `PracticeController`，将可选章节和阶段填入 `menu.capabilities`。章节 ID 是存档标识，不要求连续。用 `panel.open` 打开面板，将输入及松键帧交给 `update`。宿主执行返回的开局、返回选机或保存命令。选机与系统设置的映射见 `practice_host.hpp`。
2. 用 `draw_practice_panel` 和 `draw_practice_tools_panel` 绘制，宿主提供字体、文字测量和设置值。窗口消息、音频、异步加载及录像文件由宿主管理。
3. 开局时用 `choose_practice_seed` 解析一次实际种子；场景准备成功后调用 `enter`，发布成功再更新 `last_seed`。重试沿用会话的配方，录像保存实际种子。原生场景初始化和章节坐标分别见 `PracticeBuilder` 和 `practice_targets.hpp`。
4. 在新场景的命名空间实现 `practice_adapter(Scene &)`。会话每帧按顺序调用 `paused`、`begin_frame`、失败和完成判断、`advance`，然后再次判断结果。`advance` 返回 false 表示切换阶段已消耗该帧，延至下一帧再判断。终局只调用一次 `finish`。原生适配见 `EncounterPractice`；独立示例见 `tests/test_practice_module.cpp`。
5. 游戏侧读取 `PracticeAssistState` 中的工具位和最后一命保护。浮窗、拖动及显示状态属于练习器。退出调用 `leave`，加载失败用 `reject` 回到设置页。
