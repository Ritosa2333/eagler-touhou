import assert from 'node:assert/strict';
import test from 'node:test';
import {nativeMatrix} from './native-matrix.mjs';

test('each installed port and core retains a runnable row when selected in isolation', () => {
  for (const [key, rows] of Object.entries(nativeMatrix(null))) {
    const ports = list => list.flatMap(row => (row.port ?? row.ports).split(' '));
    for (const port of new Set(ports(rows))) {
      const game = port.replace(/-mp$/, '');
      const selected = ports(nativeMatrix([game])[key]);
      assert(selected.includes(port), key + ' ' + port);
      assert(selected.every(name => name.replace(/-mp$/, '') === game));
    }
  }
  assert.equal(nativeMatrix(['th09']).linux[0].arch, 'arm64');
  assert.equal(nativeMatrix(['th11']).linux.length, 2);
  assert.equal(nativeMatrix([]).linux.length, 0);
});
