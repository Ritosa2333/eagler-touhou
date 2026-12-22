# TH03 原生联机回滚

联机战斗使用 th98port 固定版本 `0139181441e9eb895a311da66aa08463ba98ac54` 的 `MainProcessRollbackSnapshot` 捕获游戏逻辑和画面状态，并保存对战驱动及本项目触控、判定点、低速状态。网络收包、输入历史与音频设备不回退；音频命令在逻辑帧确认后依次提交。已确认帧每 120 帧检查画面及上游 `canonical_state().state_hash`；该 hash 不是完整的规范 SHA-256 摘要。

战斗最多预测 16 帧；选人、暂停及不可逆的场景切换等待真实输入。直连与 TURN 的实时输入包同时携带最新输入、蓄力样本和最早未确认的数据，避免单个缺包阻塞后续确认。预测窗口满时暂停发送新帧，本地继续记录键盘、手柄和触控摇杆最近三次方向按下，恢复推进时每帧取一次。长按不会堆积，斜向组合仍算一次输入。回滚补算不在已显示的战斗帧上重绘，下一帧使用修正后的状态。

联机战斗的 X（Bomb / Hyper）与方向输入同帧处理。回滚模式在补算前优先发送首次按下。Warning 和额外等待帧不读取战斗操作时，每侧保留一次 X，下一次读取操作时交给原版判定。回滚快照记录待处理的 X，观战和录像使用实际执行帧。

预测致死时恢复碰撞前的快照，待双方输入和所需蓄力样本确认后再判定。只有确认致死才会显示击败动画和清场。

双人房间非致死受击后，前 32 帧处理击退，前 64 帧锁定移动，第 65 帧恢复方向控制，无敌持续 110 帧。新观战流和 `.th03r` 录像写入 `shortKnockback: false`。仅明确标记 `shortKnockback: true` 的旧录像和观战流在第 5 帧恢复方向控制。

本地测试：原生快照恢复后以同一输入重演，逐帧逻辑 hash 和画面一致；单向三帧延迟双实例触发约 100 次恢复，两端共同确认的帧和音频一致。双浏览器覆盖选人、触控、延迟回滚、暂停、本局认输和最终结算。测试没有覆盖真实公网、所有角色与高负载场景。

## Native multiplayer Replay and spectators

The host publishes a native V14 opening checkpoint and confirmed inputs for
each battle through the PC-98 relay. Viewers rebuild from that match's opening;
round markers come from confirmed native round IDs. The live selector and stage
intro use a separate snapshot channel. They can be watched live without adding
any selection frames to seekable history or saved replays.

After the native versus result is dismissed and the core finalizes a V14 Replay,
each player saves a `.th03r` file in the multiplayer save namespace. This is a
gzip-compressed, SHA-256 checked container holding the native V14 document and
the confirmed input history for this match only, including touch, focus and
pause actions. The Replay workspace restores the opening from the V14 document
and supports pause, seek and the same speed choices as TH09. Older TH03R files
continue to use their original input history and startup path.
Single-player recordings retain the initial configuration and score files and
capture each applied input, focus flag and touch movement from startup, so they
can be reconstructed without overwriting the viewer's own save files. A saved
native replay is produced once the upstream core finalizes a run. During seek and
non-1x playback audio is muted. Replay and spectator simulation require the same
native build and game content as the recorded match.

TH03 focus uses Space by default; Shift remains the charge input. In solo play
`th03FocusEnabled` gates the half-speed movement assist. In multiplayer the
room rule gates it for both players. `focusHitboxEnabled` and `alwaysHitbox`
are local presentation settings and never change simulated inputs or collision.
The marker is centered at the native player position and is drawn after the
native frame, so it is not included in rollback state checks.
