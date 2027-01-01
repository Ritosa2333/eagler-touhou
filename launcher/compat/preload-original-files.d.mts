import type {InstalledPackageGeneration, PackageDescriptor} from '../src/contracts/package-read-models.mjs';

export {legacyPreloadGameData, isLegacyPreloadPackage} from '../src/contracts/legacy-preload.mjs';
export function readPreloadOriginalFiles(game: string, blob: Blob, overrides?: Map<string, Blob>): Promise<Map<string, Blob>>;
export function preloadOutputLayout(descriptor: PackageDescriptor): string | null;
export function splitPreloadPackage(generation: InstalledPackageGeneration, options: {
  read(id: string): Promise<Blob>;
  signal?: AbortSignal | null;
}): Promise<{descriptor: PackageDescriptor; payloads: Map<string, Blob>} | null>;
