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

键盘和手柄改键、触摸按键、直接拖动、缩放和音乐／音效音量使用 Launcher 的共享设置。启用 thprac 后，游戏内按 Backspace 打开原版 ImGui 练习菜单，F12 打开高级选项，练习界面使用中文。

## SDL 原生宿主

Windows 和 Android 与 Web 一起使用 `cpp/core/BootRuntime.cpp`。SDL 宿主接收 `--archive`、`--content`、`--save`，可选传入 `--music-dir`、`--no-music`、`--touch-config`、`--always-hitbox`、`--no-vsync` 和 `--limit-presentation-to-60`。Web 和原生版在通关后把该局脚本捕获的预览写入存档目录下的 `scXX_YY.dat`，重新进入场景选择时按已通关记录读回。播放录像不会覆盖预览。原生版未接入 Web 的练习菜单和独立录像播放器。

构建时会嵌入本作已有的资源、场景、录像、存档和文字模块。QuickJS-NG 仅运行这些固定模块。离线构建可向 CMake 传入 `-DFETCHCONTENT_SOURCE_DIR_TH143_QJS=/path/to/quickjs-0.12.1`。内核版本、源包摘要见 [CMakeLists.txt](CMakeLists.txt)，许可随运行时安装。Android 使用[公共入口](../../common/android/)选择 `th143`。

桌面需要 CMake 3.27、SDL3、SDL3_image、SDL3_ttf、FreeType 和 GLES 3。在仓库根目录运行以下命令可编译宿主并独立验证解码和拍照。测试用几何色块检查旋转、跨边界取样、叠加界面、预览和重试清理，并由 Web 读回合成成绩、通关预览和触控录像。测试无需原作数据，覆盖范围不包括零售关卡或原版程序对新存档的读取。

```sh
cmake -S ports/th143 -B artifacts/th143-native -G Ninja
cmake --build artifacts/th143-native --target th143
cmake --install artifacts/th143-native --prefix artifacts/th143-install --component NativeRuntime
cmake -S tests/th143 -B artifacts/th143-check -G Ninja
cmake --build artifacts/th143-check --target th143-native-test
node --test tests/th143/scene-preview.test.mjs
node tests/th143/native-check.mjs artifacts/th143-check/th143-native-test artifacts/th143-install
```

## Web 构建

需要 Node.js 24、Python 3、Emscripten SDK，以及启动器和本作的依赖。在仓库根目录运行：

```sh
npm ci --prefix ports/th143
node launcher/scripts/build-runtime.mjs --game=th143 --variant=normal --emsdk=/path/to/emsdk --python=python3
node tests/th143/web-preview.mjs ports/th143/web
node launcher/scripts/package-runtime-release.mjs --games=th143 --th143-build=ports/th143/web --output=artifacts/th143-runtime-release
```

浏览器检查通过正式页面验证 WebGL 拍照、预览文件读回和错误数据拒绝。可用 `EAGLER_CHROME_PATH` 指定本机 Chromium。Windows 可将 `--python` 指向 Python 可执行文件。构建器使用共享入口传入的工具链、Python 与公共库路径；生成运行文件校验清单，交给标准 Runtime Release 打包。启动器依赖和前端构建按[参与开发](../../CONTRIBUTING.md)准备。

来源和验证范围见 [移植登记](../../docs/migration/th143.md)。
