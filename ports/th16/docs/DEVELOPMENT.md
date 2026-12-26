# th16 | 开发与验证

## 环境与原版

在主仓根目录准备 `games/th16/original/`，放入日文 v1.00a 的 `th16.exe`、`th16.dat` 与 `thbgm.dat`。逐个核对[原版文件记录](../web/target.json)里的大小与 SHA-256。反编译导出只校验可执行文件，不能代替另两个文件的核对。

以下命令在仓库根目录运行。[容器脚本](../container/podman.sh)首次运行会按 [Dockerfile](../container/Dockerfile) 构建开发镜像。容器挂载仓库，输出保留在本机。先导出对照资源，再跑测试。

```bash
bash ports/th16/container/podman.sh bash ports/th16/tools/thtk-dumps.sh
bash ports/th16/container/podman.sh bash ports/th16/tests/run.sh
```

[测试脚本](../tests/run.sh)构建 `tests/build/harness` 并运行 Node 用例。看报告里的样本名和跳过原因。缺原版文件时，即使测试进程成功退出，也可能没有比较任何一帧。

查原版调用关系时运行 `bash ports/th16/container/podman.sh node ports/th16/web/scripts/cpp/analyze.mjs`。按[地址表](../web/cpp/rebuild/AddressMap.hpp)到 `artifacts/th16/decomp/jp/functions/` 找对应的 C 和汇编文件。

## 还原函数

在地址表登记原版入口与实现。先用原版函数或录像记录相同输入下的状态与画面，再比较改动后的结果。历史调查见[分区与调用关系](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/ports/th16/docs/DECOMP.md)。

若轨迹逐帧偏移，核对单精度运算顺序、角度归一化次数，以及玩法和绘制各自取随机数的顺序。网页与 WASI 构建用 `-ffp-contract=off` 保留乘法和加法各自的舍入。遇到原版 x87 指令，单独对照结果。

## 网页构建

在仓库根运行以下命令，生成 `ports/th16/web/artifacts/sdl3/` 下的网页程序和 `ports/th16/web/artifacts/wasi/` 下的命令行程序。

```bash
bash ports/th16/container/podman.sh bash -lc 'cd ports/th16 && node portable/build.mjs && node portable/build-harness.mjs'
```

### 独立试玩

把自备的 `th16.dat` 放入 `ports/th16/web/sdl-runtime/assets/`。在仓库根目录另开一个终端，执行以下命令。

```bash
cd ports/th16/web
python3 sdl-runtime/serve.py 8446
```

打开 <http://127.0.0.1:8446/sdl-runtime/th16-dev.html>。服务会把当前目录作为站点根目录，并监听所有 IPv4 接口。仅在受信任的网络运行。若页面返回 404，确认启动目录是 `web/`。若网页能打开但程序加载失败，检查 `artifacts/sdl3/th16-sdl.mjs`、Wasm 和 `sdl-runtime/assets/th16.dat`。

### 主启动器

在仓库根目录运行 `bash ports/th16/container/podman.sh bash -lc 'cd ports/th16 && node portable/package-eagler.mjs'`。启动器使用 `ports/th16/build-eagler/` 里的 `th16.html` 及运行文件清单。检查[网页入口](../web/sdl-runtime/shell.mjs)实际收到的语言和资源。存档位于 `/savesth16/` 下对应的 `jp` 或 `chs` 目录。

## 原生桌面版

从仓库根目录进入 `ports/th16`。桌面程序需要 CMake 3.27 或更新版本、Ninja、SDL3 与 SDL3_ttf 3.2 或更新版本，以及 GLES3 和 EGL。其他平台的构建目录见[共享预设](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/common/cmake/NativePresets.json)。

```bash
cmake --preset native
cmake --build --preset native
ctest --test-dir ../../artifacts/native/th16/native --output-on-failure
```

[内核测试](../tests/native/CoreTests.cmake)使用仓库里的样本。只测内核时在配置命令加 `-DEAGLER_BUILD_SDL_HOST=OFF`。要测音频设备，保留桌面程序，并在配置时加 `-DTH16_TEST_CONTENT=<资源目录>`。目录内要有 `th16.dat`、`thbgm.dat` 和存放 OGG 的 `music/`。

