# th04-port

[English](README.md) | 简体中文

《東方幻想郷 〜 Lotus Land Story》（TH04）的 Windows 和浏览器移植版。

从标题菜单的 **Practice** 可以直接练习指定难度和首领阶段，**Replay** 可以从录像中的指定关卡开始播放。游戏提供日语、英语、简体中文和繁体中文。进入 **Option** 后，在第一页的 **Language** 切换语言。

下面介绍当前源码的功能。上游已发布的试玩包可能不含全部改动。

## 运行

仓库和试玩包都不含原版游戏资源。请自行准备以下两个文件，保留原文件名。

- `東方幻想.郷`
- `幻想郷ED.DAT`

在本地构建网页版时，可运行 `node scripts/build-eagler.mjs --assets=/path/to/GENSO`，也可把两个文件放到 Git 忽略的 `resources/` 目录。未提供资源时只构建运行时。

如果想导入原版设置和高分榜，也可以一并放入 `MIKO.CFG` 和 `GENSOU.SCR`。

### Windows

如果使用 [Releases](https://github.com/the-hereafter/th04-port/releases) 中的 Windows x64 试玩包，请完整解压到可写目录，把原版文件放进包内的 `GENSO` 文件夹，然后运行 `th04-port.exe`。两个 DLL 请留在程序旁边。

也可以在启动时指定原版文件所在的目录。

```powershell
.\th04-port.exe --assets "C:\path\to\GENSO"
```

### 浏览器

打开游戏页面，选择或拖入原版文件，点击启动。浏览器会在本地保存资源和进度。再次游玩时请使用同一浏览器和网址，包括端口。清除站点数据也会清除存档。详见[浏览器版说明](docs/web.md)。

## 练习与录像

### 练习指定阶段

1. 在标题菜单选择 **Practice**。选关时按上下键选关、左右键切换难度。Extra 的难度固定，切回普通关卡会恢复之前的难度。
2. 选择起点，可以从关头开始，也可以直接练习道中首领或首领的指定阶段。按需调整残机、灵击、灵力和梦点等初始值。梦点滑条范围为 0 到 7，默认是 0。
3. 实战中按 `Tab` 查看按键、剩余时间和血量详情。四面魔理沙的魔球、六面幽香的十字各有独立血量。平时看血条上的分界和倒计时即可。

练习中的 **MISS 按中弹计数**。例如，中弹后成功发动决死灵击，残机不会减少，但仍记一次中弹。二面首领练习保留了对话前的第一颗子弹。

### 保存和播放

正篇中按 `Esc` 可以继续、重新开始、保存录像后退出或直接退出。想看某一面时，在标题菜单选 **Replay** 或按 `R`，左右键切换列表，上下键选录像，按 `Z` 或 `Enter` 确认，再选择要播放的关卡。

**确认续关或启用过即时辅助后，本局不能再保存或导出录像。** 中途关掉辅助也不会恢复保存资格；请关掉辅助后重新开局。只查看 `Tab` 信息或打开辅助面板不会禁用录像。正篇录像与实玩一样，每面开始时梦点归零；练习录像保留设定值。

## 显示与声音

在 **Option** 按 `Tab` 切换页面。菜单、对话、结局和音乐室等使用所选语言，右侧计分面板保留原版日文。字体在运行时加载，详见[多语言说明](docs/localization.md)。

| 画面选项 | 新存档默认值 | 效果 |
|---|---|---|
| 判定点 | 开启 | 按住 `Shift` 低速移动时显示自机判定点 |
| 碰撞箱 | 关闭 | 可改为只显示自机或显示全部 |
| 平滑 | 开启 | 在逻辑帧之间补间自机、弹幕和背景滚动，保留精灵贴图的像素边缘 |
| 闪烁 | 减弱 | 白闪和飞溅火花以 50% 不透明度显示，保留灵击立绘、命中爆炸和自机无敌闪烁 |
| 网页画面比例 | 16:10 | 按原版 640×400 的比例在窗口内尽量放大，也可选 4:3、16:9 或拉伸铺满 |

声音页可分别调整音乐和音效音量。音乐室底部的 `F4` 和 `F5` 也可以直接点击。音乐室与声音设置共用音源选择。

### 可选音源：幺乐团的历史 1

使用含有清单及 22 首 Opus 录音的目录运行 `node scripts/stage-akyu.mjs "<TH04 web/bgm/akyu 目录>" --desktop`。脚本校验曲目并放到 `artifacts/runtime/akyu`。可选的 `--desktop` 参数会用 FFmpeg 转换桌面音源，生成的 `build/GENSO/akyu` 目录与两个游戏数据文件放在一起。

无需额外录音即可使用 FM26 和 FM86。仓库不含幺乐团录音。

## 常用按键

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
| 游戏中的 `Tab` | 切换详情与按键显示 |
| `Backspace` / `F12` | 切换左上角辅助面板 / 打开高级设置 |
| 游戏中的 `F1` 至 `F7`、`U` | 依次切换无敌、锁残、锁梦点、锁灵击、锁火力、锁时、自动灵击、敌人无敌 |
| 音乐室中的 `F4` / `F5` | 试听或停止 / 切换音源，也可用左右键切换音源 |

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

如需跳过文件选择页，构建后把两个原版文件放入 `build/GENSO/`，运行 `python scripts/play-local.py` 或在 Windows 上双击 `run_web_local.bat`。直启页使用 8045 端口，与 8044 页面的浏览器存档相互独立。

## 测试与对照

安装 NumPy 后，可运行 `python -B -m unittest discover -s tools`。运行游戏的[回归测试](tools/README_trace.md#runtime-regression-checks)还需要原版文件和参考录像。

- [逐帧对照方法与历次结果](tools/audit/README.md)
- [原版录制](tools/README_recorder.md)和[双窗对照](tools/README_side_by_side.md)
- [代码核对记录](docs/rec98-audit-status.md)和[第二轮复查](docs/rec98-audit-round2.md)

## 致谢与许可

《东方Project》和《东方幻想乡》原作版权归 ZUN 所有。本项目与原作者无关联。

感谢 ReC98 和 eagler-touhou 的作者与贡献者。练习界面参考了 [thprac](https://github.com/touhouworldcup/thprac)，音频合成使用 [ymfm](https://github.com/aaronsgiles/ymfm)，练习菜单使用 [Dear ImGui](https://github.com/ocornut/imgui)，Windows 版使用 [SDL3](https://github.com/libsdl-org/SDL)。

移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPLv3](LICENSE)。第三方代码的来源和许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) 和 [eagler-touhou 公共头文件许可](third_party/eagler-common/LICENSE)。
