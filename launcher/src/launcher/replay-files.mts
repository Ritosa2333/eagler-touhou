import {PRODUCT_GAMES} from "../contracts/product-catalog.mjs";
type ReplayPolicy = {prefix: string; extensions?: readonly string[]; naming?: string; slotPrefix?: string; slots?: number};
const replayProducts: {replay: ReplayPolicy}[] = Object.values(PRODUCT_GAMES).flatMap(game=>[
  {replay:game.replay},...('multiplayer' in game && 'replay' in game.multiplayer && game.multiplayer.replay ? [{replay:game.multiplayer.replay}] : []),
]);
const defaultReplayExtensions = new Set(['rpy', 'rpyx', ...Object.values(PRODUCT_GAMES).flatMap(game => 'extensions' in game.replay && !('importOnly' in game && game.importOnly) ? [...game.replay.extensions] : [])]);
const replayExtensions = new Set([...defaultReplayExtensions,...replayProducts.flatMap(game=>(game.replay.extensions??[]).filter(extension=>extension!=='dat'))]);
export const replayImportAccept = ['zip', ...defaultReplayExtensions].map(extension => '.' + extension).join(',');
const hsobReplayName = /^Main_replay(\d{2}|ud[0-9a-z]{4})\.dat$/i;
const hsobReplayPrefix = "Main_replay";
export function replayImportAcceptFor(product: string): string {return product === 'thkkdmp' ? '.zip,.thkkdmpr' : product === 'thkkd' ? '.zip,.rpy' : product === 'hsob' ? '.zip,.dat' : replayImportAccept;}
export function isHsobReplayPath(path: string): boolean {return path.startsWith('replay/') && hsobReplayName.test(path.slice(7));}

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
}: {
  maxFileBytes: number;
  maxExpandedBytes: number;
  matchMetadata?: boolean;
  prefix?: string;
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
      if (!matchesArchiveReplay(basename(path), prefix) && !metadata) return false;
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
  | { ok: false; reason: "unsafe-path" | "duplicate-path" | "slots-exhausted" };

function replayExtension(name: string): string | null {
  if (hsobReplayName.test(name)) return '.dat';
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return replayExtensions.has(extension) ? '.' + extension : null;
}

function matchesArchiveReplay(name: string, prefix?: string): boolean {
  const extension = replayExtension(name);
  if(prefix===hsobReplayPrefix)return hsobReplayName.test(name);
  if(extension===null||extension==='.dat')return false;
  if(!prefix)return true;
  const product=replayProducts.find(game=>game.replay.prefix===prefix);
  const extensions:readonly string[]=product?.replay.extensions??['rpy','rpyx'];
  return extensions.includes(extension.slice(1));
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
  const product=Object.values(PRODUCT_GAMES).find(game=>game.replay.prefix===prefix);
  if (product && 'slotPrefix' in product.replay) {
    if(prefix==='th128'&&/^th128_ud[0-9a-z_-]{4}\.rpy$/i.test(name))return true;
    const slot = new RegExp(`^${escapeRegExp(product.replay.slotPrefix)}([0-9]{2})\\.rpy$`, 'i').exec(name);
    return slot !== null && Number(slot[1]) < product.replay.slots;
  }
  if(product && 'naming' in product.replay && product.replay.naming==='filename') {
    const extension = replayExtension(name);
    const extensions: readonly string[] = product.replay.extensions ?? [];
    return extension !== null && extensions.includes(extension.slice(1)) && /^[a-zA-Z0-9_(). -]+$/.test(name) && !name.includes('..') && name.length <= 200;
  }
  const extensions = product && 'extensions' in product.replay
    ? [...product.replay.extensions]
    : ['rpy', 'rpyx'];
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
  const product=replayProducts.find(game=>game.replay.prefix===prefix);
  const extensions=product?.replay.extensions??['rpy','rpyx'];
  if(!extensions.includes(extension.slice(1)))return null;
  const sanitized = sanitizeReplayImportName(sourceName);
  if (isValidReplayName(prefix, sanitized)) {
    const name = prefix === hsobReplayPrefix
      ? `${prefix}${hsobReplayName.exec(sanitized)![1].toLowerCase()}.dat`
      : sanitized;
    const target = `${directory}/${name}`;
    if (isReplayTargetAvailable(existingPaths, target, sharedExtensionSlot)) return name;
  }

  const occupied = normalizedPathSet(existingPaths, sharedExtensionSlot);
  if (product?.replay.slotPrefix) {
    for (let index = 0; index < (product.replay.slots??0); index++) {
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
  if(typeof name!=="string")return false;
  if(name.toLowerCase().endsWith('.zip'))return true;
  if(product==='hsob')return hsobReplayName.test(name);
  const extension=replayExtension(name);
  return extension!==null&&!hsobReplayName.test(name)&&(product==='thkkdmp'?extension==='.thkkdmpr':product==='thkkd'?extension==='.rpy':!product||defaultReplayExtensions.has(extension.slice(1)));
}

export function planReplayArchiveImport(
  prefix: string,
  archivePaths: Iterable<string>,
  existingPaths: Iterable<string>,
  sharedExtensionSlot = false,
  directoryForSource: (source: string) => string = () => "replay",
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
  const replaySources = filePaths
    .filter(path => matchesArchiveReplay(basename(path), prefix))
    .sort((a, b) => a.localeCompare(b));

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
