import {authoredSourcesPlugin} from './authored-sources.mjs';
/** SYNTHETIC Runtime service boundary. No browser, engine, save durability or
 * first rendered pixel claim. Main app:4241–4289,5948–5983 and unchanged
 * runtime-session/generation-lease/preparation tests supply the expectations.
 */
import {test, vi, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {IDBFactory, forceCloseDatabase} from 'fake-indexeddb';
import {roomSaveBackend, soloSaveBackend} from '../../../common/browser/save-sync.mjs';
import {retainPackageGeneration} from '../../package/package-store.mjs';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {verifyTh128MultiplayerParent} from './th128-multiplayer-owner.integration.mjs';
const project = fileURLToPath(new URL('../../', import.meta.url));
import {origin, baseUrl, flush, managedPlan, runtimeFixture} from './runtime-service-fixture.mjs';
let work, owners; const fixtures = [];
before(async () => {
  await mkdir(resolve(project, '.cache'), {recursive: true}); work = await mkdtemp(resolve(project, '.cache/react-main-runtime-'));
  const outfile = resolve(work, 'actual-service.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export {reserveSaveWriter} from './app/services/runtime-save.ts';
    export {createRuntimeService, RuntimeWaitTimeoutError} from './app/services/runtime.ts';
    export {prepareGame} from './app/services/game-preparation.ts';
    export {readManagedRuntimeData} from './src/launcher/runtime-preparation.mts';
    export {RUNTIME_EPOCH_QUERY_PARAMETER} from './src/contracts/runtime-protocol.mts';
    export {PRODUCT_GAMES, PRODUCT_IDS, gameIdForProduct, multiplayerConfigForProduct, productEnabledForBuild} from './src/contracts/product-catalog.mts';
    export {buildMultiplayerRuntimeOptions} from './src/launcher/multiplayer-runtime-options.mts';
    export {validateSiteManifest} from './src/contracts/site-manifest.mts';
  `}, outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent',
    plugins: [authoredSourcesPlugin(project)],
  }); owners = await import(pathToFileURL(outfile).href);
});
afterEach(async () => {for (const fixture of fixtures.splice(0)) {await fixture.service.close({discardUnsaved: true}); fixture.service.dispose(); assert.equal(fixture.timers.pending.size, 0);}});
after(async () => {if (work) await rm(work, {recursive: true, force: true});});

test('TH128 multiplayer preview owns a pinned local program, package and room lifecycle', async () => {
  await verifyTh128MultiplayerParent(owners);
});

test('spectator gameplay rejects input and its authenticated native result menu owns local input',async()=>{
  const f=fixture();await f.prepare(managedPlan('th11',{netplayMode:'lan',netplaySpectator:true}));
  const launch=f.service.launch();f.ack('launch');await launch;
  assert.equal(f.service.getInputContext().spectator,true);
  assert.equal(f.service.postInput('keyboard',{code:'KeyZ',down:true}),false);
  f.event('runtime-info',{spectatorMenu:true});
  assert.equal(f.service.getInputContext().spectator,false);
  assert.equal(f.service.getSnapshot().spectator,true,'local menus retain their observer role');
  assert.equal(f.service.postInput('keyboard',{code:'KeyZ',down:true}),true);
  f.event('runtime-info',{spectatorMenu:false});
  assert.equal(f.service.getInputContext().spectator,true);
  assert.equal(f.service.postInput('keyboard',{code:'KeyZ',down:true}),false);
});
const hash = 'a'.repeat(64);
function directPlan(game = 'th06', options = {}) {
  const entry = `runtime/${game}/${game}.html`;
  const gameInfo = {runtime: entry, gameData: {path: owners.PRODUCT_GAMES[game].package.dataTarget.slice(1), bytes: 1, sha256: hash,
    version: `sha256-${hash}`, layout: `sha256-${'b'.repeat(64)}`}, music: {midi: {files: []}}};
  if (game === 'th06' || game === 'th07') Object.assign(gameInfo.gameData, {path:game+'.data', bytes:game==='th06'?8064942:23829135,
    layout:game==='th06'?'sha256-76aa8caba0fe81153fb27d4f46ab2bbb37288526fc3507b98702687c949d6e00':'sha256-4b437bfce0ee44c23ab95d7ede7a00cfefdf980df10a006c6e2ab9875c183433'});
  return {game, runtimeVariant: 'normal', generation: null, entry, publishedRuntime: false,
    directPreloadHost: {schema: 'eagler-touhou/site-manifest/1', protocol: 'eagler-touhou/1', profile: 'web-validation-test',
      shared: {resourceMode: 'hosted', vanillaFont: 'msgothic.ttc', unicodeFont: 'unifont.otf'}, games: {[game]: gameInfo}},
    configure: {music: 'none', options}};
}
function fixture(options) {
  const result = runtimeFixture(owners, options);
  fixtures.push(result);
  return result;
}

test('Runtime uses the ordinary Host entry and shared Runtime generation URL', async () => {
  const codeRequests = [];
  const f = fixture({async prepareCode(entry, options) {
    codeRequests.push({entry, options});
    return {url: `${baseUrl}runtime/th10/${hash}/th10.html`, generation: hash};
  }});
  const preparing = f.service.prepare(managedPlan());
  await vi.waitFor(() => assert.ok(f.navigations.some(url => url.startsWith(baseUrl))));
  assert.deepEqual(codeRequests.map(request => request.entry), [baseUrl + 'runtime/th10/th10.html']);
  const navigation = f.navigations.find(url => url !== 'about:blank');
  assert.ok(navigation.startsWith(baseUrl));
  assert.equal(new URL(navigation).pathname.includes('/beta/'), false);
  f.event('ready'); await flush(); f.ack('configure'); await preparing;
  assert.equal(f.service.getSnapshot().source, navigation);
});

for (const cleanupFails of [false, true]) test(`game check preserves its original failure${cleanupFails ? ' together with failed frame retirement' : ''} and releases its owner`, async () => {
  const f=fixture(), plan=managedPlan(); plan.runtimeVariant='multiplayer';
  const primary=new Error('check callback failed'), replace=f.runtime.location.replace;
  const check=f.service.checkMultiplayer(plan,new AbortController().signal,()=>{
    if(cleanupFails) f.runtime.location.replace=url=>{if(url==='about:blank')throw new Error('blocked check cleanup');replace(url);};
    throw primary;
  });
  const rejected=assert.rejects(check,error=>{
    if(!cleanupFails){assert.equal(error,primary);return true;}
    assert.equal(error.name,'AggregateError');assert.equal(error.cause,primary);assert.equal(error.errors[0],primary);
    assert.match(error.errors[1].message,/blocked check cleanup/);assert.match(error.message,/check callback failed.*blocked check cleanup/);return true;
  });
  try {
    await flush(); f.event('ready'); await flush(); f.ack('configure'); await rejected;
    if(cleanupFails) assert.match(f.service.getSnapshot().closeError,/blocked check cleanup/);
  } finally {f.runtime.location.replace=replace;}
  await f.service.close({discardUnsaved:true});
  const retry=f.service.checkMultiplayer(plan,new AbortController().signal,()=>{throw primary;});
  const retried=assert.rejects(retry,error=>error===primary);
  await flush();f.event('ready');await flush();f.ack('configure');await retried;
});

test('runtime: worker downloads share document network accounting and cannot survive cancellation', async () => {
  const states=[];let report,release;
  const f=fixture({onNetworkChange:value=>states.push(value),async prepareCode(_entry,options){
    report=options.onProgress;
    report({path:'runtime/th10/'+hash+'/game.wasm',phase:'requesting',loaded:0,total:5});
    await new Promise(resolve=>{release=resolve;});
    return {url:baseUrl+'runtime/th10/'+hash+'/game.html',generation:hash};
  }});
  const preparing=f.service.prepare(managedPlan());await flush();
  assert.equal(states.at(-1).count,1);assert.equal(states.at(-1).active[0].kind,'runtime');
  report({path:'runtime/th10/'+hash+'/game.wasm',phase:'receiving',loaded:2,total:5});
  assert.equal(states.at(-1).loaded,2);assert.equal(states.at(-1).count,1);
  f.service.cancel();assert.equal(states.at(-1).count,0);
  report({path:'runtime/th10/'+hash+'/game.wasm',phase:'receiving',loaded:4,total:5});
  assert.equal(states.at(-1).count,0,'late progress cannot revive the retired Runtime');
  release();await assert.rejects(preparing,/SUPERSEDED/);
});

test('TH12: fonts use acknowledged resource messages before configure without global Module/FS',async()=>{
  const bytes=new Uint8Array([4,5,6]).buffer;
  const f=fixture({async readResource(){return {buffer:bytes,path:'/unifont.otf'};}}),plan=managedPlan('th12');
  plan.generation.descriptor.files.font={source:'shared/unifont.otf',target:'/unifont.otf',bytes:3,revision:'font-r1'};
  plan.generation.files.font={objectId:'font-object',revision:'font-r1'};plan.resourceFileIds=['font'];
  const pending=f.service.prepare(plan);await flush();f.event('ready');await flush();
  assert.equal(f.outbound.some(message=>message.command==='configure'),false);
  await vi.waitFor(()=>assert.ok(f.outbound.find(message=>message.command==='resources')));
  const resource=f.outbound.find(message=>message.command==='resources');assert.ok(resource);
  const url=resource.resources[0].url;assert.equal(await (await fetch(url)).arrayBuffer().then(value=>new Uint8Array(value).join(',')),'4,5,6');
  assert.equal(f.runtime.FS,undefined);assert.equal(f.runtime.Module,undefined);
  f.ack('resources');await flush();assert.equal(f.outbound.at(-1).command,'configure');
  f.ack('configure');await pending;await assert.rejects(fetch(url));
  assert.equal(f.service.getSnapshot().phase,'prepared');
});

test('room preload: binding a run reuses the epoch/DATA and retains the prepared resource payload', async () => {
  const f = fixture(), plan = managedPlan();
  plan.runtimeVariant = 'multiplayer'; plan.entry = 'runtime/th10/th10mp.html';
  plan.configure.options = {touchEnabled: true, gameLanguage: 'en'};
  plan.configure.runtimePack = {schema: 'prepared-language-fixture', files: [{path: '/thcrap/th10/msg.bin', bytes: new Uint8Array([1, 2])}]};
  await f.prepare(plan);
  const before = f.service.getSnapshot(), navigations = f.navigations.length, reads = f.dataReads.length;
  const configure = f.service.configurePreparedRoom(before.epoch, {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/?run=7', netplayPlayer: 1});
  await flush(); const wire = f.ack('configure'); await configure;
  assert.equal(f.service.getSnapshot().epoch, before.epoch);
  assert.equal(f.navigations.length, navigations); assert.equal(f.dataReads.length, reads);
  assert.equal(wire.options.touchEnabled, true); assert.equal(wire.options.netplayPlayer, 1);
  assert.deepEqual(wire.runtimePack, plan.configure.runtimePack, 'legacy configure must retain the prepared language payload');
  assert.deepEqual(wire.resources, []); assert.deepEqual(wire.sharedResources, []);
  const launch = f.service.launch(); await flush(); f.ack('launch'); await launch;
  assert.equal(f.service.getLauncherControlContext().options.netplayPlayer, 1);
  await assert.rejects(f.service.configurePreparedRoom(before.epoch, {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid'}));
});

test('TH12 multiplayer inspects an empty replay viewer before playback presents a frame', async () => {
  const f = fixture(), plan = managedPlan('th12', {replayViewer: true});
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn: true});
  const launching = f.service.launch({awaitFirstFrame: true});
  const launch = f.ack('launch');
  await flush();
  f.timers.advance(125_000);
  const snapshot = await launching;
  assert.equal(snapshot.launched, true);
  assert.equal(snapshot.firstFrame, false);
  assert.equal(f.service.getSnapshot().firstFrameTimedOut, false);

  const inspection = f.service.send('playback', {action: 'inspect', path: 'replay/th12_mp_01.rpy'});
  const description = {mode: 'multiplayer', stages: [{id: 1, label: 'Stage 1', frames: 100}]};
  assert.equal(f.ack('playback', {description}).action, 'inspect');
  assert.deepEqual((await inspection).description, description);
  f.event('first-frame', {launchSerial: launch.launchSerial});
  assert.equal(f.service.getSnapshot().firstFrame, true);
});

for (const tagged of [true, false]) test(`TH09 ${tagged ? 'tagged' : 'legacy'} match reports stay with a live launch`, async () => {
  const f = fixture();
  const plan = managedPlan('th09', {netplayMode: 'lan', netplayPlayer: 0, netplayUrl: 'wss://relay.invalid/?room=th09mp-1234&run=2&player=0'});
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn: true, matchLaunchSerial: !tagged});
  const previous = f.service.launch();
  const retired = f.ack('launch');
  await previous;
  f.event('exit', {status: 'success', launchSerial: retired.launchSerial});
  assert.equal(f.service.getSnapshot().phase, 'exited');
  await f.prepare(plan, {roomReturn: true, ...(tagged ? {matchLaunchSerial: true} : {})});
  const launch = f.service.launch();
  const {launchSerial} = f.ack('launch');
  await launch;
  const match = {th09Match: {start: 0, frames: 120, winner: 1}};
  const reports = () => f.eventContexts.filter(({message}) => message.th09Match).length;
  assert.equal(launchSerial, retired.launchSerial);
  f.event('runtime-info', {...match, launchSerial, epoch: retired.epoch});
  f.event('exit', {status: 'success', launchSerial, epoch: retired.epoch});
  assert.equal(f.service.getSnapshot().launched, true);
  assert.equal(reports(), 0, 'a replacement document may reuse the same launch number');
  f.event('runtime-info', {...match, launchSerial: String(launchSerial)});
  assert.equal(reports(), 0, 'a serial must be a number');
  f.event('runtime-info', match);
  assert.equal(reports(), tagged ? 0 : 1);
  f.event('runtime-info', {...match, launchSerial});
  assert.equal(reports(), tagged ? 1 : 2);
  f.event('room-menu', {launchSerial});
  await flush();
  f.ack('configure');
  await flush();
  assert.equal(f.service.getSnapshot().roomPreview, true);
  f.event('runtime-info', match);
  f.event('runtime-info', {...match, launchSerial});
  f.event('exit', {status: 'success', launchSerial});
  assert.equal(reports(), tagged ? 1 : 2);
  assert.equal(f.service.getSnapshot().roomPreview, true, 'run-scoped callbacks end with the run');
  f.event('exit', {status: 'success'});
  assert.equal(f.service.getSnapshot().phase, 'exited', 'the document itself can still exit');
});

test('room return keeps the same engine, synchronizes first and rejects first frames from an older launch', async () => {
  const f=fixture(), plan=managedPlan();plan.runtimeVariant='multiplayer';
  plan.configure.language='lang_zh-hans';
  await f.prepare(plan,{roomReturn:true});
  const epoch=f.service.getSnapshot().epoch,document=f.runtime.document,navigations=f.navigations.length,reads=f.dataReads.length;
  let previousSerial=0;
  for(let attempt=0;attempt<3;attempt++){
    const configuring=f.service.configurePreparedRoom(epoch,{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=7',netplaySpectator:true});
    await flush();assert.equal(f.ack('configure').language,'lang_zh-hans');await configuring;
    const launching=f.service.launch({awaitFirstFrame:true});await flush();const launched=f.ack('launch');
    if(previousSerial){const events=f.eventContexts.length;f.event('first-frame',{launchSerial:previousSerial});f.event('room-menu',{launchSerial:previousSerial});assert.equal(f.service.getSnapshot().firstFrame,false);assert.equal(f.eventContexts.length,events,'old launch events never reach presentation owners');}
    f.event('first-frame',{launchSerial:launched.launchSerial});await launching;previousSerial=launched.launchSerial;
    const returning=f.service.returnToRoom();await flush();
    assert.equal(f.outbound.filter(m=>m.command==='return-room').length,attempt,'native menu waits for save sync');
    f.ack('sync');await flush();f.ack('return-room',{presented:true});await flush();
    assert.equal(f.service.getSnapshot().phase,'configuring');
    assert.equal(f.service.getInputContext().launched,false,'menu input waits for Runtime option restoration');
    const restored=f.ack('configure');
    assert.equal(restored.language,'lang_zh-hans');assert.equal(restored.runtimePack,undefined);
    assert.equal(restored.options.netplayMode,undefined,'the actual Runtime receives local menu options');
    assert.equal(restored.options.netplaySpectator,undefined);
    assert.deepEqual(restored.resources,[]);assert.deepEqual(restored.runtimeResources,[]);assert.deepEqual(restored.sharedResources,[]);
    await returning;
    const current=f.service.getSnapshot();assert.equal(current.phase,'prepared');assert.equal(current.roomPreview,true);
    assert.equal(current.launched,false);assert.equal(current.spectator,false);assert.equal(current.epoch,epoch);
    assert.equal(f.runtime.document,document);assert.equal(f.navigations.length,navigations);assert.equal(f.dataReads.length,reads);
    assert.equal(f.service.getLauncherControlContext().options.netplayMode,undefined);
  }
});

test('an agreed room verifies the retained program before navigation and again before configuration', async () => {
  const other = 'b'.repeat(64), entry = baseUrl + '__runtime/' + hash + '/entry.html';
  const plan = {...managedPlan('th08'),runtimeVariant:'multiplayer',multiplayerProgram:{generation:hash,agreed:true}};
  const options = [], f = fixture({async prepareCode(_entry, input) {
    options.push(input);
    return {url:entry, generation:hash};
  }});
  await f.prepare(plan, {roomReturn:true});
  assert.equal(options[0].requireCurrent, true);
  assert.equal(options[0].agreedRoom, true);
  assert.equal(options[0].expectedGeneration, hash);
  const epoch = f.service.getSnapshot().epoch, sends = f.outbound.length;
  const configure = query => f.service.configurePreparedRoom(epoch, {
    netplayMode:'lan',netplayPlayer:0,netplayUrl:'wss://relay.invalid/?room=th08mp-1234&run=7' + query,
  });
  for (const query of ['', '&runtimeGeneration=' + other, '&runtimeGeneration=' + hash + '&runtimeGeneration=' + other])
    await assert.rejects(configure(query), /runtimeVersionMismatch/);
  assert.equal(f.outbound.length, sends, 'the incorrect program did not receive a configuration');
  const correct = configure('&runtimeGeneration=' + hash);
  await flush();
  f.ack('configure');
  await correct;
  assert.equal(f.service.getSnapshot().codeGeneration, hash);
});

test('a mismatched room selector result never loads the wrong program', async () => {
  const other = 'b'.repeat(64);
  const f = fixture({async prepareCode() {
    return {url:baseUrl + '__runtime/' + other + '/entry.html', generation:other};
  }});
  const plan = {...managedPlan('th10'),runtimeVariant:'multiplayer',multiplayerProgram:{generation:hash,agreed:true}};
  const pending = f.service.prepare(plan);
  const rejected = assert.rejects(pending, /runtimeVersionMismatch/);
  await flush();
  assert.equal(f.navigations.some(url => url.includes(other)), false);
  await rejected;
  assert.equal(f.dataReads.length, 0);
});

test('a reused room engine ignores both receipts from a cancelled launch and only hands over once', async () => {
  const f = fixture(), plan = managedPlan();
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn: true});
  const epoch = f.service.getSnapshot().epoch;
  const begin = async () => {
    const prepare = f.service.configurePreparedRoom(epoch, {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/', netplayPlayer: 0});
    await flush(); f.ack('configure'); await prepare;
    let check, accept;
    const launch = f.service.launch({waitForRoomPath: current => {
      check = current;
      return new Promise(resolve => {accept = resolve;});
    }});
    await flush(); const {launchSerial} = f.ack('launch'); await flush();
    assert.ok(check());
    assert.equal(f.service.getSnapshot().launched, true);
    assert.equal(f.service.getInputContext().launched, false);
    return {launch, launchSerial, check, accept};
  };
  const old = await begin();
  const cancelled = assert.rejects(old.launch, /SUPERSEDED/);
  f.event('room-menu', {launchSerial: old.launchSerial});
  await cancelled;
  assert.equal(old.check(), false);
  await flush(); f.ack('configure'); await flush();
  const current = await begin();
  old.accept();
  f.event('first-frame', {launchSerial: old.launchSerial});
  await flush();
  assert.equal(f.service.getSnapshot().firstFrame, false);
  assert.equal(f.service.getInputContext().launched, false);
  f.event('first-frame', {launchSerial: current.launchSerial});
  await flush();
  assert.equal(f.service.getInputContext().launched, false);
  current.accept(); await current.launch;
  assert.equal(f.service.getInputContext().launched, true);
  assert.equal(current.check(), false);
  const events = f.eventContexts.length;
  f.event('first-frame', {launchSerial: current.launchSerial});
  assert.equal(f.eventContexts.length, events, 'a duplicate frame cannot overwrite newer status');
});

test('a failed room path retires its frame timer and keeps controls closed even after late presentation', async () => {
  const f = fixture(), plan = managedPlan('th10', {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid/'});
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn: true});
  const launch = f.service.launch({waitForRoomPath: async () => {throw new Error('lost path');}});
  const failed = assert.rejects(launch, /lost path/);
  const {launchSerial} = f.ack('launch');
  await failed;
  assert.equal([...f.timers.pending.values()].some(timer => timer.ms === 122000), false);
  f.event('first-frame', {launchSerial});
  assert.equal(f.service.getInputContext().launched, false);
  assert.equal(f.service.postInput('touch-controls', {fire: true}), false);
});

test('native menu return cancels an unfinished first-frame wait without retiring the loaded engine',async()=>{
  const f=fixture(),plan=managedPlan('th11',{netplayMode:'lan',netplaySpectator:true,netplayPlayer:1,netplayUrl:'wss://relay.invalid/',alwaysHitbox:true});plan.runtimeVariant='multiplayer';await f.prepare(plan,{roomReturn:true});
  const document=f.runtime.document,epoch=f.service.getSnapshot().epoch;
  const launching=f.service.launch({awaitFirstFrame:true}),cancelled=assert.rejects(launching,/SUPERSEDED/);
  await flush();const message=f.ack('launch');await flush();
  f.event('room-menu',{launchSerial:message.launchSerial});await cancelled;
  await flush();assert.equal(f.service.getSnapshot().phase,'configuring');
  assert.equal(f.eventContexts.some(e=>e.message.event==='room-menu'),false,'room event waits for acknowledged local options');
  const restored=f.ack('configure');await flush();
  assert.equal(restored.options.netplayMode,undefined);assert.equal(restored.options.netplaySpectator,undefined);
  assert.equal(restored.options.netplayPlayer,undefined);assert.equal(restored.options.alwaysHitbox,true);
  assert.equal(f.service.getSnapshot().phase,'prepared');assert.equal(f.service.getSnapshot().roomPreview,true);
  assert.equal(f.service.getSnapshot().epoch,epoch);assert.equal(f.runtime.document,document);
  const next=f.service.launch();await flush();f.ack('launch');await next;
  assert.equal(f.service.getSnapshot().launched,true);
});

for (const native of [false,true]) test(`successful ${native?'native':'requested'} room return reports the original run once after local configure acknowledgment`,async()=>{
  const f=fixture(),plan=managedPlan('th11');plan.runtimeVariant='multiplayer';
  await f.prepare(plan,{roomReturn:true});const epoch=f.service.getSnapshot().epoch,returns=[];
  const unsubscribe=f.service.subscribeRoomReturns(context=>returns.push(context));
  const netplayUrl='wss://relay.invalid/?room=th11mp-1234&run=7';
  const configuring=f.service.configurePreparedRoom(epoch,{netplayMode:'lan',netplayUrl,netplayPlayer:1});
  await flush();f.ack('configure');await configuring;
  const launching=f.service.launch();await flush();const launched=f.ack('launch');await launching;
  for(const [extra,envelope] of [
    [{launchSerial:launched.launchSerial-1},{}],
    [{launchSerial:launched.launchSerial,epoch:epoch+1},{}],
    [{launchSerial:launched.launchSerial},{origin:'https://other.invalid'}],
    [{launchSerial:launched.launchSerial},{source:{}}],
  ])f.event('room-menu',extra,envelope);
  assert.equal(f.service.getSnapshot().launched,true);assert.equal(returns.length,0);
  let returning;
  if (native) {
    f.event('room-menu',{launchSerial:launched.launchSerial});
    f.event('room-menu',{launchSerial:launched.launchSerial});
    await flush();
  }
  else{returning=f.service.returnToRoom();await flush();f.ack('sync');await flush();f.ack('return-room',{presented:true});await flush();}
  assert.equal(returns.length,0,'native terminal receipt alone does not report an unfinished local menu');
  f.ack('configure');if(returning)await returning;await flush();
  assert.deepEqual(returns,[{epoch,launchSerial:launched.launchSerial,netplayUrl,player:1,spectator:false}]);
  assert.equal(f.service.getLauncherControlContext().options.netplayUrl,undefined,'payload survives restoring mutable menu options');
  const sends=f.outbound.length;f.event('room-menu',{launchSerial:launched.launchSerial});await flush();
  assert.equal(returns.length,1);assert.equal(f.outbound.length,sends,'duplicate return cannot reconfigure a prepared menu');
  assert.equal(f.eventContexts.filter(e => e.message.event === 'room-menu').length, native ? 1 : 0,
    'only the native return that actually started restoring the menu may navigate');
  unsubscribe();
});

for (const [label, spectator, leaveRun] of [
  ['explicit player exit',false,true],['internal restart',false,false],['spectator exit',true,true],
]) test('return-room signals only the active player launch on ' + label, async()=>{
  const f=fixture(),plan=managedPlan('th10',{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=82',
    netplayPlayer:0,netplaySpectator:spectator});
  plan.runtimeVariant='multiplayer';
  await f.prepare(plan,{roomReturn:true});
  const launching=f.service.launch();await flush();const launched=f.ack('launch');await launching;
  const returning=f.service.returnToRoom({leaveRun});
  await flush();f.ack('sync');await flush();
  const command=f.ack('return-room',{presented:true});
  assert.equal(command.leaveRun,leaveRun && !spectator ? true : undefined);
  if (command.leaveRun) assert.equal(command.launchSerial,launched.launchSerial);
  await flush();f.ack('configure');await returning;
});

for (const failSync of [false, true]) test(`overlapping room exits share one departure and permit retry after save failure (fail=${failSync})`, async () => {
  const f = fixture(), plan = managedPlan('th08', {netplayMode:'lan', netplayUrl:'wss://relay.invalid/?run=7', netplayPlayer:0});
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn:true});
  const launching = f.service.launch();
  await flush();
  const {launchSerial} = f.ack('launch');
  await launching;
  const commands = command => f.outbound.filter(m => m.command === command);
  const exit = () => f.service.returnToRoom({leaveRun:true});
  const first = exit(), second = exit();
  await flush();
  assert.equal(commands('sync').length, 1);
  if (failSync) {
    const rejected = Promise.all([first, second].map(p => assert.rejects(p, /save failed/)));
    f.ack('sync', {ok:false, error:'save failed'});
    await rejected;
    assert.equal(commands('return-room').length, 0);
    assert.equal(f.service.getSnapshot().launched, true);
  }
  const active = failSync ? [exit()] : [first, second];
  await flush();
  f.ack('sync');
  await flush();
  active.push(exit());
  await flush();
  assert.equal(commands('sync').length, failSync ? 2 : 1);
  assert.equal(commands('return-room').length, 1);
  const command = f.ack('return-room', {presented:true});
  assert.equal(command.launchSerial, launchSerial);
  assert.equal(command.leaveRun, true);
  await flush();
  f.ack('configure');
  await Promise.all(active);
  assert.equal(f.service.getSnapshot().roomPreview, true);
});

for(const pending of ['sync','return-room'])test('a late ' + pending + ' from a room exit cannot close the next launch in the same engine',async()=>{
  const f=fixture(),plan=managedPlan('th10',{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=82',netplayPlayer:0});
  plan.runtimeVariant='multiplayer';
  await f.prepare(plan,{roomReturn:true});
  const epoch=f.service.getSnapshot().epoch;
  const initial=f.service.launch();await flush();const first=f.ack('launch');await initial;
  const returning=f.service.returnToRoom({leaveRun:true});
  const rejected=assert.rejects(returning,/SUPERSEDED/);
  await flush();
  if(pending==='return-room'){f.ack('sync');await flush();}
  // Native return completed independently while the command was in flight.
  f.event('room-menu',{launchSerial:first.launchSerial});
  await flush();f.ack('configure');await flush();
  const configuring=f.service.configurePreparedRoom(epoch,{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=83',netplayPlayer:0});
  await flush();f.ack('configure');await configuring;
  const launching=f.service.launch();await flush();const next=f.ack('launch');await launching;
  assert.notEqual(first.launchSerial,next.launchSerial);
  const count=f.outbound.length;
  f.ack(pending,{presented:true});
  await flush();
  assert.equal(f.outbound.length,count);
  await rejected;
  assert.equal(f.service.getSnapshot().launched,true);
  assert.equal(f.service.getSnapshot().epoch,epoch);
});

for(const failure of ['native-ack','not-presented','restore'])test(`failed room return ${failure} never emits a lifecycle receipt`,async()=>{
  const f=fixture(),plan=managedPlan('th11',{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=8',netplayPlayer:0});plan.runtimeVariant='multiplayer';
  await f.prepare(plan,{roomReturn:true});const returns=[];f.service.subscribeRoomReturns(context=>returns.push(context));
  const launching=f.service.launch();await flush();f.ack('launch');await launching;
  const returning=f.service.returnToRoom(),rejected=assert.rejects(returning);
  await flush();f.ack('sync');await flush();
  f.ack('return-room',failure==='native-ack'?{ok:false,error:'return failed'}:{presented:failure!=='not-presented'});await flush();
  if(failure==='restore'){f.ack('configure',{ok:false,error:'restore failed'});await flush();}
  await rejected;assert.deepEqual(returns,[]);
});

test('a Runtime without room-return support stays loaded when return is requested', async () => {
  const f=fixture(),plan=managedPlan();plan.runtimeVariant='multiplayer';await f.prepare(plan);
  const launching=f.service.launch();await flush();f.ack('launch');await launching;
  const document=f.runtime.document,navigations=f.navigations.length;
  await assert.rejects(f.service.returnToRoom(),/runtime.roomReturnUnavailable/);
  assert.equal(f.service.getSnapshot().launched,true);assert.equal(f.runtime.document,document);assert.equal(f.navigations.length,navigations);
});

test('room preload: a stale run cannot configure a replacement engine', async () => {
  const f = fixture(); await f.prepare(managedPlan()); const epoch = f.service.getSnapshot().epoch;
  f.service.cancel(); await f.prepare(managedPlan());
  const messages = f.outbound.length;
  await assert.rejects(f.service.configurePreparedRoom(epoch, {netplayMode: 'lan', netplayUrl: 'wss://relay.invalid'}));
  assert.equal(f.outbound.length, messages);
});

test('room preview is prelaunch, native-acknowledged, and binds the same engine without remounting resources', async () => {
  const f=fixture(), plan=managedPlan();plan.runtimeVariant='multiplayer';
  plan.configure.language='lang_zh-hans';
  const preparing=f.service.prepare(plan);await flush();f.event('ready',{roomPreview:true});await flush();f.ack('configure');await preparing;
  const epoch=f.service.getSnapshot().epoch,navigations=f.navigations.length;
  const preview=f.service.prepareRoomPreview(epoch);await flush();
  assert.equal(f.service.getSnapshot().roomPreview,undefined);
  f.ack('prepare-room',{presented:true});assert.equal(await preview,true);
  assert.equal(f.service.getSnapshot().roomPreview,true);
  assert.equal(f.service.getSnapshot().launched,false);
  assert.equal(f.service.getInputContext().launched,true);
  assert.equal(f.service.postInput('keyboard',{code:'ArrowDown',down:true}),true);
  const binding=f.service.configurePreparedRoom(epoch,{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=1'});
  await flush();assert.equal(f.service.getInputContext().launched,false);
  assert.equal(f.service.postInput('keyboard',{code:'KeyZ',down:true}),false);
  const wire=f.ack('configure');await binding;
  assert.equal(wire.language,'lang_zh-hans');
  assert.deepEqual(wire.resources,[]);assert.deepEqual(wire.runtimeResources,[]);assert.equal(wire.runtimePack,undefined);
  const launch=f.service.launch();await flush();f.ack('launch');await launch;
  assert.equal(f.service.getSnapshot().roomPreview,false);
  assert.equal(f.service.getSnapshot().epoch,epoch);assert.equal(f.navigations.length,navigations);
});

test('a title preview frame cannot unlock a room launch; its next real frame releases the launch waiter', async () => {
  const f=fixture(), plan=managedPlan();plan.runtimeVariant='multiplayer';
  const preparing=f.service.prepare(plan);await flush();f.event('ready',{roomPreview:true});await flush();f.ack('configure');await preparing;
  const epoch=f.service.getSnapshot().epoch;
  f.event('first-frame');assert.equal(f.service.getSnapshot().firstFrame,false);
  const preview=f.service.prepareRoomPreview(epoch);await flush();f.ack('prepare-room',{presented:true});await preview;
  const binding=f.service.configurePreparedRoom(epoch,{netplayMode:'lan',netplayUrl:'wss://relay.invalid/?run=1'});
  await flush();f.ack('configure');await binding;
  let settled=false;
  const launch=f.service.launch({awaitFirstFrame:true}).then(value=>{settled=true;return value;});
  await flush();f.ack('launch');await flush();
  assert.equal(f.service.getSnapshot().launched,true);assert.equal(settled,false);
  f.event('first-frame');const running=await launch;
  assert.equal(running.phase,'running');assert.equal(running.firstFrame,true);assert.equal(settled,true);
});

test('runtime: validated direct preload uses original asset URL, one frame and ACK-based ordinary launch', async () => {
  const f = fixture(), frame = f.frame; assert.equal(f.service.getSnapshot().fileOnly, false); const plan = directPlan(); await f.prepare(plan);
  assert.equal(f.service.getSnapshot().fileOnly, false, 'ordinary prepare does not inherit a file-only role');
  const source = new URL(f.service.getSnapshot().source);
  assert.equal(source.pathname, '/deploy/runtime/th06/th06.html'); assert.equal(source.searchParams.get('asset'), `sha256-${hash}`);
  assert.equal(source.searchParams.get('runtimeVariant'), 'normal'); assert.equal(source.searchParams.has('managedData'), false);
  assert.equal(f.codeCalls.length, 0); assert.equal(f.retained.length, 0);
  let resolved = false; const launch = f.service.launch().then(value => {resolved = true; return value;}); await flush();
  assert.equal(resolved, false); f.ack('launch'); const running = await launch;
  assert.equal(running.launched, true); assert.equal(running.firstFrame, false); assert.equal(running.phase, 'running');
  f.timers.advance(11999); assert.equal(f.service.getSnapshot().firstFrameTimedOut, false);
  f.timers.advance(1); assert.equal(f.service.getSnapshot().firstFrameTimedOut, true); assert.equal(f.service.getSnapshot().phase, 'running');
  assert.equal(f.service.getSnapshot().error, null); assert.equal(f.frame, frame);
  f.event('first-frame'); assert.equal(f.service.getSnapshot().firstFrame, true); assert.equal(f.service.getSnapshot().firstFrameTimedOut, false);
  const closing = f.service.close(); await flush(); f.ack('sync'); assert.equal(await closing, true);
  assert.equal(f.navigations.at(-1), 'about:blank'); assert.equal(f.frame, frame);
});

test('runtime: save consent precedes native presentation cleanup, which precedes iframe retirement', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const starting = f.service.launch(); f.ack('launch'); await starting;
  let release, calls = 0;
  const fullscreen = new Promise(resolve => {release = resolve;});
  const closing = f.service.close({beforeReset: async () => {calls++; await fullscreen;}});
  assert.equal(f.service.close(), closing, 'concurrent closes share the exact save and presentation operation');
  await flush(); assert.equal(calls, 0, 'save is still pending');
  f.ack('sync'); await flush();
  assert.equal(calls, 1); assert.notEqual(f.navigations.at(-1), 'about:blank', 'save writer survives until fullscreen has exited');
  assert.equal(f.service.getSnapshot().ready, true);
  release(); assert.equal(await closing, true);
  assert.equal(f.navigations.at(-1), 'about:blank');
});

test('runtime: launch and retirement replace the active child history entry', async () => {
  const f = fixture(), navigate = f.runtime.location.replace.bind(f.runtime.location), calls = [];
  f.runtime.location.replace = value => {calls.push(value); navigate(value);};
  await f.prepare(directPlan());
  const launchedSource = f.service.getSnapshot().source;
  assert.deepEqual(calls, [launchedSource]);
  assert.equal(await f.service.close({discardUnsaved: true}), true);
  assert.deepEqual(calls, [launchedSource, 'about:blank']);
});

test('runtime: Stay after failed save keeps fullscreen and iframe intact', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const starting = f.service.launch(); f.ack('launch'); await starting;
  let calls = 0;
  const closing = f.service.close({decide: async () => 'stay', beforeReset: async () => {calls++;}});
  await flush(); f.ack('sync', {ok: false});
  assert.equal(await closing, false); assert.equal(calls, 0);
  assert.equal(f.service.getSnapshot().launched, true); assert.notEqual(f.navigations.at(-1), 'about:blank');
});

test('runtime: child browsing context is retired only after accepted close and blank navigation', async () => {
  let retired = 0;
  const f = fixture({onFrameRetired() {retired++; assert.equal(f.runtime.location.href, 'about:blank');}});
  await f.prepare(directPlan());
  const starting = f.service.launch(); f.ack('launch'); await starting;
  const stayed = f.service.close({decide: async () => 'stay'});
  await flush(); f.ack('sync', {ok: false});
  assert.equal(await stayed, false); assert.equal(retired, 0);
  const closed = f.service.close(); await flush(); f.ack('sync');
  assert.equal(await closed, true); assert.equal(retired, 1);
});

test('Replay mutation keeps playback path handoff inside the same exclusive file owner', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const launch = f.service.launch(); f.ack('launch'); await launch;
  let retained;
  const operation = f.service.withFileSession('th06', async access => {
    retained = access;
    await assert.rejects(f.service.send('playback', {action: 'pause'}), /already in progress/);
    const handoff = access.playback({action: 'relocate', path: 'replay/th6_01.rpy', target: 'replay/th6_02.rpy'});
    assert.equal(f.outbound.at(-1).command, 'playback');
    assert.equal(f.outbound.at(-1).action, 'relocate');
    f.ack('playback'); await handoff;
  }, {replayMutation: true});
  await flush(); await operation;
  await assert.rejects(retained.playback({action: 'pause'}), {name: 'AbortError'});
  await f.service.withFileSession('th06', async access => {
    await assert.rejects(access.playback({action: 'pause'}), /active Replay mutation/);
  }, {readOnly: true});
});

test('runtime: Player retirement waits for the blank child document to commit before resolving close', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const starting = f.service.launch(); f.ack('launch'); await starting;
  const originalReplace = f.runtime.location.replace;
  const oldDocument = f.runtime.document;
  f.runtime.Module = {SDL3: {audio_playback: {silenceTimer: 17}}};
  f.runtime.clearInterval = vi.fn();
  Object.assign(oldDocument, {URL: f.runtime.location.href, readyState: 'complete'});
  f.runtime.location.replace = url => {
    originalReplace(url);
    if (url === 'about:blank') f.runtime.document = oldDocument;
  };
  let closed = false;
  const closing = f.service.close({beforeReset: async () => {}}).then(result => {closed = true; return result;});
  await flush(); f.ack('sync'); await flush();
  assert.equal(f.runtime.location.href, 'about:blank'); assert.equal(closed, false, 'requested navigation still exposes the previous game document');
  const stopped = [...f.runtime.clearInterval.mock.calls];
  f.runtime.document = {URL: 'about:blank', readyState: 'complete'};
  for (const listener of [...f.loadListeners]) listener({type: 'load'});
  assert.equal(await closing, true);
  assert.deepEqual(stopped, [[17]], 'the retiring document cannot retry audio before pagehide');
});

test('runtime: optional first-frame wait remains pending after ACK; 14-second failure keeps acknowledged runtime alive', async () => {
  const f = fixture(); await f.prepare(directPlan());
  let settled = false; const launch = f.service.launch({awaitFirstFrame: true}).finally(() => {settled = true;});
  const rejected = assert.rejects(launch, error => {
    assert.ok(error instanceof owners.RuntimeWaitTimeoutError); assert.equal(error.waitKind, 'first-frame');
    assert.equal(error.message, 'runtime.firstFrameLate'); return true;
  }); f.ack('launch'); await flush();
  assert.equal(settled, false); assert.equal(f.service.getSnapshot().launched, true);
  f.timers.advance(13999); await flush(); assert.equal(settled, false);
  f.timers.advance(1); await rejected;
  assert.equal(f.service.getSnapshot().phase, 'running'); assert.equal(f.service.getSnapshot().ready, true);
  assert.equal(f.service.getSnapshot().source, f.navigations[0]);
});

test('runtime: optional first-frame event settles the actual waiter without advancing a timer', async () => {
  const f = fixture(); await f.prepare(directPlan()); const launch = f.service.launch({awaitFirstFrame: true});
  f.ack('launch'); await flush(); f.event('first-frame'); const snapshot = await launch;
  assert.equal(snapshot.firstFrame, true); assert.equal(snapshot.phase, 'running');
});

test('runtime: directory wait is 122 seconds while post-ACK diagnostic is nonfatal at 12 seconds', async () => {
  const f = fixture(); await f.prepare(managedPlan('th10'));
  let settled = false; const launch = f.service.launch({awaitFirstFrame: true}).finally(() => {settled = true;});
  const rejected = assert.rejects(launch, /runtime\.firstFrameLate/); f.ack('launch'); await flush();
  f.timers.advance(12000); await flush(); assert.equal(f.service.getSnapshot().firstFrameTimedOut, true); assert.equal(settled, false);
  f.timers.advance(109999); await flush(); assert.equal(settled, false);
  f.timers.advance(1); await rejected; assert.equal(f.service.getSnapshot().phase, 'running');
});

test('runtime: networked launch has no local first-frame diagnostic watchdog', async () => {
  const f = fixture(); await f.prepare(managedPlan('th06', {netplayMode: 'lan'}));
  const launch = f.service.launch(); f.ack('launch'); await launch;
  f.timers.advance(122001); await flush();
  assert.equal(f.service.getSnapshot().firstFrameTimedOut, false); assert.equal(f.service.getSnapshot().firstFrame, false);
  assert.equal(f.service.getSnapshot().phase, 'running');
});

test('runtime: spectator room retirement is epoch-bound and never sent to a player',async()=>{
  for(const spectator of [false,true]){
    const f=fixture();await f.prepare(managedPlan('th09',{netplayMode:'lan',netplaySpectator:spectator}));
    assert.equal(f.service.spectatorRoomState(1,true),false,'prepared is not launched');
    const launch=f.service.launch({waitForRoomPath:async()=>{}});f.ack('launch');await flush();
    assert.equal(f.service.spectatorRoomState(1,true),spectator,'room state can precede the first frame');
    assert.equal(f.service.postInput('keyboard',{down:true,code:'KeyZ'}),false);
    f.event('first-frame');await launch;
    const before=f.outbound.length;
    assert.equal(f.service.spectatorRoomState(1,true),spectator);
    assert.equal(f.outbound.length,before+Number(spectator));
    if(spectator){
      const message=f.outbound.at(-1);
      assert.equal(message.command,'spectator-room-state');assert.equal(message.runId,1);
      assert.equal(message.waiting,true);assert.equal(message.epoch,f.service.getSnapshot().epoch);
      assert.equal(f.service.postInput('keyboard',{down:true,code:'KeyZ'}),false);
    }
  }
});

test('runtime: native-ready continuation commits the actual spectator role before configure',async()=>{
  const f=fixture(),initial=managedPlan('th09');
  const preparing=f.service.prepareWithReady(initial,async()=>managedPlan('th09',{
    netplayMode:'lan',netplaySpectator:true,
  }));
  await flush();assert.equal(f.service.getSnapshot().spectator,false);
  f.event('ready');await flush();f.ack('configure');await preparing;
  assert.equal(f.service.getSnapshot().spectator,true);
  const launch=f.service.launch();f.ack('launch');await launch;
  assert.equal(f.service.postInput('keyboard',{code:'KeyZ',down:true}),false);
  assert.equal(f.service.spectatorRoomState(1,true),true);
});

test('runtime: no-generation path requires exact hosted preload authority and cannot claim managed resources', async () => {
  const f = fixture();
  await assert.rejects(f.service.prepare({...directPlan(), directPreloadHost: undefined}), /validated Host authority/);
  await assert.rejects(f.service.prepare(directPlan('th15')), /does not authorize this preload Runtime/);
  await assert.rejects(f.service.prepare({...directPlan(), entry: 'runtime/other.html'}), /Invalid direct preload Runtime source/);
  await assert.rejects(f.service.prepare({...directPlan(), resourceFileIds: ['data']}), /cannot claim managed Package resources/);
  await assert.rejects(f.service.prepare({...managedPlan(), publishedRuntime: false}), /Host authority/);
  assert.equal(f.navigations.length, 0); assert.equal(f.retained.length, 0);
});

test('runtime: managed code and DATA stay separately leased and bound to exact generation/epoch', async () => {
  const f = fixture(), plan = managedPlan('th06'); await f.prepare(plan);
  assert.equal(f.codeCalls.length, 1); assert.equal(f.codeCalls[0].entry, `${baseUrl}runtime/th06/th06.html`);
  assert.equal(f.retained.length, 1); assert.equal(f.retained[0].generation, plan.generation.id);
  const source = new URL(f.service.getSnapshot().source), epoch = f.service.getSnapshot().epoch;
  assert.equal(source.pathname, '/deploy/__runtime/test-generation/entry.html'); assert.equal(source.searchParams.get('managedData'), '1');
  assert.equal(source.searchParams.get('gameGeneration'), plan.generation.id); assert.equal(source.searchParams.get(owners.RUNTIME_EPOCH_QUERY_PARAMETER), String(epoch));
  const provide = f.host.__eaglerPrepareManagedRuntimeDataV1;
  await assert.rejects(provide({game: 'th07', generation: plan.generation.id, epoch}), /inactive game generation/);
  await assert.rejects(provide({game: plan.game, generation: 'other', epoch}), /inactive game generation/);
  await assert.rejects(provide({game: plan.game, generation: plan.generation.id, epoch: epoch + 1}), {name: 'AbortError'});
  const data = await provide({game: plan.game, generation: plan.generation.id, epoch}); assert.deepEqual([...new Uint8Array(data.buffer)], [1,2,3]);
  assert.equal(f.dataReads.length, 1); await f.service.close({discardUnsaved: true});
  assert.equal(f.released.length, 1); await assert.rejects(provide({game: plan.game, generation: plan.generation.id, epoch}), {name: 'AbortError'});
});

for(const game of ['th14','th075'])test(`runtime: ${game} can request chunk-readable DATA while legacy shells still receive a buffer`, async () => {
  const original = new Blob([new Uint8Array([1, 2, 3])]);
  const f = fixture({readData: (generation, options) => owners.readManagedRuntimeData(generation, {
    ...options, readObject: async () => ({blob: original}),
  })});
  const plan = managedPlan(game);
  await f.prepare(plan);
  const provide = f.host.__eaglerPrepareManagedRuntimeDataV1;
  const request = {game: plan.game, generation: plan.generation.id, epoch: f.service.getSnapshot().epoch};
  const chunked = await provide({...request, preferBlob: true});
  assert.equal(chunked.blob, original);
  assert.deepEqual([...new Uint8Array((await provide(request)).buffer)], [1, 2, 3]);
});

test('runtime: stale epoch, foreign source and foreign origin cannot settle current commands', async () => {
  const f = fixture(); await f.prepare(directPlan()); const oldEpoch = f.service.getSnapshot().epoch;
  await f.service.close({discardUnsaved: true}); await f.prepare(directPlan()); assert.notEqual(f.service.getSnapshot().epoch, oldEpoch);
  let settled = false; const launch = f.service.launch().then(value => {settled = true; return value;});
  const command = f.outbound.at(-1), data = {protocol: command.protocol, game: command.game, epoch: command.epoch, request: command.request, ok: true};
  f.emit({...data, epoch: oldEpoch}); f.emit(data, {origin: 'https://foreign.invalid'}); f.emit(data, {source: {}}); await flush();
  assert.equal(settled, false); f.ack('launch'); await launch; assert.equal(settled, true);
});

test('runtime: cancellation fences pending DATA from the successor even with one stable iframe', async () => {
  let resolveData; const f = fixture({readData: () => new Promise(resolve => {resolveData = resolve;})});
  await f.prepare(managedPlan('th06')); const epoch = f.service.getSnapshot().epoch, provider = f.host.__eaglerPrepareManagedRuntimeDataV1;
  const oldRead = provider({game: 'th06', generation: 'installed-th06', epoch}); const rejected = assert.rejects(oldRead, {name: 'AbortError'});
  await f.service.close({discardUnsaved: true}); await f.prepare(directPlan()); const successor = f.service.getSnapshot();
  resolveData({buffer: new Uint8Array([9]).buffer, bytes: 1, fileId: 'data'}); await rejected;
  assert.equal(f.service.getSnapshot(), successor); assert.equal(f.service.getSnapshot().phase, 'prepared');
});

test('runtime: replacement document cannot authenticate a ready session or receive stale work', async () => {
  const f = fixture(); await f.prepare(directPlan()); const pending = f.service.send('read', {path: 'score.dat'});
  // Session invalidation rejects pending work with AbortError; the separate
  // terminal snapshot, asserted below, carries the loss diagnostic.
  const rejected = assert.rejects(pending, {name: 'AbortError'}); f.runtime.document = {};
  f.ack('read', {bytes: [1]}); await rejected;
  assert.equal(f.service.getSnapshot().saveUnavailable, true); assert.equal(f.service.getSnapshot().phase, 'error');
  assert.match(f.service.getSnapshot().saveError, /unsaved progress may be lost/); assert.equal(f.navigations.at(-1), 'about:blank');
});


for (const authority of ['catalog', 'host']) test(`runtime: main live ${authority} entry keeps managed DATA without requiring unpublished code manifest`, async () => {
  // Main app5639–5655 chooses immutable code only when Host declares that
  // capability; installed packages may use unchanged catalog or Host URLs.
  const f = fixture(), plan = managedPlan('th06'); plan.publishedRuntime = false;
  if (authority === 'catalog') {plan.localCatalogRuntime = true; plan.entry = owners.PRODUCT_GAMES.th06.runtime;}
  else plan.runtimeHost = directPlan().directPreloadHost;
  await assert.rejects(f.service.prepare({...plan, entry: 'runtime/unapproved.html'}), /Host authority/);
  assert.equal(f.navigations.length, 0); await f.prepare(plan);
  const source = new URL(f.service.getSnapshot().source);
  assert.equal(source.pathname, new URL(authority==='catalog'?'__runtime/test-generation/entry.html':plan.entry,baseUrl).pathname); assert.equal(source.searchParams.get('managedData'), '1');
  assert.equal(source.searchParams.get('gameGeneration'), plan.generation.id); assert.equal(f.codeCalls.length, authority==='catalog'?1:0);
  assert.equal(f.retained.length, 1); assert.equal(f.service.getSnapshot().ready, true);
});

test('runtime: offline launch checks updates only after ACK and notifies only for a complete successor', async () => {
  let checks=0,finish;const notices=[];
  const f=fixture({onUpdateReady:game=>notices.push(game),prepareCode:async()=>({url:baseUrl+'runtime/th06/local/entry.html',generation:'old',cached:true,
    checkForUpdate:()=>{checks++;return new Promise(resolve=>{finish=resolve;});}})});
  await f.prepare(managedPlan('th06'));assert.equal(checks,0);
  const launch=f.service.launch();await flush();assert.equal(checks,0);f.ack('launch');await launch;
  assert.equal(checks,1);assert.deepEqual(notices,[]);
  const source=f.service.getSnapshot().source;finish({url:baseUrl+'runtime/th06/new/entry.html',generation:'new'});await flush();
  assert.deepEqual(notices,['th06']);assert.equal(f.service.getSnapshot().source,source);assert.equal(f.service.getSnapshot().codeGeneration,'old');
});
for (const order of ['retired-first', 'current-first']) test(`runtime: ${order} program checks cannot consume another epoch's update notice`, async () => {
  const checks=[],calls=[];
  const f=fixture({onUpdateReady:(game,epoch)=>calls.push({game,epoch}),prepareCode:async()=>({
    url:baseUrl+'runtime/th06/local/entry.html',generation:'old',cached:true,
    checkForUpdate:()=>new Promise(resolve=>checks.push(resolve)),
  })});
  const launch=async()=>{await f.prepare(managedPlan('th06'));const pending=f.service.launch();await flush();f.ack('launch');await pending;};
  await launch();const retiredEpoch=f.service.getSnapshot().epoch;
  await f.service.close({discardUnsaved:true});await launch();const currentEpoch=f.service.getSnapshot().epoch;
  assert.notEqual(retiredEpoch,currentEpoch);assert.equal(checks.length,2);
  const update={url:baseUrl+'runtime/th06/new/entry.html',generation:'new'};
  if(order==='retired-first'){checks[0](update);await flush();assert.deepEqual(calls,[]);checks[1](update);}
  else {checks[1](update);await flush();checks[0](update);}
  await flush();assert.deepEqual(calls,[{game:'th06',epoch:currentEpoch}]);
});

test('runtime: offline local package resolves the owning worker program before exact document binding', async () => {
  const worker = {postMessage() {}};
  const f = fixture({worker: Promise.resolve(worker)}), plan = managedPlan('th06');
  plan.publishedRuntime = false; plan.localCatalogRuntime = true; plan.entry = owners.PRODUCT_GAMES.th06.runtime;
  await f.prepare(plan);
  assert.equal(f.codeCalls.length, 1);
  assert.equal(f.codeCalls[0].options.worker, worker);
  assert.equal(new URL(f.service.getSnapshot().source).pathname, new URL('__runtime/test-generation/entry.html', baseUrl).pathname);
  assert.equal(f.service.getSnapshot().codeGeneration, 'code-r1');
  assert.equal(f.service.getSnapshot().ready, true);
});

test('runtime: file-only maps a non-Chinese translation to the Japanese save directory at ready', async () => {
  const f = fixture(), plan = {...managedPlan('th16'), fileOnly: true};
  plan.configure.language = 'lang_en';
  const preparing = f.service.prepare(plan);
  await flush();
  const url = new URL(f.navigations.at(-1));
  f.event('ready');
  const ready = f.service.getSnapshot();
  await preparing;
  assert.deepEqual(url.searchParams.getAll('language'), ['ja']);
  assert.equal(ready.saveLanguage, 'ja');
  assert.equal(f.outbound.some(message => message.command === 'configure'), false);
  const closing = f.service.close(); await flush(); f.ack('sync');
  assert.equal(await closing, true);
  assert.equal(f.service.getSnapshot().saveLanguage, undefined);
});

for (const [language, directory] of [['lang_zh-hans', 'lang_zh-hans'], ['lang_en', 'ja']])
  test('runtime: save directory follows the final ' + language + ' configure after native ready', async () => {
    const f = fixture(), initial = managedPlan('th20');
    initial.configure.language = directory === 'ja' ? 'lang_zh-hans' : 'ja';
    const preparing = f.service.prepareWithReady(initial, async () => ({
      ...initial, configure: {...initial.configure, language},
    }));
    await flush();
    f.event('ready'); await flush();
    assert.equal(f.service.getSnapshot().saveLanguage, undefined);
    assert.equal(f.ack('configure').language, language);
    assert.equal((await preparing).saveLanguage, directory);
  });

test('runtime: file-only readiness skips configure/resources and cannot launch gameplay', async () => {
  // Main ensureRuntime(false) is a filesystem carrier, not startGame's
  // configure/language/music pipeline. No native game claim is made here.
  const f = fixture(), plan = {...managedPlan('th06'), fileOnly: true};
  const prepared = f.service.prepare(plan);
  assert.equal(f.service.getSnapshot().fileOnly, true, 'file-only role is derived at synchronous token allocation');
  await flush(); f.event('ready'); await prepared;
  assert.equal(f.service.getSnapshot().fileOnly, true);
  assert.equal(new URL(f.navigations.at(-1)).searchParams.has('language'), false);
  assert.equal(f.service.getSnapshot().saveLanguage, undefined);
  assert.equal(f.service.getSnapshot().phase, 'prepared'); assert.equal(f.outbound.some(item => item.command === 'configure'), false);
  await assert.rejects(f.service.launch(), /Prepare the Runtime before launch/);
  const read = f.service.withFileSession('th06', async access => {
    const value = await access.send('read', {path: 'score.dat'}); await access.retire(); return value.bytes;
  });
  await flush(); f.ack('read', {bytes: [4,5,6]}); assert.deepEqual(await read, [4,5,6]);
  assert.equal(f.service.getSnapshot().phase, 'idle'); assert.equal(f.navigations.at(-1), 'about:blank');
  assert.equal(f.service.getSnapshot().fileOnly, false, 'retirement resets the derived role');
  await f.prepare(directPlan()); assert.equal(f.service.getSnapshot().fileOnly, false);
});

test('runtime: optional network first-frame wait lasts 122 seconds without a local diagnostic', async () => {
  const f = fixture(); await f.prepare(managedPlan('th06', {netplayMode: 'lan'}));
  let settled = false; const launch = f.service.launch({awaitFirstFrame: true}).finally(() => {settled = true;});
  const rejected = assert.rejects(launch, /runtime\.firstFrameLate/); f.ack('launch'); await flush();
  f.timers.advance(121999); await flush(); assert.equal(settled, false); assert.equal(f.service.getSnapshot().firstFrameTimedOut, false);
  f.timers.advance(1); await rejected; assert.equal(f.service.getSnapshot().phase, 'running');
  assert.equal(f.service.getSnapshot().firstFrameTimedOut, false);
});

test('runtime: main nonterminal error preserves live save RPC and native writer', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const launching = f.service.launch(); f.ack('launch'); await launching;
  const before = f.service.getSnapshot();
  const syncing = f.service.sync();
  f.event('error', {error: 'original diagnostic'});
  assert.equal(f.service.getSnapshot().phase, 'running');
  assert.equal(f.service.getSnapshot().epoch, before.epoch);
  assert.equal(f.service.getSnapshot().launched, true);
  assert.equal(f.service.getSnapshot().error, 'original diagnostic');
  f.ack('sync'); await syncing;
  assert.equal(f.service.getSnapshot().saveUnavailable, false);
});

test('runtime: main runtime-error still rejects the optional first-frame waiter', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const launching = f.service.launch({awaitFirstFrame: true});
  const rejected = assert.rejects(launching, /first-frame diagnostic/);
  f.ack('launch'); await flush(); f.event('error', {error: 'first-frame diagnostic'});
  await rejected;
  assert.equal(f.service.getSnapshot().launched, true);
  assert.equal(f.service.getSnapshot().phase, 'running');
});

