import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, PRODUCT_IDS, productEnabledForBuild} from '../../common/contracts/product-catalog.mjs';
import {getRuntimeBuildProfile, validateRuntimeBuildConfig} from '../../launcher/lib/runtime-build-profiles.mjs';
import {planRuntimeSourceBuild} from '../../launcher/lib/runtime-source-plan.mjs';
import {nativeLaunchProfiles} from '../../common/contracts/native-launch.mjs';
import {loadSourceLayout} from '../../launcher/lib/source-layout.mjs';
import {targets} from '../../tools/ports/inputs.mjs';
import {readRuntimeSources} from '../../tools/ports/runtime-sources.mjs';

// 本次验收的样本固定在 fd9b36d380。不要靠当前构建枚举反推应交范围。
const text = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const modes = text('modes.tsv').trimEnd().split(/\r?\n/).slice(1).map(row => row.split('\t').slice(1, 3));
const {pairs} = JSON.parse(text('../../docs/adaptation/port-sync.json'));
const {builds} = readRuntimeSources();
const root = resolve(import.meta.dirname, '../..');
const paths = loadSourceLayout(resolve(root, 'launcher'));
assert.equal(paths.root, root, '请在要检查的仓库里运行，先取消 EAGLER_WORKSPACE_ROOT 覆盖');
const {runtimes} = JSON.parse(text('../../common/android/assets/android-runtimes.json'));
const desktop = [], android = [], enabled = [];
function installedAt(source) {
  for (const file of ['CMakeLists.txt', 'portable/sdl/Host.cmake']) {
    const path = resolve(root, source, file);
    if (!existsSync(path)) continue;
    const line = readFileSync(path, 'utf8').split(/\r?\n/).findIndex(row =>
      /^\s*eagler_(install_native_runtime|add_callback_runtime|install_pc98_host)\(/.test(row));
    if (line >= 0) return source + '/' + file + ':' + (line + 1);
  }
}
const expected = new Set(modes.map(([game, variant]) => game + '/' + variant));
assert.equal(expected.size, 42);
const all = targets();
const key = t => t.game + '/' + t.variant;
assert.equal(all.length, 40);
assert.deepEqual(new Set(all.map(key)), expected.difference(new Set(['th14/normal', 'th14/multiplayer'])));

let rejected = 0, switched = 0, removed = 0;
for (const [game, variant] of modes) {
  const multi = variant === 'multiplayer';
  const label = game + '/' + variant;
  const source = pairs[game]?.[variant] ?? 'ports/' + game;
  const profiles = PRODUCT_IDS.filter(p => gameIdForProduct(p) === game && isMultiplayerProductId(p) === multi);
  assert.equal(profiles.length, 1, label);
  const profile = await getRuntimeBuildProfile(game, variant);
  assert.equal(paths.path(profile.workspaceRepository), resolve(root, source), label);
  const request = {game, variant};
  const config = structuredClone(builds);
  const plan = extra => planRuntimeSourceBuild({...request, ...extra}, {config});
  if (game === 'th14') {
    assert.throws(() => targets(request), /source build is not declared/);
    await assert.rejects(plan(), /source build is not declared/);
  } else {
    const [selected] = targets(request);
    assert.equal(selected.directory, source, label);
    assert.equal((await plan()).source, resolve(root, source), label);
    if (multi && pairs[game]) {
      await assert.rejects(plan({source: resolve(root, pairs[game].normal)}), /requires declared source/);
      switched++;
    }
  }

  const entry = config.games[game];
  if (multi) {
    delete entry.variants.multiplayer;
    assert.throws(() => validateRuntimeBuildConfig(config), /multiplayer variant must match product registry/);
    removed++;
    entry.variants.multiplayer = structuredClone(builds.games[game].variants.multiplayer);
    delete entry.variants.multiplayer.workspaceRepository;
    delete entry.variants.multiplayer.sameSourceAs;
  } else {
    delete entry.workspaceRepository;
  }
  assert.throws(() => validateRuntimeBuildConfig(config), /missing source owner/);
  await assert.rejects(plan(), /missing source owner/);
  rejected++;
  const native = nativeLaunchProfiles(game, Boolean(PRODUCT_GAMES[game].multiplayer));
  const mode = multi ? 'multiplayer' : 'single';
  const target = native.desktopLaunch?.[mode]?.target ?? native.nativeLaunch?.[mode]?.target;
  const file = installedAt(source);
  const library = Object.keys(runtimes).find(key => {
    const item = runtimes[key];
    return item.game === game && (multi ? item.room !== 'none' : item.room !== 'required');
  });
  if (target && file) desktop.push(label);
  if (library) android.push(library);
  if (productEnabledForBuild(profiles[0], false)) enabled.push(label);
  console.log(label, profiles[0], source, game === 'th14' ? 'prebuilt' : 'source',
    target ?? '-', file ?? '-', library ?? '-');
}
assert.deepEqual([rejected, switched, removed], [42, 10, 19]);
console.log({desktop: desktop.length, android: android.length, libraries: new Set(android).size, enabled: enabled.length});
console.log({sources: all.length, missingSourceRejected: rejected, wrongDirectoryRejected: switched, missingMultiplayerRejected: removed});
