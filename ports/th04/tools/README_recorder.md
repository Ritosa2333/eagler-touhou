# DOSBox-X TH04 live recorder (Windows, Python 3.10+)

```powershell
python tools/record_dosbox_th04.py
# Default: sound ON, openglpp + windowresolution=original + maximize=true
# (640x400 -> 3x 1920x1200 on a 2560x1600 / 150% display; maximize and manual
# resize really enlarge the game image). Override with --output, 
# --windowresolution, --no-maximize, --fullscreen, --aspect.
# Unlimited manual play until close/Ctrl+C.
# Original GENSO is only read; the game runs from a disposable copy.

python tools/record_dosbox_th04.py --verify-demo1 --demo-rec C:/scratch/DEMO1.REC --out C:/scratch/demo1.jsonl --scratch-dir C:/scratch
# Do not press game keys: waits naturally for the first attract demo, then
# records 45 seconds. Default launch timeout for this mode: 120 seconds.

python tools/record_dosbox_th04.py --max-seconds 120 --max-demos 1 --nosound --out C:/scratch/full.jsonl
```

## Window scaling (why `windowresolution=original`)

DOSBox-X 2023.05.01 (Windows SDL1) pins the OpenGL viewport to the configured
`windowresolution`. With the old default (`openglnb` + `1280x800`) clicking
Windows *Maximize* grew the window to 2560x1464 but the viewport stayed
`1280x800`, so the game image stayed small and the black border grew.

Measured on the real `dosbox-x.exe` with a logging `opengl32.dll` proxy that
reads the rendered back buffer (`glReadPixels`, non-black bounding box):

| config | window client | GL viewport | rendered image |
| --- | --- | --- | --- |
| old: `openglnb` + `1280x800`, maximized | 2560x1464 | **1280x800** | **1280x800** (`bbox=0,664`), stuck box |
| new: `openglpp` + `original` + `maximize`, start | 2560x1464 | 2560x1464 | **1920x1200** (`bbox=320,132`), 3x integer |
| new: restored -> maximize | 676x422 -> 2560x1464 | 676x422 -> 2560x1464 | 640x400 -> 1920x1200, follows the window |
| `openglnb` + `original` + `maximize` | 2560x1464 | 2560x1464 | 2560x1464, nearest-neighbour stretch |
| `openglpp`/`openglnb` + fixed `WxH` | 2560x1464 | `WxH` | stuck at `WxH` |

`original` makes the viewport track the live window size, and `openglpp` then
picks the largest integer scale (3x = 1920x1200 here) and keeps 640x400
geometry; fullscreen on 2560x1600 gives exactly 4x. `glshader` is forced to
`none` because a GLSL shader takes over the stretch path and bypasses the
integer scaler. `maximize=true` makes the window big from the start;
`--no-maximize` starts at 1x and still scales when you maximize.

## Shareable kit (no copyrighted game files)

```powershell
python tools/build_recorder_kit.py                                                            # scripts+docs only
python tools/build_recorder_kit.py --with-dosbox "D:/path/to/dosbox-x"              # + dosbox-x.exe/FREECG98.bmp
# -> th04-port/dist/th04-recorder-kit/ and th04-port/dist/th04-recorder-kit.zip
```

Kit contents (strict allowlist): `双击开始录制.bat`, `record_dosbox_th04.py`,
`使用说明.txt`, `GENSO/请把TH04游戏文件放这里.txt`, and optionally
`dosbox-x/dosbox-x.exe` + `dosbox-x/FREECG98.bmp` (open-source DOSBox-X).
The builder scans the directory and the finished `.zip` and aborts non-zero if
any forbidden name/extension appears (`MAIN.EXE`, `OP.EXE`, `MAINE.EXE`,
`*.hdi`, `*.DAT`, `*.郷`, `*.CFG`, `*.BFT`, `*.PI`, `*.M`, `*.EFC`, `*.conf`,
`*.jsonl`, `*.REC`, or any non-allowlisted `.exe`).

The friend only has to: ① put their `GENSO` folder next to the `.bat` (or pick
it in the native folder dialog / drag it onto the `.bat`), ② double-click
`双击开始录制.bat` and play, ③ close DOSBox-X and send back the `.zip` that is
automatically created in `录像输出/` and revealed in Explorer.

```powershell
# kit mode = these flags (bat does it for you)
python record_dosbox_th04.py --interactive --auto-zip --open-folder
```

