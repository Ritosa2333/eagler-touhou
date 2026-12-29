import {legacySlots} from './legacy-preload-slots.mjs';
export {legacySlots};

const legacyLayouts: Readonly<Record<string,string>> = {
  th06:'sha256-76aa8caba0fe81153fb27d4f46ab2bbb37288526fc3507b98702687c949d6e00',
  th07:'sha256-4b437bfce0ee44c23ab95d7ede7a00cfefdf980df10a006c6e2ab9875c183433',
};

export const legacyPreloadPath = (game: string, path: unknown): boolean => !!legacySlots[game] && path === `${game}.data`;

export function legacyPreloadGameData(game: string, data: {bytes?: unknown; layout?: unknown} | null | undefined): boolean {
  const slots = legacySlots[game];
  return !!slots && data?.bytes === slots.reduce((sum,[,bytes])=>sum+bytes,0) &&
    (data.layout===undefined || data.layout===legacyLayouts[game]);
}

export function isLegacyPreloadPackage(generation: unknown): boolean {
  const descriptor = (generation as {descriptor?: {game?:string; runtimeRequirement?: {dataFile?:string;dataLayout?:string};
    files?:Record<string,{target?:string}>}} | null | undefined)?.descriptor;
  const id = descriptor?.runtimeRequirement?.dataFile, primary = descriptor?.files?.[id ?? ''];
  return !!legacySlots[descriptor?.game ?? ''] && typeof primary?.target === 'string' && /\.data$/i.test(primary.target) &&
    descriptor?.runtimeRequirement?.dataLayout===legacyLayouts[descriptor?.game ?? ''];
}
