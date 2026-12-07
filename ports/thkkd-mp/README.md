# 東方海恵堂联机版

本目录从单机 r9 派生，为两至三人六面与 EX 合作维护独立 C++ / WebAssembly 程序。产品为 `thkkdmp`，资源复用单机导入的 `/thkkd.data`，用户数据写入 `/savesthkkd-multiplayer`。

[联机规则](docs/MULTIPLAYER_RULES.md)定义共享状态、个人机体与合作行为，[来源与同步](../../docs/migration/thkkd-multiplayer-local.md)登记 r9 基线和 AI 测试依赖，[适配表](ADAPTATION.md)记录实施与验收状态。

## 开发

在仓库根目录运行 `node ports/thkkd-mp/scripts/build-eagler.mjs` 构建多人 Runtime，运行 `powershell -ExecutionPolicy Bypass -File ports/thkkd-mp/scripts/build-site.ps1` 组装本地站点。工具链采用 Emscripten 6.0.9、Node.js 24 和 Bun 1.4.4。多人核心、网络、Replay、旁观与 AI 验收分别对应 T15～T19；单机六份长录像每轮正式验收实际执行。

多人核心使用同一世界逐席位更新，公共网络通道提供纯延迟与十二帧回滚，确认输入写入独立多人录像。恢复状态同时覆盖音视频和文件提交，录像支持暂停、定位与本地持久化。旁观支持中途加入、时间轴定位、回到直播、断线重入和完整录像保存。双人／三人 Lunatic 六面及 EX 四组自然通关、正式 Runtime 重播和房间再次开局已完成[阶段验收](../../archive/thkkd-multiplayer-playability-20261127/README.md)。滑动与自由摇杆的坐标输入随确认帧传输，并随世界状态一起恢复。可携带网站与 Relay 的启动方法见[本地运行](docs/LOCAL_RUN.md)，验收范围见[适配表](ADAPTATION.md)。

视频转码与普通版及启动器共用专用 FFmpeg WebAssembly 内核，多人战斗右侧 HUD 沿用原版信息种类、字体和黄蓝星星并采用连续海底底图 `web/hud-background.png`；当前核心已完成原生 C++ 直接渲染、WebGL2 实例化绘制、软件 x87 超越函数恢复与 79 号弹幕边界修复，多人录像版本为 `0.14`。数值与跨平台验收见[核心数值验收](../../archive/thkkd-numeric-20261207/README.md)，早期阶段记录见[mp-r2验收](../../archive/thkkd-multiplayer-refinement-20261127/README.md)与[mp-r1验收](../../archive/thkkd-multiplayer-delivery-20261127/README.md)。
