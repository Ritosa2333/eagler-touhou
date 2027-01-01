import {gameIdForProduct, isMultiplayerProductId, isProductId, PRODUCT_GAMES, type GameId, type ProductId} from "../contracts/product-catalog.mjs";
const games = Object.values(PRODUCT_GAMES);
const byPrefix = new Map<string, typeof games[number]>(games.map(game => [game.replay.prefix, game]));
const defaultExtensions = ['rpy', 'rpyx'];
const replayExtensions = new Set([...defaultExtensions, ...games.flatMap(game => 'extensions' in game.replay && !('importOnly' in game && game.importOnly) ? [...game.replay.extensions] : [])]);
export const replayImportAccept = ['zip', ...replayExtensions].map(extension => '.' + extension).join(',');
const hsobReplayName = /^Main_replay(\d{2}|ud[0-9a-z]{4})\.dat$/i;
const hsobReplayPrefix = "Main_replay";
function productPrefix(product?: string) {
  return product && isProductId(product) ? PRODUCT_GAMES[gameIdForProduct(product)].replay.prefix : undefined;
}
function extensionsFor(prefix: string, product?: string): readonly string[] {
  if (product && isProductId(product)) {
    const {replay} = PRODUCT_GAMES[gameIdForProduct(product)];
    if ('webMultiplayerExtensions' in replay && isMultiplayerProductId(product)) return replay.webMultiplayerExtensions;
    if ('webExtensions' in replay) return replay.webExtensions;
  }
  // A multiplayer prefix can own different names while using the game's file formats.
  const policy = byPrefix.get(productPrefix(prefix) ?? prefix)?.replay;
  return policy && 'extensions' in policy ? policy.extensions : defaultExtensions;
}
export function replayImportAcceptFor(product: string): string {
  const prefix = productPrefix(product);
  return prefix ? ['zip', ...extensionsFor(prefix, product)].map(extension => '.' + extension).join(',') : replayImportAccept;
}
export function isHsobReplayPath(path: string): boolean {return path.startsWith('replay/') && hsobReplayName.test(path.slice(7));}

export function supportsReplayViewer(product: ProductId): boolean {
  const {replay} = PRODUCT_GAMES[gameIdForProduct(product)];
  return !('webViewer' in replay) || replay.webViewer.includes(isMultiplayerProductId(product) ? 'multiplayer' : 'normal');
}

// Route imports before any ZIP entry is written. Each runtime validates its full native format.
export function matchesReplayFormat(game: GameId, bytes: Uint8Array): boolean {
  if (game === "hsob") return bytes.length > 10 && new TextDecoder().decode(bytes.subarray(0, 6)) === "REPLAY";
  if (game !== "th02" && game !== "th075") return true;
  const soew = new TextDecoder().decode(bytes.subarray(0, 8)) === "SOEWRPLY";
  if (game === "th02") return soew && bytes.length >= 36 && bytes[8] >= 1 && bytes[8] <= 5 && bytes[9] === 0;
  // TH075 stores an eight-byte player name, then month/day in place of SoEW's little-endian version.
  return !soew || (bytes.length >= 90 && bytes[8] >= 1 && bytes[8] <= 12 &&
    bytes[9] >= 1 && bytes[9] <= 31 && bytes[14] >= 1 && bytes[14] <= 8);
}

export interface ReplayMutationQueue {
  run<T>(operation: () => Promise<T>): Promise<T>;
  idle(): Promise<void>;
}

export type ReplayArchiveScanFailure = "unsafe-path" | "duplicate-path" | "file-too-large" | "archive-too-large";

export class ReplayArchiveScanError extends Error {
  readonly reason: ReplayArchiveScanFailure;
  constructor(reason: ReplayArchiveScanFailure) {
    super(reason);
    this.name = "ReplayArchiveScanError";
    this.reason = reason;
  }
}

export interface ReplayArchiveFileInfo {
  name: string;
  originalSize: number;
}

