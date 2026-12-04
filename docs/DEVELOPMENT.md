# th13 开发指南

## 总体架构

- **行为还原**：原版 th13.exe（v1.00c）经 Ghidra headless 反编译导出函数候选与调用图；还原后的 C++ 落在 `web/cpp/game/`，按子系统推进（RNG → 帧循环 → ANM VM → ECL VM → 敌/弹/道具 → 自机 → 神灵/灵界系统）。
- 游戏层有三个编译目标。
  1. Emscripten 和 SDL3 网页运行时由 `portable/build.mjs` 构建。
  2. `portable/build-harness.mjs` 构建 WASI 无头程序，供 oracle 对照与 CI。
  3. Windows 与 Linux 的 SDL3 宿主与网页共用联机帧推进、回滚、观战、录像和场景切换。
- **Oracle 对照**：Unicorn 无头模拟原版 EXE（桩掉 Win32/D3D），以录像驱动逐帧导出状态池，与 harness 输出逐字段比对，首个分歧即回归定位点。原版二进制与 oracle 轨迹只在开发期使用，不进网页构建。
- **地址锚点**：`web/cpp/rebuild/AddressMap.hpp` 登记每个子系统的原版入口，供 oracle 与回归脚本引用。
- **呈现**：画面只在动画帧回调内提交。窗口尺寸为零时保留待提交帧，帧缓冲首次作为绘制目标绑定时检查完整性；页面带 `?glDebug=1` 时每次呈现后读取 GL 错误码。画布上下文属性集中在 `web/sdl-runtime/context-attributes.mjs`。打包入口是 `portable/build-eagler.mjs`（`build.mjs` 加 `package-eagler.mjs`）；目录型运行时的文件清单由 `package-eagler.mjs` 与产品目录的 `runtimeAssets` 共同维护，改清单时两处一起改。

## 统一容器环境

网页和 WASI 的工作流在标准容器内进行（本地 podman 与 GitHub Actions 共用本目录 `container/Dockerfile`，多阶段：base → tools → dev → ci / shot）。Emscripten 端口缓存经 `EM_CACHE` 落工作区卷（`.cache/emscripten`），跨容器运行复用。

仓库内自带 Dockerfile，克隆 monorepo 后即可直接使用（无需外部包装）：

```sh
# 仓库根目录下：
podman build --target dev -t th13-dev --build-arg DEV_UID=$(id -u) --build-arg DEV_GID=$(id -g) ports/th13/container
podman run --rm --userns=keep-id -e HOME=/home/dev -it -v "$PWD:/work:Z" -w /work/eagler-touhou/ports/th13 th13-dev bash
# 单命令（构建/测试）：
podman run --rm --userns=keep-id -e HOME=/home/dev -v "$PWD:/work:Z" -w /work/eagler-touhou/ports/th13 th13-dev bash -lc 'node portable/build.mjs'
```

工具链版本（构建时固定）：Node 22 / Emscripten 6.0.9 / wasi-sdk 34 / Ghidra 12.1.3 / Temurin JDK 21。

开发工作区另有外层 `Makefile` 包装上述命令（`make image / shell / exec-port CMD='…'`），并管理原版资源与 thtk 临时构建；工作区顶层的 `games/`（原版资源）与 `artifacts/`（大体积产物、Ghidra 导出、参考视频帧）不入库。thtk 以临时克隆方式构建、用后清理。

## 原版资源准备

```sh
make extract   # 解包 th13ogg.7z → games/th13/，生成 SHA256 清单与版本判定
```

原版目录包含 `th13.exe`、`th13.dat`、`thbgmogg.dat`（OGG 音乐版）。资源提取（ECL/ANM/STD/msg dump）由 thtk 完成；dump 文本属开发期对照证据，落**工作区** `artifacts/reference/dumps/`（不入库），格式版本结论记录在 `docs/ASSETS.md`。

## Windows 原生联机

使用 CMake 3.27 及以上配置 `ports/th13-mp`，提供 SDL3 3.2 及以上、SDL3_ttf 和 GLES 3 SDK 路径。GLES 复用 `OpenGL::GLES3`，`TH13_GLES_ROOT` 可指定自备 SDK，库目录按实际编译器架构选择。安装 libdatachannel 与 nlohmann_json，或以 `TH13_LIBDATACHANNEL_SOURCE` 指向含依赖的 libdatachannel 源码。共用传输显式链接系统线程；安装版 SDK 若导出 OpenSSL 依赖，也需提供相应开发包。

