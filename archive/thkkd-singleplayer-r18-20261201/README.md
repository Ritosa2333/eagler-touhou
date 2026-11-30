# 海恵堂单机 r17～r18 移动端与录像格式更新（2026-12-01）

r17（`7e0befef`）与 r18（`dc5582d5`）在 r16 基线之后完成 HTTP 局域网非安全上下文兼容、移动端 Boss 战黄色小字修复、局内自由移动文字清理，以及扩展移动录像统一为 `.rpy` 格式并打通游戏内 Replay 菜单加载。

## Runtime

- 单机 Runtime：`81cdbb58bfb28be3aa077057aa98dbce6342bc53879d96183bd2952ecc10cf30`
- `thkkd.wasm`：5,746,487 字节，SHA-256 `4e28aa258f7e202cdf14c415475aa08894be60859fa3b1d900d24ffe34835e30`
- Compiler：Emscripten 6.0.9（`-O3 -fno-exceptions -fno-rtti`，`NativeRenderDialogue.cpp` `-O1`，全系列保留 `-fno-fast-math -ffp-contract=off`）

## 主要改动

1. **HTTP 局域网非安全上下文与 `--lan` 启动（r17，`7e0befef`）**：`replay.mjs` 为 `crypto.subtle` 不可用的环境补充纯 JS SHA-256 回退；`launcher/app/services/random-uuid.ts` 与会话脚本补充 `randomUUID` 回退及 `navigator.serviceWorker` 判空；`ports/thkkd/scripts/local-launch.mjs` 支持 `--lan` 参数监听局域网接口并输出访问地址。
2. **移动端 Boss 战黄色小字修复（r18，`dc5582d5`）**：`ports/thkkd/web/text.mjs` 将 `fontStyle` 最低字重由 `100` 调整至 `400`，避免移动端字体在 10px 启用极细笔画；`ensurePackedGlyph` 非抗锯齿分支将描边掩码阈值下调至 `64` 并平滑保留子像素覆盖率，同时将 `pad` 从 `edge + 2` 扩至 `edge + 4` 防止高字形顶部裁边。
3. **移除局内顶部 `自由移动 · 处理落率 100%` 提示（r18，`dc5582d5`）**：对照 `th07`／`th08`／`th10` 确认游戏内均无此类常驻文字后，从 `WebHost.cpp` 的 `case 0x40e6b0:` 删除 `kUnlimitedText` 绘制。
4. **扩展移动录像格式重构为 `.rpy`（r18，`dc5582d5`）**：
   - 取消 `.thkkdr` 独立后缀；采用 `[ 原生 8 向输入流 (count B) | THKKDM1\0 + version(1) + flags + motionCount + (uint32 cursor, float64 x, float64 y) 记录 | 原版 62B 尾部 ]` 布局，保持原版 62 字节尾位于 EOF；
   - `WebHost.cpp` 在 `0x6971fc` 保存时同步嵌入扩展块，并在 `0x697044`（`0xb4310c != 0` 且 `arg(4) == 3`）打开回放时统一解析或清空扩展坐标，使**游戏内 Replay 菜单**与启动器录像工作台均可直接播放扩展 `.rpy` 及旧 8 向 `.rpy`；
   - `DirectInput.hpp` 调整 `compute_motion` 的新局重置时机至 `touch_enabled` 判断前，确保由触控局切换为纯键盘新开局时清零录制残留。

## 验证范围与构建打包

- **构建与打包**：`ports/thkkd/scripts/build-site.ps1` 全量编译与站点组装（825 个文件）及 `python -X utf8 -B ports/thkkd/scripts/release-web.py` 打包及隐私扫描通过；
- **用户实机测试**：在移动端通过 `--lan` 局域网实机测试 r18 本地包（`exports/web/local-test-20261130-r18`），确认 Boss 战小字显示、扩展 `.rpy` 录制与游戏内/工作台播放及提示清理均正常；
- **未执行范围**：按快速修复指令，尚未在 r18 上重新运行 T01 六份长录像全套、`verify_core.py --all` 与前端自动化套件。
