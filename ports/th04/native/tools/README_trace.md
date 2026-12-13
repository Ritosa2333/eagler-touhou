# th04-port trace replay and differential tooling

Run the executable **from scratch**, never the source or retail asset directory:
the game writes configuration/scores to its working directory. Assets and oracle
files are read-only. Use absolute paths when the working directory is scratch.

```powershell
& $exe --demo 1 --demo-rec "$scratch/DEMO1.REC" --dump-trace "$scratch/demo1.jsonl"
& $exe --replay-trace $golden --segment 1 --dump-trace "$scratch/replay.jsonl"
python -B $tools/diff_trace.py $golden --segment 1 --actual "$scratch/replay.jsonl" --json "$scratch/diff.json"
python -B $tools/diff_trace.py $golden --port "1=$scratch/demo1.jsonl" --port "4=$scratch/seg4.jsonl" --details "$scratch/details.jsonl"
python -B $tools/test_diff_trace.py
```

`--demo 1..4` uses losslessly decoded retail archive inputs. `--demo-rec FILE`
verifies the separate 8000-byte REC byte-for-byte; mismatch is fatal. Trace replay
never substitutes REC inputs or captured positions to repair capture errors.
`--replay-trace` defaults to the recorded endpoint; `--smoke-frames` overrides the
run length. Segment labels are literal, including 0 if the file contains it.
Absent segments and nonzero-start transition fragments are rejected. The existing
v1 live file starts at segment **1**, not 0.

## v2 input and frame boundaries

See [README_recorder.md](README_recorder.md) for recorder provenance and limits.
The loader prefers `input_key_det` and `input_shift` when present, independently
falling back to v1 `key_det` and `shift`. v2 raw keys are post-reset idle values,
**not** the inputs consumed by the native body. Candidate inputs are unverified
transient-poll estimates, even if nearly all match REC.

Inputs are indexed by the literal `frame` label, with **no shift**. `stage_init`
is pre-body state; v2 `frame:0`, when present, is post-body 0. If the first body is
1, simulation still executes body 0 with unknown **0/0**, marks `interpolated`
and `input_missing`, then consumes captured body 1 at simulated body 1. Other
holes likewise use marked unknown 0/0, never previous/next held inputs. This is a
neutral fallback, not a claim that the missing native input was zero. The loader
prints missing-body counts/first label and every `boundary_gap > 1`.
`boundary_gap:1` is normal; 2 means one missing body.

The v2 recorder gates bodies on the post-actor `total_frames` marker and checks
quiescence before idle ends. This improves phase consistency but remains external
polling, not an atomic instruction hook. No smoothing, alignment search,
interpolation of expected states, or invented expected bodies is performed.

## v3 slim frames (v1/v2 remain fully supported)

A v3 `frame` row intentionally omits per-stage constants and the full
`randring_hex`/`resident_hex` strings that live in `stage_init`. The comparator
detects `schema_version:3` and, per segment, carries an inheritance context
initialized from `stage_init`; a frame that supplies a value updates the
context, otherwise the carried value is filled in (`rank`, `turbo_mode`,
`playperf_min/max`, `ring_crc32`, credits/resident constants, `overlay1`,
`total_slow_frames`, ...). This is applied only to v3, so v1/v2 parsing and
comparison are byte-for-byte unchanged. An omitted `boundary_gap` defaults to
`1`, and `miss_count` from a slim frame maps to the legacy `misses` end-state
key. `shot_hit_counter` (`byte_25980`, retail DGROUP 0x4640) is an additive
comparison field: it is compared when both the golden and the actual dump
provide it, and counted as `unavailable` otherwise (the port replay dump does
not emit it yet, so carried-stage replay still warns). No expected state is
fabricated from the inherited values.

The comparator retains **v1-only** handling of initialization observed as frame
0: it compares that row with the port's explicit `stage_init`. v2 never replaces
body 0 with initialization. A separate `initial_differences` reports v2 init
comparison; missing body 0 is counted even if bodies 1..N all match.

## State hydration and dump schema

Short v1 resident snapshots (>=64 bytes) and full v2 256-byte `resident_hex` are
accepted. Live `rank` overrides the resident configuration rank; demo difficulty
otherwise defaults to Hard. Live `turbo_mode` overrides resident/config turbo;
`--trace-turbo 0|1` is the final explicit override. Byte 73 is parsed separately
as `resident_turbo_mode`, not conflated with live turbo. Resident selection,
credit stocks, cumulative miss/bomb counters, and demo identity are restored.

The following map to actual port state (no guessed globals):

| JSON | Port state |
|---|---|
| `playperf`, `playperf_min/max` | `m_playerPerformance`, `m_playerPerformanceLower/UpperBound` |
| `shot_hit_counter` | not yet hydrated by the port (v3 diff reports unavailable there) |
| `score`, `score_delta` | `m_drawScore=score/10`, `m_curScore=m_drawScore+score_delta` |
| `score_delta_frame` | `m_drawScoreDelta` (native units, **not** multiplied by 10) |
| `extends_gained` | `m_extendsGained` |
| `stage_point_items`, `stage_graze` | `m_curNPointItem`, `m_curNGraze` |
| `dream` | `m_curDream` |
| `dream_score` | derived lookup `{0,100,200,400,600,800,1000,1280}[dream]` |
| `item_playperf_raise/lower` | `m_itemRankProgress`, `m_itemMissRankProgress` |
| `bullet_template_angle` | `CEnemyBullet::SetTemplateAngle` (both template/cache copies) |
| `item_drop_cycle` | `m_pEnemy->m_enemyDropTableIdx` and initial `Demo().itemDropIndex` |
| live `turbo_mode` | `CGame::GVar().m_runTurboMode` |
| resident turbo | `CGame::GVar().m_turboMode` |
| `power`, `lives`, `bombs`, `continues` | player power, stage stocks, `m_nContinueUsed` |
| `lcg_seed`, `randring_hex`, `ring_p` | exact native RNG backend seed/ring/cursor |
| `miss_time` | `m_nextLifeComeTimeLeft` (death animation) |
| `respawn` | `m_cannotControlTimeLeft` (native byte_259A3 movement countdown) |
| `hit`, `invinc` | player hit latch, invulnerability countdown |
| `bombing`, `bomb_frame` | `m_bInCharaBomb`, player `m_bombTimer` |
| `player_input_prev` (load only) | player `m_originalLastDirection` |

