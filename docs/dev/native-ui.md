# 原生启动器界面

从玩家正在做的事判断页面归属。玩家点开作品、调整设置、进入房间，再回到书架时，选择、滚动位置与正在进行的任务应当接得上。切换屏幕宽度、语言或主题同样如此。

## 当前交付范围

| 玩家要做什么 | 界面归属 | 返回时核对 |
| --- | --- | --- |
| 找作品、看详情、调单作设置、选房间 | Flutter 负责书架、详情、设置和联机大厅 | 回到进入前的导航栈，保留搜索、筛选、焦点和滚动位置 |
| 查看消息、管理云存档、准备联机 | 启动器保留这些配套能力。等待室管理席位、聊天和准备，局内操作见[运行边界](../design/runtime.md) | 打开资料卡或设置不应离房。游戏结束后区分回房、主动离开和临时失联 |
| 登录、注册、找回密码、编辑资料、查看主页和社交关系 | 应用内的正式站网页负责表单和账号业务。原生容器负责导航、会话和错误恢复 | 返回优先走网页历史，无历史时回原页面。关闭直接回原页面。凭据只发给正式站 |
| 看帮助、玩法、条款、关于、状态、支持和独立排行榜 | [站点入口](../../native/lib/features/site/presentation/site_documents.dart)转交系统浏览器，保留语言。账号表单内的同意操作仍归网页 | 打开失败在原页提示，原有操作保持可用 |

## 共用组件与布局

先查 [shared/ui](../../native/lib/shared/ui/) 中的[主题](../../native/lib/shared/ui/launcher_theme.dart)、[排版](../../native/lib/shared/ui/launcher_typography.dart)、[字体](../../native/lib/shared/ui/launcher_fonts.dart)、[控件](../../native/lib/shared/ui/launcher_controls.dart)和[动效](../../native/lib/shared/ui/launcher_motion.dart)。同一选项出现在不同入口时共用控件、文案和设置来源。只有状态、交互或平台约束确实不同才加变体。

- [导航断点](../../native/lib/app/launcher_navigation.dart)两侧共用当前页面。用 781、780、781 px 连续调整窗口，检查单机与联机的独立选择、搜索和滚动。宽屏侧栏和正文各自滚动。切到宽屏时收起手机抽屉。窄屏列表末项可滚到安全区内。
- 字号放大后优先让标签和控件分行。保留可读的完整名称，表格先缩短难度标题。实在放不下时只让表格内部横向滚动。用三语、亮暗主题和 100%、150%、200% 字号核对长标题、数字、按钮与分隔线。
- 图标按钮保留提示和读屏名称。选中、禁用、错误和通关状态要能通过键盘和辅助技术辨认。Esc 和系统返回逐层退出，焦点回到触发控件。减少动画时保持相同操作结果。
- 运行中的弹层随主题切换，保持原位置与选中项。切换页面或折叠分组时可反向操作。桌面窗口按钮、安全区、iOS 侧滑取消和完成需要相应设备复验。

## 从入口核对结果

### 书架与详情

用同一批作品交替搜索、排序、收藏、切换封面与列表。收藏跟随作品。把无匹配、无收藏和最近记录未读取分开。成功运行后，最近游玩和详情的最后运行日期取同一份本机记录。取消启动时检查日期未变。

详情的通关表和符卡区跟随当前机体、模式与难度。区分未读取、缺少记录、未尝试、未通关和已通关。刷新后保留选中格和滚动。好友区读取失败要能单独重试。用 th07 检查 Phantasm 和长符卡名，用 th08 核对正作、练习、Last Word 的统计范围。

### 单作设置与文件

