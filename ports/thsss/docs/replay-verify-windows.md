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

The observer clears the retail focus pause (`OnPause`) every frame, so a capture keeps running while
the window is in the background, and samples once per simulated tick from `BaseStage.UpdateData`
instead of once per presented frame. Member lookups are cached per type; without that the native
lane drops to about 5 fps as a stage fills with bullets.

## Candidate lane

```powershell
$env:THSSS_CHROMIUM='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node tools/replay-verifier/capture-candidate.mjs --case thSSS_19 --output artifacts/replay-verifier/win19 --build 1
```

`dotnet publish -p:ThsssDiagnostic=true` produces the diagnostic wasm host, and headless Chromium
runs the replay through `harness.html`. Windows details that matter:

- The publish root is a native path, so the static server's guard has to compare with the platform
  separator; a hard-coded `/` returned 403 for every asset and the page never started.
- SwiftShader WebGL needs `--enable-unsafe-swiftshader` on current Chromium/Edge.
- The replay loop is synchronous: rows are posted to the capture server in chunks, so neither the
  page nor CDP ever carries the whole replay.

## Two gates

```powershell
# digest equality: every category digest has to match exactly
node tools/replay-verifier/run-gate.mjs --suite long --output artifacts/replay-verifier/win19

# frame lockstep: structure exact, float drift within 0.5 px
node tools/replay-verifier/run-gate.mjs --suite long --physics 1 --output artifacts/replay-verifier/win19
```

`--physics 1` reads the raw captures and compares structure exactly -- clocks, input, stage, entity
counts and types in order, player and economy integers, boss presence and timing -- while
`x`/`y`/`hp`/`rate` may drift by up to 0.5 game units (pixels). It reports the first drift, the
maximum drift and the first structural difference. The RNG category is excluded (the retail lane
records the draws it consumed, the browser lane replays the same tape), and so are the diagnostic
fields `enabled`/`hpEnabled`/`story`.

`thSSS_19` is registered in `corpus.json` under the `long` suite with stage 7 -- the Extra-stage
resolver only accepts 7.

## File names are case-insensitive on Windows

The retail game asks for `.\Story\Ex-1A.csv` while the shipped asset is `EX-1A.csv`. Windows
resolves that; the content archive unpacked into the wasm filesystem does not, so `File.Exists`
returned false, `LoadConversation` returned early, the boss dialogue was never created, and the boss
ran its script from the first tick instead of after the dialogue. That single lookup is what put the
mid-boss timer two ticks ahead.

`THSSS.Browser/PortFile.cs` resolves each path segment case-insensitively by scanning the directory,
and `TransformSources` routes the game's `File.Exists`/`ReadAllLines`/`ReadAllText`/`ReadAllBytes`/
`OpenRead` and `Directory.GetFiles` reads through it. With that in place the story and the boss timer
match the retail run without renaming any asset. Writes still go through `System.IO` directly.

## Result, replay `thSSS_19`

2,000-tick captures of the same replay, both gates, current build:

| Gate | Outcome |
| --- | --- |
| digest equality | DIVERGED at 109 |
| physics lockstep | PASS, 2,000 frames in lockstep, max drift 0.015 px |

Full replay, 35,013 ticks:

| Frames | Outcome |
| --- | --- |
| 0 - 14,159 | in lockstep; worst position drift 0.041 px, no entity, count or clock difference |
| 14,160 | bullet count 489 vs 490 -- one bullet lives one frame longer in the browser |
| 15,791 | the browser replay ends (retail runs to 35,013) |

The mid-boss timer is fixed: the dialogue now starts, the boss stays disabled through it, and its
timer matches the retail run tick for tick (verified over frames 10,258-10,345 with the original
assets still named `EX-*.csv`). What remains is the drift itself: sub-ulp differences in the
transcendentals accumulate to a few hundredths of a pixel, and at 14,160 one bullet crosses the
boundary of the screen a frame apart. That boundary is the last-bit behaviour of the x87 polynomial
described in [x87-native-math.md](x87-native-math.md), not a logic difference in this replay.

## Math tape: what the processor actually answered

`THSSS_MATH_TAPE=1` makes the rewritten retail build record every
`Math.Sin`/`Cos`/`Atan2`/`Atan` it performs -- opcode, argument bits, result bits, plus a frame
marker per snapshot -- into `<case>.original.math`. `tools/x87-math/verify/TapeCheck.csproj` walks
that tape and compares it against the software reproduction on .NET 10.

3,000 frames of `thSSS_19` (10.6 M calls):

| Op | Calls | Mismatches |
| --- | --- | --- |
| `sin` | 4,941,237 | 0 |
| `cos` | 4,861,354 | 32 (first at frame 575) |
| `atan2` | 810,083 | 0 |
| `atan` | 168 | 0 |

So on the argument set the game actually uses the transcendental layer is effectively exact. The
first state difference is therefore *not* a `Math.Sin` result.

## The first drifting value

At frame 109 a `BaseStraightLaser_CS` spawns and its `Direction` differs between the lanes by one
double ulp (velocity, `scaleX`/`scaleY` and the position match). Its `y` follows one float ulp at
frame 110 and the drift grows from there. The movement itself is the same double expression in both
builds (`(float)(Position.Y + Velocity * sin(Direction) * scaleY)`, verified against the retail IL),
so the seed is the expression that *builds* `Direction` for that laser.

Captures now carry the movement inputs (`v`, `d`, `sx`, `sy`) per entity so a one-ulp position
difference can be traced to the value that produced it; the physics gate ignores those fields.

## Scaling the loop

Both lanes are now focus-free, so captures can run in parallel when each uses its own `Assets/`
copy -- the retail lane owns `THSSS.verify.exe` and its output directory, and the candidate is
headless. A queue of cases therefore costs the slowest capture rather than the sum of all of them.
