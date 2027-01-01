import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {Pc98RollbackCore} from '../../common/families/pc98/rollback-client.mjs';

// The program check must use both artifacts. A missing build should fail the
// check instead of quietly exercising the standalone controller.
const programs = process.env.PC98_TEST_PROGRAMS;
const runtime = process.env.TH03_TEST_RUNTIME || (programs && resolve(programs, 'th03/build-eagler'));
const root = resolve(runtime || resolve(import.meta.dirname, '../../ports/th03/web'));
const load = name => import(pathToFileURL(resolve(root, name + '.mjs')));
const {packTouch} = await import(pathToFileURL(resolve(root, 'touch-input.js')));
const {timelineOptions}=await load('native-rollback');
const timeline=await WebAssembly.compile(await readFile(runtime
  ? resolve(root,'rollback-core.wasm')
  : resolve(import.meta.dirname,'../../common/families/pc98/rollback-core.wasm')));
const {createNativeMatch} = await load('native-match');
const {createRollbackMatch} = await load('native-match-rollback');
const {createMatchInput} = await load('native-match-input');
const {createConfirmedDriver, createConfirmedReplica} = await load('native-confirmed-driver');
const {createRoomRecorder} = await load('native-room-recorder');
const {encodeReplay, decodeReplay} = await load('native-replay');
const core = process.env.TH03_TEST_CORE || (programs && resolve(programs, 'th03/native-core/match-core.mjs'));
const createCore = core && (await import(pathToFileURL(resolve(core)))).default;

async function instrument() {
  const game = createCore && await createCore();
  if (game) {
    assert.equal(game._boot(), 1);
    assert.equal(typeof game._th03_classic_prepare_pair, 'function');
  }
  const calls = [], slots = new Map(), touch = [];
  let focus;
  return {
    calls, HEAPU8: new Uint8Array([8, 1, 1, 0]),
    get HEAP32() { return game?.HEAP32; },
    _th03_classic_prepare_pair: game?._th03_classic_prepare_pair,
    _th03_classic_menu: game?._th03_classic_menu,
    _th03_classic_release_visual: game?._th03_classic_release_visual,
    pauseSnapshot(pause) {
      const state = pause.capture();
      if (game) state.previous = [game._previous_buttons(0), game._previous_buttons(1)];
      return state;
    },
    _th03_classic_scene: () => 9,
    _th03_classic_surrender_allowed: () => 0,
    _th03_classic_paused: () => 0,
    _th03_classic_boundary: () => 0,
    _th03_semantic_replay_samples: () => calls.length,
    _th03_classic_audio_commands: () => 0,
    _th03_classic_audio_command_count: () => 1,
    _th03_classic_charge_enable() {},
    _th03_classic_speculative() {},
    _th03_classic_defer_audio() {},
    _th03_classic_touch(seat, ...values) {
      touch[seat] = values;
      game?._th03_classic_touch(seat, ...values);
    },
    _th03_classic_assist_pair(...pair) {
      focus = pair;
      game?._th03_classic_assist_pair(...pair);
    },
    _th03_classic_step_pair(...native) {
      calls.push({native, focus, touch: touch.slice()});
      return game ? game._step_match(...native) : 0;
    },
    _th03_classic_capture(slot) {
      slots.set(slot, calls.length);
      return game ? game._th03_classic_capture(slot) : 1;
    },
    _th03_classic_restore(slot) {
      calls.length = slots.get(slot);
      return game ? game._th03_classic_restore(slot) : 1;
    },
    snapshot() {
      if (!game) return;
      const start = game._saved_bytes(), length = game._saved_size();
      assert(start > 0 && length > 0);
      return game.HEAPU8.slice(start, start + length);
    },
  };
}

