# th13-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th13-mp/ADAPTATION.md)中的构建范围、操作和结果。

## 多人里程碑状态（2026-11-10 主代理 Review）

| 里程碑 | 状态 | 验证入口 |
| --- | --- | --- |
| M1 模拟/呈现/副作用拆分 | 已验证 | `node ../../tests/th13/multiplayer/native-runner.mjs --through M1 --scope current --report <path>`；browser `m1.*` |
| M2 一套世界多席 | 已验证 | `--through M2`（含单席 SP 等价 case） |
| M3 目标/碰撞/共享资源 | 已验证 | `--through M3`（8 case） |
| M4 全队灵界（RULES v2） | 已验证 | `--through M4`（8 case，含 R-T9 代数守卫负控） |
| M5 表现/幽灵/团队生命周期 | 已验证 | 原有 6 case；追加 Bomb 完整保护窗口、逐席 HUD 和灵梦灵界弹路径，原生回归与正负控见下方功能基线记录 |
| M6 结构化快照 | 已验证（有登记缺口） | `--through M6`；缺口见下 |
| M7 确认输入联机 | 已验证 | browser `m7.*`（RTC/relay 路径断言 + 3 席真实会话） |
| M8 12 帧回滚 | 已验证 | browser `m8.rollback_one_three_twelve` + `m8.rollback_full_window_raf`（正式页 rAF 自然泵满窗实测 maxDistance=12；通道自检 th13-input、线上 digest 零失配） |
| M9 Replay/旁观/生命周期 | 已验证（debug 页闭环） | browser `m9.*`（10 case，含 `m9.runtime_page_soak`） |
| M10 launcher 正式接入 | 已验证（真实房间开局） | `tools/ports/room-browser.mjs`：rtc×2 / relay×2 / relay×3 全 PASS；th13 直入对局 |

### 功能基线验证范围

2026-11-13 的功能基线包含逐席原作风格 HUD、幽灵漂移和射击退役、Bomb
完整保护共享、灵梦灵界弹淡出身份、全场上收及确认终局交接。生产入口仍从
第一面开始；定点六面产物只放 ignored 目录，未进入源码。

- 原生 M1–M9 累计 56 项及 Bomb/HUD/灵梦追加 3 项通过；席位表现完整
  16 块另行通过，包含旧焦点位置不碰撞、当前位置受击的正负控。
- 普通版与多人单席四角色及 Extra 各 7200 帧共同导出状态精确一致，20 个
  投影突变负控被拒绝；该门不比较全部内部状态或最终 framebuffer。
- 三个独立 Chromium 的 Lunatic 六面定点流程完成 Ending、各席持久化录像
  和返回房间，36758 帧审计一致。该次使用普通 X 输入包装退出已保存槽页；
  仓内 pilot 对应修复另有 20 项离线测试。完整一至六面和扰动回滚仍待验收。
- HUD 实际 WebGL 布局与 blit 数值检查有界通过；幽灵完整像素数值证明、
  芳香死亡阶段自然路径及独立原版最终输出尚未认证。4× CPU 性能验收暂缓。
- 证据保存在外层 ignored `artifacts/functional-baseline-cumulative-r3-20261113/`、
  `artifacts/functional-single-seat-current-20261113/reference-r3/`、
  `artifacts/stage6-ending-targeted-20261113/` 和 `artifacts/baseline-commit-20261113/`。

### 已知缺口（如实登记）

1. **正式 Runtime 页已接线（P5 轨道 B/C）**：`web/sdl-runtime/multiplayer.mjs` 桥 +
   `MultiplayerExports.cpp` + launcher `th13mp` 产品。relay 路由需
   `netplayAllowWebsocketFallback`——由 relay lobby 快照 `gameplayRelayFallback`
   通告 → launcher 归一化 → runtime options 传递（2026-11-10，relay×3 真实房间
   验证）。剩余：断线重连（见 5）、正式页旁观/Replay 槽 UI 属 launcher 通用面。
2. **M6 快照覆盖空白**：MSG/STD/HUD 大部分域、过渡态、FrameScheduler 动态
   callback、资源 pin 不在快照；跨 Bomb/ECL517 帧回滚存在 RNG 漂移风险。
   已修：`next_bullet_generation`、restore 后活动席窗口刷新、restore 返回值自证。
3. **digest 覆盖不全**：激光字段、敌机 fog、嵌套插值（mover/postime/sine）、
   YoumuBomb 计数域未入 hash。
4. **场景覆盖矩阵难度维度**：E/N/H/L/Extra × 1..6 面完整矩阵未覆盖（录像资产
   仅承载关 1..3）。
5. **断线重连**（transport reconnect + 确认前沿续推）未实现；当前断线语义=保存
   确认历史后结束。
