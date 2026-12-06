/** Adapter regression against main app6220–6440/6850–6889 event order.
 * Synthetic Runtime/file ports only: no native persistence/browser/download PASS.
 * Original main tests remain unchanged. No abandoned candidate tests imported. */
import {test, beforeAll as before, afterAll as after} from 'vitest';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
const project = fileURLToPath(new URL('../../', import.meta.url));
let work, createFileActions, createReplayMutationQueue, RuntimeSessionSupersededError;
before(async () => {
  await mkdir(resolve(project, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(project, '.cache/files-main-'));
  const outfile = resolve(work, 'files.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents:
    `export {createFileActions} from './app/services/files.ts'; export {RuntimeSessionSupersededError} from './app/services/runtime.ts'; export {createReplayMutationQueue} from './src/launcher/replay-files.mts';`},
    bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile, logLevel: 'silent',
    plugins: [{name: 'main-authored-siblings', setup(ctx) {
      ctx.onResolve({filter: /^\.\.?\/.*\.mjs$/}, args => {
        const path = resolve(dirname(args.importer), args.path), authored = path.slice(0, -4) + '.mts';
        if (path.startsWith(resolve(project, 'src') + '/') && existsSync(authored)) return {path: authored};
      });
    }}]});
  ({createFileActions, createReplayMutationQueue, RuntimeSessionSupersededError} = await import(pathToFileURL(outfile).href));
});
after(async () => {if (work) await rm(work, {recursive: true, force: true});});
function fixture({ready = true, launched = false, confirm = true, corrupt = false, keepHint = false, prepareReady = Promise.resolve(), assertImportOwnership = () => {}, capturePresentation = false, readLocalFiles, onSaveChanged} = {}) {
  const events = [], stored = new Map(), storedMatches = new Map(), downloads = [], feedback = [], decisions = [];
  const state = {ready, launched};
  let picked = null, locked = false, managerOpen = false, retired = false;
  let active = 1, importContext = 'initial';
  const mutations = createReplayMutationQueue(), capturedContexts = [], completedContexts = [], presentationGuards = [];
  function access(epoch) {
    const assertCurrent = () => {assert.equal(retired, false); assert.equal(epoch, active); assert.equal(locked, true);};
    return {
      epoch,
      async sync() {assertCurrent(); events.push('sync');},
      async send(command, payload) {
        assertCurrent(); events.push(`${command}:${payload.path ?? ''}`);
        if (command === 'write') {stored.set(payload.path, [...payload.bytes]); if(payload.replayMatch)storedMatches.set(payload.path,payload.replayMatch);return {};}
        if (command === 'remove') {if (!keepHint) stored.delete(payload.path); return {};}
        if (command === 'list') return {files: [...stored].map(([path, bytes]) => ({path, size: bytes.length, ...(storedMatches.has(path)?{replayMatch:storedMatches.get(path)}:{})}))};
        if (!stored.has(payload.path)) throw Object.assign(new Error('missing'), {errno: 44});
        return {bytes: corrupt && active > 1 ? [255] : stored.get(payload.path)};
      },
      async restart({sync = true} = {}) {assertCurrent(); events.push(`restart:sync=${sync}`); active++; return access(active);},
      async retire() {assertCurrent(); events.push('retire'); retired = true; state.ready = false; state.launched = false;},
    };
  }
  const actions = createFileActions({
    readLocalFiles, onSaveChanged,
    runtime: {
      getSnapshot: () => state,
      async withFileSession(game, operation, options) {
        assert.equal(locked, false, 'all accesses use a single exclusive owner');
        locked = true; events.push(`lock:${game}:${options.runtimeVariant}`);
        try {return await operation(access(active));} finally {events.push('unlock'); locked = false;}
      },
    },
    async prepareFiles(product, {retireRunning = false, ownsPresentation} = {}) {
      if (ownsPresentation) presentationGuards.push(ownsPresentation);
      assert.equal(locked, false); events.push(`prepare:${product}:retire=${retireRunning}`);
      if (retireRunning && state.launched) {events.push('live-sync', 'live-retire'); state.launched = false;}
      state.ready = true; retired = false; await prepareReady;
    },
    async releasePrepared(product) {assert.equal(locked, false); events.push(`release:${product}`); state.ready = false; retired = true;},
    translate: (key, params) => key + (params ? JSON.stringify(params) : ''),
    async confirm(decision) {events.push('confirm'); decisions.push(decision); return confirm;},
    async pickFile(accept) {events.push(`pick:${accept}`); return picked;},
    async pickFiles(accept) {events.push(`pick-many:${accept}`);return Array.isArray(picked)?picked:picked?[picked]:[];},
    download(name, bytes, mime) {events.push('download'); downloads.push({name, bytes: [...new Uint8Array(bytes)], mime});},
    feedback: Object.fromEntries(['toast', 'status', 'playerStatus'].map(kind => [kind, value => feedback.push([kind, value])])),
    replayManager: {
      async open() {managerOpen = true;},
      async refresh() {assert.equal(locked, false, 'manager refresh after native file lock releases'); events.push('manager-refresh');},
      isOpen: () => managerOpen,
      close() {managerOpen = false; events.push('manager-close');},
    },
    replayMutations: mutations,
    captureImportContext(product) {
      const context = importContext; capturedContexts.push(context);
      return {...(capturePresentation ? {ownsPresentation: () => context === importContext} : {}), assertRuntimeOwnership() {assertImportOwnership(context);}, complete() {completedContexts.push(context); events.push(`imported:${product}`);}};
    },
  });
  return {actions, events, stored, storedMatches, downloads, feedback, decisions, state, mutations, capturedContexts, completedContexts, presentationGuards, setImportContext(value) {importContext = value;}, pick(file) {picked = file;}, managerOpen() {managerOpen = true;}};
}
const save = () => new File([new Uint8Array([3, 7, 9])], 'any.dat');

