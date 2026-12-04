# common/

`common/` 是仓库内共享源码的默认维护位置。它提供 C++ 联机与回滚组件、浏览器模块、客户端和服务端共用的 JavaScript 契约，以及可复用的测试工具。

C++ 手柄输入可包含 `<eagler/input/BrowserGamepad.hpp>`，同步读取 Launcher 的标准化动作并合并到本作键盘／扫描码路径。该入口使用共用浏览器桥头，供各作品直接接入。

合作作品共用 [`gameplay/CooperativeRules.hpp`](include/eagler/gameplay/CooperativeRules.hpp) 的五次连按、24 帧间隔和标准化 Power 比较。各作在自身的回滚状态中保存手势计数。

旁观重建使用 [`audio/ReplayMusicScope.hpp`](include/eagler/audio/ReplayMusicScope.hpp) 保留原生音乐载入、切曲和停止命令，历史音效独立静音。

动态文字复用 [`text/RuntimeFontRaster.hpp`](include/eagler/text/RuntimeFontRaster.hpp)，从字体文件按实际用字栅格化并限制缓存大小。`glyphView` 和 `unicodeGlyphView` 供作品接续自己的排版与颜色合成。字体由 Host 共享，CP932 编码表由 [`createCp932Map`](tools/cp932.mjs) 生成。原版及语言包遵守[字体约定](fonts/README.md)。

## 开始

需要 CMake 3.20、C++17 编译器；安装 Node.js 后，CTest 也会运行可用的 JavaScript 测试。从仓库根目录执行：

```sh
cmake -S common -B build/common -DEAGLER_COMMON_BUILD_TESTS=ON
cmake --build build/common --config Release
ctest --test-dir build/common -C Release --output-on-failure
```

## 组件位置

| 目录 | 用途 |
| --- | --- |
| [`include/eagler/`](include/eagler/) 与 [`src/netplay/`](src/netplay/) | C++ 运行时接口和联机实现，各游戏按需接入 |
| [`browser/`](browser/README.md) | 浏览器输入、回放、旁观时间轴和启动画面模块 |
| [`contracts/`](contracts/README.md) | Launcher、Relay 与客户端共用的产品和协议规则 |
| [`pc98/`](pc98/) | PC-98 作品共用的回滚、音频和练习功能 |
| [`testkit/presentation-lab/`](testkit/presentation-lab/README.md) | 固定步模拟与绘制纯度检查 |
| [`testkit/replay-verifier/`](testkit/replay-verifier/README.md) | 标准化 Replay 轨迹采集与比较 |
| [`tests/`](tests/) 与 [`tools/`](tools/) | C++/浏览器行为测试和生成工具 |
| [`third_party/imgui/`](third_party/imgui/) 与 [`third_party/libdatachannel/`](third_party/libdatachannel/README.md) | 练习界面所用的 ImGui 源码，以及原生 WebRTC 使用的依赖补丁 |

## CMake 组件

| Target | 提供内容 |
| --- | --- |
| `eagler::netplay_headers` | 联机公共头文件 |
| `eagler::netplay_base` | Protocol、Core、Session 与 WebSocket 基础实现 |
| `eagler::session_channel` | 基于 `PeerTransport` 的会话通道 |
| `eagler::rollback` | 通用回滚存储 |
| `eagler::browser_peer_transport` | 浏览器 Peer transport |
| `eagler::netplay_input`、`eagler::input_replay` | 逻辑输入与 Replay 文件编解码 |
| `eagler::thprac` | 可选 THPrac 输入、HUD 和练习工具 |

共享实现放在这里；游戏专属的对象布局、状态覆盖、原生 Replay 语义和生命周期由对应游戏适配层维护。改动适配边界时，按 [开发指南](../docs/README.md) 找到对应组件的检查项。

## 下一步

- 改客户端或服务端共用规则：先读 [`contracts/README.md`](contracts/README.md)。
- 改浏览器模块：按 [`browser/README.md`](browser/README.md) 运行生成检查和行为测试。
- 改诊断工具：先读对应 testkit 的 README 与契约。

C++ 共享库使用 [MIT License](LICENSE)。`contracts/` 沿用其 [`GPL-3.0-or-later`](contracts/LICENSE) 许可。

各作 thprac 共用的 ImGui 源码与许可证位于 `third_party/imgui/`，构建直接引用这一份源码。

## thprac 数值键盘

`PracticeKeyboard.hpp` 为练习菜单、暂停页和高级工具提供统一的数值与编辑键输入，SDL 接入使用 `PracticeSdlKeyboard.hpp`。作品按既有规则提供反应测试输入：th07 在键盘更新后写入游戏逻辑按键，保留手柄与触屏操作。可选 thprac 的 SDL／ImGui 引用位于功能条件编译块内，普通构建沿用自身依赖。

跨作键盘契约覆盖各作品的原生菜单源码。CI 稀疏检出 common 时，检查从当前 Git 提交读取未展开的作品文件，保持与完整工作区相同的覆盖范围。