// Main app5389–5403/5538–5608: these are catalog messages, not new service prose.
test('runtime: original readiness, RPC timeout and response fallback keys remain authoritative', async () => {
  const f = fixture();
  await assert.rejects(f.service.sync(), {message: 'runtime.notReady'});
  const preparing = f.service.prepare(directPlan());
  const readyFailure = assert.rejects(preparing, error => {
    assert.ok(error instanceof owners.RuntimeWaitTimeoutError); assert.equal(error.waitKind, 'ready');
    assert.equal(error.message, 'runtime.gameLoadTimeout'); return true;
  });
  await flush(); f.timers.advance(120000); await readyFailure;
  await f.prepare(directPlan());
  const syncing = f.service.sync(), timeout = assert.rejects(syncing, {message: 'runtime.operationTimeout'});
  f.timers.advance(10000); await timeout;
  const retry = f.service.sync(), failed = assert.rejects(retry, {message: 'runtime.operationFailed'});
  f.ack('sync', {ok: false}); await failed;
});

test('runtime: native file lock is acquired before its deferred callback and blocks same-tick launch', async () => {
  const f = fixture(); await f.prepare(directPlan());
  const epoch = f.service.getSnapshot().epoch;
  let entered = false;
  const files = f.service.withFileSession('th06', async access => {entered = true; return access.send('list', {});});
  assert.equal(entered, false); assert.equal(f.service.getSnapshot().fileOperationBusy, true);
  await assert.rejects(f.service.launch(), /Prepare the Runtime before launch/);
  await assert.rejects(f.service.prepare(directPlan('th07')), /Close the current Runtime before preparing another/);
  await flush(); assert.equal(entered, true); assert.equal(f.service.getSnapshot().epoch, epoch);
  const listing = f.ack('list', {files: []}); assert.equal(listing.epoch, epoch); await files;
  assert.equal(f.service.getSnapshot().fileOperationBusy, false);
});
test('runtime: terminal invalidation before a deferred file callback cannot grant it a replacement epoch', async () => {
  const f = fixture(); await f.prepare(directPlan());
  let entered = false;
  const files = f.service.withFileSession('th06', async access => {entered = true; return access.send('write', {path: 'replay/th6_01.rpy', bytes: [1]});});
  const rejected = assert.rejects(files, {name: 'AbortError', message: 'EAGLER_RUNTIME_SESSION_SUPERSEDED'});
  f.event('exit', {status: 'success'});
  await rejected; assert.equal(entered, false); assert.equal(f.outbound.some(message => message.command === 'write'), false);
  await f.service.close({discardUnsaved: true});
  await f.prepare(directPlan('th07'));
  assert.equal(f.service.getSnapshot().game, 'th07'); assert.equal(entered, false);
});

