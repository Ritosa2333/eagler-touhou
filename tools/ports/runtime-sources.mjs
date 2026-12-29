import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

export const sourceBuildKinds = Object.freeze(['cmake', 'node', 'managed-import']);

export function readRuntimeSources(root = resolve(import.meta.dirname, '../..')) {
  const read = file => JSON.parse(readFileSync(resolve(root, 'tools/ports', file), 'utf8'));
  return {layout: read('workspace.json'), builds: read('runtime-builds.json')};
}

export function runtimeSource(game, variant, entry, repositories) {
  const definition = entry?.variants?.[variant];
  const key = game + '/' + variant;
  if (!definition) throw new Error('unknown Runtime build: ' + key);

  const normal = entry.workspaceRepository;
  const useNormal = variant === 'normal' || definition.sameSourceAs === 'normal';
  const owner = useNormal ? normal : definition.workspaceRepository;
  if (typeof owner !== 'string' || !Object.hasOwn(repositories, owner) || !repositories[owner]) {
    throw new Error(key + ': missing source owner');
  }
  if (definition.sameSourceAs !== undefined && (variant === 'normal' || definition.sameSourceAs !== 'normal')) {
    throw new Error(key + ': invalid sameSourceAs');
  }
  if (useNormal ? definition.workspaceRepository !== undefined : repositories[owner] === repositories[normal]) {
    throw new Error(key + ': declare a separate repository or sameSourceAs normal');
  }
  if (definition.baseRuntime !== undefined && (definition.baseRuntime !== 'normal' || useNormal)) {
    throw new Error(key + ': invalid base Runtime');
  }
  const recipe = entry.sourceBuild || definition.sourceBuild ? {...entry.sourceBuild, ...definition.sourceBuild} : null;
  if ((!recipe && entry.builder === 'cmake') || (recipe && !sourceBuildKinds.includes(recipe.kind))) {
    throw new Error(key + ': missing or unknown source build');
  }
  return {game, variant, owner, directory: repositories[owner], recipe, definition};
}

// Web can share a recipe while native multiplayer still has its own source.
export function sourceOwners(game, variant, {builds, layout}) {
  const {owner} = runtimeSource(game, variant, builds.games[game], layout.repositories);
  const native = game + 'mp';
  return variant === 'multiplayer' && owner !== native && layout.repositories[native] ? [owner, native] : [owner];
}

export function gameSources(game, {builds, layout}) {
  const entry = builds.games[game];
  if (!entry) throw new Error('Unknown game: ' + game);
  const variants = entry.variants.multiplayer ? ['normal', 'multiplayer'] : ['normal'];
  return variants.map(variant => runtimeSource(game, variant, entry, layout.repositories));
}

export function candidateInputs(game, sources) {
  const targets = gameSources(game, sources);
  for (const {directory} of targets) {
    if (!/^ports\/[a-z0-9][a-z0-9_-]*$/i.test(directory)) throw new Error(game + ': invalid candidate source ' + directory);
  }
  const {candidate, emsdk = '6.0.9'} = sources.builds.games[game];
  return {candidate, emsdk, targets, directories: [...new Set(targets.map(target => target.directory))]};
}
