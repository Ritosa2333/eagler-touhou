# 东方兽王园 TH19

TH19 的 C++ / SDL3 / WebAssembly 实现，提供独立浏览器入口与 Eagler Touhou 总仓库适配。普通版和双人对战版共用源码、独立打包，游戏逻辑和原生菜单在浏览器本地执行。

启动器将 th19 普通版与双人对战入口列为抢先体验内容，通过共用测试功能开关显示，使用现有 Runtime、资源、存档和 Relay 流程。

[开发与构建](docs/DEVELOPMENT.md) | [旁观与扩展录像](docs/REPLAY.md) | [适配检查](ADAPTATION.md)

## 运行

普通版和双人对战版均使用原版 **1.10c** 游戏数据。

保留已有 `content/` 和 `runtime/` 时，运行 `npm start` 或双击“启动兽王园.bat”，访问 `http://127.0.0.1:8130/`。

## 源码

- `web/cpp/game/`：游戏逻辑、ECL、弹幕、对战和检查点。
- `web/cpp/sdl/`：原生菜单、画面、音频、存档与导出接口。
- `web/sdl-runtime/`：Runtime 协议、输入、资源、WebRTC 与回滚驱动。
- `portable/`：SDL/GLES 渲染、共享接口兼容头和 Runtime 打包。
- `scripts/`：编译、完整性检查和本地服务。
- [总仓测试](../../tests/th19) 包含源码、网页、原生与房间回归。

`content/`、`fonts/`、`runtime/`、编译缓存与打包输出由 Git 忽略。源码包与 Runtime 包分别交付；原版游戏数据、音乐和字体由使用者提供。

## 构建

设置 `TH19_EMSDK` 后运行 `npm run build`，再运行 `npm run package:runtime` 与 `npm run package:multiplayer`。在总仓检出目录的 `ports/th19` 中运行 `npm test` 检查源码行为，运行 `npm run check` 校验本机游戏资源与运行文件。完整步骤见开发指南。

在仓库根目录复验联机帧主控时，先按[启动器指南](../../launcher/docs/DEVELOPMENT.md)安装依赖，供站点冻结测试调用。设置 `TH19_EMSDK` 后运行以下命令。普通包和多人包复用同一套游戏核心。多人包另带 `th19-frames.wasm`，房间开始时按清单核验。单独的普通包不带该模块。完整源码的默认 `runtime/` 目录同时提供单人页和多人页。

```sh
export TH19_BUILD_DIR="$PWD/artifacts/th19/objects"
export TH19_TEST_RUNTIME="$PWD/artifacts/th19/multiplayer"
TH19_OUTPUT_DIR="$PWD/artifacts/th19/normal" node ports/th19/scripts/build-runtime.mjs --release
TH19_PACKAGE_DIR="$TH19_TEST_RUNTIME" node ports/th19/portable/package-eagler.mjs --multiplayer
node tools/ports/required-tests.mjs tests/th19
```

`--package-only` 会对照 `th19-frames-build.json` 校验帧模块的输入以及这次构建的游戏加载器、游戏模块和帧模块。缺件或不一致时重新编译，再打包。浏览器测试入口为 [双席选角与录像](../../tests/th19/network-selection-browser.mjs)、[结算后回放](../../tests/th19/replay-after-result-browser.mjs) 和 [暂停、结算与对话](../../tests/th19/netplay-ui-browser.mjs)。这些测试需要本机原版数据、`TH19_BROWSER` 指向浏览器、`TH19_TEST_URL` 指向已启动的本地 `tests/harness.html`。

复验原生与浏览器混合房间时，先安装 Relay 依赖和 Playwright Chromium，在本机为 `ports/th19-mp` 启用测试和 WebRTC。运行 `cmake --build <构建目录> --target th19_rtc_room`。测试使用本机回环地址，核对有序输入、双方各自先退时的正常离场通知，以及数据通道意外中断时的错误。此项无需原版数据。


[游戏单元测试](../../tests/th19/source/game.test.mjs) 使用 C++17 编译器，可通过 `CXX` 指定。若设置 `TH19_TEST_ARCHIVE` 指向本机合法取得的 `th19.dat`，同一命令还会直接读取选角动画、消弹、动物灵、阿燐和典的脚本样本。可在仓库根目录运行 `node tools/ports/required-tests.mjs tests/th19/source/game.test.mjs -t network-touch` 单查输入。

[浏览器用例](../../tests/th19/browser) 通过作品的本地服务器访问同一来源的 `/tests/harness.html`。在 `ports/th19` 运行 `TH19_HOST=127.0.0.1 npm start`，备好独立版 `runtime/`、`content/th19.dat` 和 `content/msgothic.ttf`。在总仓设置 `TH19_BROWSER` 后运行 `node tests/th19/browser/network-touch-browser.mjs` 或 `node tests/th19/browser/selection-render-browser.mjs`。默认地址是 `http://127.0.0.1:8130/tests/harness.html`，可用 `TH19_TEST_URL` 覆盖。
