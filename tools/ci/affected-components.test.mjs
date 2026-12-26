import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {affectedComponents, frontendAffected} from './affected-components.mjs';
const workspace = JSON.parse(await readFile(new URL('../../launcher/config/workspace.json', import.meta.url), 'utf8'));
const builds = JSON.parse(await readFile(new URL('../../launcher/config/runtime-builds.json', import.meta.url), 'utf8'));

test('Launcher-only contribution does not schedule native consumers', () => {
  assert.deepEqual(affectedComponents(['launcher/app/routes/home.tsx'], workspace, builds), ['launcher']);
});
test('frontend and workflow changes do not schedule game or service suites', () => {
  const files = ['launcher/app/routes/home.tsx', '.github/workflows/ci.yml', 'tools/ci/affected-components.mjs'];
  assert.equal(frontendAffected(files), true);
  assert.deepEqual(affectedComponents(files, workspace, builds), ['launcher']);
  assert.equal(frontendAffected(['docs/README.md', 'ports/th12/src/main.cpp']), false);
});
test('an ordinary fix schedules its independently maintained MP source', () => {
  const ordinary = workspace.repositories.th08, mp = workspace.repositories.th08mp;
  assert.notEqual(ordinary, mp);
  const affected = affectedComponents([ordinary + '/portable/build.mjs'], workspace, builds);
  assert(affected.includes(ordinary));
  assert(affected.includes(mp));
  assert(!affected.includes(workspace.repositories.th20));
});
test('shared common changes schedule every declared Runtime consumer', () => {
  const affected = affectedComponents(['common/include/eagler/netplay/NetplayCore.hpp'], workspace, builds);
  for (const entry of Object.values(builds.games)) for (const variant of Object.values(entry.variants))
    assert(affected.includes(workspace.repositories[variant.workspaceRepository ?? entry.workspaceRepository]));
  assert(affected.includes('common'));
  for (const name of ['relay', 'turn', 'telemetry']) assert(affected.includes(workspace.repositories[name]));
});

test('standalone service changes schedule their own gate and Launcher integration', () => {
  for (const name of ['relay', 'turn', 'telemetry']) {
    const directory = workspace.repositories[name];
    assert.deepEqual(affectedComponents([directory + '/README.md'], workspace, builds), ['launcher', directory].sort());
  }
});

test('frontend builds follow the assets and modules imported by the launcher', () => {
  for (const path of ['docs/TOUHOU_PROGRESS.md', 'native/assets/touch_layout_catalog.json',
    'ports/th128/site/runtime/native-score-file.mjs', 'ports/th143/web/score-codec.mjs',
    'ports/th09/web/sdl-runtime/motion-replay.mjs']) {
    assert.equal(frontendAffected([path]), true, path);
  }
  assert.equal(frontendAffected(['ports/th09/desktop/Main.cpp', 'docs/README.md']), false);
});
