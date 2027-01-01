import test from 'node:test';
import assert from 'node:assert/strict';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {builds, inspectInputs, layout, root, slash, targets} from '../../tools/ports/inputs.mjs';
import {selectedPaths} from '../../tools/workspace.mjs';
import {runtimeTestTargets, roomRuntimeTargets, buildRuntimeTestTargets, selectRuntimeInputs, resultCoverage, runtimeTargetKey, identifyRuntimeInputs} from '../../tools/ports/runtime-targets.mjs';
import {assertLateSpectator, assertRecoverySource, closeRoomContexts} from '../../tools/ports/mp-browser.mjs';
import {runBrowserReport} from '../../tools/ports/browser-report.mjs';
import {createHash} from 'node:crypto';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join, relative} from 'node:path';
import {spawnSync} from 'node:child_process';

const input = target => ({...target, id: runtimeTargetKey(target).replace('/', '-'), runtime: '/runtime', entry: 'game.html', data: '/private/data'});

const drivers = resolve(import.meta.dirname, '../../tools/ports');
const {pairs} = JSON.parse(await readFile(new URL('../../docs/adaptation/port-sync.json', import.meta.url), 'utf8'));
const tests = await runtimeTestTargets();
const sources = targets();
const enabled = game => !PRODUCT_GAMES[game]?.buildOptIn || Object.hasOwn(builds.games, game);

test('Web builds and native checkouts together cover every registered game directory', () => {
  const directories = Object.entries(layout.repositories)
    .filter(([name, path]) => path.startsWith('ports/') && enabled(name))
    .map(([, path]) => path);
  const checkedOut = tests.flatMap(({game, variant}) =>
    selectedPaths(game, variant).filter(path => /^ports\/[^/]+$/.test(path)));
  assert.deepEqual(new Set(checkedOut), new Set(directories));
  for (const {game, variant, directory} of tests)
    assert(selectedPaths(game, variant).includes(directory), game + '/' + variant);
});

test('native hosts use their declared checkout without pulling MP into a solo build', () => {
  const {runtimes} = JSON.parse(readFileSync(resolve(root, 'common/android/assets/android-runtimes.json')));
  for (const [product, {game, target, source}] of Object.entries(runtimes)) {
    const directory = 'ports/' + (source ?? target);
    const variant = product === game ? 'normal' : 'multiplayer';
    assert.ok(selectedPaths(game, variant).includes(directory), product + ' needs ' + directory);
    if (variant === 'multiplayer' && !source) {
      assert.ok(!selectedPaths(game, 'normal').includes(directory), game + ' selected ' + directory);
    }
  }
});

for (const [game, product] of Object.entries(PRODUCT_GAMES)) {
  const entry = builds.games[game];
  if (!enabled(game)) continue;
  for (const variant of product.multiplayerRuntime ? ['normal', 'multiplayer'] : ['normal']) {
    test(`source selection for ${game}/${variant}`, () => {
      // A native room adapter may have its own history while Web builds both
      // modes from the same checkout. Only an explicit recipe can opt into it.
      const owner = entry.variants[variant].sameSourceAs ?? variant;
      const directory = pairs[game]?.[owner] ?? layout.repositories[game];
      const selected = rows => rows.filter(row => row.game === game && row.variant === variant).map(row => row.directory);
      const recipe = entry.variants[variant].sourceBuild ?? entry.sourceBuild;
      assert.deepEqual(
        {tests: selected(tests), builds: selected(sources)},
        {tests: [directory], builds: recipe ? [directory] : []},
      );
    });
  }
}

// Check the compiler report itself. The packaging recipe also supplies
// inputs to inspectInputs and can otherwise hide an object-cache omission.
const sharedHeaders = {
  'th13/normal': ['browser/browser-gamepad-input.hpp'],
  'th13/multiplayer': ['browser/browser-gamepad-input.hpp', 'include/eagler/gameplay/CooperativeRules.hpp',
    'include/eagler/replay/Workspace.hpp'],
  'th16/normal': ['include/eagler/audio/SdlPlayback.hpp', 'include/eagler/input/DialogueGesture.hpp',
    'include/eagler/wasm/Export.hpp'],
  'th17/multiplayer': ['include/eagler/replay/ReplaySelection.hpp', 'include/eagler/replay/SdlRecording.hpp'],
};