test('THKKD save archive preserves all five native DAT files and configuration, with overwrite confirmation',async()=>{
 const names=['th_kaikeidou01.dat','th_kaikeidou_score00.dat','th_kaikeidou_score10.dat','th_kaikeidou_spell01.dat','th_kaikeidou_spell10.dat','config.txt'];
 const f=fixture();names.forEach((name,i)=>f.stored.set(name,[i,8]));f.stored.set('replay/thkkd00.rpy',[99]);
 await f.actions.run('export-save','thkkd');assert.equal(f.downloads[0].name,'thkkd-save.zip');
 const {unzipSync}=await import('fflate'),data=new Uint8Array(f.downloads[0].bytes);assert.deepEqual(Object.keys(unzipSync(data)).sort(),names.sort());
 const g=fixture();await g.actions.importFile('save',new File([data],'thkkd-save.zip'),'thkkd');assert.equal(g.decisions.length,1);for(const name of names)assert.deepEqual(g.stored.get(name),f.stored.get(name));
 const cancelled=fixture({confirm:false});await cancelled.actions.importFile('save',new File([data],'thkkd-save.zip'),'thkkd');assert.equal(cancelled.stored.size,0);
 const single=fixture();await single.actions.importFile('save',new File([new Uint8Array([4,5])],'th_kaikeidou01.dat'),'thkkd');assert.deepEqual(single.stored.get('th_kaikeidou01.dat'),[4,5]);assert.equal(single.stored.has('th_kaikeidou_score00.dat'),false);
});

test('browsing and downloading committed files does not prepare or acquire a Runtime',async()=>{
  const f=fixture({ready:false,readLocalFiles:async(_product,path)=>[{path:'th07.cfg',size:2,...(path?{bytes:Uint8Array.of(1,2)}:{})}]});
  assert.deepEqual(await f.actions.manage('th07','list'),[{path:'th07.cfg',size:2}]);
  await f.actions.manage('th07','download','th07.cfg');
  assert.equal(f.downloads[0].name,'th07.cfg');
  assert.deepEqual(f.events,['download']);
});

