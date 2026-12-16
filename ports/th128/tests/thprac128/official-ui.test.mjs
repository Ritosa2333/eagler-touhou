import test from 'node:test';
import assert from 'node:assert/strict';
import {practiceFixture, key} from './imgui-fixture.mjs';

for (const locale of ['zh','en','ja']) {
  test('native raw resources survive the '+locale+' menu bridge', () => {
    const h = practiceFixture({settings: {enabled: true, locale}});
    h.menu.open({route: true});
    const params = {mode:1, stage:0, motivation:100000, ice_power:8765, ice_area:876, score:9999999990};
    assert.equal(h.render({params}).get('native').focus, true);
    h.menu.keyDown(key('KeyZ'));
    for (const [key,value] of Object.entries(params)) assert.equal(h.launches[0].session.params[key], value);
  });
}
