// 演练只写临时副本。每次换新目录，避免导入缓存掩盖消费者断开。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
const root = resolve(import.meta.dirname, "../../..");
const key = "common/browser/ordinary-frame.mjs";
const files = [
  key,
  ...["directory-keyboard", "keyboard-input-bridge", "keyboard-owners", "direct-input-bridge", "local-replay"].map(
    (x) => "common/browser/" + x + ".mjs",
  ),
  "ports/th01/web/app.js",
  "ports/th01/web/ordinary-frame.mjs",
  "ports/th01/web/pc98-palette.mjs",
  "ports/th03/web/native-frame-clock.mjs",
  "ports/th03/web/ordinary-frame.mjs",
  "ports/th128/site/runtime/timing.mjs",
  "ports/th128/site/runtime/world-presentation.mjs",
  "ports/th128/site/runtime/ordinary-frame.mjs",
  "ports/th143/web/main.js",
  "ports/th143/tools/prepare-shell.mjs",
];
const original = readFileSync(resolve(root, key), "utf8");
const changed = original.replace("steps: 1, remainder:", "steps: due > 1 ? 0 : 1, remainder:");
assert.notEqual(changed, original);
const all = ["th01", "th03", "th128", "th143", "th143"];
for (const [label, rule, expected, detached, errors] of [
  ["base", original, 1, false, []],
  ["mutate", changed, 1, false, all],
  ["adopt", changed, 0, false, []],
  ["detach", changed, 0, true, ["th03"]],
  ["rejoin", changed, 0, false, []],
  ["undo", original, 1, false, []],
]) {
  const folder = mkdtempSync(resolve(tmpdir(), "ordinary-"));
  try {
    for (const name of files) {
      mkdirSync(dirname(resolve(folder, name)), { recursive: true });
      copyFileSync(resolve(root, name), resolve(folder, name));
    }
    writeFileSync(resolve(folder, key), rule);
    if (detached) writeFileSync(resolve(folder, "ports/th03/web/ordinary-frame.mjs"), original);
    execFileSync(process.execPath, ["ports/th143/tools/prepare-shell.mjs"], {
      cwd: folder,
      env: { ...process.env, EAGLER_COMMON_ROOT: resolve(folder, "common") },
    });
    assert.equal(readFileSync(resolve(folder, "ports/th143/web/shared/ordinary-frame.mjs"), "utf8"), rule);
    const results = await collect(folder);
    const failed = results.filter(([, x, y, z]) => x !== expected || y !== 0 || z !== 1).map((row) => row[0]);
    console.log(label, JSON.stringify(results), "mismatch", ...failed);
    assert.deepEqual(failed, errors);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function collect(folder) {
  const list = {
    th01: "ports/th01/web/app.js",
    th03: "ports/th03/web/native-frame-clock.mjs",
    th128: "ports/th128/site/runtime/timing.mjs",
    th143: "ports/th143/web/main.js",
  };
  const values = [];
  const load = (path) => import(pathToFileURL(resolve(folder, path)).href);
  const { PC98_FRAME } = await load("ports/th01/web/pc98-palette.mjs");
  for (const [game, path] of Object.entries(list)) {
    const src = readFileSync(resolve(folder, path), "utf8");
    const { ordinaryFrame } = await load(
      game === "th143" ? "ports/th143/web/shared/ordinary-frame.mjs" : "ports/th01/web/ordinary-frame.mjs",
    );
    const mod = ["th01", "th143"].includes(game) ? {} : await load(path);
    function build(limit) {
      let draws = 0;
      function calc() {
        if (game === "th01") {
          const first = src.indexOf("function loop(now){"),
            end = src.indexOf("\n}\nasync function startMusic", first);
          if (first < 0 || end < 0) throw Error("no loop");
          let n = 0;
          const noop = () => {};
          const loop = runInNewContext(
            src.match(/const tick=[^;]+;/)[0] + "\n" + src.slice(first, end + 2) + "\nloop",
            {
              last: undefined,
              ordinaryFrame,
              PC98_FRAME,
              configuring: false,
              accumulator: 0,
              paused: false,
              scene: null,
              document: { hidden: false },
              core: { th_get: () => 1, th_step: () => n++ },
              solo: true,
              buttons: () => [],
              horizontalTouch: { consume: noop },
              pressed: { clear: noop },
              logicMs: 0,
              steps: 0,
              playEffects: noop,
              needsDraw: false,
              musicWanted: false,
              performance: { now: () => 0 },
              statsAt: 9999,
              requestAnimationFrame: noop,
            },
          );
          return (now) => {
            n = 0;
            loop(now);
            return n;
          };
        }
        if (game === "th03") {
          let n = 0;
          const c = mod.nativeFrameClock(() => ++n, 100);
          return (now) => {
            n = 0;
            c(now);
            return n;
          };
        }
        if (game === "th128") {
          const c = new mod.FrameStepper();
          return (now) => c.advance(now, true).steps;
        }
        const noop = () => {},
          zero = () => 0;
        let n = 0;
        const start = src.indexOf("function frame(now){"),
          end = src.indexOf("\n}\nfunction practiceFrame", start);
        if (start < 0 || end < 0) throw Error("no frame function");
        const actual = src.slice(start, end + 2);
        const frame = runInNewContext(actual + "\nframe", {
          running: true,
          ordinaryFrame,
          last: null,
          accumulator: 0,
          pollGamepad: noop,
          runtime: {
            _boot_progress_clock: noop,
            _stage_replay_clock: noop,
            _stage_replay_fps: noop,
            _stage_replay_mode: zero,
            _stage_input: noop,
            _boot_step: () => ++n,
          },
          document: { hidden: false },
          stageLoading: false,
          readState: () => [11],
          readStageUI: () => [0],
          replayTiming: { fps: 60, present: noop },
          captureSerial: zero,
          practice: null,
          replaySpeed: () => 1,
          held: 0,
          gamepadHeld: 0,
          touchHeld: 0,
          touchPulseHeld: 0,
          pointerInputs: [],
          pending: 0,
          beforeStep: noop,
          menuInput: { step: noop },
          afterStep: noop,
          updateScenePreviewCapture: () => false,
          consumeSoundEvents: noop,
          canvas: { dataset: {} },
          saveReplay: noop,
          performance: { now: zero },
          hostOptions: { limitPresentationTo60: limit },
          draw: () => draws++,
          renderTimes: [],
          frameTimes: [],
          lastRender: 0,
          diagnosticAt: 10000,
          saveRecord: noop,
          progress: { save: noop },
          requestAnimationFrame: noop,
        });
        return (now) => {
          n = 0;
          frame(now);
          return n;
        };
      }
      const steps = calc();
      return (now) => {
        draws = 0;
        const n = steps(now);
        return [n, game === "th143" ? draws : ""];
      };
    }
    function test(limit) {
      const call = build(limit);
      call(100);
      const data = [call(200), call(200), call(200 + 1000 / 60)];
      for (const hz of [60, 120, 144]) {
        const next = build(limit);
        let n = 0,
          t = 100,
          d = 0;
        next(t);
        for (let i = 0; i < hz; ++i) {
          t += 1000 / hz;
          const [p, q] = next(t);
          n += p;
          d += +q;
        }
        data.push([n, game === "th143" ? d : ""]);
      }
      return data;
    }
    for (const limit of game === "th143" ? [true, false] : [true]) {
      const results = test(limit);
      assert.deepEqual(results, test(limit));
      values.push([
        game,
        ...results.map((x) => x[0]),
        ...(game === "th143" ? results.slice(3).map((x) => x[1]) : []),
      ]);
    }
  }
  return values;
}
