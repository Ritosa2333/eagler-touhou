# 星莲船原 Web 前端验收记录

这些记录对应迁移前的 JavaScript 前端与当时的 C++ 核心，用于保留行为和界面核对的来源。当前 SDL3 入口的实现与验收见 [适配表](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th12/ADAPTATION.md)。

## 运行验收记录

按检查编号附[验证记录](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/docs/adaptation/record-template.md)，写明源码身份、模式、环境、操作与结果。自动更新保留本节内容。

### 2026-10-20：normal / Chromium / 日文 1.00b

- RUNTIME-01/02：验证受管理的 88,852,083 字节 DATA、共享字体、标题及第一关启动。
- INPUT/THPrac：实际 Wasm 与共用 ImGui 检查覆盖作弊门控、数值编辑、弹出菜单取消、移动端折叠重开和指针归属；日文游戏场景显示紫版高级选项。
- BUILD：普通 Wasm、前端构建、TypeScript、文档和端口 8 项自动检查通过。源码来源为 `Tweet-META/th12` 的 `eagler` 分支 `c322e8ad`，紫版参考为 2.2.2.7。
- test 发布日文 DATA 与音乐；中文本地化采用后续 thcrap 接入路径。

### 2026-10-20：鼠标、飞碟拾取与标题音频回归

- INPUT：画布鼠标保持可见，点击画面可解锁浏览器音频，标题场景保持不变。
- PRESENTATION：使用原版 ANM 的7项 Wasm 检查通过，覆盖三个飞碟槽的15帧移动、库存轮转、提示动画和大 UFO 呈现。
- AUDIO：7项音乐传输检查通过。Chromium 使用无共享 AudioContext 的宿主，完整解码与流式 OGG 在标题停留期间均已播放，无需菜单按键。
- BUILD：普通 Runtime 构建、端口8项检查和文档检查通过。

### 2026-10-20：换面与暂停呈现回归

- PRESENTATION：6项流程与呈现检查通过，覆盖六面衔接、通关奖励等待、30帧淡出／淡入、跨面资源继承、Practice／Continue及日文原版暂停选项的连续高亮。
- DISPLAY/THPrac：暂停与确认页保留状态栏和监视显示，F1–F7／U及复选框在暂停与确认页保持可用，快捷键由THPrac消费；Replay保持只读，快速重开按游戏运行状态判定。实际Wasm／ImGui检查入口为`tools/ports/th12-practice-browser.mjs`。

### 2026-10-20：奖励显示与计分声音

- SC Bonus分隔符、满火力提示、跨面飞碟轮转槽位由完整C++运行库与原版ANM验证；入口为`tests/reward-feedback.test.mjs`。
- 通关计分音乐与保存录像音效的场景请求由`tests/reward-menu-audio.test.mjs`核对，覆盖普通通关、Extra和辅助局。

### 2026-10-20：thcrap 简体中文与英文本地化

- LANGUAGE：与 TH10、TH11 共用 thpatch 依赖解析、CRC 校验、静态包和 Host 安装流程；输入为日文 1.00b DAT。准备命令见 [本地化](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th12/docs/LOCALIZATION.md)。
- MESSAGE：实际 MSG Wasm 对两种语言逐条检查42个文件、108个入口，正常确认与 Ctrl 跳过均与日文控制指令及完成帧数一致；简体2272行、英文2341行，覆盖6组自动剧情。翻译中同一时间点普通文字最多两行，注音使用独立槽位。
- PRESENTATION：Chromium 使用生产 WebGL renderer、零售 atlas 与安装的 Unifont 验证音乐室、居中提醒、双行剧情、长符卡和日文回退；113个符卡、17首音乐评论及12个结局数据通过检查。
- SCOPE：本记录覆盖本地化编译、MSG 行为和上述渲染场景，整局通关及实际设备输入另按对应项目验收。

### 2026-10-20：thcrap 标题菜单贴图

- TEXTURE：语言编译按 thcrap 的 sprite 透明度规则合成 PNG，保留翻译图中全透明的原版菜单 sprite；支持裁剪、共享纹理偏移和跨纹理边界的 sprite。
- CHECK：无零售资源的 Python 回归覆盖全透明 sprite 保留、非空 sprite 覆盖及其透明像素清除；简体与英文使用生产 renderer 检查标题菜单及音乐室。

### 2026-10-20：Practice 面板触控确认与返回

- INPUT：Practice 窗口外的单指轻触开始练习、双指轻触返回机体选择，沿用 TH10 的窗口命中与触摸归属规则；窗口内控件和弹出菜单继续由 ImGui 消费。
- CHECK：`tools/ports/th12-practice-browser.mjs` 使用真实 Wasm、共享字体和 Chromium 触控事件，覆盖单指开始、双指返回、控件点击、弹出菜单关闭与触摸取消，同时运行已有键盘、暂停和工具面板检查。

### 2026-10-20：Practice 重新开始