6. **soak fps≥58**：无硬件渲染容器物理不可达（实测 5.9–6.0）；阈值不降，
   `TH13_SOAK_REQUIRE_FPS_58=1` 环境启用该断言。
7. **音频恰播一次的感知残余（P3.1）**：SFX Voice 首播即真响，错误预测多产生的
   声音无法回收；Stop/Pan 延迟一确认窗冲账。native 脚本化 case 覆盖 BGM 恰一次。
8. SP `curve_laser_presentation_test` 2 case 的历史 fixture 缺口没有在本轮重验。
   标题音量前导零、符卡难度取消和练习退出修复已同步两侧；当前三个菜单
   套件通过，替换回修复前实现的对应负控失败。

### 验证命令（容器内，cwd=ports/th13-mp）

```sh
node portable/build.mjs                                   # 生产构建
node ../../tests/th13/multiplayer/native-runner.mjs --through M9 --scope cumulative \
     --report <native-report>
node ../../tests/th13/multiplayer/browser-runner.mjs --through M9 \
     --report <browser-report>
sh tests/combat/run.sh && bash tests/e2e/run.sh            # 单席回归
```

外层 gate：`python3 scripts/mp_workflow_gate.py --stage M9 --tier full|final`
（`protect_sp` 在 SP 工作树有未提交修改时如实报错——待提交后复跑）。

### 预测性能（P1：PR#225 ConfirmedHold）

口径：P0 预测命中率评估器（`tests/multiplayer/native/prediction_hitrate_test.cpp`，
mode=2、input_delay=2、maxRollbackFrames=12、远端输入按帧 g+L 提交；jitter
为固定种子 0..3 帧额外延迟），7 份真人录像 × L∈{2,4,6,8} × jitter∈{false,true}
共 56 行。基线 `artifacts/mp-round-20261110/prediction-baseline.json`；
ConfirmedHold `p1-prediction.json`，对照 `p1-prediction-compare.md`。

| L | jitter | 基线回滚 | ConfirmedHold | 变化 | 基线/1000 帧 | ConfirmedHold/1000 帧 |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | false | 52230 | 52550 | +0.613% | 86.870 | 87.402 |
| 2 | true | 70402 | 71332 | +1.321% | 117.094 | 118.641 |
| 4 | false | 52230 | 52559 | +0.630% | 86.870 | 87.417 |
| 4 | true | 95334 | 71334 | -25.175% | 158.562 | 118.644 |
| 6 | false | 92222 | 52559 | -43.008% | 153.386 | 87.417 |
| 6 | true | 96586 | 71334 | -26.145% | 160.644 | 118.644 |
| 8 | false | 92222 | 52559 | -43.008% | 153.386 | 87.417 |
| 8 | true | 96586 | 71334 | -26.145% | 160.644 | 118.644 |

结论：L=6/L=8 非乱序档回滚总数下降 43.0%，为本次接入的核心收益；56 行中
37 行改善、0 行变差超过 10%，最差单行 +4.423%。L=2/L=4 非乱序与 L=2 乱序为
小幅回退（≤1.7%），属允许范围。

### 回滚开销与 digest 交换（P5-C 实测，`m8.rollback_full_window_raf`）

口径：正式页 rAF 自然泵 375 提交帧、383 预测帧 checkpoint、满窗（12 帧）纠正、
重放 12 帧；swiftshader 无头容器（生产 wasm）。

| 面 | 均值 | 峰值 | 说明 |
| --- | --- | --- | --- |
| 预测帧 capture | 137 µs（52300/383） | 700 µs | P4 环槽复用免分配路径 |
| 纠正 restore | 600 µs（600/1） | 600 µs | 单次满窗恢复 |
| 模拟 update | 154 µs（60700/395） | 3400 µs | 含重放帧 |
| 重放 resim | 800 µs（12 帧） | — | 满窗一次 |

digest 交换（P3.4 线上 T13D）：sent 7 / received 7 / desync 0——纠正后权威
态与对端逐次比对一致；停等帧 4（注入稳态引导 ~8 帧）。



## 运行验收记录



残机与灵击拾取在原版结算点同步通知既有 HUD VM。覆盖整件奖励、碎片合成、录像恢复后的拾取和灵击上限；[定向回归](../../ports/th13-mp/tests/ui/hud_item_refresh_test.cpp) 支持合成脚本与本地原版 ANM 资源。道具、HUD、录像及 ANM 共 71 项回归通过，原版资源定向验证 4 项通过。

呈现链加固（提交 `159672dc8`）：画面只在动画帧回调内提交，`desynchronized` 画布与回调外的提帧路径已删除。DISPLAY-01 至 DISPLAY-03 在这次改动中的验证范围、打包链路的验证与未覆盖项见[呈现链加固验证记录](../th13-presentation-20261124/README.md)。