* `--interactive`: discover `GENSO` (`./GENSO`, then `recorder_config.json`,
  then a native picker), discover `dosbox-x.exe` (`./dosbox-x/`, config, PATH,
  common install paths, then a native file picker), remember both in
  `recorder_config.json`, write to `录像输出/th04_live_<ts>.jsonl`.
* `--auto-zip` / `--no-auto-zip`: deflate the finished `.jsonl` into
  `th04_live_<ts>.zip` (raw traces are now ~70% smaller; see the v3 section).
  Default on only with `--interactive`; the raw `.jsonl` is kept.
* `--open-folder` / `--no-open-folder`: `explorer /select,<file>` after saving.
  Default on only with `--interactive`, so CLI/automated runs never pop up
  dialogs or Explorer.
* `--config <json>`: where the remembered paths live.

Errors stay friendly: a wrong folder or a non-retail `MAIN.EXE` prints a short
Chinese hint (folder name, expected/actual SHA-256 prefix), never a traceback.

`--max-seconds` is wall time **from emulator launch**, 0 = unlimited.
`--max-demos` counts observed demo MAIN exits/terminal decisions, including an
aborted demo; 0 = unlimited. Exit 2 means the requested demo limit/45-second
verification was not completed. `--demo-rec` only measures inputs, never supplies
or replaces captured inputs. The retail MAIN.EXE SHA-256 must match.
`--cycles` defaults to **36000**, avoiding the many native no-idle slow frames
observed at the old 15000 budget; this is not a zero-drop guarantee.

## JSONL v3 (slim frames; v2/v1 still readable)

`stage_init` is unchanged and still complete: full 256-byte `randring_hex`, full
256-byte `resident_hex`, every `DG_FIELDS`/`RES_FIELDS` value (including the new
`shot_hit_counter`), `ring_crc32`, and diagnostics. Only the repeat-per-body
`frame` rows are slimmed; `schema_version:3` and `frame_schema` in `session`
announce the layout. Omitted static values are inherited from `stage_init` by
`tools/diff_trace.py` (and by any reader that needs them); `boundary_gap` is
still emitted when it is greater than the normal value `1`. `state_event` rows
keep their full snapshot (minus `randring_hex` on non-init events).

`frame` rows keep only volatile state: `type/segment/stage/frame`, position,
raw keys and selected candidate inputs, score/power/stocks, `ring_p`,
`lcg_seed`, performance, hit/invinc/respawn/miss/bomb state, item/graze/dream
progress, `player_input_prev`, `shot_hit_counter`, `total_frames`, `quit`, and
`boundary_gap` when non-1. They never contain `randring_hex` or `resident_hex`;
static per-stage constants (`rank`, `turbo_mode`, `playperf_min/max`,
`credit_*`, `resident_*`, `playchar_ascii`, `shottype`, `demo_*`, `end_sequence`,
`slow_frames`, `frames`, `phase`, `score_raw`, ...) stay in `stage_init`.
`total_slow_frames`, `overlay1`, and `ring_crc32` appear on a frame only when
they change; `input_observations` / `input_pre_boundary_observations` are kept
whenever they hold >=2 distinct pairs or a single pair that conflicts with the
selected candidate, so mid-frame releases and fallbacks are never hidden.
JSON is written with compact separators (`","` / `":"`).

Measured on the real 45-second DEMO1 run (2,539 frames, stage 4): raw trace
**5.90 MB -> 1.86 MB (-68.5%)** and zip **120 KB -> 64 KB (-47%)**. Simulating
the same slimming on the 72,746-frame Lunatic and 59,037-frame Normal runs gives
**166.3 -> 48.3 MB (-71.0%)** and **134.9 -> 39.2 MB (-71.0%)** raw (zips
3.22 -> 1.35 MB and 2.67 -> 1.18 MB, about -58%/-56%), i.e. ~2,397 -> ~696
bytes per frame. `--replay-trace` reads only `type`, `segment`, `frame`,
`input_key_det`/`key_det`, `input_shift`/`shift`, and `boundary_gap`, all still
present, so v1/v2/v3 traces replay with the same loader.

## JSONL v2 (still readable, used by older files)

Existing keys are retained. `session` identifies offsets, boundary and settings;
`stage_init` contains a full 256-byte `resident_t` and random ring.
`initial_frame_zero` is not a claim of an instruction-hooked initialization.
v2 `frame` rows also included `resident_hex` and `randring_hex` in full; v3 omits
them as described above.

