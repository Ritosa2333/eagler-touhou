# 网页单机开发

本作使用 Emscripten 6.0.9 将 C++ 核心与显示计算编译为 WebAssembly，通过共用启动器接入资源管理、文件工具、输入设置和 Replay 工作台。代码分层见 [架构说明](architecture.md)，项目接口状态见 [适配表](../ADAPTATION.md)。

## 构建与运行

准备 Node.js 24、Bun 1.4.4、Python 3.14 和 Emscripten 6.0.9。SDK 默认位于根目录的 `toolchains/emsdk`，也可通过 EMSDK 指向已有安装。从仓库根目录执行：

```powershell
bun install --cwd launcher --frozen-lockfile --ignore-scripts
python -m pip install -r ports/thkkd/scripts/web-requirements.txt
powershell -ExecutionPolicy Bypass -File ports/thkkd/scripts/build-site.ps1
node launcher/scripts/serve-static.mjs ports/thkkd/build/site 8174
```

打开 `http://127.0.0.1:8174/`。构建结果位于 `build` 和 `runtime`；`build-site.ps1 -SkipCompile` 复用已编译 WASM 并刷新浏览器代码。只构建游戏程序可运行 `node ports/thkkd/scripts/build-eagler.mjs`。编译固定使用 `-fno-fast-math -ffp-contract=off` 和原 24 位有效数规则。

本作按需参与构建，站点脚本显式选择 `thkkd` 并使用 `--test-build=1` 组装验证站点，游戏 Runtime 模式为 `normal`。默认全作品发布流程沿用已有游戏清单。

## 热路径、渲染架构与录像修复

单机 Runtime 沿用 `r10` 去冗余同步与页／span 索引的基础上，在 `0bb68017`（r13）、`548d4d6e`（r14）、`059f9e26`（r15）与 `d4ba4044`（r16）完成了原生 C++ 渲染与问题修复：

- **热路径与渲染管线**：正式 WASM 启用 `-O3 -fno-exceptions -fno-rtti`（`NativeRenderDialogue.cpp` 为 `-O1`，全系列保留 `-fno-fast-math -ffp-contract=off`），摘除 `DisplayState`（25 MB 每帧快照）与两套 x86 虚拟机，改由 `NativeDisplayRuntime.hpp`、`NativeHotRender.hpp` 与 `RenderQueue.hpp` 直接读取核心状态，配合 WebGL2 `glDrawArraysInstanced`、常驻 `2048x2048` 字形图集（GBK/UTF-8 双解码）、`DirectInput.hpp` 固定输入槽与 C++ 实体增量插值推进；
- **音频、视频、字体与回放修复**：`platform.mjs` 为局内 BGM 建立独立增益并在加载时同步 `videoWidth`/`videoHeight` 与首帧视频元数据；`WebHost.cpp` 与 `text.mjs` 统一 GBK 测宽与默认字号透传；`shell.mjs` 补齐 `replayBridge` 的 `relocate`／`audioState` 修复录像管理重播与暂停静音；
- **决死窗口低速位补全（r16，`d4ba4044`）**：`ReplayGameplayInput.hpp` 在进入决死窗口（`memory.word(0xa8cd68) == 1`）且处于实时录制（`replay_variant && memory.word(0xb4310c) == 0`）时，在 `dead_return` 提前返回前仍读取 `slow_binding` 并写入低速位（`slow * 128u`）到 `0xb43108`，使按住低速决死时的录像、子机与后续逻辑分支同实时游玩一致，回放模式不改写旧 `.rpy` 原字节；详见[r16 交付记录](../../../archive/thkkd-singleplayer-r16-20261130/README.md)。
- **局域网非安全上下文、移动端小字与扩展 `.rpy` 统一格式（r17～r18，`7e0befef`、`dc5582d5`）**：`replay.mjs` 与 `launcher` 补充纯 JS SHA-256、`randomUUID` 与 `serviceWorker` 判空以兼容 `--lan` HTTP 非安全上下文；`text.mjs` 调整小字最低字重（`>= 400`）、非抗锯齿笔画平滑保留与 `edge + 4` 边距修复 Boss 战黄色小字显示；`WebHost.cpp` 移除 `0x40e6b0` 局内自由移动提示并在 `.rpy` 末尾原生 62 字节前以 `THKKDM1\0` 二进制扩展块同步保存与读取触控轨迹；详见[r18 交付记录](../../../archive/thkkd-singleplayer-r18-20261201/README.md)。

说明：由于渲染批处理与输入采样已从 JS 辅助函数下沉至 C++（`RenderQueue.hpp`、`DirectInput.hpp`），旧版单元回归文件 `tests/extensions.test.mjs` 与 `tests/high-refresh.test.mjs` 中针对原 `input.motion()`／`renderer.circle()` 接口的 9 条前端断言尚待同步重构。

## 资源与显示

