// Exercise the installed program manifests with the real gameplay modules.
// Only the DATA inputs are fixtures. Keep everything in a fresh test directory.
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {buildClassicCore, buildSoewCore} from '../../tools/build/pc98-web-cores.mjs';

const root = resolve(import.meta.dirname, '../..');
const sdk = resolve(process.env.EMSDK);
const out = resolve(process.env.PC98_TEST_PROGRAMS);
mkdirSync(out, {recursive: true});
const jobs = Number(process.env.TH_BUILD_JOBS || 3);
const run = (command, args, env) => execFileSync(command, args, {
  cwd: root, stdio: 'inherit', env: {...process.env, EMCC_CORES: String(jobs), ...env},
});

for (const game of ['th01', 'th02', 'th03', 'th04']) {
  const port = resolve(root, 'ports', game);
  const output = resolve(out, game);
  const entry = resolve(port, 'scripts/build-eagler.mjs');
  mkdirSync(output);
  const packageProgram = (...args) => run(process.execPath, [entry, '--output-root=' + output, ...args], {
    TH03_NATIVE_AKYU: '', EAGLER_PC98_PMD_TARGET: resolve(output, 'pmd-objects'),
  });
  if (game === 'th01') {
    packageProgram('--source=' + port, '--skip-optional-music');
  } else if (game === 'th02') {
    const native = buildSoewCore({port, output, sdk, jobs, run});
    run(process.execPath, [entry, '--native-build=' + native, '--runtime-output=' + resolve(output, 'build-eagler')]);
  } else if (game === 'th03') {
    const native = buildClassicCore({root, output, sdk, jobs, run, visual: null});
    run(process.execPath, ['tests/th03/build-match-core.mjs', native]);
    const data = resolve(output, 'retail'), ui = resolve(output, 'ui');
    mkdirSync(data);
    mkdirSync(ui);
    writeFileSync(resolve(data, 'TOUHOU.DAT'), 'fixture');
    packageProgram('--native-build=' + native, '--native-content=' + data, '--native-ui=' + ui);
  } else {
    const source = resolve(output, 'input');
    cpSync(resolve(port, 'web'), resolve(source, 'web'), {recursive: true});
    mkdirSync(resolve(source, 'web/assets'), {recursive: true});
    for (const name of ['player-body-dim', 'projectiles-rgb-dim', 'projectiles-original-dim']) {
      writeFileSync(resolve(source, 'web/assets', name + '.bin'), 'fixture:' + name);
    }
    packageProgram('--source=' + source, '--skip-optional-music');
  }
}