async function play(pairs, {seat = 0, lockstep = false, delay = 0} = {}) {
  const engine = await instrument();
  const tasks = [], emitted = [], audio = [], tape = [], received = [];
  let samples = 0;
  const recorder = createRoomRecorder({focus: true, onError: assert.fail,
    createWorker: () => ({postMessage: message => {
      if (message.type === 'append') tape.push(...message.rows);
    }, terminate() {}})});
  const channel = {send: text => emitted.push(JSON.parse(text))};
  const match = (lockstep ? createNativeMatch : createRollbackMatch)({
    seat, core:new Pc98RollbackCore(timeline,timelineOptions(seat)), engine, channel, now: () => 0, schedule: callback => tasks.push(callback),
    onError: assert.fail, sample: () => pairs[samples++][seat],
    confirmedAudio: {push: bytes => audio.push([...bytes]), stop() {}},
    onConfirmedInput(frame, inputs, meta) {
      assert.equal(received.length, frame, 'effects must be confirmed once and in order');
      received.push({inputs, ...meta});
      recorder.append(inputs, meta.charge);
    },
  });
  const deliver = frame => channel.onmessage({data: JSON.stringify({
    type: lockstep ? 'native-input' : 'native-rollback-input', frame, input: pairs[frame][1 - seat],
  })});
  const drain = () => {
    for (let n = 0; tasks.length; ++n) {
      assert(n <= pairs.length, 'bounded recovery');
      tasks.shift()();
    }
  };
  for (let frame = 0; frame < pairs.length; frame++) {
    if (!delay) deliver(frame);
    match.tick();
    if (delay && frame >= delay) deliver(frame - delay);
    drain();
  }
  for (let frame = pairs.length - delay; frame < pairs.length; frame++) deliver(frame);
  drain();
  assert.equal(samples, pairs.length);
  assert.equal(match.frame, pairs.length);
  assert.deepEqual(received.map(row => row.inputs), pairs);
  assert.equal(emitted.filter(message => message.type.endsWith('-input')).length, pairs.length);
  if (!lockstep) {
    assert.equal(match.confirmed, pairs.length);
    assert.equal(audio.length, pairs.length);
    if (delay) assert(match.snapshotStats.restores > 0 && match.rollbacks > 0);
  }
  recorder.save({...engine, _th03_classic_replay_size: () => 4, _th03_classic_replay_data: () => 0});
  assert.deepEqual(tape, pairs);
  recorder.stop();
  const pause = engine.pauseSnapshot(match.pause);
  match.stop();
  return {received, tape, audio, pause, calls: engine.calls, snapshot: engine.snapshot()};
}

test('scene 9 keeps both lanes and toggles only the second charge bit', async () => {
  for (const [second, expected] of [[104, [36, 40, 36, 2]], [584, [36, 40, 36, 0]]]) {
    const pairs = [[516, second]];
    for (const lockstep of [true, false]) {
      const {calls, received} = await play(pairs, {lockstep});
      assert.deepEqual(calls, [{native: expected, focus: [false, true],
        touch: [[false, false, false, 0, 0], [false, false, false, 0, 0]]}]);
      assert.deepEqual(received[0].native, expected);
    }
    const engine = await instrument();
    createConfirmedDriver(engine).step(pairs[0]);
    assert.deepEqual(engine.calls[0].native, expected);
    createConfirmedReplica(engine).step({inputs: pairs[0], appliedInputs: pairs[0], native: [1, 2, 3, 0]});
    assert.deepEqual(engine.calls[1].native, [1, 2, 3, 0], 'spectators must not recalculate autofire');
  }
});