按[Windows 运行目录](../../../docs/adaptation/build.md#windows-运行目录)配置 GLES DLL 对并安装 `NativeRuntime` 组件，同时收集联网依赖。入口负责选择已链接的 GLES 驱动。资源目录放入解包的日版 1.00c 文件和原版 PCM `thbgm.dat`。

`th13-mp.exe --data-dir DIR --save-dir DIR --font FILE --room JSON` 使用房间服务已分配的席位或观战身份。JSON 的 `relay` 为本局连接地址，`setup` 为房间桥生成的 22 个字，观战时同时给出 `spectator` 身份。标题界面也可按 F8 打开房间文件，F9 离开对局。观战中 F10 暂停或继续，F11 回看五秒，F12 回到直播，F7 保存当前收到的录像。启动器接入和跨机器复测待做。

附加 `--replay FILE` 可打开对应房间保存的多人录像。`--room JSON` 提供录像的构建身份，回放按顺序读取全席确认输入。回放默认按 60 Hz 推进，附加 `--uncapped` 可全速验收。播放完成后输出消费帧数和末关编号。

附加 `--frame-times CSV` 可导出每次显示循环的实际工作耗时，包含网络轮询、输入、模拟和同轮补帧、提交画面及音频。加载与观战时间轴操作单独标记。[Windows 实机验收](../../../archive/th13-windows-native-20261128/README.md)

## Linux 原生联机

从同一 `ports/th13-mp` CMake 入口构建，命令行参数与 Windows 相同，可执行文件名为 `th13-mp`。已用 GCC 14、SDL 3.2.10、SDL_ttf 3.2.2、Mesa llvmpipe 和安装版 libdatachannel 0.24.6 构建。资源沿用原生 PCM 路径。[构建与房间记录](../../../archive/native-platform-audit-20261130/README.md#th13-原生平台接入)

## 行为还原节奏

每个子系统三重门：Ghidra 参考 → oracle 比对绿灯 → `node --test`。恢复顺序：

1. RNG 与帧计时
2. ANM 虚拟机（动画脚本）
3. ECL 虚拟机（敌机脚本）
4. 敌人 / 弹幕 / 道具管理器
5. 自机
6. th13 特有：神灵收集、灵界 Trance、Overdrive
7. Boss / 符卡 / 全 Stage 通关

### 数值语义纪律（继承参考工作流 machine.hpp + softfloat 的教训）

原版以 MSVC x87 80 位中间量运算，移植侧 SSE2 语义默认不一致。已发生的修正（wrap_angle 每步落 f32、SquareSumRoot 单舍入链、圆周模式插值角维、floor 量化）全部属于此类。规则：

- 新子系统凡涉及**双精度链、超越函数、连加累乘后单次取整**的路径，先写 oracle 用例锁定原版结果，再落 C++；必要时引入 x87 语义助手（参照 ports/th10 的 `web/cpp/rebuild/machine.hpp` + softfloat extF80 子集），不逐例手修散落各处
- 遇到「分歧在数值第 N 位小数」类对齐失败，优先怀疑 x87/SSE 差异，其次才是逻辑错误

### 与静态重编译路线的关系（混合升级预案）

参考工作流（th10）采用机械静态重编译 + 渐进类型化替换的双层形态（`rebuild/` 与 `game/` 并存）。本项目当前为 clean-room + oracle 验收路线，Stage 1 事件流已逐字节对齐证明可行；若后续关卡/Boss 重符卡段频繁卡在浮点或边界语义，启动最小转译层（页级翻译仅覆盖卡住的函数，与 `game/` 并存），向参考工作流的混合形态收敛。

## 源码不写注释

多人版目录与普通版执行同一条规则：源码、脚本、测试、页面与配置文件不带注释，依据写进提交说明和测试。工具与豁免范围见[普通版开发指南](../../th13/docs/DEVELOPMENT.md)“源码不写注释”。

```sh
ports/th13/tools/container.sh --mp bash -lc 'node tools/no-comments.mjs'
```

`tests/no-comments.test.mjs` 把规则纳入门槛。`shell.mjs` 的观战生成块与 `common/browser/spectator-playback.mjs` 逐字节一致，原样保留，由 `tests/contracts/spectator-bridge.test.mjs` 守住。

## 测试

```sh
node --test tests/*.test.mjs   # 仓库内单元测试（rng / ecl / ui / replay）
bash tests/ui/run.sh           # UI 基座六套件（输入/调度/ANM 句柄/HUD/标题/暂停/对局）单独运行
node portable/build-harness.mjs && node --experimental-wasi-unstable-preview1 tools/run-harness.mjs   # WASI harness（RNG 冒烟）
node --experimental-wasi-unstable-preview1 tools/run-harness.mjs stage1   # stage1：st01 跑 3600 帧，事件流落 web/artifacts/wasi/stage1-events.jsonl（契约见 docs/plans/event-contract.md）
node --experimental-wasi-unstable-preview1 tools/run-harness.mjs replay games/replays/th13_udSr01.rpy   # 录像解码 + 逐帧输入注入（格式见 docs/plans/replay.md）
```

ECL 全局变量证据使用普通版 `tools/oracle` 生成的 `stage-gvars.json`；两侧的
`tests/ecl/ecl_stage_gvars_oracle_test.cpp` 断言同一份 setup、94 个整型读与
94 个浮点读，以及 −9944 距离与负 id 两组变体。

## 同帧取像（golden 对拍）

```sh
# 工作区根：th13-shot 镜像内驱动（先 node portable/build.mjs 出产物）
make shot CMD='node eagler-touhou/ports/th13/tools/shot-frames.mjs'
```

链路：th13-debug.html 回放会话直入对局 → `th13_debug_frame` 固定 1/60 确定性帧泵 →
按 golden 游戏帧号跳帧导出 `artifacts/reference/golden/ours-frame-*.png` →
双会话确定性自检 → 合成 `side-by-side.png`。量测与阈值判定：
`python3 scripts/visual_diff.py --golden artifacts/reference/golden --ours <移植帧目录>`
（帧文件需按 `frame_%06d.png` 命名，驱动产物改名复制即可）。

## 普通版修改同步

目录来源和接收方式见[普通版与多人版同步](../../../docs/adaptation/port-sync.md)。多人构建固定 `TH13_MULTIPLAYER=1`，thprac 接入在普通目录维护。

原生音频遵循[共用设备回调与生命周期](../../../docs/architecture/native-platforms.md#音频设备的线程与生命周期)。