for (const outcome of ['ready', 'failure']) test(`runtime: published file preparation retries retain canonical epoch ownership through ${outcome}`, async () => {
  const f = fixture(), preparing = f.service.prepare({...managedPlan('th06'), fileOnly: true});
  const firstEpoch = f.service.getSnapshot().epoch;
  const rejected = outcome === 'failure' ? assert.rejects(preparing, /failed retry 3/) : null;
  await flush(); f.event('error', {error: 'failed retry 1'}); await flush();
  assert.ok(f.service.getSnapshot().epoch > firstEpoch, 'the same prepare call can acquire another retry epoch');
  assert.equal(f.service.getSnapshot().fileOnly, true, 'each retry token keeps its authored file-only role');
  if (outcome === 'ready') {
    const finalEpoch = f.service.getSnapshot().epoch;
    f.event('ready'); const ready = await preparing;
    assert.equal(ready.epoch, finalEpoch); assert.equal(ready.phase, 'prepared'); assert.equal(ready.fileOnly, true);
    const retired = f.service.withFileSession('th06', access => access.retire()); await retired;
    assert.equal(f.service.getSnapshot().epoch, null);
  } else {
    f.event('error', {error: 'failed retry 2'}); await flush();
    assert.ok(f.service.getSnapshot().epoch > firstEpoch);
    f.event('error', {error: 'failed retry 3'}); await rejected;
    assert.equal(f.service.getSnapshot().epoch, null, 'canonical prepare resets its own final failed retry before rejecting');
    assert.equal(f.service.getSnapshot().phase, 'error');
  }
  assert.equal(f.navigations.at(-1), 'about:blank');
  assert.equal(f.outbound.some(message => message.command === 'configure'), false);
  assert.equal(f.service.getSnapshot().fileOnly, false, 'success/failure reset clears the role');
});
test('runtime: failed retirement on a later preparation retry retains its original error and current owner', async () => {
  const f = fixture(), preparing = f.service.prepare({...managedPlan('th06'), fileOnly: true});
  const firstEpoch = f.service.getSnapshot().epoch;
  const rejected = assert.rejects(preparing, /blocked retry retirement/);
  await flush(); f.event('error', {error: 'failed retry 1'}); await flush();
  const retryEpoch = f.service.getSnapshot().epoch; assert.ok(retryEpoch > firstEpoch);
  const replace = f.runtime.location.replace;
  f.runtime.location.replace = href => {if (href === 'about:blank') throw new Error('blocked retry retirement'); replace(href);};
  f.event('error', {error: 'failed retry 2'}); await rejected;
  assert.equal(f.service.getSnapshot().epoch, retryEpoch);
  assert.equal(f.service.getSnapshot().fileOnly, true, 'blocked retirement retains the same token role');
  assert.match(f.service.getSnapshot().closeError, /blocked retry retirement/);
  f.runtime.location.replace = replace;
});

