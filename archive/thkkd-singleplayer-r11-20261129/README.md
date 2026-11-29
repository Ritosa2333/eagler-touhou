# 海恵堂单机 r11 交付验收（2026-11-29）

r11 接在 r10-norange 之后，游戏核心与资源转换不变，改动集中在启动器与网站接口：单机 Runtime 正常停止发送启动器约定的 `exit success`，`ready` 不再携带私有负载，错误事件同时提供 `message`；目录 Runtime 清单补上实际存在的 `presentation-motion.mjs`；书架补上海惠堂封面；存档导入弹窗按海恵堂实际的 `.dat／.txt／ZIP` 类型描述，不再写其他作品的 `score.dat`。

## Runtime

- 单机 Runtime：`e57fc121d86828388387cbb0ade765cefb964ca1c56da769b96faf6dbd0ade11`
- `thkkd.wasm`：6,240,476 字节，SHA-256 `c0e84d19314d49b2f6886d93109948d1f3eb6ba25abd5e349903674a18fee223`
- `thkkd.mjs`、`platform.mjs`、`renderer.mjs`、输入/显示/呈现模块与 r10 逐字节一致
- 游戏 DATA：262,787,076 字节，SHA-256 `a76c17e91014722204467ff0602ed8eedc36402c360b8374eddfb3e66cf24635`，与 r10 相同

## 对照

单机网页版沿用 th07／th08／th10 的启动器事件与文件管理习惯：

- 正常退出发送 `exit {code:0,status:'success'}`；
- `ready` 不携带游戏私有字段；
- 目录 Runtime 的 `runtimeAssets` 与实际 `runtime-files.json` 一致；
- 书架封面与正作一样进入通关矩阵、云存档和档案页；
- 存档/录像导入弹窗按本作实际扩展名显示，资源导入仍使用现有 DXA／ZIP 转换流程。

## 验收

```powershell
node ports/thkkd/tests/files-ui-browser.mjs
node ports/thkkd/tests/production-driver.mjs
python -X utf8 -B ports/thkkd/tests/test_release_source_inventory.py
```

- 真实启动器启动和停止通过，收到 `exit {code:0,status:'success'}`，无错误 Toast。
- `files-ui-browser.mjs` 六项通过：存档导入覆盖提示、原生存档 ZIP 导出、Replay 导入/下载/重命名/删除和刷新持久化。
- `test-product-catalog.mjs`、`i18n:check`（2653 条）、UI 与工具 `tsc`、单机站点构建通过。
- T01 六份长录像、T02/T03 回放、T05 资源导入、T07/T08/T09/T10/T11 等核心项沿用 r10 结果；本轮只改 Runtime 外壳与启动器前端，`thkkd.wasm`、DATA 和核心 JS 模块均未变。本轮实际重跑文件界面与真实启动器退出路径。

## 证据

- `files-ui` 结果：`ports/thkkd/build/quality-mp/files-ui/result.json`
- 真实退出结果：`ports/thkkd/build/r11-exit/result.json`
- 单机站点：`ports/thkkd/build/site-r11`