New DGROUP fields: `score_raw` (8-byte hex), `score_delta_frame` (u32),
`playperf/min/max`, `rank`, **live** `turbo_mode`, `extends_gained`,
`stage_point_items` (u8), `stage_graze` (u16), `dream` (u8 item count),
`dream_score` (u16), `item_playperf_raise/lower`, `bullet_template_angle`,
`player_input_prev` (movement only), `miss_time`, `bombing`, `bomb_frame`,
`total_frames`, `total_slow_frames`, `quit`, and `shot_hit_counter`
(`byte_25980`: retail DGROUP **0x4640** = ReC98 `0x25980 - 0x21340`; verified in
retail MAIN.EXE at image 0x10641 / 0x106B7 / 0x106E7 as
`FE 06 40 46` + `F6 06 40 46 01|03`, the shot/laser hit-spark sites).
See `DG_FIELDS` for exact offsets.
Resident fields include stocks, credits, demo selection, cumulative misses/bombs,
`slow_frames`, `frames`, `zunsoft_shown`, and `resident_turbo_mode` (byte 73).
Resident totals can stay zero until native code copies live totals at exit.
`continues` is the live score's units digit; score + 10*score_delta is total points.

### Boundary and input caveats — important

* Balanced `timeBeginPeriod(1)`/`timeEndPeriod(1)`; QPC spin/yield polling rather
  than sub-ms sleeps. Requested idle polling yield: 50 microseconds; Windows
  scheduling and RPM/decoding overhead are **not** bounded by that value.
* Retail `total_frames` increments **after actors and input reset, before delay**.
  A frame is emitted only when that marker changes AND all volatile fields agree
  across reads separated by at least 0.4 ms. Stage-frame consistency additionally
  rejects polls after the idle has ended. These are not atomic CPU snapshots.
* Short/no-idle frames (including startup, overloaded rendering) can be missing.
  `boundary_gap` and `summary.dropped_frames` expose gaps; no interpolation,
  relabeling, smoothing, or invented expected states. Drop accounting covers
  observed boundaries, not unknown frames after the last successful read.
* Original `key_det`/`shift` remain the **raw idle values**. They are often NOT
  consumed input because native `input_reset_sense` overwrites them.
* `stage_init` waits for stage-transition initialization to settle (`frame == 0`,
  fresh player/invincibility/ring/point-item state, quiescent across >=0.4 ms,
  emitting `phase: "initialized-stable"`, `initialization_complete: true`),
  preventing stale end-of-previous-stage values or mid-`sparks_init` LCG seeds
  from being recorded at stage transitions, with a safe fallback if body 0/1
  already started.
* `input_observations` lists `[key, shift, poll_count]` in observation order
  per body label. `input_key_det`/`input_shift` prefer active pre-boundary
  observations over post-reset idle observations, align movement bits against
  native `player_input_prev` when movable (`miss_time == 0` and `respawn == 0`),
  and break ties by earliest arrival (avoiding mid-frame key-release skew in
  manual play). `input_source` still explicitly marks candidates **unverified**:
  external polling can miss brief inputs and is never a lossless guarantee.
* Legitimate stationary `(x, invinc=0)` repeats are normal. The summary separately
  reports duplicate frame labels, all adjacent x/invinc repeats, and stronger
  `phase_duplicate_witnesses` during invincibility countdown. No zero-repeat claim
  is made for normal stationary play.

`state_event` records stable stock/continue/miss/quit changes even when the frame
is stationary. `stationary`/`resumed` mark >=0.5-second stalls: these may be pause,
dialogue, Continue or setup, not a proven pause-menu flag. An observed MAIN exit
carries **last observed** state and is never presented as an exact terminal
snapshot. Arbitrary UI navigation cannot be losslessly replayed from this stream.
`summary` contains drop/phase/input measurements and polling-interval buckets.

Measured 45-second DEMO1 with sound ON and the new default display config
(`openglpp` + `windowresolution=original` + `maximize=true`): 2539 bodies
recorded, body 0 missing (1/2540 = 0.039371%); no duplicate labels or
countdown-phase witnesses; 2539/2539 coordinates match direct REC movement;
candidate input pairs 2539/2539 exact (raw idle pairs: 159/2539).
Run-to-run polling variance is real: repeat runs gave 2539/2539, 2538/2540 and
2537/2538 exact candidates (one of them dropped 3 bodies, 0.118%).
The emulator CPU cost of `openglpp` vs `openglnb` is the same (~46% of one
core in attract mode), so the display mode is not what causes misses;
external polling still cannot guarantee zero drops or universally lossless input.
