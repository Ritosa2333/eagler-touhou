# th10 触控页面对照

参照为 touhouonline.com 的实际页面与游戏，采用 Android 浏览器标识、DPR 1 和深色主题。移动不限速、按住低速、R、练习按钮与放大镜开启，控件不透明度 100%。摇杆图切为八向移动。原生不提供浏览器全屏与帮助弹窗，编辑器保存后进入游戏验证。

| 场景 | Web | Flutter 编辑器 |
| --- | --- | --- |
| 中文 800×360 | [布局](web-zh-800x360-editor.png) | [布局](flutter-preview-zh-800x360-editor.png) |
| 英文 360×800 | [布局](web-en-360x800-editor.png) | [布局](flutter-preview-en-360x800-editor.png) |
| 日文 800×360 | [布局](web-ja-800x360-editor.png) | [布局](flutter-preview-ja-800x360-editor.png) |
| 中文 640×360 | [布局](web-zh-640x360-editor.png) | [布局](flutter-preview-zh-640x360-editor.png) |
| 中文摇杆 | [布局](web-zh-800x360-joystick.png) | [布局](flutter-preview-zh-800x360-joystick.png) |
| 英文摇杆 | [布局](web-en-360x800-joystick.png) | [布局](flutter-preview-en-360x800-joystick.png) |

其余语言、视口及截图哈希见 [results.json](results.json)。组件位置、字体、颜色、边距、层级和移动模式记录在 [web-components.zip](web-components.zip)。

thprac 实际游戏画面覆盖[折叠](web-practice-panels.png)、[作弊菜单](web-practice-cheats.png)及[高级设置](web-practice-advanced.png)。

| 验证项 | 结果 |
| --- | --- |
| 编辑器、四组视口与语言、会话音量恢复、架构 | [26 项通过](flutter-regression.log) |
| 旧编辑器与房间入口回归 | [4 项通过](migrated-touch-tests.log) |
| 启动器全量回归 | [529 项通过、9 项跳过、6 项失败](flutter-suite.json)，6 项失败在导入前原始源码上也能复现 |
| Android arm64 构建 | [正式 APK](android-build.json)及设备验收包构建通过，8 个原生库的依赖与 16 KB 对齐通过 |
| Web 实际移动与多指低速 | [状态轨迹](web-input-trace.json)：位置从 `(0,400)` 到 `(80,360)`，抬手后低速与临时输入清除 |
| Web 缩放后灵敏度 | 两指松开后重新滑动 20 CSS 像素，100% 和 150% 画面的玩家屏幕位移分别为 30 和 30.004 像素。[输入与结果](web-zoom-response.json) | [实际画面](web-zoom-response.png) |
| 正式 Android 宿主 | 多指移动与低速独立生效，抬手释放。Home 恢复保持原游戏进程，连续两次正常退出和重新启动通过。[实机记录](android-device-results.json) |
| 字体与共存 | [双指低速](android-focus-held.png)、[后台恢复](android-resumed.png)、[重新启动](android-relaunch.png)、[练习器与设置](android-practice-settings.png)。实际重叠面板的遮挡与输入还需验证 |
| 真实录像 | Extra 完整 39,114 行的关卡、游标、分数与随机状态匹配 Linux 参考。原版 demo2 的 7,057 行状态与既有 Android 轨迹一致，原有录像头末分差 30 分另记 |
| 游戏内帧时 | 统一缓冲上传后，Extra 全速回放主线程工作耗时 P95 为 7.79 ms。实际游戏仍报告动态场景卡顿，正常速度回放和系统呈现分别采集，验收继续。[测量范围与结果](android-performance.json) | [原始帧时](android-frame-times.zip) |
| 调度实验反馈 | 源码已撤回。一面用户反馈记录的 2,603 帧主线程工作耗时 P95 为 6.57 ms、最大 7.97 ms，缺少同期系统呈现与原始触点数据，画面及触控验收继续。持续游玩对照的首轮进入 Game Over 后中断，不据此判断灵敏度变化 |
| Web 图形回归 | 普通版录像打开、暂停、跳转与倍速通过；多人版录像完整结束、子目录与暂停后重启通过。两者均为单线程、非共享 Wasm 内存 |
| 音量 | 本轮验音效、取消和偏好恢复，听音待实机。音乐 OGG 导入与挂载交由启动器侧补齐 |

无头 Chromium 的触摸采集会产生 `detail=0` 点击，Web 自动射击处理因此切换两次。本次通过按钮的键盘入口关闭射击，再采集实际多指轨迹。此记录不推定手机浏览器的行为。

宿主已经区分完整 SDL 设备与触点标识。游戏旧 `TouchState.instance` 另沿用玩家地址低 32 位作为进程内身份，本轮未替换该接口，也不改变录像格式。

前一轮 Android 11 共存与录像结果见[实验记录](../touch-controls-20261205/README.md)。其 P95 23.398 ms 超过 16.67 ms，属于早期探针，不能作为最新版性能通过的证据。
