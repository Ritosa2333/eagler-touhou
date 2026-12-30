# th17-mp 的构建与运行记录

下文保留[原记录](https://github.com/Ritosa2333/eagler-touhou/blob/25341aa6d8862736b70a4a50e9b06ea09e33b597/ports/th17-mp/ADAPTATION.md)中的构建范围、操作和结果。

## 运行验收记录



- 2026-10-30，normal：[迁移与接入验证](../th17-development-20261030/migration-validation.md)。生产 Wasm 在桌面 Chromium 完成 OGG／无音乐、命令会话隔离、输入清除、原生退出、用户文件恢复及指定原版演示文件启动。随机数、演示输入解码与触控录像往返使用原生模块独立核对，范围与构建 SHA-256 见记录。
- 2026-11-06，multiplayer：[双人和三人房间验证](../th17-multiplayer-room-20261106/room-validation.md)。生产 Wasm 使用本地 Relay 同步开局，对照确认输入模式的一面战斗状态及席位资源。
- 2026-11-06，multiplayer：[战斗回滚验证](../th17-combat-rollback-20261106/room-validation.md)。生产 Wasm 在双人和三人 WebRTC 房间注入迟到输入，对照重演后的确认帧。
- 2026-11-06，multiplayer：[回滚分帧压测](../th17-combat-rollback-20261106/performance-validation.md)。生产 Wasm 在 Chromium CPU 限速和 WebRTC 输入抖动下测量纠错回调耗时，逐帧比对双人和三人房的确认状态。
- 2026-11-06，multiplayer：[Extra 密集弹幕压测](../th17-extra-dense-20261106/README.md)。生产 Wasm 在真实 Extra 房比对确认帧，并测量敌弹密集区段的活跃堆和纠错耗时。
- 2026-11-06，multiplayer：[Extra Boss 三人回滚压测](../th17-extra-boss-20261106/README.md)。独立诊断包在高延迟三人 WebRTC 房核对关底非符和符卡，并分项测量快照、逻辑绘制与纠错耗时。
- 2026-11-06，multiplayer：[Extra 关底全程回滚压测](../th17-extra-finale-20261106/README.md)。独立诊断包在高延迟三人 WebRTC 房跑完整个关底，并配对比较密集帧的活跃堆与快照容量。
- 2026-11-06，multiplayer：[双人和三人 HUD 验证](../th17-multiplayer-hud-20261106/README.md)。正式多人包在 Extra 房显示分席资源和共享计数，原生测试核对图标层、席位高亮和碎片显示。
- 2026-11-06，multiplayer：[HUD 行距和原版擦弹贴图](../th17-hud-spacing-20261106/README.md)。正式多人包在 Extra 房使用 TH15 的席位行距，并由 TH17 原生 ANM 绘制共享擦弹行。
- 2026-11-06，multiplayer：[三人 HUD 碎片提示](../th17-3p-hud-fragments-20261106/README.md)。三人房为每席显示两种碎片计数，共享 PIV 和擦弹放在右栏底部。