for (const target of sources) {
  test(`sparse checkout covers build inputs for ${runtimeTargetKey(target)}`, () => {
    const paths = selectedPaths(target.game, target.variant);
    const {inputFiles, inputs} = inspectInputs(target);
    assert.ok(inputFiles.length);
    for (const header of sharedHeaders[target.game + '/' + target.variant] ?? []) {
      assert.ok(inputs?.['../../common/' + header], header);
    }
    const missing = inputFiles.map(file => slash(relative(root, file)))
      .filter(file => !paths.some(directory => file.startsWith(directory + '/')));
    assert.deepEqual(missing, []);
    for (const [name, receipt] of Object.entries(inputs ?? {})) {
      const data = readFileSync(resolve(root, target.directory, name));
      assert.equal(createHash('sha256').update(data).digest('hex'), receipt.sha256 ?? receipt, name);
    }
  });
}

test('Web builds track the headers read by the volume, gain and stream consumers', () => {
  const missing = [];
  for (const [game, headers] of [
    ['th08', ['LauncherVolume.hpp', 'DirectSoundGain.hpp']],
    ['th16', ['SdlStreamLock.hpp']],
  ]) {
    const [target] = targets({game, variant: 'normal'});
    const {inputFiles} = inspectInputs(target);
    for (const header of headers) {
      if (!inputFiles.includes(resolve(root, 'common/include/eagler/audio', header))) missing.push([game, header]);
    }
  }
  assert.deepEqual(missing, []);
});

for (const game of ['th11', 'th15', 'th17']) {
  for (const target of targets({game})) {
    test(`Web build tracks shared SDL and ImGui headers for ${runtimeTargetKey(target)}`, () => {
      const {inputFiles} = inspectInputs(target);
      const shared = [
        'third_party/imgui/imgui_user.inl',
        'include/eagler/input/LauncherKeyboard.hpp', 'include/eagler/input/LauncherGamepad.hpp',
        'include/eagler/input/SdlWindowInput.hpp', 'include/eagler/audio/SdlPlayback.hpp',
        'include/eagler/wasm/Export.hpp',
      ];
      if (game !== 'th17') shared.push('include/eagler/presentation/Extrapolation.hpp');
      if (game !== 'th17' || target.variant === 'multiplayer') shared.push('include/eagler/replay/Workspace.hpp');
      if ((game === 'th11' && target.variant === 'normal') || (game === 'th15' && target.variant === 'multiplayer')) {
        assert.ok(inputFiles.includes(resolve(root, target.directory, 'web/cpp/sdl/browser-gamepad-input.hpp')));
      } else {
        shared.push('include/eagler/input/BrowserGamepad.hpp', 'browser/browser-gamepad-input.hpp');
      }
      assert.deepEqual(shared.filter(name => !inputFiles.includes(resolve(root, 'common', name))), []);
    });
  }
}

test('catalog selection filters cooperative games and rejects invalid requests', async () => {
  const cooperative = await runtimeTestTargets({variant: 'multiplayer', gameplay: 'cooperative'});
  assert.ok(cooperative.some(row => row.game === 'th12'));
  assert.ok(cooperative.every(row => row.variant === 'multiplayer' && row.gameplay === 'cooperative'));
  for (const game of ['th12,typo', 'th12,th12', '']) await assert.rejects(runtimeTestTargets({game}));
  await assert.rejects(runtimeTestTargets({variant: 'multiplayer', game: 'th20'}), /no applicable/);
});

test('a new product joins the matrix through build and workspace declarations', () => {
  assert.deepEqual(buildRuntimeTestTargets({newGame: {}}, {games: {newGame: {workspaceRepository: 'newOwner', variants: {normal: {}}}}},
    {repositories: {newOwner: 'ports/newGame'}}).map(runtimeTargetKey), ['newGame/normal']);
  assert.throws(() => buildRuntimeTestTargets({newGame: {}}, {games: {}}, {repositories: {}}), /catalog/);
});

test('room targets reject unsupported explicit selections and empty coverage', async () => {
  assert.deepEqual((await roomRuntimeTargets({game:'th09',players:2})).map(runtimeTargetKey),['th09/multiplayer']);
  assert.ok((await roomRuntimeTargets({players:3})).every(target => target.game !== 'th09'));
  await assert.rejects(roomRuntimeTargets({game:'th06,th09',players:3}), /th09: 3-player rooms are not supported/);
  await assert.rejects(roomRuntimeTargets({players:1}), /No applicable/);
});

