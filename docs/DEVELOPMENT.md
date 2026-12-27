# th13 | 构建并验证多人版

[多人验证](#多人验证) | [普通版开发指南](../../th13/docs/DEVELOPMENT.md)

## 选中多人目标

在仓库根目录按[普通版容器说明](../../th13/docs/DEVELOPMENT.md#统一容器环境)准备镜像。容器命令需要 `--mp` 才会进入多人目录。验收命令要求明确指定模式。

```sh
ports/th13/tools/container.sh --mp pwd
bash tests/th13/gate.sh --mp
```

首条命令应输出 `/work/eagler-touhou/ports/th13-mp`。第二条命令构建 WASI 和 Web，运行多人套件并与[多人基线](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/th13-refactor-baseline-20261124/baseline_th13_mp.json)比较。加 `--browser` 可运行浏览器套件，需要 `th13-shot` 镜像、游戏资源和字体。

## Web 与录像对照

在仓库根目录按[共享构建指南](../../../docs/adaptation/build.md#准备)准备 SDK。通过启动器选择多人目标，让编译和组包使用同一份配方。

```sh
node launcher/scripts/build-runtime.mjs --game=th13 --variant=multiplayer --emsdk=/path/to/emsdk
```

加载成品后，房间应能预览和返回。只用容器的 `--mp` 选择工作目录，仍可能把多人程序打成普通包。安装启动器依赖后，运行 `node --test tests/th13/spectator.test.mjs` 可单独检查观战指令转发。此项使用模拟游戏，不能代替真实入房。

[打包脚本](../portable/package-eagler.mjs)列出发布文件。`web/sdl-runtime/th13-debug.html` 用于按游戏帧取像。直接调用调试接口会绕过浏览器计时，不能据此判断正常播放时的速度。

[录像验证器](../../th13/tools/replay-verifier/README.md)对比原版和无头运行时的逐帧输出。两版共用日版 1.00c 的[资源格式](../../th13/docs/ASSETS.md)、[录像格式](../../th13/docs/plans/replay.md)、[事件对照](../../th13/docs/plans/event-contract.md)和[成绩镜像布局](../../th13/docs/plans/scoredat.md)。这些说明记录原版数据与普通版核对方法。

## 多人验证

[合作指南](../../../launcher/content/MULTIPLAYER.md)面向玩家。跨作品的接入与验证见[联机适配](../../../docs/adaptation/multiplayer.md)。以下情况需要用 th13 的实际角色与资源核对。

- **单席对照。** 用同一段输入分别运行普通版和多人版的一个席位。[浏览器用例](../tests/multiplayer/browser/single-seat-equivalence.mjs)逐帧比较状态，也核对实际下载的程序。记录角色、场景和首个差异。比较只覆盖取样字段和时段。
- **灵界。** 分两局验证主动发动和撞弹触发的保护。两次都要看各席自己的射击、伤害与禁雷。保护结束时，只有触发保护的人承担死亡。共享槽每步只扣一次。挑战模式另验禁用灵界。参见[灵界用例](../../../tests/th13/multiplayer/native/m4_trance_test.cpp)。
- **拾取。** 交换收集绿灵的玩家，分别核对灵界期间各席拿到的炸弹碎片。另验灵界耗尽与拾取同一步，以及回滚改判拾取者的情况。
- **回滚与录像。** 用相同输入比较连续运行、纠正后的状态和回放。核对灵界发动者、共享槽、各席资源和退出保护。先看模拟状态，再核对音效是否重放、录像是否写到多人位置。两种运行一致只能说明这次纠正可复现。

[旧锁步实验](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/th13-mp-lockstep-determinism-20261125/README.md)记录当时的延迟注入和判定条件。复查旧录像时，先认清当时的玩法版本，尤其是 Boss 减伤方式。

## Windows 原生联机

使用 CMake 3.27 及以上配置 `ports/th13-mp`，提供 SDL3 3.2 及以上、SDL3_ttf 和 GLES 3 SDK 路径。GLES 复用 `OpenGL::GLES3`，`TH13_GLES_ROOT` 可指定自备 SDK，库目录按实际编译器架构选择。安装 libdatachannel 与 nlohmann_json，或以 `TH13_LIBDATACHANNEL_SOURCE` 指向含依赖的 libdatachannel 源码。共用传输显式链接系统线程；安装版 SDK 若导出 OpenSSL 依赖，也需提供相应开发包。

按[Windows 运行目录](../../../docs/adaptation/build.md#windows-运行目录)配置 GLES DLL 对并安装 `NativeRuntime` 组件，同时收集联网依赖。入口负责选择已链接的 GLES 驱动。资源目录放入解包的日版 1.00c 文件和原版 PCM `thbgm.dat`。

`th13-mp.exe --data-dir DIR --save-dir DIR --font FILE --room JSON` 使用房间服务已分配的席位或观战身份。JSON 的 `relay` 为本局连接地址，`setup` 为房间桥生成的 22 个字，观战时同时给出 `spectator` 身份。标题界面也可按 F8 打开房间文件，F9 离开对局。观战中 F10 暂停或继续，F11 回看五秒，F12 回到直播，F7 保存当前收到的录像。启动器接入和跨机器复测待做。

附加 `--replay FILE` 可打开对应房间保存的多人录像。`--room JSON` 提供录像的构建身份，回放按顺序读取全席确认输入。回放默认按 60 Hz 推进，附加 `--uncapped` 可全速验收。播放完成后输出消费帧数和末关编号。

附加 `--frame-times CSV` 可导出每次显示循环的实际工作耗时，包含网络轮询、输入、模拟和同轮补帧、提交画面及音频。加载与观战时间轴操作单独标记。[Windows 实机验收](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/th13-windows-native-20261128/README.md)

## Linux 原生联机

从同一 `ports/th13-mp` CMake 入口构建，命令行参数与 Windows 相同，可执行文件名为 `th13-mp`。已用 GCC 14、SDL 3.2.10、SDL_ttf 3.2.2、Mesa llvmpipe 和安装版 libdatachannel 0.24.6 构建。资源沿用原生 PCM 路径。[构建与房间记录](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/archive/native-platform-audit-20261130/README.md#th13-原生平台接入)

## 普通版修改同步

目录来源和接收方式见[普通版与多人版同步](../../../docs/adaptation/port-sync.md)。多人构建固定 `TH13_MULTIPLAYER=1`，thprac 接入在普通目录维护。

原生音频遵循[共用设备回调与生命周期](../../../docs/architecture/native-platforms.md#音频设备的线程与生命周期)。