test('an active matching Runtime supplies synchronized files instead of an older disk snapshot',async()=>{
  const f=fixture({ready:true,launched:true,readLocalFiles:async()=>assert.fail('live native state must be synchronized')});
  Object.assign(f.state,{game:'th07',runtimeVariant:'normal'});f.stored.set('th07.cfg',[4,5,6]);
  const files=await f.actions.manage('th07','list');assert.deepEqual(files,[{path:'th07.cfg',size:3}]);
  assert.ok(f.events.includes('sync'));assert.equal(f.events.includes('live-retire'),false);
});

test('score statistics refresh after verified imports and score deletions', async () => {
  const changed = [], onSaveChanged = product => changed.push(product);
  const f = fixture({onSaveChanged});
  await f.actions.importFile('save', save(), 'th16');
  assert.deepEqual(changed, ['th16']);
  await f.actions.manage('th16', 'delete', 'scoreth16.dat');
  assert.deepEqual(changed, ['th16', 'th16']);
  const broken = fixture({onSaveChanged, corrupt: true});
  await assert.rejects(broken.actions.importFile('save', save(), 'th17'), /file.saveVerifyFailed/);
  assert.deepEqual(changed, ['th16', 'th16']);
});

test('local file manager lists saves/config, exports config and deletes only the chosen file',async()=>{
  const f=fixture();f.stored.set('score.dat',[1,2]);f.stored.set('config.dat',[3]);f.stored.set('replay/th06_01.rpy',[9]);
  assert.deepEqual((await f.actions.manage('th06','list')).map(entry=>entry.path),['score.dat','config.dat']);
  await f.actions.manage('th06','download','config.dat');assert.equal(f.downloads[0].name,'config.dat');
  await f.actions.manage('th06','delete','config.dat');
  assert.equal(f.stored.has('config.dat'),false);assert.ok(f.stored.has('score.dat'));assert.ok(f.stored.has('replay/th06_01.rpy'));
  await assert.rejects(f.actions.manage('th06','delete','../score.dat'),/runtime.invalidFileEntry/);
});

test('local file manager imports a config through the exclusive Runtime writer',async()=>{
  const f=fixture();f.pick(new File([Uint8Array.of(7,8)],'config.dat'));
  await f.actions.manage('th06','import');assert.deepEqual(f.stored.get('config.dat'),[7,8]);
  assert.ok(f.events.includes('restart:sync=false'));
});

for (const product of ['th15','th15mp']) test(`${product} save archive round-trips score and every Pointdevice slot`,async()=>{
 const f=fixture({launched:true});f.stored.set('scoreth15.dat',[1,2,3]);
 for(let character=0;character<4;character++)for(let difficulty=0;difficulty<5;difficulty++)f.stored.set(`autosave/save${character}_${difficulty}.dat`,[character,difficulty,7]);
 f.stored.set('replay/th15_01.rpy',[9]);f.stored.set('autosave/save4_0.dat',[9]);
 await f.actions.run('export-save',product);
 assert.equal(f.downloads[0].name,'scoreth15.zip');assert.equal(f.downloads[0].mime,'application/zip');
 const {unzipSync}=await import('fflate'),archive=new Uint8Array(f.downloads[0].bytes),entries=unzipSync(archive);assert.equal(Object.keys(entries).length,21);
 const g=fixture();await g.actions.importFile('save',new File([archive],'scoreth15.zip'),product);
 for(const [path,data]of Object.entries(entries)){assert.deepEqual(g.stored.get(path),[...data]);assert(g.events.includes('read:'+path),'Every imported file must be verified after cold restart');}
 assert.equal(g.events.filter(e=>e.startsWith('restart:')).length,1);assert.equal(g.stored.has('replay/th15_01.rpy'),false);
});

