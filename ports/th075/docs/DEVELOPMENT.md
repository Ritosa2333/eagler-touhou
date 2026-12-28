# 萃梦想普通版开发

从仓库根目录运行，使用显式 Emscripten SDK：

```sh
npm run build:runtime -- --game=th075 --variant=normal --emsdk=/path/to/emsdk
node ports/th075/portable/package-eagler.mjs
node --test tests/th075/*.test.mjs
```

源码位于 `web/cpp/`，浏览器 Shell 位于 `web/sdl-runtime/`。构建输出到本作 `web/artifacts/sdl3/`，打包输出到 `build-eagler/`。启动器与构建工具统一来自本仓库。

同屏验收复用正式包的输入桥和启动器改键。指定同一套 `EMSDK`，安装启动器依赖并准备 Chromium。诊断入口在同一份引擎上读取两席输入，使用合成配置验证按下、释放、失焦和重新映射。正式包拒绝诊断导出。

```sh
node ports/th075/web/scripts/build-sdl.mjs --release --eagler --test-harness
node tests/th075/local-seats.mjs ports/th075/build-eagler ports/th075/web/artifacts/sdl3
```

设置 `WASI_SDK_ROOT` 后运行 `node tests/th075/animation-presentation.mjs`，同时核对普通版与多人版的登场、击倒和定格动作。

原生源码、渲染器头文件和 `portable/input/KeyboardMap.inc` 共同参与编译输入身份核对，修改按键映射后会重新编译对应程序。

私有素材通过 `portable/prepare-content.mjs --assets=/path/to/assets --output=/path/to/output` 准备。该输入包含已提取的原版资源和音乐，生成结果保持本地。

玩家从启动器导入原版时，共用 `launcher/src/launcher/retail-package.mjs` 将 `th075.dat` 和 `th075b.dat` 转为独立 `.z`，音乐 `th075bgm.dat` 可选。普通版与多人版从 Host 挂载共享的 `msgothic.ttc`、`unifont.otf`，通过 `common/include/eagler/text/RuntimeFontRaster.hpp` 按实际用字栅格化并缓存。Runtime 打包时生成 CP932 编码表，作品的 `TextRaster` 负责原有字距、换行与渐变。旧 DATA 中的字形位图库不参与加载。翻译包使用 `th075-localization/2` 保存私有码到 Unicode 的映射，引用共享 Unifont 或包内的合法字体文件。旧位图字库语言包需要从翻译源重新构建，与新 Runtime 一起更新。

正式发布的 `GameDirectories.th075` 指向本作原版资源或准备目录，配置格式见 `launcher/tools/maintainer/release-input.example.json`。

独立 `.z` 的转换和完整资源清单见[完整资源目录](../../th075-mp/docs/DEVELOPMENT.md#完整资源目录)。普通版、多人版和录像共用同一 Package Store，首次读取时下载并校验，后续读取复用缓存。旧 DATA 在启动或导入时转换，成功提交新安装后回收。缓存与下载选择接口见[游戏 Package](../../../launcher/package/README.md#th075-逐文件资源)。

`web/reference/release-acceptance.json` 保存原始验收的哈希与路径。构建将历史 `th075_web/` 映射到 `web/`。Eagler 的 SDL 与文字栅格适配层按当前源码登记构建输入，其余历史输入按原始身份核验。源码清单随本次检查输出到 `artifacts/validation/ports/`。

共享字体的普通版、房间预览、冷启动和画面对照见[字体验收记录](../../../archive/th075-runtime-fonts-20261204/README.md)。

普通版与 MP 分别编译和验收，见[历史验收记录](../../../archive/port-verification-20261229/th075.md)。

## 共享录像播放器

`replay/*.rep` 沿原生录像目录读取，通过 `playback` 命令接入启动器的录像工作区。普通版与 MP 共用 [`ReplayPlayback.hpp`](../web/cpp/sdl/ReplayPlayback.hpp) 的解析、分段选择和逐帧接口，调度与音频门控复用 `common/browser/local-replay-native.mjs`。播放器支持暂停、调速和跳转，向后跳转重开原生回放。进度以 60 Hz 逻辑帧计数，每帧对应双方两份录入。
