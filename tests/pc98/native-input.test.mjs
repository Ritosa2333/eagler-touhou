import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

for (const [name, source, headers] of [
  ['th02 short taps survive until the next tick and clear on reset', 'input/th02/virtual-input.cpp', 'th02/native-solo/src'],
  ['th03 both seats retain charge, menu edges and rapid fire', 'th03/controls.cpp', 'th03/src'],
]) {
  test(name, async () => {
    const program = await readFile(resolve(import.meta.dirname, '..', source));
    await runNativeCpp(program, {includes: [resolve(import.meta.dirname, '../../ports', headers)]});
  });
}
