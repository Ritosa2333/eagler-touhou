import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { openArchive, profile8 } from '../resources/source.mjs';
import { parseEclIncludes } from '../../../../ports/th128/site/runtime/ecl-includes.mjs';
import {
  createThprac128Session,
  prepareThprac128Native,
  readThprac128Native,
  thprac128RuntimeSupported,
} from '../../../../ports/th128/site/runtime/thprac128.mjs';
export const [coreHome, output] = process.argv.slice(2);
assert(output, 'Supply the production core directory and output file');
const { dat, raw } = openArchive(),
  profile = profile8();
const cache = new Map(),
  asset = (name) => {
    if (!cache.has(name)) cache.set(name, dat.read(name));
    return cache.get(name);
  };
const core = await import(pathToFileURL(coreHome + '/core.mjs')),
  wasmBinary = fs.readFileSync(coreHome + '/core.wasm');
const counts = { checks: 0, Factories: 0, WorldStarts: 0 };
function check(value, label) {
  assert(value, label);
  counts.checks++;
}
export async function start(c) {
  const log = [];
  counts.Factories++;
  const m = await core.default({ wasmBinary, print: (s) => log.push(s), printErr: (s) => log.push(s) });
  check(thprac128RuntimeSupported(m), 'actual new core exports both native consumers');
  const error = () => m.UTF8ToString(m._th128_world_error()),
    mem = (b) => {
      const p = m._malloc(b.byteLength);
      check(p > 0, 'actual native allocation');
      m.HEAPU8.set(b, p);
      return p;
    };
  const blobs = (names, fn) => {
    const arrays = names.map((n) => asset(n)),
      pointers = arrays.map(mem);
    try {
      return fn(pointers, arrays);
    } finally {
      for (const p of pointers) m._free(p);
    }
  };
  const call = (name, args) => check(m[name](...args) === 1, name + ': ' + error());
  m._th128_world_reset();
  for (const n of dat.names.filter((n) => n.endsWith('.ecl')).sort()) {
    const name = new TextEncoder().encode(n),
      b = asset(n),
      np = mem(name),
      bp = mem(b);
    try {
      call('_th128_world_load', [np, name.length, bp, b.length]);
    } finally {
      m._free(np);
      m._free(bp);
    }
  }
  const s = createThprac128Session(c.params, c.rank);
  prepareThprac128Native(m, s);
  check(
    JSON.parse(m.UTF8ToString(m._th128_world_thprac128_state())).active === false,
    'pending not falsely published as active',
  );
  const rootName = new TextEncoder().encode(c.root),
    rootPointer = mem(rootName);
  try {
    counts.WorldStarts++;
    call('_th128_world_start', [rootPointer, rootName.length, c.rank, 34772]);
  } finally {
    m._free(rootPointer);
  }
  const includes = parseEclIncludes(asset(c.root)).includes;
  for (const [bank, name] of includes.ANIM.entries())
    blobs([name], (p, b) => call('_th128_world_load_enemy_anm', [bank + 1, p[0], b[0].length]));
  blobs(['text.anm'], (p, b) => call('_th128_world_enable_geometry526', [p[0], b[0].length]));
  blobs(['bullet.anm'], (p, b) => {
    const pp = mem(profile);
    try {
      call('_th128_world_enable_bullets', [pp, profile.length, p[0], b[0].length, 0, 400]);
    } finally {
      m._free(pp);
    }
  });
  const before = JSON.parse(m.UTF8ToString(m._th128_world_state()));
  check(
    before.frame === 0 && before.spawns === 0,
    'real native resources install before practice ECL creates enemies',
  );
  blobs(['pl00a.sht'], (p, b) => call('_th128_world_enable_bullet_updates', [p[0], b[0].length]));
  call('_th128_world_enable_graze', [0, s.params.ice_power, 0x1234]);
  blobs(['pl00.anm'], (p, b) =>
    call('_th128_world_enable_player_context', [
      p[0],
      b[0].length,
      1,
      0,
      120,
      0,
      0,
      0,
      0,
      0,
      s.params.perfect_freeze,
    ]),
  );
  call('_th128_world_enable_player_motion', [0, 51200]);
  blobs(['pl00a.sht', 'pl00.anm'], (p, b) => {
    const flags = mem(new Uint8Array(8000));
    try {
      call('_th128_world_enable_player_shots', [
        p[0],
        b[0].length,
        p[1],
        b[1].length,
        flags,
        2000,
        s.params.ice_area,
        c.rank,
        0,
        0,
        0,
        0,
      ]);
    } finally {
      m._free(flags);
    }
  });
  call('_th128_world_enable_shot_hits', [s.params.motivation, 0, 0, 0, 0]);
  const receipt = readThprac128Native(m, s);
  check(
    receipt.nonNormal && receipt.contexts === 15,
    'real JS receipt consumer accepts actual five native resources',
  );
  const native = JSON.parse(m.UTF8ToString(m._th128_world_state()));
  check(
    native.flow.playerShotGroupOwner.group === c.group && native.flow.playerShotGroupOwner.activeHandles > 0,
    'real native SHT/ANM group',
  );
  call('_th128_world_enable_rapid_shot', [-1]);
  call('_th128_world_enable_player_death', [-1]);
  blobs(['front.anm'], (p, b) => call('_th128_world_enable_perfect_hud', [p[0], b[0].length]));
  blobs([c.message, 'text.anm', 'pl00.anm', includes.ANIM[2]], (p, b) =>
    call(
      '_th128_world_enable_messages',
      p.flatMap((ptr, i) => [ptr, b[i].length]),
    ),
  );
  check(m._th128_world_records_restore(0, 0) === 0, 'practice cannot own a normal record');
  return { m, s, receipt, log, call, error };
}
export { raw, wasmBinary, counts, check };
