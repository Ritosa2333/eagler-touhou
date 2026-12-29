import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import test from 'node:test';

export function checkCore(game) {
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const args = [join(import.meta.dirname, 'run-core.py'), game];
  const cases = JSON.parse(execFileSync(python, [...args, '--list'], {encoding: 'utf8'}));
  for (const name of cases) {
    test(game + ' ' + name, () => {
      execFileSync(python, [...args, '--cases', name], {stdio: 'inherit'});
    });
  }
}
