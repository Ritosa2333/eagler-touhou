import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const temp = mkdtempSync(join(tmpdir(), 'th19-clock-'));
try {
  const output = join(temp, process.platform === 'win32' ? 'clock.exe' : 'clock');
  const include = resolve(import.meta.dirname, '../../common/include');
  const source = join(import.meta.dirname, 'check-frame-cadence.cpp');
  for (const flags of [['-I', include], []]) {
    execFileSync(process.env.CXX || 'g++', ['-std=c++17', '-O2', '-UNDEBUG', ...flags, source, '-o', output],
      {stdio:'inherit', windowsHide:true});
    execFileSync(output, [], {stdio:'inherit', windowsHide:true});
  }
  console.log(JSON.stringify({passed:true, game:'th19', logicHz:60, maxTicksPerCallback:1, pauseClearsDebt:true}));
} finally {
  rmSync(temp, {recursive:true, force:true});
}
