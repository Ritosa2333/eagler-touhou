# 海惠堂联机版热路径同步与 T19 Lunatic 验收（2026-11-28）

源码分支 `thkkd-multiplayer`，合并单机 `thkkd-singleplayer` 后完成联机源码移植。

## 构建

- 构建目录：`eagler-touhou/ports/thkkd-mp/build/site-optimized`
- Runtime WASM SHA-256：`c2908842efa2f1b13a8adaf6fe154a2d0bc7091402e6aa4a9a57249ea2de0972`
- AI 探针 WASM SHA-256：`d2edd8ae8272f11dc02902feb31bae283118f429183e2863cf5e0b30f7b96c8f`

## 源码

联机版同步了单机的平台绘制热路径：`GameplayHostPlatform::call` 不再执行三次内存同步，纯绘制走 `pixel_drawing`；删除三角函数大参数／归约指数检查；`WebHost` 参数访问改为直接下标；高刷关闭时跳过绘制身份；内存读写改为页／span 索引并删除 `range()`。空路径在 `create_file` 按无效句柄处理。

联机快照仍保留自己的布局和长度校验；这类检查属于多人状态恢复，不在单机热路径检查范围内。

## T19

`playability-browser.mjs` 默认难度由 Normal（1）改为 Lunatic（3），文档同步更新；EX 仍使用 `--difficulty=4`。

四组实际自然通关：

| 组别 | 帧数 | 用时 |
| --- | ---: | ---: |
| 2P Lunatic 六面 | 103,773 | 856.756 秒 |
| 3P Lunatic 六面 | 91,572 | 850.951 秒 |
| 2P EX | 54,962 | 438.961 秒 |
| 3P EX | 49,574 | 528.363 秒 |

四组均使用真实 WebRTC 通道、逐帧 AI 输入、确认回滚，结束后各席录制结果 digest 与字节一致。

## 其他验证

- 联机构建通过。
- MP 单元测试 42 项通过。
- `tools/ports/check.mjs --game=thkkd --variant=multiplayer`：9/9 通过。
- `browser-smoke.mjs`：启动、首帧、进入场景 100、重开通过。
- `test-indexed-memory.py` 差分用例仍按旧的越界抛错语义断言；清掉范围校验后该断言不适用，未据此修改运行时代码。
