import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {isAbsolute, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {assertCliArguments} from '../testing/cli-options.mjs';

const root = resolve(import.meta.dirname, '../..');
const readConfig = async name => JSON.parse(await readFile(resolve(root, 'launcher/config', name), 'utf8'));

export function buildRuntimeTestTargets(products, builds, workspace) {
  const configured = Object.entries(products).filter(([game, product]) => !product.buildOptIn || Object.hasOwn(builds.games, game));
  assert.deepEqual(Object.keys(builds.games).sort(), configured.map(([game]) => game).sort(), 'Build games must match the product catalog');
  return configured.flatMap(([game, product]) => {
    const build = builds.games[game];
    assert.equal(!!build.variants.multiplayer, !!product.multiplayerRuntime, `${game}: multiplayer build mismatch`);
    return ['normal', ...(product.multiplayerRuntime ? ['multiplayer'] : [])].map(variant => {
      const owner = build.variants[variant]?.workspaceRepository ?? build.workspaceRepository;
      assert.ok(build.variants[variant] && workspace.repositories[owner], `${game}/${variant}: missing source owner`);
      return {game, variant, directory: workspace.repositories[owner], inputProfile: product.inputProfile ?? 'standard',
        gameplay: variant === 'multiplayer' ? product.multiplayer?.gameplay : null};
    });
  });
}

export async function runtimeTestTargets({game, variant = 'all', gameplay, inputProfile} = {}) {
  assert.ok(['normal', 'multiplayer', 'all'].includes(variant), `Unknown variant: ${variant}`);
  let selected;
  if (game !== undefined) {
    selected = game.split(',');
    assert.ok(selected.every(id => Object.hasOwn(PRODUCT_GAMES, id)), `Unknown game selection: ${game}`);
    assert.equal(new Set(selected).size, selected.length, 'Duplicate game selection');
  }
  const targets = buildRuntimeTestTargets(PRODUCT_GAMES, await readConfig('runtime-builds.json'), await readConfig('workspace.json'))
    .filter(target => (variant === 'all' || target.variant === variant) && (!selected || selected.includes(target.game)) &&
      (!gameplay || target.gameplay === gameplay) && (!inputProfile || target.inputProfile === inputProfile));
  for (const id of selected ?? []) assert.ok(targets.some(target => target.game === id), `${id}: no applicable Runtime for this test`);
  assert.ok(targets.length, 'No selected Runtime');
  return targets;
}

export async function runtimeGenerationScope(args) {
  assertCliArguments(args, {values: ['game', 'variant'], flags: ['check']});
  const value = name => args.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
  const game = value('game'), variant = value('variant') ?? 'both';
  assert.ok(['both', 'normal', 'multiplayer'].includes(variant), 'Expected --variant=both, normal or multiplayer');
  const targets = await runtimeTestTargets({game, variant: variant === 'both' ? 'all' : variant});
  return {targets, root, check: args.includes('--check'), allPorts: !game && variant === 'both'};
}

export const runtimeTargetKey = target => `${target.game}/${target.variant}`;

export async function roomRuntimeTargets({game, players}) {
  const targets = await runtimeTestTargets({game, variant: 'multiplayer'});
  const supported = targets.filter(target => PRODUCT_GAMES[target.game].multiplayer?.playerCounts.includes(players));
  if (game !== undefined) for (const target of targets) {
    assert.ok(supported.includes(target), `${target.game}: ${players}-player rooms are not supported`);
  }
  assert.ok(supported.length, `No applicable ${players}-player room scenarios`);
  return supported;
}

export function selectRuntimeInputs(config, required) {
  assert.ok(Array.isArray(required) && required.length, 'Required Runtime selection must be nonempty');
  assert.ok(Array.isArray(config.targets), 'Private manifest must contain targets');
  const inputs = new Map(), ids = new Set();
  for (const target of config.targets) {
    assert.ok(Object.hasOwn(PRODUCT_GAMES, target.game) && ['normal', 'multiplayer'].includes(target.variant), 'Unknown manifest Runtime');
    assert.ok(target.variant !== 'multiplayer' || PRODUCT_GAMES[target.game].multiplayerRuntime, `${target.game}: no multiplayer product`);
    const key = runtimeTargetKey(target);
    assert.ok(!inputs.has(key), `Duplicate manifest Runtime: ${key}`);
    assert.ok(typeof target.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(target.id) && !ids.has(target.id), 'Missing, invalid or duplicate Runtime id');
    for (const name of ['runtime', 'entry', 'data']) assert.ok(typeof target[name] === 'string' && target[name].length, `${key}: missing ${name}`);
    inputs.set(key, target); ids.add(target.id);
  }
  const missing = required.map(runtimeTargetKey).filter(key => !inputs.has(key));
  assert.deepEqual(missing, [], `Missing required Runtime inputs: ${missing.join(', ')}`);
  return required.map(target => inputs.get(runtimeTargetKey(target)));
}

async function identifyRuntimeInputFile(file) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(file)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  assert.ok(bytes > 0, `Empty test input: ${file}`);
  return {bytes, sha256: hash.digest('hex')};
}

export async function identifyRuntimeInputs(target) {
  const inventories = ['runtime-files.json', 'runtime-generation.json'];
  let files, inventoryName;
  for (const name of inventories) {
    let inventory;
    try {
      inventory = JSON.parse(await readFile(resolve(target.runtime, name), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    assert.ok(inventory.files && typeof inventory.files === 'object', `Missing file inventory: ${name}`);
    files = Array.isArray(inventory.files)
      ? Object.fromEntries(inventory.files.map(file => [file.path, file]))
      : inventory.files;
    assert.ok(Object.hasOwn(files, target.entry), `${name}: missing entry ${target.entry}`);
    inventoryName = name;
    break;
  }
  files ??= Object.fromEntries([target.entry, ...(target.files ?? [])].map(name => [name, null]));
  const runtime = {};
  for (const [name, expected] of Object.entries(files)) {
    assert.ok(name && !isAbsolute(name) && !name.split(/[\\/]/).includes('..'), `Invalid program path: ${name}`);
    const file = resolve(target.runtime, name);
    const identity = await identifyRuntimeInputFile(file);
    if (inventoryName) assert.deepEqual(identity, {bytes: expected.bytes, sha256: expected.sha256}, name);
    runtime[name] = identity;
  }
  return {inventory: inventoryName ?? null, runtime, data: await identifyRuntimeInputFile(target.data)};
}

export function resultCoverage(requiredIds, results) {
  assert.ok(requiredIds.length && new Set(requiredIds).size === requiredIds.length, 'Expected cases must be nonempty and unique');
  const ids = results.map(row => row.id), duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  const missing = requiredIds.filter(id => !ids.includes(id)), unexpected = ids.filter(id => !requiredIds.includes(id));
  return {required: requiredIds.length, executed: results.length, passed: results.filter(row => row.passed === true).length,
    missing, unexpected, duplicates, complete: !missing.length && !unexpected.length && !duplicates.length &&
      results.every(row => row.passed === true)};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assertCliArguments(process.argv.slice(2), {values: ['game', 'variant', 'gameplay', 'input-profile']});
  const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  console.log(JSON.stringify(await runtimeTestTargets({game: arg('game'), variant: arg('variant'), gameplay: arg('gameplay'), inputProfile: arg('input-profile')})));
}
