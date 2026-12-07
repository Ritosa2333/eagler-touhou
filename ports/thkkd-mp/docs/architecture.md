# 多人架构

海恵堂多人核心通过 `IndexedGameMemory.hpp` 与 `WebMemory.hpp` 把 C++ 游戏核心连接到菜单、关卡、原生直接渲染、多席位输入和文件服务。多人目录继承单机 r9 并持续同步核心与平台修复：基本算术与开方由 `BinaryFloat.hpp`、`BinaryFloat32.hpp`、`FiniteDivide.hpp` 与 `FiniteSqrt.hpp` 以整数实现原 24/53/64 位精度与最近偶数舍入，常规 `sin/cos` 沿用 CRT SSE2 查表路径，FPATAN 与大角度 FSIN/FCOS 使用 `OriginalFpu.hpp` 的软件 x87 内核，编译固定关闭 fast-math 与 FMA 融合。游戏逻辑保持 60 Hz，`src/platform/web` 中的 `NativeDisplayRuntime.hpp`、`NativeHotRender.hpp`、`RenderQueue.hpp` 与原生显示数据直接读取逻辑状态，驱动 WebGL2 实例化绘制与高刷新率实体线性插值。

`src/multiplayer/CooperativeState.hpp` 定义会话参数、席位对象与团队资源。个人对象包含玩家、子机、射击、Bomb 和合作手势计数；团队对象保存氧槽、氢槽、得分与擦弹。原生拾取函数按收取者计算角色奖励，队伍统一结算阈值和个人上限。

当前帧宿主仍由 `CombinedGameHost`、`GameplayHostContext` 和 `GameplayFrame` 连接。多席位更新接线的分界是玩家更新、命中与碰撞、拾取归属以及多人绘制；关卡时间轴、敌机和弹幕调度保留单次调用，输入通过 `DirectInput.hpp` 写入各席位输入槽。网络层在此分界之外提供整帧输入，确认帧提交负责音频、文件、录像与旁观。

资源沿用 `thkkd` 的安装代数和 `/thkkd.data`，多人用户数据使用 `/savesthkkd-multiplayer`。开发和验收入口见 [DEVELOPMENT.md](DEVELOPMENT.md)。
