import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceFixture, key } from './imgui-fixture.mjs';
import { thprac128Label } from '../../../ports/th128/site/runtime/thprac128.mjs';
import { thprac128ResourceText } from '../../../ports/th128/site/runtime/thprac128-menu.mjs';

const label = (name) => thprac128Label(name, 'en');
test('the route opens in Normal Play, matches the native selection and delegates confirm', () => {
  const h = practiceFixture();
  h.menu.open({ route: true });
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
  h.menu.open({ route: true });
  h.menu.syncRoute(0, 3);
  h.render({ [label('TH_MODE')]: 1, [label('TH128_PATH')]: 1, [label('TH_STAGE')]: 2 });
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches[0].session.difficulty, 3);
  assert.equal(h.launches[0].session.params.stage, 4);
});

test('the independent Practice entry defaults to Normal difficulty', () => {
  const fixture = practiceFixture();
  fixture.menu.open();
  assert.equal(fixture.render().get('Difficulty').value, 1);
  fixture.menu.keyDown(key('KeyZ'));
  assert.equal(fixture.launches[0].session.difficulty, 1);
});

for (const code of ['KeyX', 'Escape']) {
  test(`${code} closes practice and returns focus to the original route`, () => {
    const fixture = practiceFixture();
    fixture.menu.open({ route: true });
    const event = key(code);
    assert.equal(fixture.menu.keyDown(event), true);
    assert.equal(event.defaultPrevented, true);
    assert.equal(fixture.menu.isOpen, false);
    assert.deepEqual(fixture.events, [true, 'open', false, 'focus', 'cancel']);
  });
}

test('purple resource labels reflect the original raw units', () => {
  assert.equal(thprac128ResourceText('motivation', 100000), '1000%');
  assert.equal(thprac128ResourceText('ice_power', 8765), '87%');
  assert.equal(thprac128ResourceText('ice_area', 876), '876%');
  assert.equal(thprac128ResourceText('score', 9999999990), '9999999990');
});

for (const locale of ['zh', 'en', 'ja']) {
  test(`practice controls use the original ${locale} glossary`, () => {
    const fixture = practiceFixture({ settings: { enabled: true, locale } });
    const label = (name) => thprac128Label(name, locale);
    fixture.menu.open({ route: true });
    assert.equal(fixture.render().has(label('TH128_PATH')), false);
    const fields = fixture.render({ [label('TH_MODE')]: 1 });
    for (const name of [
      'TH128_PATH',
      'TH_STAGE',
      'TH_WARP',
      'TH_SCORE',
      'TH128_MOTIVATION',
      'TH128_PERFECT_FREEZE',
      'TH128_ICE_AREA',
      'TH128_ICE_POWER',
    ])
      assert.ok(fields.has(label(name)), name);
  });
}
