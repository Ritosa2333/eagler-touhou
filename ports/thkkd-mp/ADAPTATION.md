# thkkd MP 适配检查

[开发入口](README.md) · [检查方法](../../docs/adaptation/README.md) · [全部作品](../README.md)

源码目录：`ports/thkkd-mp`。构建模式：`multiplayer`。

实现情况与实际验收分别记录。源码接口和模块检查通过后记为“已实现”；完成对应操作并附执行记录后记为“已验证”。

状态：`待核对`、`进行中`、`待验证`、`已实现`、`已验证`、`检查失败`、`不适用`。

[自动检查结果与源码身份](../../docs/adaptation/status.json) · `npm run ports:check -- --game=thkkd --variant=both`

多人专项包含同世界九机体、合作资源与定向赠送、完整快照、确认副作用、真实 WebRTC／显式 WebSocket 通道、实测纯延迟及十二帧回滚。多人 Replay、旁观时间轴、断线返回与同房间再次开局已接入；四组自然通关、正式长录像重播和正式页面验收见[旁观与自然通关记录](../../archive/thkkd-multiplayer-playability-20261127/README.md)。触控坐标、当前完整录像重播、跨关卡长局旁观和包内 Relay 已完成[交付验收](../../archive/thkkd-multiplayer-delivery-20261127/README.md)。高刷记录区分后台模拟与实体设备体验。

mp-r2 的精简转码、原版风格 HUD、独立库存与 Power、差异化 AI 和重新录制的四组通关，见[本轮验收](../../archive/thkkd-multiplayer-refinement-20261127/README.md)。未改动的核心与协议按 WASM 和源码身份复用，上述历史记录保留各轮实际范围。

