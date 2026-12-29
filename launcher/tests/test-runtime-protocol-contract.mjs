import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {test} from 'vitest';
import {PRODUCT_GAMES} from '../lib/contracts/product-catalog.mjs';
import {root} from '../../tools/ports/inputs.mjs';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';
import {checkRuntimeSource, protocolOwners, runtimeSources} from '../../tools/ports/runtime-contracts.mjs';

for (const group of protocolOwners()) {
  const [target] = group;
  const {game, variant, directory} = target;
  const modes = group.map(source => source.variant).join(', ');
  test(`${game} runtime protocol and touch (${modes})`, async () => {
    if (game === 'th05') {
      const {executable, args} = nodeChecks([resolve(root, directory, 'tests/managed-adapter.test.mjs')]);
      execFileSync(executable, args, {encoding: 'utf8', windowsHide: true});
      return;
    }
    const runtime = runtimeSources(target);
    // GFW multiplayer sends discrete per-seat key masks. Its input tests exercise
    // completed swipes, releases and taps through the seat input module.
    const input = game === 'th128' && variant === 'multiplayer' ? 'native-gamepad' : 'touch-sensitivity';
    const records = await checkRuntimeSource({
      ...target, product: PRODUCT_GAMES[game], nativeFiles: [], root, runtime,
    }, ['runtime-protocol', input]);
    const protocol = records.find(record => record.id === 'runtime-protocol');
    for (const id of ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03']) assert.ok(protocol.checks.includes(id), id);
    for (const {id, status, error} of records) assert.equal(status, 'passed', `${id}: ${error}`);
  });
}
