import test from 'node:test';
import assert from 'node:assert/strict';
import {mountThprac128ToolsPanel} from '../../site/runtime/thprac128-imgui-panels.mjs';
import {THPRAC128_SPEED} from '../../site/runtime/thprac128-tools.mjs';
import {thprac128Label} from '../../site/runtime/thprac128.mjs';
import {widgets, flush} from './imgui-fixture.mjs';

function fixture(locale = 'en') {
  const writes = [], masks = [], states = [];
  let speed = THPRAC128_SPEED, mask = 0, observed = 0;
  const create = playback => ({playback, snapshot: () => ({frame: 1, mask}), speedFor: () => speed,
    setSpeed(value) { writes.push(value); speed = value; }, setMask(value) { masks.push(value); mask = value; }});
  let owner = create(false);
  const panel = mountThprac128ToolsPanel({getOwner: () => owner, getLocale: () => locale,
    onOpen: () => states.push(true), onClose: () => states.push(false), onChange() {}, getStatus: () => ({misses:3,bombs:5}),
    getReplay: () => ({}), refreshReplay: async () => { observed++; }});
  const render = (changes, edit = false) => {
    const ui = widgets(changes);
    if (edit) ui.advancedExpanded = () => true;
    let statusBounds;
    const window = ui.window;
    ui.window = (title,panel,lang,bounds,render) => {
      if (panel === 2) statusBounds = bounds;
      window(title,panel,lang,bounds,render);
    };
    ui.speed = (value, reset) => {
      ui.fields.set('speed', {value,reset});
      return changes?.speed ?? null;
    };
    panel.render(ui, true);
    ui.fields.statusBounds = statusBounds;
    return ui.fields;
  };
  return {panel, render, writes, masks, states, observed: () => observed, replaceOwner: playback => {owner = create(playback);}};
}
const label = key => thprac128Label(key, 'en');
test('F12 forwards the current speed and resets the native editor when the owner or applied settings change', () => {
  const h = fixture(); h.panel.open(true);
  assert.deepEqual(h.render().get('speed'), {value:THPRAC128_SPEED,reset:true});
  assert.equal(h.render().get('speed').reset,false);
  const speed = {fps:90,slow:15,fast:1,free:false};
  h.render({speed});
  assert.deepEqual(h.writes,[speed]);
  assert.equal(h.render().get('speed').reset,true);
  h.replaceOwner(false); assert.equal(h.render().get('speed').reset,true);
  h.render({speed:{...speed,fps:6001,free:true}});assert.equal(h.writes.length,1);
});

test('purple tracker only displays the original miss and bomb counters in the right HUD gap', () => {
  const h = fixture('zh'); h.panel.toggleInfo();
  const rows = h.render();
  assert.deepEqual(rows.statusBounds,[516,226,120,0]);
  assert.deepEqual(rows.get('counters'), [3,5]);
});

for(const locale of ['zh','en','ja']) test('native overlay commits all seven flags in '+locale, () => {
  const h=fixture(locale);h.panel.open();
  assert.equal(h.render({tools:127}).get('tools').value, 0);
  assert.deepEqual(h.masks,[127]);
});

test('mobile group starts passive and advanced expansion alone captures gameplay', () => {
  const h = fixture(); h.panel.setMobile(true,true);
  h.render(); assert.equal(h.panel.isOpen, false);
  h.render({},true); assert.equal(h.panel.isOpen, true);
  h.render(); assert.equal(h.panel.isOpen, false);
  h.panel.close(); h.panel.close(); assert.deepEqual(h.states,[true,false]);
});

test('ImGui Replay disclosure refreshes slots only when opened', async () => {
  const h = fixture(); h.panel.open(true); await flush();
  const first = h.observed();
  h.render({'Practice Replay': true}); await flush(); assert.equal(h.observed(),first+1);
  h.render({'Practice Replay': true}); await flush(); assert.equal(h.observed(),first+1);
});
