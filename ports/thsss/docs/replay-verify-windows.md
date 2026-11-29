# Replay verification on Windows

`tools/replay-verifier/` compares the retail game against the browser build tick by tick. On Linux
the retail lane runs the injected binary under Proton; on Windows it runs the same binary directly,
because the host already has the .NET Framework the game needs.

## Native lane

```powershell
cd ports/thsss
$env:THSSS_VERIFY_MAX='2000'
node tools/replay-verifier/capture-original.mjs --case thSSS_19 --output artifacts/replay-verifier/win19
```

What the script does on Windows:

1. Builds `tools/replay-verifier/original/Rewrite` and the observer with the 32-bit Framework
   `csc.exe`.
2. Rewrites `Assets/THSSS.exe` into `Assets/THSSS.verify.exe` with the `THSSS.Observe` hooks.
3. Writes `THSSS.verify.exe.config`. The retail exe is a v2.0 assembly with a mixed-mode SlimDX
   reference, so on a host with only the 4.x runtime it needs
   `useLegacyV2RuntimeActivationPolicy="true"` plus `supportedRuntime v4.0`; without it the observer
   cannot load (`BadImageFormatException`, then `FileLoadException: Mixed mode assembly`).
4. Writes `THSSS.verify.cfg` with native paths and starts the exe in `Assets/`.

The capture matches the earlier Proton capture bit for bit: the first 200 frames of `thSSS_19`
compare equal apart from `realTimeTotal`, which is wall-clock and removed from the trace.

## Candidate lane

```powershell
$env:THSSS_CHROMIUM='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node tools/replay-verifier/capture-candidate.mjs --case thSSS_19 --output artifacts/replay-verifier/win19 --build 1
```

`dotnet publish -p:ThsssDiagnostic=true` produces the diagnostic wasm host, and headless Chromium
runs the replay through `harness.html`. Three Windows details matter:

- The publish root is a native path, so the static server's guard has to compare with the platform
  separator; a hard-coded `/` returned 403 for every asset and the page never started.
- SwiftShader WebGL needs `--enable-unsafe-swiftshader` on current Chromium/Edge; without it the
  page hangs while creating the device.
- The replay loop is synchronous, so the row array is pulled as one JSON string in slices after the
  run. A single `page.evaluate` of the array, or a `waitForFunction` registered during the loop,
  fails or never settles.

## Two gates

```powershell
# digest equality: every category digest has to match exactly
node tools/replay-verifier/run-gate.mjs --suite long --output artifacts/replay-verifier/win19

# frame lockstep: the simulation has to stay in step, last-bit float drift allowed
node tools/replay-verifier/run-gate.mjs --suite long --physics 1 --output artifacts/replay-verifier/win19
```

`--physics 1` reads the raw captures and compares structure exactly â€?clocks, input, stage, entity
counts and types in order, player and economy integers, boss timing â€?while `x`/`y`/`hp`/`rate` may
drift by up to 0.5 game units (pixels). It reports the first drift, the maximum drift and the first
structural difference, so a run that stays in step is told apart from one that desynchronises.

The RNG category is excluded from the lockstep gate: the retail lane records the draws it consumed
and the browser lane replays the same tape without advancing the same generator, so `ranValue` and
`draws` there are instrumentation, not game state.

`thSSS_19` is registered in `corpus.json` under the `long` suite with stage 7 â€?the Extra-stage
resolver only accepts 7.

## Result, replay `thSSS_19` (2,000 ticks)

| Candidate build | Digest gate | Physics gate |
| --- | --- | --- |
| x87 math + `010`/`011` | DIVERGED at 109 | **PASS** â€?2,000 frames in lockstep, max drift 0.015 px |
| x87 math, patches off | DIVERGED at 102 | FAIL â€?desync at 200 (`bullets` 228 vs 229) |
| platform libm, patches off | DIVERGED at 102 | PASS â€?2,000 frames in lockstep, max drift 0.009 px |

The three builds differ only in the math layer. Under digest equality they all diverge within the
first two hundred ticks: the first difference is an entity `y` a few float ulps off, which the
digest turns into a hard failure and which later changes when a bullet leaves the screen. Under the
lockstep criterion the current build keeps every entity, every count and every clock in step for the
whole 2,000-tick capture while positions stay within 0.015 px â€?two orders of magnitude below a
bullet radius.

The `010`/`011` float patches stay in `patches/series`: with them the same replay stays in lockstep,
without them it drops a bullet at tick 200, so they align float-32 intermediates the transcendental
work does not cover.

## Full replay

`THSSS_VERIFY_MAX=0` captures the whole replay. Both lanes stream:

- The observer builds one JSON line per simulated tick ¡ª its hook sits at the end of
  `BaseStage.UpdateData`, so a fast-forwarded frame still produces one sample per tick.
- `BaseStage.UpdateData` hooks also mean the capture no longer depends on presentation timing.
- The candidate posts its rows to the capture server in chunks (`/capture`), so the browser never
  holds the whole replay.
- The trace step streams the raw file; a full `thSSS_19` raw is 2.4 GB.

The capture clears the focus pause (`OnPause`) every frame, because a background window would
otherwise freeze the stage.

Result for `thSSS_19`, 35,013 ticks on both sides:

| Frames | Outcome |
| --- | --- |
| 0 ¨C 10,258 | in lockstep; worst position drift 0.017 px, no entity, count or clock difference |
| 10,259 | `boss.time` differs: retail 0, browser 2 at the frame the mid-boss appears |
| 10,500 | boss timer 189 vs 242 and boss `hp` differs at the same stage tick |
| 11,436 | the browser replay ends (retail runs to 35,013) |

So the full replay is not frame-consistent yet. The first defect is the mid-boss: the browser boss
is already two ticks into its script when it appears, the gap grows, and the resulting attack timing
changes enough that the replay ends early. Everything before it stays in step, and the float drift
over those 10,258 frames stays two orders of magnitude below a bullet radius.