test('opt-in products join coverage when configured and cannot replace required products', () => {
  const products = {stable: {}, preview: {buildOptIn: true}};
  const build = {workspaceRepository: 'owner', variants: {normal: {}}};
  const workspace = {repositories: {owner: 'ports/owner'}};
  const targets = games => buildRuntimeTestTargets(products, {games}, workspace).map(runtimeTargetKey);
  assert.deepEqual(targets({stable: build}), ['stable/normal']);
  assert.deepEqual(targets({stable: build, preview: build}), ['stable/normal', 'preview/normal']);
  assert.throws(() => targets({preview: build}), /catalog/);
  assert.throws(() => targets({stable: build, unknown: build}), /catalog/);
  assert.throws(() => targets({stable: build, preview: {...build, workspaceRepository: 'missing'}}), /missing source owner/);
});

test('a missing compiler recipe cannot turn a source target into a prebuilt game', () => {
  const game = Object.keys(builds.games).find(id => builds.games[id].builder === 'cmake');
  const entry = structuredClone(builds.games[game]);
  const select = () => buildRuntimeTestTargets({[game]: PRODUCT_GAMES[game]}, {games: {[game]: entry}}, layout);
  delete entry.sourceBuild;
  assert.throws(select, /source build/);
  entry.sourceBuild = {kind: 'unknown'};
  assert.throws(select, /source build/);
});

test('paired ports require explicit Web ownership and keep native adapters out of solo checkouts', () => {
  for (const game of Object.keys(pairs)) {
    const product = {[game]: PRODUCT_GAMES[game]};
    const entry = structuredClone(builds.games[game]);
    const select = () => buildRuntimeTestTargets(product, {games: {[game]: entry}}, layout);
    const {normal, multiplayer} = pairs[game];
    const web = select().find(row => row.variant === 'multiplayer');
    assert.ok(selectedPaths(game, 'multiplayer').includes(multiplayer), game);
    assert.ok(!selectedPaths(game, 'normal').includes(multiplayer), game);
    const recipe = entry.variants.multiplayer;
    if (recipe.sameSourceAs === 'normal') {
      assert.equal(web.directory, normal, game);
      assert.ok(selectedPaths(game, 'multiplayer').includes(normal), game);
      delete recipe.sameSourceAs;
    } else {
      assert.equal(web.directory, multiplayer, game);
      delete recipe.workspaceRepository;
    }
    assert.throws(select, Error, game);
    entry.variants.multiplayer.workspaceRepository = entry.workspaceRepository;
    assert.throws(select, Error, game);
  }
});

test('a private manifest cannot shrink required coverage or repeat a Runtime', async () => {
  const required = await runtimeTestTargets({game: 'th12'}), targets = required.map(input);
  assert.deepEqual(selectRuntimeInputs({targets}, required), targets);
  assert.throws(() => selectRuntimeInputs({targets: targets.slice(0, 1)}, required), /th12\/multiplayer/);
  assert.throws(() => selectRuntimeInputs({targets: [...targets, targets[0]]}, required), /Duplicate manifest Runtime/);
  assert.throws(() => selectRuntimeInputs({targets: [targets[0], {...targets[1], id: targets[0].id}]}, required), /duplicate Runtime id/);
});

test('missing, repeated, failed and unexpected cases never form a passing run', () => {
  const expected = ['normal', 'challenge'];
  assert.throws(() => resultCoverage([], []), /nonempty/);
  assert.throws(() => resultCoverage(['normal', 'normal'], []), /unique/);
  assert.equal(resultCoverage(expected, expected.map(id => ({id, passed: true}))).complete, true);
  for (const rows of [[], [{id: 'normal', passed: true}], [{id: 'normal', passed: true}, {id: 'normal', passed: true}],
    [{id: 'normal', passed: true}, {id: 'challenge', passed: false}], [...expected, 'extra'].map(id => ({id, passed: true}))])
    assert.equal(resultCoverage(expected, rows).complete, false);
});

test('live spectators finish closing before a player can end their stream', async () => {
  const events = [];
  const endpoint = (name, spectator) => ({spectator, context: {
    async close() {
      events.push('closing ' + name);
      await new Promise(resolve => setImmediate(resolve));
      events.push('closed ' + name);
    }
  }});
  await closeRoomContexts([endpoint('p1', false), endpoint('first', true),
    endpoint('p2', false), endpoint('late', true)]);
  assert.equal(events.length, 8);
  for (const player of ['p1', 'p2']) {
    for (const viewer of ['first', 'late']) {
      assert.ok(events.indexOf('closed ' + viewer) < events.indexOf('closing ' + player));
    }
  }
});

