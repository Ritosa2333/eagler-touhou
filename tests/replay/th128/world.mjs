import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseEclIncludes } from '../../../ports/th128/site/runtime/ecl-includes.mjs';
import { prepareThprac128Native, readThprac128Native } from '../../../ports/th128/site/runtime/thprac128.mjs';
// Run against the isolated replay component built by build-component.mjs.
const [component, original, catalogPath, out, replayFile] = process.argv.slice(2);
assert(out, 'Supply component.mjs, exported world assets, stage catalog and result directory');
const catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8')),
  sha = (b) => createHash('sha256').update(b).digest('hex');
let Worlds = 0;
const mod = await import(pathToFileURL(component).href);
const wasm = new Uint8Array(await fs.readFile(component.replace(/\.mjs$/, '.wasm'))),
  m = await mod.default({
    wasmBinary: wasm,
    print() {},
    printErr(s) {
      throw Error(s);
    },
  }),
  coreSHA256 = sha(wasm),
  world = () => JSON.parse(m.UTF8ToString(m._th128_world_state()));
const ok = (v) => {
  assert.equal(v, 1, m.UTF8ToString(m._th128_world_error()));
  return v;
};
const mem = (arrays, fn) => {
    const a = arrays.map((v) =>
        v instanceof Uint8Array ? v : new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
      ),
      p = a.map((b) => {
        const n = m._malloc(b.length);
        m.HEAPU8.set(b, n);
        return n;
      });
    try {
      return fn(
        p,
        a.map((b) => b.length),
      );
    } finally {
      p.forEach((n) => m._free(n));
    }
  },
  one = (n, b, tail = []) => mem([b], (p, z) => ok(m[n](p[0], z[0], ...tail)));
async function setup(session, token = 0, playback = null, progress = 0) {
  const stage = catalog.stages.find((s) => s.id === session.params.stage + 1),
    receipts = new Map(),
    read = async (n) => {
      const b = new Uint8Array(await fs.readFile(path.join(original, n)));
      receipts.set(n, sha(b));
      return b;
    };
  m._th128_world_reset();
  for (const n of new TextDecoder()
    .decode(await read('files.txt'))
    .trim()
    .split(/\r?\n/)) {
    const b = await read(n),
      name = new TextEncoder().encode(n);
    mem([name, b], (p, z) => ok(m._th128_world_load(p[0], z[0], p[1], z[1])));
  }
  if (session.practice !== false) {
    if (token) ok(m._th128_world_prepare_thprac_carry(token));
    else prepareThprac128Native(m, session);
  }
  const seed = playback?.stageInitial().seed ?? 34772;
  ++Worlds;
  one('_th128_world_start', new TextEncoder().encode(stage.ecl), [session.difficulty, seed]);
  playback?.prepareNativeStage?.(m, { naturalCarry: !!token });
  if (token) {
    mem([new TextEncoder().encode(stage.ecl)], (p, z) =>
      ok(m._th128_world_bind_stage_carry_target(token, p[0], z[0], session.difficulty)),
    );
    ok(m._th128_world_restore_stage_carry_random(token, stage.id, progress, session.difficulty));
  }
  const banks = parseEclIncludes(await read(stage.ecl)).includes.ANIM;
  for (const [i, n] of banks.entries()) {
    const b = await read(n);
    mem([b], (p, z) => ok(m._th128_world_load_enemy_anm(i + 1, p[0], z[0])));
  }
  const [bullet, profile, text, player, shot, front, font, card, boss, ice, masks, msg] = await Promise.all(
    [
      'bullet.anm',
      'bullet-profile-8.bin',
      'text.anm',
      'pl00.anm',
      'pl00a.sht',
      'front.anm',
      'ascii.anm',
      'card.anm',
      banks[2],
      'ice.anm',
      'ice-masks.bin',
      stage.message,
    ].map(read),
  );
  one('_th128_world_enable_geometry526', text);
  mem([profile, bullet], (p, z) => ok(m._th128_world_enable_bullets(p[0], z[0], p[1], z[1], 0, 400)));
  one('_th128_world_enable_bullet_updates', shot);
  ok(m._th128_world_enable_graze(0, session.params.ice_power, 0));
  one('_th128_world_enable_player_context', player, [1, 0, 0, 0, 0, 0, 0, 0, session.params.perfect_freeze]);
  ok(m._th128_world_enable_player_motion(0, 51200));
  mem([shot, player, new Uint32Array(2000)], (p, z) =>
    ok(
      m._th128_world_enable_player_shots(
        p[0],
        z[0],
        p[1],
        z[1],
        p[2],
        2000,
        session.params.ice_area,
        session.difficulty,
        0,
        0,
        0,
        0,
      ),
    ),
  );
  ok(m._th128_world_enable_shot_hits(session.params.motivation, 0, 0, 0, 0));
  ok(m._th128_world_enable_rapid_shot(-1));
  ok(m._th128_world_enable_player_death(-1));
  one('_th128_world_enable_perfect_hud', front);
  one('_th128_world_load_score_font', font);
  mem([bullet, boss, text, font, card, player], (p, z) =>
    ok(m._th128_world_enable_spells(...p.flatMap((v, i) => [v, z[i]]))),
  );
  mem([new Uint32Array(8)], (p) => ok(m._th128_world_enable_player_respawn(1, 0, p[0], 8)));
  mem([ice, masks], (p, z) => ok(m._th128_world_enable_z_fire(p[0], z[0], p[1], z[1])));
  for (const type of new TextDecoder()
    .decode(await read('profiles.txt'))
    .trim()
    .split(/\r?\n/)
    .map(Number)) {
    const b = await read('profile-' + type + '.bin');
    mem([b], (p, z) => ok(m._th128_world_add_bullet_profile(type, p[0], z[0])));
  }
  mem([msg, text, player, boss], (p, z) => ok(m._th128_world_enable_messages(...p.flatMap((v, i) => [v, z[i]]))));
  one('_th128_world_enable_message_front', front);
  if ([1, 6, 11].includes(stage.id)) one('_th128_world_enable_route_choice', front, [stage.id, 0, 0]);
  one('_th128_world_enable_stage_transition', front, [stage.id, token ? progress : 0, 0, 0, 1, 0]);
  if (token) {
    ok(m._th128_world_restore_stage_carry(token));
    ok(m._th128_world_acknowledge_stage_transition(token));
  }
  if (session.practice !== false) readThprac128Native(m, session);
  return {
    coreSHA256,
    resourceSHA256: sha(Buffer.from(JSON.stringify([...receipts].sort((a, b) => a[0].localeCompare(b[0]))))),
  };
}
export function projectionBytes() {
  const p = m._th128_test_practice_projection();
  assert.ok(p > 0, 'native projection requires an active World');
  return m.HEAPU8.slice(p, p + 60);
}
export function projection() {
  return [...new Uint32Array(projectionBytes().buffer)];
}
export { Worlds, setup, world, m, mem, one, ok, sha, out, replayFile };
