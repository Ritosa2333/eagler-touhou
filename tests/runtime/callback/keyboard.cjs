const assert = require('node:assert/strict');
const {keyboard} = require('../../input/runtime-shell.cjs');

module.exports = async function checkKeyboard(game) {
  let h = await keyboard(game);
  h.down('ShiftLeft', {location: 1}); h.up('Unidentified');
  assert.equal(h.controls.keyboardBits & 4, 0);
  assert.equal(h.controls.keyboardPulseBits & 4, 0);
  for (const modifier of ['altKey', 'metaKey']) {
    h = await keyboard(game); h.down('ShiftLeft'); h.up('ShiftLeft', {[modifier]: true});
    assert.equal(h.controls.keyboardBits & 4, 0, 'modified UP must release');
  }
  for (const first of ['ShiftLeft', 'ShiftRight']) {
    h = await keyboard(game); h.down('ShiftLeft', {location: 1}); h.down('ShiftRight', {location: 2});
    h.up(first, {location: 0});
    assert.equal(h.controls.keyboardBits & 4, 4, 'one released Shift preserves the other physical owner');
    h.up(first === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft', {location: 0});
    assert.equal(h.controls.keyboardBits & 4, 0);
  }
  h = await keyboard(game); h.down('ShiftLeft'); h.down('ShiftRight'); h.up('Unidentified');
  assert.equal(h.controls.keyboardBits & 4, 0, 'ambiguous UP cannot leave an arbitrary owner latched');
  h = await keyboard(game); h.down('Unidentified'); h.up('ShiftLeft', {location: 1});
  assert.equal(h.controls.keyboardBits & 4, 0, 'UP with improved physical identity releases unknown DOWN');
  h = await keyboard(game); h.down('ArrowUp', {key: 'ArrowUp', keyCode: 38});
  h.down('Numpad8', {key: '8', keyCode: 104});
  h.up('ArrowUp', {key: 'ArrowUp', keyCode: 38});
  assert.equal(h.controls.keyboardBits & 16, 16, 'Arrow/Numpad ownership is independent');
  h.up('Numpad8', {key: '8', keyCode: 104}); assert.equal(h.controls.keyboardBits & 16, 0);
  h = await keyboard(game); h.up('KeyZ', {key: 'z', keyCode: 90});
  assert.equal(h.controls.keyboardPulseBits & 1, 1, 'initial vendor release-only taps remain supported');
  h.controls.keyboardPulseBits = 0; h.up('KeyZ', {key: 'z', keyCode: 90});
  assert.equal(h.controls.keyboardPulseBits, 1, 'successive vendor release-only taps remain supported');
  h = await keyboard(game); h.clear(); h.up('KeyZ', {key: 'z', keyCode: 90});
  assert.equal(h.controls.keyboardPulseBits, 1, 'empty startup reset preserves vendor release-only taps');
  h = await keyboard(game); h.down('KeyZ', {key: 'z', keyCode: 90}); h.up('KeyZ', {key: 'z', keyCode: 90});
  h.up('KeyZ', {key: 'z', keyCode: 90});
  assert.equal(h.controls.keyboardPulseBits, 0, 'duplicate observed release cannot synthesize another press');
  h = await keyboard(game); h.down('KeyZ', {key: 'z', keyCode: 90}); h.down('F1', {key: 'F1', keyCode: 112}); h.clear();
  assert.equal(h.controls.keyboardBits, 0, 'reset must clear owners, not only published output');
  assert.equal(h.controls.thpracKeyboardBits, 0);
  h.down('KeyZ', {key: 'z', keyCode: 90, repeat: true}); h.up('KeyZ', {key: 'z', keyCode: 90});
  assert.equal(h.controls.keyboardBits | h.controls.keyboardPulseBits, 0, 'cancelled repeat/orphan UP cannot re-arm input');
  h.down('KeyZ', {key: 'z', keyCode: 90}); assert.equal(h.controls.keyboardBits & 1, 1);
  h.up('KeyZ', {key: 'z', keyCode: 90}); assert.equal(h.controls.keyboardBits, 0);
  h = await keyboard(game); h.down('F1', {key: 'F1', keyCode: 112});
  h.up('Unidentified', {key: 'F1', keyCode: 0});
  assert.equal(h.controls.thpracKeyboardBits, 0, 'trainer keys follow the same release ownership');
  console.log('PASS Runtime keyboard ownership: modifiers, aliases, native/host identity, cancellation and trainer');
};
