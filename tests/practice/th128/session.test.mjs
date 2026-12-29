import test from 'node:test';
import assert from 'node:assert/strict';
import { deferred } from './standalone/surface.mjs';
import { practiceFixture, flush, key } from './imgui-fixture.mjs';
import * as api from '../../../ports/th128/site/runtime/thprac128.mjs';
import { nativeStub } from './native-receipt.mjs';
const create = (p = {}, d = 1) => api.createThprac128Session(p, d);
const counts = [7, 9, 7, 7, 9, 7, 8, 7, 7, 8, 6, 8, 9, 9, 8, 10];
const expectedParams = {
  mode: 1,
  stage: 0,
  section: 0,
  phase: 0,
  dlg: false,
  score: 0,
  motivation: 100000,
  perfect_freeze: 30000,
  ice_power: 10000,
  ice_area: 3000,
};
test('TH128 session preserves exact defaults, owns the data, and floors display score without 32bit overflow', () => {
  const input = { score: 9999999999 - 9, motivation: 43210 };
  const s = create(input);
  input.motivation = 1;
  assert.equal(s.schema, 'eagler-touhou/thprac-session/1');
  assert.equal(s.game, 'th128');
  assert.deepEqual(s.params, { ...expectedParams, score: 9999999990, motivation: 43210 });
  assert.equal(s.difficulty, 1);
  assert(Object.isFrozen(s) && Object.isFrozen(s.params));
  assert.equal(create({ score: 1234567899 }).params.score, 1234567890);
});
test('strict data-only parameters reject coercion, accessors, unknown fields and every actual bound', () => {
  for (const p of [
    { stage: '0' },
    { score: NaN },
    { score: 1.2 },
    { mode: true },
    { stage: 16 },
    { score: 9999999991 },
    { motivation: 100001 },
    { perfect_freeze: 30001 },
    { ice_power: 10001 },
    { ice_area: 3001 },
    { ice_area: -1 },
    { dlg: 1 },
    { life: 8 },
  ])
    assert.throws(() => create(p));
  let invoked = 0;
  const bad = {};
  Object.defineProperty(bad, 'score', {
    enumerable: true,
    get() {
      invoked++;
      return 1;
    },
  });
  assert.throws(() => create(bad));
  assert.equal(invoked, 0);
});
test('all16 actual stage and126 chapter identifiers retain upstream stage0-based encoding and reject foreign stage', () => {
  let chapters = 0;
  for (let stage = 0; stage < 16; stage++)
    for (let chapter = 1; chapter <= counts[stage]; chapter++) {
      const code = 10000 + (stage + 1) * 100 + chapter;
      assert.equal(create({ stage, section: code }, stage === 15 ? 4 : 1).params.section, code);
      chapters++;
    }
  assert.equal(chapters, 126);
  assert.throws(() => create({ stage: 0, section: 10202 }));
  assert.throws(() => create({ stage: 15, section: 11611 }, 4));
  assert.throws(() => create({ stage: 15 }, 1));
  assert.throws(() => create({ stage: 0 }, 4));
});
test('original mode resets to the original firststage and never creates a practice native payload', () => {
  const s = create({ mode: 0, stage: 4, section: 10502, score: 9000 });
  assert.deepEqual(s.params, { ...expectedParams, mode: 0 });
  assert.equal(api.thprac128Payload(s), null);
});
test('real Web native adapter sends the bounded11word ABI and frees memory on acceptance or rejection', () => {
  const s = create(
      {
        stage: 15,
        section: 156,
        phase: 2,
        score: 9999999990,
        motivation: 54321,
        perfect_freeze: 12345,
        ice_power: 6789,
        ice_area: 800,
      },
      4,
    ),
    h = nativeStub(s);
  api.prepareThprac128Native(h.module, s);
  assert.deepEqual(h.calls, [
    ['allocate', 44],
    ['prepare', 64, 44, [1, 15, 156, 2, 0, 4, 999999999, 54321, 12345, 6789, 800]],
    ['free', 64],
  ]);
  h.reject();
  assert.throws(() => api.prepareThprac128Native(h.module, s), /native rejected/);
  assert.deepEqual(h.calls.at(-1), ['free', 64]);
});
test('native receipt must bind actual stage/chapter/fields/configuration/frame/generation and non-normal taint', () => {
  const s = create({ section: 10102 }),
    h = nativeStub(s);
  assert.equal(api.readThprac128Native(h.module, s).generation, 3);
  for (const [key, value] of [
    ['stage', 1],
    ['chapter', 1],
    ['frame', 1],
    ['generation', 0],
    ['nonNormal', false],
    ['contexts', 7],
  ]) {
    const prior = h.receipt[key];
    h.receipt[key] = value;
    assert.throws(() => api.readThprac128Native(h.module, s));
    h.receipt[key] = prior;
  }
  h.receipt.actual.ice_area = 0;
  assert.throws(() => api.readThprac128Native(h.module, s));
});
const label = (key) => api.thprac128Label(key, 'en');
test('disabled, unready, busy and in-progress runs gate actual practice launch', async () => {
  const disabled = practiceFixture({ settings: { enabled: false, locale: 'en' } });
  disabled.menu.open({ route: true });
  assert.equal(disabled.menu.isOpen, false);
  const h = practiceFixture();
  h.availability.ready = false;
  h.menu.open();
  assert.equal(h.menu.isOpen, false);
  h.availability.ready = true;
  h.menu.open();
  h.availability.inRun = true;
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches.length, 0);
  const flag = 'Replace the current run and discard unsaved progress';
  h.render({ [flag]: true });
  h.availability.busy = true;
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches.length, 0);
  h.availability.busy = false;
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches.length, 1);
});

