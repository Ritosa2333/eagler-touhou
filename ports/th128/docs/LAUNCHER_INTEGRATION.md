# th128 共用 Launcher 接入

安装、导入、文件管理、游戏详情和通关表使用 Launcher 的共享组件。作品目录声明资源、能力与路线，格式适配器负责读取原 DAT、准备资源索引及解析成绩。

## 资源与启动

用户通过共享安装窗口导入 `th128.dat`，音乐可另选 `thbgm.dat` 或 OGG。DATA 与共享字体进入 Package Store，已有资源沿同一入口补充。原版资源的分发限制同时覆盖游戏数据和音乐。

DATA 就绪后可以启动。普通单人开启音乐时，启动准备等待标题曲和第一关曲，其他曲目由公共后台流程补齐、保存和挂载。关闭 BGM 时可直接准备游戏。每首曲目采用整曲解码，下载和交付可以逐首完成。标题曲与第一关曲的顺序由 Product Catalog 的 `startupTracks` 声明。

受管单机包使用独立的画布入口，Launcher 提供资源导入、播放器工具、触控设置和布局。独立网页包使用自己的入口和控件。原版标题、暂停和结算画面由游戏运行时绘制。

本作的资源索引随语言包准备，由 DAT 资源提供者读取。日文、简中和英文共用相同挂载协议。普通版与合作模式各用其发布清单指定的索引，音乐不作为索引准备的前提。

## Package Store 交接

父 Launcher 在同源 Runtime URL 添加 `managedData=1&managedPackage=1`、`gameGeneration` 和 `runtimeEpoch`。Runtime 调用 `__eaglerPrepareManagedRuntimeDataV1`，请求 `{game, generation, epoch, packageVersion: 'th128-dat-ogg/1'}`。

父端返回 DATA 回执 `{buffer, bytes, fileId}`，附加 `managedPackage: {version, generation, epoch, descriptor, readFile}`。描述符以独立的 UTF-8 JSON `ArrayBuffer` 交付，`readFile(fileId)` 返回 `{buffer, bytes, fileId, path}`。每次异步读取前后核对当前文档和代次。

Runtime 在 `ready` 前验证 DATA、字体与所选资源索引。OGG 是可选资源，通过既有 `resources` 命令接收，沿已固定的路径核对字节及 SHA。原版音乐转换尚未产生大小、哈希时，描述符先固定文件路径和版本，每首安装后由 Package Store 保存对象回执，父端发送该曲的 SHA。缺曲返回暂缺，已存在却损坏的文件报告错误。补曲不主动重播。

旧的完整资源 ZIP 继续由同一 DAT 提供者读取。受管模式不打开独立 ZIP 安装库，也不由 iframe 重新下载游戏资源。

## 文件与成绩

共享文件列表通过格式适配器读取已提交的原生成绩，不启动游戏。`scoreth128.dat` 按原版 T821 格式导出。当前原生成绩接口为只读，公共界面按产品能力提供操作。Replay 的导入、导出与删除仍通过共享录像管理入口，运行中的修改限制由 Runtime 检查。

单机按选中的槽位读取原版 Replay。联机先列出录像的文件名、大小和修改时间，选中播放或下载时再读取录像内容。共享播放宿主推进联机录像，作品适配器负责验证 `.th128mp`、重建原版关卡和呈现选中的玩家视角。联机结算的保存、下载、回看和回房操作由共享房间界面提供，原版署名和槽位保存仍可从游戏内操作。

通关数据按 A1、A2、B1、B2、C1、C2 和 Extra 输出给 `ClearMatrix`。成绩与时长解析在原生成绩模块中，React 界面不导入游戏音频实现。

## 构建与验证

构建命令和核心收据规则见[开发指南](DEVELOPMENT.md)。普通版与合作模式读取同一资源提供者和声音适配器，合作专属规则由其 Runtime 维护。

验收沿[启动与资源](../../../docs/adaptation/runtime.md)和[存档与 Replay](../../../docs/adaptation/storage.md)执行，覆盖 DAT 单独导入、音乐转换未完时启动、已有文件补充、中断重试，以及手机和桌面的文件列表、通关表。格式与会话回归位于 `tests/dat-ogg` 和 `tests/launcher-session`。
