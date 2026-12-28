import {test} from 'vitest';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {PRODUCT_GAMES} from '../lib/contracts/product-catalog.mjs';
import {inspectInputs, root, targets} from '../../tools/ports/inputs.mjs';
import {checkRuntimeSource, runtimeSources} from '../../tools/ports/runtime-contracts.mjs';

// Source-backed variants use their actual build entrypoint. Prebuilt programs
// are checked against the delivered directory in verifyRuntimeRelease.
for (const target of targets()) {
  const {game, variant, directory} = target;
  test(`${game}/${variant} Runtime protocol in ${directory}`, async () => {
    const {translationUnits} = inspectInputs(target);
    const nativeFiles = translationUnits.map(file => resolve(root, directory, file));
    const gates = await checkRuntimeSource({...target, product: PRODUCT_GAMES[game], root, nativeFiles,
      runtime: runtimeSources(target)});
    const protocol = gates.find(gate => gate.id === 'runtime-protocol');
    assert.ok(protocol, 'Missing host protocol check');
    for (const id of ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03']) assert.ok(protocol.checks.includes(id), id);
    for (const gate of gates) assert.equal(gate.status, 'passed', gate.id + ': ' + gate.error);
  });
}
