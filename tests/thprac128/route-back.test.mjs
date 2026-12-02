import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture, key} from './imgui-fixture.mjs';

for (const code of ['KeyX', 'Escape']) {
  test(`${code} closes practice and returns focus to the original route`, () => {
    const fixture = practiceFixture();
    fixture.menu.open({route: true});
    const event = key(code);
    assert.equal(fixture.menu.keyDown(event), true);
    assert.equal(event.defaultPrevented, true);
    assert.equal(fixture.menu.isOpen, false);
    assert.deepEqual(fixture.events, [true, 'open', false, 'focus', 'cancel']);
  });
}