test('TH15 accepts historical score-only ZIP and DAT without deleting checkpoint slots',async()=>{
 const {zipSync}=await import('fflate'),f=fixture();f.stored.set('autosave/save0_0.dat',[7]);
 await f.actions.importFile('save',new File([zipSync({'scoreth15.dat':new Uint8Array([3])})],'old.zip'),'th15');
 assert.deepEqual(f.stored.get('scoreth15.dat'),[3]);assert.deepEqual(f.stored.get('autosave/save0_0.dat'),[7]);
 await f.actions.importFile('save',save(),'th15');assert.deepEqual(f.stored.get('scoreth15.dat'),[3,7,9]);
 const picker=fixture();await picker.actions.run('import-save','th15');assert(picker.events.includes('pick:.dat,.zip'));
});

test('TH15 save ZIP rejects traversal and case-duplicate slots before writing any files',async()=>{
 const {zipSync}=await import('fflate');
 for(const [entries,error]of [[{'../autosave/save0_0.dat':new Uint8Array([1])},/file.zipUnsafePath/],[{'autosave/save0_0.dat':new Uint8Array([1]),'AUTOSAVE/save0_0.dat':new Uint8Array([2])},/file.zipDuplicatePath/]]){
  const f=fixture();await assert.rejects(f.actions.importFile('save',new File([zipSync(entries)],'bad.zip'),'th15'),error);assert.equal(f.events.some(e=>e.startsWith('write:')),false);
 }
});
test('TH09 match archive exports matchup folders and restores names from its ZIP', async () => {
  const f = fixture(), match = {schema:'eagler-touhou/th09-match-replay/1',names:['xxx','abdjfal'],startedAt:1792029600000,frames:7200,winner:1};
  f.stored.set('replay/xxx vs abdjfal/th9_ud0000.rpy', [84,57,82]); f.storedMatches.set('replay/xxx vs abdjfal/th9_ud0000.rpy',match);
  await f.actions.run('export-replay','th09mp');
  const {unzipSync}=await import('fflate');
  const zip = new Uint8Array(f.downloads[0].bytes), entries=unzipSync(zip);
  assert.deepEqual(Object.keys(entries).sort(),['replay/xxx vs abdjfal/th9_ud0000.json','replay/xxx vs abdjfal/th9_ud0000.rpy']);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(entries['replay/xxx vs abdjfal/th9_ud0000.json'])),match);
  const g=fixture();await g.actions.importFile('replay',new File([zip],'match.zip'),'th09mp');
  assert.deepEqual(g.stored.get('replay/xxx vs abdjfal/th9_ud0000.rpy'),[84,57,82]);
  assert.deepEqual(g.storedMatches.get('replay/xxx vs abdjfal/th9_ud0000.rpy'),match);
});
test('save import flushes active writer then writes/reopens/verifies before success', async () => {
  const f = fixture({launched: true});
  await f.actions.importFile('save', save(), 'th10');
  assert.deepEqual(f.events, ['prepare:th10:retire=true', 'live-sync', 'live-retire', 'lock:th10:normal',
    'write:scoreth10.dat', 'restart:sync=false', 'read:scoreth10.dat', 'retire', 'unlock', 'imported:th10']);
  assert.deepEqual(f.stored.get('scoreth10.dat'), [3, 7, 9]);
  assert.ok(f.feedback.some(([, text]) => text === 'file.importedRestart{"count":1}'));
});
test('failed reopen verification never retires as success or announces imported', async () => {
  const f = fixture({corrupt: true});
  await assert.rejects(f.actions.importFile('save', save(), 'th06'), /file.saveVerifyFailed/);
  assert.equal(f.events.includes('retire'), false);
  assert.equal(f.events.some(x => x.startsWith('imported:')), false);
  assert.equal(f.feedback.some(([, x]) => x.startsWith('file.importedRestart')), false);
});
test('overwrite decision precedes picker; cancellation performs no file preparation', async () => {
  const f = fixture({confirm: false});
  await f.actions.run('import-save', 'th06');
  assert.deepEqual(f.events, ['confirm']);
  assert.equal(f.decisions[0].message, 'file.importSaveOverwrite');
  assert.equal(f.decisions[0].tone, 'danger');
});
test('picker cancellation after overwrite leaves existing runtime untouched', async () => {
  const f = fixture();
  await f.actions.run('import-save', 'th06');
  assert.deepEqual(f.events, ['confirm', 'pick:.dat']);
});
test('live export flushes and downloads while retaining original owner', async () => {
  const f = fixture({launched: true}); f.stored.set('score.dat', [1, 2]);
  await f.actions.run('export-save', 'th06mp');
  assert.deepEqual(f.events, ['prepare:th06mp:retire=false', 'lock:th06:multiplayer', 'sync', 'read:score.dat', 'download', 'unlock']);
  assert.equal(f.state.launched, true);
  assert.deepEqual(f.downloads, [{name: 'score.dat', bytes: [1, 2], mime: 'application/octet-stream'}]);
});
test('cold export releases temporary owner after lock, before completion feedback', async () => {
  const f = fixture({ready: false}); f.stored.set('score.dat', [1]);
  await f.actions.run('export-save', 'th06');
  assert.deepEqual(f.events.slice(-2), ['unlock', 'release:th06']);
  assert.equal(f.state.ready, false);
});
test('missing score errno44 offers original import choice after cold cleanup', async () => {
  const f = fixture({ready: false});
  await f.actions.run('export-save', 'th06');
  assert.deepEqual(f.events.slice(-3), ['release:th06', 'confirm', 'pick:.dat']);
  assert.equal(f.decisions[0].message, 'file.missingSavePrompt');
  assert.equal(f.feedback.some(([, x]) => x.startsWith('file.exported')), false);
});
test('empty and oversized imports fail before any native preparation', async () => {
  const f = fixture();
  await assert.rejects(f.actions.importFile('save', new File([], 'empty.dat'), 'th06'), /file.emptyImport/);
  await assert.rejects(f.actions.importFile('save', {size: 128 * 1024 * 1024 + 1}, 'th06'), /file.importTooLarge/);
  assert.deepEqual(f.events, []);
});
test('hint delete flushes active writer and verifies absence after reopen', async () => {
  const f = fixture({launched: true}); f.stored.set('hint/hint_user.txt', [1]); f.stored.set('hint/hint_auto.txt', [2]);
  await f.actions.run('delete-hint', 'th10');
  assert.deepEqual(f.events, ['prepare:th10:retire=true', 'live-sync', 'live-retire', 'lock:th10:normal',
    'list:', 'remove:hint/hint_user.txt', 'remove:hint/hint_auto.txt', 'restart:sync=false', 'list:', 'unlock', 'release:th10']);
});
test('failed hint deletion verification cleans temporary owner and reports exact failure', async () => {
  const f = fixture({keepHint: true}); f.stored.set('hint/hint_user.txt', [1]);
  await f.actions.run('delete-hint', 'th10');
  assert.equal(f.events.at(-1), 'release:th10');
  assert.ok(f.feedback.some(([, x]) => x.includes('file.hintDeleteVerifyFailed')));
  assert.equal(f.feedback.some(([, x]) => x === 'file.hintDeleted'), false);
});
test('replay import keeps live owner until write and refreshes manager only after lock release', async () => {
  const f = fixture({launched: true}); f.managerOpen();
  await f.actions.importFile('replay', new File([new Uint8Array([8])], 'th6_01.rpy'), 'th06');
  assert.equal(f.events.includes('live-retire'), false);
  assert.equal(f.events[0], 'prepare:th06:retire=false');
  assert.ok(f.events.some(x => x.startsWith('write:replay/')));
  assert.deepEqual(f.events.slice(-4), ['retire', 'unlock', 'manager-refresh', 'imported:th06']);
});