for (const fileOnly of [false, true]) test(`runtime: authenticated ${fileOnly ? 'file-only' : 'ordinary'} terminal context survives reset without changing the wire event`, async () => {
  const f = fixture(), received = [];
  const unsubscribe = f.service.subscribeEvents(message => received.push(message));
  const preparing = f.service.prepare({...directPlan(), fileOnly}), rejected = assert.rejects(preparing, {name: 'AbortError'});
  await flush(); const epoch = f.service.getSnapshot().epoch;
  f.event('exit', {status: 'success'}); await rejected;
  assert.equal(f.service.getSnapshot().epoch, null); assert.equal(f.service.getSnapshot().fileOnly, false);
  assert.equal(f.eventContexts.length, 1); const event = f.eventContexts[0];
  assert.deepEqual(event.context, {epoch, fileOnly}); assert.equal(Object.isFrozen(event.context), true);
  assert.equal(event.snapshot.fileOnly, false, 'terminal snapshot reset still precedes callback dispatch');
  assert.equal(event.snapshot.epoch, null);
  assert.deepEqual(event.message, {protocol: 'eagler-touhou/1', game: 'th06', epoch, event: 'exit', status: 'success'});
  assert.deepEqual(received, [event.message], 'genuine file/gameplay events still reach subscribers unchanged'); unsubscribe();
});