test('disconnect recovery needs a live source even with buffered playback remaining', () => {
  const playback = {position: 573, received: 2729, ended: true};
  assert.throws(() => assertRecoverySource({playback}), /ended before the spectator disconnect/);
  assert.throws(() => assertRecoverySource({menu: true, playback: null}), /ended before/);
  assert.doesNotThrow(() => assertRecoverySource({playback: {...playback, ended: false}}));
});

test('finishing playback cannot replace admission of the second spectator', () => {
  const current = {playback: {run: 's123', ended: true, position: 4200, received: 4200}};
  const late = {playback: {run: 's123', position: 160}};
  const results = {menu: true, playback: null};
  for (const viewer of [current, results]) {
    assert.throws(() => assertLateSpectator(viewer, null), /second spectator/);
    assert.doesNotThrow(() => assertLateSpectator(viewer, late));
  }
  assert.doesNotThrow(() => assertLateSpectator(current, results));
  assert.throws(() => assertLateSpectator(current, {playback: {run: 's999'}}));
});

test('a browser run retains partial progress and only passes after every required case', async t => {
  const output = await mkdtemp(join(tmpdir(), 'eagler-browser-report-'));
  t.after(() => rm(output, {recursive:true, force:true}));
  const options = {output, schema:'test/1', rows:'cases'};
  const file = join(output, 'report.json');
  const read = async () => JSON.parse(await readFile(file, 'utf8'));
  const empty = await runBrowserReport(options, async report => {report.passed = true;});
  assert.equal(empty.status, 'failed');
  assert.match(empty.failure, /Missing required browser cases/);
  for (const outcome of ['pass', 'fail', 'abort', 'omitted']) {
    const result = await runBrowserReport(options, async (report, save) => {
      report.requiredCases = ['normal', 'challenge'];
      report.cases.push({id:'normal', passed:true});
      await save();
      const progress = await read();
      assert.equal(progress.status, 'running');
      assert.deepEqual(progress.coverage.missing, ['challenge']);
      if (outcome === 'abort') throw Error('browser crashed');
      if (outcome !== 'omitted') report.cases.push({id:'challenge', passed:outcome === 'pass'});
    });
    assert.deepEqual(await read(), result);
    assert.equal(result.passed, outcome === 'pass');
    assert.equal(result.coverage.complete, result.passed);
    if (outcome === 'abort') assert.match(result.failure, /browser crashed/);
    if (outcome === 'fail') assert.deepEqual(result.coverage.failed, ['challenge']);
    if (outcome === 'omitted') assert.match(result.failure, /challenge/);
  }
});

test('each driver lists the outstanding scenarios even when the input file is missing', async t => {
  const output = await mkdtemp(join(tmpdir(), 'eagler-browser-selection-'));
  t.after(() => rm(output, {recursive:true, force:true}));
  const missing = join(output, 'absent.json');
  const runIds = new Set();
  for (const [driver, args, cases] of [
    ['runtime', [`--manifest=${missing}`, '--variant=all'], ['th12/normal', 'th12/multiplayer']],
    ['room', ['--url=http://127.0.0.1:1/', `--packages=${missing}`], ['th12/multiplayer']],
    ['mp', [`--manifest=${missing}`], ['th12-2p-normal-rtc', 'th12-2p-challenge-rtc']],
    ['mp', [`--manifest=${missing}`, '--players=3', '--route=relay', '--challenge=challenge'], ['th12-3p-challenge-relay']],
  ]) {
    const child = spawnSync(process.execPath, [resolve(drivers, driver+'-browser.mjs'), `--output=${output}`, '--game=th12', ...args],
      {encoding:'utf8', timeout:15000, windowsHide:true});
    assert.equal(child.status, 1, child.stderr);
    const report = JSON.parse(await readFile(join(output, 'report.json'), 'utf8'));
    assert.match(report.failure, /ENOENT/);
    assert.equal(report.status, 'failed');
    assert.equal(report.passed, false);
    assert.ok(report.runId && !runIds.has(report.runId));
    runIds.add(report.runId);
    assert.deepEqual(report.requiredCases ?? report.requiredTargets, cases);
    assert.deepEqual(report.coverage, resultCoverage(cases, []));
  }
});