## 源码与构建

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| BUILD-01 | [源码目录与普通版／MP归属](../../docs/adaptation/build.md#build-01) | 已验证 | multiplayer：[source-inputs](../../docs/adaptation/status.json) |
| BUILD-02 | [工具链与外部依赖](../../docs/adaptation/build.md#build-02) | 已验证 | multiplayer：游戏使用 Emscripten 6.0.9；专用视频内核及 LGPL／libvpx 许可证见[构建说明](../../launcher/third_party/thkkd-video/README.md)与[本轮验收](../../archive/thkkd-multiplayer-refinement-20261127/validation.json)。 |
| BUILD-03 | [对应模式独立构建](../../docs/adaptation/build.md#build-03) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| BUILD-04 | [Runtime 文件与来源记录](../../docs/adaptation/build.md#build-04) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| BUILD-05 | [前端搭配单个游戏运行](../../docs/adaptation/build.md#build-05) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| BUILD-06 | [源码与素材来源](../../docs/adaptation/build.md#build-06) | 待验证 | multiplayer：单机与多人开发交付快照、`FILE-SHA256.json` 及目录合并历史已登记，见[单机来源快照](../../docs/migration/thkkd-eagler-20261206.json)、[多人来源快照](../../docs/migration/thkkdmp-eagler-20261206.json)、[FILE-SHA256](../../archive/thkkdmp-development-20261206/FILE-SHA256.json)与[来源与同步](../../docs/migration/thkkd-multiplayer-local.md)；前序纪录见[交付检查](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |

## 启动与资源

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| RUNTIME-01 | [协议身份与会话代次](../../docs/adaptation/runtime.md#runtime-01) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| RUNTIME-02 | [就绪、配置、启动、首帧](../../docs/adaptation/runtime.md#runtime-02) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| RUNTIME-03 | [命令响应与错误信息](../../docs/adaptation/runtime.md#runtime-03) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| RUNTIME-04 | [后台、恢复与退出清理](../../docs/adaptation/runtime.md#runtime-04) | 待核对 | multiplayer：按本项步骤执行，结果写入验证记录 |
| RUNTIME-05 | [Runtime 与资源管理分工](../../docs/adaptation/runtime.md#runtime-05) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| RUNTIME-06 | [重开与常显判定点](../../docs/adaptation/runtime.md#runtime-06) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| PACKAGE-01 | [共用游戏包存储](../../docs/adaptation/runtime.md#package-01) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| PACKAGE-02 | [DATA 身份与挂载目标](../../docs/adaptation/runtime.md#package-02) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| PACKAGE-03 | [完整更新后切换版本](../../docs/adaptation/runtime.md#package-03) | 已实现 | multiplayer：[package-store](../../docs/adaptation/status.json) |
| PACKAGE-04 | [本地导入与在线安装一致](../../docs/adaptation/runtime.md#package-04) | 不适用 | multiplayer：本作只提供本地资源导入 |
| PACKAGE-05 | [已安装游戏离线启动](../../docs/adaptation/runtime.md#package-05) | 待核对 | multiplayer：按本项步骤执行，结果写入验证记录 |
| PACKAGE-06 | [统一安装和更新入口](../../docs/adaptation/runtime.md#package-06) | 已实现 | multiplayer：[package-store](../../docs/adaptation/status.json) |

## 键盘、手柄与触控

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| INPUT-01 | [键盘逻辑输入](../../docs/adaptation/input.md#input-01) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| INPUT-02 | [启动器键盘改键](../../docs/adaptation/input.md#input-02) | 已实现 | multiplayer：[launcher-input-owners](../../docs/adaptation/status.json) |
| INPUT-03 | [启动器手柄映射](../../docs/adaptation/input.md#input-03) | 已实现 | multiplayer：[launcher-input-owners](../../docs/adaptation/status.json) |
| INPUT-04 | [手柄方向与按钮](../../docs/adaptation/input.md#input-04) | 已实现 | multiplayer：[native-gamepad](../../docs/adaptation/status.json) |
| INPUT-05 | [多种输入独立持有](../../docs/adaptation/input.md#input-05) | 已实现 | multiplayer：[launcher-input-owners](../../docs/adaptation/status.json) |
| INPUT-06 | [失焦与断开释放](../../docs/adaptation/input.md#input-06) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| INPUT-07 | [原作菜单与对话输入](../../docs/adaptation/input.md#input-07) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| TOUCH-01 | [限速滑动移动](../../docs/adaptation/input.md#touch-01) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-02 | [无限速滑动移动](../../docs/adaptation/input.md#touch-02) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-03 | [方向式虚拟摇杆](../../docs/adaptation/input.md#touch-03) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-04 | [自由方向虚拟摇杆](../../docs/adaptation/input.md#touch-04) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-05 | [按住低速](../../docs/adaptation/input.md#touch-05) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-06 | [切换低速](../../docs/adaptation/input.md#touch-06) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-07 | [双指低速](../../docs/adaptation/input.md#touch-07) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-08 | [射击、Bomb 与暂停](../../docs/adaptation/input.md#touch-08) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-09 | [暂时禁移与触点连续性](../../docs/adaptation/input.md#touch-09) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-10 | [无限速移动落率记录](../../docs/adaptation/input.md#touch-10) | 待验证 | multiplayer：多人录像的frame-v1输入逐帧保存无限速标志 |
| TOUCH-11 | [双击 Bomb](../../docs/adaptation/input.md#touch-11) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-12 | [菜单与对话手势](../../docs/adaptation/input.md#touch-12) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-13 | [确认键的新按下边沿](../../docs/adaptation/input.md#touch-13) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-14 | [100–300% 灵敏度](../../docs/adaptation/input.md#touch-14) | 已实现 | multiplayer：[touch-sensitivity](../../docs/adaptation/status.json) |
| TOUCH-15 | [触控与其他输入隔离](../../docs/adaptation/input.md#touch-15) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-16 | [触控取消与生命周期](../../docs/adaptation/input.md#touch-16) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| TOUCH-17 | [共用布局编辑器](../../docs/adaptation/input.md#touch-17) | 已实现 | multiplayer：[shared-touch-controls](../../docs/adaptation/status.json) |
| TOUCH-18 | [共用重开按钮](../../docs/adaptation/input.md#touch-18) | 已实现 | multiplayer：[shared-touch-controls](../../docs/adaptation/status.json) |
| TOUCH-19 | [共用双指放大镜](../../docs/adaptation/input.md#touch-19) | 已实现 | multiplayer：[shared-touch-controls](../../docs/adaptation/status.json) |

## 画面与声音

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| DISPLAY-01 | [固定逻辑步进](../../docs/adaptation/presentation.md#display-01) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| DISPLAY-02 | [跟随显示器刷新率](../../docs/adaptation/presentation.md#display-02) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) （模拟60～360Hz） |
| DISPLAY-03 | [额外绘制无逻辑副作用](../../docs/adaptation/presentation.md#display-03) | 已验证 | multiplayer：独立库存 HUD 四组与 24 组高刷额外呈现只读，见[mp-r2记录](../../archive/thkkd-multiplayer-refinement-20261127/validation.json)。 |
| DISPLAY-04 | [连续视觉字段插值](../../docs/adaptation/presentation.md#display-04) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| DISPLAY-05 | [出生、销毁和瞬移](../../docs/adaptation/presentation.md#display-05) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| DISPLAY-06 | [暂停画面的表现](../../docs/adaptation/presentation.md#display-06) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| DISPLAY-07 | [实际呈现后报告首帧](../../docs/adaptation/presentation.md#display-07) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| DISPLAY-08 | [限制到 60 Hz](../../docs/adaptation/presentation.md#display-08) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-01 | [原版 MP3 音乐](../../docs/adaptation/presentation.md#audio-01) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-02 | [无 BGM 模式](../../docs/adaptation/presentation.md#audio-02) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-03 | [切曲、渐变、暂停、停止](../../docs/adaptation/presentation.md#audio-03) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-04 | [返回前台后恢复声音](../../docs/adaptation/presentation.md#audio-04) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-05 | [音乐资源错误信息](../../docs/adaptation/presentation.md#audio-05) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-06 | [高刷新与音频事件分开](../../docs/adaptation/presentation.md#audio-06) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| AUDIO-07 | [音效即时输出](../../docs/adaptation/presentation.md#audio-07) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) 确认帧提交音效。 |
| MIDI-01 | [声明 MIDI 选项](../../docs/adaptation/presentation.md#midi-01) | 不适用 | multiplayer：本作使用原版 MP3 音乐 |
| MIDI-02 | [可听到的 MIDI 输出](../../docs/adaptation/presentation.md#midi-02) | 不适用 | multiplayer：本作使用原版 MP3 音乐 |
| MIDI-03 | [MIDI 生命周期](../../docs/adaptation/presentation.md#midi-03) | 不适用 | multiplayer：本作使用原版 MP3 音乐 |
| MIDI-04 | [MIDI 与 OGG 分开](../../docs/adaptation/presentation.md#midi-04) | 不适用 | multiplayer：本作使用原版 MP3 音乐 |

## 存档与 Replay

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| REPLAY-01 | [导入原版 Replay](../../docs/adaptation/storage.md#replay-01) | 已验证 | multiplayer：本作多人基本格式.thkkdmpr已实测原字节导入导出，单人原版rpy由普通版维护；[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-02 | [按原版格式导出可表达输入](../../docs/adaptation/storage.md#replay-02) | 已验证 | multiplayer：本作多人基本格式.thkkdmpr已实测原字节导入导出，单人原版rpy由普通版维护；[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-03 | [记录实际生效输入](../../docs/adaptation/storage.md#replay-03) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-04 | [扩展格式与版本](../../docs/adaptation/storage.md#replay-04) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-05 | [Replay 文件管理](../../docs/adaptation/storage.md#replay-05) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-06 | [回放与实时输入隔离](../../docs/adaptation/storage.md#replay-06) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| REPLAY-07 | [回放独立于显示刷新率](../../docs/adaptation/storage.md#replay-07) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| SAVE-01 | [已声明的存储根](../../docs/adaptation/storage.md#save-01) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| SAVE-02 | [用户文件允许范围](../../docs/adaptation/storage.md#save-02) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| SAVE-03 | [明确持久化时机](../../docs/adaptation/storage.md#save-03) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| SAVE-04 | [退出重开后数据保留](../../docs/adaptation/storage.md#save-04) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| SAVE-05 | [离线读取已有数据](../../docs/adaptation/storage.md#save-05) | 待核对 | multiplayer：按本项步骤执行，结果写入验证记录 |
| SAVE-06 | [游戏包与用户数据分开](../../docs/adaptation/storage.md#save-06) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |

## 语言与练习

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| PRACTICE-01 | [发布包中的练习能力](../../docs/adaptation/localization.md#practice-01) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-02 | [开局前启用与语言](../../docs/adaptation/localization.md#practice-02) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-03 | [游戏内练习状态](../../docs/adaptation/localization.md#practice-03) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-04 | [关卡与资源参数](../../docs/adaptation/localization.md#practice-04) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-05 | [练习 Replay 元数据](../../docs/adaptation/localization.md#practice-05) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-06 | [触控功能键与指针](../../docs/adaptation/localization.md#practice-06) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-07 | [练习语言跟随设置](../../docs/adaptation/localization.md#practice-07) | 不适用 | multiplayer：该构建未提供 thprac |
| PRACTICE-08 | [练习界面的可用功能](../../docs/adaptation/localization.md#practice-08) | 不适用 | multiplayer：该构建未提供 thprac |
| LANG-01 | [内置中文资源](../../docs/adaptation/localization.md#lang-01) | 待验证 | multiplayer：复用已验证适配模块；本轮42项单元与当前专项见[交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| LANG-02 | [语言包身份与发布清单](../../docs/adaptation/localization.md#lang-02) | 不适用 | multiplayer：本作使用内置原文 |
| LANG-03 | [开局前挂载翻译与字体](../../docs/adaptation/localization.md#lang-03) | 不适用 | multiplayer：本作使用内置原文 |
| LANG-04 | [语言包失败时回到原文](../../docs/adaptation/localization.md#lang-04) | 不适用 | multiplayer：本作使用内置原文 |
| LANG-05 | [字体字符覆盖](../../docs/adaptation/localization.md#lang-05) | 待核对 | multiplayer：按本项步骤执行，结果写入验证记录 |
| LANG-06 | [缺译资源使用原文](../../docs/adaptation/localization.md#lang-06) | 不适用 | multiplayer：本作使用内置原文 |

## 多人接入与规则

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| MP-RULE-01 | [死亡、幽灵与救援](../../docs/adaptation/multiplayer.md#mp-rule-01) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| MP-RULE-02 | [个人资源与团队资源](../../docs/adaptation/multiplayer.md#mp-rule-02) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| MP-RULE-03 | [给予资源与反馈](../../docs/adaptation/multiplayer.md#mp-rule-03) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| MP-RULE-04 | [对话、结算与全灭](../../docs/adaptation/multiplayer.md#mp-rule-04) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| MP-RULE-05 | [自机可见性与多人HUD](../../docs/adaptation/multiplayer.md#mp-rule-05) | 已验证 | multiplayer：[当前交付记录](../../archive/thkkd-multiplayer-delivery-20261127/validation.json) |
| MP-01 | [独立 MP 产品变体](../../docs/adaptation/multiplayer.md#mp-01) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-02 | [房间人数、难度与机体](../../docs/adaptation/multiplayer.md#mp-02) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-03 | [所有席位准备并同步开局](../../docs/adaptation/multiplayer.md#mp-03) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-04 | [确定性输入与状态检查](../../docs/adaptation/multiplayer.md#mp-04) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-05 | [各席位输入归属](../../docs/adaptation/multiplayer.md#mp-05) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-06 | [旁观加入与输入隔离](../../docs/adaptation/multiplayer.md#mp-06) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-07 | [旁观只读取连续已确认历史](../../docs/adaptation/multiplayer.md#mp-07) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-08 | [慢旁观者与玩家隔离](../../docs/adaptation/multiplayer.md#mp-08) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-09 | [旁观尾帧与结束时机](../../docs/adaptation/multiplayer.md#mp-09) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-10 | [联机暂停与重开](../../docs/adaptation/multiplayer.md#mp-10) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-11 | [多人 Replay](../../docs/adaptation/multiplayer.md#mp-11) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-12 | [WebRTC 与 Relay 路径](../../docs/adaptation/multiplayer.md#mp-12) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-13 | [本地玩家可见性](../../docs/adaptation/multiplayer.md#mp-13) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-14 | [联机与回滚诊断](../../docs/adaptation/multiplayer.md#mp-14) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |
| MP-15 | [游戏结束返回房间](../../docs/adaptation/multiplayer.md#mp-15) | 已验证 | multiplayer：[旁观与自然通关验收](../../archive/thkkd-multiplayer-playability-20261127/validation.json) |

## 验证与交付

| 编号 | 检查项 | multiplayer | 记录 |
| --- | --- | --- | --- |
| VERIFY-01 | [全部内置 Demo 对照](../../docs/adaptation/validation.md#verify-01) | 不适用 | multiplayer：本作没有内置 Demo |
| VERIFY-02 | [长 Replay 样本](../../docs/adaptation/validation.md#verify-02) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-03 | [原版基准与内容哈希](../../docs/adaptation/validation.md#verify-03) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-04 | [读取固定基准](../../docs/adaptation/validation.md#verify-04) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-05 | [单独维护原版基准](../../docs/adaptation/validation.md#verify-05) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-06 | [逐逻辑帧比较](../../docs/adaptation/validation.md#verify-06) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-07 | [诊断构建与正常构建](../../docs/adaptation/validation.md#verify-07) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |
| VERIFY-08 | [本作状态映射与结束条件](../../docs/adaptation/validation.md#verify-08) | 不适用 | multiplayer：MP 使用多人 Replay 自一致性检查 |

<!-- manual-verification -->

## 运行验收记录

[本轮多人核心记录](../../archive/thkkd-multiplayer-core-20261127/README.md)覆盖独立构建、322 条合作模块断言、两／三人九机体 18 组真实帧及绘制身份检查、三人 1800 帧实际战斗，以及六份单机长录像完整播放。多人 HUD、本机标记与队友透明度已完成本轮画面检查。

完整规则边界、阶段与重开、定向资源交付、网络时序、状态回滚、多人 Replay、旁观和四组 AI 自然通关继续按 T15～T19 验收。多人 Replay 当前使用联机版本 `0.10`，文件不再保存构建号，播放只接受相同版本；版本只在游戏逻辑、机制或数值变化时递增，并同步更新启动器录像测试。T19 当前使用双／三人 Lunatic 六面与 EX 四组，记录见[联机热路径与 T19 验收](../../archive/thkkd-multiplayer-performance-20261128/README.md)。规则和入口见[联机规则](docs/MULTIPLAYER_RULES.md)与[开发指南](docs/DEVELOPMENT.md)。
