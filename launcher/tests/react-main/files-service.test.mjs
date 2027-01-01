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
function fixture({ready = true, launched = false, confirm = true, corrupt = false, keepHint = false, afterWrite, beforeRead, prepareReady = Promise.resolve(), assertImportOwnership = () => {}, capturePresentation = false, readLocalFiles, onSaveChanged, language = 'ja', product = 'th06'} = {}) {
  const events = [], stored = new Map(), storedMatches = new Map(), downloads = [], feedback = [], decisions = [];
  const state = {ready, launched, language, epoch: ready ? 1 : null,
    game: ready ? product.replace(/mp$/, '') : null,
    runtimeVariant: product.endsWith('mp') ? 'multiplayer' : 'normal'};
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
        if (command === 'write') {
          stored.set(payload.path, [...payload.bytes]);
          if (payload.replayMatch) storedMatches.set(payload.path,payload.replayMatch);
          await afterWrite?.(payload.path, stored);
          return {};
        }
        if (command === 'remove') {if (!keepHint) stored.delete(payload.path); return {};}
        if (command === 'list') return {files: [...stored].map(([path, bytes]) => ({path, size: bytes.length, ...(storedMatches.has(path)?{replayMatch:storedMatches.get(path)}:{})}))};
        beforeRead?.(payload.path);
        if (!stored.has(payload.path)) throw Object.assign(new Error('missing'), {errno: 44});
        return {bytes: corrupt && active > 1 ? [255] : stored.get(payload.path)};
      },
      async restart({sync = true} = {}) {assertCurrent(); events.push(`restart:sync=${sync}`); active++; return access(active);},
      async retire() {assertCurrent(); events.push('retire'); retired = true; state.ready = false; state.launched = false;},
    };
  }
  const actions = createFileActions({
    onSaveChanged,
    captureRead(product) {
      const language = state.language;
      return {
        language, isCurrent: () => state.language === language,
        files: async selection => {
          if (readLocalFiles) return readLocalFiles(product, selection, language);
          return [...stored].flatMap(([path, bytes]) => {
            if (selection && !(typeof selection === 'string' ? path === selection : selection(path, bytes.length))) return [];
            return [{path, size: bytes.length, ...(selection ? {bytes: Uint8Array.from(bytes)} : {})}];
          });
        },
        replays: async () => [...stored].filter(([path])=>path.startsWith('replay/')).map(([path, bytes])=>({
          path, size: bytes.length, bytes: Uint8Array.from(bytes), replayMatch: storedMatches.get(path),
        })),
      };
    },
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
 const f=fixture({launched:true,product});f.stored.set('scoreth15.dat',[1,2,3]);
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
  const f = fixture({product:'th09mp'}), match = {schema:'eagler-touhou/th09-match-replay/1',names:['xxx','abdjfal'],startedAt:1792029600000,frames:7200,winner:1};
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
test('TH09 matches JSON names within the original folder before resolving a Replay slot collision', async () => {
  const {zipSync} = await import('fflate');
  const f = fixture({product: 'th09mp'});
  const match = {schema: 'eagler-touhou/th09-match-replay/1', names: ['P1', 'P2'], startedAt: 100, frames: 600, winner: 1, roundStarts: [0, 120]};
  const metadata = new TextEncoder().encode(JSON.stringify(match));
  f.stored.set('replay/A/th9_01.rpy', [7]);
  const archive = zipSync({
    'replay/A/th9_01.rpyx': Uint8Array.of(1), 'replay/A/TH9_01.JSON': metadata,
    'replay/B/th9_01.rpy': Uint8Array.of(2), 'replay/b/th9_01.json': metadata,
  });
  await f.actions.importFile('replay', new File([archive], 'match.zip'), 'th09mp');
  assert.deepEqual(f.stored.get('replay/A/th9_01.rpy'), [7]);
  assert.deepEqual(f.stored.get('replay/A/th9_ud0000.rpyx'), [1]);
  assert.deepEqual([...f.storedMatches], [['replay/A/th9_ud0000.rpyx', match]]);
});

test('save import flushes active writer then writes/reopens/verifies before success', async () => {
  const f = fixture({launched: true});
  await f.actions.importFile('save', save(), 'th10');
  assert.deepEqual(f.events, ['prepare:th10:retire=true', 'live-sync', 'live-retire', 'lock:th10:normal',
    'list:', 'write:scoreth10.dat', 'restart:sync=false', 'read:scoreth10.dat', 'retire', 'unlock', 'imported:th10']);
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
  const f = fixture({launched: true,product:'th06mp'}); f.stored.set('score.dat', [1, 2]);
  await f.actions.run('export-save', 'th06mp');
  assert.deepEqual(f.events, ['lock:th06:multiplayer', 'sync', 'read:score.dat', 'unlock', 'download']);
  assert.equal(f.state.launched, true);
  assert.deepEqual(f.downloads, [{name: 'score.dat', bytes: [1, 2], mime: 'application/octet-stream'}]);
});
test('cold export never acquires or releases a Runtime', async () => {
  const f = fixture({ready: false}); f.stored.set('score.dat', [1]);
  await f.actions.run('export-save', 'th06');
  assert.deepEqual(f.events, ['download']);
  assert.equal(f.state.ready, false);
});
test('missing committed score offers the original import choice without preparing a Runtime', async () => {
  const f = fixture({ready: false});
  await f.actions.run('export-save', 'th06');
  assert.deepEqual(f.events, ['confirm', 'pick:.dat']);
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
  const replay = new File([Uint8Array.of(8, 0, 255), 'EAGX'], 'th6_01.rpy');
  await f.actions.importFile('replay', replay, 'th06');
  assert.equal(f.events.includes('live-retire'), false);
  assert.equal(f.events[0], 'prepare:th06:retire=false');
  assert.deepEqual(f.stored.get('replay/th6_01.rpy'), [...new Uint8Array(await replay.arrayBuffer())]);
  assert.deepEqual(f.events.slice(-4), ['retire', 'unlock', 'manager-refresh', 'imported:th06']);
});

// SoEW native v1, one input frame, including its checksum.
const soew = Uint8Array.of(
  83, 79, 69, 87, 82, 80, 76, 89, 1, 0, 0, 0, 210, 4, 0, 0,
  0, 1, 1, 2, 3, 0, 0, 0, 1, 0, 0, 0, 179, 40, 118, 128, 0, 0, 0, 0,
);
// TH075, one round with one input. Its eight-byte player name equals the SoEW signature.
const iamp = new Uint8Array(91);
iamp.set(new TextEncoder().encode('SOEWRPLY'));
iamp.set([1, 25], 8);
iamp[14] = iamp[74] = 1;
iamp[78] = 2;

for (const [product, name, first, second] of [
  ['th01', 'match.th01r', 'th01_ud0000.th01r', 'th01_ud0001.th01r'],
  ['th03mp', 'match.th03r', 'th03_ud0000.th03r', 'th03_ud0001.th03r'],
  ['th04', 'match.th04r', 'th04_ud0000.th04r', 'th04_ud0001.th04r'],
  ['hsob', 'Main_replay01.dat', 'Main_replayud0000.dat', 'Main_replayud0001.dat'],
  ['thsss', 'thSSS_01.trpy', 'thSSS_ud0000.trpy', 'thSSS_ud0001.trpy'],
  ['th128', 'th128_01.rpy', 'th128_00.rpy', 'th128_02.rpy'],
  ['th13mp', 'th13mp_01.rpyx', 'th13mp_ud0000.rpyx', 'th13mp_ud0001.rpyx'],
  ['th14mp', 'th14mp_01.rpyx', 'th14mp_ud0000.rpyx', 'th14mp_ud0001.rpyx'],
  ['th16', 'th16_01.rpy', 'th16_ud0000.rpy', 'th16_ud0001.rpy'],
  ['th19mp', 'th19_01.rpy', 'th19_ud0000.rpy', 'th19_ud0001.rpy'],
  ['th20', 'th20_01.rpy', 'th20_ud0000.rpy', 'th20_ud0001.rpy'],
]) {
  test(`${product} imports folders into its one Replay directory without reusing occupied names`, async () => {
    const {zipSync} = await import('fflate');
    const f = fixture({product});
    const bytes = n => new TextEncoder().encode('REPLAY0000' + n);
    const archive = zipSync({['replay/A/' + name]: bytes(1), ['replay/B/' + name]: bytes(2)});
    f.stored.set('replay/' + name, [7]);
    await f.actions.importFile('replay', new File([archive], 'backup.zip'), product);
    assert.deepEqual([...f.stored], [
      ['replay/' + name, [7]], ['replay/' + first, [...bytes(1)]], ['replay/' + second, [...bytes(2)]],
    ]);
  });
}

test('TH05 keeps independent slots in each imported Replay folder', async () => {
  const {zipSync} = await import('fflate');
  const f = fixture({product: 'th05'});
  f.stored.set('replay/A/replay00.rpy', [7]);
  const archive = zipSync({'replay/A/replay00.rpy': Uint8Array.of(1), 'replay/B/replay00.rpy': Uint8Array.of(2)});
  await f.actions.importFile('replay', new File([archive], 'backup.zip'), 'th05');
  assert.deepEqual([...f.stored], [
    ['replay/A/replay00.rpy', [7]], ['replay/A/replay01.rpy', [1]], ['replay/B/replay00.rpy', [2]],
  ]);
});

test('TH05 multiplayer rejects mixed ZIP formats before writing and retries in its own namespace', async () => {
  const {zipSync} = await import('fflate');
  const f = fixture({product: 'th05mp'});
  const send = entries => f.actions.importFile('replay', new File([zipSync(entries)], 'backup.zip'), 'th05mp');
  const key = 'replay/A/th05mp_01.RPY';
  const data = Uint8Array.of(1);
  await assert.rejects(send({[key]: data, 'replay/A/unknown.rpyx': data}), /file.chooseReplay/);
  assert.equal(f.events.some(event => event.startsWith('write:')), false);
  await send({[key]: data});
  await send({[key]: Uint8Array.of(2)});
  assert.deepEqual([...f.stored], [['replay/A/th05mp_01.rpy', [1]], ['replay/A/th05mp_ud0000.rpy', [2]]]);
});

for (const [product, name, foreign] of [
  ['th08mp', 'th8_01.rpyx', 'th8_02.rpy'], ['th11mp', 'th11_01.rpy', 'th11_02.rpyx'],
  ['th12mp', 'th12_mp_01.rpy', 'th12_mp_02.rpyx'], ['th14mp', 'th14mp_01.rpyx', 'th14mp_02.rpy'],
  ['th16', 'th16_01.rpy', 'th16_02.rpyx'], ['th19mp', 'th19_01.rpy', 'th19_02.rpyx'],
  ['th20', 'th20_01.rpy', 'th20_02.rpyx'],
]) {
  test(`${product} checks single and archived files against the same Web formats`, async () => {
    const {zipSync} = await import('fflate');
    const f = fixture({product});
    const data = Uint8Array.of(5);
    const send = (file, bytes) => f.actions.importFile('replay', new File([bytes], file), product);
    await assert.rejects(send(foreign, data), /file.chooseReplay/);
    await assert.rejects(send('mixed.zip', zipSync({[name]: data, [foreign]: data})), /file.chooseReplay/);
    assert.equal(f.events.some(event => event.startsWith('write:')), false);
    await send('backup.zip', zipSync({[name]: data}));
    assert.deepEqual([...f.stored], [['replay/' + name, [5]]]);
  });
}

for (const product of ['th02', 'th02mp', 'th075', 'th075mp']) {
  test(`${product} routes same-name .rep imports before the first write and retries a truncated ZIP`, async () => {
    const {zipSync} = await import('fflate');
    const game = product.replace(/mp$/, '');
    const [own, other] = game === 'th02' ? [soew, iamp] : [iamp, soew];
    const f = fixture({product});
    const importReplay = file => f.actions.importFile('replay', file, product);
    f.stored.set('replay/match.rep', [7]);
    await assert.rejects(importReplay(new File([other], 'match.rep')), /runtime.invalidFileContent/);
    const mixed = zipSync({'a.rep': own, 'z.rep': other});
    await assert.rejects(importReplay(new File([mixed], 'mixed.zip')), /runtime.invalidFileContent/);
    const archive = zipSync({'replay/folder/match.rep': own, 'bonus.REP': own});
    await assert.rejects(importReplay(new File([archive.slice(0, -22)], 'backup.zip')));
    assert.equal(f.events.some(event => event.startsWith('write:')), false);
    assert.deepEqual(f.completedContexts, []);
    await Promise.all([
      importReplay(new File([own], 'match.rep')),
      importReplay(new File([archive], 'backup.zip')),
    ]);
    assert.equal(f.stored.size, 4);
    assert.deepEqual(f.stored.get('replay/match.rep'), [7]);
    for (const name of [`${game}_ud0000.rep`, `${game}_ud0001.rep`, 'bonus.rep']) {
      assert.deepEqual(f.stored.get(`replay/${name}`), [...own]);
    }
    assert.equal(f.completedContexts.length, 2);
    assert.ok(f.events.includes(`lock:${game}:${product.endsWith('mp') ? 'multiplayer' : 'normal'}`));
  });
}

test('a different product file never acquires the Runtime or consumes any Replay slot', async () => {
  const {zipSync} = await import('fflate');
  const f = fixture({product:'th02'});
  const send = (name, bytes) => f.actions.importFile('replay', new File([bytes], name), 'th02');
  await assert.rejects(send('other.th01r', soew), /file.chooseReplay/);
  await assert.rejects(send('rep', soew), /file.chooseReplay/);
  assert.deepEqual(f.events, []);
  await assert.rejects(send('mixed.zip', zipSync({'match.rep':soew, 'other.th01r':soew})), /file.chooseReplay/);
  assert.equal(f.stored.size, 0);
  await send('match.REP', soew);
  assert.deepEqual([...f.stored], [['replay/match.rep', [...soew]]]);
});

test('a later native Replay rejection rolls back the entire fresh prefix before a ZIP retry', async () => {
  const {zipSync} = await import('fflate');
  for (const product of ['th02', 'th075mp']) {
    const data = product === 'th02' ? soew : iamp;
    const archive = new File([zipSync({'a.rep': data, 'b.rep': data, 'z.rep': data})], 'backup.zip');
    let reject = true;
    const f = fixture({product, afterWrite(path, stored) {
      if (reject && path === 'replay/z.rep') {
        stored.delete(path);
        throw new Error('native rejected z.rep');
      }
    }});
    f.managerOpen();
    f.stored.set('replay/a.rep', [7]);
    const importZip = () => f.actions.importFile('replay', archive, product);
    await assert.rejects(importZip(), /native rejected z.rep/);
    assert.deepEqual([...f.stored], [['replay/a.rep', [7]]]);
    assert.deepEqual(f.completedContexts, []);
    assert.ok(!f.events.some(event => /^(retire|restart|manager-refresh)/.test(event)));
    reject = false;
    await importZip();
    assert.equal(f.stored.size, 4);
    assert.deepEqual(f.stored.get('replay/a.rep'), [7]);
    assert.equal(f.completedContexts.length, 1);
  }
});

test('Replay cleanup leaves changed and unacknowledged destinations alone', async () => {
  const {zipSync} = await import('fflate');
  const data = Uint8Array.of(2);
  const zip = zipSync({'th6_01.rpy': data, 'th6_02.rpy': data, 'th6_03.rpy': data});
  const f = fixture({afterWrite(path, stored) {
    if (path === 'replay/th6_03.rpy') {
      stored.set('replay/th6_02.rpy', [9]);
      throw new Error('concurrent destination');
    }
  }});
  await assert.rejects(f.actions.importFile('replay', new File([zip], 'backup.zip'), 'th06'), /concurrent destination/);
  assert.deepEqual([...f.stored], [['replay/th6_02.rpy', [9]], ['replay/th6_03.rpy', [2]]]);
});

test('Replay cleanup reports failed reads and stops when a newer session owns the files', async () => {
  const {zipSync} = await import('fflate');
  const data = Uint8Array.of(2);
  const zip = zipSync({'th6_01.rpy': data, 'th6_02.rpy': data, 'th6_03.rpy': data});
  for (const stale of [false, true]) {
    const f = fixture({
      afterWrite(path, stored) {
        if (path === 'replay/th6_03.rpy') {stored.delete(path); throw new Error('bad replay');}
      },
      beforeRead(path) {
        if (path === 'replay/th6_02.rpy') throw stale ? new RuntimeSessionSupersededError() : new Error('read failed');
      },
    });
    await assert.rejects(f.actions.importFile('replay', new File([zip], 'backup.zip'), 'th06'),
      stale ? RuntimeSessionSupersededError : /bad replay[\s\S]*replay.deleteFailed.*read failed/);
    assert.equal(f.stored.has('replay/th6_01.rpy'), stale);
    assert.equal(f.stored.has('replay/th6_02.rpy'), true);
    assert.deepEqual(f.completedContexts, []);
  }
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

for (const action of ['settings','manager']) for (const change of ['launch','language']) {
  test(`${action} discards a delayed local read after ${change}, including a missing file`, async () => {
    for (const missing of [false, true]) {
      const read = Promise.withResolvers();
      const f = fixture({ready:false,readLocalFiles:()=>read.promise});
      const pending = action === 'settings' ? f.actions.run('export-save','th07') : f.actions.manage('th07','download','score.dat');
      if (change === 'launch') Object.assign(f.state,{epoch:3,ready:true,launched:true,game:'th07',runtimeVariant:'normal'});
      else f.state.language = 'lang_zh-hans';
      read.resolve(missing ? [] : [{path:'score.dat',size:1,bytes:Uint8Array.of(42)}]);
      if (action === 'manager') await assert.rejects(pending,RuntimeSessionSupersededError);
      else await pending;
      assert.deepEqual(f.events,[]);
      assert.equal(f.downloads.length,0);
      assert.equal(f.feedback.some(([kind,value])=>kind!=='toast'||!value.startsWith('file.exportPreparing')),false);
    }
  });
}

for (const error of [new Error('read failed'), Object.assign(new Error('other cancellation'), {name: 'AbortError'})])
test(`TH14 genuine file error remains visible: ${error.message}`, async () => {
  let rejectRead;
  const prepareReady = new Promise((_, reject) => {rejectRead = reject;});
  const f = fixture({ready:false,readLocalFiles:()=>prepareReady});
  const pending = f.actions.run('export-save', 'th14');
  rejectRead(error);
  await pending;
  assert(f.feedback.some(([kind, value]) => kind === 'status' && value.includes(error.message)));
  assert(f.feedback.some(([kind, value]) => kind === 'toast' && value.startsWith('file.exportFailed')));
  assert.equal(f.downloads.length, 0);
});

test('a delayed missing-file choice cannot import over a newer game', async () => {
  const choice = Promise.withResolvers();
  const f = fixture({ready:false,confirm:choice.promise});
  f.pick(save());
  const pending = f.actions.run('export-save','th07');
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(f.events,['confirm']);
  Object.assign(f.state,{epoch:2,ready:true,launched:true,game:'th07'});
  choice.resolve(true);
  await pending;
  assert.deepEqual(f.events,['confirm']);
  assert.equal(f.state.launched,true);
});

test('an unrelated running game is never closed or used to export a namesake score', async () => {
  const f = fixture({product:'th07mp',launched:true,readLocalFiles:async(product,path)=>{
    assert.equal(product,'th07');assert.equal(path,'score.dat');
    return [{path,size:1,bytes:Uint8Array.of(7)}];
  }});
  f.stored.set('score.dat',[8]);
  await f.actions.run('export-save','th07');
  assert.deepEqual(f.events,['download']);
  assert.deepEqual(f.downloads[0].bytes,[7]);
  assert.equal(f.state.launched,true);
});

for (const action of ['settings','manager']) for (const change of ['launch','language']) {
  test(`${action} discards the imported file if ${change} changed while the picker was open`, async () => {
    const picker = Promise.withResolvers();
    const f = fixture({product:'th07', ready:false});
    f.pick(picker.promise);
    const pending = action === 'settings' ? f.actions.run('import-save','th07') : f.actions.manage('th07','import');
    await Promise.resolve();
    assert.ok(f.events.some(event => event.startsWith('pick:')));
    if (change === 'launch') Object.assign(f.state, {epoch:3, ready:true, launched:true, game:'th07'});
    else f.state.language = 'lang_zh-hans';
    picker.resolve(new File([Uint8Array.of(1)],'score.dat'));
    if (action === 'manager') await assert.rejects(pending, RuntimeSessionSupersededError);
    else await pending;
    assert.ok(!f.events.some(event => event.startsWith('prepare:')));
    assert.equal(f.stored.size, 0);
  });
}

test('a held file read cannot replace the new Player while save import is being validated', async () => {
  const f = fixture({ready:false, product:'th07'}), read = Promise.withResolvers();
  const file = save();
  file.arrayBuffer = () => read.promise;
  const pending = f.actions.importFile('save',file,'th07');
  await Promise.resolve();
  Object.assign(f.state, {epoch:4, ready:true, launched:true, game:'th07'});
  read.resolve(Uint8Array.of(99).buffer);
  await assert.rejects(pending,RuntimeSessionSupersededError);
  assert.deepEqual(f.events,[]);
  assert.equal(f.state.launched,true);
});

test('an empty save ZIP cannot retire a running player or overwrite a checkpoint', async () => {
  const {zipSync} = await import('fflate');
  const f = fixture({launched:true,product:'th15'});
  f.stored.set('autosave/save0_0.dat',[1,2]);
  const archive = zipSync({'autosave/save0_0.dat':new Uint8Array()});
  await assert.rejects(f.actions.importFile('save',new File([archive],'bad.zip'),'th15'),/file.emptyImport/);
  assert.deepEqual(f.events,[]);
  assert.deepEqual(f.stored.get('autosave/save0_0.dat'),[1,2]);
  assert.equal(f.state.launched,true);
});

for (const product of ['th10','th10mp']) {
  test(product + ' default Chinese import and export use the game score, preserving the legacy file', async () => {
    const f = fixture({product,language:'lang_zh-hans'});
    f.stored.set('scoreth10.dat',[1]);
    f.stored.set('scoreth10c.dat',[2]);
    await f.actions.run('export-save',product);
    assert.equal(f.downloads[0].name,'scoreth10.dat');
    assert.deepEqual(f.downloads[0].bytes,[1]);
    await f.actions.importFile('save',save(),product);
    assert.deepEqual(f.stored.get('scoreth10.dat'),[3,7,9]);
    assert.deepEqual(f.stored.get('scoreth10c.dat'),[2]);
    assert.ok(f.events.includes('read:scoreth10.dat'));
    assert.equal(f.events.some(event => event.endsWith(':scoreth10c.dat')),false);
  });
  test(product + ' old Chinese score is available only through explicit file management', async () => {
    const f = fixture({product,language:'lang_zh-hans',confirm:false});
    f.stored.set('scoreth10c.dat',[2]);
    await f.actions.run('export-save',product);
    assert.equal(f.downloads.length,0);
    await f.actions.manage(product,'download','scoreth10c.dat');
    assert.equal(f.downloads[0].name,'scoreth10c.dat');
    assert.deepEqual(f.downloads[0].bytes,[2]);
    await f.actions.importFile('save',save(),product);
    assert.deepEqual(f.stored.get('scoreth10.dat'),[3,7,9]);
    assert.deepEqual(f.stored.get('scoreth10c.dat'),[2]);
  });
}

test('file manager verifies the written config after reopening before reporting success', async () => {
  const f = fixture({corrupt:true});
  f.pick(new File([Uint8Array.of(1,2,3)],'config.dat'));
  await assert.rejects(f.actions.manage('th06','import'),/file.saveVerifyFailed/);
  assert.ok(f.events.includes('read:config.dat'));
  assert.equal(f.events.at(-1),'release:th06');
});

test('a failed delete readback cannot refresh statistics as if the score was removed',async()=>{
  const changed=[];
  const f=fixture({product:'th10',keepHint:true,onSaveChanged:product=>changed.push(product)});
  f.stored.set('scoreth10c.dat',[1]);
  await assert.rejects(f.actions.manage('th10','delete','scoreth10c.dat'),/runtime.invalidFileEntry/);
  assert.deepEqual(changed,[]);
  assert.deepEqual(f.stored.get('scoreth10c.dat'),[1]);
});

for (const [kind, product, target] of [
  ['save', 'th07', 'score.dat'],
  ['save', 'th10mp', 'scoreth10.dat'],
  ['hint', 'th10', 'hint/hint_user.txt'],
  ['manager', 'th06', 'th06.cfg'],
]) {
  for (const problem of ['quota', 'truncated', 'creation']) {
    test(`${product} restores a single ${kind} after ${problem} and accepts a retry`, async () => {
      let failed = false;
      const changed = [];
      const f = fixture({product, language: 'lang_zh-hans', onSaveChanged: game => changed.push(game),
        afterWrite(path, stored) {
          if (failed) return;
          failed = true;
          if (problem === 'truncated') stored.set(path, [3]);
          else throw new DOMException('disk full', 'QuotaExceededError');
        },
      });
      const original = new Map([['other.dat', [33]]]);
      if (product === 'th10mp') original.set('scoreth10c.dat', [17, 32]);
      if (problem !== 'creation') original.set(target, [0, 255, 4]);
      for (const [path, data] of original) f.stored.set(path, [...data]);
      const file = new File([Uint8Array.of(3, 7, 9)], target.split('/').at(-1));
      function submit() {
        if (kind !== 'manager') return f.actions.importFile(kind, file, product);
        f.pick(file);
        return f.actions.manage(product, 'import');
      }
      await assert.rejects(submit(), problem === 'truncated' ? /file.saveVerifyFailed/ : {name:'QuotaExceededError'});
      assert.deepEqual(f.stored, original);
      assert.deepEqual(changed, []);
      assert.deepEqual(f.completedContexts, []);
      assert.ok(!f.events.some(event => event.endsWith(':other.dat')));
      await submit();
      assert.deepEqual(f.stored, new Map([...original, [target, [3, 7, 9]]]));
      if (product === 'th10mp') assert.ok(!f.events.some(event => event.endsWith(':scoreth10c.dat')));
      assert.deepEqual(changed, kind === 'save' ? [product] : []);
    });
  }
}

async function saveZip(entries) {
  const {zipSync} = await import('fflate');
  const archive = zipSync(Object.fromEntries(entries.map(([path, data]) => [path, Uint8Array.from(data)])));
  return new File([archive], 'backup.zip');
}

for (const product of ['th15', 'th15mp', 'hsob']) {
  const [score, created, replaced, unrelated] = product === 'hsob'
    ? ['Package_common_SaveData.dat', 'config.dat', 'Package_common_Config.dat', 'Package_common_Other.dat']
    : ['scoreth15.dat', 'autosave/save0_0.dat', 'autosave/save0_1.dat', 'autosave/save3_4.dat'];
  for (const problem of ['quota', 'truncated']) {
    test(`${product} restores an interrupted archive after ${problem}, including the last attempted file`, async () => {
      let failed = false;
      const changed = [];
      const f = fixture({product, onSaveChanged:game => changed.push(game), afterWrite(path, stored) {
        if (path !== replaced || failed) return;
        failed = true;
        // Like FS.writeFile followed by an unsuccessful sync, the failing
        // command has already changed the file when its promise rejects.
        if (problem === 'quota') throw new DOMException('Storage full', 'QuotaExceededError');
        stored.set(path, stored.get(path).slice(1));
      }});
      const original = new Map([[score,[0,255,4]], [replaced,[7,8]], [unrelated,[11]]]);
      for (const [path, data] of original) f.stored.set(path, [...data]);
      const file = await saveZip([[score,[9,1]], [created,[5]], [replaced,[2,3,4]]]);
      await assert.rejects(f.actions.importFile('save', file, product),
        problem === 'quota' ? {name:'QuotaExceededError'} : /file.saveVerifyFailed/);
      assert.ok(failed);
      assert.deepEqual(f.stored, original);
      assert.equal(f.events.some(event => event.endsWith(':' + unrelated)), false);
      assert.deepEqual(f.completedContexts, []);
      assert.deepEqual(changed, []);
      assert.equal(f.events.includes('retire'), false);
      assert.equal(f.feedback.some(([, text]) => text.startsWith('file.importedRestart')), false);
    });
  }
}

test('a backup read failure leaves every archive target untouched', async () => {
  const f = fixture({product:'th15',beforeRead(path) {
    if (path === 'autosave/save0_0.dat') throw Error('unreadable original');
  }});
  f.stored.set('scoreth15.dat', [1]);
  f.stored.set('autosave/save0_0.dat', [2]);
  const file = await saveZip([['scoreth15.dat',[9]], ['autosave/save0_0.dat',[8]]]);
  await assert.rejects(f.actions.importFile('save',file,'th15'), /unreadable original/);
  assert.deepEqual(f.events.filter(event => /^(write|remove):/.test(event)), []);
  assert.deepEqual([...f.stored], [['scoreth15.dat',[1]], ['autosave/save0_0.dat',[2]]]);
});

test('an archive losing ownership between writes undoes only the files it attempted', async () => {
  const f = fixture({product:'th15', afterWrite(path) {
    if (path === 'autosave/save0_0.dat') f.state.language = 'lang_zh-hans';
  }});
  f.stored.set('scoreth15.dat', [1]);
  const file = await saveZip([['scoreth15.dat',[9]], ['autosave/save0_0.dat',[8]], ['autosave/save0_1.dat',[3]]]);
  await assert.rejects(f.actions.importFile('save',file,'th15'), RuntimeSessionSupersededError);
  assert.deepEqual([...f.stored], [['scoreth15.dat',[1]]]);
  assert.equal(f.events.some(event => event.endsWith(':autosave/save0_1.dat')), false);
  assert.equal(f.events.filter(event => event.startsWith('lock:')).length, 1);
  assert.deepEqual(f.completedContexts, []);
});

test('an incomplete restore reports the write error and still attempts the other originals', async () => {
  const failed = Error('checkpoint write failed'), recovery = Error('checkpoint restore failed');
  let writes = 0;
  const f = fixture({product:'th15', afterWrite(path, stored) {
    if (path !== 'autosave/save0_0.dat') return;
    if (++writes === 1) throw failed;
    stored.set(path, [0]);
    throw recovery;
  }});
  f.stored.set('scoreth15.dat', [1]);
  f.stored.set('autosave/save0_0.dat', [2]);
  const file = await saveZip([['scoreth15.dat',[9]], ['autosave/save0_0.dat',[8]]]);
  await assert.rejects(f.actions.importFile('save',file,'th15'), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, failed);
    assert.ok(error.errors.includes(recovery));
    assert.match(error.message, /file.saveVerifyFailed/);
    return true;
  });
  assert.deepEqual(f.stored.get('scoreth15.dat'), [1]);
  assert.deepEqual(f.completedContexts, []);
});
