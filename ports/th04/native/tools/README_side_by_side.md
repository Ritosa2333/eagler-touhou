# TH04 双窗实时对照 / Live side-by-side comparison

左侧 DOSBox-X 原版，右侧原生移植。原版的完整随机环、LCG 种子与关卡初始状态直接驱动原生窗口；逐关重新初始化，标题栏显示逐帧状态对照。

DOSBox-X runs on the left; the native port follows on the right. Full captured RNG state and the existing trace initialization/dialogue path keep both simulations indexed by the same completed stage bodies.

## 启动 / Launch

Requires Windows, Python 3.10+, DOSBox-X and a native executable built with `--live-mirror` support. Install optional screenshot stitching with `python -m pip install Pillow`.

From `th04-port`:

```bat
tools\side_by_side_th04.bat
python tools\side_by_side_th04.py --record traces\comparison.jsonl
python tools\side_by_side_th04.py --dosbox "D:\DOSBox-X\dosbox-x.exe" --genso "D:\games\GENSO" --port-exe "build\th04-port.exe"
```

自动查找 / Discovery: CLI overrides → `TH04_DOSBOX`, `TH04_GENSO`, `TH04_PORT_EXE` → local installations/recorder configuration/PATH → development defaults. An explicitly supplied invalid path produces a named error. Native default: `build/th04-port.exe`.

- 在 **DOSBox-X** 窗口操作 / Give DOSBox-X keyboard focus and play normally. You can also leave it at the title for the DEMO cycle.
- **F9** anywhere, or **s + Enter** in the console: save a snapshot under `traces/snapshots/`. Pillow combines the visible DOSBox window and the native 640×480 framebuffer with a frame/status header; the native PNG is also retained.
- **q + Enter**, Ctrl+C, or closing either window: close the pair and save the optional trace.
- Native **F11** toggles fullscreen; **Esc** closes the follower.
- Native audio is muted by default. `--with-audio` enables it; `--nosound` mutes DOSBox-X.
- `--aspect 4:3` (default) or `--aspect 16:10` selects matching window client-area proportions. The native image retains its 4:3 aspect, letterboxing where needed.
- `--snapshots DIR`, `--cycles 36000`, `--max-seconds N` customize output and run limits. `--help` lists overrides.

## 无损双路采集与逐帧报告 / Lossless capture and visual diff

```bat
tools\side_by_side_visual_diff.bat
python tools\side_by_side_th04.py --visual-diff
python tools\side_by_side_th04.py --visual-diff traces\demo1 --auto-stop-seconds 75
```

一键启动器在 `traces/visual_diff_YYYYMMDD_HHMMSS/` 保存双路 **640×400 无损帧**，退出后自动生成逐帧视觉差异报告。观看与操作仍在原来的左右双窗进行；启动器结束时暂停，方便查看报告路径。

`--visual-diff [DIR]` selects an output directory; omitting `DIR` uses a timestamped directory under `traces/`. `--visual-diff-auto` is an equivalent automatic-directory option. `--auto-stop-seconds N` cleanly ends the session after N wall-clock seconds; it can also be used without capture mode. The first enabled time limit (`--max-seconds` or `--auto-stop-seconds`) ends the session. Choose a fresh output directory for each run; existing capture artifacts are preserved rather than overwritten.

Capture uses **DOSBox-X's internal ZMBV AVI recorder**, not desktop screenshots, and the native port's completed-frame dump (`--live-mirror --dump-frames`). DOSBox-X 2023.05.01 Windows SDL1 exposes the native **Record video to AVI** menu command. The bridge discovers that command recursively, starts recording after placing the emulator window, and verifies that an AVI appears. `output=openglnb` and `windowresolution=original` retain the live display behavior; the capture configuration adds `captures=captures` and `capture_format=avi-zmbv` in the disposable working directory. A missing menu command or AVI produces an explicit console warning.

退出路径 / **q + Enter**, Ctrl+C, window close, and timer expiry all finalize the capture: stop DOSBox-X recording, wait briefly for AVI size stability, drain sampled bodies to the follower, send native `quit`, and wait for the frame dump to flush. Before scratch cleanup, the AVI is copied into the output directory. The report subprocess starts after both programs have stopped.

| Artifact | Content |
| --- | --- |
| `dosbox_sim.avi` | Lossless emulator video, including title/demo transitions. |
| `port_frames.t4fr` | Completed mirrored native 640×400 frames, indexed by segment/body. |
| `trace.jsonl` | Session header, full stage initializations, sampled frames and summary. |
| `visual_diff_report.md` | Automatically generated frame-by-frame report from `diff_visual.py`. |

Frame and stage rows retain sampling-time `time.perf_counter()` values in `host_seconds`; the session's `video_start_host_seconds` uses the same absolute host clock. Trace slimming preserves these values explicitly. `--record PATH` can additionally save the same trace at another location. If DOSBox-X splits the recording, additional `dosbox_sim_partNNN.avi` files are preserved and the console identifies that the automatic report uses the first part.

The report generator runs when the AVI, native dump and trace are non-empty and the AVI start timestamp is available. To regenerate the report from retained artifacts:

