export const RESOURCE_MODE_HOSTED = "hosted";
export const RESOURCE_MODE_EXTERNAL = "external";
export const RESOURCE_MODE_IMPORT = "import";

export type ResourceMode = typeof RESOURCE_MODE_HOSTED | typeof RESOURCE_MODE_EXTERNAL | typeof RESOURCE_MODE_IMPORT;

/** Original game archives and soundtrack share the same distribution policy. */
export function originalResourcesRequireImport(host: {shared: {resourceMode: ResourceMode; gameDataImportOnly?: boolean};
  games?: Partial<Record<string, {gameDataImportOnly?: boolean}>>} | null | undefined, game: string): boolean {
  return host?.shared.resourceMode === RESOURCE_MODE_IMPORT ||
    (host?.games?.[game]?.gameDataImportOnly ?? host?.shared.gameDataImportOnly) === true;
}

export function originalResourceFileIds(descriptor: Parameters<typeof gameDataFileIds>[0]): string[] {
  const ids = new Set(gameDataFileIds(descriptor));
  for (const component of Object.values(descriptor.components)) if (['music', 'ogg', 'midi', 'wav'].includes(component.type)) {
    for (const id of component.files ?? []) ids.add(id);
    for (const entry of component.entries ?? []) ids.add(entry.file);
  }
  return [...ids];
}

/** DATA and split PC-98 disk payloads must both be absent on a DATA-import site. */
export function gameDataFileIds(descriptor: {runtimeRequirement?: {dataFile: string;dataFiles?:string[];th075Resources?:number}; components: Record<string,{type:string;files?:string[];entries?:{file:string}[]}>}): string[] {
  const ids = new Set(descriptor.runtimeRequirement?.dataFiles ?? (descriptor.runtimeRequirement ? [descriptor.runtimeRequirement.dataFile] : []));
  if (descriptor.runtimeRequirement?.th075Resources === 1) for(const id of descriptor.components.resources?.files || []) ids.add(id);
  for (const component of Object.values(descriptor.components)) if (component.type.startsWith('pc98-')) {
    for (const id of component.files ?? []) ids.add(id);
    for (const entry of component.entries ?? []) ids.add(entry.file);
  }
  return [...ids];
}

export function normalizeResourceMode(value: unknown = RESOURCE_MODE_HOSTED): ResourceMode | null {
  if (value === RESOURCE_MODE_HOSTED) return RESOURCE_MODE_HOSTED;
  if (value === RESOURCE_MODE_EXTERNAL) return RESOURCE_MODE_EXTERNAL;
  if (value === RESOURCE_MODE_IMPORT) return RESOURCE_MODE_IMPORT;
  return null;
}
