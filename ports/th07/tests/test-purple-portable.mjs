import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function run(build, mode) {
  if (!build) throw new Error('Supply a Linux CMake build directory with TH_ENABLE_THPRAC=ON');
  if (mode && !['--retail', '--menu'].includes(mode)) throw new Error('Unknown suite ' + mode);
  const env = {...process.env};
  if (env.TH07_RETAIL_DAT) env.TH07_RETAIL_DAT = resolve(env.TH07_RETAIL_DAT);
  else if (mode === '--retail') throw new Error('Set TH07_RETAIL_DAT to the original TH07 archive');
  else delete env.TH07_RETAIL_DAT;
  const target = 'th07-practice-replay';
  execFileSync('cmake', ['--build', build, '--target', target], {stdio: 'inherit'});
  const cwd = mkdtempSync(join(tmpdir(), 'th07-practice-'));
  try {
    execFileSync(resolve(build, target), mode === '--menu' ? [mode] : [], {stdio: 'inherit', cwd, env});
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run(process.argv[2], process.argv[3]);
