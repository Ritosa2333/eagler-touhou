# 海惠堂单机原生渲染、录像格式与移动端触控验证 · 2026-12-02

本归档记录海惠堂网页单机版在网页显示渲染路径、录像统一格式、局域网非安全上下文兼容与移动端触控交互方面的改动与对应验证。游戏逻辑、60 Hz 步进、24 位有效数运算、RNG 顺序及原生功能均保持原版行为。

## 构建身份

- **Runtime buildId**：`75713e5fca58b59efab8ca16e135abf88b58dbcc57f66488a26c032a3431f512`
- **`thkkd.wasm`**：5,746,487 字节，SHA-256 `4e28aa258f7e202cdf14c415475aa08894be60859fa3b1d900d24ffe34835e30`
- **编译选项**：Emscripten 6.0.9，正式构建 `-O3 -fno-exceptions -fno-rtti`（`NativeRenderDialogue.cpp` 为 `-O1`），全系列保留 `-fno-fast-math -ffp-contract=off`

## 主要技术改动

1. **原生 C++ 直接渲染管线**：摘除每帧 `DisplayState`（25 MB）快照与两套 x86 渲染虚拟机，改由 `NativeDisplayRuntime.hpp`、`NativeHotRender.hpp` 与 `RenderQueue.hpp` 直接读取核心状态，通过 WebGL2 `glDrawArraysInstanced` 与常驻 `2048x2048` 字形图集绘制；同步恢复局内 BGM 独立增益、视频 `videoWidth`/`videoHeight` 元数据、`WebHost.cpp` 与 `text.mjs` 的 GBK 测宽及默认字号透传，以及 `shell.mjs` 内 `replayBridge` 的重播定位与暂停静音控制。
2. **决死窗口实时录制低速位修复**（`ReplayGameplayInput.hpp`）：在进入决死窗口（`memory.word(0xa8cd68) == 1`）且处于实时录制阶段时，于 `dead_return` 提前返回前补齐 `slow_binding` 读取并写入低速位（`slow * 128u`）至 `0xb43108`，使按住低速决死时的录像、子机位置与后续分支同实时游玩一致，不改动回放路径与既有 `.rpy` 字节。
3. **局域网 HTTP 兼容与移动端小字修复**：`ports/thkkd/web/replay.mjs` 与 `launcher` 为非安全上下文补充纯 JS SHA-256、`randomUUID` 与 `serviceWorker` 判空回退，并为 `ports/thkkd/scripts/local-launch.mjs` 增加 `--lan` 参数；`ports/thkkd/web/text.mjs` 将非抗锯齿小字最低字重调整为 `400`、平滑保留 10px 笔画覆盖率并将纹理边距扩至 `edge + 4`，避免移动端 Boss 战黄色小字残缺或裁边。
4. **扩展 `.rpy` 统一格式与游戏内加载**（`ports/thkkd/src/platform/web/WebHost.cpp`、`ports/thkkd/web/replay.mjs`）：移除 `0x40e6b0` 局内顶部自由移动常驻文字提示；取消独立扩展后缀，将触控扩展轨迹以 `THKKDM1\0`（version 1）二进制扩展块写入原生输入流与原版 62 字节尾部之间，使游戏内 Replay 菜单与启动器工作台共同识别播放并兼容旧 8 向 `.rpy`；同步调整 `DirectInput.hpp` 新局重置时机。
5. **移动端三项触控交互修复**（`ports/thkkd/web/input.mjs`）：
   - **板边溢出死区**：对照 `DirectInput.hpp` 移动区域新增 `clampTarget`，在 `down`、重锚与 `move` 更新时将直触 `target` 钳制于 `x ∈ [8, 376]`、`y ∈ [16, 432]`；
   - **开火「切换」保持**：`clearTouch()` 仅重置瞬态控向字段并保留 `fireEnabled` 等持久开关，在 `touch-cancel` 处理后立即执行 `syncTouchOwners()`；
   - **对话期间拖动**：新增 `movesPlayer()`（`isGameplay() || isDialogue()`）开放对话期间直触拖动并抑制菜单滑动手势与多指 `KeyX` 返回脉冲，同时保持自动开火与双击 Bomb 仅在非对话局内生效。

## 验证结果

- **45 份原版 replay 逐帧全量一致性对照**：使用隔离原版程序副本（`东方海惠堂rep系统版1.5.exe`，SHA-256 `ca568f1974946671dbba5a5be100a294d853d483dd0a05dccbea079930f00d6d`）与当前 `thkkd.wasm`（`4e28aa25...`），对 Easy、Normal、Hard、Lunatic、Extra 五个难度共 9 机体（合计 45 份原生通关 `.rpy`）逐逻辑步核对游标、场景字段、RNG 种子、按键与自机数据摘要，以及每 512 帧的敌机/弹幕/多区域检查点摘要。全部 **45/45 通过**，累计核对 **4,401,756 帧**与 **8,666 个检查点**，**0 差异**。
- **扩展 `.rpy` 与决死录制复核**：118,558 帧六面决死通关样本实时录制与完整回放全程 0 差异；移动端局域网（`--lan`）实机验证小字显示、扩展 `.rpy` 录制与游戏内/工作台播放、板边触控钳制、开火「切换」保持与对话期间拖动均通过。
- **构建与项目检查**：`ports/thkkd/scripts/build-site.ps1 -SkipCompile`、`launcher/scripts/package-server.mjs`、源码清单与隐私扫描通过。