test('ImGui selection forwards Extra boss phase, dialogue and 64-bit resources', async () => {
  const h = practiceFixture();
  h.menu.open();
  h.render({
    [label('TH128_START')]: 3,
    [label('TH_WARP')]: 5,
    [label('TH_SPELL')]: 156,
    [label('TH_PHASE')]: 3,
    [label('TH_DLG')]: true,
    [label('TH_SCORE')]: 9999999990,
  });
  h.menu.keyDown(key('KeyZ'));
  const session = h.launches[0]?.session;
  assert.equal(session?.difficulty, 4);
  assert.equal(session.params.stage, 15);
  assert.equal(session.params.section, 156);
  assert.equal(session.params.phase, 3);
  assert.equal(session.params.score, 9999999990);
});

test('purple stage-portion controls use a chapter slider and pass the route-specific chapter ID', () => {
  const h = practiceFixture();
  h.menu.open();
  const fields = h.render({ [label('TH128_PATH')]: 1, [label('TH_STAGE')]: 1, [label('TH_WARP')]: 1, Chapter: 4 });
  assert.deepEqual(fields.get('Chapter').options, { low: 1, high: 7, step: 1, format: 'First Half #1' });
  assert.equal(fields.has(label('TH_STAGE_PORTION')), false);
  assert.equal(fields.get(label('TH_SCORE')).options.drag, true);
  h.menu.keyDown(key('KeyZ'));
  assert.equal(h.launches[0].session.params.section, 10404);
});

test('late receipt cannot adopt a cancelled launch and reset only closes its own owner', async () => {
  const pending = deferred(),
    calls = [];
  const h = practiceFixture({
    launch: (session, owner) => {
      calls.push({ session, owner });
      return pending.promise;
    },
  });
  h.menu.open();
  h.menu.keyDown(key('KeyZ'));
  const { session, owner } = calls[0];
  h.menu.close();
  assert.equal(owner.signal.aborted, true);
  h.menu.open();
  pending.resolve({ session, stageId: 1, difficulty: 1, nativeTainted: true, normalModeClear: false });
  await flush();
  assert.equal(h.menu.isOpen, true);
});

test('restart uses the active practice parameters and invalid native receipts keep the menu open', async () => {
  const h = practiceFixture();
  h.availability.practiceSession = create({ stage: 2, motivation: 12345 }, 2);
  h.menu.open();
  h.render({ [label('TH_RESTART')]: true });
  assert.deepEqual(h.launches[0].session, h.availability.practiceSession);
  const bad = practiceFixture({ launch: async () => ({ stageId: -1 }) });
  bad.menu.open();
  bad.menu.keyDown(key('KeyZ'));
  await flush();
  assert.equal(bad.menu.isOpen, true);
  assert.ok([...bad.render().keys()].some((value) => value.includes('receipt differs')));
});

for (const code of ['KeyC', 'ControlLeft', 'ControlRight']) {
  test(`${code} only confirms when mapped to the practice input`, async () => {
    const h = practiceFixture();
    h.menu.open();
    h.menu.keyDown(key(code), { busy: () => false, key() {} });
    assert.equal(h.launches.length, code === 'ControlRight' ? 0 : 1);
  });
}