网页导入两份独立 DXA 文件或原版 ZIP。启动器的 `thkkd-original`、`thkkd-dxa` 和 `thkkd-image` 模块读取 DXA v3/v4，按 `launcher/src/launcher/thkkd-original-assets.json` 校验 327 项内容，生成 301 项运行资源。这份清单由启动器统一维护，支持只检出启动器与公共目录的前端构建。原始图片与遮罩生成 PNG，四段 WMV 使用仓库内的专用 FFmpeg 内核在本机转为 VP8 WebM，MP3 和 WAV 使用原字节。游戏资源保留在本机被忽略的 `assets` 或 `content` 中。

转码内核的固定来源、组件和 Windows 便携重建入口见[构建说明](../../../launcher/third_party/thkkd-video/README.md)。普通网站构建直接使用已登记的 JS/WASM，游戏核心编译器保持 Emscripten 6.0.9。

`prepare-assets.py` 用于生成本机显示与性能对照测试的 DATA；正式网站构建使用玩家导入流程。字体与转换依赖见 [THIRD_PARTY.md](../THIRD_PARTY.md)，透明混合、字体参数和 DPI 适配见 [RENDERING.md](RENDERING.md)，批量绘制与性能测量见 [PERFORMANCE.md](PERFORMANCE.md)。

## 输入、存档和 Replay

标准操作使用原输入逻辑；触控移动在原移动结果与碰撞之间应用，并量化为 24 位有效数。扩展录像记录各原生游标上的实际坐标，实际使用无限速移动时在扩展标志位记录标记（`flags & 1`），游戏内不额外叠加顶部文字提示。

标准 8 向与扩展移动录像统一使用 `.rpy` 后缀：扩展 `.rpy` 在原生输入流（`count` 字节）与原版 62 字节尾部之间嵌入 `THKKDM1\0` 二进制扩展块（4B `version=1`、4B `flags`、4B `motionCount` 与每条 20B 的 `(uint32 cursor, float64 x, float64 y)`）。因原版 62 字节尾部仍保持在文件末尾，游戏内 Replay 菜单列表与启动器录像工作台均可直接识别、加载并播放，同时完整兼容旧版 8 向 `.rpy`。播放器按原生 `cursor + 1 == count` 停止条件报告结束，播放、暂停、快进和定位共用原生状态机。

Omniverse 回放在共用原生载入流程中，用录像尾部第 5 个 DWORD 的 Boss 编号恢复菜单选关，再初始化对应挑战。恢复限定于难度 5、关卡 7、编号 0～7，覆盖游戏内 Replay 菜单、网页工作台及扩展录像。Practice 返回后沿用原残机和 Bomb 数量的行为保持原样。

原生存档、配置与录像写入关闭后同步 IndexedDB。游戏文件通过共用启动器导入导出，存档与录像均支持多选。存档批次核对目标文件后统一确认覆盖并重启校验；录像批次在同一个文件会话中预留空闲名称，再写入和刷新工作台。原作 Practice 与 Omniverse 保留在游戏菜单内，MIDI、语言包和通用 THPrac 按产品登记范围显示。

详情页使用启动器的 `thkkd-progress` 解析器读取 `th_kaikeidou01.dat`：前 56 字节是键位与设置，随后为五难度、三角色、三武器、七关的 DWORD 进度。Easy～Lunatic 读取第六面结果，Extra 读取第七面结果，数值 1 为续关通关，2 为不续关通关。读取使用只读事务，页面刷新与原存档写入相互独立。

## 验证

```powershell
node --test ports/thkkd/tests/extensions.test.mjs
bun run --cwd launcher test:repository tests/test-thkkd-original.mjs tests/react-validation-paths.test.mjs
python -X utf8 -B ports/thkkd/tests/test_release_source_inventory.py
python -X utf8 -B ports/thkkd/tests/test_replay_reference.py
python -X utf8 -B ports/thkkd/scripts/test-omniverse-clear.py
node tools/ports/check.mjs --game=thkkd --variant=normal
```

浏览器检查使用 CHROME_PATH 指定 Chromium 系浏览器，默认使用 Edge。`production-driver.mjs` 驱动正式游戏卡片、启动按钮和 Runtime；测试输出写入 `build`，执行记录放入仓库的 `archive`。默认使用临时浏览器配置；需要串行复用已安装资源时，THKKD_TEST_PROFILE 指向专用测试目录。

`original-import-browser.mjs` 用 `--dat=路径 --bgm=路径` 或 `--zip=路径` 检查真实文件选择器、安装、开局和离线复用。`files-ui-browser.mjs` 检查存档与录像导入导出，`flow-browser.mjs` 检查原生录像保存与持久化，`system-browser.mjs` 检查机体、关卡入口和媒体，`dialogue-browser.mjs` 检查对话操作，`playback-cadence-browser.mjs` 检查播放、暂停与快进。