test('replay capture belongs to the current seated player after a reused room frame starts again', async () => {
  const f = fixture(), plan = managedPlan('th09');
  plan.runtimeVariant = 'multiplayer';
  await f.prepare(plan, {roomReturn:true});
  const epoch = f.service.getSnapshot().epoch;
  const uploads = [];
  vi.stubGlobal('fetch', async (_url, {body}) => {
    uploads.push([...body]);
    return {ok:true, json:async () => ({receipt:'saved'})};
  });
  async function start(run, spectating) {
    const role = spectating ? 'spectator=viewer' : 'player=0';
    const netplayUrl = 'wss://relay.invalid/?room=th09mp-1234&run=' + run + '&' + role;
    const configuring = f.service.configurePreparedRoom(epoch, {netplayMode:'lan', netplayUrl,
      netplayPlayer:spectating ? null : 0, netplaySpectator:spectating});
    await flush(); f.ack('configure'); await configuring;
    const launch = f.service.launch();
    await flush(); const ack = f.ack('launch'); await launch;
    return ack.launchSerial;
  }
  const session = 'th09mp-1234/2';
  function record(value, overrides = {}) {
    f.host.__eaglerCaptureReplayV1({game:'th09', session, start:35, epoch, bytes:Uint8Array.of(value), ...overrides});
  }
  try {
    const launchSerial = await start(1, true);
    record(1, {session:'th09mp-1234/1'});
    f.event('room-menu', {launchSerial}); await flush(); f.ack('configure'); await flush();
    await start(2, false);
    record(2, {session:'th09mp-1234/1'});
    record(3, {epoch:epoch-1});
    record(4);
    const grant = {game:'th09', session, start:35, token:'fixture', expiresAt:Date.now()+10000};
    const stale = f.service.requestReplayUpload({...grant, session:'th09mp-1234/1'});
    assert.equal(await f.service.requestReplayUpload(grant),'saved');
    assert.deepEqual(uploads, [[4]]);
    await f.service.close({discardUnsaved:true}); f.service.dispose();
    assert.equal(await stale, undefined);
  } finally {vi.unstubAllGlobals();}
});

const temporarySave = {temporarySave: true, temporarySaveVersion: 1};
async function waitForConfiguration(page) {
  await vi.waitFor(() => assert.ok(page.outbound.some(message =>
    message.command === 'configure' && message.epoch === page.service.getSnapshot().epoch)));
}

function roomWriterFixture() {
  const held = new Set(), requests = [];
  const locks = {async request(key, options, run) {
    requests.push(key);
    assert.deepEqual(options, {mode: 'exclusive', ifAvailable: true});
    if (held.has(key)) return run(null);
    held.add(key);
    try {return await run({name: key});} finally {held.delete(key);}
  }};
  function page(source = 'export const temporarySaveVersion=1;', dependencies = {}) {
    const programs = [];
    const f = fixture({...dependencies, serviceOptions: {async fetchImpl(url) {
      programs.push(new URL(url));
      return new Response(source);
    }}});
    f.host.navigator = {locks};
    return {...f, programs};
  }
  return {page, held, requests};
}
const mpPlan = (game = 'th10') => ({...managedPlan(game), runtimeVariant:'multiplayer'});

for (const [plan, mount] of [[managedPlan('th10'), soloSaveBackend], [mpPlan('th08'), roomSaveBackend]]) {
  test('runtime: a stalled ' + plan.runtimeVariant + ' save cannot flush across a program retry', async () => {
    const {page, held, requests} = roomWriterFixture(), f = page();
    const preparing = f.service.prepare(plan);
    await flush();
    let scan, score = 1;
    const backend = {
      getLocalSet(files, done) {done(null, files);},
      getRemoteSet(files, done) {scan = () => done(null, score);},
      reconcile(files, remote, done) {score = files; done(null);},
    };
    const attach = () => mount(backend, f.host, plan.game, f.service.getSnapshot().epoch);
    const stalled = new Promise(resolve => attach().syncfs(1, false, resolve));
    const finishOldScan = scan;
    f.timers.advance(120_000);
    await flush();
    assert.equal(f.codeCalls.length, 2);
    assert.equal(requests.length, 1, 'the tab keeps its writer across the retry');
    assert.equal(held.size, 1);
    const current = attach();
    f.event('ready'); await flush(); f.ack('configure'); await preparing;
    const saved = new Promise(resolve => current.syncfs(2, false, resolve));
    scan();
    assert.equal(await saved, null);
    assert.equal(score, 2);
    finishOldScan();
    assert.equal(score, 2, 'a retired mount overwrote the new document');
    assert.equal((await stalled).name, 'AbortError');
  });
}

for (const [game, database] of [
  ['th08','/savesth08-multiplayer'], ['th09','/savesth09mp'], ['th10','/savesth10-multiplayer'],
  ['th11','/savesth11mp'], ['th15','/savesth15mp'], ['th17','/savesth17mp'],
]) {
  test('runtime: ' + game + ' holds one persistent writer across room preparation and release', async () => {
    const {page, held, requests} = roomWriterFixture(), a = page(), b = page();
    const plan = mpPlan(game);
    await a.prepare(plan);
    assert.equal(a.service.getSnapshot().legacySaveRisk, false, 'Web Locks protect a legacy writer');
    assert.deepEqual([...held], ['eagler:multiplayer-save:' + database]);
    assert.equal(a.programs.length, 0);
    assert.equal(new URL(a.runtime.location.href).searchParams.has('temporarySave'), false);
    assert.deepEqual(new URL(a.runtime.location.href).searchParams.getAll('saveOwner'),
      ['th11','th15','th17'].includes(game) ? ['1'] : []);
    const spectator = structuredClone(plan);
    spectator.configure.language = 'lang_zh-hans';
    spectator.configure.options.netplaySpectator = true;
    await b.prepare(spectator, temporarySave);
    assert.equal(b.service.getSnapshot().temporarySave, true);
    assert.equal(b.service.getSnapshot().legacySaveRisk, false);
    assert.equal(b.programs[0].href, new URL('shell.mjs', b.runtime.location.href).href);
    assert.equal(new URL(b.runtime.location.href).searchParams.get('temporarySave'), '1');
    assert.equal(new URL(b.runtime.location.href).searchParams.has('saveOwner'), false);
    assert.equal(requests.length, 2);
    assert.equal(b.host.__eaglerRoomSaveSignalV1(game, b.service.getSnapshot().epoch, 'reconcile'), null);
    const signal = a.host.__eaglerRoomSaveSignalV1(game, a.service.getSnapshot().epoch, 'reconcile');
    assert.equal(signal.aborted, false);
    await assert.rejects(b.service.withFileSession(game, () => assert.fail('No temporary import')), /room.saveInUse/);
    await assert.rejects(b.service.send('remove', {path:'replay/sample.rpy'}), /room.saveInUse/);
    a.service.cancel();
    await flush();
    assert.equal(signal.aborted, true);
    assert.equal(held.size, 0);
    assert.equal(b.service.getSnapshot().temporarySave, true);
    b.service.cancel();
    await b.prepare(plan);
    assert.equal(b.service.getSnapshot().temporarySave, false);
    b.service.cancel();
    await flush();
    assert.equal(held.size, 0);
  });

  test('runtime: ' + game + ' blocks a busy old room shell or file manager before navigation', async () => {
    const {page, requests} = roomWriterFixture(), a = page(), b = page('// old shell');
    await a.prepare(mpPlan(game));
    assert.deepEqual(requests, ['eagler:multiplayer-save:' + database]);
    for (const fileOnly of [false,true]) {
      await assert.rejects(b.service.prepare({...mpPlan(game),fileOnly}), /room.saveInUse/);
      assert.deepEqual(b.navigations, []);
      assert.equal(b.service.getSnapshot().temporarySave, false);
    }
    assert.equal(b.programs.length, 1);
    assert.equal(requests.length, 3);
    await b.prepare(managedPlan(game));
    assert.equal(b.service.getSnapshot().temporarySave, false);
    assert.equal(requests.length, 4);
    assert.equal(requests.at(-1), 'eagler:solo-save:/saves' + game);
  });
}

test('runtime: saveOwner identifies only the current writer, including file-only mounts', async () => {
  const {page} = roomWriterFixture();
  for (const game of ['th06','th08','th09','th10','th11','th15','th17','th20']) {
    for (const plan of game === 'th20' ? [managedPlan(game)] : [managedPlan(game), mpPlan(game)]) {
      const marked = ['th11','th15','th17','th20'].includes(game);
      const stale = {async prepareCode() {
        return {url: baseUrl + 'entry.html?saveOwner=0&saveOwner=1&temporarySave=1', generation: 'code-r1'};
      }};
      const a = page(undefined, marked ? stale : {});
      const prepared = a.service.prepare({...plan, fileOnly:true});
      await flush();
      const query = new URL(a.runtime.location.href).searchParams;
      a.event('ready');
      await prepared;
      assert.deepEqual(query.getAll('saveOwner'), marked ? ['1'] : []);
      assert.equal(query.has('temporarySave'), false);
      if (marked) {
        const b = page(undefined, stale);
        await b.prepare(plan, temporarySave);
        const copy = new URL(b.runtime.location.href).searchParams;
        assert.equal(copy.has('saveOwner'), false);
        assert.deepEqual(copy.getAll('temporarySave'), ['1']);
        b.service.cancel();
      }
      a.service.cancel();
      await flush();
    }
  }
});

