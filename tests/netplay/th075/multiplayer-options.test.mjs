import test from 'node:test';
import {parseSpectatorPlayback} from '../../../launcher/src/launcher/spectator-playback.mts';
import assert from 'node:assert/strict';
import {Multiplayer,validateMultiplayerOptions} from '../../../ports/th075-mp/web/sdl-runtime/multiplayer.mjs';
globalThis.location={href:'https://example.test/runtime/th075.html'};
const base={netplayUrl:'wss://example.test/netplay?room=th075mp-1234&run=1&player=0',
  netplayMode:'lan',netplayPlayerCount:2,netplayPlayer:0,netplaySeed:1947,netplayDifficulty:1,
  netplayAdonisMode:1,netplayPredictionLimit:0,netplayInputDelay:2,netplayInputDelayAuto:false,
  netplayLoadouts:[{character:0,shot:0},{character:10,shot:8}]};
const viewer={...base,netplayPlayer:null,netplaySpectator:true,netplaySpectatorId:'viewer_1234',
  netplayUrl:base.netplayUrl.replace('player=0','spectator=viewer_1234')};

test('room, timing, loadouts and spectator URLs must match player options', () => {
  assert.equal(validateMultiplayerOptions(base).spectator,false);
  for(const patch of [{netplayPlayerCount:3},{netplayAdonisMode:0},{netplayAdonisMode:2},
    {netplayPredictionLimit:1},{netplayInputDelay:10},{netplaySeed:65536},
    {netplayDifficulty:4},{netplayLoadouts:[{character:11,shot:0},{character:0,shot:0}]},
    {netplayUrl:base.netplayUrl.replace('&player=0','')}])assert.throws(()=>validateMultiplayerOptions({...base,...patch}));
  assert.equal(validateMultiplayerOptions({...base,netplayAdonisMode:0,netplayPredictionLimit:8,netplayInputDelay:0}).spectator,false);
  for(const patch of [{netplayPredictionLimit:0},{netplayPredictionLimit:9},{netplayInputDelay:1},{netplayInputDelayAuto:true}])assert.throws(()=>validateMultiplayerOptions({...base,netplayAdonisMode:0,netplayPredictionLimit:8,netplayInputDelay:0,...patch}));
  assert.equal(validateMultiplayerOptions(viewer).spectator,true);
  assert.throws(()=>validateMultiplayerOptions({...viewer,netplayUrl:viewer.netplayUrl+'&player=0'}));
  assert.throws(()=>validateMultiplayerOptions({...viewer,netplaySpectatorId:'another_1234'}));
});

function session(options) {
  const transport = {relay: {readyState: 1}, peers: new Map()};
  // th075_mp_playback_state returns ten u32. Marks are separate triples.
  const memory = new Uint32Array(32);
  const events = [], calls = [];
  const core = {
    th075ContentIdentity: 'split-data', HEAPU32: memory, HEAPU8: new Uint8Array(memory.buffer),
    ccall(name, _type, _types, args) {
      calls.push([name, args]);
      if (name === 'th075_mp_begin') globalThis.__eaglerPeerTransport = transport;
      return 1;
    },
    _th075_mp_calibration: () => 0,
    _th075_mp_playback_state: () => 4,
    _th075_mp_playback_marks: () => 44,
    _th075_mp_end() { delete globalThis.__eaglerPeerTransport; },
  };
  const client = new Multiplayer({core, options, build: {version: 'test'},
    emit: (event, fields) => events.push({event, ...fields}), onError: error => {throw error;}, isBusy: () => true});
  const report = (state, marks) => {
    assert.equal(state.length, 10);
    assert.equal(marks.length, state[7] * 3);
    memory.set(state, 1);
    memory.set(marks, 11);
    client.reportPlayback();
    const value = parseSpectatorPlayback(events.at(-1)?.spectatorPlayback);
    assert.ok(value, 'the launcher must accept the actual playback report');
    return value;
  };
  return {client, calls, events, transport, report};
}

test('only the two playing seats prepare selection or loadouts before connecting', async () => {
  for (const [selection, seat] of [[true, 0], [false, 1], [false, 0], [true, 1]]) {
    const url = base.netplayUrl.replace('player=0', 'player=' + seat);
    const {client, calls} = session({...base, netplayPlayer: seat, netplayUrl: url, netplayInGameSelection: selection});
    try {
      await client.connect();
      assert.deepEqual(calls[0], selection
        ? ['th075_mp_prepare_selection', [1947, 1]]
        : ['th075_mp_prepare', [1947, 0, 10, 0, 8, 1]]);
      assert.equal(calls[1][0], 'th075_mp_begin');
      assert.deepEqual(calls[1][1].slice(0, 3), [url, '', seat]);
      assert.equal(globalThis.__eaglerNetplaySpectator, false);
    } finally {
      client.close();
    }
  }
});

test('spectator starts at the first confirmed frame and follows the installed match boundary', async () => {
  const {client, calls, events, transport, report} = session({...viewer, netplayInGameSelection: true});
  try {
    await client.connect();
    assert.deepEqual(calls.map(([name]) => name), ['th075_mp_begin']);
    assert.deepEqual(calls[0][1].slice(0, 3), [viewer.netplayUrl, viewer.netplaySpectatorId, 2]);
    assert.equal(globalThis.__th075PeerTransport, transport);
    assert.equal(globalThis.__eaglerNetplaySpectator, true);
    client.reportPlayback();
    assert.deepEqual(events, []);
    const opening = report([0, 1, 94, 1, 0, 0, 0, 1, 0, 4], [0, 0, 1]);
    assert.deepEqual([opening.position, opening.edge, opening.received], [1, 4, 94]);
    assert.deepEqual(opening.nodes, [{id: 1, kind: 'match', frame: 0, stage: 1, bossSlots: 0}]);
    client.reportPlayback();
    assert.equal(events.length, 1, 're-reading an identical sample cannot advance the revision');

    const marks = [0, 0, 1, 3, 1, 1, 10, 0, 2, 15, 1, 2];
    const before = report([0, 6, 110, 6, 1, 0, 0, 4, 15, 9], marks);
    assert.deepEqual([before.min, before.edge, before.received], [0, 9, 110]);
    assert.deepEqual(before.nodes.map(node => node.frame), [0, 3], 'the next match is beyond the retained edge');
    const paused = report([0, 6, 110, 6, 1, 0, 0, 4, 15, 20], marks);
    assert.deepEqual([paused.min, paused.edge, paused.received, paused.paused], [0, 10, 110, true]);
    assert.deepEqual(paused.nodes.map(node => node.frame), [0, 3, 10]);
    const next = report([10, 16, 110, 20, 0, 0, 1, 4, 15, 20], marks);
    assert.deepEqual([next.min, next.position, next.edge], [10, 16, 20]);
    assert.deepEqual(next.nodes.map(node => node.frame), [10, 15]);
    const seek = report([10, 2, 110, 10, 1, 1, 0, 4, 15, 20], marks);
    assert.deepEqual([seek.min, seek.position, seek.target], [10, 10, 10]);
    assert.equal(seek.run, opening.run);
    assert.equal(seek.revision, 5);
  } finally {
    client.close();
  }
  assert.equal(globalThis.__th075PeerTransport, undefined);
  assert.equal(globalThis.__eaglerNetplaySpectator, false);
});
