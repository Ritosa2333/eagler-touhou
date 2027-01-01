# 東方怪綺談 · uth05win for Eagler

Windows 原生版和 Web 版共用 C++ 游戏逻辑、插值渲染和练习器。Web 版接入当前 Eagler 启动器的资源包、存档、输入、语言和 Replay 协议。

- 原版与 thprac 使用同一程序，Web 版由启动器的 thprac 按钮开启和关闭。
- 游戏和练习界面均支持简中、繁中、日文和英文。
- uth05win 原版 SE 音效，PR #143 的原版 BGM 与“幺乐团专辑版”；Music Room 保留 TH01–05 的 107 首曲目。
- 原生 Replay 和触控位移记录，支持启动器的录像工作区。

[构建与开发](docs/DEVELOPMENT.md) | [适配表](ADAPTATION.md) | [上游说明](README-UPSTREAM.md) | [练习功能](PRACTICE.md)

## Windows 原生版

在本目录用 MinGW-w64、CMake、Ninja、Python 3 和 SDL3 构建。将 CMAKE_PREFIX_PATH 指向 SDL3 的 MinGW SDK。已有本机资源包时，用 Node.js 22 解包：

```powershell
cmake -S . -B artifacts/native -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH=C:/SDL3/x86_64-w64-mingw32
cmake --build artifacts/native
node scripts/prepare-desktop.mjs artifacts/content/th05.data artifacts/native
./artifacts/native/uth05.exe
```

也可按[原版文件清单](portable/Game.cpp)直接放入数据、音乐驱动和练习贴图，并提供 se/s01.wav 至 s15.wav。运行时从程序所在目录读取，存档写入 save/。Alt+Enter 切换全屏，F12 打开练习器，退格键切换工具面板。平滑与减闪在 Option 的显示页切换。原生版直接播放 PMD 和 WAV，音频实现来自 TH04 移植版，见 [第三方声明](desktop/NOTICE.txt)。

源码来源为 [Goan114/uth05win-vibe](https://github.com/Goan114/uth05win-vibe)，音频与资源分离方案参考 [PR #143](https://github.com/Ritosa2333/eagler-touhou/pull/143)。移植代码 © 2026-2027 Eagler Touhou 贡献者，采用 [GPLv3](LICENSE)。原版资源由使用者提供，制备结果与下载缓存写入被忽略的 `artifacts/`。

[原生多人版](../th05-mp/README.md)在 `ports/th05-mp` 独立开发，普通版修复沿目录历史同步。
