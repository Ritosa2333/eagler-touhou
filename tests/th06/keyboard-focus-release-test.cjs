const test = require('node:test');
const checkKeyboard = require('../runtime/callback/keyboard.cjs');

test('th06 releases held keys on focus changes, cancellation and alias keyup', () => {
  checkKeyboard('th06', 'window.addEventListener("message"');
});
