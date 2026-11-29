import test from 'node:test';
import assert from 'node:assert/strict';
import {thprac128ResourceText} from '../../site/runtime/thprac128-menu.mjs';
import {thprac128Label} from '../../site/runtime/thprac128.mjs';
import {practiceFixture} from './imgui-fixture.mjs';

test('purple resource labels reflect the original raw units', () => {
  assert.equal(thprac128ResourceText('motivation', 100000), '1000%');
  assert.equal(thprac128ResourceText('ice_power', 8765), '87%');
  assert.equal(thprac128ResourceText('ice_area', 876), '876%');
  assert.equal(thprac128ResourceText('score', 9999999990), '9999999990');
});

for (const locale of ['zh','en','ja']) {
  test(`practice controls use the original ${locale} glossary`, () => {
    const fixture = practiceFixture({settings: {enabled: true, locale}});
    const label = name => thprac128Label(name, locale);
    fixture.menu.open({route: true});
    assert.equal(fixture.render().has(label('TH128_PATH')), false);
    const fields = fixture.render({[label('TH_MODE')]: 1});
    for (const name of ['TH128_PATH','TH_STAGE','TH_WARP','TH_SCORE','TH128_MOTIVATION','TH128_PERFECT_FREEZE','TH128_ICE_AREA','TH128_ICE_POWER'])
      assert.ok(fields.has(label(name)), name);
  });
}