test('queued Replay imports retain their own invocation completion context', async () => {
  const f = fixture({capturePresentation: true});
  let release;
  const blocker = f.mutations.run(() => new Promise(resolve => {release = resolve;}));
  await Promise.resolve();
  f.setImportContext('first');
  const first = f.actions.importFile('replay', new File([new Uint8Array([8])], 'th6_01.rpy'), 'th06');
  f.setImportContext('second');
  const second = f.actions.importFile('replay', new File([new Uint8Array([9])], 'th6_02.rpy'), 'th06');
  f.setImportContext('newer-player');
  assert.deepEqual(f.capturedContexts, ['first', 'second']);
  assert.deepEqual(f.completedContexts, []);
  release(); await Promise.all([blocker, first, second]);
  assert.deepEqual(f.completedContexts, ['first', 'second'], 'queued completions are per-operation closures, never a replaced global callback');
  assert.equal(f.presentationGuards.length, 2);
  assert.deepEqual(f.presentationGuards.map(owns => owns()), [false, false]);
  f.setImportContext('first'); assert.deepEqual(f.presentationGuards.map(owns => owns()), [true, false], 'preparation retains each enqueue-bound presentation callback');
});

test('an invalid queued import is rejected before preparation can close a newer owner', async () => {
  const f = fixture({launched: true, assertImportOwnership() {throw new Error('superseded import');}});
  await assert.rejects(f.actions.importFile('replay', new File([new Uint8Array([8])], 'th6_01.rpy'), 'th06'), /superseded import/);
  assert.deepEqual(f.events, []); assert.equal(f.state.launched, true);
  assert.deepEqual(f.completedContexts, []);
});
test('import ownership is rechecked after asynchronous preparation before acquiring the native file lock', async () => {
  let release, current = true;
  const prepareReady = new Promise(resolve => {release = resolve;});
  const f = fixture({prepareReady, assertImportOwnership() {if (!current) throw new Error('superseded after preparation');}});
  const pending = f.actions.importFile('replay', new File([new Uint8Array([8])], 'th6_01.rpy'), 'th06');
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(f.events, ['prepare:th06:retire=false']);
  current = false; release();
  await assert.rejects(pending, /superseded after preparation/);
  assert.deepEqual(f.events, ['prepare:th06:retire=false'], 'no lock, write, read or retirement follows invalidation');
  assert.deepEqual(f.completedContexts, []); assert.deepEqual(f.feedback, []);
});

