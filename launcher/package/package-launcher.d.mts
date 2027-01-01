import type {
  CurrentPackageGeneration,
  InstalledPackageGeneration,
  InstalledPackageResult,
  PackageDescriptor,
  PackageInstallation,
} from "../src/contracts/package-read-models.mjs";
import type { PackageInstallProgress, PackageInstallTotalsListener } from "./package-installer.mjs";
import type {verifyPackageObject} from './package-store.mjs';

export type { PackageInstallProgress } from "./package-installer.mjs";

export interface PublishedPackageFileSelection {
  current?: InstalledPackageGeneration | null;
  addComponents?: readonly string[];
  addFileIds?: readonly string[];
  selectedComponentEntries?: Readonly<Record<string, readonly string[]>>;
}

export interface InstallPublishedPackageOptions extends Omit<PublishedPackageFileSelection, "current"> {
  gameVersion?: "original" | "beauty";
  preferredLanguage?: string;
  catalog: unknown;
  catalogUrl: string;
  preserveLocalSource?: boolean;
  expectedGenerationId?: string | null;
  validatePublication?: (descriptor: PackageDescriptor) => void;
  verifyObject?: typeof verifyPackageObject;
  fetchImpl?: typeof fetch;
  onProgress?: ((progress: PackageInstallProgress) => void) | null;
  onTotals?: PackageInstallTotalsListener;
  signal?: AbortSignal | null;
}

export function canUseExistingInstallationAfterRemoteFailure(options?: {
  hostManifestAvailable?: boolean;
  installedGeneration?: InstalledPackageGeneration | null;
}): boolean;

export function desiredFilesForPublishedPackage(
  descriptor: PackageDescriptor,
  options?: PublishedPackageFileSelection,
): string[];

export function fetchPublishedPackage(game: string, options: {
  catalog: unknown;
  catalogUrl: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal | null;
}): Promise<{entry: unknown; descriptor: PackageDescriptor; descriptorUrl: string} | null>;

export function installedComponentIds(generation: InstalledPackageGeneration | null): string[];
export function publishedLanguageSelection(
  descriptor: PackageDescriptor,
  preferredLanguage?: string,
): Readonly<Record<string, readonly string[]>>;

export function installPublishedPackage(
  game: string,
  options: InstallPublishedPackageOptions,
): Promise<InstalledPackageResult & {
  entry: unknown;
  descriptor: PackageDescriptor;
  descriptorUrl: string;
}>;

export function publishedPackageStatus(game: string, catalog: unknown): Promise<{
  installation: PackageInstallation | null;
  generation: InstalledPackageGeneration | null;
  published: unknown;
  updateAvailable: boolean;
}>;

export function verifyRequiredPackageFiles(generation: InstalledPackageGeneration, signal?: AbortSignal): Promise<boolean>;

export function repairInstalledPackage(installed: CurrentPackageGeneration, options: {
  allowRemoteFile?(id: string, file: import('../src/contracts/package-read-models.mjs').PackageFileDeclaration): boolean;
  getPublication: () => Promise<{catalog: unknown; catalogUrl: string}>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (progress: PackageInstallProgress) => void;
  onTotals?: PackageInstallTotalsListener;
}): Promise<InstalledPackageGeneration>;
