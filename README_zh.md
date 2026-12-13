# th04-port

[English](README.md) | 简体中文

这是 PC-98 游戏《東方幻想郷 〜 Lotus Land Story》（TH04）的非官方移植，可以在 Windows 和浏览器中运行。

我们希望在今天的电脑上玩《幻想乡》时，体验能尽可能接近 PC-98 原作。我们尤其在意同样的操作能否得到同样的结果，比如一颗子弹在第几帧出现、擦弹是否计分、回放能否重现当时的操作。画面和声音也尽量按原作还原。

项目从 [eagler-touhou](https://github.com/Ritosa2333/eagler-touhou) 的 TH05 移植版起步。两作有不少相似之处，也有[具体差别](docs/TH05_TO_TH04_DELTA.md)。遇到拿不准的地方，我们会查 [ReC98](https://github.com/nmlgc/ReC98) 中 TH04 的反汇编，并在 DOSBox-X 里运行原版作对照。

目前可以玩一至六面和 Extra。灵梦和魔理沙各有 A、B 两种射击类型。移植版另加了分段练习和录像回放。

## 运行

仓库和试玩包都不含原版游戏资源。请自行准备以下两个文件，保留原文件名。

- `東方幻想.郷`
- `幻想郷ED.DAT`

如果想导入原版设置和高分榜，也可以一并放入 `MIKO.CFG` 和 `GENSOU.SCR`。

### Windows

如果使用 [Releases](https://github.com/the-hereafter/th04-port/releases) 中的 Windows x64 试玩包，请完整解压到可写目录，把原版文件放进包内的 `GENSO` 文件夹，然后运行 `th04-port.exe`。两个 DLL 请留在程序旁边。

也可以在启动时指定原版文件所在的目录。

```powershell
.\th04-port.exe --assets "C:\path\to\GENSO"
```

### 浏览器

打开游戏页面，选择或拖入原版文件，点击启动。浏览器会在本地保存资源和进度。再次游玩时请使用同一浏览器和网址，包括端口。清除站点数据也会清除存档。详见[浏览器版说明](docs/web.md)。

### 常用按键

| 按键 | 用途 |
|---|---|
| 方向键 / 数字小键盘 | 移动、选择 |
| `Z` / `J` / `Enter` / `Space` | 射击、确认 |
| `X` / `K` | 使用灵击、登记高分时退格 |
| `Shift` | 低速移动 |
| `Esc` | 暂停、返回 |
| 标题界面的 `P` / `R` | 练习、录像回放 |
| `F11` | 切换全屏（Windows） |
| `F12` / `Tab` | 练习高级设置、信息面板 |

## 和原版的差异

我们让原版和移植版从相同的初始条件出发，输入相同的按键，逐帧比较自机位置、敌弹、计分、随机数等数据。画面另外对照。

[Windows 版的一轮测试](tools/audit/fix-results-r10.md)共跑了 37 条单关路线，其中 19 条只测了开场。在这些路线中，我们检查的各项游戏数据都与原版一致。画面仍有差异，跨关状态的继承和结局演出也没有逐一核完。浏览器版与 Windows 版共用游戏逻辑，尚未做同等范围的逐帧验证。

如果遇到和原版不同的地方，欢迎在 [Issues](https://github.com/the-hereafter/th04-port/issues) 里告诉我们。请尽量写明版本、运行平台、机体、难度、关卡，以及当时做了什么。截图或 `.rpy` 回放也有帮助。请勿上传原版游戏文件。

## 从源码构建

在仓库根目录运行以下命令。

### Windows 版

需要 CMake 3.20 以上、Ninja、支持 C++17 的 MinGW-w64、Node.js 和 SDL3 MinGW SDK。将示例路径替换为本机 SDL3 的安装目录。

```powershell
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DTH04_SDL3_ROOT="C:/path/to/SDL3/x86_64-w64-mingw32"
cmake --build build --target th04-port -j
```

编译后运行 `build/th04-port.exe`。如果使用 `run_th04_port.bat`，把原版文件放在 `build/GENSO/`。

如需打包，在干净的 Git 工作区用 Python 3.10 以上版本运行 `python scripts/package-windows.py`。使用外部 SDL3 SDK 时，先设置环境变量 `TH04_SDL3_ROOT`。压缩包和 SHA-256 校验文件会写入 `dist/`。

### 浏览器版

需要 Node.js、Python 3 和已激活的 Emscripten SDK。

```powershell
node scripts/build-eagler.mjs
python scripts/serve-web.py
```

打开[本地页面](http://127.0.0.1:8044/)即可。

## 测试与对照

安装 NumPy 后，可运行 `python -B -m unittest discover -s tools`。运行游戏的[回归测试](tools/README_trace.md#runtime-regression-checks)还需要原版文件和参考录像。

- [逐帧对照方法与历次结果](tools/audit/README.md)
- [原版录制](tools/README_recorder.md)和[双窗对照](tools/README_side_by_side.md)
- [代码核对记录](docs/rec98-audit-status.md)和[第二轮复查](docs/rec98-audit-round2.md)

## 致谢与许可

《东方Project》和《东方幻想乡》原作版权归 ZUN 所有。本项目与原作者无关联。

感谢 ReC98 和 eagler-touhou 的作者与贡献者。练习界面参考了 [thprac](https://github.com/touhouworldcup/thprac)，音频合成使用 [ymfm](https://github.com/aaronsgiles/ymfm)，练习菜单使用 [Dear ImGui](https://github.com/ocornut/imgui)，Windows 版使用 [SDL3](https://github.com/libsdl-org/SDL)。

项目许可见 [LICENSE](LICENSE)。第三方代码的来源和许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) 和 [eagler-touhou 公共头文件许可](third_party/eagler-common/LICENSE)。