test('runtime: an unguarded writer without Web Locks stays writable and warns only for its own room', async () => {
  const {page} = roomWriterFixture(), a = page(), b = page(), factory = new IDBFactory();
  let db;
  a.host.navigator = {};
  b.host.navigator = {};
  b.host.indexedDB = factory;
  a.host.indexedDB = {open(...args) {
    const request = factory.open(...args);
    request.addEventListener('success', () => {db = request.result;});
    return request;
  }};
  const preparing = a.service.prepare(mpPlan());
  await vi.waitFor(() => assert.ok(a.navigations.length));
  const epoch = a.service.getSnapshot().epoch;
  const signal = a.host.__eaglerRoomSaveSignalV1;
  assert.equal(signal('th09', epoch, 'reconcile'), null);
  assert.equal(signal('th10', epoch + 1, 'reconcile'), null);
  assert.ok(signal('th10', epoch), 'a legacy caller may only guard the start of a sync');
  a.event('ready'); await flush(); a.ack('configure'); await preparing;
  assert.equal(a.service.getSnapshot().legacySaveRisk, true);
  assert.equal(a.service.getSnapshot().temporarySave, false);
  assert.equal(new URL(a.runtime.location.href).searchParams.has('temporarySave'), false);
  const write = a.service.send('write', {path:'scoreth10.dat', bytes:[1]});
  await flush(); a.ack('write'); await write;
  const second = b.service.prepare(mpPlan());
  await vi.waitFor(() => assert.ok(b.navigations.length));
  b.event('ready', temporarySave); await flush(); b.ack('configure'); await second;
  assert.equal(b.service.getSnapshot().temporarySave, true);
  assert.equal(b.service.getSnapshot().legacySaveRisk, false);
  forceCloseDatabase(db);
  await vi.waitFor(() => assert.equal(signal('th10', epoch), null));
  assert.equal(a.service.getSnapshot().legacySaveRisk, true);
  assert.equal(a.service.getSnapshot().temporarySave, false, 'an old shell does not switch to an in-memory mount');
  a.service.cancel(); b.service.cancel();
  await flush();
  assert.equal(a.service.getSnapshot().legacySaveRisk, false);
  const afterRoom = a.navigations.length;
  const solo = a.service.prepare(managedPlan('th10'));
  await vi.waitFor(() => assert.ok(a.navigations.length > afterRoom));
  a.event('ready'); await waitForConfiguration(a); a.ack('configure'); await solo;
  assert.equal(a.service.getSnapshot().legacySaveRisk, false);
  a.service.cancel(); await flush();
  const before = a.navigations.length;
  const files = a.service.prepare({...mpPlan(), fileOnly:true});
  await vi.waitFor(() => assert.ok(a.navigations.length > before));
  a.event('ready'); await files;
  assert.equal(a.service.getSnapshot().legacySaveRisk, false, 'file access does not label a room');
});

test('runtime: an in-flight guard protects only the matching writer without Web Locks', async () => {
  const {page} = roomWriterFixture(), a = page();
  a.host.navigator = {};
  a.host.indexedDB = new IDBFactory();
  let previous;
  for (const guarded of [true, false]) {
    const before = a.navigations.length;
    const preparing = a.service.prepare(mpPlan('th08'));
    await vi.waitFor(() => assert.ok(a.navigations.length > before));
    const epoch = a.service.getSnapshot().epoch;
    if (guarded) assert.ok(a.host.__eaglerRoomSaveSignalV1('th08', epoch, 'reconcile'));
    else assert.equal(a.host.__eaglerRoomSaveSignalV1('th08', previous, 'reconcile'), null);
    a.event('ready'); await flush(); a.ack('configure'); await preparing;
    assert.equal(a.service.getSnapshot().legacySaveRisk, !guarded);
    assert.equal(a.service.getSnapshot().temporarySave, false);
    previous = epoch;
    a.service.cancel(); await flush();
  }
});

test('runtime: temporary room startup requires an explicit memory-only acknowledgement', async () => {
  const {page} = roomWriterFixture(), owner = page(), other = page();
  await owner.prepare(mpPlan());
  const preparing = other.service.prepare(mpPlan());
  const rejected = assert.rejects(preparing, /room.saveInUse/);
  await flush();
  other.event('ready', {temporarySave:true, temporarySaveVersion:0});
  await rejected;
  assert.equal(other.outbound.some(row => row.command === 'configure'), false);
  assert.equal(other.navigations.at(-1), 'about:blank');
});

test('runtime: cancelling a second room while a previous document retires never releases its save early', async () => {
  const {page, held} = roomWriterFixture(), a = page();
  await a.prepare(mpPlan());
  const replace = a.runtime.location.replace;
  let commit;
  a.runtime.location.replace = url => {
    assert.equal(url, 'about:blank');
    commit = () => {replace(url);for (const notify of [...a.loadListeners]) notify();};
  };
  try {
    a.service.cancel();
    const next = a.service.prepare(mpPlan());
    const superseded = assert.rejects(next, /superseded/i);
    await flush();
    a.service.cancel();
    await flush();
    assert.equal(held.size, 1);
    commit();
    await superseded;
    await flush();
    assert.equal(held.size, 0);
  } finally {
    commit?.();
    a.runtime.location.replace = replace;
  }
});

test('runtime: late blank commit releases the room writer after a close timeout and allows retry', async () => {
  const {page, held} = roomWriterFixture(), a = page();
  await a.prepare(mpPlan());
  const mounted = a.host.__eaglerRoomSaveSignalV1('th10', a.service.getSnapshot().epoch, 'reconcile');
  const replace = a.runtime.location.replace;
  a.runtime.location.replace = url => assert.equal(url, 'about:blank');
  const rejected = assert.rejects(a.service.close({discardUnsaved:true}), /retirement did not complete/);
  a.timers.advance(120_000);
  await rejected;
  assert.equal(held.size, 1);
  assert.equal(mounted.aborted, false, 'the final pagehide may still flush');
  a.runtime.location.replace = replace;
  replace('about:blank');
  for (const notify of [...a.loadListeners]) notify();
  await flush();
  assert.equal(held.size, 0);
  assert.equal(mounted.aborted, true);
  assert.equal(a.loadListeners.size, 1);
  await a.prepare(mpPlan());
  assert.equal(a.service.getSnapshot().temporarySave, false);
});

test('runtime: detaching a retiring room frees its writer and pending navigation wait', async () => {
  const {page, held} = roomWriterFixture(), a = page();
  await a.prepare(mpPlan());
  a.runtime.location.replace = url => assert.equal(url, 'about:blank');
  const closing = a.service.close({discardUnsaved:true});
  await flush();
  assert.equal(held.size, 1);
  a.frame.isConnected = false;
  a.service.disposeDetachedFrame();
  await flush();
  assert.equal(held.size, 0);
  assert.equal(a.loadListeners.size, 0);
  assert.equal(a.timers.pending.size, 0);
  await closing;
});

test('runtime: a blocked room navigation keeps its writer until a successful close', async () => {
  const {page, held} = roomWriterFixture(), a = page(), b = page();
  await a.prepare(mpPlan());
  const replace = a.runtime.location.replace;
  a.runtime.Module = {SDL3: {audio_playback: {silenceTimer: 23}}};
  a.runtime.clearInterval = vi.fn();
  a.runtime.location.replace = () => { throw new Error('blocked'); };
  assert.equal(await a.service.close({discardUnsaved:true}), false);
  assert.equal(held.size, 1);
  await b.prepare(mpPlan(), temporarySave);
  assert.equal(b.service.getSnapshot().temporarySave, true);
  assert.equal(a.runtime.clearInterval.mock.calls.length, 0, 'blocked navigation keeps audio live');
  a.runtime.location.replace = replace;
  assert.equal(await a.service.close({discardUnsaved:true}), true);
  assert.equal(a.runtime.clearInterval.mock.calls.length, 0, 'a committed replacement already owns its timers');
  await flush();
  assert.equal(held.size, 0);
});

test('runtime: a cancelled request releases a late writer without replacing its successor', async () => {
  const {page, held} = roomWriterFixture(), a = page();
  const locks = a.host.navigator.locks;
  let grant;
  a.host.navigator.locks = {request(...args) {
    return new Promise(resolve => {grant = () => resolve(locks.request(...args));});
  }};
  const superseded = assert.rejects(a.service.prepare(mpPlan('th08')), /superseded/i);
  await flush();
  a.service.cancel();
  a.host.navigator.locks = locks;
  await a.prepare(mpPlan('th10'));
  grant();
  await superseded;
  await flush();
  assert.deepEqual([...held], ['eagler:multiplayer-save:/savesth10-multiplayer']);
});

test('runtime: retry a cancelled blank navigation without handing over the writer early', async () => {
  const {page, held} = roomWriterFixture(), a = page();
  await a.prepare(mpPlan());
  const replace = a.runtime.location.replace;
  a.runtime.location.replace = url => assert.equal(url, 'about:blank');
  const rejected = assert.rejects(a.service.close({discardUnsaved:true}), /retirement did not complete/);
  a.timers.advance(120_000);
  await rejected;
  assert.equal(held.size, 1);
  a.runtime.location.replace = replace;
  assert.equal(await a.service.close({discardUnsaved:true}), true);
  assert.equal(a.navigations.at(-1), 'about:blank');
  assert.equal(held.size, 0);
});

const roomKey = 'eagler:multiplayer-save:/savesth10-multiplayer';
test('runtime: a frozen room without Web Locks retains its writer and never opens the game database', async () => {
  const indexedDB = new IDBFactory(), storage = new Map();
  const host = {navigator:{}, indexedDB, localStorage:{
    getItem:key => storage.get(key), setItem:(key,value) => storage.set(key,value), removeItem:key => storage.delete(key),
  }};
  const first = await owners.reserveSaveWriter(host, roomKey);
  assert.ok(first);
  const now = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
  let next;
  try {
    next = await owners.reserveSaveWriter(host, roomKey);
    assert.equal(next, null);
    assert.equal(first.assert(), true);
    assert.deepEqual((await indexedDB.databases()).map(db => db.name), [roomKey]);
  } finally {
    clock.mockRestore();
    first.release();
    next?.release();
  }
  const reopened = await owners.reserveSaveWriter(host, roomKey);
  assert.ok(reopened);
  reopened.release();
});

test('runtime: only one simultaneous claimant may own a new or existing room database', async () => {
  const host = {navigator:{}, indexedDB:new IDBFactory()};
  for (let i = 0; i < 2; i++) {
    const claims = await Promise.all(Array.from({length:3}, () => owners.reserveSaveWriter(host, roomKey)));
    const writers = claims.filter(Boolean);
    try {assert.equal(writers.length, 1);}
    finally {for (const writer of writers) writer.release();}
  }
});

test('runtime: Web Locks and legacy tabs must still share a single writer', async () => {
  const {page, held} = roomWriterFixture(), indexedDB = new IDBFactory();
  const modern = {navigator:page().host.navigator, indexedDB}, legacy = {navigator:{}, indexedDB};
  for (const [a,b] of [[modern,legacy],[legacy,modern]]) {
    const first = await owners.reserveSaveWriter(a, roomKey);
    assert.ok(first);
    const next = await owners.reserveSaveWriter(b, roomKey);
    try {assert.equal(next, null);}
    finally {first.release(); next?.release();}
    await flush();
    assert.equal(held.size, 0);
  }
});

for (const late of ['probe', 'upgrade']) test('runtime: a late database ' + late + ' cannot keep a writer after timeout', async () => {
  const requests = [], host = {navigator:{}, indexedDB:{open(key, version) {
    const request = {key, version};
    requests.push(request);
    return request;
  }}};
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try {
    let closed = 0, aborted = 0;
    const pending = owners.reserveSaveWriter(host, roomKey);
    const probe = requests[0];
    probe.result = {version:2, close() {closed++;}};
    if (late === 'upgrade') {
      probe.onsuccess();
      assert.equal(requests[1].version, 3);
    }
    vi.advanceTimersByTime(10_000);
    assert.equal(await pending, null);
    if (late === 'probe') {
      probe.onsuccess();
      assert.equal(requests.length, 1);
    } else {
      requests[1].transaction = {abort() {aborted++;}};
      requests[1].onupgradeneeded();
      assert.equal(aborted, 1);
    }
    assert.equal(closed, 1);
  } finally {vi.useRealTimers();}
});

test('runtime: a forcibly closed room database revokes only the current writer', async () => {
  const {page} = roomWriterFixture(), a = page(), factory = new IDBFactory();
  let db;
  a.host.indexedDB = {open(...args) {
    const request = factory.open(...args);
    request.addEventListener('success', () => {db = request.result;});
    return request;
  }};
  const preparing = a.service.prepare(mpPlan());
  await vi.waitFor(() => assert.ok(a.navigations.length));
  a.event('ready'); await flush(); a.ack('configure'); await preparing;
  const {epoch} = a.service.getSnapshot(), signal = a.host.__eaglerRoomSaveSignalV1('th10', epoch);
  assert.equal(signal.aborted, false);
  assert.equal(a.host.__eaglerRoomSaveSignalV1('th10', epoch - 1), null);
  assert.equal(a.host.__eaglerRoomSaveSignalV1('th09', epoch), null);
  forceCloseDatabase(db);
  await vi.waitFor(() => assert.equal(signal.aborted, true));
  assert.equal(a.service.getSnapshot().temporarySave, true);
  assert.equal(a.host.__eaglerRoomSaveSignalV1('th10', epoch), null);
  await assert.rejects(a.service.send('write', {path:'scoreth10.dat',bytes:[1]}), /room.saveInUse/);
  a.service.cancel();
  a.service.dispose();
  assert.equal(a.host.__eaglerRoomSaveSignalV1, undefined);
});

for (const game of ['th08','th09','th10']) {
  test('runtime: concurrent ' + game + ' solo pages cannot start two writable mounts before ready', async () => {
    const {page, held} = roomWriterFixture(), pages = [page(), page()];
    // Legacy migration can write before either page acknowledges ready.
    // There is no cloud/account module involved in this race.
    const pending = pages.map(p => p.service.prepare(managedPlan(game)).catch(error => error));
    try {
      await flush();
      const owners = pages.filter(p => p.navigations.some(url => url !== 'about:blank'));
      assert.equal(owners.length, 1, 'a second migration can overwrite newer local files');
      assert.equal(pages.flatMap(p => p.outbound).length, 0);
      const blocked = owners[0] === pages[0] ? 1 : 0;
      assert.equal((await pending[blocked]).message, 'cloudSave.sameBrowserActive');
      assert.equal(pages[blocked].service.getSnapshot().temporarySave, false);
      assert.equal(pages[blocked].programs.length, 0);
      assert.deepEqual([...held], ['eagler:solo-save:/saves' + game]);
    } finally {
      pages.forEach(p => p.service.cancel());
      await Promise.all(pending);
    }
    await flush();
    assert.equal(held.size, 0);
    await pages[1].prepare(managedPlan(game));
    assert.equal(pages[1].service.getSnapshot().temporarySave, false);
  });
}

for (const game of ['th11','th15','th17','th20']) {
  test('runtime: ' + game + ' gives a second solo tab a memory-only copy until it closes', async () => {
    const {page, held} = roomWriterFixture(), a = page(), b = page(), old = page('export const temporarySaveVersion=0;');
    await a.prepare(managedPlan(game));
    assert.deepEqual([...held], ['eagler:solo-save:/saves' + game]);
    assert.deepEqual(new URL(a.runtime.location.href).searchParams.getAll('saveOwner'), ['1']);
    const plan = managedPlan(game);
    plan.configure.language = 'lang_zh-hans';
    await assert.rejects(old.service.prepare(plan), /cloudSave.sameBrowserActive/);
    await assert.rejects(b.service.prepare({...plan, fileOnly:true}), /cloudSave.sameBrowserActive/);
    assert.deepEqual(old.navigations, []);
    assert.deepEqual(b.navigations, []);
    assert.equal(old.programs.length, 1);
    assert.equal(b.programs.length, 0);
    await b.prepare(plan, temporarySave);
    assert.equal(new URL(b.runtime.location.href).searchParams.get('temporarySave'), '1');
    assert.equal(new URL(b.runtime.location.href).searchParams.has('saveOwner'), false);
    assert.equal(b.service.getSnapshot().temporarySave, true);
    assert.equal(b.host.__eaglerSoloSaveSignalV1(game, b.service.getSnapshot().epoch), null);
    await assert.rejects(b.service.withFileSession(game, () => assert.fail('No temporary import')), /room.saveInUse/);
    for (const command of ['write','remove'])
      await assert.rejects(b.service.send(command, {path:'score' + game + '.dat'}), /room.saveInUse/);
    a.service.cancel();
    await flush();
    assert.equal(held.size, 0);
    assert.equal(b.service.getSnapshot().temporarySave, true);
    b.service.cancel();
    await b.prepare(plan);
    assert.equal(b.service.getSnapshot().temporarySave, false);
    assert.deepEqual([...held], ['eagler:solo-save:/saves' + game]);
  });
}

