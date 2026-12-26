import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {
  createThprac128Session as createSession,
  thprac128SectionChoices as choices,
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

test('th128 passes the selected section to the practice session and validates Extra phases', () => {
  for (const {stage, id} of sections) {
    const session = createSession({stage: stage - 1, section: id}, stage === 16 ? 4 : 1);
    assert.equal(session.params.stage, stage - 1);
    assert.equal(session.params.section, id);
  }
  for (let phase = 0; phase < 4; phase++) {
    assert.equal(createSession({stage: 15, section: 156, phase}, 4).params.phase, phase);
  }
  assert.throws(() => createSession({section: 5, phase: 1}));
  assert.throws(() => createSession({stage: 15, section: 156, phase: 4}, 4));
  assert.throws(() => createSession({stage: 0, section: 1, dlg: true}));
});
