# 游戏 Package

`package/` 负责游戏资源安装与浏览器持久化。Runtime 的 HTML、JavaScript 和 WASM 独立构建；存档与 Replay 由各作存储接口管理。

| 文件或模块 | 职责 |
| --- | --- |
| `package-descriptor.mjs` | 描述资源组件、字节数与内容身份 |
| `package-generation.mjs` | 规划安装代次与当前/待提交状态 |
| `package-store.mjs` | IndexedDB 中的对象、安装指针与回收 |
| `package-installer.mjs` | 本地/远端安装和原子更新 |
| `package-zip.mjs`、`stored-zip.mjs` | ZIP 读取、写入与完整性检查 |
| `th075-resources.mjs` | th075 索引、旧 DATA 转换与逐文件读取 |

## 安装与资源版本

新资源准备完整后才切换 current generation。更新失败保持已安装版本，未被任何安装引用的对象才进入回收。

启动前校验已安装资源，必需文件按内容身份从发布资源中修复。损坏的可选文件交回音乐或语言的下载与降级流程，更新时复用健康文件，按明确选择重新获取并校验损坏组件。旧资源已从发布目录替换时，可确认安装完整新版。

原版音乐分批导入时，曲目路径和安装版本在编码前固定，编码后把实际 SHA-256 存在不可变对象记录中。尚无编码哈希的本地声明使用该记录检查存储完整性。已有可识别的原版 DAT 时，可单独选择 `thbgm.dat` 补入音乐；预处理容器不冒充原版 DAT。

“原版”和“美化版”各有安装槽：原版使用原有 game key，美化版使用 `[game, "beauty"]`。两个槽共享内容相同的不可变对象，分别维护 current/pending 指针。资源版本共用游戏设置、存档与 Replay；运行中切换先完成保存同步，再加载所选版本。多人设置在下次启动生效。

美化资源清单位于站点的 `beauty/final/release-catalog.json`。现代导入包用 `gameVersion` 声明 `original` 或 `beauty`；旧美化 ZIP 按既有文件名规则识别，其他未声明的包使用当前选择。缺少所选资源时显示安装入口。

## th075 逐文件资源

原版 DAT 导入、站点发布均使用独立 `.z` 与 `th075.resources.json`，普通版、多人版及录像共用现有 Package Store。索引和共享字体为 base，游戏资源与 OGG 分别为可选组件。旧 DATA 和含 DATA 的 ZIP 在导入时转换，已安装的旧代次在启动时转换；失败不切换 current。原始字体位图库不迁移。

对象以 `obj-<sha256>` 存储。首次读取校验内容，缓存缺失时通过现有下载链路获取，导入站点按原有策略限制远程原版资源。相同哈希的导入、下载和不同运行模式复用一份对象。当前或运行中代次的资源声明参与回收保护，按需缓存不会冒充完整安装。

下载安装时勾选音乐只准备带大小和哈希的曲目清单，实际播放时逐曲获取并缓存。启动和后台准备共用这一判定，不预载整套 OGG；原版音乐的渐进导入沿用既有任务。

批量安装每次最多写入 64 个文件或 16 MiB，单个大文件独立提交。对象和待安装代次引用在同一事务写入，全部必需文件就绪后原子切换 current。音乐渐进导入继续使用既有任务。

下载界面可读取 `GameInstallPlan.resourceFiles`，其中包含逐文件缓存状态和按内容哈希去重的大小。此处状态只表示对象存在，运行读取时仍会校验。`GameInstallation.downloadResources('th075', version, fileIds, options)` 按选择获取资源，复用安装器的校验、进度、取消及失败回滚。空缺音乐声明的大小可为 `null`，界面应按未知大小处理。

## 修改与验证

界面调用放在 `app/` 与 `src/`，安装与存储策略在本目录。修改更新逻辑时验证独立安装、对象共用、回收、失败回滚与并发提交；资源版本用 `tests/test-game-version-store.mjs` 检查。浏览器步骤见[测试入口](../tests/README.md)。

旧格式迁移集中在 [`compat/`](../compat/README.md)。完整的 Runtime 与 Host 分工见[架构](../docs/ARCHITECTURE.md)。