export function createReplayArchiveExtractionGuard({
  maxFileBytes,
  maxExpandedBytes,
  matchMetadata = false,
  prefix,
  product,
}: {
  maxFileBytes: number;
  maxExpandedBytes: number;
  matchMetadata?: boolean;
  prefix?: string;
  product?: ProductId;
}) {
  const paths: string[] = [];
  const pathSet = new Set<string>();
  let expandedBytes = 0;
  return {
    paths,
    filter(info: ReplayArchiveFileInfo): boolean {
      const path = String(info?.name || "");
      if (path.endsWith("/")) return false;
      if (!isSafeReplayArchivePath(path)) throw new ReplayArchiveScanError("unsafe-path");
      const lowerPath = path.toLowerCase();
      if (pathSet.has(lowerPath)) throw new ReplayArchiveScanError("duplicate-path");
      pathSet.add(lowerPath);
      paths.push(path);
      const metadata = matchMetadata && /\/th9_(?:\d{2}|ud[a-z0-9]{4})\.json$/i.test('/' + path);
      if (!metadata && replayFileKind(basename(path), prefix, product) !== 'replay') return false;
      const size = Number(info?.originalSize);
      if (!Number.isSafeInteger(size) || size < 0 || size > (metadata ? 16384 : maxFileBytes)) {
        throw new ReplayArchiveScanError("file-too-large");
      }
      expandedBytes += size;
      if (expandedBytes > maxExpandedBytes) throw new ReplayArchiveScanError("archive-too-large");
      return true;
    },
  };
}

export function createReplayMutationQueue(): ReplayMutationQueue {
  let tail: Promise<void> = Promise.resolve();
  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      const run = tail.then(operation, operation);
      tail = run.then(() => undefined, () => undefined);
      return run;
    },
    idle() { return tail; },
  };
}

export interface ReplayArchiveImportEntry {
  sourcePath: string;
  targetPath: string;
  kind: "replay";
}

export type ReplayArchiveImportPlan =
  | { ok: true; entries: ReplayArchiveImportEntry[] }
  | { ok: false; reason: "unsafe-path" | "duplicate-path" | "slots-exhausted" | "unsupported-format" };

function replayExtension(name: string): string | null {
  if (hsobReplayName.test(name)) return '.dat';
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  const extension = name.slice(dot + 1).toLowerCase();
  return replayExtensions.has(extension) ? '.' + extension : null;
}

function replayFileKind(name: string, prefix?: string, product?: string) {
  if (prefix === hsobReplayPrefix) return hsobReplayName.test(name) ? 'replay' : 'other';
  const extension = replayExtension(name);
  if (!extension || extension === '.dat') return 'other';
  return prefix && !extensionsFor(prefix, product).includes(extension.slice(1)) ? 'unsupported' : 'replay';
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function replayStoragePathKey(path: string, sharedExtensionSlot = false): string {
  const lower = path.toLowerCase();
  return sharedExtensionSlot ? lower.replace(/\.rpyx$/, '.rpy') : lower;
}

function normalizedPathSet(paths: Iterable<string>, sharedExtensionSlot = false): Set<string> {
  return new Set([...paths].map(path => replayStoragePathKey(String(path), sharedExtensionSlot)));
}

export function isSafeReplayArchivePath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 240 &&
    !value.includes("\\") && !value.startsWith("/") &&
    !value.split("/").some(part => !part || part === "." || part === "..");
}

export function isReplayFilePath(path: unknown): path is string {
  return typeof path === "string" && isSafeReplayArchivePath(path) && (isHsobReplayPath(path) || /^replay\/(?:[^/]+\/)?[^/]+$/i.test(path) && replayExtension(basename(path)) !== null && !hsobReplayName.test(basename(path))); 
}

export function selectReplayExportPaths(paths: Iterable<string>): string[] {
  return [...paths].map(String).filter(isReplayFilePath).sort((a, b) => a.localeCompare(b));
}

export function isValidReplayName(prefix: string, name: unknown): name is string {
  if (typeof name !== "string" || !prefix) return false;
  if (prefix === hsobReplayPrefix) return hsobReplayName.test(name);
  const product = byPrefix.get(prefix);
  if (product && 'slotPrefix' in product.replay) {
    if(prefix==='th128'&&/^th128_ud[0-9a-z_-]{4}\.rpy$/i.test(name))return true;
    const slot = new RegExp(`^${escapeRegExp(product.replay.slotPrefix)}([0-9]{2})\\.rpy$`, 'i').exec(name);
    return slot !== null && Number(slot[1]) < product.replay.slots;
  }
  if(product && 'naming' in product.replay && product.replay.naming==='filename') {
    const extension = replayExtension(name);
    const extensions = extensionsFor(prefix);
    return extension !== null && extensions.includes(extension.slice(1)) && /^[a-zA-Z0-9_(). -]+$/.test(name) && !name.includes('..') && name.length <= 200;
  }
  const extensions = extensionsFor(prefix);
  return new RegExp(`^${escapeRegExp(prefix)}_(?:\\d{2}|ud[0-9a-f]{4})\\.(?:${extensions.map(escapeRegExp).join('|')})$`, "i").test(name);
}

