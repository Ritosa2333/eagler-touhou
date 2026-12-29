import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { port, repo } from "../../th15/web/target.mjs";
import { sha } from "../../th15/web/cpp/helpers.mjs";
import { inspectReplay } from "./inspect-replay.mjs";

const common = process.env.EAGLER_COMMON_ROOT || resolve(repo, "common");
const { validateCorpus } = await import(pathToFileURL(resolve(common, "testkit/replay-verifier/corpus.mjs")));
const { options } = await import(pathToFileURL(resolve(common, "testkit/replay-verifier/file-suite.mjs")));
const corpus = validateCorpus(JSON.parse(readFileSync(new URL("./corpus.json", import.meta.url))));

export function selection(provider) {
  const args = options();
  const lane = args.lane || "all";
  const ids = args.case ? [args.case] : lane === "all" ? Object.values(corpus.suites).flat() : corpus.suites[lane];
  assert.ok(Array.isArray(ids) && ids.length, "Unknown or empty suite " + lane);
  const fixtures = ids.map((id) => {
    const fixture = corpus.cases.find((entry) => entry.id === id);
    assert.ok(fixture, "Unknown fixture " + id);
    return fixture;
  });
  const out = args.output ? resolve(args.output) : resolve(port, "artifacts/replay-verifier", provider);
  return { fixtures, out, stage: args.stage === undefined ? null : Number(args.stage) };
}

export async function loadReplay(fixture) {
  const path = resolve(port, fixture.source);
  const raw = readFileSync(path);
  assert.equal(sha(raw), fixture.replaySha256, "Replay hash mismatch for " + fixture.id);
  const metadata = await inspectReplay(raw);
  assert.ok(metadata.stages.length, "Missing stages in " + fixture.id);
  if (fixture.kind !== "demo") {
    assert.equal(metadata.clearStage, 8);
    assert.equal(metadata.character, fixture.character);
    assert.equal(metadata.difficulty, fixture.difficulty);
    assert.deepEqual(
      metadata.stages.map((s) => s.stage),
      fixture.stages,
    );
  }
  return { path, raw, metadata };
}
