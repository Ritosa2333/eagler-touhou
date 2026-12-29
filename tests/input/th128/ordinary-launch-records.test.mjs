import assert from 'node:assert/strict';
import test from 'node:test';
import { launchWorld } from './world-launch.mjs';
import { profileFixture } from '../../storage/th128/native-score/score-fixture.mjs';

const records = (run) => run.calls.filter(([name]) => name !== 'context');

test('a scheduled frame waits for ordinary profile restore and native recording at frame zero', async () => {
  const run = await launchWorld({ profile: profileFixture() });
  await run.waitForRead();
  await run.schedule();
  assert.deepEqual(records(run), [['observe']]);
  run.release();
  await run.finished;
  assert.deepEqual(records(run), [['observe'], ['restore', 0, 52232], ['begin', 34772]]);
  assert.equal(run.state.nativeScoreRevision, 7);
  await run.schedule();
  assert.deepEqual(run.calls.at(-1), ['tick', 1]);
});

test('a cancelled launch does not restore a late profile or publish a World', async () => {
  const run = await launchWorld({ profile: profileFixture() });
  await run.waitForRead();
  run.state.action++;
  run.release();
  await run.finished;
  assert.deepEqual(records(run), [['observe']]);
  assert.equal(run.state.active, false);
  assert.equal(run.state.worldMode, false);
});

test('a fresh profile, carried ordinary record and native playback keep distinct entry paths', async () => {
  const fresh = await launchWorld();
  fresh.release();
  await fresh.finished;
  assert.deepEqual(records(fresh), [['observe'], ['restore', 0, 0], ['begin', 34772]]);
  assert.equal(fresh.state.nativeScoreRevision, 0);
  const carry = await launchWorld({ carryToken: 1 });
  await carry.finished;
  assert.deepEqual(records(carry), [['begin', 65536]]);
  let bound = false;
  const replay = await launchWorld({
    playback: {
      stageInitial: () => ({}),
      bindNativeStage() {
        bound = true;
      },
    },
  });
  await replay.finished;
  assert.equal(bound, true);
  assert.deepEqual(records(replay), [['transition']]);
});