- RETRY：暂停、快捷重开及结果菜单重开使用本局原始练习参数，保留关卡、章节、阶段、难度和初始资源；暂停结果的布尔练习标记不覆盖参数对象。
- CHECK：9项回归覆盖四面原版练习、五面自定义章节及 Extra，在暂停确认、快捷重开和结果菜单三条路径核对重开参数。

### 2026-10-20：切换型低速跨 Miss 保持

- TOUCH：复活更换玩家实例时，切换型低速保留用户已选择的开关状态；旧拖动坐标、触点及待发 Bomb 手势仍按实例边界清理。
- CHECK：7项回归覆盖连续复活、后续关闭低速、新拖动的低速倍率、菜单和 Replay 切换、显式取消、禁用触控及其他低速模式。

### 2026-10-20：换面资源等待保留 UI

- PRESENTATION：换面等待资源期间使用上一逻辑帧的呈现快照，保持外围 HUD 和练习工具，只遮黑原版384×448游戏区域；下一关就绪后恢复正常呈现。
- CHECK：加载画面回归覆盖快照基底、等待结束释放和游戏区域遮罩边界；原计分显示检查通过。

### 2026-10-20：过关回调、HUD 连续性与录像播放

- FLOW：按原版4227dc的120帧等待与422839的30帧游戏区域淡出执行换面；Stage Clear继续运行Player16、Enemy18、Bullet21、Item22和HUD/MSG25，保留移动、弹幕、道具及消息尾部时序。
- PRESENTATION：MSG文本动画退出后以逻辑VM可见性为准；外围front0动画使用整局连续时钟，下一关游戏区域独立淡入。
- REPLAY：暂停菜单“再次播放录像”重新打开原文件及所选起始关卡；Z四倍快进、Shift慢放，紫版Ctrl/Shift帧率选项继续生效。启动器录像工作区启用THPrac回放核心，交互式面板保持关闭。
- CHECK：完整C++运行库检查六关继承、Continue、练习和旧入口；真实日文过关MSG核对消息结束、自机移动与弹幕运动。Chromium使用生产Wasm、零售ANM/STD和WebGL renderer检查Stage Clear、下一关构造及0/15/30帧淡入，外围HUD保持显示。
- REPLAY CHECK：生产Runtime从THPrac练习实局生成并保存Web录像，在工作区打开、定位到第60帧；游戏内暂停菜单重播同一录像，回到记录的起始关卡第0帧。

### 2026-10-20：全屏 Esc 与统一播放器一致

- INPUT：进入播放器全屏时立即锁定 Esc，覆盖 DATA、字体及 Runtime 初始化等待；短按保留暂停/返回输入，长按由浏览器退出全屏。加载取消和退出全屏释放键盘锁。
- CHECK：实际 BrowserLauncher 挂载检查在原生 Ready 延迟时已请求 Escape 锁，并验证取消加载后的释放。

### 2026-10-20：紫版无敌撞弹音效

- THPRAC：无敌撞弹保留原版453d90的掉残音效和6帧碰撞保护，自机保持正常状态，残机、火力、Bomb及Miss记录保持不变；回放不施加实时无敌。
- CHECK：完整C++运行库验证音效ID2、6帧保护、再次撞弹、资源与随机数状态，以及回放隔离。

### 2026-10-20：手机高级状态信息与通关排行

- UI：手机高级状态信息按完整窗口高度贴底，折叠与展开均保留5逻辑像素边距；触控复用TH15的只读面板点击／滑动分流，补发原始按下坐标。
- FLOW：不参与排行的Story及Extra通关也展示Score Ranking，保留成绩写入规则及后续Replay／结果菜单。
- CHECK：[验证入口与行为边界](../th12-mobile-information-20261020/th12-mobile-information-20261020.md)。

### 2026-10-22：第一关开场收点线

- PRESENTATION：按原版41d8ea..41d91e的HUD初始化条件创建front51及49／50子动画，使用原资源的展开、闪烁和退出时序；第一关非录像且续关计数为0时显示。
- CHECK：Stage Flow的零售ANM回归覆盖首次进入、动画退出、第二关、续关、普通录像、THPrac录像和第一关Practice。
- RENDER：生产Wasm与WebGL渲染器核对第0／65／76／200帧，收点线和两侧子动画位于原版y=144，展开完成后显示，退出后清除。

### 2026-10-22：对话动画回收与暂停保存录像

- MSG：对话对象统一持有立绘、对话框及文字动画；退出指令释放公开句柄后，退出动画仍归该对话所有。MSG 结束和下一段对话开始时回收整组动画，Ctrl 连续跳过时不会把立绘带入切关。
- REPLAY：暂停菜单的保存录像操作封存当前输入后直接进入游戏画面内的保存页，沿用暂停背景，不经过疮痍、排行榜或续关流程。
- CHECK：零售 ANM 与生产 Wasm 覆盖普通等待、Ctrl 跳过及同时间点退出／结束指令；菜单回归覆盖保存分流和既有录像重播／加速行为。
