import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture, key} from './imgui-fixture.mjs';
import {thprac128Label} from '../../site/runtime/thprac128.mjs';

const label = name => thprac128Label(name, 'en');
test('the route opens in Normal Play, matches the native selection and delegates confirm', () => {
  const h = practiceFixture();
  h.menu.open({route: true});
  assert.equal(h.render().get(label('TH_MODE')).value, 0);
  assert.equal(h.render().has(label('TH128_PATH')), false);
  h.menu.syncRoute(2, 3);
  assert.equal(h.render().get(label('TH128_START')).value, 2);
  const enter = key('Enter');
  assert.equal(h.menu.keyDown(enter), true);
  assert.equal(enter.defaultPrevented, true);
  assert.deepEqual(h.keys, ['KeyZ']);
  assert.equal(h.launches.length, 0);
  assert.equal(h.menu.isOpen, false);
});

test('practice uses the native route difficulty and exact stage mapping', async () => {
  const h = practiceFixture();
  h.menu.open({route: true});
  h.menu.syncRoute(0, 3);
  h.render({[label('TH_MODE')]: 1, [label('TH128_PATH')]: 1, [label('TH_STAGE')]: 2});
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches[0].session.difficulty, 3);
  assert.equal(h.launches[0].session.params.stage, 4);
});
