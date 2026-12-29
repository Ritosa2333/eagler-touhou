import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createWorld} from '../../runtime/th128/published-core.mjs';
import {consumeMenuSoundWindow} from '../../../ports/th128/site/runtime/sound.mjs';
import {assets, root} from './wasm.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function program(){
 const ins=(op,words=[],time=0,parameters=words.length)=>{const b=Buffer.alloc(16+4*words.length);b.writeInt32LE(time);b.writeUInt16LE(op,4);b.writeUInt16LE(b.length,6);b[10]=255;b[11]=parameters;words.forEach((x,i)=>b.writeUInt32LE(x>>>0,16+i*4));return b;};
 const title=Buffer.alloc(12);title.write('Mode check');let key=0x77,step=7;for(let i=0;i<title.length;i++){title[i]^=key;key=(key+step)&255;step=(step+16)&255;}
 const words=[70,2280,500000,12,...Array.from({length:3},(_,i)=>title.readUInt32LE(i*4))];
 const sub=Buffer.concat([Buffer.from('ECLH'),Buffer.from([16,0,0,0]),Buffer.alloc(8),ins(83,[1]),ins(411,[1200]),ins(422,words,0,4),ins(0,[],1000)]);
 const h=Buffer.alloc(36);h.write('SCPT');h.writeUInt16LE(1,4);h.writeUInt16LE(16,6);h.writeUInt32LE(36,8);h.writeUInt32LE(1,16);
 const includes=Buffer.concat([Buffer.from('ANIM'),Buffer.alloc(4),Buffer.from('ECLI'),Buffer.alloc(4)]),table=Buffer.alloc(12);table.writeUInt32LE(64);table.write('main',4);
 return Buffer.concat([h,includes,table,sub]);
}