test('ordinary TH09 retains archive directories without importing multiplayer match metadata', async () => {
  const {zipSync,unzipSync}=await import('fflate'),f=fixture();
  const zip=zipSync({'replay/收藏/th9_ud0000.rpy':new Uint8Array([1,2,3]),'replay/收藏/th9_ud0000.json':new TextEncoder().encode('{}')});
  await f.actions.importFile('replay',new File([zip],'folder.zip'),'th09');
  assert.deepEqual(f.stored.get('replay/收藏/th9_ud0000.rpy'),[1,2,3]);assert.equal(f.storedMatches.size,0);
  await f.actions.run('export-replay','th09');const entries=unzipSync(new Uint8Array(f.downloads[0].bytes));
  assert.deepEqual(Object.keys(entries),['replay/收藏/th9_ud0000.rpy']);
});

for (const ready of [false, true]) test(`TH14 superseded ${ready ? 'ready' : 'cold'} file export does not report a failure over its successor`, async () => {
  let cancel;
  const prepareReady = new Promise((_, reject) => {cancel = reject;});
  const f = fixture({ready, prepareReady});
  const pending = f.actions.run('export-save', 'th14');
  cancel(new RuntimeSessionSupersededError());
  await pending;
  assert.equal(f.downloads.length, 0);
  assert.equal(f.decisions.length, 0);
  assert.equal(f.feedback.some(([kind, value]) => kind !== 'toast' || !value.startsWith('file.exportPreparing')), false,
    'retired work must not publish player status, export failure or global error');
  assert.equal(f.events.includes('release:th14'), !ready, 'temporary preparation cleanup remains');
});