test('rollback restores the two independent selection timers, charge latches and pause edges', async () => {
  const engine = await instrument();
  let scene = 3;
  engine._th03_classic_scene = () => scene;
  const input = createMatchInput(engine, {});
  function capture(slot) {
    assert.equal(engine._th03_classic_capture(slot), 1);
    const state = input.capture(), pause = engine.pauseSnapshot(input.pause);
    assert.equal(state === null, !!core);
    return () => {
      assert.equal(engine._th03_classic_restore(slot), 1);
      input.restore(state);
      assert.deepEqual(input.capture(), state);
      assert.deepEqual(engine.pauseSnapshot(input.pause), pause);
    };
  }
  input.prepare([512, 0], 0);
  input.prepare([512, 32], 1);
  if (!core) {
    const {fire} = input.capture();
    assert.notDeepEqual(fire[0], fire[1]);
  }
  const restoreSelection = capture(0);
  const suffix = () => Array.from({length: 6}, (_, index) => input.prepare([0, 0], index + 2).native);
  const expected = suffix();
  assert(expected.some(([first, second]) => first !== second));
  restoreSelection();
  assert.deepEqual(suffix(), expected);
  scene = 9;
  input.prepare([512, 32], 8);
  if (!core) assert.deepEqual(input.capture().fire.map(item => item.charging), [false, true]);
  const restoreCombat = capture(1);
  assert.equal(input.prepare([128, 0], 9).native, null);
  const restorePause = capture(2);
  assert.equal(input.prepare([0, 0], 10).native, null);
  assert.equal(input.prepare([128, 0], 11).menu.resumed, true);
  restorePause();
  assert.equal(input.prepare([128, 0], 10).native, null, 'held pause must not resume');
  restoreCombat();
  assert.equal(input.prepare([0, 512], 9).native[1], 0, 'charge release precedes rapid fire');
});

for (const seat of [0, 1]) test('late seat ' + (2 - seat) + ' matches on-time play, replay and spectator', async () => {
  const pairs = Array.from({length: 72}, (_, n) => [
    (n % 13 < 7 ? 516 : 8) | (n % 11 < 3 ? 32 : 0),
    (n % 9 < 4 ? 104 : 4) | (n % 15 < 10 ? 512 : 0),
  ]);
  pairs[19][0] = packTouch(516, {active: true, begin: true, x: -77, y: 31});
  pairs[20][1] = packTouch(104, {active: true, unlimited: true, x: 5, y: -1});
  const expected = await play(pairs, {seat});
  assert.deepEqual(expected.calls[19].touch[0], [true, true, false, -77, 31]);
  assert.deepEqual(expected.calls[20].touch[1], [true, false, true, 5, -1]);
  const corrected = await play(pairs, {seat, delay: 5});
  assert.deepEqual(corrected, expected);
  const file = await encodeReplay(corrected.tape, true, new Uint8Array([1, 2, 3]));
  const replay = await decodeReplay(file);
  const player = await instrument(), spectator = await instrument();
  const driver = createConfirmedDriver(player, {focus: replay.focus});
  const replica = createConfirmedReplica(spectator);
  for (const pair of replay.rows) driver.step(pair);
  for (const row of corrected.received) replica.step(row);
  assert.deepEqual(player.pauseSnapshot(driver.pause), corrected.pause);
  assert.deepEqual(replica.pause.capture(), corrected.pause);
  for (const engine of [player, spectator]) {
    assert.deepEqual(engine.calls, expected.calls);
    assert.deepEqual(engine.snapshot(), expected.snapshot);
  }
});

test('failed lockstep does not publish a frame or record an input', async () => {
  const engine = await instrument(), channel = {send() {}}, events = [];
  engine._th03_classic_step_pair = () => -1;
  const match = createNativeMatch({seat: 0, core:new Pc98RollbackCore(timeline,timelineOptions(0)), engine, channel, sample: () => 0,
    onError: () => events.push('error'), onFrame: () => events.push('frame'),
    onConfirmedInput: () => events.push('confirmed')});
  match.tick();
  channel.onmessage({data: JSON.stringify({type:'native-input',frame:0,input:0})});
  assert.equal(match.running, false);
  assert.equal(match.frame, 0);
  assert.deepEqual(events, ['error']);
});

test('the spectator rejects a damaged charge sample before consuming the pause edge', async () => {
  const engine = await instrument();
  const replica = createConfirmedReplica(engine);
  const initial = replica.pause.capture();
  const row = {inputs: [128, 0], native: [0, 0, 0, 0], appliedInputs: [0, 0],
    charge: [[0, 0, -1, 0], [0, 0, -1, 99]]};
  assert.throws(() => replica.step(row), /观战蓄力/);
  assert.equal(replica.frame, 0);
  assert.deepEqual(replica.pause.capture(), initial);
  assert.deepEqual(engine.calls, []);
  assert.equal(replica.step({inputs: [128, 0], native: null}), false);
  assert.equal(replica.pause.state.owner, 0);
});

