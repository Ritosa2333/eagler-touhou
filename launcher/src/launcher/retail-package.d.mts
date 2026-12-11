import type {GameId} from '../contracts/product-catalog.mts';
import type {PackageDescriptor} from '../contracts/package-read-models.mts';
import type {SiteGameData} from '../contracts/site-manifest.mts';

export type RetailInput = Blob & {name: string; webkitRelativePath?: string; archivePath?: string};
export type RetailTrack = {name: string; completed: number; total: number};
export type RetailPackage = {descriptor: PackageDescriptor; payloads: Map<string, Blob>};

export function supportsRetailImport(game: GameId): boolean;
export function retailFontTargets(game: GameId): {fontTargets: string[]; optionalFontTargets: string[]};
export function retailRequiredFiles(game: GameId): readonly string[];
export function retailSupplementalTargets(game: GameId): readonly string[];
export function retailArchiveLimits(game: GameId): Record<string, number>;
export function createRetailPackage(options: {
  reuseResource?(path:string,rawSha256:string,rawBytes:number):Promise<Blob | null>;
  game: GameId;
  expected?: Pick<SiteGameData, 'bytes' | 'layout'>;
  inputs: readonly RetailInput[];
  fontTargets?: readonly string[];
  languageAtLaunch?: boolean;
  loadTh128Language?(dataHash: string): Promise<{id: string; title?: string; blob: Blob} | null>;
  optionalFontTargets?: readonly string[];
  loadResource?(target: string): Promise<Blob | null>;
  encodeOgg(input: Blob, options: {pcm: boolean; signal?: AbortSignal}): Promise<Blob>;
  compressResource?(input: Blob, signal?: AbortSignal): Promise<{blob: Blob; sha256: string}>;
  onDataProgress?(progress: {completed: number; total: number}): void;
  onTrack?(track: RetailTrack): void;
  onPackage?(value: RetailPackage, track: RetailTrack): Promise<void>;
  signal?: AbortSignal;
}): Promise<RetailPackage>;

export function replaceTh128RetailLanguage(current: PackageDescriptor, edition: {id: string; title?: string; blob: Blob}): Promise<PackageDescriptor>;