test('runtime: a TH10 solo save claim covers both languages and file-only mounts but not rooms', async () => {
  const {page, held} = roomWriterFixture(), first = page(), other = page(), room = page();
  await first.prepare(managedPlan('th10'));
  const plan = managedPlan('th10');
  plan.configure.language = 'lang_zh-hans';
  for (const fileOnly of [true,false]) {
    await assert.rejects(other.service.prepare({...plan, fileOnly}), /cloudSave.sameBrowserActive/);
    assert.deepEqual(other.navigations, []);
  }
  await room.prepare(mpPlan());
  assert.equal(room.service.getSnapshot().temporarySave, false);
  assert.deepEqual([...held], ['eagler:solo-save:/savesth10','eagler:multiplayer-save:/savesth10-multiplayer']);
  const epoch = first.service.getSnapshot().epoch;
  const signal = first.host.__eaglerSoloSaveSignalV1('th10', epoch);
  assert.equal(signal.aborted, false);
  assert.equal(first.host.__eaglerSoloSaveSignalV1('th08', epoch), null);
  assert.equal(first.host.__eaglerSoloSaveSignalV1('th10', epoch + 1), null);
  assert.equal(first.host.__eaglerRoomSaveSignalV1('th10', epoch), null);
  assert.equal(room.host.__eaglerSoloSaveSignalV1('th10', room.service.getSnapshot().epoch), null);
  first.service.cancel();
  await flush();
  assert.equal(signal.aborted, true);
  await other.prepare(plan);
  assert.equal(other.service.getSnapshot().temporarySave, false);
  assert.equal(room.service.getSnapshot().ready, true);
});

async function soloWriter(game, onReady) {
  const f = roomWriterFixture().page(), database = new IDBFactory();
  let connection;
  f.host.indexedDB = {open(...args) {
    const request = database.open(...args);
    request.addEventListener('success', () => {connection = request.result;});
    return request;
  }};
  const plan = managedPlan(game);
  const prepared = (onReady ? f.service.prepareWithReady(plan, onReady) : f.service.prepare(plan)).catch(error => error);
  await vi.waitFor(() => assert.ok(f.navigations.length));
  const {epoch} = f.service.getSnapshot();
  const signal = f.host.__eaglerSoloSaveSignalV1(game, epoch);
  async function loseWriter() {
    assert.equal(connection.name, 'eagler:solo-save:/saves' + game);
    forceCloseDatabase(connection);
    await vi.waitFor(() => assert.equal(signal.aborted, true));
  }
  return {...f, prepared, loseWriter};
}

for (const [game, stage] of [['th08','ready'], ['th09','configure'], ['th10','prepared'], ['th10','launch']]) {
  test('runtime: ' + game + ' solo writer loss at ' + stage + ' cannot start a game', async () => {
    const f = await soloWriter(game);
    if (stage === 'ready') await f.loseWriter();
    f.event('ready');
    if (stage !== 'ready') await waitForConfiguration(f);
    if (stage === 'configure') await f.loseWriter();
    if (f.outbound.some(m => m.command === 'configure')) f.ack('configure');
    let result = await f.prepared;
    if (!(result instanceof Error)) {
      if (stage === 'prepared') await f.loseWriter();
      const running = f.service.launch().catch(error => error);
      if (stage === 'launch') await f.loseWriter();
      if (f.outbound.some(m => m.command === 'launch')) f.ack('launch');
      result = await running;
    }
    assert.notEqual(result.launched, true, 'a revoked owner became the running game');
    assert.equal(result.message, 'cloudSave.sameBrowserActive');
    assert.equal(f.service.getSnapshot().error, result.message);
    assert.equal(f.outbound.some(m => m.command === 'configure'), stage !== 'ready');
    assert.equal(f.outbound.some(m => m.command === 'launch'), stage === 'launch');
    assert.equal(f.service.getSnapshot().launched, false);
    assert.equal(f.service.getSnapshot().temporarySave, false);
    assert.equal(f.codeCalls.length, 1, 'lost ownership cannot be fixed by retrying a different program');
    assert.equal(f.navigations.at(-1), 'about:blank');
  });
}

test('runtime: a ready continuation cannot configure after its solo writer was lost', async () => {
  let resume;
  const f = await soloWriter('th09', () => new Promise(resolve => {resume = resolve;}));
  f.event('ready'); await flush();
  await f.loseWriter();
  resume(managedPlan('th09')); await flush();
  assert.equal(f.outbound.some(m => m.command === 'configure'), false);
  assert.equal((await f.prepared).message, 'cloudSave.sameBrowserActive');
  assert.equal(f.navigations.at(-1), 'about:blank');
});

test('runtime: losing the solo writer after launch ACK keeps the current game and its save warning', async () => {
  const f = await soloWriter('th10');
  f.event('ready'); await waitForConfiguration(f); f.ack('configure'); await f.prepared;
  const running = f.service.launch({awaitFirstFrame:true});
  f.ack('launch'); await flush();
  await f.loseWriter();
  f.event('first-frame');
  const result = await running;
  assert.equal(result.launched, true);
  assert.equal(result.temporarySave, false);
  assert.equal(result.saveError, 'room.saveInUse');
  assert.notEqual(f.navigations.at(-1), 'about:blank');
});

test('runtime: a solo player keeps the file mount exclusive without Web Locks', async () => {
  const {page} = roomWriterFixture(), a = page(), b = page(), database = new IDBFactory();
  let claimed;
  a.host.navigator = b.host.navigator = {};
  a.host.indexedDB = {open(...args) {
    const request = database.open(...args);
    request.addEventListener('success', () => {claimed = request.result;});
    return request;
  }};
  b.host.indexedDB = database;
  const first = a.service.prepare(managedPlan('th09'));
  await vi.waitFor(() => assert.ok(a.navigations.length));
  const epoch = a.service.getSnapshot().epoch;
  const signal = a.host.__eaglerSoloSaveSignalV1('th09', epoch);
  assert.equal(signal.aborted, false);
  await assert.rejects(b.service.prepare(managedPlan('th09')), /cloudSave.sameBrowserActive/);
  assert.deepEqual(b.navigations, []);
  a.event('ready'); await flush(); a.ack('configure'); await first;
  forceCloseDatabase(claimed);
  await vi.waitFor(() => assert.equal(signal.aborted, true));
  assert.equal(a.host.__eaglerSoloSaveSignalV1('th09', epoch), null);
  assert.equal(a.service.getSnapshot().temporarySave, false);
  assert.equal(a.service.getSnapshot().legacySaveRisk, false);
  assert.ok(a.service.getSnapshot().saveError);
  const next = b.service.prepare(managedPlan('th09'));
  await vi.waitFor(() => assert.ok(b.navigations.length));
  b.event('ready'); await flush(); b.ack('configure'); await next;
  assert.equal(b.host.__eaglerSoloSaveSignalV1('th09', b.service.getSnapshot().epoch).aborted, false);
});

// A legacy Runtime registers its package before its iframe can populate
// IDBFS. Its initial migration can flush files before any product lock.
function migrationPage() {
  const indexedDB = new IDBFactory(), decisions = [], retirements = [], exits = [], quits = [];
  const f = fixture({serviceOptions: {
    onFrameRetired() {retirements.push(f.runtime.location.href);},
    confirmLegacyQuit(game, signal) {
      return new Promise(resolve => {
        quits.push({game, signal, resolve});
        signal.addEventListener('abort', () => resolve(false), {once:true});
      });
    },
    confirmLegacyExit(game, signal) {
      return new Promise(resolve => {
        exits.push({game, signal, resolve});
        signal.addEventListener('abort', () => resolve(false), {once:true});
      });
    },
    confirmLegacyMigration(game, signal) {
      return new Promise(resolve => {
        decisions.push({game, signal, resolve});
        signal.addEventListener('abort', () => resolve(false), {once:true});
      });
    },
  }});
  f.host.navigator = {};
  f.host.indexedDB = indexedDB;
  const legacy = (game, suffix = '1-older') => retainPackageGeneration(game, 'old-generation',
    {leaseId:'runtime-' + game + '-' + suffix, indexedDBFactory:indexedDB});
  async function markMigrated(game) {
    const name = '/saves' + game;
    await new Promise((resolve, reject) => {
      const opening = indexedDB.open(name,21);
      opening.onupgradeneeded = () => opening.result.createObjectStore('FILE_DATA');
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result, tx = db.transaction('FILE_DATA','readwrite');
        tx.oncomplete = () => {db.close(); resolve();};
        tx.onabort = () => reject(tx.error);
        tx.objectStore('FILE_DATA').put({mode:33188, contents:Uint8Array.of(1)}, name + '/.migration-v3');
      };
    });
  }
  const navigated = () => f.navigations.filter(url => url !== 'about:blank');
  return {...f, legacy, markMigrated, decisions, navigated, retirements, exits, quits};
}

for (const game of ['th08','th10']) {
  test('runtime: '+game+' first migration stops before an older tab can race the initial mount', async () => {
    const f = migrationPage(), plan = managedPlan(game);
    await f.legacy(game);
    const pending = f.service.prepare(plan).catch(e => e);
    await vi.waitFor(() => assert.equal(f.decisions.length,1));
    assert.equal(f.decisions[0].game,game);
    assert.equal(f.navigated().length,0);
    assert.equal(f.outbound.length,0);
    f.decisions[0].resolve(false);
    assert.equal((await pending).name,'AbortError');
    assert.equal(f.navigated().length,0);
    assert.equal(f.codeCalls.length,1,'a declined migration must not try another program');
    const next = f.service.prepare(plan);
    await vi.waitFor(() => assert.equal(f.decisions.length,2));
    f.decisions[1].resolve(true);
    await vi.waitFor(() => assert.equal(f.navigated().length,1));
    await f.markMigrated(game);
    f.event('ready');
    await waitForConfiguration(f);
    f.ack('configure'); await next;
    assert.equal(f.decisions.length,2);
  });

  test('runtime: '+game+' reloads files when an old tab appears during the first migration', async () => {
    const f = migrationPage(), plan = managedPlan(game);
    const pending = f.service.prepare(plan);
    await vi.waitFor(() => assert.equal(f.navigated().length,1));
    const first = f.service.getSnapshot().epoch;
    const oldWriter = f.host.__eaglerSoloSaveSignalV1(game,first);
    assert.equal(oldWriter.aborted,false);
    await f.legacy(game);
    await f.markMigrated(game);
    f.event('ready');
    await vi.waitFor(() => assert.equal(f.decisions.length,1));
    assert.ok(!f.outbound.some(m => m.command === 'configure'));
    f.decisions[0].resolve(true);
    await vi.waitFor(() => assert.equal(f.navigated().length,2));
    assert.ok(f.navigations.includes('about:blank'));
    assert.notEqual(first, f.service.getSnapshot().epoch);
    assert.equal(f.host.__eaglerSoloSaveSignalV1(game,first), null);
    assert.deepEqual(f.codeCalls.map(c=>c.options.exclude?.length),[0,0]);
    f.event('ready');
    await waitForConfiguration(f);
    f.ack('configure'); await pending;
    assert.deepEqual(f.retirements,['about:blank'],'Back must not be able to resurrect the first mount');
    assert.equal(oldWriter.aborted,true);
    assert.equal(f.host.__eaglerSoloSaveSignalV1(game,f.service.getSnapshot().epoch).aborted,false);
    assert.equal(f.decisions.length,1);
    assert.equal(f.service.getSnapshot().phase,'prepared');
  });
}

test('runtime: cancelling at the retry warning cannot start a stale session', async () => {
  const controller = new AbortController();
  const f = fixture({serviceOptions: {onWarning: () => controller.abort()}});
  const first = f.service.prepare(managedPlan('th10'),controller.signal).catch(e => e);
  await flush();
  f.timers.advance(120_000);
  await flush();
  assert.equal(f.service.getSnapshot().phase,'idle');
  assert.equal((await first).name,'AbortError');
  await f.prepare(managedPlan('th09'));
  assert.equal(f.service.getSnapshot().game,'th09');
});

async function delayedMigrationReload() {
  const f = migrationPage(), controller = new AbortController();
  const first = f.service.prepare({...managedPlan('th10'),fileOnly:true},controller.signal).catch(e => e);
  await vi.waitFor(() => assert.equal(f.navigated().length,1));
  await f.legacy('th10');
  await f.markMigrated('th10');
  f.event('ready');
  await vi.waitFor(() => assert.equal(f.decisions.length,1));
  const replace = f.runtime.location.replace;
  let requested = false;
  f.runtime.location.replace = url => {
    if (url === 'about:blank') requested = true;
    else replace(url);
  };
  f.decisions[0].resolve(true);
  await vi.waitFor(() => assert.equal(requested,true));
  function commit() {
    f.runtime.location.replace = replace;
    replace('about:blank');
    for (const notify of [...f.loadListeners]) notify();
  }
  return {f,controller,first,commit};
}

test('runtime: a slow migration reload keeps its writer until the same game remounts', async () => {
  const {f,first,commit} = await delayedMigrationReload();
  const other = f.service.prepare({...managedPlan('th09'),fileOnly:true}).catch(e => e);
  commit();
  await vi.waitFor(() => assert.equal(f.navigated().length,2));
  f.event('ready');
  const [original,overlap] = await Promise.all([first,other]);
  f.service.cancel();
  const reopened = await owners.reserveSaveWriter(f.host,'eagler:solo-save:/savesth10');
  reopened?.release();
  assert.ok(reopened,'closing after the reload stranded the original save writer');
  assert.equal(original.game,'th10');
  assert.match(overlap.message,/Close the current Runtime/);
});

test('runtime: cancelling a slow migration reload lets the next game wait for retirement', async () => {
  const {f,controller,first,commit} = await delayedMigrationReload();
  controller.abort();
  const state = f.service.getSnapshot();
  const next = f.service.prepare({...managedPlan('th09'),fileOnly:true}).catch(e => e);
  await flush();
  const reached = f.codeCalls.length;
  commit();
  await vi.waitFor(() => assert.equal(f.navigated().length,2));
  f.event('ready');
  assert.equal((await first).name,'AbortError');
  assert.equal((await next).game,'th09');
  assert.equal(state.phase,'idle');
  assert.equal(reached,1,'the old document is still live');
});

test('runtime: cancelling a late migration check cannot turn a new marker into a silent retry', async () => {
  const f = migrationPage(), plan = managedPlan('th10');
  const pending = f.service.prepare(plan).catch(e => e);
  await vi.waitFor(() => assert.equal(f.navigated().length,1));
  await f.legacy('th10');
  await f.markMigrated('th10');
  f.event('ready');
  await vi.waitFor(() => assert.equal(f.decisions.length,1));
  f.decisions[0].resolve(false);
  assert.equal((await pending).name,'AbortError');
  const retry = f.service.prepare(plan).catch(e => e);
  await vi.waitFor(() => assert.equal(f.decisions.length,2));
  assert.equal(f.navigated().length,1);
  f.service.cancel();
  assert.equal((await retry).name,'AbortError');
  assert.equal(f.decisions[1].signal.aborted,true);
  assert.ok(!f.outbound.some(m => m.command === 'configure'));
});

