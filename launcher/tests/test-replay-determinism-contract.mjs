// Preserve the launcher command while running the same game checks as root CI.
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';

function run(file, names = []) {
  const {executable, args} = nodeChecks([file], names);
  execFileSync(executable, args, {cwd: resolve(import.meta.dirname, '../..'), stdio: 'inherit'});
}

for (const game of ['th06', 'th07']) {
  run(`tests/${game}/core.test.mjs`, ['replay-ordinary', 'replay-multiplayer', 'replay-compatibility']);
}
run('tests/runtime/game-window.test.mjs');
