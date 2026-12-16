# 弾幕アマノジャク（TH143）

[适配检查](ADAPTATION.md) · [来源登记](../../docs/migration/th143.md)

TH143 普通版使用 C++/WebAssembly 游戏核心与 WebGL 渲染，接入共享启动器的资源安装、设置、文件管理、成绩矩阵及录像播放器。维护者：[Idle233333](https://github.com/Idle233333)。

在启动器设置中开启“测试版功能”后，游戏库才显示 TH143。

## 资源与音乐

通过「安装游戏」导入原版 `th143.dat` 和 `thbgm.dat`。游戏资源直接从 DAT 解码，音乐由共享导入器拆分并转换为十首 OGG。原版游戏文件、字体、存档和录像单独导入，不属于源码包。

「游戏设置 → 音乐」提供流式 OGG、全量解码 OGG和无音乐。循环起止点取自原版 `thbgm.fmt`，以采样点计算。流式播放只保留短时间的解码音频。

命令行转换同样接受原版文件：

```cmd
node ports/th143/tools/convert-music.mjs "path/to/th143.dat" "path/to/thbgm.dat" "output/music"
```

该命令需要 FFmpeg。输出 OGG 和包含输出校验值、采样率及循环点的 `loops.json`。死亡重试、通关后直接进入下一关时，同曲目继续当前进度，换曲目时才切换。

## 存档和录像

「文件管理 → 存档和配置文件管理」可导入、下载原版 `scoreth143.dat`。共享通关矩阵展示十日共 75 个场景的成绩。原版关卡预览文件 `scXX_YY.dat` 也可导入。

「游戏设置 → 存档与录像 → 录像管理」可导入原版 `.rpy`，按场景播放、暂停、重播、定位和调整播放速度。原版键盘操作录像保存为 `.rpy`；使用触控直接位移的录像保存为含位移扩展的 `.rpyx`，供网页版回放。

存档位于当前网站来源下的 `/savesth143` IndexedDB。独立录像播放器关闭 thprac。

## 操作与练习

键盘和手柄改键、触摸按键、直接拖动、缩放和音乐／音效音量使用 Launcher 的共享设置。启用 thprac 后，游戏内按 Backspace 打开原版 ImGui 练习菜单，F12 打开高级选项，练习界面随启动器选择中文、英文或日文。

## 构建

需要 Node.js 24、Python 3、Emscripten SDK 和启动器依赖。静态绑定还需要 CMake、Ninja 和带开发库的宿主 LLVM/Clang，主版本应与 Emscripten 使用的 Clang 匹配。下列命令在仓库根目录运行。

```sh
git submodule update --init -- common/third_party/thprac
cmake -S tools/cpp-hooks -B ../th143-hooks -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build ../th143-hooks
export TH143_HOOK_BINDER="$PWD/../th143-hooks/cpp-hooks"
npm ci --prefix ports/th143
node launcher/scripts/build-runtime.mjs --game=th143 --variant=normal --emsdk=/path/to/emsdk --python=python3
node launcher/scripts/package-runtime-release.mjs --games=th143 --th143-build=ports/th143/web --output=artifacts/th143-runtime-release
```

Windows 将 `TH143_HOOK_BINDER` 设为宿主 `cpp-hooks.exe` 的绝对路径。可将 `--python` 指向 Python 可执行文件。构建器使用共享入口传入的工具链、Python 与公共库路径；生成运行文件校验清单，交给标准 Runtime Release 打包。启动器依赖和前端构建按[参与开发](../../CONTRIBUTING.md)准备。

来源和验证范围见 [移植登记](../../docs/migration/th143.md)。
