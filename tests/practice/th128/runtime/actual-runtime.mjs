import fs from 'node:fs';
import { start, check, counts, raw, output } from './production-core.mjs';
import { sha } from '../resources/source.mjs';
const cases = [
    {
      name: 'A1chapter2',
      params: {
        section: 10102,
        score: 1234567899,
        motivation: 54321,
        perfect_freeze: 12345,
        ice_power: 6789,
        ice_area: 800,
      },
      rank: 1,
      root: 'st_a1_1.ecl',
      message: 'st_a1.msg',
      group: 6,
    },
    {
      name: 'A1firstspell',
      params: { section: 5, score: 0, motivation: 0, perfect_freeze: 0, ice_power: 0, ice_area: 0 },
      rank: 1,
      root: 'st_a1_1.ecl',
      message: 'st_a1.msg',
      group: 0,
    },
    {
      name: 'EXfinalphase3',
      params: { stage: 15, section: 156, phase: 3, score: 9999999990 },
      rank: 4,
      root: 'st_ex.ecl',
      message: 'st_ex.msg',
      group: 15,
    },
  ],
  evidence = [];
for (const c of cases) {
  const { m, s, receipt, log, error } = await start(c);
  check(m._th128_world_tick() === 1, 'actual first practice tick: ' + error());
  const first = JSON.parse(m.UTF8ToString(m._th128_world_state()));
  check(first.frame === 1, 'actual native tick advanced exactly one frame');
  if (s.params.section < 10000 && s.params.section !== 0)
    check(first.spawns >= 1, 'section root spawns only after all real hosts installed');
  evidence.push({
    name: c.name,
    session: s,
    receipt,
    first: {
      frame: first.frame,
      spawns: first.spawns,
      runTainted: first.debug.runTainted,
      group: first.flow.playerShotGroupOwner.group,
    },
    factory: true,
    exports: Object.keys(m).filter((n) => n.startsWith('_th128_')).length,
    logs: log,
  });
  check(log.length === 0, 'actual native runtime produced no diagnostics');
}
const result = {
  passed: true,
  ...counts,
  browser: 0,
  GPU: 0,
  physicalAudio: false,
  originalDAT: { bytes: raw.length, sha256: sha(raw) },
  evidence,
  storage: 0,
};
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(counts));
