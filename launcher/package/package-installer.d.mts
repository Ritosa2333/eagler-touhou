import type {
  InstalledPackageResult,
  PackageDescriptor,
  PackageFileDeclaration,
  CurrentPackageGeneration,
} from "../src/contracts/package-read-models.mjs";
import type { ParsedPackageZip } from "./package-zip.mjs";
import type {verifyPackageObject} from './package-store.mjs';

export interface PackageInstallProgress {
  completed: number;
  total: number;
  fileId: string;
  found: boolean;
}

export interface PackageInstallTotals {
  completed: number;
  total: number;
  completedBytes: number;
  totalBytes: number | null;
}

export type PackageInstallTotalsListener = (totals: PackageInstallTotals) => void;
export type ReadCachedPackageFile = (descriptor: PackageDescriptor, fileId: string) => Promise<ArrayBuffer | null>;

export function installPackageFromAcquisition(options: {
  descriptor: PackageDescriptor;
  desiredFileIds: readonly string[];
  source: "local" | "remote";
  acquire(fileId: string, declaration: PackageFileDeclaration): Promise<ArrayBuffer | ArrayBufferView | Blob | null>;
  reuseCurrent?: boolean;
  verifyObject?: typeof verifyPackageObject;
  expectedGenerationId?: string | null;
  signal?: AbortSignal | null;
  onProgress?: ((progress: PackageInstallProgress) => void) | null;
  onTotals?: PackageInstallTotalsListener;
}): Promise<InstalledPackageResult>;

export function installParsedPackageZip(
  parsed: ParsedPackageZip,
  options?: { onProgress?: ((progress: PackageInstallProgress) => void) | null },
): Promise<InstalledPackageResult>;

export function installPackageFromRemote(descriptor: PackageDescriptor, options: {
  descriptorUrl: string;
  readCachedFile?: ReadCachedPackageFile;
  verifyObject?: typeof verifyPackageObject;
  expectedGenerationId?: string | null;
  desiredFileIds?: readonly string[] | ((current: CurrentPackageGeneration) => readonly string[]);
  source?: "local" | "remote" | ((current: CurrentPackageGeneration) => "local" | "remote");
  fetchImpl?: typeof fetch;
  onProgress?: ((progress: PackageInstallProgress) => void) | null;
  onTotals?: PackageInstallTotalsListener;
  signal?: AbortSignal | null;
}): Promise<InstalledPackageResult>;

export function fetchPackageFile(declaration: PackageFileDeclaration, descriptorUrl: string, options: {
  fetchImpl: typeof fetch;
  signal?: AbortSignal | null;
}): Promise<Blob | ArrayBuffer | null>;
