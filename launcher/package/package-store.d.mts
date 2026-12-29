import type {
  CurrentPackageGeneration,
  StoredPackageObject,
  InstalledPackageGeneration,
} from "../src/contracts/package-read-models.mjs";

export type { StoredPackageObject } from "../src/contracts/package-read-models.mjs";
export function putPackageObjects(values: Iterable<Blob | ArrayBuffer | ArrayBufferView>, options?: {indexedDBFactory?: IDBFactory}): Promise<string[]>;
export function putPackageResourceObjects(game: string, generationId: string, values: Iterable<{fileId: string; value: Blob | ArrayBuffer | ArrayBufferView}>, options?: {indexedDBFactory?: IDBFactory}): Promise<Map<string,string>>;
export function readPackageObjects(objectIds: string[], options?: {indexedDBFactory?: IDBFactory}): Promise<Map<string,StoredPackageObject>>;

export function readPackageObject(
  objectId: string,
  options?: { indexedDBFactory?: IDBFactory },
): Promise<StoredPackageObject | null>;

export function packageObjectMatches(object: StoredPackageObject | null, bytes: number | null, sha256: string | null): Promise<boolean>;
export function verifyPackageObject(objectId: string, bytes: number | null, sha256: string | null): Promise<boolean>;
export function reuseVerifiedPackageObjects(generation: InstalledPackageGeneration): {
  remember(generation: InstalledPackageGeneration): void;
  verify: typeof verifyPackageObject;
};

export function readVerifiedPackageObjectBySha256(
  sha256: string,
  bytes: number,
  options?: { indexedDBFactory?: IDBFactory },
): Promise<(StoredPackageObject & { objectId: string }) | null>;

export function attestPackageObjectSha256(
  objectId: string,
  sha256: string,
  bytes: number,
  options?: { indexedDBFactory?: IDBFactory },
): Promise<string>;

export function readPackageObjectKeys(
  objectIds: string[],
  options?: { indexedDBFactory?: IDBFactory },
): Promise<Set<string>>;

export function readCurrentPackageGeneration(
  game: string,
  options?: { indexedDBFactory?: IDBFactory; gameVersion?: "original" | "beauty" },
): Promise<CurrentPackageGeneration>;

export function uninstallPackage(game:string,options?:{gameVersion?:'original'|'beauty';expectedGenerationId?:string;indexedDBFactory?:IDBFactory}):Promise<void>;
export function garbageCollectPackageStore(options?: {
  indexedDBFactory?: IDBFactory;
  now?: number;
  leaseStaleMs?: number;
}): Promise<{ generationsDeleted: number; objectsDeleted: number }>;

export function readPackageLeaseIds(
  game: string, options?: { indexedDBFactory?: IDBFactory; now?: number },
): Promise<string[]>;

export function retainPackageGeneration(
  game: string, generationId: string,
  options: { leaseId: string; now?: number; indexedDBFactory?: IDBFactory },
): Promise<string>;

export function releasePackageGeneration(
  leaseId: string, options?: { indexedDBFactory?: IDBFactory },
): Promise<void>;
