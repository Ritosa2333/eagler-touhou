# 游戏源码目录

## 共享代码归属

下表是 [多平台宿主与交付](native-platforms.md)的迁移目标。当前入口见 [common 组件位置](../../common/README.md#组件位置)。按调用链迁移，有实际使用方时建立目录。

| 目标位置 | 维护内容 | 依赖边界 |
| --- | --- | --- |
| `common/core/` | 确定性模拟所需的通用机制、动作、呈现策略、音频命令、录像、文字与浮层状态 | 通过接口接收时钟、设备和数据，独立于窗口、浏览器、网络库与作品目录 |
| `common/core/netplay/` | 按回滚、会话、协议、房间和观战分组 | 维护帧与消息语义。连接实现依赖这里的接口 |
| `common/platform/native/` | 多个原生宿主共享的 SDL 事件循环、设备、绘制、音频及生命周期 | Windows、Android、Linux 共用。多个宿主采用同一实现时只维护一份 |
| `common/platform/{windows,android,linux,web}/` | 各宿主的进程、窗口、设备、系统服务或浏览器绑定 | Android 的 Activity、Binder 和 Web 的 DOM、Wasm 绑定留在对应宿主。平台工程与作品资源按下表归属 |
| `common/transport/{udp,webrtc,websocket}/` | 连接、收发、网络路径与故障恢复 | 原生与 Web 可使用同一协议。SDK 绑定由适配器提供，房间规则与界面由调用方管理 |
| `common/contracts/` | 产品能力、跨语言数据格式、Launcher 与 Relay 共享的校验规则 | 作品专属契约仅供需要互操作的端使用。旧格式在边界解析一次 |
| `common/families/pc98/` | 系列共享的规则和数据处理 | 浏览器绘制与事件仍归 Web 适配。单作玩法留在作品内 |
| `ports/<作品>/` | 游戏逻辑、资源、原作格式、特殊玩法和适配入口 | 通过明确接口接入共享层，普通版、多人版各自可独立导出 |

对外保留稳定的 `<eagler/...>` 包含名和 CMake 目标。按模块区分公开头、私有实现和测试。构建规则、生成工具、第三方依赖、资产与测试设施沿用各自入口。迁移生成代码时先改生成源，同步构建依赖、打包清单、缓存输入及独立导出，调用方切换后删除旧实现。

## 作品内目录

`ports/<作品>/` 是当前游戏适配的维护入口，普通版和 MP 沿用各自源码归属。

| 目录 | 职责 |
| --- | --- |
| `src/` | 游戏源码。TH06、TH07 直接在这里维护逻辑，TH20 按逻辑模块组织。 |
| `web/` | 浏览器 C++ 平台实现、Runtime Shell、接口与本作构建检查。 |
| `portable/` | 构建、打包、SDL 适配与现有专项检查。 |
| `include/` | 本作编译需要的兼容头。 |
| `resources/` | TH06、TH07 的 Runtime Shell 与应用资源。 |
| `vendored/` | TH06、TH07 通过 Git 子模块固定版本的 SDL 构建依赖。 |
| `android/`、`ios/` | TH06、TH07 的平台工程与应用元数据。 |
| `tests/`、`audit/` | 可执行回归检查及其固定输入。 |
| `tools/` | 本作使用的Replay 验证适配器。 |
| `docs/` | 开发步骤、玩法差异和验收记录。 |

构建配方读取 [runtime-builds.json](../../launcher/config/runtime-builds.json)。Node 构建入口支持 `--print-inputs`，直接输出该入口选择的编译单元、头文件与 SHA-256，不启动编译器。

TH20 的当前源码树保留浏览器程序的构建输入、Runtime、验证适配器。原始反编译转储、汇编证据、历史执行报告和独立重建工具通过[固定来源与 Git 历史](../history/README.md)查询。

源码目录按当前构建与检查的职责维护。新增输入同时登记到实际构建或检查入口，生成产物写入被忽略的输出目录。

跨作依赖统一维护：ImGui 位于 `common/third_party/imgui/`，浏览器加载与启动辅助器位于 `tools/browser/`。版本相同的第三方源码共用一份，各作编译参数保留自己的功能选择。根 `.github/workflows/` 调度有效 CI。

浏览器辅助器先读取 Launcher 的 Node Playwright，未安装该模块时使用本机 Python Playwright 自带的驱动。两种 Node 模块解析错误均进入同一回退入口。

[自动适配检查](../../tools/ports/README.md)按源码所有者核对实际编译输入与接口。完整目录可读为：

```text
common/
  contracts/       产品与协议
  include/eagler/  C++ 共用组件
  third_party/    共享第三方源码
launcher/         共用启动器与 Host
ports/<作品>/
  src/            游戏源码（TH06、TH07、TH20）
  web/            Web 平台实现与 Runtime
  portable/       SDL 适配、构建与专项检查
  tools/          本作验证适配器
  docs/           本作开发指南
services/         Relay、TURN、统计
tools/            共用构建、浏览器和检查工具
```

各作原独立 Windows 交付检查、交付摘要与内嵌服务器由当前构建、源码记录及共用 Host 接替。源码检查同时阻止这些退役入口重新进入各作根目录。

共用源码按各作自己的编译参数分别生成目标文件，输出限定在本作构建目录。共用依赖目录保持源码内容，绝对路径与跨目录输入由构建辅助器统一转换为缓存名称。

Replay 与性能回归直接引用当前 common；网络检查使用独立 Relay 入口。依赖旧对象布局或内嵌启动器的单次实验驱动从固定历史查询。历史基准比较要求显式指定原始提交。

Python 性能检查通过 `tools/build/emscripten_sdk.py` 复用显式 SDK，兼容官方 `install` 与 `upstream` 布局。原生检查直接使用 `CXX`，WASM 检查通过 Python 调用 SDK 的编译入口。
