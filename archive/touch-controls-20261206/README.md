# th10 触控页面对照

参照为 touhouonline.com 的实际页面与游戏，采用 Android 浏览器标识、DPR 1 和深色主题。移动不限速、按住低速、R、练习按钮与放大镜开启，控件不透明度 100%。摇杆图切为八向移动。原生排除浏览器全屏，编辑器保存后进入游戏验证。

| 场景 | Web | Flutter 编辑器 |
| --- | --- | --- |
| 中文 800×360 | [布局](web-zh-800x360-editor.png) | [布局](flutter-preview-zh-800x360-editor.png) |
| 英文 360×800 | [布局](web-en-360x800-editor.png) | [布局](flutter-preview-en-360x800-editor.png) |
| 日文 800×360 | [布局](web-ja-800x360-editor.png) | [布局](flutter-preview-ja-800x360-editor.png) |
| 中文 640×360 | [布局](web-zh-640x360-editor.png) | [布局](flutter-preview-zh-640x360-editor.png) |
| 中文摇杆 | [布局](web-zh-800x360-joystick.png) | [布局](flutter-preview-zh-800x360-joystick.png) |
| 英文摇杆 | [布局](web-en-360x800-joystick.png) | [布局](flutter-preview-en-360x800-joystick.png) |
| 中文帮助 | [卡片](web-zh-800x360-help.png) | [卡片](flutter-preview-zh-800x360-help.png) |
| 英文帮助 | [卡片](web-en-360x800-help.png) | [卡片](flutter-preview-en-360x800-help.png) |

帮助对照检查卡片前景，底图分别来自实际游戏与编辑器。其余语言、视口及截图哈希见 [results.json](results.json)。完整组件位置、字体、颜色、边距、层级和帮助四节的滚动记录在 [web-components.zip](web-components.zip)。

thprac 实际游戏画面覆盖[折叠](web-practice-panels.png)、[作弊菜单](web-practice-cheats.png)、[高级设置](web-practice-advanced.png)及[帮助覆盖](web-practice-under-help.png)。

| 验证项 | 结果 |
| --- | --- |
| 编辑器、四组视口与语言、会话音量恢复、架构 | [26 项通过](flutter-regression.log) |
| Web 实际移动与多指低速 | [状态轨迹](web-input-trace.json)：位置从 `(0,400)` 到 `(80,360)`，抬手后低速与临时输入清除 |
| 正式 Android 宿主 | 已经资源导入、游戏启动与旋转实测，最新版字体、层级、完整手势、回收恢复和帧时待设备恢复连接后执行 |
| 音乐与音量 | 既有启动器导入只落盘 DATA，OGG 导入与挂载待确定，听音验收待执行 |

无头 Chromium 的触摸采集会产生 `detail=0` 点击，Web 自动射击处理因此切换两次。本次通过按钮的键盘入口关闭射击，再采集实际多指轨迹。此记录不推定手机浏览器的行为。

宿主已经区分完整 SDL 设备与触点标识。游戏旧 `TouchState.instance` 另沿用玩家地址低 32 位作为进程内身份，本轮未替换该接口，也不改变录像格式。

前一轮 Android 11 共存与录像结果见[实验记录](../touch-controls-20261205/README.md)。其 P95 23.398 ms 超过 16.67 ms，属于早期探针，不能作为最新版性能通过的证据。
