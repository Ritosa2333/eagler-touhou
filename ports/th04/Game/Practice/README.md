# TH04 练习器接入

迁移到另一套 TH04 内核时，整体保留本目录，编译 Practice.cpp、PracticeAdvanced.cpp、PracticeSetup.cpp 和 KeyMonitor.cpp。实现 [PracticeHost.h](PracticeHost.h) 中的接口，当前内核的示例在 [Game/PracticeHost.cpp](../PracticeHost.cpp)。菜单、配色、布局、快捷键和练习参数由本目录维护。

## 宿主接线

- 平台：沿用 ImGui、portable 的 Platform.hpp / Graphics.hpp / Localization.hpp / PracticeMobile.hpp 和字体后端。将平台根目录和 ImGui 加入包含路径。Web 使用现有 Eagler 移动面板和 Windows API 兼容头。练习器本身无需包含游戏对象头。
- 生命周期：图形上下文就绪后调用 Initialize，输入经 WindowMessage，绘制时按 BeginFrame → 游戏与菜单 → DrawStatus → EndFrame 排列。销毁图形上下文前调用 Shutdown。高级菜单打开时暂停关卡推进。
- 选关：OpenSetup → DrawSetup，返回 1 时调用 StartSetup。host::Start 接收已经校验的 Config 和难度，负责写入本次开局并进入练习。host::BossHealth 返回常驻的原版血量表，按本作攻击顺序排列。
- 关卡：Config::Target 给出目标帧和胡桃开场规则；负帧表示从头开始。SelectedSection 提供阶段、路线和血量。四面按自机筛选，保留录像原编号（灵梦自机选 1，魔理沙自机选 2–7，0 为正常开始）。内核执行背景推进、敌人生成、Boss 状态切换和资源写入。跳转期间用 PreparingSection 屏蔽辅助效果，正常逻辑按 Enabled、Options 和 FilterGameplayInput 读取选项。
- 暂停：练习模式取得暂停控制权时调用 FocusPause；DrawPause 返回 -1 表示等待，0 继续，1 保存后退出，2 直接退出，3 重开。由宿主执行动作。
- 录像：在原生输入流之后用 [PracticeReplay.h](PracticeReplay.h) 读写 TPC5。自定义练习写入参数；普通练习从 v6 起只写版本和零长度，不带自定义参数。无此段的普通练习录像沿用旧规则。v1、v2 的短载荷只读；v3–v6 可读写。读取 v1–v3 返回规则 3，v4 起保留原版本。v6 从第 0 帧预推背景，Extra 练习重生按预设补充 Bomb。播放时向 Target 传入读取的版本。实时辅助工具开启时由宿主取消本局录像保存资格。F12 调速会取消本局入榜和解锁资格，恢复原速后重新开局生效。
- 胡桃：单人从头练习和自选帧按本篇规则发弹。完整 Boss 练习保留对话前加射；多人模式向每个有效目标各发一颗。
