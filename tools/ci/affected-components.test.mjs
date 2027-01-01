import test from 'node:test';
import assert from 'node:assert/strict';
import {readRuntimeSources} from '../ports/runtime-sources.mjs';
import {affectedComponents, frontendAffected, planChecks, requiredJobs} from './affected-components.mjs';
const {layout: workspace, builds} = readRuntimeSources();

test('Launcher-only contribution does not schedule native consumers', () => {
  assert.deepEqual(affectedComponents(['launcher/app/routes/home.tsx'], workspace, builds), ['launcher']);
});
test('changing the selector itself requires a fresh full baseline', () => {
  const files = ['launcher/app/routes/home.tsx', '.github/workflows/ci.yml', 'tools/ci/affected-components.mjs'];
  assert.equal(frontendAffected(files), true);
  assert.deepEqual(affectedComponents(files, workspace, builds), affectedComponents(null, workspace, builds));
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
test('launcher-owned disk and layout inputs also schedule the actual game sources', () => {
  for (const [file, owners] of [
    ['pc98-disk-blocks', ['th04']], ['th03-brotli', ['th03']], ['th05-audio-layout', ['th05', 'th05mp']],
  ]) {
    const changes = ['launcher/lib/' + file + '.mjs'];
    assert.deepEqual(affectedComponents(changes, workspace, builds),
      ['launcher', ...owners.map(key => workspace.repositories[key])].sort());
    assert.equal(frontendAffected(changes), true);
  }
});
test('game tests select their source owners across both modes and test layouts', () => {
  for (const [file, ...owners] of [
    ['tests/netplay/th02/native-coop-peers.test.mjs', 'ports/th02'],
    ['tests/th09/web/cpp/motion-extrapolation.cpp', 'ports/th09'],
    ['tests/th17/replay-layout.cpp', 'ports/th17', 'ports/th17-mp'],
    ['tests/th17/native.cmake', 'ports/th17', 'ports/th17-mp'],
    ['tests/netplay/th128/delivery/native-overlay.test.mjs', 'ports/th128', 'ports/th128-mp'],
    ['ports/th19-mp/CMakeLists.txt', 'ports/th19', 'ports/th19-mp'],
    ['tests/th19/native.cpp', 'ports/th19', 'ports/th19-mp'],
  ]) {
    assert.deepEqual(affectedComponents([file], workspace, builds), ['launcher', ...owners], file);
    assert.equal(frontendAffected([file]), false, file);
  }
});
test('shared common changes schedule every declared Runtime consumer', () => {
  const affected = affectedComponents(['common/include/eagler/netplay/NetplayCore.hpp'], workspace, builds);
  for (const path of Object.values(workspace.repositories).filter(path => path.startsWith('ports/')))
    assert(affected.includes(path));
  assert(affected.includes('common'));
  assert(!affected.includes(workspace.repositories.relay));
  const contracts = affectedComponents(['common/contracts/messages.mjs'], workspace, builds);
  for (const name of ['relay', 'turn', 'telemetry']) assert(contracts.includes(workspace.repositories[name]));
});

test('standalone service changes schedule their own gate and Launcher integration', () => {
  for (const name of ['relay', 'turn', 'telemetry']) {
    const directory = workspace.repositories[name];
    assert.deepEqual(affectedComponents([directory + '/package.json'], workspace, builds), ['launcher', directory].sort());
  }
});

test('only shipped guides select their consumers', () => {
  const relayGuide = ['docs/dev/relay-deploy.md'];
  assert.deepEqual(affectedComponents(relayGuide, workspace, builds), ['launcher', workspace.repositories.relay]);
  assert.equal(frontendAffected(relayGuide), false);
  for (const path of ['docs/play/about.html', 'docs/play/multiplayer.md', 'docs/dev/self-host/SELF-HOSTING.md']) {
    assert.equal(frontendAffected([path]), true, path);
    assert.deepEqual(affectedComponents([path], workspace, builds), ['launcher']);
  }
  const guides = ['docs/dev/services.md', 'docs/design/netplay.md'];
  assert.deepEqual(affectedComponents(guides, workspace, builds), ['launcher']);
  assert.equal(frontendAffected(guides), false);
});

test('frontend builds follow the assets and modules imported by the launcher', () => {
  for (const path of ['docs/TOUHOU_PROGRESS.md', 'native/assets/touch_layout_catalog.json',
    'ports/th128/site/runtime/native-score-file.mjs', 'ports/th143/web/score-codec.mjs',
    'services/relay/src/netplay-relay.mjs', 'services/relay/package-lock.json',
    'tests/runtime/sdl-program-fixture.mjs', 'common/formats/th09-replay.mjs']) {
    assert.equal(frontendAffected([path]), true, path);
  }
  assert.equal(frontendAffected(['ports/th09/desktop/Main.cpp', 'ports/th09/web/sdl-runtime/managed.mjs', 'docs/README.md']), false);
});

test('shared fixtures cover consumers even when no port file changed', () => {
  for (const path of ['tests/runtime/cooperative-life-cases.hpp', 'tests/runtime/game-window.mjs']) {
    const plan = planChecks([path], workspace, builds);
    for (const id of ['th06', 'th07', 'th08', 'th10', 'th11', 'th12', 'th13', 'th15', 'th17'])
      assert(plan.games.includes(id), id);
    assert(!plan.affected.includes('services/relay'));
  }
});

test('native launcher work selects platform tests even without a Web change', () => {
  const plan = planChecks(['native/lib/game.dart'], workspace, builds);
  assert(plan.platform);
  assert(!plan.frontend);
  assert.deepEqual(plan.games, []);
  assert(planChecks(['native/assets/touch_layout_catalog.json'], workspace, builds).frontend);
});

test('the two th11 Web builds embed touch fonts from the native launcher', () => {
  for (const file of ['touch-jp-600.ttf', 'touch-jp-700.ttf', 'touch-sc-600.ttf', 'touch-sc-700.ttf',
    'OFL-NotoSansJP.txt', 'OFL-NotoSansSC.txt']) {
    const plan = planChecks(['native/assets/fonts/' + file], workspace, builds);
    assert(plan.platform);
    assert.deepEqual(plan.games, ['th11']);
    assert.deepEqual(plan.affected, ['launcher', 'ports/th11', 'ports/th11-mp']);
    assert(requiredJobs(plan, true).includes('source-contracts'));
  }
  const other = planChecks(['native/assets/fonts/touch-jp-400.ttf'], workspace, builds);
  assert(other.platform);
  assert.deepEqual(other.games, []);
});

test('PC-98 fixtures, packaged save isolation, and guides reach their actual jobs', () => {
  const plan = file => planChecks([file], workspace, builds);
  assert.deepEqual(plan('tests/pc98/packaged-shell.mjs').games, ['th01', 'th02', 'th03', 'th04', 'th05']);
  assert(requiredJobs(plan('tests/th09/web/server/managed-storage.test.mjs'), true).includes('web-runtime'));
  assert.deepEqual(requiredJobs(plan('docs/README.md'), true), []);
  assert.deepEqual(requiredJobs(plan('launcher/app/services/runtime.ts'), true), ['frontend']);
});

test('source configuration changes reach frontend and game checks', () => {
  for (const input of ['tools/ports/workspace.json', 'tools/ports/runtime-builds.json', 'tools/ports/runtime-sources.mjs']) {
    assert.equal(frontendAffected([input]), true, input);
    assert.deepEqual(affectedComponents([input], workspace, builds), affectedComponents(null, workspace, builds), input);
  }
});

test('room transport and packaged save isolation reach required checks', () => {
  const required = (file, integration = true) => requiredJobs(planChecks([file], workspace, builds), integration);
  assert(required('services/relay/src/server.mjs').includes('native-udp'));
  assert(required('common/netplay/Room.cpp').includes('native-udp'));
  assert(!required('tests/th12/inputs.mjs').includes('native-udp'));
  assert(!required('ports/th12/CMakeLists.txt').includes('web-runtime'));
  assert(required('ports/th12/CMakeLists.txt', false).includes('web-runtime'));
});

test('removing a source target cannot silently reduce the checks selected from the same catalog', () => {
  const plan = current => planChecks(['tools/ports/runtime-builds.json'], workspace, current, builds);
  const shared = structuredClone(builds);
  delete shared.games.th09.sourceBuild;
  assert.throws(() => plan(shared), /th09\/normal/);
  const separate = structuredClone(builds);
  delete separate.games.th13.variants.multiplayer;
  assert.throws(() => plan(separate), /th13\/multiplayer/);
  delete separate.games.th13;
  assert.throws(() => plan(separate), /th13\/normal/);
  const replaced = structuredClone(builds);
  const source = replaced.games.th10;
  for (const variant of Object.values(source.variants)) variant.sourceBuild = {...source.sourceBuild, ...variant.sourceBuild};
  delete source.sourceBuild;
  assert.deepEqual(plan(replaced).games, plan(builds).games);
});
