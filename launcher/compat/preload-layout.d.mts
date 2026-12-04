export const legacySlots: Readonly<Record<string, readonly (readonly [string, number])[]>>;
export function legacyPreloadGameData(game: string, data: {bytes?: unknown; layout?: unknown} | null | undefined): boolean;
export function isLegacyPreloadPackage(generation: unknown): boolean;
export function legacyPreloadPath(game: string, path: unknown): boolean;
