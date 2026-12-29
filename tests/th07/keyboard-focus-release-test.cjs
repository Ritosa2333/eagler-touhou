const test = require('node:test');
const checkKeyboard = require('../runtime/callback/keyboard.cjs');

test('th07 releases held keys on focus changes, cancellation and alias keyup', () => {
  checkKeyboard('th07', '// BEGIN IMMEDIATE INPUT BRIDGE');
});
