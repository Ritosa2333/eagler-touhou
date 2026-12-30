# th12-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th12-mp/ADAPTATION.md)中的构建范围、操作和结果。

Boss 位移动画执行原版 ECL262／276 的启停规则，依横向位移选择左右移动与停下过渡，保留原 VM 的局部位置和素材库。27 组原版指令边界对照覆盖换向与 ±0.03 像素阈值；原生回归入口为 `th12_enemy_movement_animation`。

SDL 启动画面显示原作社团署名和淡入淡出动画。浏览器入口在构建日期可用时生成日期图层，交给 GLES 绘制。普通关卡加载使用原作画面。

手柄左摇杆的本作输入默认使用每轴 50% 的方形死区，普通版与多人版、SDL 原生入口与旧网页入口保持一致。边界、斜向、十字键和启动器映射所有权由 `tests/sdl-gamepad.test.mjs` 检查；主站输入继续采用启动器的手柄配置。

# TH12 多人适配

[开发入口](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th12-mp/README.md) · [普通版](th12.md)

源码目录：`ports/th12-mp`。产品：`th12mp`。构建模式：`multiplayer`。多人模式通过独立源码与执行身份接入共用启动器及 Relay。

## 状态所有者

| 内容 | 实现 |
| --- | --- |
| 各席资源、射击、Bomb 与伤害 | 永久 Pilot 与显式 Scope，动画回调保持席位归属 |
| UFO 槽与奖励 | 共用 UFO 管理器，死亡保留槽位，碎片奖励分发到各席 |
| P／残机互赠、幽灵及伤害缩放 | `eagler/gameplay/CooperativeRules.hpp` 与 TH10／TH11 规则 |
| 输入延迟及回滚 | 共用 Netplay Core／SessionChannel／Adonis，原生世界快照 |
| 观战 | 共用阶段协议，TH12 阶段初始化、RNG 与全席资源重建 |
| Replay | 已确认输入存档、构建身份校验、原生重放与进度定位 |
| 房间预加载 | 动态标题、禁止 Demo、Start 复用资源与 WASM |
| 暂停及结束菜单 | 原版确认、排名、姓名与 25 槽 Replay 界面 |

## 自动验证

原生测试使用 C++ 核心；资源测试使用本地合法提取的 `ports/th12/site/assets`。浏览器测试使用正式 WASM、启动器 RPC 与真实本地 WebSocket Relay，配置 25 ms 有序传输延迟。

```sh
cmake -S ports/th12-mp -B ports/th12-mp/artifacts/native-multiplayer
cmake --build ports/th12-mp/artifacts/native-multiplayer --config Release
ctest --test-dir ports/th12-mp/artifacts/native-multiplayer -C Release --output-on-failure
node --test ports/th12-mp/tests/multiplayer-menus.test.mjs
node ports/th12-mp/scripts/check-multiplayer-browser.mjs
```

原生用例验证共享 UFO、自动分 P、P 档位互赠、救援、伤害余数、回滚 RNG、触控及录像校验。资源用例覆盖 Normal／Extra、六种机体、2／3 席、实际弹幕及 Bomb、世界和动画回滚、六面跨关继承。

浏览器用例覆盖双人 0f、三人 3f、直接回滚、自动实测；核对输入帧对应的世界状态、已确认暂停、预加载复用、晚加入旁观、时间轴回看、原版 Replay 槽位与录像重建。报告输出至忽略目录 `artifacts/multiplayer-browser/result.json`。

## 历史维护

普通版来源、多人派生连接点与完整子树登记保存在 `docs/migration/`；目录投影和同步沿 `docs/adaptation/port-sync.md` 维护。修改普通版时，按该作品基线处理多人版的对应修改。

## SDL3 共用应用

[多人版开发指南](https://github.com/Ritosa2333/eagler-touhou/blob/e7d6cccfecd37ae332c7a7571edce54feb0b2ba5/ports/th12-mp/docs/DEVELOPMENT.md)说明 SDL 宿主、联机和录像的分工。

## SDL 入口审核记录

[2026-10-30 验证记录](../th12-sdl-review-20261030/README.md)登记本轮正式 Runtime 身份、音频采集和网络场景。

| 编号 | 本轮操作与结果 |
| --- | --- |
| RUNTIME-01、RUNTIME-02、RUNTIME-04、MP-15 | 双人延迟与回滚场景分别连续三次退出旁观并重进，核对同一 Module、标题呈现及启动编号。 |
| MP-03、MP-04、MP-10 | 双人／三人、延迟／回滚及自动时序检查通过；队友持射时可操作暂停确认，R 与菜单重开建立新局及旁观身份。 |
| MP-06、MP-07、MP-08 | 独立观众加入、回跳、暂停、恢复接收和上传受阻恢复通过；三人挑战的旁观流失败与玩家演算隔离。 |
| MP-09、MP-11 | 普通局自然结束后保留观众暂停位置，播完尾帧再进入原生选槽署名流程，保存录像经原生解码器复验。 |
| MP-12、AUDIO | RTC 与显式 Relay 回退场景通过；实际 OGG 的旁观播放有 PCM，暂停与定位静音。 |

RUNTIME-04、INPUT-06、TOUCH-16 与 AUDIO-05 的页面隐藏清理、损坏音乐提示和替换恢复见[SDL 输入与音乐错误验证](../th12-sdl-invariants-20261030/README.md)。

TOUCH-09、AUDIO-07 的组件与接线结果见[全作核对记录](../shared-input-audio-20261030/README.md)。按作品、模式读取检查范围及实际 Runtime 结果。
