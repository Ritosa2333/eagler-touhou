import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decodePi16} from './pi-image.mjs';

test('Pi pixel decoding preserves alternating colors in the first repetition', () => {
  // Two literal colors (0 and 15), repeat the preceding pair, count four
  // pairs including the seed pair.
  const stream = Uint8Array.of(0b10110011, 0);
  assert.deepEqual([...decodePi16(stream, 4, 2)], [0, 15, 0, 15, 0, 15, 0, 15]);
});
