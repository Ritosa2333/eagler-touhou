import test from 'node:test';
import assert from 'node:assert/strict';
import {MenuAudioGate, OriginalPauseController} from '../../../ports/th128/site/runtime/sound.mjs';
import {audioQueue} from './audio-context.mjs';

function fixture() {
  const audio = audioQueue();
  const open = () => new MenuAudioGate(audio.queue, {createContext: audio.createContext});
  return {...audio, gate: open(), successor: open};
}

function restored(f) {
  assert.equal(f.queue.context, f.game);
  assert.equal(f.game.state, 'running');
  assert.deepEqual(f.closes, ['menu1']);
}

test('menu takes the game queue and releases only its own channels', async () => {
  const f = fixture();
  await f.gate.enter();
  const menu = f.queue.context;
  assert.equal(menu.name, 'menu1');
  for (const context of [menu, f.game]) {
    f.queue.channels.set(context.name, {id: context.name, source: {context}, gain: {context}});
  }
  await f.gate.leave();
  restored(f);
  assert.deepEqual(f.stops, ['menu1']);
});

for (const point of ['game1.suspend', 'menu1.resume']) {
  test('dispose during ' + point + ' never assigns the expired menu back to the queue', async () => {
    const f = fixture(),
      block = f.hold(point);
    const entering = assert.rejects(f.gate.enter());
    await block.entered;
    const before = f.writes.length,
      resumed = f.resumes.length;
    const leaving = f.gate.leave();
    block.release();
    await Promise.all([entering, leaving]);
    restored(f);
    assert.ok(!f.writes.slice(before).includes('menu1'));
    assert.ok(f.resumes.slice(resumed).filter((name) => name === 'game1').length <= 1);
  });
}

test('a successor takes the queue after a pending entry was retired', async () => {
  const f = fixture(),
    block = f.hold('game1.suspend'),
    next = f.successor();
  const opening = assert.rejects(f.gate.enter());
  await block.entered;
  const retiring = f.gate.leave(),
    entering = next.enter();
  block.release();
  await Promise.all([opening, retiring, entering]);
  assert.equal(f.queue.context.name, 'menu2');
  await next.leave();
});

test('a closed game context cannot be resumed by cleanup', async () => {
  const f = fixture(),
    block = f.hold('game1.suspend');
  const opening = assert.rejects(f.gate.enter());
  await block.entered;
  f.game.state = 'closed';
  const leaving = f.gate.leave();
  block.release();
  await Promise.all([opening, leaving]);
  assert.equal(f.queue.context, f.game);
  assert.ok(!f.resumes.includes('game1'));
});

for (const same of [true, false]) {
  for (const cancel of [false, true]) {
    test(
      (cancel ? 'cancel' : 'complete') + ' waiting entry on ' + (same ? 'same' : 'new') + ' gate during prior close',
      async () => {
        const f = fixture(),
          block = f.hold('menu1.close');
        await f.gate.enter();
        const leaving = f.gate.leave();
        await block.entered;
        const next = same ? f.gate : f.successor();
        const entering = next.enter();
        if (cancel) {
          const rejected = assert.rejects(entering);
          const retiring = next.leave();
          block.release();
          await Promise.all([leaving, rejected, retiring]);
          assert.equal(f.menus.length, 1);
          restored(f);
        } else {
          await Promise.resolve();
          await Promise.resolve();
          assert.equal(f.menus.length, 1);
          block.release();
          await Promise.all([leaving, entering]);
          assert.equal(f.queue.context.name, 'menu2');
          assert.equal(f.gate.menu?.name, same ? 'menu2' : undefined);
          await next.leave();
          assert.equal(f.queue.context, f.game);
          assert.deepEqual(f.closes, ['menu1', 'menu2']);
        }
      },
    );
  }
}

test('a waiting entry can be cancelled after previous cleanup resolved', async () => {
  const f = fixture();
  await f.gate.enter();
  await f.gate.leave();
  const cancelled = assert.rejects(f.gate.enter());
  await f.gate.leave();
  await cancelled;
  assert.equal(f.menus.length, 1);
  restored(f);
});

test('a late suspend state change is undone before cleanup finishes', async () => {
  const f = fixture(),
    entry = Promise.withResolvers(),
    ready = Promise.withResolvers();
  f.game.suspend = async () => {
    entry.resolve();
    await ready.promise;
    f.game.state = 'suspended';
  };
  const entering = assert.rejects(f.gate.enter());
  await entry.promise;
  const leaving = f.gate.leave();
  ready.resolve();
  await Promise.all([entering, leaving]);
  restored(f);
});

test('concurrent leaves close the same menu exactly once', async () => {
  const f = fixture(),
    block = f.hold('menu1.close');
  await f.gate.enter();
  const first = f.gate.leave();
  await block.entered;
  const second = f.gate.leave();
  block.release();
  await Promise.all([first, second]);
  restored(f);
});

test('a current resume error is reported after cleanup', async () => {
  const f = fixture(),
    block = f.hold('menu1.resume');
  const entering = assert.rejects(f.gate.enter(), /real menu resume failure/);
  await block.entered;
  block.fail(Error('real menu resume failure'));
  await entering;
  restored(f);
});

for (const existing of [false, true]) {
  for (const blocked of [true, false]) {
    test(
      'leave cancels ' + (blocked ? 'blocked' : 'late') + ' resume of ' + (existing ? 'existing' : 'new') + ' menu',
      async () => {
        const f = fixture();
        if (existing) {
          await f.gate.enter();
          await f.gate.suspend();
        }
        const block = f.hold('menu1.resume');
        const opening = assert.rejects(f.gate.enter());
        await block.entered;
        const leaving = f.gate.leave();
        if (!blocked) block.release();
        await Promise.all([leaving, opening]);
        restored(f);
      },
    );
  }
}

for (const boundary of ['enter', 'leave']) {
  test('pause controller disposal during audio ' + boundary, async () => {
    const f = fixture(),
      audio = f.gate,
      block = f.hold(boundary === 'enter' ? 'game1.suspend' : 'menu1.close');
    let opens = 0,
      commits = 0,
      resumes = 0;
    const module = {
      UTF8ToString: (p) => p,
      _th128_world_error: () => '',
      _th128_world_pause_open() {
        ++opens;
        return 1;
      },
      _th128_world_pause_tick: () => 1,
      _th128_world_pause_state: () => JSON.stringify({active: true, action: 1}),
      _th128_world_pause_commit() {
        ++commits;
        return 1;
      },
    };
    const owner = new OriginalPauseController({
      module,
      audio,
      releaseInput() {},
      consumeSound: async () => {},
      onResume() {
        ++resumes;
      },
      onTitle() {
        throw Error('unexpected Title');
      },
      onRestart() {
        throw Error('unexpected restart');
      },
    });
    let operation;
    if (boundary === 'enter') {
      operation = owner.open();
      await block.entered;
    } else {
      await owner.open();
      operation = owner.step();
      await block.entered;
      assert.equal(commits, 1);
    }
    const disposing = owner.dispose();
    block.release();
    await Promise.all([operation, disposing]);
    assert.equal(owner.closed, true);
    assert.equal(owner.active, false);
    assert.equal(owner.busy, false);
    assert.equal(resumes, 0);
    assert.equal(opens, boundary === 'enter' ? 0 : 1);
    assert.equal(commits, boundary === 'enter' ? 0 : 1);

    restored(f);
  });
}
