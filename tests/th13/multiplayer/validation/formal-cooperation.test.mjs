import assert from 'node:assert/strict';
import test from 'node:test';
import {assertDirectedGift} from './formal-cooperation.mjs';

function transaction(positions, recipient) {
  const before = positions.map((x, seat) => ({
    x, y: 400, seat, extra_lives: 2, deaths: 0, phase: 1, ghost: false, dead: false,
  }));
  const after = structuredClone(before);
  --after[0].extra_lives;
  ++after[recipient].extra_lives;
  const commands = Array.from({length: 12}, (_, frame) => ({mask: frame < 10 && frame % 2 === 0 ? 8 : 0}));
  const inputRows = commands.map(({mask}, frame) => ({frame, buttons: [mask, 0, 0]}));
  return {before, after, commands, inputRows};
}

test('equal stocks select by distance before seat number', () => {
  assert.equal(assertDirectedGift(transaction([0, 5, -5], 1)).recipient, 1);
  assert.equal(assertDirectedGift(transaction([0, 8, -5], 2)).recipient, 2);
  assert.throws(() => assertDirectedGift(transaction([0, 8, -5], 1)));
});

test('holding the key or granting a second life cannot certify five directed presses', () => {
  const held = transaction([0, 5, -5], 1);
  held.inputRows[1].buttons[0] = 8;
  assert.throws(() => assertDirectedGift(held));
  const duplicate = transaction([0, 5, -5], 1);
  ++duplicate.after[2].extra_lives;
  assert.throws(() => assertDirectedGift(duplicate));
});