for (const error of [new Error('read failed'), Object.assign(new Error('other cancellation'), {name: 'AbortError'})])
test(`TH14 genuine file error remains visible: ${error.message}`, async () => {
  let rejectRead;
  const prepareReady = new Promise((_, reject) => {rejectRead = reject;});
  const f = fixture({prepareReady});
  const pending = f.actions.run('export-save', 'th14');
  rejectRead(error);
  await pending;
  assert(f.feedback.some(([kind, value]) => kind === 'status' && value.includes(error.message)));
  assert(f.feedback.some(([kind, value]) => kind === 'toast' && value.startsWith('file.exportFailed')));
  assert.equal(f.downloads.length, 0);
});


test('海恵堂六份存档统一确认、重启并逐份校验',async()=>{
 const names=['th_kaikeidou01.dat','th_kaikeidou_score00.dat','th_kaikeidou_score10.dat','th_kaikeidou_spell01.dat','th_kaikeidou_spell10.dat','config.txt'];
 const selected=names.map((name,i)=>new File([new Uint8Array([i,4,8])],name));const f=fixture();f.pick(selected);
 await f.actions.run('import-save','thkkd');assert.equal(f.stored.size,6);
 names.forEach((name,i)=>assert.deepEqual(f.stored.get(name),[i,4,8]));
 assert.equal(f.decisions.length,1);assert.equal(f.events.filter(x=>x.startsWith('restart:')).length,1);
 assert.equal(f.events.filter(x=>x.startsWith('read:')).length,6);assert.deepEqual(f.completedContexts,['initial']);assert.ok(f.events.includes('pick-many:.dat,.txt,.zip'));
});

test('海恵堂批量存档在确认和写入前检查文件名与冲突',async()=>{
 const {zipSync}=await import('fflate');
 for(const second of [new File(['x'],'unknown.dat'),new File(['x'],'TH_KAIKEIDOU01.DAT'),new File([zipSync({'th_kaikeidou01.dat':new Uint8Array([7])})],'save.zip')]){
  const f=fixture();await assert.rejects(f.actions.importFiles('save',[new File(['a'],'th_kaikeidou01.dat'),second],'thkkd'));
  assert.equal(f.stored.size,0);assert.equal(f.decisions.length,0);assert.equal(f.events.some(x=>x.startsWith('write:')),false);
 }
});

test('海恵堂批量录像预留空闲名称并保留已有录像',async()=>{
 const f=fixture();f.stored.set('replay/thkkd00.rpy',[9]);f.managerOpen();
 await f.actions.importFiles('replay',[new File([new Uint8Array([1,2])],'same.rpy'),new File([new Uint8Array([3,4])],'same.rpy')],'thkkd');
 assert.equal(f.stored.size,3);assert.deepEqual(f.stored.get('replay/thkkd00.rpy'),[9]);
 assert.deepEqual([...f.stored.values()].filter(x=>x.length===2),[[1,2],[3,4]]);
 assert.equal(f.events.filter(x=>x.startsWith('lock:')).length,1);assert.equal(f.events.filter(x=>x==='manager-refresh').length,1);assert.deepEqual(f.completedContexts,['initial']);
});

test('批量录像含无效文件时不写入任何文件',async()=>{
 const f=fixture();await assert.rejects(f.actions.importFiles('replay',[new File(['a'],'a.rpy'),new File(['b'],'b.txt')],'thkkd'),/file.thkkdChooseReplay/);
 assert.equal(f.stored.size,0);assert.equal(f.events.some(x=>x.startsWith('write:')),false);
});


test('海恵堂原版与扩展录像批量均以 .rpy 保留原字节',async()=>{
 const f=fixture();await f.actions.importFiles('replay',[new File(['native'],'native.rpy'),new File(['extended'],'extended.rpy')],'thkkd');
 assert.deepEqual(f.stored.get('replay/native.rpy'),[...new TextEncoder().encode('native')]);
 assert.deepEqual(f.stored.get('replay/extended.rpy'),[...new TextEncoder().encode('extended')]);
});
