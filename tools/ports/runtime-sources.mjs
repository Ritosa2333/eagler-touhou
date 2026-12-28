export const sourceBuildKinds = Object.freeze(['cmake', 'node', 'managed-import']);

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
  const recipe = entry.sourceBuild || definition.sourceBuild ? {...entry.sourceBuild, ...definition.sourceBuild} : null;
  if ((!recipe && entry.builder === 'cmake') || (recipe && !sourceBuildKinds.includes(recipe.kind))) {
    throw new Error(key + ': missing or unknown source build');
  }
  return {game, variant, owner, directory: repositories[owner], recipe, definition};
}