test('late charge alone corrects an exact keyboard frame and releases effects once', async () => {
  const engine = await instrument(), channel = {send() {}}, tasks=[], published=[], commands=[];
  const core = new Pc98RollbackCore(timeline,timelineOptions(0));
  const idle = [0,0,-1,0], charging = [1024,0,-1,4];
  engine._th03_classic_surrender_allowed = () => 1;
  engine._th03_classic_charge_set = () => {};
  engine._th03_classic_charge_get = (_seat,field) => idle[field];
  const match = createRollbackMatch({seat:0,core,engine,channel,sample:()=>0,onError:assert.fail,
    now:()=>0, schedule:step=>tasks.push(step),
    onConfirmedInput:(frame,_,record)=>published.push([frame,record.charge]),
    confirmedAudio:{push:bytes=>commands.push([...bytes]),stop(){}}});
  const deliver = msg=>channel.onmessage({data:JSON.stringify(msg)});
  deliver({type:'native-rollback-input',frame:0,input:0});
  assert(match.tick());
  assert.equal(core.settled,1);
  assert.equal(core.dirty,null);
  assert.deepEqual(published,[]);
  deliver({type:'native-charge',frame:0,sample:charging});
  assert(match.tick());
  assert.equal(match.frame,2);
  assert.deepEqual(published,[]);
  while(tasks.length) tasks.shift()();
  assert.equal(match.rollbacks,1);
  assert.deepEqual(published,[[0,[idle,charging]]]);
  assert.equal(commands.length,1);
  deliver({type:'native-charge',frame:0,sample:charging});
  assert.equal(commands.length,1);
  match.stop();
});

test('a queued correction keeps one paint before replay without repeating touch motion', async () => {
  const engine = await instrument(), tasks=[], channel={send() {}}, published=[];
  const core = new Pc98RollbackCore(timeline,timelineOptions(0));
  const match = createRollbackMatch({seat:0,core,engine,channel,sample:()=>0,onError:assert.fail,
    now:()=>0,schedule:step=>tasks.push(step),confirmedAudio:{push(){},stop(){}},
    onConfirmedInput:(frame,pair)=>published.push([frame,pair[1]])});
  assert(match.tick());
  const first = packTouch(1024|16|2,{x:-8192,y:8191,begin:true,active:true,unlimited:true});
  const held = packTouch(1024|2,{active:true,unlimited:true});
  const deliver = (frame,input)=>channel.onmessage({data:JSON.stringify({type:'native-rollback-input',frame,input})});
  deliver(0,first);
  assert.equal(core.dirty,0);
  assert.equal(core.prepare(1),null);
  assert(match.tick());
  assert.equal(match.frame,2);
  assert.deepEqual(published,[]);
  while(tasks.length)tasks.shift()();
  assert.equal(core.dirty,null);
  assert.deepEqual(published,[[0,first]]);
  deliver(1,held);
  assert.deepEqual(published,[[0,first],[1,held]]);
  assert.equal(match.rollbacks,1);
  match.stop();
});

