import {readFileSync} from 'node:fs';
import {posix, resolve} from 'node:path';

export const sourceBuildKinds = Object.freeze(['cmake', 'node', 'managed-import']);

// Keep the release diff and the compiler cache on the same set of files.
// Source audits and local linking run outside the game build.
export function isRuntimeSourcePath(path) {
  return !/(^|\/)(docs|tests)(\/|$)|\.(md|rst)$|\.(test|spec)\.[cm]?[jt]sx?$/i.test(path) &&
    !/^ports\/[^/]+\/audit\/source-contracts\//.test(path) &&
    !/^ports\/[^/]+\/scripts\/(link-runtime\.mjs|run-core-tests\.sh)$/.test(path);
}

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
  for (const field of ['commonInputs', 'workspaceInputs']) {
    const paths = recipe?.[field];
    if (paths != null && (!Array.isArray(paths) || paths.some(input =>
        typeof input !== 'string' ||
        (field === 'workspaceInputs' && !/^(?:launcher\/lib|native\/assets)\/[\w./-]+$/.test(input)) ||
        /[\\:\0]/.test(input) || input.split('/').some(part => !part || part === '.' || part === '..')))) {
      throw new Error(`${key} invalid sourceBuild ${field}`);
    }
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
  const directories = [...new Set(targets.map(target => target.directory))];
  const workspaceInputs = [...new Set(targets.flatMap(({recipe}) => recipe?.workspaceInputs ?? []))];
  // The launcher is present in both the source validation and release checkouts.
  const extraDirectories = [...new Set(workspaceInputs.filter(path => !path.startsWith('launcher/')).map(posix.dirname))];
  return {candidate, emsdk, targets, directories, workspaceInputs, extraDirectories};
}