// Use the prepared game by default. Existing pinned requests may supply an
// alternate build and asset list for reproducible runs against an older dump.
export async function playSpell(run) {
  const request = process.argv[2] ? JSON.parse(readFileSync(process.argv[2])) : {};
  const native = await createWorld(request);
  const ecl = program();
  if (request.fixture) assert.deepEqual(readFileSync(request.fixture), ecl);

  function raw(name) {
    if (request.assets) {
      const pin = request.assets.find(row => row.name === name);
      assert(pin, 'missing asset pin for ' + name);
      const bytes = readFileSync(pin.path);
      assert.equal(bytes.length, pin.bytes);
      assert.equal(sha(bytes), pin.sha256);
      return bytes;
    }
    if (name === 'bullet-profile-8.bin') return readFileSync(join(root, 'local/runtime', name));
    return readFileSync(join(assets(), name === 'ice-masks.json' ? 'animations' : 'raw', name));
  }

  const state = () => JSON.parse(native.UTF8ToString(native._th128_world_state()));
  const error = () => native.UTF8ToString(native._th128_world_error());
  function need(result, step) {
    assert.equal(result, 1, step + ': ' + error());
  }
  function memory(bytes, use) {
    const pointer = native._malloc(bytes.length);
    assert(pointer > 0);
    try {
      native.HEAPU8.set(bytes, pointer);
      return use(pointer, bytes.length);
    } finally {
      native._free(pointer);
    }
  }
  function data(name, bytes, ...prefix) {
    need(memory(bytes, (pointer, length) => native[name](...prefix, pointer, length)), name);
  }
  const events = [];
  let ticks = 0;
  async function tick(held = 0, pressed = 0, released = 0, clock = null) {
    need(native._th128_world_input(held, pressed, released), 'input');
    if (clock !== null) need(native._th128_world_replay_clock(clock, 60), 'replay clock');
    if (request.maxTicks !== undefined) assert(ticks < request.maxTicks, 'tick budget');
    ++ticks;
    need(native._th128_world_tick(), 'world tick');
    const current = state();
    await consumeMenuSoundWindow(native, {
      consumeNativeRequest(id, pan, operation) {
        events.push({phase: current.perfectFreeze.phase, id, pan, operation});
        return true;
      },
      flush() {},
    }, {
      async commit(receipt) {
        const payload = JSON.stringify(receipt);
        return {payload, digest: sha(Buffer.from(payload)), strictReadback: true};
      },
    }, {present: false});
    return current;
  }

  function configure({name = 'mode-component.ecl', x = 0} = {}) {
    native._th128_world_reset();
    const filename = Buffer.from(name);
    memory(filename, (p, n) => memory(ecl, (q, m) => need(native._th128_world_load(p, n, q, m), 'ECL load')));
    memory(filename, (p, n) => need(native._th128_world_start(p, n, 0, 34772), 'world start'));
    for (const [index, file] of ['enemy.anm', 'enemy_ll.anm', 'boss01.anm'].entries())
      data('_th128_world_load_enemy_anm', raw(file), index + 1);
    data('_th128_world_enable_geometry526', raw('text.anm'));
    memory(raw('bullet-profile-8.bin'), (p, n) => memory(raw('bullet.anm'), (q, m) =>
      need(native._th128_world_enable_bullets(p, n, q, m, 0, 400), 'bullets')));
    data('_th128_world_enable_bullet_updates', raw('pl00a.sht'));
    need(native._th128_world_enable_graze(0, 10000, 0x1234), 'graze');
    memory(raw('pl00.anm'), (p, n) => need(native._th128_world_enable_player_context(p, n, 1, 0, 120, 0, 0, 0, 0, 0, 10000), 'player'));
    need(native._th128_world_enable_player_motion(x, 51200), 'player motion');
    memory(raw('pl00a.sht'), (p, n) => memory(raw('pl00.anm'), (q, m) => memory(Buffer.alloc(8000), f =>
      need(native._th128_world_enable_player_shots(p, n, q, m, f, 2000, 0, 0, 0, 0, 0, 0), 'player shots'))));
    need(native._th128_world_enable_shot_hits(20000, 0, 0, 0, 0), 'shot hits');
    need(native._th128_world_enable_rapid_shot(-1), 'rapid');
    need(native._th128_world_enable_player_death(-1), 'death');
    data('_th128_world_enable_perfect_hud', raw('front.anm'));
    memory(Buffer.alloc(32), p => need(native._th128_world_enable_player_respawn(1, 0, p, 8), 'respawn'));
    data('_th128_world_load_score_font', raw('ascii.anm'));
    const banks = ['bullet.anm', 'boss01.anm', 'text.anm', 'ascii.anm', 'card.anm', 'pl00.anm'];
    function loadBanks(...args) {
      const index = args.length / 2;
      if (index === banks.length) return need(native._th128_world_enable_spells(...args), 'spell host');
      return memory(raw(banks[index]), (p, n) => loadBanks(...args, p, n));
    }
    loadBanks();
    const masks = JSON.parse(raw('ice-masks.json'));
    const bytes = Buffer.concat(masks.profiles.map(profile => {
      const data = Buffer.from(profile.hex, 'hex');
      assert.equal(sha(data), profile.sha256);
      return data;
    }));
    assert.equal(bytes.length, 1228);
    memory(raw('ice.anm'), (p, n) => memory(bytes, (q, m) =>
      need(native._th128_world_enable_z_fire(p, n, q, m), 'perfect freeze')));
    const s = state();
    assert(s.perfectFreeze.configured && !s.perfectFreeze.failed);
    assert.equal(s.perfectFreeze.systemMode3c, 0);
    assert.equal(s.normalRecord.started, false);
    assert.equal(s.normalRecord.bound, false);
  }

  try {
    await run({native, need, memory, configure, tick, events, error});
    assert(ticks > 0, 'spell scenario never ran');
    console.log('TH128 spell scenario passed in ' + ticks + ' ticks');
  } finally {
    native._th128_world_reset();
  }
}

export function checkOrdinaryFrame(state) {
  assert.deepEqual(state.flow.gameRandom, {seed: 34772, calls: 0});
  assert.equal(state.debug.runTainted, false);
  assert.equal(state.debug.infiniteRespawn, false);
  assert.equal(state.normalRecord.started, false);
  assert.equal(state.normalRecord.bound, false);
  assert.equal(state.normalRecord.frames, 0);
  assert.equal(state.perfectFreeze.failed, false);
}
