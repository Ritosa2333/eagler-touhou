// Run with the generation directory returned by build-coop-peer.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readCoopPeerBuild} from '../../../../ports/th128-mp/tools/build-coop-peer.mjs';

const directory = process.argv[2];
if (!directory) throw new Error('Expected the compiled peer generation directory');
readCoopPeerBuild(directory);
globalThis.location = new URL('https://localhost/');
globalThis.window = globalThis;
globalThis.document = {hidden:false, querySelector:() => null, addEventListener(){}, removeEventListener(){}};
globalThis.WebSocket = class {
  static OPEN = 1;
  static CLOSING = 2;
  readyState = 1;
  send() {}
  close() { this.readyState = 3; }
};

const {default:create} = await import(pathToFileURL(join(directory, 'author-peer.mjs')));
const api = await create({wasmBinary:readFileSync(join(directory, 'author-peer.wasm'))});
const ptr = api._malloc(4098);
assert.ok(ptr);
const payload = new TextEncoder().encode('{"frame":42}');
function expectPacket(expected) {
  const size = api._th128_mp_poll(ptr, 4098);
  assert.deepEqual([...api.HEAPU8.slice(ptr, ptr + size)], expected);
  assert.equal(api._th128_mp_poll(ptr, 4098), 0);
}
try {
  for (const [players, cooperative] of [[2,true], [2,false], [3,true], [2,false]]) {
    api.HEAPU8.set(new TextEncoder().encode('wss://localhost/?room=th128mp-1111&run=1\0'), ptr);
    const opened = cooperative ? api._th128_mp_open_coop(ptr, 0, players) : api._th128_mp_open(ptr, 0);
    assert.equal(opened, 1);
    try {
      const state = globalThis.__eaglerPeerTransport;
      const remote = players - 1;
      state.route = 'rtc';
      state.receivePeerData({id:remote}, payload);
      expectPacket(cooperative ? [0xec, remote, ...payload] : [...payload]);
      state.route = 'relay';
      const envelope = [0xe6, remote, ...payload];
      state.receiveBinary(Uint8Array.from(envelope));
      expectPacket(envelope);
    } finally {
      api._th128_mp_close();
    }
  }
} finally {
  api._free(ptr);
}
console.log('RTC and relay packets match both the legacy and cooperative Web readers');
