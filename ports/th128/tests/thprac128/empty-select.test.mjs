import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture, key} from './imgui-fixture.mjs';

test('the independent Practice entry defaults to Normal difficulty', () => {
  const fixture = practiceFixture();
  fixture.menu.open();
  assert.equal(fixture.render().get('native').difficulty, 1);
  fixture.menu.keyDown(key('KeyZ'));
  assert.equal(fixture.launches[0].session.difficulty, 1);
});
