import assert from "node:assert/strict";
import { appendFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "../../th15/web/cpp/helpers.mjs";
import { capture, identity, row } from "./observation.mjs";
import { createOriginalWorld } from "./original-world.mjs";
import { selection, loadReplay } from "./fixtures.mjs";
import { repo } from "../../th15/web/target.mjs";
const common = process.env.EAGLER_COMMON_ROOT || resolve(repo, "common");
const { joinCompletedTraces } = await import(pathToFileURL(resolve(common, "testkit/replay-verifier/join-traces.mjs")));
const { fixtures, out, stage: selectedStage } = selection("original");
mkdirSync(out, { recursive: true });
process.env.TH15_ORACLE_COUNT_INSTRUCTIONS = "0";
for (const key of Object.keys(process.env)) if (key.startsWith("TH15_WORLD_")) delete process.env[key];
for (const fixture of fixtures) {
  const { id } = fixture;
  const { path, raw, metadata } = await loadReplay(fixture),
    outputs = [];
  const stages = selectedStage === null ? metadata.stages : metadata.stages.filter((s) => s.stage === selectedStage);
  assert.ok(stages.length, "Requested stage is present");
  for (const spec of stages) {
    const name = fixture.kind === "demo" ? id : id + "-stage" + spec.stage,
      output = resolve(out, name + ".original.jsonl"),
      rawPath = resolve(out, name + ".rows.jsonl");
    outputs.push(output);
    writeFileSync(rawPath, "");
    const stream = capture(output, identity(root, raw), "th15/retail-x86-world", {
      source: "existing-native-world-factory",
      viewport: [128, 16, 320, 16],
      glyphOutput: "offline-raster-boundary",
      instructionBudgetHook: false,
    });
    const w = await createOriginalWorld(
      { ...spec, character: metadata.character, difficulty: metadata.difficulty },
      path,
    );
    let complete = false,
      finalState = null;
    try {
      for (let frame = 0; frame < spec.frames; frame++) {
        w.tick(frame);
        const words = w.state();
        appendFileSync(rawPath, JSON.stringify({ frame, stage: spec.stage, words, flags: w.flags() }) + "\n");
        stream.tick(row(spec.stage, frame, words));
        finalState = words;
        if (fixture.kind !== "demo" && w.completed()) {
          complete = true;
          break;
        }
        if (fixture.kind === "demo" && frame + 1 === spec.frames) complete = true;
        if (frame % 600 === 0) console.log(JSON.stringify({ id, stage: spec.stage, frame, score: words[5] }));
      }
      stream.finish({
        complete,
        reason: fixture.kind === "demo" ? "replay-fixture-consumed" : complete ? "stage-clear" : "capture-incomplete",
        evidence: { spec, finalState, nativeFlags: w.flags() },
      });
      assert.ok(complete, "Original must consume the whole Demo or reach natural stage clear");
      console.log(JSON.stringify({ id, stage: spec.stage, ticks: stream.ticks, complete }));
    } finally {
      w.close();
    }
  }
  if (fixture.kind !== "demo" && selectedStage === null)
    await joinCompletedTraces(outputs, resolve(out, id + ".original.jsonl"));
}
