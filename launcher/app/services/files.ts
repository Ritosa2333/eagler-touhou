import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, type ProductId} from '../../src/contracts/product-catalog.mts';
import * as replay from '../../src/launcher/replay-files.mts';
import {replayFilePolicy} from '../../src/launcher/replay-storage-policy.mts';
import {parseTh09ReplayMatch, th09ReplayImportDirectory, type Th09ReplayMatch} from '../../src/launcher/th09-replay-match.mts';
import type {RuntimeResponseMessage} from '../../src/contracts/runtime-protocol.mts';
import {RuntimeSessionSupersededError, type RuntimeService, type RuntimeFileSession} from './runtime';
import type {SettingsDecision, SettingsFileAction} from '../components/settings/types';
import type {LocalManagedFile} from './local-save-storage';

export type ImportFileKind = 'save' | 'replay' | 'hint';
export interface ImportContext {
  /** Reject acquisition of a gameplay/startup Runtime owned by a newer accepted intent. */
  assertRuntimeOwnership(): void;
  /** Optional host presentation owner, captured before Replay queueing. */
  ownsPresentation?: () => boolean;
  complete(): void;
}
export interface FileActionsOptions {
  onSaveChanged?(product: ProductId): void;
  readLocalFiles?(product:ProductId,path?:string):Promise<LocalManagedFile[]>;
  runtime: RuntimeService;
  prepareFiles(product: ProductId, options?: {retireRunning?: boolean; ownsPresentation?: () => boolean}): Promise<void>;
  /** Release only a temporary file Runtime, after its exclusive operation ends. */
  releasePrepared(product: ProductId): Promise<void>;
  translate(key: string, params?: Record<string, string | number>): string;
  confirm(decision: SettingsDecision): Promise<boolean>;
  pickFile(accept: string): Promise<File | null>;
  pickFiles?(accept: string): Promise<readonly File[]>;
  download(name: string, bytes: ArrayBuffer, mime: string): void;
  feedback: {toast(message: string): void; status(message: string): void; playerStatus(message: string): void};
  replayManager: {open(product: ProductId): Promise<void>; refresh(): Promise<void>; isOpen(): boolean; close(): void};
  /** Same queue used by the Replay manager's rename/delete actions. */
  replayMutations: replay.ReplayMutationQueue;
  /** Capture ownership, presentation and completion together before queueing.
   * Assertions guard native acquisition; presentation is passed through preparation
   * without cancelling file work. complete() runs only after successful import
   * retirement and the following Replay-manager update. */
  captureImportContext(product: ProductId): ImportContext;
}
const maxImportBytes = 128 * 1024 * 1024;
const maxStoredFileBytes = 64 * 1024 * 1024;
const maxHsobFileBytes = 16 * 1024 * 1024;
const maxReplayArchiveExpandedBytes = 128 * 1024 * 1024;
const maxCheckpointBytes = 100 * 1024 * 1024 + 96;
const maxSaveArchiveExpandedBytes = 256 * 1024 * 1024;
const isCheckpointPath = (path: string): boolean => /^autosave\/save[0-3]_[0-4]\.dat$/.test(path);
const isHsobSavePath = (path: string): boolean => path === 'config.dat' || /^Package_common_[A-Za-z0-9_-]+\.dat$/.test(path);
const isThkkdSavePath = (path: string): boolean => [PRODUCT_GAMES.thkkd.storage.scoreFile,...PRODUCT_GAMES.thkkd.storage.configFiles].some(name=>name===path.toLowerCase());
const supportsSaveArchive = (game: string): boolean => game === 'th15' || game === 'hsob' || game === 'thkkd';
function scoreReadOnly(product: ProductId): boolean {
  const storage = PRODUCT_GAMES[gameIdForProduct(product)].storage;
  return 'scoreReadOnly' in storage && storage.scoreReadOnly;
}
function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && !Array.isArray(error) && 'message' in error && typeof error.message === 'string') return error.message;
  return String(error ?? '');
}
function copyBuffer(bytes: Uint8Array): ArrayBuffer {const copy = new Uint8Array(bytes.length); copy.set(bytes); return copy.buffer;}

