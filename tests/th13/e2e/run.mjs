import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {openingReplay} from '../replay/fixture.mjs';

const program = resolve(process.argv[2]);
const root = resolve(import.meta.dirname, '../../..');
const workspace = dirname(root);
const assets = join(workspace, 'artifacts/reference/raw');
const font = join(root, 'common/fonts/msgothic.ttc');
for (const file of [openingReplay, font, join(workspace, 'games/th13/thbgmogg.dat'),
  ...['se_plst00.wav', 'st01.ecl', 'thbgm.fmt'].map(name => join(assets, name))]) {
  if (!existsSync(file)) throw Error('缺少测试资源 ' + file);
}
const evidence = process.env.TH13_TEST_EVIDENCE_DIR;
if (evidence) mkdirSync(evidence, {recursive: true});
const cwd = mkdtempSync(join(evidence || dirname(program), 'e2e-'));
try {
  const run = spawnSync(program, [], {cwd, stdio: 'inherit', windowsHide: true, env: {...process.env,
    TH13_NATIVE_REPO_ROOT: workspace, TH13_NATIVE_ASSET_ROOT: assets,
    TH13_NATIVE_REPLAY: openingReplay, TH13_NATIVE_FONT: font}});
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} finally {
  if (evidence) console.log('# e2e ' + cwd);
  else rmSync(cwd, {recursive: true, force: true});
}
