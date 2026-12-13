# th04-port

[English](README.md) | 简体中文

《東方幻想郷 〜 Lotus Land Story》（TH04）的 C++17 移植版，支持 Windows 原生运行和浏览器 WebAssembly。两个版本都使用原版资源，内置 YM2608（OPNA）音频合成器。

本仓库包含完整引擎源代码，**不分发任何原版商业游戏资源文件**；运行需自行提供合法拥有的原版 TH04 数据文件。

[浏览器版](docs/web.md) · [自动对照工具](tools/audit/README.md) · [六面和 Extra 复测结果](tools/audit/fix-results.md)

## 主要特性

- **原版机制与演出细节**：游戏逻辑与关卡表现对照 [ReC98](https://github.com/nmlgc/ReC98)（`GAME=4`）逐项核对，覆盖共用敌弹模板、PC-98 四位调色板阶梯、位面遮罩、四面半块光照、场地震动、Boss 爆炸节拍、RNG 序列与 `EYE0..4.CDG` 过场图；详细对照记录见 [docs/rec98-audit-status.md](docs/rec98-audit-status.md) 与 [docs/th04-rec98-audit.html](docs/th04-rec98-audit.html)。
- **完整流程与原版演出**：1–6 面 + Extra、全 8 位 Boss / 5 位中 Boss、灵梦 A/B 与魔理沙 A/B 射击与 Bomb、战前战后对话、好/坏结局、Staffroll、原版 `UDE.PI` 评价公式、`CONG00..14.PI` 通关图、音乐室，以及 `MIKO.CFG` / `GENSOU.SCR` 设置与成绩导入。
- **实机演示与逐帧校验**：
  - 全部 4 段官方片头演示（`DEMO1.REC`–`DEMO4.REC`，共 15,984 帧）零失误通关，非 demo `TST4` 物理与 RNG 逐帧一致，并经 DOSBox-X 无损 ZMBV AVI 实机画面对照验证；
  - 附带完整的 DOSBox-X 实机录制、逐帧内存比对、双窗同步对照与逐帧画面差异分析工具链。
- **现代桌面体验与原子持久化**：
  - SDL3 + OpenGL 4:3 等比信箱显示、全屏切换（`F11`）、双键别名不互顶与练习菜单鼠标支持；
  - 内置 YM2608（OPNA）实时合成原版 PMD BGM（含原生 `KAJA_SONG_FADE` 淡出）与 `MIKO.EFC` 音效；
  - 存档、成绩、练习设置与录像均采用临时文件校验后原子替换写入。
- **练习模式与确定性录像**：标题菜单选择 `Practice` 进入 `thprac` 风格练习模式（全关选段/辅助信息），按 `R` 录制与回放原生 `TST4` 录像（支持 `TCR4` 跨关确定性状态延续）。
- **动态字体渲染**：通过 Win32 GDI 按需渲染文字（支持 CP932 / CP936 / UTF-8 / UTF-32），不包含预生成字形位图。

## 所需原版文件

将原版 PC-98《东方幻想乡》的以下文件放入可执行文件同级的 `GENSO/` 目录（或通过 `--assets <目录>` 显式指定，显式目录优先于当前工作目录）：

- `東方幻想.郷`
- `幻想郷ED.DAT`
- `MIKO.CFG`、`GENSOU.SCR`（可选）

## 浏览器版

激活 Emscripten SDK 后，在项目根目录运行以下命令。需要 Node.js 和 Python 3。

```powershell
node scripts/build-eagler.mjs
python scripts/serve-web.py
```

打开[本地页面](http://127.0.0.1:8044/)，选择或拖入两份原版资源后启动。存档和资源缓存保存在当前浏览器中，重新访问时请使用相同地址和端口。详见[构建与部署说明](docs/web.md)。

## 预编译版本

可在 [Releases](../../releases) 页面下载 Windows x64 预编译压缩包（`th04-port-win64.zip`，包含引擎与运行库，不含原版游戏文件）。解压后将所需原版文件放入 `GENSO/` 目录，运行 `双击开始游戏.bat` 或 `th04-port.exe` 即可。

## 从源码编译（Windows / MinGW-w64）

环境依赖：CMake 3.20+、Ninja、MinGW-w64（C++17）、Node.js，以及 [SDL3](https://libsdl.org/) MinGW SDK。

```powershell
cmake -S . -B build -G Ninja -DTH04_SDL3_ROOT="C:/path/to/SDL3/x86_64-w64-mingw32"
cmake --build build -j
```

运行：

```powershell
.\build\th04-port.exe --assets "C:\path\to\GENSO"
```

## 默认按键

| 按键 | 功能 |
|---|---|
| 方向键 / 数字小键盘 | 移动 / 菜单选择 |
| `Z` / `J` / `Enter` / `Space` | 射击 / 确认 |
| `X` / `K` | 放雷（高分榜登记时退格） |
| `Shift` | 低速移动 |
| `Esc` | 暂停 / 菜单取消 |
| 标题菜单 `Practice` | 方向键选中，按 `Z` 或 `Enter` 进入练习 |
| `R`（标题界面） | 录像回放 |
| `F11` | 切换全屏 |
| `F12` / `Tab` | 练习高级设置 / 信息面板 |

## 校验与对照工具

[自动对照工具](tools/audit/README.md) 支持固定输入、逐逻辑帧采集、画面差异统计与离线浏览。可查阅[第二轮审计](docs/rec98-audit-round2.md)和[逐项修复复测](tools/audit/fix-results.md)。测试只覆盖所列路线，仍有可见差异。

`tools/` 目录提供：
- DOSBox-X 实机内存录制（`record_dosbox_th04.py`）、逐帧比对器（`diff_trace.py`）与独立录制包脚本（`build_recorder_kit.py`），见 `tools/README_trace.md` 与 `tools/README_recorder.md`；
- 模拟器／移植版双窗同步对照与逐帧视觉差异检测（`side_by_side_th04.py`、`diff_visual.py`、`zmbv_reader.py`），见 `tools/README_side_by_side.md`；
- 自动化运行时一致性回归脚本（`check_parity_runtime.py`）与单元测试（`test_*.py`）。[回归测试说明](tools/README_trace.md#runtime-regression-checks)列出了所需的本地文件和运行命令。

## 版权声明与致谢

《东方Project》与《东方幻想乡》版权归上海爱丽丝幻乐团（ZUN）所有。本项目为非官方同人移植，与原作者无关联。

- [ReC98](https://github.com/nmlgc/ReC98) — PC-98 原版反汇编与行为参考
- [thprac](https://github.com/touhouworldcup/thprac)（Ack / RUEEE / Touhou World Cup）— 练习模式界面布局、按键监视器及高级选项代码
- [ymfm](https://github.com/aaronsgiles/ymfm)（Aaron Giles）— YM2608（OPNA）FM/SSG 合成核心
- [Dear ImGui](https://github.com/ocornut/imgui) — 练习模式界面
- [SDL3](https://github.com/libsdl-org/SDL) — 窗口、输入与音频后端
- [eagler-touhou](https://github.com/Ritosa2333/eagler-touhou) — 浏览器输入和练习界面的[公共头文件](third_party/eagler-common/LICENSE)

完整许可文本见 `LICENSE` 与 `THIRD_PARTY_NOTICES.txt`。