export function sanitizeReplayImportName(name: string): string {
  return String(name).replace(/[^\w.()-]/g, "_");
}

export function isReplayTargetAvailable(existingPaths: Iterable<string>, targetPath: string, sharedExtensionSlot = false): boolean {
  if (!isReplayFilePath(targetPath)) return false;
  const occupied = normalizedPathSet(existingPaths, sharedExtensionSlot);
  return !occupied.has(replayStoragePathKey(targetPath, sharedExtensionSlot));
}

export function allocateReplayName(
  prefix: string,
  existingPaths: Iterable<string>,
  sourceName: string,
  sharedExtensionSlot = false,
  directory = "replay",
): string | null {
  const extension = replayExtension(sourceName);
  if (!extension) return null;
  const product = byPrefix.get(prefix);
  if (!extensionsFor(prefix).includes(extension.slice(1))) return null;
  const sanitized = sanitizeReplayImportName(sourceName.slice(0, -extension.length)) + extension;
  if (isValidReplayName(prefix, sanitized)) {
    const name = prefix === hsobReplayPrefix
      ? `${prefix}${hsobReplayName.exec(sanitized)![1].toLowerCase()}.dat`
      : sanitized;
    const target = `${directory}/${name}`;
    if (isReplayTargetAvailable(existingPaths, target, sharedExtensionSlot)) return name;
  }

  const occupied = normalizedPathSet(existingPaths, sharedExtensionSlot);
  if (product && 'slotPrefix' in product.replay) {
    for (let index = 0; index < product.replay.slots; index++) {
      const name = `${product.replay.slotPrefix}${String(index).padStart(2, '0')}.rpy`;
      if (!occupied.has(replayStoragePathKey(`${directory}/${name}`, sharedExtensionSlot))) return name;
    }
    if(prefix!=='th128')return null;
  }
  for (let index = 0; index <= 0xffff; index++) {
    const separator = prefix === hsobReplayPrefix ? "" : "_";
    const name = `${prefix}${separator}ud${index.toString(16).padStart(4, "0")}${extension}`;
    const target = `${directory}/${name}`;
    if (!occupied.has(replayStoragePathKey(target, sharedExtensionSlot))) return name;
  }
  return null;
}

export function isReplayImportFileName(name: unknown, product?: string): name is string {
  return typeof name === "string" && (name.toLowerCase().endsWith('.zip') || replayFileKind(name, productPrefix(product), product) === 'replay');
}

export function planReplayArchiveImport(
  prefix: string,
  archivePaths: Iterable<string>,
  existingPaths: Iterable<string>,
  sharedExtensionSlot = false,
  directoryForSource: (source: string) => string = () => "replay",
  product?: ProductId,
): ReplayArchiveImportPlan {
  const filePaths = [...archivePaths].map(String).filter(path => !path.endsWith("/"));
  if (filePaths.some(path => !isSafeReplayArchivePath(path))) return { ok: false, reason: "unsafe-path" };

  const archiveByLower = new Map<string, string>();
  for (const path of filePaths) {
    const lower = path.toLowerCase();
    if (archiveByLower.has(lower)) return { ok: false, reason: "duplicate-path" };
    archiveByLower.set(lower, path);
  }

  const occupied = [...existingPaths].map(String);
  const entries: ReplayArchiveImportEntry[] = [];
  const replaySources: string[] = [];
  for (const path of filePaths) {
    const kind = replayFileKind(basename(path), prefix, product);
    if (kind === 'unsupported') return {ok:false, reason:'unsupported-format'};
    if (kind === 'replay') replaySources.push(path);
  }
  replaySources.sort((a, b) => a.localeCompare(b));

  for (const sourcePath of replaySources) {
    const directory = directoryForSource(sourcePath);
    if (!isReplayFilePath(`${directory}/th9_ud0000.rpy`)) return {ok: false, reason: "unsafe-path"};
    const name = allocateReplayName(prefix, occupied, basename(sourcePath), sharedExtensionSlot, directory);
    if (!name) return { ok: false, reason: "slots-exhausted" };
    const targetPath = `${directory}/${name}`;
    entries.push({ sourcePath, targetPath, kind: "replay" });
    occupied.push(targetPath);
  }

  return { ok: true, entries };
}
