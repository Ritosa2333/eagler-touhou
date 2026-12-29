import assert from "node:assert/strict";
import { core, memory, string } from "../../th15/web/cpp/helpers.mjs";
import { preloadStage } from "../../th15/web/cpp/stage-assets-fixture.mjs";

export async function createCandidateWorld(
  { stage, character },
  replay,
  { bindCompletion, setViewport = true, instance, invulnerable } = {},
) {
  const c = instance ?? (await core()),
    asset = preloadStage(c, stage, character);
  const run = c.run_session_create(asset.fixture),
    p = c.allocate(replay.length),
    out = c.allocate(64);
  let completion = 0;
  function close() {
    if (completion) c.run_session_oracle_completion_delete(completion);
    c.run_session_delete(run);
    asset.close();
    c.release(p);
    c.release(out);
  }
  try {
    memory(c, p, replay.length).set(replay);
    if (setViewport) c.stage_assets_viewport(asset.fixture, 128, 16, 320, 16);
    assert.equal(c.run_session_load(run, stage, character, p, replay.length), 1, string(c, c.run_session_error(run)));
    if (bindCompletion) {
      completion = c.run_session_oracle_completion_create(run);
      assert.ok(completion, "Missing replay completion controller");
    }
  } catch (error) {
    close();
    throw error;
  }
  return {
    c,
    run,
    out,
    close,
    tick() {
      const ok = invulnerable ? c.run_session_step_world_input(run, 0, 1) : c.run_session_step_world(run);
      assert.equal(ok, 1, string(c, c.run_session_error(run)));
    },
    state() {
      c.run_session_world_state(run, out);
      return Array.from(new Uint32Array(c.memory.buffer, out, 16));
    },
    completed() {
      return Boolean(completion && c.run_session_oracle_completed(completion));
    },
  };
}