`replay-regression-browser.mjs --url=站点 --replays=本机录像目录 --output=结果目录` 对完整原版录像逐步核对游标、随机数和对象摘要。数学或核心状态调整时，使用 `build-eagler.mjs --probe`、`verify-wasm.py --archive=本机采样目录 --all` 和相关浏览器录像回归。原始采样与录像作为本机验证输入保留。

录像载入或选关变更运行 `node ports/thkkd/tests/replay-entry-browser.mjs --replay=本机Omniverse录像 --output=结果目录`。该脚本使用 normal Runtime 和独立后台浏览器，检查两个入口的八挑战、三角色，Practice 残留选项、普通／练习／EX 载入、编号边界、扩展录像，以及指定原生录像的连续播放、定位重开和结束。资源默认复用 `build/web-content/thkkd.data`，可用 `--data=路径` 指定；用 `--runtime=路径` 检查交付包中的 Runtime。

`verify-wasm.py` 核对 EXE、DXA、录像和原始采样哈希，逐区域重建固定基准并比较候选输出。结果默认写入新的 `build/verification` 目录，也可用 `--output=新目录` 指定；`--case=corpus-05 --inject=1:player:20` 注入候选残机字段差异，用于验证首个差异采样帧、字段与字节偏移的报告。当前基准按实际采样帧比较，原始输入保持固定。

`input-adaptation-browser.mjs` 检查原生触控位移、低速、复活、Bomb 与共用按钮；`progress-browser.mjs` 检查本地通关进度；`package-adaptation-browser.mjs` 检查更新中断、恢复和用户数据；`audio-adaptation-browser.mjs` 检查 MP3 错误与音效时延；`presentation-adaptation-browser.mjs` 检查九机体显示、只读绘制及四种刷新率调度。上述脚本接受 `--url=站点 --profile=专用浏览器目录 --output=结果目录`。`flow-browser.mjs --gamepad` 或 `--free-touch` 检查实际输入录制与原生保存流程，通过 `THKKD_SITE_URL`、`THKKD_TEST_PROFILE`、`THKKD_TEST_OUTPUT` 指定环境。

字体覆盖检查先安装 `tests/font-requirements.txt`，再运行 `python -X utf8 -B ports/thkkd/tests/font-coverage.py --output=ports/thkkd/build/font-coverage.json`。该检查汇集核心文本、显示常量和网页标记，核对随包 WOFF2 的字符映射。

高刷显示修改运行 `node --test ports/thkkd/tests/high-refresh.test.mjs`，并按影响范围选择 `high-refresh-browser.mjs`、`normal-cadence-browser.mjs` 和 `presentation-adaptation-browser.mjs`。前者对比 r7 像素、GPU 几何和缓冲复用；后两者覆盖正式帧循环与录像的刷新率调度。`normal-cadence-browser.mjs --data=本机测试DATA` 复用已经准备的素材，模拟 60～360 Hz 与显示限频开关。

辅助对象池的定点显示检查先运行 `node ports/thkkd/scripts/build-eagler.mjs --presentation-probe`，再运行 `presentation-probe-browser.mjs --url=站点 --profile=专用测试目录`。诊断入口复用正式游戏与显示代码，测试驱动按请求提供诊断模块；状态写入接口由诊断构建提供，normal Runtime 保持正式入口。纯显示修改复用已核对的核心、原版基准和资源转换结果，测试组合与范围见[高刷验收](../../../archive/thkkd-high-refresh-20261127/README.md)。

## 本地交付

`python -X utf8 -B ports/thkkd/scripts/release-web.py --site ports/thkkd/build/site --output ports/thkkd/dist/版本目录` 生成源码 ZIP 和本地网站 ZIP，并核对构建身份、文件清单、哈希。双击本地网站目录中的“启动海惠堂.cmd”启动浏览器服务器；它使用 Node 托管相同的网页程序。具体规则见 [packaging.md](packaging.md)。

## 专用视频内核回归

`video-transcode-browser.mjs --assets=原版视频目录 --baseline=旧内核目录 --output=结果目录` 使用原编码参数完整转换四段视频，记录耗时、WASM 线性内存容量、进度与取消／错误重试；再加 `--fixed-clock=1` 生成固定时钟输出，使用 `video-compare.py --real=真实时钟结果 --fixed=固定时钟结果 --output=比较.json` 完整解码、比较时间戳和画面，并核对耗时预算。固定时钟用于统一 libvpx realtime 的自适应速度选择，实际导入沿用浏览器真实时钟。

`original-import-browser.mjs --controlled=1 --interrupt=1` 额外覆盖 Service Worker 接管后的 Blob Worker、转换中刷新重试、视频播放、安装后刷新和离线复用。视频内核改动运行此专项、六份长录像、适配模块、打包与项目接口检查；参考[单机转码验收](../../../archive/thkkd-video-core-20261127/README.md)。

`installed-resource-browser.mjs --url=测试站点 --profile=旧版测试配置副本 --reference=r9` 检查沿用旧版已安装 DATA、启动当前 Runtime、刷新和转码 Worker 按需加载；测试配置使用独立副本。
