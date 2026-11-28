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
   cannot load (`BadImageFormatException` or `FileLoadException: Mixed mode assembly`).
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
- The replay loop is synchronous, so the row array is pulled in slices after the run. A single
  `page.evaluate` of the array, or a `waitForFunction` registered during the loop, fails or never
  settles.

## Result, replay `thSSS_19`

Extra-stage replay, 2,000 ticks captured on both sides, `Assets/Replay/thSSS_19.rpy`
(sha256 `a13c45a7…`), stage 7.

| Candidate build | First divergence | First differing field |
| --- | --- | --- |
| platform libm | tick 102, `entities` | `EnemyPlane_TouhouYYY.y`, 4 float ulps |
| x87 math | tick 102, `entities` | same field, same value |
| x87 math + `010`/`011` | tick 109, `entities` | same class of difference |

Both math builds produce the identical state at tick 102, so that first divergence is not caused by
the `Math.Sin`/`Cos` replacement: the platform libm and the x87 reproduction agree there, and both
differ from the retail run. The enemy moves by `Velocity * (cos, sin)(Direction)`; its x matches and
its y is four float ulps low, which is the shape of a last-bit difference in `sin(Direction)` for
that frame.

The `010`/`011` float patches still move the first divergence later (102 → 109), so they stay in
`patches/series`: reproducing the x87 transcendentals does not cover the float-32 intermediate
rounding those patches align.

Reaching frame parity needs the last-bit behaviour of the x87 polynomial, which is the open item in
[x87-native-math.md](x87-native-math.md); a one-ulp difference anywhere is enough to move an entity
by a few float ulps and desynchronise the tick stream.

## Gate

```powershell
node tools/replay-verifier/run-gate.mjs --suite long --output artifacts/replay-verifier/win19
```

`thSSS_19` is registered in `corpus.json` under the `long` suite with stage 7 (the Extra stage
resolver rejects any other stage id). The run above reports `DIVERGED 102` with the field diff shown
by `attribute.mjs`.