### 运行

在 `artifacts/native/th16/native/` 中找到 `th16` 程序。运行时用 `--data-dir` 指定资源目录，用 `--save-dir` 指定独立存档目录。

| 参数 | 内容 | 缺省来源 |
| --- | --- | --- |
| `--data-dir` | `th16.data`（启动器数据包）或 `th16.dat`、`thbgm.dat`、`thcrap/th16/` 语言包 | 程序目录下的 `assets/` |
| `--save-dir` | `scoreth16.dat`、`th16.cfg`、`replay/th16_XX.rpy` | SDL 平台偏好目录 |
| `--font` | ＭＳ ゴシック（`msgothic.ttc`） | 数据目录 → 其 `fonts/` → Windows 系统字体 |
| `--font-map` | CP932 → Unicode 表，`node common/tools/cp932.mjs <数据目录>/fonts/cp932.bin` 与 Web 打包用同一生成器 | `--font-map` 或数据目录 |
| `--music-dir` | OGG 乐曲目录，`thbgm.dat` 缺席时的声源 | 数据目录的 `music/` |

将 `.rpy` 拖进窗口后，从标题菜单的 Replay 进入。做自动对照时，用 `--replay FILE` 直接开始。可加 `--uncapped` 全速播放。读完输入后，`TH16_REPLAY_END` 给出关卡、帧号和游戏内部分数。显示分数是内部分数的十倍。

回放时加 `--frame-times CSV` 记录每帧的逻辑与绘制、呈现和音频耗时。帧时文件不能与输入录像重名。核对回放是否读完，再比较同样的关卡范围和 `active_gameplay` 标记。不要将暂停和加载时间计入实战帧。

## 绘制对照

### 对照一段实战

[长程测试](../tests/draw-long.test.mjs)逐段检查[参考集](../tests/golden/draw-long.json)。从 `from` 开始，缺省从第一帧开始。若标了 `exit_frame`，末帧取退出前一帧，否则取 `frames`。播放请求的长度可能大于实际比较长度。

先在仓库根目录完成环境准备。以下命令用固定样本核对第一面开场。在 [原版采集工具](../tools/oracle/verify-long-draw.py)里，`--resume` 只会复用来源和哈希核验通过的采集结果。首次复核保留原参考。确认新采集的来源和输入后，才用 `--update` 更新通过比较的段表。

```bash
bash ports/th16/container/podman.sh python3 ports/th16/tools/oracle/verify-long-draw.py --case-regex '^st1-easy-reimu-spring-idle-23000$'
```

对照绘制调用时，结构和顺序应一致。顶点可能在量化后相同而原值不同。要证明逐位一致，另看比较器里的 `bit-identical`、`quantized` 和单边缺帧数。重采绘制不会重做玩法状态摘要。带 `state_digests` 的样本还要通过玩法状态核对。

### 定位首次差异

先用 [draw-compare.py](../tools/oracle/draw-compare.py) 的 `--frames 起帧-止帧` 缩小范围，再分别用 `--dump oracle` 和 `--dump port` 对照纹理、视口、绘制顺序和顶点。批量绘制可能推迟到下一次回调才提交，回调地址只说明提交时机。

- 在 640×480 逻辑画布里，内部场地左边缘是 128，合成后是 32。先确定坐标属于哪个渲染目标，再查自机弹回收、背景裁剪或淡出。
- 符卡练习重开时用 `--track-music` 跟踪当前曲目。确认背景音乐只启动一次，再比较曲名条和画面。
- 对照 VM 状态时，从同一装载检查点开始。用 `TH16_VM_DUMP` 选择出错帧。对照原版日文文字时，用 `title-oracle.py --text` 检查帧号、CP932 字节和位置。

[旧版手工对照命令与诊断记录](https://github.com/Ritosa2333/eagler-touhou/blob/ef16d244171253eed5dcb45958779d59ddc687fe/ports/th16/docs/DEVELOPMENT.md)保留原先的工具链和路径。当前运行入口以上述命令为准。
