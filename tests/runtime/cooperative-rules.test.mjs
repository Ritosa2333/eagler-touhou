import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const suite = fileURLToPath(new URL('./cooperative-rules.py', import.meta.url));
const core = fileURLToPath(new URL('./cooperative-core.py', import.meta.url));
for (const game of ['th06', 'th07']) {
  test(`${game} cooperative protocol, prediction, input lanes and confirmed effects`, () => {
    execFileSync(python, ['-B', core, game, '--mode', 'portable'], {windowsHide: true, stdio: 'inherit'});
  });
  const extra = game === 'th07' ? ', shared borders and practice stock deductions' : '';
  test(`${game} cooperative transfers, pickups, death and recovery${extra}`, async () => {
    const source = execFileSync(python, ['-B', suite, game, '--print-source'], {windowsHide: true});
    await runNativeCpp(source, {includes: [resolve(import.meta.dirname, '../../common/include')]});
  });
}