test('browser evidence identifies the installed generation and its private DATA', async () => {
  const runtime = await mkdtemp(join(tmpdir(), 'eagler-test-inputs-'));
  try {
    const entry = 'game.html', data = join(runtime, 'game.data');
    const identity = value => ({bytes: value.length, sha256: createHash('sha256').update(value).digest('hex')});
    await writeFile(join(runtime, entry), 'entry');
    await writeFile(data, 'DATA');
    await writeFile(join(runtime, 'runtime-generation.json'), JSON.stringify({files: [{path: entry, ...identity('entry')}]}));
    assert.deepEqual(await identifyRuntimeInputs({runtime, entry, data}), {
      inventory: 'runtime-generation.json', runtime: {[entry]: identity('entry')}, data: identity('DATA'),
    });
    await writeFile(join(runtime, entry), 'other');
    await assert.rejects(identifyRuntimeInputs({runtime, entry, data}), /game\.html/);
  } finally {await rm(runtime, {recursive: true, force: true});}
});

test('browser drivers fail before launch on invalid selections and replace stale success', async () => {
  const output = await mkdtemp(join(tmpdir(), 'eagler-driver-selection-'));
  try {
    const manifest = join(output, 'inputs.json'), file = join(output, 'report.json');
    await writeFile(manifest, JSON.stringify({targets: []}));
    for (const driver of ['runtime-browser.mjs', 'mp-browser.mjs']) {
      for (const extra of [['--lifecyle'], []]) {
        await writeFile(file, JSON.stringify({status: 'passed', passed: true}));
        const child = spawnSync(process.execPath, [resolve(drivers, driver), `--output=${output}`, `--manifest=${manifest}`, '--game=th12', ...extra],
          {encoding: 'utf8', timeout: 15000, windowsHide: true});
        assert.equal(child.error, undefined); assert.notEqual(child.status, 0);
        const report = JSON.parse(await readFile(file, 'utf8'));
        assert.equal(report.status, 'failed'); assert.equal(report.passed, false);
        assert.match(report.failure, extra.length ? /Unknown option/ : /Missing required Runtime inputs/);
      }
    }
    for (const [args, error] of [
      [['--game=th09', '--players=3'], /3-player rooms are not supported/],
      [['--game=th20'], /no applicable/i],
      [['--game=th09', '--game=th09'], /Duplicate option/i],
      [['--game=th09', '--th05-stock=2,1'], /--th05-stock requires th05/],
      [['--game=th05', '--th05-stock=,1'], /Expected --th05-stock/],
      [['--game=th05,th09', '--th05-stock=0,0', `--packages=${join(output,'missing.json')}`], /ENOENT/],
    ]) {
      await writeFile(file, JSON.stringify({status: 'passed', passed: true}));
      const child = spawnSync(process.execPath, [resolve(drivers, 'room-browser.mjs'), `--output=${output}`,
        '--url=http://127.0.0.1:1/', ...args], {encoding: 'utf8', timeout: 15000, windowsHide: true});
      assert.equal(child.error, undefined); assert.notEqual(child.status, 0);
      const report = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(report.status, 'failed'); assert.equal(report.passed, false);
      assert.deepEqual(report.targets, []);
      assert.match(report.failure, error);
    }
    for (const [args, error] of [
      [['--game=th12', '--challenge=challenge', '--wait-end'], /--wait-end requires/],
      [['--game=th06', '--restart=menu'], /--restart=menu has no applicable game/],
      [['--game=th06', '--restart=both', '--wait-end'], /Missing required Runtime inputs/],
      [['--game=th06,th12', '--restart=menu'], /Missing required Runtime inputs/],
    ]) {
      const child = spawnSync(process.execPath, [resolve(drivers, 'mp-browser.mjs'), `--output=${output}`,
        `--manifest=${manifest}`, ...args], {encoding:'utf8', timeout:15000, windowsHide:true});
      assert.equal(child.status, 1, child.stderr);
      const report = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(report.status, 'failed');
      assert.deepEqual(report.cases, []);
      assert.deepEqual(report.coverage.missing, report.requiredCases);
      assert.match(report.failure, error);
    }
  } finally {await rm(output, {recursive: true, force: true});}
});
