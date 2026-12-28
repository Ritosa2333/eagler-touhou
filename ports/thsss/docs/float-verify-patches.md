# VERIFY 浮点对齐补丁（遗留）

[回放验证指南](../../../docs/adaptation/validation.md#verify-08) | [补丁目录](../patches/) | [改游戏逻辑](../README-UPSTREAM.md#改游戏逻辑)

本作 Runtime 自 `vendor/THSSS.exe` 的 IL 反编译还原，逻辑面与零售版同源。为把 WASM 候选与零售 x87 路径做逐帧 VERIFY，曾在 `BaseObject` 上补了两道 float32 舍入，专门收口角度／瞄准路径上的精度差。

## 保留文件

| 文件 | 改动点 | 意图 |
| --- | --- | --- |
| [013-float-degree.patch](../patches/013-float-degree.patch) | `AngleDegree`／`DirectionDegree` 读写 | 度↔弧度换算按零售 x87 的 float32 中间结果落盘 |
| [014-float-aim.patch](../patches/014-float-aim.patch) | `GetDirection(PointF)` | `π + atan2` 之和先落到 float32，再进入追踪步进 |

`patches/ownership.json` 仍登记这两份补丁的归属文件，便于日后重新启用。

## 当前状态

两份补丁**仍在仓库**，但在 [patches/series](../patches/series) 里以 `#` 注释掉，`PrepareGameSources prepare` **不应用**它们，正式构建路径不含这些改动。

thsss 按原版 IL 还原。Web 的浮点差异仍影响逐帧对齐。旧版因此暂缓了 VERIFY-01 至 VERIFY-08，并停用仅用于对照的两个补丁。

同系列的 [010-float-direction.patch](../patches/010-float-direction.patch)／[011-float-spread.patch](../patches/011-float-spread.patch) 已按零售 IL 的证据停用：它们的 float32 舍入与反汇编不符（纯 double 运算，只有最后一次性 conv.r4），停用后 2,000 帧漂移从 0.015 px 降到 0.009 px。本页只记录 013／014。

## 重新启用

1. 在 `patches/series` 去掉 `#013-float-degree.patch` 与 `#014-float-aim.patch` 前的 `#`（保持现有顺序）。
2. 运行 `PrepareGameSources prepare`，再按需 `refresh-patches` 与构建。
3. 用 `tools/replay-verifier/` 复验。按[本作对照起点](../../../docs/adaptation/validation.md#verify-08)从开场淡出后的起始页开始，跳过加载段。
