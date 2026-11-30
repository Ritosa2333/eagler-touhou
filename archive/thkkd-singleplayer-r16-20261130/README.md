# 海恵堂单机 r13～r16 架构更新与问题修复（2026-11-30）

r13～r16（`0bb68017`、`548d4d6e`、`059f9e26`、`d4ba4044`）在 r11 基线之后完成单机网页版的渲染性能重构、音画／重播／文字测宽修复，以及决死窗口低速输入录制修复。

## Runtime

- 单机 Runtime：`8d78bc30e234e31c5a8b730eb2052a160fb589490a19eb190c309ea2edd08432`
- `thkkd.wasm`：5,727,130 字节，SHA-256 `8f493495c520c69da3706020dae2437e801848672e9f54d75f5c9ed864a93ced`
- Runtime 文件清单：28 项文件，619 项 C++／头文件构建输入，编译器 Emscripten 6.0.9（`-O3 -fno-exceptions -fno-rtti`，`NativeRenderDialogue.cpp` `-O1`，全系列保留 `-fno-fast-math -ffp-contract=off`）

## 主要改动

1. **原生渲染与性能重构（`0bb68017`）**：摘除每帧 25 MB `DisplayState` 快照与两套 x86 渲染虚拟机，改由 `NativeDisplayRuntime.hpp`、`NativeHotRender.hpp`、`RenderQueue.hpp` 直接读取核心状态生成绘制命令；WebGL2 切换 `glDrawArraysInstanced` 实例化、常驻 `2048x2048` 字形图集与 SDF 圆形，`DirectInput.hpp` 直写固定输入槽并由 C++ 增量坐标提供高刷插值；同步修复录像回放、背景视频、SE、弹幕、保存提示与闪屏。
2. **游戏内 BGM、原分辨率视频、字号与弹幕恢复（`548d4d6e`）**：在 `platform.mjs` 中为局内 BGM 创建独立增益并清理误置的 `missingMusic` 标记，补充 `syncVideoGraph` 同步真实 `videoWidth`/`videoHeight` 至核心元数据；`WebHost.cpp` 与 `text.mjs` 透传默认字号并修正描边字距偏移；修复 `NativeHotRender.hpp` 与 `RenderQueue.hpp` 的弹幕贴图与渲染映射。
3. **录像重播、暂停静音与 Boss 符卡名 GBK 测宽（`059f9e26`）**：`WebHost.cpp` 对平台文本按 GBK 字节解码并修正返回值截取；`shell.mjs` 与 `platform.mjs` 为 `replayBridge` 补充 `stage`/`startStage`、`relocate` 与 `audioState` 暂停控制，解决录像管理重播报错与暂停后 BGM 未静音问题。
4. **决死窗口低速键录制修复（`d4ba4044`）**：`ReplayGameplayInput.hpp` 在实时录制模式（`replay_variant && memory.word(0xb4310c) == 0`）进入决死窗口（`memory.word(0xa8cd68) == 1`）时，在 `dead_return` 返回前仍读取 `slow_binding` 并写入 `slow * 128u` 到 `0xb43108`；回放模式保持原录像只读以兼容既有 `.rpy`。

## 验证范围与构建打包

- **构建与打包**：`node ports/thkkd/scripts/build-eagler.mjs`、`ports/thkkd/scripts/build-site.ps1 -SkipCompile`（767 个站点文件）与 `python -X utf8 -B ports/thkkd/scripts/release-web.py` 打包及隐私扫描通过；
- **定向实测**：在 `r16` 浏览器站点使用 118,558 帧六面 Lunatic 决死通关样本实时录制，三面 Boss 决死窗口 `c = 44022..44027`（`ps == 1`）保持记录低速位 `128`，回放新录制入力流全程 118,558 帧 `diffs = []` 并到达结局（`lastStage = 5`、`lastLives = 4`）；
- **未执行范围**：按本轮快速迭代与立即交付指令，尚未在 `r16` 上重跑 T01 六份长录像全集（定向对照脚本尾部的 `L_MC_01.rpy` / `L_SC_01.rpy` 步骤亦随打包交付指令中止）、`verify_core.py --all` 与前端全量自动化套件（且旧版 `extensions.test.mjs`、`high-refresh.test.mjs` 内涉及原 JS `input.motion()`／`renderer.circle()` 的 9 条断言在 C++ 下沉后需另行同步）。
