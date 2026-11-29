# TH11 开发指南

构建先串行准备 SDK 中的 SDL 与字体依赖，再并行编译游戏源码；本地对象缓存与 SDK 缓存独立维护。

当前适配记录见[TH11 适配表](../ADAPTATION.md)。以下命令从仓库根目录运行，示例使用 PowerShell。

## 构建并在 Launcher 启动

需要 Bun 1.4.4、Node.js 22.18 以上、Python 3、Emscripten SDK 6.0.9 和 `ffmpeg`。原版目录需含 `th11.dat`、`thbgm.dat`；`EAGLER_FONT_ROOT` 指向含 `cp932.bin` 的目录。

```powershell
bun --bun run --cwd launcher install:locked # 仅首次安装
node launcher/scripts/prepare-th11-content.mjs --original='C:\Games\TH11' --output='ports/th11/assets-ogg'
$env:EAGLER_FONT_ROOT='C:\local-content\th11-fonts'
$env:EAGLER_TH11_CONTENT_DIR=(Resolve-Path 'ports/th11/assets-ogg').Path
$env:EAGLER_DEVELOPMENT_VANILLA_FONT='common\fonts\msgothic.ttc'
$env:EAGLER_DEVELOPMENT_UNICODE_FONT='C:\local-content\fonts\unifont-15.1.05.otf'
$env:EAGLER_DEVELOPMENT_GAMES='th11'
node launcher/scripts/build-runtime.mjs --game=th11 --variant=normal --emsdk='C:\tools\emsdk'
node ports/th11/portable/package-eagler.mjs
bun --bun run --cwd launcher build
npm --prefix launcher run dev:workspace
```

普通版启用 `thcrap`、`thprac`。内容在 `ports/th11/assets-ogg/`，含 `th11.data` 和 `music/`；SDL 编译产物在 `ports/th11/web/artifacts/sdl3/`，Runtime 包在 `ports/th11/build-eagler/`。Launcher 地址为 <http://127.0.0.1:8130/>。

## 源码与验证

游戏和 SDL 宿主位于 [`web/cpp/`](../web/cpp/)；共享渲染、输入和多人代码位于 [`portable/`](../portable/)。原版路径见 [`target.json`](../web/target.json)。

| 验证类别 | 先准备的输入 | 命令与产物 |
| --- | --- | --- |
| WASI 源码模块 | Node.js 22.18 以上；WASI SDK 34.0 安装目录 | 设置 `$env:WASI_SDK_ROOT='C:\tools\wasi-sdk-34.0-x86_64-windows'`，运行 [cpp/build.mjs](../web/scripts/cpp/build.mjs)：`node ports/th11/web/scripts/cpp/build.mjs`。产物：`ports/th11/web/artifacts/cpp/game-core-test.wasm`、`game-core-test-build.json`。 |
| Ghidra 分析输入 | TH11 原版 EXE；Ghidra 12 与 JDK 21 安装目录 | 设置 `$env:TH11_DECOMP_TOOLS='C:\tools\decomp'`，运行 [analyze.mjs](../web/scripts/cpp/analyze.mjs)：`node ports/th11/web/scripts/cpp/analyze.mjs`。产物：`ports/th11/web/artifacts/cpp/analysis/jp/functions/004298c0.asm`。 |
| 原版 C++ 对照 | 上述 WASI 模块与分析文件；`target.json` 指定的 TH11 EXE/DAT；`ports/th11/web/reference/native/unicorn-bounded.wasm`；Windows GDI；Node 依赖 `@alexaltea/unicorn-js@2.1.4`、`koffi@3.2.1` | 首次运行 `npm install --prefix ports/th11/web --no-save --package-lock=false @alexaltea/unicorn-js@2.1.4 koffi@3.2.1`；之后运行 `node --test ports/th11/web/tests/cpp/*.test.mjs`。 |

原版文件放在 `ports/th11/[th11] 东方地灵殿 (汉化版+日文版)/`，文件名和版本须与 `target.json` 一致。源码或测试输入变更后，先重建 WASI 模块，再运行对照测试。

## 用原版 Demo 核对逻辑

准备日文版 v1.00a 的 `th11.exe`、`th11.dat`，以及 WASI SDK 34.0 和 THTK 12 的 `thdat`。校验器按[样本清单](../tools/replay-verifier/corpus.json)检查身份，再比较轨迹。以下命令从仓库根目录运行。

```powershell
$original = 'C:\Games\TH11'
$work = Join-Path ([System.IO.Path]::GetTempPath()) ('th11-replay-' + [guid]::NewGuid())
$env:WASI_SDK_ROOT = 'C:\tools\wasi-sdk-34.0-x86_64-windows'
$env:TH11_CORE_TEST_OUTPUT = Join-Path $work 'build'
$env:TH11_CORE_TEST_FILE = Join-Path $env:TH11_CORE_TEST_OUTPUT 'game-core-test.wasm'
$demos = Join-Path $work 'demos'
New-Item -ItemType Directory -Path $demos | Out-Null
Push-Location -LiteralPath $demos
try {
    thdat -x 11 (Join-Path $original 'th11.dat') demo3.rpy demo2.rpy demo1.rpy demo0.rpy
    if ($LASTEXITCODE -ne 0) { throw 'Demo 提取失败' }
} finally {
    Pop-Location
}

node ports/th11/web/scripts/cpp/build.mjs
if ($LASTEXITCODE -ne 0) { throw '候选构建失败' }
node ports/th11/tools/replay-verifier/capture-candidate.mjs --lane quick --original $original --demo-dir $demos --output "$work/captures"
if ($LASTEXITCODE -ne 0) { throw '候选轨迹采集失败' }
node ports/th11/tools/replay-verifier/run-gate.mjs --lane quick --capture-root "$work/captures" --report "$work/comparison.json"
```

候选用四份 Demo 的真实输入重放，对比仓库已采集的原版轨迹。一次通过的样本分别比较了 3,878、4,963、4,444 和 4,764 个逻辑帧，涵盖分数与资源、玩家、随机数和实体状态。构建记录和候选轨迹记录了 WASM 的 SHA-256。浏览器画面、音频和输入设备各有独立验收。
