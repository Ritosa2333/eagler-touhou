# th04-port

[English](README.md) | 简体中文

《東方幻想郷 〜 Lotus Land Story》（TH04）的 Windows 和浏览器移植版。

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

### 可选音源：幺乐团的历史 1

使用含有清单及 22 首 Opus 录音的目录运行 `node scripts/stage-akyu.mjs "<TH04 web/bgm/akyu 目录>" --desktop`。脚本校验曲目并放到 `artifacts/runtime/akyu`。可选的 `--desktop` 参数会用 FFmpeg 转换桌面音源，生成的 `build/GENSO/akyu` 目录与两个游戏数据文件放在一起。

音乐室按 F5 或左右键切换 FM26、FM86 和已安装的幺乐团音源，按 F4 试听或停止。音源选择与设置页共用。

### 常用按键

| 按键 | 用途 |
|---|---|
| 方向键 / 数字小键盘 | 移动、选择 |
| `Z` / `J` / `Enter` / `Space` | 射击、确认 |
| `X` / `K` | 使用灵击、登记高分时退格 |
| `Shift` | 低速移动 |
| `Esc` | 暂停、返回 |
| 标题菜单 `Practice` / `Replay` | 方向键选择练习或回放，按 `Z` 或 `Enter` 确认。也可按 `R` 进入回放。 |
| 设置菜单中按 `Tab` | 切换 Main、Display 和 Sound 页面 |
| `F11` | 切换全屏（Windows） |
| `F12` / `Tab` | 练习高级设置、信息面板 |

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
