# thkkd（東方海恵堂）

[适配表](ADAPTATION.md) · [开发指南](docs/DEVELOPMENT.md) · [资源与打包](docs/packaging.md)

本目录提供東方海恵堂的 C++ / WebAssembly 单机移植，保留六面、EX、Omniverse、九种机体、原生菜单、存档与 Replay。游戏逻辑保持 60 Hz，接入启动器的键盘、手柄、触控、高刷新率和浏览器持久化存储。

## 构建网页程序

准备 Node.js 24、Bun 1.4.4、Python 3.14 和 Emscripten 6.0.9。EMSDK 可以指向已安装的 SDK；默认位置为仓库根目录的 `toolchains/emsdk`。从仓库根目录执行：

```powershell
bun install --cwd launcher --frozen-lockfile --ignore-scripts
python -m pip install -r ports/thkkd/scripts/web-requirements.txt
powershell -ExecutionPolicy Bypass -File ports/thkkd/scripts/build-site.ps1
node launcher/scripts/serve-static.mjs ports/thkkd/build/site 8174
```

打开 `http://127.0.0.1:8174/`，选择東方海恵堂。构建输出包含网站与运行程序，游戏资源由玩家本地导入。

## 原版资源

原版资源保留在本机，`assets/` 和 `content/` 均由 Git 忽略。在文件选择窗口同时选择原版 `dat.dxa`、`bgm.dxa`，或导入包含这两份文件的 ZIP。ZIP 中的文件可以位于根目录，也可以位于同一个单层游戏目录中：

```text
海惠堂资源.zip             海惠堂资源.zip
├─ dat.dxa                 └─ 海惠堂/
└─ bgm.dxa                    ├─ dat.dxa
                             └─ bgm.dxa
```

网页在本机解包、校验图片与声音，转换 WMV 视频并保存运行缓存。首次准备可能需要较长时间，界面显示当前资源进度。安装完成后再次启动复用缓存，资源内容留在浏览器中。资源功能与网站其他作品一致，提供导入、安装和清理。

## 存档与录像

原版五份 DAT 存档及 `config.txt` 可一次选择多份导入，也可导入存档 ZIP；核对文件后统一确认覆盖。导出文件名为 `thkkd-save.zip`。录像工作台支持同时导入多份 `.rpy` 或录像 ZIP，并自动分配空闲文件名。标准 8 向操作与触控自由坐标等扩展移动均统一保存为 `.rpy`，支持在游戏内 Replay 菜单与网站录像工作台直接读取播放，同时兼容旧版 8 向 `.rpy`。

游戏详情页直接读取本地原生存档，展示九种机体在 Easy、Normal、Hard、Lunatic、Extra 的通关进度，区分续关通关与不续关通关。导入存档或退出游戏后，可用进度表的“刷新”按钮重新读取。

Omniverse 录像在游戏内 Replay 菜单和网页录像工作台中，均按文件保存的 Boss 编号恢复挑战，并按录制机体选择对应符卡。

默认方向键移动、Z 射击或确认、X Bomb 或取消、Shift 低速、Esc 暂停；暂停时 R 重开。网页对话支持 Z、Enter、Ctrl 和触控确认。输入映射与录像规则见开发指南。

## 源码与依赖

游戏逻辑在 `src/core`，显示计算在 `src/render`，浏览器后台在 `src/platform/web` 与 `web`；构建入口位于 `scripts`。字体、解包和媒体转换组件见 [THIRD_PARTY.md](THIRD_PARTY.md)。