- 显示选项取决于平台和实际运行库。把系统刷新率、游戏呈现频率和逻辑步进分开。更改后检查下一次启动的实际参数。
- 键盘和手柄从同一输入面板进入。检查重映射、取消、断开和重连。th09 本地双人须区分两席动作键和可以共享的菜单动作。
- 触控工作台按方向保留草稿。试拖、转屏、保存一侧、放弃另一侧，再核对启动参数。限速房间需同时核对设置、席位广播和本次启动。音量拖动与确认分开验证。
- 资源导入要显示进度、失败原因和恢复路径。存档与录像按模式和适用的语言目录操作。覆盖前确认，取消选择后保留原件。回到上级时恢复目录焦点。云档先显示本机信息，发送预览与覆盖云档分别征求同意。遇到版本冲突保留草稿，由玩家重新发起。

### 大厅与房间

联合检查选作、列表计数和可加入状态。目录断连时保留上次成功读取的列表，区分无房和无匹配。尝试房号、邀请直达、旁观和满员。打开房间设置后取消，验证没有向服务端提交修改。

变更席位或局次后，迟到的准备结果不能作用到新局。模拟等待时断网、漏收开局，验证原席玩家和旁观者分别走[对应的准入流程](../../native/lib/features/room/presentation/room_messages.dart)。旁观者退出后再进，要重新获得本局的旁观许可。

聊天读旧消息时保留位置，发送失败保留草稿。快捷发言按接收者语言显示。th09 在大厅和等待室共用评分卡，关闭后保留原席位。对局与回房的依据见[联机设计](../design/netplay.md)。

## 截图与操作复验

[历史截图与原始记录](../../archive/native-ui-20261128/README.md)按页面和视口检索。图像反映采集时的版本。先确定本次要保留的操作结果和已认可的布局，再对照同一状态的设计稿、网页和实际渲染。测试通过不能替代视觉确认。

1. 在 `native/` 运行 `node tools/check-specs.mjs` 验证历史图像和 Windows 包收据。再加 `--current` 对照当前源码。2026 年 11 月的清单在源码迁移后会报差异。核对构建输入和包，重新采集对应页面，保留旧版证据。
2. 在工程外创建空输出目录，将下表相应环境变量指向该目录。设置 `TOUHOU_CAPTURE_FONTS` 为 Flutter SDK 下的 `bin/cache/artifacts/material_fonts`，运行 `flutter test <测试文件> --concurrency=1`。
3. 比较同一语言、主题、字号、登录状态和数据下的整页，再核对分组、位置、间距和字形。常用手机视口为 320 × 640 和 390 × 844，桌面为 1440 × 734。选择受影响的宽度与相邻断点。截图之外，实际操作一次返回、重复操作、失败再试和焦点恢复。

| 场景 | 测试文件 | 环境变量 |
| --- | --- | --- |
| 书架与详情 | [控件基线](../../native/tools/capture_native_baseline_test.dart) | `TOUHOU_CAPTURE_DIR` |
| 导航与转场 | [导航](../../native/test/app/launcher_navigation_test.dart) | `TOUHOU_MOTION_CAPTURE`、`TOUHOU_NAV_TRACE` |
| 大字号 | [文字布局](../../native/test/app/launcher_text_scale_test.dart) | `TOUHOU_TEXT_SCALE_CAPTURE` |
| 通关与符卡 | [进度](../../native/test/game/game_progress_test.dart) | `TOUHOU_PROGRESS_CAPTURE` |
| 触控与屏幕方向 | [工作台](../../native/test/game/touch_layout_editor_test.dart) | `TOUHOU_TOUCH_EDITOR_CAPTURE` |
| 云端与本机比较 | [云存档](../../native/test/cloud_save/cloud_save_page_test.dart) | `TOUHOU_CLOUD_CAPTURE` |
| 大厅与房间 | [大厅](../../native/test/lobby/lobby_page_test.dart)、[等待室](../../native/test/room/room_page_test.dart) | `TOUHOU_LOBBY_CAPTURE`、`TOUHOU_ROOM_CAPTURE` |

网页对照使用[固定版本与场景](../../native/docs/web-baseline.json)。配置 `CHROME_PATH` 后，在仓库根目录运行 `node native/tools/capture-web-baseline.mjs <输出目录>`。先核对站点版本和实际样本。Windows 实窗、网页正文和设备权限另按[平台复验](native.md#兼容性复验)验证。