for (const late of [false, true]) test('a second resume tap can complete an active charge frame' + (late ? ' after correction' : ''), async () => {
  const peers = [], tasks = [], samples = [[128, 0, -1, 4], [129, 0, -1, 4]];
  for (const seat of [0, 1]) {
    const engine = await instrument(), sent = [], rows = [];
    const inputs = seat ? [128, 2049, 2049, 516] : [0, 0, 0, 104];
    const channel = {send: text => sent.push(JSON.parse(text))};
    engine._th03_classic_surrender_allowed = () => 1;
    engine._th03_classic_charge_set = () => {};
    engine._th03_classic_charge_get = (p, field) => samples[p][field];
    const match = createRollbackMatch({seat, engine, channel, sample: () => inputs.shift(),
      core: new Pc98RollbackCore(timeline, timelineOptions(seat)),
      now: () => 0, onError: assert.fail, schedule: task => tasks.push(task),
      confirmedAudio: {push() {}, stop() {}},
      onConfirmedInput: (frame, pair, meta) => rows.push([frame, pair, meta.native, meta.charge]),
    });
    peers.push({match, engine, rows, channel, tick: () => match.tick(), send(frame, type = 'native-rollback-input') {
      const index = sent.findIndex(row => row.frame === frame && row.type === type);
      assert.notEqual(index, -1, 'seat ' + seat + ' must produce ' + type + ' for frame ' + frame);
      peers[1 - seat].channel.onmessage({data: JSON.stringify(sent.splice(index, 1)[0])});
    }});
  }
  const [guest, owner] = peers;
  const drain = () => { while (tasks.length) tasks.shift()(); };
  owner.tick(); owner.send(0); guest.tick(); guest.send(0); owner.tick();
  assert.equal(owner.match.pause.state.owner, 1);
  // Sample both taps while the first awaits a reply. Only the first one resumes.
  assert.equal(owner.tick(), false);
  assert.equal(owner.tick(), false);
  owner.send(1); guest.tick(); guest.send(1); owner.tick();
  assert.equal(owner.match.pause.state.owner, null);
  if (!late) owner.send(2);
  guest.tick(); guest.send(2); guest.send(2, 'native-charge');
  owner.tick();
  if (late) owner.send(2);
  guest.tick(); // Allow a presentation tick ahead of the queued repair.
  owner.send(2, 'native-charge');
  drain();
  owner.tick();
  for (const peer of peers) { peer.send(3); peer.send(3, 'native-charge'); }
  drain();
  for (const {match, rows} of peers) {
    assert.equal(match.confirmed, 4);
    assert.deepEqual(rows.map(row => row[3]), [undefined, undefined, samples, samples]);
    match.stop();
  }
  assert.deepEqual(owner.rows, guest.rows);
  assert.deepEqual(owner.engine.snapshot(), guest.engine.snapshot());
});

if (runtime && core) test('mixed play ticks the mixer for a silent active frame but not for a paused row', async t => {
  // Keep the packaged connectGame and TH03 driver. Supply exact room rows in memory.
  const {registerHooks} = await import('node:module');
  const source = 'export {connectGame} from ' + JSON.stringify(pathToFileURL(resolve(root, 'pc98-web-room.mjs')).href) +
    '; export const openRoom = ({options}) => options;';
  const hooks = registerHooks({resolve(name, context, next) {
    if (name === './pc98-web-room.mjs' && context.parentURL?.endsWith('/native-peer-match.mjs'))
      return {url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true};
    return next(name, context);
  }});
  t.after(() => hooks.deregister());
  globalThis.document = {querySelector: () => null};
  t.after(() => { delete globalThis.document; });
  const {createPeerMatch} = await load('native-peer-match');
  const engine = await instrument(), committed = [], confirmed = [];
  Object.assign(engine, {
    _th03_selection_index: p => p, _th03_classic_match_serial: () => 1, _th03_classic_match_winner: () => -1,
    _th03_classic_audio_command_count: () => 0, _th03_classic_audio: () => 0, _th03_classic_audio_frames: () => 0,
    _th03_classic_audio_commit(count) { committed.push([engine.calls.length, count]); return 0; },
  });
  const rows = [[516, 104], [0, 128], [0, 0], [0, 128]];
  const room = {header: {}, status: {}, frame: 0, dirty: null, pump: () => true,
    get confirmed() { return this.frame; }, prepare() { return {inputs: rows[this.frame]}; },
    commit() { this.frame++; }, discard() {}, close() {},
  };
  const match = createPeerMatch({seat: 1, engine, launch: room, onFrame() {}, onConfirmedInput: f => confirmed.push(f)});
  t.after(() => match.stop());
  rows.forEach(() => assert(match.tick()));
  assert.deepEqual(confirmed, [0, 1, 2, 3]);
  assert.deepEqual(committed, [[1, 0], [2, 0]]);
});