/** Original main file flows. Native Runtime remains the only IDBFS writer. */
export function createFileActions(options: FileActionsOptions) {
  const {runtime, translate: t, feedback} = options;
  function bytes(response: RuntimeResponseMessage): number[] {
    if (!Array.isArray(response.bytes) || !response.bytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new Error(t('runtime.invalidFileContent'));
    return response.bytes as number[];
  }
  function listing(response: RuntimeResponseMessage): {path: string; size: number; replayMatch?: Th09ReplayMatch}[] {
    if (!Array.isArray(response.files)) throw new Error(t('runtime.invalidFileList'));
    return response.files.map(value => {
      if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' || !value.path) throw new Error(t('runtime.invalidFileEntry'));
      const match = 'replayMatch' in value ? parseTh09ReplayMatch(value.replayMatch) : null;
      return {path: value.path, size: Math.max(0, Number('size' in value ? value.size : 0) || 0), ...(match ? {replayMatch: match} : {})};
    });
  }
  function hints(product: ProductId): readonly string[] {
    const storage = PRODUCT_GAMES[gameIdForProduct(product)].storage;
    return 'hintFiles' in storage ? storage.hintFiles : [];
  }
  function prefix(product: ProductId): string {
    const value = replayFilePolicy(product).prefix;
    if (!value) throw new Error(t('replay.unsupported'));
    return value;
  }
  function sessionOptions(product: ProductId) {
    return {runtimeVariant: isMultiplayerProductId(product) ? 'multiplayer' as const : 'normal' as const};
  }
  const saveExtension = (product: ProductId) => '.' + PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile.split('.').at(-1)!.toLowerCase();
  const saveAccept = (product: ProductId) => saveExtension(product) + (gameIdForProduct(product)==='thkkd'?',.txt':'') + (supportsSaveArchive(gameIdForProduct(product)) ? ',.zip' : '');
  async function exportFiles(kind: 'save' | 'replay', product: ProductId): Promise<void> {
    const game = gameIdForProduct(product);
    const label = t(kind === 'save' ? 'file.kind.save' : 'file.kind.replay');
    const wasReady = runtime.getSnapshot().ready;
    feedback.toast(t('file.exportPreparing', {kind: label}));
    try {
      await options.prepareFiles(product);
      feedback.playerStatus(t('file.exporting', {kind: label}));
      await runtime.withFileSession(game, async access => {
        await access.sync();
        if (kind === 'save') {
          const path = PRODUCT_GAMES[game].storage.scoreFile;
          if (supportsSaveArchive(game)) {
            const zip = await import('fflate'), entries: Record<string, Uint8Array> = {};
            if (game === 'th15') entries[path] = new Uint8Array(bytes(await access.send('read', {path})));
            const stored = listing(await access.send('list', {}));
            let total = entries[path]?.length ?? 0;
            for (const file of stored.filter(file => game === 'thkkd' ? isThkkdSavePath(file.path) : game === 'hsob' ? isHsobSavePath(file.path) : isCheckpointPath(file.path))) {
              const limit = game === 'hsob' ? maxHsobFileBytes : maxCheckpointBytes;
              if (file.size > limit || total + file.size > maxSaveArchiveExpandedBytes) throw new Error(t('file.importArchiveExpandedTooLarge'));
              const data = new Uint8Array(bytes(await access.send('read', {path: file.path})));
              if (data.length > limit || total + data.length > maxSaveArchiveExpandedBytes) throw new Error(t('file.importArchiveExpandedTooLarge'));
              entries[file.path] = data;total += data.length;
            }
            if (Object.keys(entries).length === 0) throw Object.assign(new Error(t('file.missingSavePrompt')), {errno: 44});
            options.download(game === 'thkkd' ? 'thkkd-save.zip' : game === 'hsob' ? 'hsob-save.zip' : 'scoreth15.zip', copyBuffer(zip.zipSync(entries, {level: 1})), 'application/zip');
          } else options.download(path, copyBuffer(new Uint8Array(bytes(await access.send('read', {path})))), 'application/octet-stream');
        } else {
          const zip = await import('fflate');
          // listReplayStorageFiles in main also flushes before listing.
          await access.sync();
          const stored = listing(await access.send('list', {}));
          const paths = replay.selectReplayExportPaths(stored.map(file => file.path));
          if (!paths.some(replay.isReplayFilePath)) throw new Error(t('file.noReplayToExport'));
          const byPath = new Map(stored.map(file => [file.path.toLowerCase(), file]));
          const entries: Record<string, Uint8Array> = {};
          for (const path of paths) {
            const file = byPath.get(path.toLowerCase());
            if (file) {
              const match = product === 'th09mp' ? file.replayMatch : undefined;
              const target = file.path;
              entries[target] = new Uint8Array(bytes(await access.send('read', {path: file.path})));
              if (match) entries[target.replace(/\.rpyx?$/, '.json')] = new TextEncoder().encode(JSON.stringify(match));
            }
          }
          options.download(`${game}-replay-${new Date().toISOString().slice(0, 10)}.zip`, copyBuffer(zip.zipSync(entries, {level: 1})), 'application/zip');
        }
      }, {...sessionOptions(product), readOnly: true});
      if (!wasReady) await options.releasePrepared(product);
      feedback.toast(t('file.exportDownloadStarted', {kind: label}));
      feedback.playerStatus(t('file.exported', {kind: label}));
    } catch (error) {
      if (!wasReady) await options.releasePrepared(product);
      // Cancellation is propagated to the common file-action boundary below.
      // It is not an export failure and must not overwrite a newer session's UI.
      if (error instanceof RuntimeSessionSupersededError) throw error;
      const missingSave = kind === 'save' && error !== null && typeof error === 'object' && 'errno' in error && error.errno === 44;
      const missingReplay = kind === 'replay' && message(error) === t('file.noReplayToExport');
      if (missingSave && scoreReadOnly(product)) throw new Error(t('file.noScoreToExport'));
      if (missingSave || missingReplay) {
        if (await options.confirm({message: t(missingSave ? (game === 'thkkd' ? 'file.thkkdMissingSavePrompt' : 'file.missingSavePrompt') : 'file.missingReplayPrompt'), confirmText: t('file.selectImport')})) {
          const accept=missingSave?saveAccept(product):replay.replayImportAcceptFor(product);
          const selected=game==='thkkd'&&options.pickFiles?await options.pickFiles(accept)
            :[await options.pickFile(accept)].filter((file):file is File=>file!==null);
          await importFiles(missingSave?'save':'replay',selected,product);
        }
        return;
      }
      feedback.toast(t('file.exportFailed', {kind: label, reason: message(error)}));
      throw error;
    }
  }
  async function planImports(kind: ImportFileKind, selection: readonly File[], product: ProductId, existing: readonly string[] = []) {
    const game=gameIdForProduct(product),reserved=[...existing];
    const planned: {path:string;bytes:Uint8Array;replayMatch?:Th09ReplayMatch}[]=[];let expanded=0;
    for(const file of selection){
      if(!file.size)throw new Error(t('file.emptyImport'));
      if(file.size>maxImportBytes)throw new Error(t('file.importTooLarge'));
      let files: {path: string; bytes: Uint8Array; replayMatch?: Th09ReplayMatch}[];
      const lowerName = file.name.toLowerCase();
      if(kind==='save'&&game==='thkkd'&&isThkkdSavePath(lowerName)){
        files=[{path:lowerName,bytes:new Uint8Array(await file.arrayBuffer())}];
      } else if (kind === 'save' && game !== 'thkkd' && lowerName.endsWith(saveExtension(product))) {
        files = [{path: PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile, bytes: new Uint8Array(await file.arrayBuffer())}];
      } else if (kind === 'save' && supportsSaveArchive(game) && lowerName.endsWith('.zip')) {
        const zip = await import('fflate'), seen = new Set<string>();let expanded = 0;
        const archive = zip.unzipSync(new Uint8Array(await file.arrayBuffer()), {filter(info) {
          const path = info.name;if (path.endsWith('/')) return false;
          if (!replay.isSafeReplayArchivePath(path)) throw new Error(t('file.zipUnsafePath'));
          const target = path.toLowerCase();
          if (seen.has(target)) throw new Error(t('file.zipDuplicatePath'));seen.add(target);
          if (game === 'thkkd' ? !isThkkdSavePath(target) : game === 'hsob' ? !isHsobSavePath(path) : target !== 'scoreth15.dat' && !isCheckpointPath(target)) return false;
          const limit = game === 'hsob' ? maxHsobFileBytes : isCheckpointPath(target) ? maxCheckpointBytes : maxStoredFileBytes;
          if (!Number.isSafeInteger(info.originalSize) || info.originalSize < 0 || info.originalSize > limit) throw new Error(t('file.importStoredTooLarge'));
          expanded += info.originalSize;if (expanded > maxSaveArchiveExpandedBytes) throw new Error(t('file.importArchiveExpandedTooLarge'));
          return true;
        }});
        files = Object.entries(archive).map(([path, bytes]) => ({path: game === 'hsob' ? path : path.toLowerCase(), bytes}));
      } else if (kind === 'hint' && lowerName.endsWith('.txt') && hints(product).length) {
        if (file.size > 16 * 1024 * 1024) throw new Error(t('file.hintTooLarge'));
        files = [{path: hints(product)[0]!, bytes: new Uint8Array(await file.arrayBuffer())}];
      } else if (kind === 'replay' && !lowerName.endsWith('.zip') && replay.isReplayImportFileName(file.name, product)) {
        const existing = reserved;
        const name = replay.allocateReplayName(prefix(product), existing, file.name, replayFilePolicy(product).sharedExtensionSlot);
        if (!name) throw new Error(t('file.replaySlotsExhausted'));
        files = [{path: `replay/${name}`, bytes: new Uint8Array(await file.arrayBuffer())}];
      } else if (kind === 'replay' && lowerName.endsWith('.zip')) {
        const zip = await import('fflate');
        const replayPrefix = prefix(product);
        const guard = replay.createReplayArchiveExtractionGuard({maxFileBytes: game === 'hsob' ? maxHsobFileBytes : maxStoredFileBytes, maxExpandedBytes: maxReplayArchiveExpandedBytes, matchMetadata: product === 'th09mp', prefix: replayPrefix});
        let archive: Record<string, Uint8Array>;
        try {archive = zip.unzipSync(new Uint8Array(await file.arrayBuffer()), {filter: guard.filter});}
        catch (error) {
          if (error instanceof replay.ReplayArchiveScanError) throw new Error(t(error.reason === 'unsafe-path' ? 'file.zipUnsafePath' : error.reason === 'duplicate-path' ? 'file.zipDuplicatePath' : error.reason === 'file-too-large' ? 'file.importStoredTooLarge' : 'file.importArchiveExpandedTooLarge'));
          throw error;
        }
        const existing = reserved;
        const plan = replay.planReplayArchiveImport(replayPrefix, guard.paths, existing, replayFilePolicy(product).sharedExtensionSlot, th09ReplayImportDirectory);
        if (!plan.ok) throw new Error(t(plan.reason === 'unsafe-path' ? 'file.zipUnsafePath' : plan.reason === 'duplicate-path' ? 'file.zipDuplicatePath' : 'file.replaySlotsExhausted'));
        files = plan.entries.map(entry => {
          let replayMatch: Th09ReplayMatch | null = null;
          const metadata = archive[entry.sourcePath.replace(/\.rpyx?$/i, '.json')];
          if (product === 'th09mp' && metadata) {
            try {replayMatch = parseTh09ReplayMatch(JSON.parse(new TextDecoder().decode(metadata)));} catch {}
          }
          return {path: entry.targetPath, bytes: archive[entry.sourcePath], ...(replayMatch ? {replayMatch} : {})};
        });
      } else throw new Error(t(kind === 'save' ? (game === 'thkkd' ? 'file.thkkdChooseSave' : 'file.chooseSave') : kind === 'hint' ? 'file.chooseHint' : game === 'thkkd' ? 'file.thkkdChooseReplay' : game === 'hsob' ? 'replay.hsobImport' : 'file.chooseReplay'));
      if (!files.length) throw new Error(t('file.importNoFiles'));
      if (game === 'hsob' && kind === 'replay' && files.some(({bytes}) =>
        bytes.length <= 10 || new TextDecoder().decode(bytes.subarray(0, 6)) !== 'REPLAY')) throw new Error(t('runtime.invalidFileContent'));
      if (new Set(files.map(item => item.path.toLowerCase())).size !== files.length) throw new Error(t('file.importDuplicatePaths'));
      if (files.some(item => item.bytes.length > (game === 'hsob' ? maxHsobFileBytes : kind === 'save' && game === 'th15' && isCheckpointPath(item.path) ? maxCheckpointBytes : maxStoredFileBytes))) throw new Error(t('file.importStoredTooLarge'));
      expanded+=files.reduce((total,item)=>total+item.bytes.length,0);
      if(expanded>(kind==='save'?maxSaveArchiveExpandedBytes:maxReplayArchiveExpandedBytes))throw new Error(t('file.importArchiveExpandedTooLarge'));
      planned.push(...files);reserved.push(...files.map(item=>item.path));
    }
    if(new Set(planned.map(item=>item.path.toLowerCase())).size!==planned.length)throw new Error(t('file.importDuplicatePaths'));
    return planned;
  }
  async function importExclusive(kind: ImportFileKind, selection: readonly File[], product: ProductId, context: ImportContext): Promise<void> {
    const game = gameIdForProduct(product);
    context.assertRuntimeOwnership();
    const preparedFiles=kind==='replay'?null:await planImports(kind,selection,product);
    context.assertRuntimeOwnership();
    if(kind==='save'&&game==='thkkd'&&!await options.confirm({message:t('file.importSaveOverwrite'),confirmText:t('file.continueImport'),tone:'danger'}))return;
    // A queued import cannot consume a newer Player's Runtime while retaining an
    // older presentation callback. Check before preparation can close an owner,
    // and again after its acquisition await, immediately before the file lock.
    context.assertRuntimeOwnership();
    await options.prepareFiles(product, {retireRunning: kind !== 'replay', ...(context.ownsPresentation ? {ownsPresentation: context.ownsPresentation} : {})});
    context.assertRuntimeOwnership();
    const keepViewer = kind === 'replay' && runtime.getSnapshot().launched &&
      runtime.getLauncherControlContext?.()?.options.replayViewer === true;
    feedback.playerStatus(t('file.importing'));
    let count = 0;
    await runtime.withFileSession(gameIdForProduct(product), async initial => {
      let access: RuntimeFileSession = initial;
      const files=preparedFiles??await planImports(kind,selection,product,listing(await access.send('list',{})).map(item=>item.path));
      for (const item of files) await access.send('write', {path: item.path, bytes: Array.from(item.bytes), ...(item.replayMatch ? {replayMatch: item.replayMatch} : {})});
      if (kind !== 'replay') {
        access = await access.restart({sync: false});
        for (const item of files) {
          const expected = item.bytes;
          const actual = new Uint8Array(bytes(await access.send('read', {path: item.path})));
          if (actual.length !== expected.length || actual.some((byte, index) => byte !== expected[index])) throw new Error(t('file.saveVerifyFailed'));
        }
      }
      count = files.length;
      if (!keepViewer) await access.retire();
    }, {...sessionOptions(product), replayMutation: kind === 'replay'});
    if (kind === 'replay' && options.replayManager.isOpen()) await options.replayManager.refresh();
    else if (options.replayManager.isOpen()) options.replayManager.close();
    if (kind === 'save') options.onSaveChanged?.(product);
    context.complete();
    const imported = keepViewer ? 'file.replayImported' : 'file.importedRestart';
    feedback.toast(t(imported, {count}));
    feedback.status(t(imported, {count}));
    if (keepViewer) feedback.playerStatus('');
  }
  function importFiles(kind: ImportFileKind, selection: readonly File[], product: ProductId): Promise<void> {
    if (!selection.length) return Promise.resolve();
    if (kind === 'save' && scoreReadOnly(product)) return Promise.reject(new Error(t('file.scoreReadOnly')));
    const context = options.captureImportContext(product);
    return kind === 'replay' ? options.replayMutations.run(() => importExclusive(kind, selection, product, context)) : importExclusive(kind, selection, product, context);
  }
  function importFile(kind: ImportFileKind, file: File, product: ProductId): Promise<void> {return importFiles(kind,[file],product);}
  async function deleteHint(product: ProductId): Promise<void> {
    const paths = hints(product);
    if (!paths.length) return;
    await options.prepareFiles(product, {retireRunning: true});
    try {
      await runtime.withFileSession(gameIdForProduct(product), async access => {
        const stored = listing(await access.send('list', {})).map(file => file.path);
        for (const path of paths) if (stored.includes(path)) await access.send('remove', {path});
        const reopened = await access.restart({sync: false});
        const remaining = listing(await reopened.send('list', {})).map(file => file.path);
        if (paths.some(path => remaining.includes(path))) throw new Error(t('file.hintDeleteVerifyFailed'));
        feedback.toast(t('file.hintDeleted')); feedback.status(t('file.hintDeleted'));
      }, sessionOptions(product));
    } finally {await options.releasePrepared(product);}
  }
  async function run(action: SettingsFileAction, product: ProductId): Promise<void> {
    try {
      if (action === 'manage-replay') await options.replayManager.open(product);
      else if (action === 'delete-hint') await deleteHint(product);
      else if (action === 'export-save' || action === 'export-replay') await exportFiles(action === 'export-save' ? 'save' : 'replay', product);
      else {
        const kind = action === 'import-save' ? 'save' : 'hint';
        if (kind === 'save' && scoreReadOnly(product)) throw new Error(t('file.scoreReadOnly'));
        if (kind === 'save' && gameIdForProduct(product)!=='thkkd' && !await options.confirm({message: t('file.importSaveOverwrite'), confirmText: t('file.continueImport'), tone: 'danger'})) return;
        const selected=kind==='save'&&gameIdForProduct(product)==='thkkd'&&options.pickFiles
          ? await options.pickFiles(saveAccept(product))
          : [await options.pickFile(kind==='hint'?'.txt':saveAccept(product))].filter((file):file is File=>file!==null);
        await importFiles(kind,selected,product);
      }
    } catch (error) {
      if (error instanceof RuntimeSessionSupersededError) return;
      const reason = message(error);
      feedback.playerStatus(reason); feedback.status(t('status.errorReason', {reason})); feedback.toast(t('status.errorReason', {reason}));
    }
  }
  async function manage(product:ProductId,action:'list'|'download'|'import'|'delete',path?:string) {
    if(action==='delete' && path===PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile && scoreReadOnly(product))throw Error(t('file.scoreReadOnly'));
    const validatePath=()=>{if(path && (path.length>128 || path.startsWith('/') || path.includes('\\') || path.split('/').some(part=>!part||part==='.'||part==='..')))throw Error(t('runtime.invalidFileEntry'));};
    validatePath();
    const snapshot=runtime.getSnapshot();
    const live=snapshot.ready && snapshot.game===gameIdForProduct(product) && snapshot.runtimeVariant===sessionOptions(product).runtimeVariant;
    if((action==='list'||action==='download') && options.readLocalFiles && !live) {
      const stored=await options.readLocalFiles(product,action==='download'?path:undefined);
      if(action==='download') {
        const file=stored.find(file=>file.path===path);if(!file?.bytes)throw Error(t('runtime.invalidFileEntry'));
        options.download(file.path.split('/').at(-1)!,copyBuffer(file.bytes),'application/octet-stream');
      }
      return stored.map(({path,size})=>({path,size}));
    }
    let file:File|null=null;
    if(action==='import') {
      file=await options.pickFile('.dat,.cfg,.ini,.bin,.txt,.json');if(!file)return [];
      path=file.name;
      if(!file.size || file.size>maxStoredFileBytes)throw Error(t('file.importTooLarge'));
      if(path===PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile) {
        await importFile('save',file,product);return [];
      }
    }
    validatePath();
    await options.prepareFiles(product,{retireRunning:action==='import'||action==='delete'});
    try {
      return await runtime.withFileSession(gameIdForProduct(product),async access=>{
        await access.sync();
        const stored=listing(await access.send('list',{})).filter(entry=>!entry.path.toLowerCase().endsWith('.rpy'));
        if(action==='download'||action==='delete') {
          if(!path || !stored.some(entry=>entry.path===path))throw Error(t('runtime.invalidFileEntry'));
          if(action==='download') {
            if(stored.find(entry=>entry.path===path)!.size>maxStoredFileBytes)throw Error(t('file.importTooLarge'));
            const content=bytes(await access.send('read',{path}));
            options.download(path.split('/').at(-1)!,copyBuffer(new Uint8Array(content)),'application/octet-stream');
          } else {
            await access.send('remove',{path});
            await access.restart({sync:false});
            if (path === PRODUCT_GAMES[gameIdForProduct(product)].storage.scoreFile) options.onSaveChanged?.(product);
          }
        } else if(action==='import' && file && path) {
          await access.send('write',{path,bytes:[...new Uint8Array(await file.arrayBuffer())]});
          await access.restart({sync:false});
        }
        return stored;
      },sessionOptions(product));
    } finally {await options.releasePrepared(product);}
  }
  return {run, importFile, importFiles, manage};
}
