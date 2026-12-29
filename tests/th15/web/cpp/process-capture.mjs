import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { core, root, sha, target } from "./helpers.mjs";
import { createCandidateWorld } from "../../../replay/th15/candidate-world.mjs";
import { inspectReplay } from "../../../replay/th15/inspect-replay.mjs";

export function readProcessCapture({ replay, trace, words, replayHash, traceHash }) {
  const bytes = readFileSync(resolve(root, replay));
  const raw = readFileSync(resolve(root, trace));
  const hashes = { replaySha256: sha(bytes), traceSha256: sha(raw), originalExecutableSha256: target.sha256 };
  if (replayHash || traceHash) {
    assert.equal(hashes.replaySha256, replayHash, "capture belongs to supplied replay");
    assert.equal(hashes.traceSha256, traceHash, "atomic original-process capture");
    assert.equal(
      target.sha256,
      "67a642357c8777089f468aab9c7a0ae346ebdb62849d842a7b7b18d1e6910364",
      "original executable used for capture",
    );
  }
  const stages = new Map();
  assert.ok(words === 16 || words === 20, "Unknown original-process row format");
  assert.equal(raw.length % (4 * words), 0, "Partial original-process frame");
  for (let at = 0; at < raw.length; at += words * 4) {
    const row = Array.from({ length: words }, (_, index) => raw.readUInt32LE(at + index * 4));
    if (!stages.has(row[0])) stages.set(row[0], new Map());
    stages.get(row[0]).set(row[1], row);
  }
  return { bytes, stages, hashes };
}

export async function compareProcessStage(
  capture,
  { stage, character, frames: limit = Infinity },
  { instance, invulnerable, reportBulletCounts, requireEveryFrame, onFrame } = {},
) {
  const samples = capture.stages.get(stage);
  assert.ok(samples?.size, "Missing original frames for stage " + stage);
  let last = 0;
  for (const frame of samples.keys()) last = Math.max(last, frame);
  const frames = Math.min(limit, last);
  const world = await createCandidateWorld({ stage, character }, capture.bytes, { instance, invulnerable });
  const { c, run } = world;
  const presentationCountDifferences = [];
  let checks = 0;
  try {
    for (let frame = 1; frame <= frames; frame++) {
      world.tick();
      const native = samples.get(frame);
      if (requireEveryFrame) assert.ok(native, "no missing original frame " + frame);
      if (!native || native[15] & 0x800) continue;
      const actual = world.state();
      const label = "stage " + stage + " frame " + frame;
      assert.deepEqual(
        actual.slice(0, 13),
        native.slice(1, 14),
        label + " input/player/score/stock/power/game RNG/enemies",
      );
      if (!reportBulletCounts) assert.equal(actual[13], native[14], label + " visible bullets");
      else if (actual[13] !== native[14])
        presentationCountDifferences.push({ frame, cpp: actual[13], native: native[14] });
      let pieces;
      if (native.length === 20) {
        const player = c.run_gameplay_field(run, 1),
          score = c.run_gameplay_field(run, 2);
        const view = new DataView(c.memory.buffer);
        pieces = [view.getInt32(player + 4, true), view.getInt32(player + 40, true), view.getInt32(score + 40, true)];
        assert.deepEqual(pieces, native.slice(17, 20), label + " life/Bomb pieces and extend tier");
      }
      checks++;
      onFrame?.({ frame, actual, native, pieces });
    }
    return { stage, frames, checks, presentationCountDifferences };
  } finally {
    world.close();
  }
}

export async function compareSixStages(capture, { minimumChecks, reportBulletCounts }) {
  const instance = await core();
  const { character, stages } = await inspectReplay(capture.bytes, { instance });
  const results = [];
  for (let stage = 1; stage <= 6; stage++) {
    const record = stages.find((entry) => entry.stage === stage);
    assert.ok(record, "Missing replay stage " + stage);
    const result = await compareProcessStage(capture, { ...record, character }, { instance, reportBulletCounts });
    assert.ok(result.checks > minimumChecks, "Too few original-process checks in stage " + stage);
    results.push(result);
  }
  return { results, checks: results.reduce((sum, row) => sum + row.checks, 0) };
}
