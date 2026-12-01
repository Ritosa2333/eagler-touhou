# 多人架构

海恵堂核心通过原地址映射把已恢复的 C++ 对象连接到菜单、关卡、渲染和文件服务。多人目录继承 r9，数学继续采用 24 位有效数，游戏逻辑保持 60 Hz，高刷显示读取逻辑快照。

`src/multiplayer/CooperativeState.hpp` 定义会话参数、席位对象与团队资源。个人对象包含玩家、子机、射击、Bomb 和合作手势计数；团队对象保存氧槽、氢槽、得分与擦弹。原生拾取函数按收取者计算角色奖励，队伍统一结算阈值和个人上限。

当前帧宿主仍由 `CombinedGameHost`、`GameplayHostContext` 和 `GameplayFrame` 连接。多席位更新接线的分界是玩家更新、命中与碰撞、拾取归属以及多人绘制；关卡时间轴、敌机和弹幕调度保留单次调用。网络层在此分界之外提供整帧输入，确认帧提交负责音频、文件、录像与旁观。

资源沿用 `thkkd` 的安装代数和 `/thkkd.data`，多人用户数据使用 `/savesthkkd-multiplayer`。开发和验收入口见 [DEVELOPMENT.md](DEVELOPMENT.md)。
