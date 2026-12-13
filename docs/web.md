# TH04 浏览器版

浏览器版与 Windows 版共用游戏逻辑，优先保持相同输入下的判定、计分、随机数消耗和回放结果。保留 640×400 渲染和 4:3 显示。若实测出现性能问题，先定位浏览器端的耗时，再用相同输入核对改动前后的画面和逻辑。Windows 的逐帧对照结果仅适用于其测试构建。

在仓库根目录使用 Node.js、Python 3 和已安装并激活的 Emscripten SDK。PowerShell 示例（如已设置 EMSDK，略过第一行。本次验证使用 Emscripten 7.0.5）：

```powershell
$env:EMSDK = 'C:\path\to\emsdk'
node scripts/build-eagler.mjs
python scripts/serve-web.py
```

浏览器打开 http://127.0.0.1:8044/ ，选择或拖入「東方幻想.郷」与「幻想郷ED.DAT」，点击启动以解锁声音。可一起导入 MIKO.CFG 与 GENSOU.SCR。原版配置与成绩用于初始化，已有的移植版存档优先。使用相同浏览器配置和相同源（含端口）即可再次启动。清除资源缓存只移除原版文件，清除站点数据会同时丢失存档。原版文件不上传，部署时只需 artifacts/runtime 目录，入口为 th04.html。远程部署请使用 HTTPS 以启用 AudioWorklet。

方向键移动，Z 确认与射击，X 使用炸弹，Shift 低速，Esc 返回。标题菜单选择 Practice 进入练习，按 R 进入回放。F1–F7 与 U 切换练习辅助，F12 打开高级选项。使用辅助会按引擎规则限制保存回放。网页可在正常游戏中保存当前回放，导入与导出 .rpy，并按关卡选择播放。请在退出前点击保存进度并等到保存成功提示。

## 桌面接口与替换范围

以下名称来自 desktop/desktop_host.hpp，命名空间为 th04_desktop。Web 不链接 desktop_host.cpp、audio_driver.cpp、SDL、GDI 或系统 OpenGL。

| 桌面符号 | 浏览器实现 |
| --- | --- |
| NowMs, ReportError | Emscripten 计时与模块错误回调 |
| CreateWindowAndGL, DestroyWindowAndGL, GetGLProcAddress, GetDrawableSize, SwapWindowBuffers, ToggleFullscreen | portable/Platform.cpp 与 Graphics.cpp 复用 GLES2，640×400 帧缓冲保留逻辑坐标 y=40…439。CSS 在容器内按 4:3 居中，网页负责全屏与帧调度 |
| OpenAssetPath, OpenAssetFile | web/data.mjs 在 IndexedDB 缓存原版文件，启动时写入 MEMFS 的 /data。仅在构建副本启用两个可选文件的读取并改用 fopen。web/storage.mjs 将 IDBFS 挂到 /savesth04 |
| InitAudio, ShutdownAudio, LoadEfcBank, LoadPmdSong, AudioPlay, AudioPause, AudioResume, AudioStop, AudioMeasure, AudioSetVolume, AudioFadeOut, AudioPlaySe | web/audio.mjs 管理 AudioContext，传送 DAT 内 PMD 和 MIKO.EFC。AudioWorklet 独占 th04-opna.wasm，使用 desktop/web_opna.cpp 调用原有 pmd_synth.cpp 与 opna_chip.cpp，每次合成最多 128 帧立体声 |
| RasterTextRgba | web/font-cells.mjs 按需缓存 8×16 半角与 16×16 全角字形，游戏文字与练习器共用。portable/UI.cpp 在首次显示时上传练习字形。 |

本地直启（run_web_local.bat，端口 8045）从 build/fonts 读取 msgothic.ttc 和 unifont.otf。8044 页面可在选择游戏文件时一同选择这两份字体，仅用于当前页面。未提供时使用系统字体。字体文件不打进 runtime。

游戏本体的日文使用独立的 2048×2048 PC-98 点阵字库。直启版和桌面版可从游戏资源目录（本机为 build/GENSO）读取 anex86.bmp，桌面版也可通过 TH04_PC98_FONT 指定路径。8044 页面可在启动前导入 font.bmp 或 anex86.bmp。未提供点阵字库时继续使用动态字体。练习器的四语言字体独立于此设置。

练习选关页用上下键选关、左右键切换难度，也可点击难度两侧的箭头。选中 Extra 时难度固定，回到普通关卡后恢复之前的选择。

## 构建与自测

保留 ports/th05 的 th05_* 导出名。主模块为 th04.mjs 与 th04.wasm，另有 th04_wheel 用于练习菜单滚动，th04_replay_mask 用于通过原生解析器列出可播放关卡。入口 web/shell.mjs 连接输入、时钟、音频、存档与回放。游戏源文件由 prepare-source.mjs 暂存至 artifacts/source。默认使用 third_party/eagler-common 中取自 eagler-touhou 的四个公共头文件，可用 EAGLER_COMMON_ROOT 指向上游 common 目录。TH04_OUTPUT 指定输出目录，TH_BUILD_JOBS 指定并发数。manifest.json 和 runtime-files.json 供后续启动器接入使用。

保持服务器运行，在另一终端执行：

```powershell
python -m pip install playwright
python -m playwright install chromium
python scripts/check-web.py --assets 'C:\path\to\GENSO' --screenshots build/webshots
```

测试采用临时浏览器配置，仅读取原版文件。可加 --channel chrome 使用本机 Chrome。调试入口 ?debug=1 会暴露 window.th04 用于检查引擎、音频和文件系统。