`dream_score` has **no independent stored port field**: its lookup is used by
item scoring. A captured value inconsistent with `dream` warns and cannot be
hydrated independently. No native raw resident padding, live timing totals,
quit flags, or UI-event snapshots are invented as equivalent port state.
Hydrating an already-active bomb does not reconstruct uncaptured particle or
palette state. Arbitrary stationary UI/Continue navigation is not replayed.

All listed state keys (except load-only previous input) are dumped in both
`stage_init` and `frame`, preserving existing v1 keys. `schema_version:2` is
additive. Frames emit `key_det/shift` **and** `input_key_det/input_shift` with
`input_source:"port_consumed"`; unlike the recorder, port raw keys describe
consumed inputs. `interpolated` is retained for compatibility but means **unknown
input fallback**, not a repaired native observation.

Absent v1 fields preserve native defaults: known initial playperf for demos and
Stage 1, otherwise an explicit warning; `--trace-playperf N` overrides it. Turbo
can fall back to session config. Item cycle and spark angles are recovered by
reversing 96 post-item LCG calls without refilling/advancing the captured ring.
The legacy below-8M score-extend inference is used only without an explicit
`extends_gained`. v1 cannot certify carried rank progress/score animation state.

## Comparison and interpretation

Schema detection uses session version, candidate inputs, full resident snapshots,
and v2 event/summary rows. Extra row types are not treated as simulated frames.
JSON reports include:

- Exact observed-frame counts, missing polls (including v2 body 0), first mismatch
  per field, init/end/common-end differences, and per-field
  `match/mismatch/unavailable` counts. Additive keys compare only when both sides
  provide them; unavailable is never counted as a match.
- Preferred candidate inputs versus consumed inputs; raw idle values do not
  produce spurious v2 input mismatches. v1 falls back to raw inputs honestly.
- Nearby input sources, input pairs, boundary gaps, and missing-input evidence
  at the first divergence; `state_event` changes and global summary/drop counts.
- Attribution: `engine_logic_divergence` when known compared inputs agree and
  capture-risk evidence is absent, `input_divergence` for different inputs,
  `possible_recorder_capture_artifact` for gaps/unknown inputs/unverified zero
  candidates at or before divergence, or unavailable-input uncertainty.
  These are diagnostic hypotheses, **not proof of causation**. Historical gaps
  do not establish that a later engine-state mismatch was caused by capture.

Units: positions are playfield Q12.4; `score` is committed displayed points
including the continue digit; `score_delta` and `score_delta_frame` are native
10-point units. `score_total = score + 10*score_delta`. `mb/boss` are phase or -1;
`sum/cont` indicate summary/Continue UI. `misses/bombs_used` are resident totals.
The port's point counter is wider than native u8; overflow discrepancies are
reported, not hidden by masking the dump.

Exit codes: executable 0 completed, 1 error, 2 incomplete replay. Comparator 0
means full coverage/agreement of comparable observed fields and init; 1 means
mismatch or missing coverage, **even if every available body matches**. Official
demos simulate bodies 0..3995; native termination label 3996 is not a body.

## TST4 / Practice checks

```powershell
& $exe --stage 0 --smoke-frames 900 --key 160-850:90 --save-replay "$scratch/run.rpy" --dump-trace "$scratch/record.jsonl"
& $exe --replay-file "$scratch/run.rpy" --replay-stage 0 --smoke-frames 900 --dump-trace "$scratch/play.jsonl"
python -B $tools/check_parity_runtime.py --exe $exe --work $scratch
```

All gameplay uses the native LCG/ring backend. `trace_rng_active` only indicates
post-init state restoration. Normal live traces remain live, not demo rules.
No golden-state resynchronization, teleporting, forced Continue, or forced
invulnerability is applied. Older replay containers remain readable; corrected
simulation rules are not a promise of historical buggy-engine equivalence.


## Runtime regression checks

From the repository root, build the Windows executable and prepare a disposable working directory with both original archives and lossless copies of `DEMO1.REC` through `DEMO4.REC`. Supply a local JSONL reference recording containing segment 4 and its initial state. See [the recorder guide](README_recorder.md) for capture instructions. These inputs are not distributed with the repository.

```powershell
python -B tools/check_parity_runtime.py --exe build/th04-port.exe --work "C:/path/to/scratch" --golden "C:/path/to/capture.jsonl"
```

Use an explicit `--golden` path on a fresh checkout. The default refers to a local development recording. The script writes traces, logs and replays to the working directory's `parity_checks` subdirectory. The game may also write configuration and scores in the working directory.
