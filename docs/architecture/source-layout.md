# 游戏源码目录

## 共享代码归属

先看[多平台宿主与交付](native-platforms.md)里的职责，再查[现有组件](../../common/README.md#组件位置)。下面说明新增代码的归属。旧作中仍有独立的宿主和测试入口。

| 改动 | 维护位置 | 作品提供什么 |
| --- | --- | --- |
| 窗口、设备和事件循环 | 目标是各作共用一个 SDL 宿主。系统窗口、浏览器事件和持久化接入放在对应平台 | 逻辑画面大小、游戏动作、画面和音频数据 |
| 等待输入、回滚、观战 | 对局推进规则见 [`common/core/netplay/`](../../common/core/netplay/)。网络收发见 [`common/transport/`](../../common/transport/) | 保存和恢复本作状态，执行一步游戏逻辑 |
| 房间、安装和启动 | [启动器与游戏](native-platforms.md#启动器与游戏)约定交接。跨端的产品和协议声明见 [`common/contracts/`](../../common/contracts/) | 本作读写的资源与文件格式、支持的模式 |
| 系列玩法 | 多作在相同条件下遵循同一规则时，维护一份实现和对应测试。例如 [PC-98 共用逻辑](../../common/families/pc98/) | 决定本作行为的差异和数据 |

跨作依赖只保留一个来源。例如 [ImGui](../../common/third_party/imgui/) 由各作选择编译参数，产物写入独立构建目录。浏览器测试复用[浏览器工具](../../tools/browser/README.md)。Python 性能检查通过 [SDK 查找工具](../../tools/build/emscripten_sdk.py)选择 Emscripten。

公共模块不引用作品目录。通过公开接口传入作品数据，保留已有的 `<eagler/...>` 包含路径和 CMake 目标名。检查依赖方向见[公共库测试](../../common/tests/architecture.test.mjs)。迁移时连同生成源、构建输入、打包清单和导出入口一起核对，调用方全部切换后再移除旧实现。

## 作品内目录

在[作品目录](../../ports/README.md)选择模式。用[工作区映射](../../launcher/config/workspace.json)找到源码，再查[网页构建配方](../../launcher/config/runtime-builds.json)。目录名不能说明最终编进了哪些文件。

- th06 的普通版和多人版共用源码目录。检查构建时启用的多人选项。
- th13 的两版各有源码目录。使用[共用检查脚本](../../ports/th13-mp/docs/DEVELOPMENT.md#选中多人目标)时要显式选择多人版。
- th128 有独立的多人目录。[多人构建](../../ports/th128-mp/tools/build-coop-core.mjs)读取普通版源码，在构建目录应用多人补丁。

按[构建指南](../adaptation/build.md)核对实际输入。Node 入口支持时使用 `--print-inputs`，CMake 项目查看这次构建的 `compile_commands.json`。为普通版和多人版分别核对一次，确认多人专用内容没有进入普通版。

新增检查先找[公共库测试](../../common/tests/)或[跨作品集成测试](../../tools/ports/common/)。同一要求用一组输入和预期，作品提供必要样本。只适用于某作的场景要说明差异。旧作的 `tests/`、`audit/` 和 `docs/` 是查找既有材料的入口。
