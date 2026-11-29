# 东方鸟王国 1.10a Web 适配检查

《東方鳥王国 ～ Assassination Dictatorship.》的单机标识为 `thad`，联机标识为 `thadmp`。两种模式都通过启动器导入本地资源包。[构建与启动](README.md) · [源码来源](../../../docs/migration/thad-ph3-modern.md) · [共用检查方法](../../../docs/adaptation/README.md)

## 源码、启动与资源

| 编号 | 检查项 | 普通版 | 记录 |
| --- | --- | --- | --- |
| BUILD-03、BUILD-04 | 运行时构建与文件校验 | 已验证 | 从固定 ph3-modern 归档构建 Wasm，并核对启动器实际提供的七个运行时文件。[构建记录](../../../archive/thad-web-review-20261129/README.md#构建与资源) |
| BUILD-05、RUNTIME-02 | 从启动器导入、启动、进关 | 已验证 | 通过文件选择器导入 1.10a 资源包，进入原作标题和 Normal 第一关。[浏览器验收](../../../archive/thad-web-review-20261129/README.md#启动画面与声音) |
| PACKAGE-01、PACKAGE-02 | 本地包存储与挂载 | 已验证 | 资源包的文件哈希、DATA 布局和启动器清单相符，刷新页面后可以再次启动。[构建记录](../../../archive/thad-web-review-20261129/README.md#构建与资源) |
| THAD-COVER | 启动器封面 | 已验证 | 作品列表和详情页加载同一张 640 × 640 WebP。[存档与封面](../../../archive/thad-web-review-20261129/README.md#存档与封面) |

## 输入、画面与声音

| 编号 | 检查项 | 普通版 | 记录 |
| --- | --- | --- | --- |
| INPUT-01 | 键盘逻辑输入 | 已验证 | 方向键移动，Z 确认及射击，Esc 暂停，X 恢复。[浏览器验收](../../../archive/thad-web-review-20261129/README.md#启动画面与声音) |
| INPUT-03、INPUT-04 | 默认手柄与启动器映射 | 已验证 | 浏览器模拟 Gamepad API，覆盖默认与自定义映射、方向键与左摇杆、射击、低速、炸弹和暂停。[输入与高刷](../../../archive/thad-web-review-20261129/README.md#输入与高刷) |
| TOUCH-01 | 限速滑动移动 | 已验证 | Chrome 触屏事件下，同距拖动的横向与纵向位移一致，斜向位移双轴对称。[输入与高刷](../../../archive/thad-web-review-20261129/README.md#输入与高刷) |
| THAD-TOUCH-ESC | 触控 Esc | 已验证 | 难度菜单执行返回，关卡中暂停和恢复。[输入与高刷](../../../archive/thad-web-review-20261129/README.md#输入与高刷) |
| THAD-PIXELS | 原生分辨率与最近邻放大 | 已验证 | 1280 × 960 原生绘制，等大及全屏放大时逐像素比对通过。[浏览器验收](../../../archive/thad-web-review-20261129/README.md#启动画面与声音) |
| DISPLAY-01、DISPLAY-02、DISPLAY-04、DISPLAY-08 | 60 Hz 逻辑、高刷插值和锁 60 | 已验证 | 模拟 120／144 Hz 与 Chrome 原生高刷回调各自测量实际出画。Wasm 逻辑维持约 60 Hz，游戏内 FPS 显示呈现率。[输入与高刷](../../../archive/thad-web-review-20261129/README.md#输入与高刷) |
| AUDIO-01、AUDIO-03、AUDIO-07 | OGG、音效和暂停恢复 | 已验证 | 校验标题曲、一面 BGM、菜单与射击音效、暂停静音，以及被击败后再挑战和返回标题的曲目切换。[浏览器验收](../../../archive/thad-web-review-20261129/README.md#启动画面与声音) |

## 存档、录像与原作内容

| 编号 | 检查项 | 普通版 | 记录 |
| --- | --- | --- | --- |
| SAVE-01、SAVE-03、SAVE-04 | 存储根和退出持久化 | 已验证 | 使用 `/savethad`，游玩写入 `scoremg5.dat`，退出和刷新后可读取。[存档与封面](../../../archive/thad-web-review-20261129/README.md#存档与封面) |
| THAD-PROGRESS | 详情页的通关进度 | 已验证 | 使用 1.10a Windows 存档核对读取，再用测试记录核对六种机体和五档难度的状态。[存档与封面](../../../archive/thad-web-review-20261129/README.md#存档与封面) |
| THAD-REPLAY | 游戏内录像保存、重开及回放 | 已验证 | 从原作菜单命名、保存并在刷新后回放。另用主线与 Extra 的 Web 录像验证进入正确关卡。[录像和原作内容](../../../archive/thad-web-review-20261129/README.md#录像与原作内容) |
| REPLAY-01 | Windows 原版录像导入对照 | 待验证 | 当前记录覆盖 Web 保存与回放。[录像和原作内容](../../../archive/thad-web-review-20261129/README.md#录像与原作内容) |
| REPLAY-07 | 高刷模式下回放 | 已验证 | 开启高刷后保存并回放，两种刷新设置下核对 Extra 固定录像的采样帧。[输入与高刷](../../../archive/thad-web-review-20261129/README.md#输入与高刷) |
| THAD-STORY、THAD-PRACTICE | 主线、Extra 和原作练习入口 | 已验证 | 测试构建走完主线六关及 Extra 并保存录像。普通构建从原作 Practice 菜单进入 Lunatic 一面练习。[录像和原作内容](../../../archive/thad-web-review-20261129/README.md#录像与原作内容) |
| LANG-01 | 内置日语原文 | 已验证 | 标题及原作菜单使用 1.10a 日语资源。[构建与启动](README.md) |
| MIDI、LANG-02 至 LANG-06、PRACTICE-01 至 PRACTICE-08 | 可选功能 | 不适用 | 单机版使用 OGG、内置日语和原作练习。[产品目录](../../../common/contracts/product-catalog.mjs) |

## 多人联机

| 检查项 | 验收范围 |
| --- | --- |
| MP-01、MP-02、MP-03 · 构建、房间设置与开局 | 从作者启动器导入 1.10a，创建双人 Normal 和三人 Extra，核对标题音乐、六种机体的席位选择与开局状态。 |
| MP-04、MP-05 · 联机输入 | 浏览器验证按席位移动和射击、同步暂停及重开。对 RTC 输入施加延迟，核对回滚修正和各端的确认状态。 |
| MP-06、MP-07 · 旁观 | 满员时中途加入，读取已确认的对局输入，暂停旁观、追上直播并跟随玩家重开。 |
| 残机、炸弹与火力 | 检查按席位转赠、炸弹互斥及队友保护。挑战模式下核对死亡计数、七枚小火力掉落、重生与重开清零。 |
| 联机录像 | 在双人 Normal 中经原作界面命名并保存，核对录像读取、双人状态和播放结束后返回列表。 |

[复测命令](README.md#多人浏览器验收) · [联机检查方法](../../../docs/adaptation/multiplayer.md)

## 单机运行验收记录

验收记录包含构建哈希、环境、操作和观察结果。触控与手柄的浏览器测试使用模拟输入，实机设备验收另行记录。[2026-11-29 提交验收](../../../archive/thad-web-review-20261129/README.md)
