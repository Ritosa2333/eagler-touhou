import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {practiceFixture, key} from '../../ports/th128/tests/thprac128/imgui-fixture.mjs';
import {
  createThprac128Session as createSession,
  thprac128SectionChoices as choices,
  thprac128Label,
  THPRAC128_SECTIONS,
} from '../../ports/th128/site/runtime/thprac128.mjs';

const fixture = new URL('./th128-sections.json', import.meta.url);
const {sections} = JSON.parse(await readFile(fixture, 'utf8'));
sections.sort((a, b) => a.id - b.id);

test('th128 covers every fixed practice section exactly once', () => {
  const ids = Array.from({length: 156}, (_, i) => i + 1);
  assert.deepEqual(sections.map(row => row.id), ids);
  assert.deepEqual(THPRAC128_SECTIONS.map(row => row.id), ids);
});

for (const [language, locale] of ['zh', 'en', 'ja'].entries()) {
  test(`th128 practice menus list the expected sections and labels in ${locale}`, () => {
    for (let stage = 0; stage < 16; stage++) {
      const rows = sections.filter(row => row.stage === stage + 1);
      const groups = [
        [2, rows.filter(row => row.mid)],
        [3, rows.filter(row => !row.mid)],
        [4, rows.filter(row => !row.spell)],
        [5, rows.filter(row => row.spell)],
      ];
      for (const [warp, group] of groups) {
        const expected = group.map(row => ({value: row.id, label: row.labels[language]}));
        assert.deepEqual(choices(stage, warp, locale), expected, `stage ${stage + 1}, warp ${warp}`);
      }
    }
  });
}

test('th128 starts each fixed practice section from its named menu route', () => {
  const label = name => thprac128Label(name, 'en');
  for (const {id, name, stage, mid} of sections) {
    const route = name.split('_')[1];
    const selection = {
      [label('TH128_START')]: route === 'EX' ? 3 : 'ABC'.indexOf(route[0]),
      [label('TH_WARP')]: mid ? 2 : 3,
    };
    if (route !== 'EX') {
      selection[label('TH128_PATH')] = Number(route[1]) - 1;
      selection[label('TH_STAGE')] = Number(route[2]) - 1;
    }
    const {menu, render, launches} = practiceFixture();
    menu.open();
    const fields = render(selection);
    const group = label(mid ? 'TH_MID_STAGE' : 'TH_END_STAGE');
    for (const [field, value] of Object.entries({...selection, [group]: id})) {
      const control = fields.get(field);
      assert.ok(control?.enabled && control.options.some(option => option.value === value), `${name} ${field} ${value}`);
    }
    render({[group]: id});
    menu.keyDown(key('KeyZ'));
    assert.equal(launches.length, 1, name);
    const {params} = launches[0].session;
    assert.equal(params.stage, stage - 1, name);
    assert.equal(params.section, id, name);
  }
});

test('th128 validates Extra phases and dialogue availability', () => {
  for (let phase = 0; phase < 4; phase++) {
    assert.equal(createSession({stage: 15, section: 156, phase}, 4).params.phase, phase);
  }
  assert.throws(() => createSession({section: 5, phase: 1}));
  assert.throws(() => createSession({stage: 15, section: 156, phase: 4}, 4));
  assert.throws(() => createSession({stage: 0, section: 1, dlg: true}));
});
