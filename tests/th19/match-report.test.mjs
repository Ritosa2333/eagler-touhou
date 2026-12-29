import test from 'node:test';
import assert from 'node:assert/strict';
import {Netplay} from '../../ports/th19/web/sdl-runtime/netplay.mjs';

const input = {keys:0, direct:0, x:0, y:0};
for (const side of [0, 1]) test(`seat ${side} reports confirmed progress and one win for its original room and run`, async t => {
  const keys = ['WebSocket', 'fetch', 'location', '__th19PeerTransport', '__eaglerNetplayTransport', '__eaglerNetplayLanActive'];
  const saved = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  Object.assign(globalThis, {
    location: {href:'http://localhost/'},
    WebSocket: class {close() {}},
    fetch: async () => Response.json({game:'th19', protocol:'eagler-touhou/1', buildId:'a'.repeat(64)}),
  });
  const reports = [];
  const game = new Netplay({}, {onMatch: report => reports.push(report)});
  const options = {
    netplayUrl: `ws://localhost/?room=th19mp-1935&player=${side}&run=5&member=test_member`,
    netplayPlayer:side, netplayPlayerCount:2, netplayLoadouts:[{character:0},{character:1}], netplayDifficulty:1,
  };
  try {
    await game.connect(options);
    const owner = {session:'th19mp-1935/5', player:side, start:0};
    for (let frame = 0; frame < 600; ++frame) game.confirm(frame, input, input, {played:true, winner:-1});
    assert.deepEqual(reports, [{...owner, frames:600}]);
    options.netplayUrl = options.netplayUrl.replace('run=5', 'run=6');
    game.confirm(600, input, input, {played:true, winner:0});
    game.confirm(601, input, input, {played:true, winner:0});
    game.finished = game.peerFinished = true;
    game.complete();
    await game.replayFlush;
    assert.deepEqual(reports, [{...owner, frames:600}, {...owner, frames:601, winner:0}]);
  } finally {game.close();}
});

test('completion does not report a winner absent from confirmed frames', async () => {
  const reports = [], game = new Netplay({_th19_network_winner:() => 1}, {onMatch:m => reports.push(m)});
  game.side = 0;
  game.confirm(0, input, input, {played:true, winner:-1});
  game.finished = game.peerFinished = true;
  game.complete();
  await game.replayFlush;
  assert.deepEqual(reports, []);
});

test('selection and spectator frames never report a match', () => {
  const reports = [], game = new Netplay({}, {onMatch:m => reports.push(m)});
  game.side = 0;
  for (let frame = 0; frame < 600; ++frame) game.confirm(frame, input, input, {played:false, winner:-1});
  game.spectator = true;
  game.confirm(600, input, input, {played:true, winner:1});
  assert.deepEqual(reports, []);
});
