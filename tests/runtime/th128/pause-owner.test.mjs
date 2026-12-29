import assert from 'node:assert/strict';
import test from 'node:test';
import {OriginalPauseController} from '../../../ports/th128/site/runtime/sound.mjs';
import {bootPlay} from './play.mjs';

const actions = new Map([
  [1, 'resume'],
  [2, 'resume'],
  [3, 'title'],
  [6, 'restart'],
]);

function pauseAt(boundary, action = 1) {
  const calls = [],
    entered = Promise.withResolvers(),
    pending = Promise.withResolvers();
  let current = true;
  const wait = (name) => {
    calls.push(name);
    if (name !== boundary || calls.indexOf(name) !== calls.length - 1) return;
    entered.resolve();
    return pending.promise;
  };
  const owner = new OriginalPauseController({
    isCurrent: () => current,
    module: {
      UTF8ToString: (x) => x,
      _th128_world_pause_open() {
        calls.push('open');
        return 1;
      },
      _th128_world_pause_tick() {
        calls.push('tick');
        return 1;
      },
      _th128_world_pause_state() {
        calls.push('snapshot');
        return JSON.stringify({active: true, ready: true, action});
      },
      _th128_world_pause_commit(value) {
        calls.push('commit ' + value);
        return 1;
      },
    },
    releaseInput: () => calls.push('release'),
    consumeSound: () => wait(calls.includes('tick') ? 'step sound' : 'open sound'),
    audio: {
      enter: () => wait(calls.includes('suspend') ? 'wake' : 'open audio'),
      suspend: () => calls.push('suspend'),
      leave: () => wait('leave'),
    },
    onPresentation: () => wait('presentation'),
    onResume: () => calls.push('resume'),
    onTitle: () => calls.push('title'),
    onRestart: () => calls.push('restart'),
  });
  return {
    owner,
    calls,
    entered: entered.promise,
    pending,
    retire() {
      current = false;
    },
  };
}

for (const boundary of ['open audio', 'open sound', 'step sound', 'presentation', 'wake', 'leave']) {
  for (const action of boundary === 'leave' ? actions.keys() : [1]) {
    for (const reject of [false, true]) {
      test(
        'dispose while awaiting ' + boundary + ' action ' + action + (reject ? ' rejected' : ' fulfilled'),
        async () => {
          const {owner, calls, entered, pending} = pauseAt(boundary, action);
          let operation;
          if (boundary.startsWith('open')) {
            operation = owner.open();
          } else {
            await owner.open();
            if (boundary === 'wake') {
              await owner.suspend();
              owner.keyDown('KeyZ');
            }
            operation = owner.step();
          }
          await Promise.race([entered, operation.then(() => assert.fail('did not reach ' + boundary))]);
          if (boundary === 'leave')
            assert.deepEqual(
              calls.filter((c) => c.startsWith('commit ')),
              ['commit ' + action],
            );
          else assert.equal(calls.includes('commit ' + action), false);
          await owner.dispose();
          const before = [...calls];
          if (reject) pending.reject(new Error('obsolete ' + boundary));
          else pending.resolve();
          await operation;
          assert.deepEqual(
            calls,
            before,
            'a retired owner made another native, audio, presentation or callback request',
          );
          assert.equal(owner.active, false);
          assert.equal(owner.closed, true);
          assert.equal(owner.busy, false);
        },
      );
    }
  }
}

for (const [action, callback] of actions) {
  for (const retain of [false, true]) {
    test((retain ? 'live' : 'retired') + ' pause action ' + action + ' after sound', async () => {
      const f = pauseAt('step sound', action);
      await f.owner.open();
      const start = f.calls.length;
      const stepping = f.owner.step();
      await f.entered;
      if (!retain) f.retire();
      f.pending.resolve();
      await stepping;
      const effects = f.calls
        .slice(start)
        .filter((name) => !['step sound', 'snapshot', 'presentation'].includes(name));
      assert.deepEqual(effects, retain ? ['tick', 'commit ' + action, 'release', 'leave', callback] : ['tick']);
      if (retain) assert.equal(f.owner.active, false);
      assert.equal(f.owner.busy, false);
      await f.owner.dispose();
    });
  }
}

test('current audio errors still reject the opening', async () => {
  const {owner, entered, pending} = pauseAt('open audio');
  const opening = owner.open();
  await entered;
  pending.reject(new Error('current audio error'));
  await assert.rejects(opening, /current audio error/);
  assert.equal(owner.busy, false);
});

for (const mode of ['active', 'replaced', 'replaced rejection']) {
  test('page status after ' + mode + ' pause opening', async () => {
    const {state, document, openOriginalNativePause} = await bootPlay({expose: ['openOriginalNativePause']});
    const gate = Promise.withResolvers();
    const owner = {closed: false, active: false, open: () => gate.promise};
    state.nativePause = owner;
    const status = document.querySelector('#status');
    status.textContent = 'before';
    const opening = openOriginalNativePause(true);
    assert.equal(state.nativePausePending, gate.promise);
    const successor = Promise.resolve();
    if (mode !== 'active') {
      owner.closed = true;
      state.action++;
      state.module = {};
      state.nativePause = {};
      state.nativePausePending = successor;
    }
    if (mode === 'replaced rejection') gate.reject(new Error('retired opening failed'));
    else gate.resolve();
    await opening;
    if (mode === 'active') {
      assert.match(status.textContent, /再挑战/);
      assert.equal(state.nativePausePending, null);
    } else {
      assert.equal(status.textContent, 'before');
      assert.equal(state.nativePausePending, successor);
    }
  });
}
