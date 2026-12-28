# th128 单机开发

[作品入口](../README.md) | [历史验收记录](../../../archive/port-verification-20261229/th128.md) | [单机验证范围](STATUS.md)

`ports/th128` 是单机源码目录。C++ 核心负责固定步进、关卡、原版菜单和录像。浏览器 Runtime 负责画面、音频和输入。Launcher 管理导入、会话和退出。本作使用启动测试模式，常规站点构建不自动发布。

## 构建与组装

使用 Node.js 24 和已激活的 Emscripten 4.0.22。可用 `TH128_EMCC` 指向 SDK 中的 `upstream/emscripten/emcc.py`，可用 `TH128_PYTHON` 选择 Python。在本作目录运行以下命令。

```sh
node tools/package-launcher-runtime.mjs --print-inputs
node tools/build-runtime.mjs
node tools/package-launcher-runtime.mjs --output=build-eagler
```

编译把核心、文件哈希和源码清单写入 `site/runtime`。可用 `TH128_CORE_OUTPUT` 选择单独的核心站点目录，再以 `--assets=<核心站点目录>` 组装。组装器验证收据和两个 Core 文件的字节；新编译的收据还必须匹配当前 C++ 源码和编译选项。`--output` 指向尚不存在的目录。

维护者可以使用验收过的 Core127 站点输入组装，不需要重新编译它。完整 Core 收据、WASM 与 Runtime 清单身份见[单机验收记录](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/archive/th128-launcher-review-20261121/README.md)。按构建流程复核入口和实际使用的生成物，勿将原游戏数据作为核心构建输入。启动器准备步骤见[本地开发](../../../launcher/docs/DEVELOPMENT.md)和[启动与资源](../../../docs/adaptation/runtime.md)。

## 本机验证

在启动器中启用测试作品，按[资源导入步骤](WEB_DELIVERY.md)打开 th128。确认标题、声音和输入正常。退出后应回到启动器，再打开时应沿用原安装。

## 排查暂停和菜单声音

从作品目录运行下列命令。切换菜单或替换暂停界面后，先前的异步回调不应再写入新界面。这组检查模拟设备和存储，实机声音需另听。

```sh
node tests/pause-owner/check.cjs
node tests/pause-callback/check.cjs
node tests/pause-callback/controller-owner-actions.cjs
node tests/menu-audio-gate/check.cjs
node tests/menu-audio-gate/waiting-entry.cjs
node tests/menu-audio-gate/blocked-resume.cjs
node tests/menu-audio-gate/composition.cjs
```

## 复查旧录像与接关

原作资源、录像和本机请求文件由复查者自备。按样例说明核对版本和资源，使用获准的新输出目录，保留原始结果。第一条命令只校验输入，第二条运行接关场景。将 `request.json` 换成对应样例的请求文件。

```sh
node tests/original-replay-compatibility/run.mjs request.json --verify-inputs
node tests/gameover-continue/check.cjs request.json
```

[录像样例](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/original-replay-compatibility/README.md)和[接关样例](https://github.com/Ritosa2333/eagler-touhou/blob/c1e6a0df9ed94fd88f7c6c50248d378163d610ef/ports/th128/tests/gameover-continue/README.md)列出各自的运行版本与输入条件。