```bat
python tools\diff_visual.py --sim-avi traces\demo1\dosbox_sim.avi --trace traces\demo1\trace.jsonl --port-t4fr traces\demo1\port_frames.t4fr --out-dir traces\demo1
```

The lossless capture is separate from **F9** snapshots: screenshots include window chrome and display scaling, while AVI/T4FR retain the internal 640×400 image. Boundary gaps remain explicit in the trace and report alignment.

## 状态含义 / Status

`SYNC OK` means the observed bodies match for position, ring cursor, score and pending score, lives, bombs, power, misses, bombs used, playperf, shot-hit counter and power overflow. `DIFF` latches the first mismatching body/field until the next stage. The console prints stage starts, the first difference, capture gaps and five-second heartbeats.

**采集口径 / Capture contract:** the bridge reuses the recorder's read-only DGROUP scan, post-actor counter gate, double-read stability check and temporal candidate-input selection. It restores the exact captured RNG state. ReadProcessMemory polling supplies **candidate**, not guaranteed consumed, inputs. A missed boundary advances the native missing bodies using `0/0`, preserving labels and marking `CAPTURE GAP / UNVERIFIED`. Late initialization waits for the next complete stage initialization rather than fabricating prior actor state. Optional recordings preserve v3 input evidence and gaps.

截图包含请求时观察到的帧号；两个进程继续运行，桌面截图不是模拟器内部的原子帧锁存。原生截图按管道命令顺序捕获。为精确检查已记录的原生帧，可用下面的回放截图入口。

Snapshots label the observed body at request time. Desktop capture and native capture are ordered observations of running processes, not an atomic emulator-internal frame latch. Keep DOSBox visible/uncovered for its screen-BitBlt OpenGL capture. The native framebuffer capture is ordered with the frame commands.

## 单窗观看与固定种子 / Watch and manual seeds

```bat
build\th04-port.exe --replay-trace traces\comparison.jsonl --segment 1 --watch
build\th04-port.exe --demo 1 --watch
build\th04-port.exe --stage 0 --seed 318
build\th04-port.exe --stage 0 --practice --seed 318
build\th04-port.exe --replay-trace traces\comparison.jsonl --segment 1 --capture 120:traces\native_f120.png
```

Watch controls: **Space** pause/resume, hold **LCtrl** for 4×, **F11** fullscreen, **Esc** exit. Playback is paced at native 56.4 Hz with the existing slowdown multiplier. Without `--watch`, existing hidden/max-speed trace and demo playback remains unchanged. Stage IDs and segment IDs retain their existing CLI meaning.

`--seed` accepts decimal uint32 and applies before stage construction, including practice setup. It is a standalone launch seed; captured `stage_init.lcg_seed` is post-initialization and must be restored with its full random ring, not reused as a fresh launch seed.

## 管道协议 / Pipe protocol

Launch `th04-port.exe --live-mirror [--dump-frames PATH.t4fr] [--win-rect X,Y,W,H] [--mute|--with-audio]` with redirected stdin/stdout. UTF-8 NDJSON, one object per line, flush after each line. No socket/network service.

| Command | Payload / behavior |
| --- | --- |
| `stage_init` | Recorder's full stage-init row (`resident_hex`, `randring_hex`, `lcg_seed`, carried fields); uses the same `TraceStart` / `ApplyTraceStart` as file replay. Direct clients may supply selection fields instead of resident bytes, plus `seed`/`lcg_seed`, `pendingScore`/`score_delta`. Initial body is zero. |
| `frame` | `frame`, `key`, `shift`; optional `boundary_gap`. Strictly increasing body labels; missing labels tick with neutral input. |
| `title` | `text`: UTF-8 window title. |
| `capture` | `path`: PNG of current native framebuffer. |
| `idle` | Delete the current stage and wait responsively. |
| `quit` / stdin EOF | Clean exit. |

Each completed body emits a flushed `mirror_state` containing `segment`, `frame`, positions, RNG cursor and gameplay counters. Interpolated bodies also emit states; the bridge compares only bodies actually observed in DOSBox-X. Buffered commands are processed in order; presentation coalesces bursts without dropping simulation bodies.

## 安全与测试 / Safety and tests

Retail assets are read-only sources. Both programs run from a disposable GENSO copy and working directory; runtime saves/configuration stay outside the source assets. No retail files are distributed by the tool. Process attachment requests query/read rights, not memory-write rights.

```bat
python -m unittest discover -s tools -p test_side_by_side.py -v
python -m unittest discover -s tools -p test_diff_trace.py -v
```

The tests exercise tiling, NDJSON, parity detection, discovery, simulated recorder boundaries, backward-compatible capture configuration, recursive Win32 menu lookup and mocked capture lifecycles. Lifecycle coverage includes timer, console quit, Ctrl+C and window-close exits; it checks writer shutdown order, queued-frame draining, exact host timestamps, AVI preservation and the report subprocess command. Tests run without launching either game or building the executable. Native compilation and real-window acceptance are separate coordinator checks.