test('runtime: existing markers, modern leases, other games and multiplayer skip the first migration decision', async () => {
  for (const kind of ['completed','modern','another-game','th09','multiplayer']) {
    const f = migrationPage(), game = kind === 'th09' ? 'th09' : 'th10';
    if (kind === 'completed') await f.markMigrated(game);
    await f.legacy(kind === 'another-game' ? 'th08' : game, kind === 'modern' ? 'multiplayer-1-newer' : '1-older');
    const pending = f.service.prepare(kind === 'multiplayer' ? mpPlan(game) : managedPlan(game));
    await vi.waitFor(() => assert.equal(f.navigated().length,1));
    f.event('ready');
    await waitForConfiguration(f);
    f.ack('configure'); await pending;
    assert.deepEqual(f.decisions,[],kind);
    f.service.cancel();
  }
});

test('runtime: package leases mark the save mode only for games checking older tabs', async () => {
  for (const game of ['th08','th09','th10','th06']) for (const mode of ['normal','multiplayer']) {
    const f = fixture(), plan = managedPlan(game);
    plan.runtimeVariant = mode;
    await f.prepare(plan);
    const {epoch} = f.service.getSnapshot();
    const {leaseId} = f.retained[0].options;
    const scope = game === 'th06' ? '' : mode + '-';
    assert.ok(leaseId.startsWith(`runtime-${game}-${scope}${epoch}-`),leaseId);
    f.timers.advance(301_000);
    await flush();
    assert.equal(f.retained[1].options.leaseId,leaseId);
    f.service.cancel();
    assert.deepEqual(f.released,[leaseId]);
  }
});

test('runtime: failing to read the migration marker cannot silently boot a fallback program', async () => {
  const f = migrationPage(), db = f.host.indexedDB;
  await f.legacy('th10');
  f.host.indexedDB = {open(name, ...args) {
    if (name === '/savesth10') throw new Error('test marker read failed');
    return db.open(name, ...args);
  }};
  await assert.rejects(f.service.prepare(managedPlan('th10')), /test marker read failed/);
  assert.equal(f.navigated().length,0);
  assert.equal(f.codeCalls.length,1);
  assert.equal(f.decisions.length,0);
  assert.equal(f.released.length,1);
});

test('runtime: a late response to a cancelled migration cannot configure a newer document', async () => {
  const f = migrationPage(), plan = managedPlan('th08'), controller = new AbortController();
  await f.legacy('th08');
  const initial = f.service.prepare(plan,controller.signal).catch(e => e);
  await vi.waitFor(() => assert.equal(f.decisions.length,1));
  controller.abort();
  assert.equal((await initial).name,'AbortError');
  const retry = f.service.prepare(plan).catch(e => e);
  await vi.waitFor(() => assert.equal(f.decisions.length,2));
  f.decisions[0].resolve(true);
  await flush();
  assert.equal(f.navigated().length,0);
  assert.equal(f.decisions[1].signal.aborted,false);
  f.decisions[1].resolve(false);
  assert.equal((await retry).name,'AbortError');
  assert.equal(f.navigated().length,0);
});

test('runtime: a cancelled late migration still needs confirmation after a reload without localStorage', async () => {
  const first = migrationPage(), plan = managedPlan('th08');
  const pending = first.service.prepare(plan).catch(e => e);
  await vi.waitFor(() => assert.equal(first.navigated().length,1));
  await first.legacy('th08');
  await first.markMigrated('th08');
  first.event('ready');
  await vi.waitFor(() => assert.equal(first.decisions.length,1));
  first.decisions[0].resolve(false);
  assert.equal((await pending).name,'AbortError');
  const next = migrationPage();
  next.host.indexedDB = first.host.indexedDB;
  const second = next.service.prepare(plan).catch(e => e);
  await vi.waitFor(() => assert.ok(next.navigated().length || next.decisions.length));
  assert.equal(next.navigated().length,0);
  assert.equal(next.decisions.length,1);
  next.decisions[0].resolve(false);
  assert.equal((await second).name,'AbortError');
});

for (const stage of ['marker','leases','ready']) for (const action of ['return','timeout']) {
  test('runtime: '+action+' releases a stalled first-save '+stage+' query', async () => {
    const f = migrationPage(), factory = f.host.indexedDB, controller = new AbortController();
    let stalled, pause = stage !== 'ready';
    f.host.indexedDB = {open(name, ...rest) {
      if (pause && name === (stage === 'marker' ? '/savesth10' : 'eagler-touhou-package-store-v1')) {
        stalled = {};
        return stalled;
      }
      return factory.open(name,...rest);
    }};
    let result;
    const pending = f.service.prepare(managedPlan('th10'),controller.signal).catch(e => {result=e;});
    if (stage === 'ready') {
      await vi.waitFor(() => assert.equal(f.navigated().length,1));
      pause = true;
      f.event('ready');
    }
    await vi.waitFor(() => assert.ok(stalled));
    if (action === 'return') controller.abort();
    else f.timers.advance(16_000);
    await flush();
    const settled = result;
    // Complete the obsolete query too. It must not start another mount.
    pause = false;
    let closed = false;
    stalled.result = {version:21, objectStoreNames:{contains:()=>false}, close() {closed=true;}};
    stalled.onsuccess({target:stalled});
    await flush();
    if (!settled) f.service.cancel();
    await pending;
    assert.ok(settled,'the caller must not wait for IndexedDB to resume');
    assert.equal(closed,true);
    assert.equal(f.service.getSnapshot().epoch,null);
    assert.equal(f.outbound.some(m=>m.command==='configure'),false);
    assert.equal(f.codeCalls.length,1);
    if (action === 'return') assert.equal(result.name,'AbortError');
    else assert.equal(result.message,'cloudSave.migrationCheckTimeout');
  });
}

async function runningSoloWithFiles(game, f = migrationPage()) {
  await f.markMigrated(game);
  const preparing = f.service.prepare(managedPlan(game));
  await vi.waitFor(() => assert.equal(f.navigated().length,1));
  f.event('ready'); await waitForConfiguration(f); f.ack('configure'); await preparing;
  const launched = f.service.launch(); await flush(); f.ack('launch'); await launched;
  return {...f, syncs:()=>f.outbound.filter(m=>m.command==='sync').length};
}

test('runtime: staying on an older-tab warning keeps the running solo game and both calls share a decision', async () => {
  const f = await runningSoloWithFiles('th10');
  const epoch = f.service.getSnapshot().epoch;
  const writer = f.host.__eaglerSoloSaveSignalV1('th10',epoch);
  await f.legacy('th10');
  const close = f.service.close();
  assert.equal(f.service.close(),close);
  await vi.waitFor(() => assert.ok(f.exits.length || f.syncs()));
  if (!f.exits.length) {f.ack('sync'); await close;}
  assert.equal(f.exits.length,1);
  assert.equal(f.syncs(),0);
  f.exits[0].resolve(false);
  assert.equal(await close,false);
  assert.equal(writer.aborted,false);
  assert.equal(f.service.getSnapshot().phase,'running');
  assert.equal(f.service.getSnapshot().epoch,epoch);
  assert.equal(f.retirements.length,0);
  const second = f.service.close();
  await vi.waitFor(() => assert.equal(f.exits.length,2));
  f.exits[1].resolve(true);
  await vi.waitFor(() => assert.equal(f.syncs(),1));
  f.ack('sync');
  assert.equal(await second,true);
  assert.equal(writer.aborted,true);
  assert.equal(f.retirements.length,1);
});

test('runtime: an older tab opening during the final sync needs consent and a second flush', async () => {
  const f = await runningSoloWithFiles('th09');
  const epoch = f.service.getSnapshot().epoch;
  const closed = f.service.close();
  await vi.waitFor(() => assert.equal(f.syncs(),1));
  await f.legacy('th09');
  f.ack('sync');
  await vi.waitFor(() => assert.ok(f.exits.length || !f.service.getSnapshot().launched));
  assert.equal(f.exits.length,1);
  assert.equal(f.service.getSnapshot().epoch,epoch);
  assert.equal(f.host.__eaglerSoloSaveSignalV1('th09',epoch).aborted,false);
  f.exits[0].resolve(true);
  await vi.waitFor(() => assert.equal(f.syncs(),2));
  f.ack('sync');
  assert.equal(await closed,true);
  assert.equal(f.exits.length,1);
});

for (const failure of ['unavailable', 'timeout']) for (const stage of ['before', 'after']) {
  test('runtime: '+failure+' legacy lease check '+stage+' sync still lets the player stay or confirm exit', async () => {
    const f = await runningSoloWithFiles('th10');
    const epoch = f.service.getSnapshot().epoch;
    const writer = f.host.__eaglerSoloSaveSignalV1('th10',epoch);
    const factory = f.host.indexedDB, open = factory.open.bind(factory);
    let blocked = false, stalled;
    factory.open = (name, ...args) => {
      if (blocked && name === 'eagler-touhou-package-store-v1') {
        if (failure === 'unavailable') throw new Error('package database unavailable');
        return stalled = {};
      }
      return open(name,...args);
    };
    for (const leave of [false, true]) {
      blocked = stage === 'before';
      const syncs = f.syncs(), decisions = f.exits.length;
      const closed = f.service.close();
      if (!blocked) {
        await vi.waitFor(() => assert.equal(f.syncs(),syncs+1));
        blocked = true;
        f.ack('sync');
      }
      if (failure === 'timeout') {
        await vi.waitFor(() => assert.ok(stalled));
        f.timers.advance(16_000);
      }
      await vi.waitFor(() => assert.equal(f.exits.length,decisions+1));
      const beforeDecision = f.syncs();
      assert.equal(beforeDecision,syncs + Number(stage === 'after'));
      assert.equal(writer.aborted,false);
      f.exits.at(-1).resolve(leave);
      if (leave) {
        await vi.waitFor(() => assert.equal(f.syncs(),beforeDecision+1));
        f.ack('sync');
      }
      assert.equal(await closed,leave);
      if (stalled) {
        let released = false;
        stalled.result = {objectStoreNames:{contains:()=>false},close(){released=true;}};
        stalled.onsuccess({target:stalled});
        await flush();
        assert.equal(released,true);
        stalled = null;
      }
      assert.equal(f.exits.length,decisions+1);
      assert.equal(writer.aborted,leave);
      assert.equal(f.service.getSnapshot().epoch,leave ? null : epoch);
    }
  });
}

for (const stage of ['title','dialog','sync','declined']) {
  test('runtime: title Quit holds the solo writer without saving a stopped engine again ('+stage+')', async () => {
    const f = await runningSoloWithFiles('th10');
    const epoch = f.service.getSnapshot().epoch;
    const write = f.host.__eaglerSoloSaveSignalV1('th10',epoch);
    let closing;
    if (stage === 'sync') {
      closing = f.service.close();
      await vi.waitFor(() => assert.equal(f.syncs(),1));
    }
    await f.legacy('th10');
    if (stage === 'dialog') {
      closing = f.service.close();
      await vi.waitFor(() => assert.equal(f.exits.length,1));
    }
    f.event('exit',{status:'success',code:0});
    const closed = f.service.close({discardUnsaved:true});
    if (closing) assert.equal(closed, closing);
    await vi.waitFor(() => assert.ok(f.quits.length || write.aborted));
    assert.equal(f.quits.length,1);
    assert.equal(f.quits[0].game,'th10');
    assert.equal(write.aborted,false);
    assert.equal(f.service.getSnapshot().launched,false);
    assert.equal(f.service.getSnapshot().ready,false);
    assert.equal(f.service.getSnapshot().phase,'exited');
    if (stage === 'dialog') assert.equal(f.exits[0].signal.aborted,true);
    f.event('ready');
    f.event('exit',{status:'success'});
    assert.equal(f.service.getSnapshot().ready,false);
    assert.equal(f.service.close(),closed);
    assert.equal(f.quits.length,1);
    f.quits[0].resolve(stage !== 'declined');
    assert.equal(await closed,stage !== 'declined');
    if (stage === 'declined') {
      assert.equal(write.aborted,false);
      const retry = f.service.close();
      await vi.waitFor(() => assert.equal(f.quits.length,2));
      f.quits[1].resolve(true);
      assert.equal(await retry,true);
    }
    assert.equal(write.aborted,true);
    assert.equal(f.syncs(), Number(stage === 'sync'));
    assert.equal(f.navigated().length,1);
    assert.equal(f.retirements.length,1);
  });
}

test('runtime: losing the coordination database cannot acknowledge a finished game', async () => {
  const f = migrationPage(), factory = f.host.indexedDB;
  const open = factory.open.bind(factory);
  let coordination;
  factory.open = (name, ...args) => {
    const request = open(name,...args);
    if (name === 'eagler:solo-save:/savesth09')
      request.addEventListener('success', () => {coordination = request.result;});
    return request;
  };
  await runningSoloWithFiles('th09', f);
  await f.legacy('th09');
  const signal = f.host.__eaglerSoloSaveSignalV1('th09',f.service.getSnapshot().epoch);
  f.event('exit',{status:'success'});
  const closing = f.service.close({discardUnsaved:true});
  await vi.waitFor(() => assert.equal(f.quits.length,1));
  forceCloseDatabase(coordination);
  await vi.waitFor(() => assert.equal(signal.aborted,true));
  const acknowledgedByLoss = f.quits[0].signal.aborted || f.retirements.length > 0;
  f.quits[0].resolve(true);
  assert.equal(await closing,true);
  assert.equal(acknowledgedByLoss,false);
  assert.equal(f.retirements.length,1);
});

test('runtime: a second old document during the title Quit warning requires its own confirmation', async () => {
  const f = await runningSoloWithFiles('th08');
  await f.legacy('th08');
  f.event('exit',{status:'success'});
  const closing = f.service.close({discardUnsaved:true});
  await vi.waitFor(() => assert.equal(f.quits.length,1));
  await f.legacy('th08','1-another');
  f.quits[0].resolve(true);
  await vi.waitFor(() => assert.equal(f.quits.length,2));
  assert.equal(f.retirements.length,0);
  f.quits[1].resolve(true);
  assert.equal(await closing,true);
  assert.equal(f.syncs(),0);
});

test('runtime: frame teardown cancels the title Quit warning without an acknowledgement', async () => {
  const f = await runningSoloWithFiles('th10');
  await f.legacy('th10');
  f.event('exit',{status:'success'});
  const closing = f.service.close({discardUnsaved:true});
  await vi.waitFor(() => assert.equal(f.quits.length,1));
  f.frame.isConnected = false;
  f.service.disposeDetachedFrame();
  assert.equal(await closing,false);
  assert.equal(f.quits[0].signal.aborted,true);
  assert.equal(f.retirements.length,0);
  assert.equal(f.syncs(),0);
});

test('runtime: modern room or file leases cannot hold up a normal exit', async () => {
  const f = await runningSoloWithFiles('th08');
  for (const id of ['normal-1-writable','multiplayer-1-preview']) await f.legacy('th08',id);
  await f.legacy('th10');
  const closed = f.service.close();
  await vi.waitFor(() => assert.equal(f.syncs(),1));
  f.ack('sync');
  assert.equal(await closed,true);
  assert.deepEqual(f.exits,[]);
});
