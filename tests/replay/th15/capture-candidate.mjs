import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "../../th15/web/cpp/helpers.mjs";
import { createCandidateWorld } from "./candidate-world.mjs";
import { capture, identity, row } from "./observation.mjs";
import { selection, loadReplay } from "./fixtures.mjs";
import { repo } from "../../th15/web/target.mjs";
const common = process.env.EAGLER_COMMON_ROOT || resolve(repo, "common");
const { joinCompletedTraces } = await import(pathToFileURL(resolve(common, "testkit/replay-verifier/join-traces.mjs")));
const { fixtures, out } = selection("candidate");
mkdirSync(out, { recursive: true });
for (const fixture of fixtures) {
  const { id } = fixture;
  const { raw, metadata } = await loadReplay(fixture),
    outputs = [];
  for (const { stage, frames } of metadata.stages) {
    const name = fixture.kind === "demo" ? id : id + "-stage" + stage,
      output = resolve(out, name + ".candidate.jsonl");
    outputs.push(output);
    const stream = capture(output, identity(root, raw), "th15/current-wasi-core");
    const world = await createCandidateWorld({ stage, character: metadata.character }, raw, {
      bindCompletion: fixture.kind !== "demo",
    });
    let complete = false;
    try {
      for (let frame = 0; frame < frames; frame++) {
        world.tick();
        stream.tick(row(stage, frame, world.state()));
        if (fixture.kind !== "demo" && world.completed()) {
          complete = true;
          break;
        }
        if (fixture.kind === "demo" && frame + 1 === frames) complete = true;
      }
      assert.ok(complete, "Candidate must complete stored Demo or clear the stage");
      stream.finish({
        complete: true,
        reason: fixture.kind === "demo" ? "replay-fixture-consumed" : "stage-clear",
        evidence: { stage, ticks: stream.ticks },
      });
      console.log(JSON.stringify({ id, stage, ticks: stream.ticks }));
    } finally {
      world.close();
    }
  }
  if (fixture.kind !== "demo") await joinCompletedTraces(outputs, resolve(out, id + ".candidate.jsonl"));
}
