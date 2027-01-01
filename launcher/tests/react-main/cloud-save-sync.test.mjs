/** Cloud save journals, locks, account ownership and archive rollback. */
import {test,beforeAll,afterAll,beforeEach,afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {createHash,webcrypto} from 'node:crypto';
import {zipSync} from 'fflate';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';
import {authoredSourcesPlugin} from './authored-sources.mjs';

const project=fileURLToPath(new URL('../../',import.meta.url));
const game=PRODUCT_GAMES.th06;
const scoreName=game.storage.scoreFile;
const allowed=[scoreName,...game.storage.configFiles,...(game.storage.hintFiles??[]),'score06.dat','spell_capture.dat'];
let work,api,originals=new Map();
const services=new Set();
function expose(name,value){if(!originals.has(name))originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});}
function hash(bytes){return createHash('sha256').update(new Uint8Array(bytes)).digest('hex');}
function makeFile(name,bytes){return new File([new Uint8Array(bytes)],name,{type:'application/octet-stream'});}
function manifestFile(name,bytes){return {name,bytes:bytes.length,sha256:hash(bytes)};}
function snapshot(files,revision=1){return {product:'th06',revision,uploadedAt:'2026-11-05T00:00:00.000Z',files,statistics:{game:'th06',parserVersion:1,format:'test',complete:false,
  playtimeSeconds:null,applicationTimeSeconds:null,playCount:null,clearCount:null,oneCreditClearCount:null,loadouts:[],progress:[],warnings:[]}};}
function listing({revision=0,files=[],pending=[]}={}){return {products:[{id:'th06',game:'th06',multiplayer:false,files:allowed,requiredFiles:[scoreName],revision}],saves:files.length?[snapshot(files,revision)]:[],pending,
  limits:{fileBytes:4*1024*1024,totalBytes:8*1024*1024,files:6}};}
class MemoryStorage{
  values=new Map();blockedKey=null;
  get length(){return this.values.size;}
  key(index){return [...this.values.keys()][index]??null;}
  getItem(key){return this.values.get(key)??null;}
  setItem(key,value){if(this.blockedKey===key)throw new Error('Storage write denied');this.values.set(key,String(value));}
  removeItem(key){this.values.delete(key);}
}
function environment(){
  const storage=new MemoryStorage(),events=new EventTarget(),reads=[];
  let current=listing(),available=true,unauthorized=false,uploaded=[],requests=[];
  const backend=async(path,body,{signal}={})=>{
    requests.push({path,body});
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
    if(unauthorized)throw new api.AccountRequestError('SIGN_IN_REQUIRED',401);
    if(!available)throw new api.AccountRequestError('ACCOUNT_API_UNAVAILABLE',503);
    if(path==='v1/me/cloud-saves')return current;
    if(path==='v1/me/cloud-saves/th06/sessions'){
      assert.equal(body.allowPending,true);
      if(body.baseRevision!==current.products[0].revision)throw new api.AccountRequestError('SAVE_CONFLICT',409);
      const existing=current.pending.find(item=>item.deviceId===body.deviceId);
      if(existing){
        if(existing.runId===body.runId&&existing.baseRevision===body.baseRevision)return {started:true};
        throw new api.AccountRequestError('SAVE_PENDING',409);
      }
      const marker={product:'th06',deviceId:body.deviceId,runId:body.runId,baseRevision:body.baseRevision,startedAt:'2026-11-06T00:00:00.000Z'};
      current={...current,pending:[...current.pending,marker]};return {started:true};
    }
    if(path==='v1/me/cloud-saves/th06/sessions/complete'){
      if(body.baseRevision!==current.products[0].revision)throw new api.AccountRequestError('SAVE_CONFLICT',409);
      const marker=current.pending.find(item=>item.deviceId===body.deviceId);
      if(marker&&marker.runId!==body.runId)throw new api.AccountRequestError('SAVE_SESSION_CHANGED',409);
      current={...current,pending:current.pending.filter(item=>item.deviceId!==body.deviceId)};return {completed:true};
    }
    if(path==='v1/me/cloud-saves/th06'){
      const baseRevision=Number(body.get('baseRevision'));
      if(baseRevision!==current.products[0].revision)throw new api.AccountRequestError('SAVE_CONFLICT',409);
      assert.equal(body.has('runId'),false,'new clients upload by revision alone');
      const files=await Promise.all(body.getAll('files').map(async file=>({name:file.name,bytes:file.size,sha256:hash(new Uint8Array(await file.arrayBuffer()))})));
      if(baseRevision!==current.products[0].revision)throw new api.AccountRequestError('SAVE_CONFLICT',409);
      const next=snapshot(files,baseRevision+1);current={...current,products:current.products.map(item=>({...item,revision:next.revision})),saves:[next]};uploaded.push(next);return next;
    }
    if(path.endsWith('/preview'))return {product:'th06',files:[],statistics:snapshot([]).statistics};
    if(path.endsWith('/download'))return globalThis.__downloadBlob;
    throw new Error(`Unexpected cloud API request: ${path}`);
  };
  globalThis.__cloudRequest=backend;
  return {storage,reads,requests,uploaded,get current(){return current;},set current(value){current=value;},set available(value){available=value;},set unauthorized(value){unauthorized=value;},
    makeSync({files=[],download,playerLock,user='alice',decide,decideStart=async kind=>kind==='other-device',restore:restorePort,isRunning=()=>false,store=storage,
      saveLanguage,read=async(_product,names)=>{reads.push([...names]);return files;}}={}){
      api.setAccountSession({status:'member',user:{username:user,name:user}});
      const sync=api.createCloudSaveSync({storage:store,download,playerLock,read,saveLanguage,isRunning,notify:key=>requests.push({notify:key}),
        decide:decide??(async()=>'local'),decideStart,closeForHandoff:async()=>false,retirePrepared:async()=>true,restore:restorePort??(async()=>{})});
      services.add(sync);return sync;
    }};
}

beforeAll(async()=>{
  expose('crypto',webcrypto);
  expose('navigator',{locks:undefined});
  expose('window',new EventTarget());
  work=await mkdtemp(resolve(project,'.cache/cloud-save-sync-'));
  await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`
    export {createCloudSaveSync} from './app/services/cloud-save-sync.ts';
    export {acquireProductSaveLock} from './app/services/save-lock.ts';
    export {localSaveFingerprint} from './app/services/cloud-save-comparison.ts';
    export {exportCloudSave,readCloudSaveArchive,writeCloudSaveArchive} from './app/services/cloud-save-restore.ts';
    export {setAccountSession} from 'cloud-session-fixture';
    export {AccountRequestError} from './app/services/account-client';
  `},outfile:resolve(work,'cloud.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',
    plugins:[{name:'cloud-test-fixtures',setup(ctx){
      ctx.onResolve({filter:/account-client$/},()=>({path:'account-client-fixture',namespace:'cloud-fixture'}));
      ctx.onResolve({filter:/account-session$/},()=>({path:'account-session-fixture',namespace:'cloud-fixture'}));
      ctx.onResolve({filter:/^cloud-session-fixture$/},()=>({path:'account-session-fixture',namespace:'cloud-fixture'}));
      ctx.onLoad({filter:/.*/,namespace:'cloud-fixture'},args=>({loader:'js',contents:args.path==='account-client-fixture'?`
        export class AccountRequestError extends Error {constructor(code,status){super(code);this.name='AccountRequestError';this.code=code;this.status=status;}}
        export async function accountRequest(path,body,options={}){return globalThis.__cloudRequest(path,body,options);}
      `:`
        let state={status:'loading'},listeners=new Set();
        export const accountSession={getSnapshot:()=>state,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},expire(username){if(state.status==='member'&&state.user.username===username)setAccountSession({status:'guest',expired:true});}};
        export function setAccountSession(value){state=value;for(const listener of listeners)listener();}
      `}));
    }},authoredSourcesPlugin(project)]});
  api=await import(pathToFileURL(resolve(work,'cloud.mjs')).href);
});
beforeEach(()=>{api.setAccountSession({status:'loading'});globalThis.__downloadBlob=new Blob([]);});
afterEach(()=>{for(const sync of services)sync.dispose();services.clear();delete globalThis.__cloudRequest;});
afterAll(async()=>{for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}if(work)await rm(work,{recursive:true,force:true});});

const journalKey='eagler-cloud-sync-v1:save:th06';
const journal=f=>JSON.parse(f.storage.getItem(journalKey));
const sessions=f=>f.requests.filter(item=>item.path==='v1/me/cloud-saves/th06/sessions');
const signal=()=>new AbortController().signal;
const beforeStart=sync=>sync.beforeStart('th06',signal());

for (const review of [true, false]) test(`only the current player may borrow its product lock, launch review=${review}`, async () => {
  const f = environment();
  const claim = () => api.acquireProductSaveLock('th06', undefined, f.storage);
  const lock = await claim();
  const sync = f.makeSync({playerLock: product => product === 'th06' ? lock : null});
  try {
    const key = 'eagler-cloud-sync-v1:lock:th06';
    const token = JSON.parse(f.storage.getItem(key)).token;
    await sync.resolve('th06', signal());
    assert.deepEqual(f.reads, [], 'manual review cannot borrow the launch reservation');
    if (review) assert.equal(await beforeStart(sync), 'continue');
    sync.started('th06');
    await until(() => journal(f)?.runId);
    assert.equal(await claim(), null, 'an older tab sees the product in use');
    sync.finished(true);
    await sync.flush();
    assert.equal(f.uploaded.length, 0);
    assert.ok(journal(f).runId, 'the background queue waits for the real owner to retire');
    assert.equal(JSON.parse(f.storage.getItem(key)).token, token);
    assert.ok(lock.assert());
    assert.equal(lock.signal.aborted, false);
  } finally {
    lock.release();
  }
  await sync.flush();
  assert.equal(sync.hasLocalPending('th06'), false);
  assert.equal(f.storage.getItem('eagler-cloud-sync-v1:lock:th06'), null);
});

test('one background flush shares its listing across unchanged journals for different games', async () => {
  const f=environment(), fingerprint=await api.localSaveFingerprint([]);
  const score12=PRODUCT_GAMES.th12.storage.scoreFile;
  f.current.products.push({id:'th12',game:'th12',multiplayer:false,files:[score12],requiredFiles:[score12],revision:0});
  for(const product of ['th06','th12']) f.storage.setItem('eagler-cloud-sync-v1:save:'+product, JSON.stringify({
    owner:'alice',product,revision:0,fingerprint,verifiedBase:true,runId:crypto.randomUUID(),
  }));
  const sync=f.makeSync();
  await sync.flush();
  assert.equal(sync.hasLocalPending('th06'),false);
  assert.equal(sync.hasLocalPending('th12'),false);
  assert.equal(f.requests.filter(item=>item.path==='v1/me/cloud-saves').length,1);
  assert.equal(f.uploaded.length,0);
});
for (const game of ['th16','th17']) test(game+' discovers save support through the shared cloud listing', async () => {
  const f=environment(), score='score'+game+'.dat';
  f.current={...f.current,products:[{id:game,game,multiplayer:false,revision:0,files:[score],requiredFiles:[score]}]};
  const sync=f.makeSync();
  assert.equal(await sync.beforeStart(game,signal()), 'continue');
  assert.ok(f.requests.some(request=>request.path==='v1/me/cloud-saves'));
  assert.ok(f.reads.some(names=>names.includes(score)));
});

async function localizedQueue({legacy=false,ja=22,chs=33}={}){
  const f=environment(),name='scoreth16.dat',sent=[],game='th16';
  const key='eagler-cloud-sync-v1:save:'+game;
  f.current={...f.current,products:[{id:game,game,multiplayer:false,revision:0,files:[name],requiredFiles:[name]}]};
  const accountRequest=globalThis.__cloudRequest;
  globalThis.__cloudRequest=async(path,body,options)=>{
    if(path!=='v1/me/cloud-saves/th16')return accountRequest(path,body,options);
    const file=body.get('files'),bytes=new Uint8Array(await file.arrayBuffer());
    sent.push([options.cacheOwner,file.name,...bytes]);
    const save=snapshot([manifestFile(file.name,bytes)]);
    return {...save,product:game,statistics:{...save.statistics,game}};
  };
  let language='ja';
  const ports={
    saveLanguage:()=>language,
    read:async(product,names,selected=language)=>{
      const byte=selected==='ja'?ja:chs;
      return byte===null?[]:[makeFile(name,[byte])];
    },
  };
  const playing=f.makeSync(ports);
  startRun(playing,game);
  await until(()=>JSON.parse(f.storage.getItem(key))?.runId);
  playing.dispose();
  const record=()=>JSON.parse(f.storage.getItem(key));
  assert.equal(record().language,'ja');
  if(legacy)f.storage.setItem(key,JSON.stringify({...record(),language:undefined}));
  language='lang_zh-hans';
  return {f,game,ports,sent,record,name,setLanguage:value=>{language=value;}};
}

test('TH16 sends the queued language after reopening and never gives another account that upload',async()=>{
  const {f,ports,sent,name,record}=await localizedQueue();
  const other=f.makeSync({...ports,user:'bob'});
  await other.flush();
  assert.deepEqual(sent,[]);
  other.dispose();
  const reopened=f.makeSync(ports);
  await reopened.flush();
  assert.deepEqual(sent,[['alice',name,22]]);
  assert.equal(record().runId,null);
  assert.equal(record().language,'ja');
});

test('two different TH16 saves with no recorded language wait across restarts for an explicit choice',async()=>{
  const {f,game,ports,sent,record,name,setLanguage}=await localizedQueue({legacy:true});
  const original=record(),first=f.makeSync(ports);
  await first.flush();
  assert.deepEqual(sent,[]);
  assert.equal(first.getSnapshot()?.error,'cloudSave.checkLanguage');
  assert.equal(first.hasLocalPending(game),true);
  first.dispose();
  const reviewed=[];
  const reopened=f.makeSync({...ports,decide:async(_kind,_product,_signal,_comparison,context,language)=>{
    reviewed.push([context,language]);
    return reviewed.length===1?'cancel':'local';
  }});
  await reopened.flush();
  await reopened.resolve(game,signal());
  await reopened.flush();
  assert.deepEqual(sent,[]);
  assert.deepEqual(record(),original);
  setLanguage('ja');
  await reopened.resolve(game,signal());
  assert.deepEqual(reviewed,[['manual','lang_zh-hans'],['manual','ja']]);
  assert.deepEqual(sent,[['alice',name,22]]);
  assert.equal(record().language,'ja');
  assert.equal(reopened.hasLocalPending(game),false);
});

for(const [ja,chs,byte,language] of [[22,null,22,'ja'],[null,33,33,'lang_zh-hans'],[22,22,22,'lang_zh-hans']])
  test('TH16 unambiguous old journal uses the only distinct save ('+ja+', '+chs+')',async()=>{
    const {f,ports,sent,record,name}=await localizedQueue({legacy:true,ja,chs});
    const reopened=f.makeSync(ports);
    await reopened.flush();
    assert.deepEqual(sent,[['alice',name,byte]]);
    assert.equal(record().language,language);
    assert.equal(record().runId,null);
  });

test('starting offline in the other language cannot silently replace a pending TH16 upload',async()=>{
  const {f,game,ports,sent,record}=await localizedQueue();
  const original=record(),reopened=f.makeSync(ports);
  startRun(reopened,game);
  await until(()=>reopened.getSnapshot()?.error||record().runId!==original.runId);
  reopened.finished();
  await reopened.flush();
  assert.deepEqual(record(),original);
  assert.deepEqual(sent,[]);
});

test('changing language during a TH16 comparison invalidates the choice',async()=>{
  const {f,game,ports,sent,record,setLanguage}=await localizedQueue({legacy:true});
  const original=record(),reopened=f.makeSync({...ports,decide:async()=>{setLanguage('ja');return 'local';}});
  await reopened.flush();
  await reopened.resolve(game,signal());
  assert.deepEqual(sent,[]);
  assert.deepEqual(record(),original);
  assert.equal(reopened.hasLocalPending(game),true);
});

test('a failed second directory read cannot grant permission to upload the first TH16 save',async()=>{
  const {f,game,ports,sent,record}=await localizedQueue({legacy:true});
  const original=record(),reopened=f.makeSync({...ports,read:(product,names,language)=>{
    if(language==='ja')throw new Error('storage unavailable');
    return ports.read(product,names,language);
  }});
  await reopened.flush();
  assert.deepEqual(sent,[]);
  assert.deepEqual(record(),original);
  assert.equal(reopened.hasLocalPending(game),true);
});

test('permission to replace another device does not choose a language for a legacy TH16 journal',async()=>{
  const {f,game,ports,sent,record}=await localizedQueue({legacy:true});
  const original=record(),seen=[];
  f.current.pending=[{...oldMarker(),product:game}];
  const sync=f.makeSync({...ports,
    decideStart:async kind=>{seen.push(kind);return true;},
    decide:async(_kind,_product,_signal,_comparison,context,language)=>{seen.push([context,language]);return 'cancel';},
  });
  sync.prepareLocalLaunch();
  assert.equal(await sync.beforeStart(game,signal()),'continue');
  sync.started(game);
  sync.finished();
  await sync.flush();
  assert.deepEqual(seen,['other-device',['launch','lang_zh-hans']]);
  assert.deepEqual(record(),original);
  assert.deepEqual(sent,[]);
  assert.equal(sync.hasLocalPending(game),true);
});

test('a run records its mounted TH16 directory even when the setting has already changed',async()=>{
  const {f,game,ports,sent,record,name}=await localizedQueue();
  f.storage.removeItem('eagler-cloud-sync-v1:save:'+game);
  const sync=f.makeSync(ports);
  sync.prepareLocalLaunch();
  sync.started(game,'ja');
  await until(()=>record()?.runId);
  assert.equal(record().language,'ja');
  sync.finished();
  await sync.flush();
  assert.deepEqual(sent,[['alice',name,22]]);
  assert.equal(record().language,'ja');
});

test('pending saves stay idle while a multiplayer room owns preparation', async () => {
  const f = environment();
  let inRoom = true;
  const sync = f.makeSync({files:[makeFile(scoreName,[1,2,3])],isRunning:() => inRoom});
  await beforeStart(sync);
  sync.started('th06');
  sync.finished();
  await sync.flush();
  const requests = f.requests.length;
  assert.equal(f.uploaded.length, 0);
  await sync.flush();
  assert.equal(f.requests.length, requests);
  inRoom = false;
  await sync.flush();
  assert.equal(f.uploaded.length, 1);
});

const oldMarker=(deviceId='550e8400-e29b-41d4-a716-446655440000',baseRevision=0)=>({
  product:'th06',deviceId,runId:'550e8400-e29b-41d4-a716-446655440001',baseRevision,startedAt:'2026-11-06T00:00:00.000Z',
});
async function until(test) {
  for(let i=0;i<200;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,2));}
  assert.fail('cloud save state did not settle');
}
function startRun(sync,product='th06') {sync.prepareLocalLaunch();sync.started(product);}

test('preparing a local game makes no cloud request and an offline run uploads after reconnection',async()=>{
  const f=environment(),bytes=new Uint8Array([4,5,6]),local=[makeFile(scoreName,bytes)];
  f.available=false;
  const sync=f.makeSync({files:local,decide:()=>assert.fail('an offline launch must not open a dialog')});
  sync.prepareLocalLaunch();
  await Promise.resolve();
  assert.equal(f.requests.length,0);
  sync.started('th06');
  await until(()=>journal(f)?.runId);
  assert.equal(journal(f).owner,'alice');
  assert.equal(f.requests.length,0);
  assert.equal(f.reads.length,0,'launch and live checks do not read or replace native saves');
  assert.equal(f.uploaded.length,0);
  sync.dispose();
  f.available=true;
  const reopened=f.makeSync({files:local});
  await reopened.flush();
  assert.equal(f.uploaded.length,1);
  assert.equal(f.uploaded[0].files[0].sha256,hash(bytes));
  assert.equal(journal(f).runId,null);
});

test('a tab without a compatible handoff receiver leaves the original game running',async()=>{
  const f=environment(),local=[makeFile(scoreName,[1,2,3])],seen=[];
  const first=f.makeSync({files:local});
  const second=f.makeSync({files:local,decideStart:async kind=>{seen.push(kind);return false;}});
  startRun(first);await until(()=>journal(f)?.runId);
  const original=journal(f);
  assert.equal(await beforeStart(second),'cancel');
  assert.deepEqual(seen,['tab-unavailable']);
  assert.equal(f.reads.length,0);
  assert.equal(journal(f).runId,original.runId);
  assert.equal(f.storage.getItem('eagler-cloud-sync-v1:review:th06'),null);
  first.finished();await first.flush();
  assert.equal(f.uploaded.length,1);
});

test('automatic cloud sync is account-scoped, pauses without losing its journal, and resumes after reload',async()=>{
  const f=environment(),local=[makeFile(scoreName,[1,2,3])],alicePref='eagler-cloud-sync-v1:paused:alice',bobPref='eagler-cloud-sync-v1:paused:bob';
  const alice=f.makeSync({files:local});
  assert.equal(alice.getEnabled(),true);
  startRun(alice);await until(()=>journal(f)?.runId);
  const registered=journal(f);
  local[0]=makeFile(scoreName,[4,5,6]);
  alice.setEnabled(false);alice.finished();await alice.flush();
  assert.equal(journal(f).runId,registered.runId);
  assert.equal(f.current.pending.length,0);assert.equal(f.uploaded.length,0);
  alice.dispose();
  const bob=f.makeSync({files:local,user:'bob'});
  assert.equal(bob.getEnabled(),true);
  bob.setEnabled(false);assert.equal(f.storage.getItem(alicePref),'1');assert.equal(f.storage.getItem(bobPref),'1');bob.dispose();
  const reopened=f.makeSync({files:local});
  assert.equal(reopened.getEnabled(),false);
  const requests=f.requests.length;
  startRun(reopened);await Promise.resolve();reopened.finished();await reopened.flush();
  assert.equal(f.requests.length,requests);
  assert.equal(journal(f).runId,registered.runId);
  reopened.setEnabled(true);await reopened.flush();
  assert.equal(f.uploaded.length,1);assert.equal(f.current.pending.length,0);
});

test('same-account tabs follow cloud sync preference storage events',()=>{
  const f=environment(),aliceOne=f.makeSync(),aliceTwo=f.makeSync(),pref='eagler-cloud-sync-v1:paused:alice';
  const changed=value=>{const event=new Event('storage');Object.defineProperty(event,'key',{value:pref});window.dispatchEvent(event);assert.equal(aliceTwo.getEnabled(),value);};
  aliceOne.setEnabled(false);changed(false);
  aliceOne.setEnabled(true);changed(true);
});

test('an account switch keeps the original journal and quarantines subsequent local changes',async()=>{
  const f=environment(),local=[makeFile(scoreName,[1,2])],alice=f.makeSync({files:local});
  startRun(alice);await until(()=>journal(f)?.runId);
  const original=journal(f);alice.dispose();
  const bob=f.makeSync({user:'bob',files:local,decide:()=>assert.fail('a different account must not gate play')});
  startRun(bob);await until(()=>bob.getSnapshot()?.error==='cloudSave.otherAccountPending');
  local[0]=makeFile(scoreName,[8,9]);bob.finished();await bob.flush();bob.dispose();
  assert.equal(journal(f).owner,'alice');assert.equal(journal(f).runId,original.runId);
  assert.equal(sessions(f).length,0);assert.equal(f.uploaded.length,0);
  const reopened=f.makeSync({files:local});await reopened.flush();
  assert.equal(f.uploaded.length,0,'Alice cannot automatically upload bytes changed during Bob’s run');
  assert.equal(reopened.hasLocalPending('th06'),true);
});

test('an obsolete marker for this browser is retired without uploading unchanged bytes',async()=>{
  const f=environment(),bytes=new Uint8Array([5,5,5]),local=[makeFile(scoreName,bytes)];
  const marker=oldMarker();
  f.storage.setItem('eagler-cloud-sync-v1:device',marker.deviceId);
  f.current=listing({revision:1,files:[manifestFile(scoreName,bytes)],pending:[marker]});
  const sync=f.makeSync({files:local});
  assert.equal(await beforeStart(sync),'continue');
  sync.started('th06');await until(()=>journal(f)?.runId);
  sync.finished();await sync.flush();
  assert.equal(f.requests.filter(item=>item.path==='v1/me/cloud-saves/th06/sessions/complete').length,1);
  assert.equal(f.current.pending.length,0);assert.equal(journal(f).runId,null);
  assert.equal(f.uploaded.length,0);
});

test('newer cloud data never replaces the running save and can be restored explicitly after exit',async()=>{
  const f=environment(),oldBytes=new Uint8Array([1,2]),newBytes=new Uint8Array([3,4]),local=[makeFile(scoreName,oldBytes)],restored=[];
  f.current=listing({revision:2,files:[manifestFile(scoreName,newBytes)]});
  const sync=f.makeSync({files:local,decide:async()=> 'cloud',restore:async(_product,save)=>{restored.push(save.revision);local[0]=makeFile(scoreName,newBytes);}});
  startRun(sync);await until(()=>journal(f)?.runId);
  const signal=new AbortController().signal;
  await sync.resolve('th06',signal);assert.deepEqual(restored,[]);
  sync.finished();await sync.flush();
  assert.equal(journal(f).revision,0);assert.ok(journal(f).runId);
  await sync.resolve('th06',signal);
  assert.deepEqual(restored,[2]);assert.equal(journal(f).revision,2);assert.equal(journal(f).runId,null);
  assert.equal(f.uploaded.length,0);
});

test('reopening the same browser after a forced close resumes committed files without an other-device decision',async()=>{
  const f=environment(),local=[makeFile(scoreName,[1])];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])]});
  const previous=f.makeSync({files:local});
  assert.equal(await beforeStart(previous),'continue');
  previous.started('th06');
  await until(()=>f.current.pending.length===1);
  const marker=f.current.pending[0];
  local[0]=makeFile(scoreName,[5]);
  previous.dispose();
  let preparing=true;
  const reopened=f.makeSync({files:local,isRunning:()=>preparing,
    decideStart:()=>assert.fail('the retained marker belongs to this browser'),
    decide:()=>assert.fail('only the browser save changed')});
  reopened.prepareLocalLaunch();
  assert.equal(await beforeStart(reopened),'continue');
  assert.deepEqual(f.current.pending,[marker]);
  reopened.started('th06');
  preparing=false;
  reopened.finished();
  await reopened.flush();
  assert.equal(f.uploaded.length,1);
  assert.equal(f.uploaded[0].files[0].sha256,hash([5]));
  assert.equal(f.current.pending.length,0);
});

test('other-device progress asks before reading local files and Stop leaves both versions intact',async()=>{
  const f=environment(),seen=[];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])],pending:[oldMarker()]});
  const sync=f.makeSync({files:[makeFile(scoreName,[9])],decideStart:async kind=>{seen.push(kind);return false;},
    decide:()=>assert.fail('pending progress gets a separate decision')});
  assert.equal(await beforeStart(sync),'cancel');
  assert.equal(await beforeStart(sync),'cancel','Stop does not acknowledge the other device');
  assert.deepEqual(seen,['other-device','other-device']);
  assert.equal(f.reads.length,0);
  assert.equal(journal(f),null);
  assert.equal(f.uploaded.length,0);
  assert.equal(sessions(f).length,0);
  assert.deepEqual(f.current.pending,[oldMarker()]);
});

test('Continue and overwrite uses browser progress and uploads only after exit',async()=>{
  const f=environment(),local=[makeFile(scoreName,[4,5,6])],seen=[];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1,2,3])],pending:[oldMarker()]});
  const sync=f.makeSync({files:local,decideStart:async kind=>{seen.push(kind);return true;},
    decide:()=>assert.fail('explicit overwrite needs no second confirmation')});
  assert.equal(await beforeStart(sync),'continue');
  assert.equal(f.uploaded.length,0);
  sync.started('th06');await until(()=>journal(f)?.runId);
  assert.equal(f.uploaded.length,0);
  sync.finished();await sync.flush();
  assert.equal(f.uploaded.length,1);
  assert.equal(f.uploaded[0].files[0].sha256,hash([4,5,6]));
  assert.equal(await beforeStart(sync),'continue');
  assert.deepEqual(seen,['other-device']);
  assert.equal(f.requests.some(item=>item.notify),false);
  assert.deepEqual(f.current.pending,[oldMarker()]);
});

test('a cloud revision that changes during confirmation requires renewed consent',async()=>{
  const f=environment(),local=[makeFile(scoreName,[8])],seen=[];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])],pending:[oldMarker()]});
  const sync=f.makeSync({files:local,decideStart:async kind=>{
    seen.push(kind);
    if(seen.length===1){f.current=listing({revision:2,files:[manifestFile(scoreName,[2])],pending:[oldMarker()]});return true;}
    return false;
  }});
  assert.equal(await beforeStart(sync),'cancel');
  assert.deepEqual(seen,['other-device','other-device']);
  assert.equal(journal(f),null);
  assert.equal(f.uploaded.length,0);
});

test('a failed local journal write does not register a remote run or upload untracked bytes',async()=>{
  const f=environment(),sync=f.makeSync({files:[makeFile(scoreName,[1])]});
  f.storage.blockedKey=journalKey;
  startRun(sync);await until(()=>sync.getSnapshot()?.error==='cloudSave.syncPending');
  sync.finished();await sync.flush();
  assert.equal(journal(f),null);assert.equal(f.requests.some(item=>item.path),false);
});

test('an unverified account cannot auto-upload guest files, and multiplayer skips cloud saves',async()=>{
  const f=environment(),local=[makeFile(scoreName,[6,7])],sync=f.makeSync({files:local});
  api.setAccountSession({status:'error'});
  startRun(sync,'th06mp');assert.equal(journal(f),null);
  startRun(sync);await until(()=>journal(f)?.unclaimed===true);
  api.setAccountSession({status:'member',user:{username:'alice',name:'Alice'}});
  sync.finished();await sync.flush();
  assert.equal(f.uploaded.length,0);assert.equal(sessions(f).length,0);
  assert.equal(sync.hasLocalPending('th06'),true);
});

test('an expired account sends no requests until a verified login is restored',async()=>{
  const f=environment(),local=[makeFile(scoreName,[7,8,9])],sync=f.makeSync({files:local});
  f.unauthorized=true;
  startRun(sync);await until(()=>journal(f)?.runId);
  sync.finished();await sync.flush();
  assert.equal(sync.getEnabled(),null);
  assert.equal(journal(f).owner,'alice');
  assert.equal(f.requests.filter(item=>item.path==='v1/me/cloud-saves').length,1);
  sync.finished();await sync.flush();
  window.dispatchEvent(new Event('online'));await sync.flush();
  assert.equal(f.requests.filter(item=>item.path==='v1/me/cloud-saves').length,1);
  assert.equal(f.uploaded.length,0);
  f.unauthorized=false;
  api.setAccountSession({status:'member',user:{username:'alice',name:'Alice'}});
  await sync.flush();
  assert.equal(f.uploaded.length,1);
});

test('a locally known expired session is skipped before the first cloud request',async()=>{
  const f=environment(),sync=f.makeSync();
  api.setAccountSession({status:'member',user:{username:'alice',name:'Alice'},expiresAt:Date.now()-1});
  startRun(sync);await until(()=>journal(f)?.unclaimed===true);
  sync.finished();await sync.flush();
  assert.equal(sync.getEnabled(),null);
  assert.equal(f.requests.some(item=>item.path),false);
});

test('cloud archive enforces the product allowlist and each file SHA before writes',async()=>{
  environment();
  api.setAccountSession({status:'member',user:{username:'alice',name:'Alice'}});
  const selected=file=>({...snapshot([file]),owner:'alice'});
  const bytes=new Uint8Array([7,6,5]),file=manifestFile(scoreName,bytes);
  globalThis.__downloadBlob=new Blob([zipSync({[scoreName]:bytes})]);
  const archive=await api.readCloudSaveArchive(selected(file),signal(),allowed);
  assert.deepEqual([...archive[scoreName]],[...bytes]);
  await assert.rejects(api.readCloudSaveArchive(selected(manifestFile('../escape.dat',bytes)),signal(),allowed),/manifest/i);
  const different=selected(manifestFile(scoreName,[9,9,9]));
  await assert.rejects(api.readCloudSaveArchive(different,signal(),allowed),/checksum/i);
  await assert.rejects(api.exportCloudSave(different,signal()),/checksum/i);

  const old='previous.dat';
  globalThis.__downloadBlob=new Blob([zipSync({[old]:bytes})]);
  const historical=selected(manifestFile(old,bytes));
  await assert.rejects(api.readCloudSaveArchive(historical,signal(),allowed),/manifest/i);
  const exported=await api.exportCloudSave(historical,signal());
  assert.deepEqual(await exported.arrayBuffer(),await globalThis.__downloadBlob.arrayBuffer());
});

test('restore rolls back a cancellation after its final mutation and never retires',async()=>{
  const controller=new AbortController(),original=new Map([[scoreName,[1,1]],[allowed[1],[2,2]]]);
  const files=new Map([...original].map(([name,bytes])=>[name,[...bytes]]));let retireCount=0,syncCount=0;
  const access={async send(command,{path,bytes}={}){
    if(command==='read'){if(!files.has(path))throw Object.assign(new Error('missing'),{errno:44});return {bytes:files.get(path)};}
    if(command==='write')files.set(path,[...bytes]);
    if(command==='remove')files.delete(path);
    if(command==='remove')controller.abort();
    return {};
  },async sync(){syncCount++;},async retire(){retireCount++;}};
  await assert.rejects(api.writeCloudSaveArchive(access,{[scoreName]:new Uint8Array([9,9])},controller.signal,allowed),{name:'AbortError'});
  assert.deepEqual([...files], [...original]);assert.equal(retireCount,0);assert.equal(syncCount,1,'rollback commits the original bytes');
});

test('restore rolls back earlier files when a later write fails',async()=>{
  const original=new Map([[scoreName,[1,1]],[allowed[1],[2,2]]]),files=new Map([...original].map(([name,bytes])=>[name,[...bytes]]));
  let writes=0,retireCount=0;
  const access={async send(command,{path,bytes}={}){
    if(command==='read'){if(!files.has(path))throw Object.assign(new Error('missing'),{errno:44});return {bytes:files.get(path)};}
    if(command==='write'){writes++;if(writes===2)throw new Error('write failed');files.set(path,[...bytes]);}
    if(command==='remove')files.delete(path);return {};
  },async sync(){},async retire(){retireCount++;}};
  await assert.rejects(api.writeCloudSaveArchive(access,{[scoreName]:new Uint8Array([3,3]),[allowed[1]]:new Uint8Array([4,4])},new AbortController().signal,allowed),/write failed/);
  assert.deepEqual([...files],[...original]);assert.equal(retireCount,0);
});

test('launch comparison shows both save sources and browser choice defers its explicit overwrite until exit',async()=>{
 const f=environment(),local=[makeFile(scoreName,[9,8,7])];f.current=listing({revision:3,files:[manifestFile(scoreName,[1,2,3])]});
 let seen;
 const sync=f.makeSync({files:local,decide:async(kind,product,signal,comparison,context)=>{seen={kind,product,comparison,context};return 'local';}});
 sync.prepareLocalLaunch('th06');
 assert.equal(await sync.beforeStart('th06',new AbortController().signal),'continue');
 assert.equal(seen.context,'launch');assert.equal(seen.comparison.cloud.revision,3);assert.equal(seen.comparison.local.files[0].bytes,3);
 assert.equal(f.uploaded.length,0,'launch never uploads before gameplay');
 assert.equal(journal(f).revision,3);sync.started('th06');await until(()=>journal(f)?.runId);
 sync.finished();await sync.flush();await until(()=>f.uploaded.length===1);
 assert.equal(f.uploaded[0].files[0].sha256,hash([9,8,7]));assert.equal(journal(f).runId,null);
});

test('launch cloud choice restores before native start and requests fresh native preparation',async()=>{
 const f=environment();f.current=listing({revision:2,files:[manifestFile(scoreName,[1])]});let restores=0;
 const sync=f.makeSync({files:[makeFile(scoreName,[2])],decide:async()=> 'cloud',restore:async(product,snapshot,signal,names,preparing)=>{assert.equal(preparing,true);assert.equal(snapshot.revision,2);restores++;}});
 sync.prepareLocalLaunch('th06');assert.equal(await sync.beforeStart('th06',new AbortController().signal),'reload');
 assert.equal(restores,1);assert.equal(f.uploaded.length,0);assert.equal(journal(f).revision,2);assert.equal(journal(f).runId,null);
});

test('choosing local while a cloud archive is being staged prevents the restore and upload', async () => {
  const f = environment();
  f.current = listing({revision: 2, files: [manifestFile(scoreName, [1])]});
  const choice = new AbortController();
  let staging = false;
  let finishStaging;
  const staged = new Promise(resolve => {finishStaging = resolve;});
  let wrote = false;
  const sync = f.makeSync({restore: async (_product, _snapshot, _signal, _files, _preparing, beforeWrite) => {
    staging = true;
    await staged;
    await beforeWrite();
    wrote = true;
  }});
  sync.prepareLocalLaunch();
  const launch = sync.beforeStart('th06', choice.signal, {
    beforeDecision: async () => {},
    beforeRestore: async () => {choice.signal.throwIfAborted();},
  });
  await until(() => staging);
  choice.abort();
  sync.deferLaunch('th06');
  finishStaging();
  await assert.rejects(launch, {name: 'AbortError'});
  assert.equal(wrote, false);
  sync.started('th06');
  sync.finished();
  await sync.flush();
  assert.equal(f.uploaded.length, 0);
});

test('skipping launch comparison plays browser bytes and never overwrites cloud on exit',async()=>{
 const f=environment();f.current=listing({revision:2,files:[manifestFile(scoreName,[1])]});
 const sync=f.makeSync({files:[makeFile(scoreName,[2])],decide:async()=> 'cancel'});
 sync.prepareLocalLaunch('th06');assert.equal(await sync.beforeStart('th06',new AbortController().signal),'continue');
 sync.started('th06');await Promise.resolve();sync.finished();await sync.flush();assert.equal(f.uploaded.length,0);assert.equal(f.requests.some(item=>item.notify),false);
});

test('identical browser and cloud versions start directly and claim the matching baseline',async()=>{
 const f=environment();f.current=listing({revision:4,files:[manifestFile(scoreName,[1])]});
 const sync=f.makeSync({files:[makeFile(scoreName,[1])],decide:()=>assert.fail('identical saves need no dialog')});
 sync.prepareLocalLaunch('th06');assert.equal(await sync.beforeStart('th06',new AbortController().signal),'continue');assert.equal(journal(f).revision,4);
});

test('a cloud head changed during the dialog is compared again instead of silently overwritten',async()=>{
 const f=environment();f.current=listing({revision:2,files:[manifestFile(scoreName,[1])]});let decisions=0;
 const sync=f.makeSync({files:[makeFile(scoreName,[8])],decide:async()=>{decisions++;if(decisions===1)f.current=listing({revision:3,files:[manifestFile(scoreName,[3])]});return 'local';}});
 sync.prepareLocalLaunch('th06');await sync.beforeStart('th06',new AbortController().signal);assert.equal(decisions,2);assert.equal(journal(f).revision,3);assert.equal(f.uploaded.length,0);
});

test('known expired accounts skip prelaunch metadata and preview requests',async()=>{
 const f=environment(),sync=f.makeSync({files:[makeFile(scoreName,[1])]});
 api.setAccountSession({status:'member',user:{username:'alice',name:'alice'},expiresAt:Date.now()-1});
 sync.prepareLocalLaunch('th06');assert.equal(await sync.beforeStart('th06',new AbortController().signal),'continue');assert.equal(f.requests.length,0);
});

test('an unresponsive cloud listing has a bounded wait and still allows local play',async()=>{
 const f=environment();globalThis.__cloudRequest=async(path)=>{f.requests.push({path});return new Promise(()=>{});};
 const sync=f.makeSync({files:[makeFile(scoreName,[1])],decide:()=>assert.fail('no remote data means no misleading comparison')});
 const start=Date.now();sync.prepareLocalLaunch('th06');
 assert.equal(await sync.beforeStart('th06',new AbortController().signal),'continue');
 assert.ok(Date.now()-start<3500);assert.equal(f.reads.length,0);assert.equal(f.uploaded.length,0);
});

test('a failed cloud restore falls back to local play and warns only once',async()=>{
 const f=environment();f.current=listing({revision:2,files:[manifestFile(scoreName,[1])]});const contexts=[];
 const sync=f.makeSync({files:[makeFile(scoreName,[2])],decide:async(_kind,_product,_signal,_comparison,context)=>{contexts.push(context);return 'cloud';},restore:async()=>{throw new Error('network failed');}});
 assert.equal(await beforeStart(sync),'continue');
 assert.deepEqual(contexts,['launch']);assert.equal(f.uploaded.length,0);
 assert.deepEqual(f.requests.filter(item=>item.notify).map(item=>item.notify),['cloudSave.restoreFailed']);
 assert.ok(f.storage.getItem('eagler-cloud-sync-v1:review:th06'));
});

test('explicit browser overwrite keeps cloud CAS protection after another device saves',async()=>{
 const f=environment(),local=[makeFile(scoreName,[8])];f.current=listing({revision:2,files:[manifestFile(scoreName,[1])]});
 const sync=f.makeSync({files:local,decide:async()=> 'local'});sync.prepareLocalLaunch('th06');await sync.beforeStart('th06',new AbortController().signal);
 sync.started('th06');await until(()=>journal(f)?.runId);f.current=listing({revision:3,files:[manifestFile(scoreName,[3])]});
 sync.finished();await sync.flush();assert.equal(f.uploaded.length,0);assert.equal(sync.getSnapshot()?.error,'cloudSave.syncConflict');
});

test('an unchanged browser fast-forwards across many cloud saves with only one latest snapshot',async()=>{
  const f=environment(),a=[makeFile(scoreName,[1])],b=[makeFile(scoreName,[1])],deviceB=new MemoryStorage(),restored=[];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])]});
  const noDialog=()=>assert.fail('a fast-forward must not ask for a choice');
  const syncA=f.makeSync({files:a,decide:noDialog,restore:async(_product,save)=>{
    restored.push(save.revision);a[0]=makeFile(scoreName,[8]);
  }});
  const syncB=f.makeSync({files:b,decide:noDialog,store:deviceB});
  assert.equal(await beforeStart(syncA),'continue');
  assert.equal(await beforeStart(syncB),'continue');
  for(let n=2;n<=8;n++){
    assert.equal(await beforeStart(syncB),'continue');
    syncB.started('th06');await until(()=>JSON.parse(deviceB.getItem(journalKey))?.runId);
    b[0]=makeFile(scoreName,[n]);
    syncB.finished();await syncB.flush();
    assert.equal(f.current.saves.length,1);
  }
  assert.equal(await beforeStart(syncA),'reload');
  assert.deepEqual(restored,[8]);assert.equal(journal(f).revision,8);
  assert.equal(journal(f).fingerprint,await api.localSaveFingerprint(a));
  assert.equal(await beforeStart(syncA),'continue');
  assert.equal(sessions(f).length,7);
});

test('simultaneous edits preserve the second browser and report a real divergence',async()=>{
  const f=environment(),a=[makeFile(scoreName,[1])],b=[makeFile(scoreName,[1])],deviceB=new MemoryStorage();
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])]});
  const seen=[];
  const syncA=f.makeSync({files:a,decide:async(_kind,_product,_signal,comparison)=>{seen.push(comparison.relation);return 'cancel';},
    restore:()=>assert.fail('a fork is never restored automatically')});
  const syncB=f.makeSync({files:b,store:deviceB});
  assert.equal(await beforeStart(syncA),'continue');
  syncA.started('th06');
  await until(()=>f.current.pending.length===1);
  const markerA=f.current.pending[0];
  assert.equal(await beforeStart(syncB),'continue');
  syncB.started('th06');
  await until(()=>f.current.pending.length===2);
  a[0]=makeFile(scoreName,[5]);b[0]=makeFile(scoreName,[9]);
  syncB.finished();await syncB.flush();
  syncA.finished();await syncA.flush();
  assert.equal(syncA.getSnapshot()?.error,'cloudSave.syncConflict');
  assert.equal(await beforeStart(syncA),'continue');
  assert.deepEqual(seen,['diverged']);assert.equal(f.uploaded.length,1);
  assert.equal(f.current.saves[0].files[0].sha256,hash([9]));
  assert.deepEqual(f.current.pending,[markerA],'a rejected upload keeps the unresolved device marker');
  syncA.dispose();
  const reopened=f.makeSync({files:a,decide:async(_kind,_product,_signal,comparison)=>{
    assert.equal(comparison.relation,'diverged');return 'local';
  }});
  assert.equal(await beforeStart(reopened),'continue');
  assert.deepEqual(f.current.pending,[markerA],'choosing the browser schedules upload after play');
  reopened.started('th06');await until(()=>f.storage.getItem('eagler-cloud-sync-v1:lock:th06')!==null);
  reopened.finished();await reopened.flush();
  assert.equal(f.current.saves[0].files[0].sha256,hash([5]));
  assert.equal(f.current.pending.length,0,'an accepted reconciliation ends the old marker');
});

test('missing local bytes load cloud automatically while an unverified legacy baseline asks once',async()=>{
  const f=environment(),local=[];
  f.current=listing({revision:3,files:[manifestFile(scoreName,[3])]});
  const seen=[];
  const sync=f.makeSync({files:local,decide:async(_kind,_product,_signal,comparison)=>{seen.push(comparison.relation);return 'cloud';},
    restore:async()=>{local[0]=makeFile(scoreName,[3]);}});
  assert.equal(await beforeStart(sync),'reload');assert.deepEqual(seen,[]);
  const current=journal(f);
  delete current.verifiedBase;
  f.storage.setItem(journalKey,JSON.stringify(current));
  f.current=listing({revision:4,files:[manifestFile(scoreName,[4])]});
  assert.equal(await beforeStart(sync),'reload');assert.deepEqual(seen,['unknown']);
});

test('a cloud deletion is not silently resurrected from an old browser',async()=>{
  const f=environment(),local=[makeFile(scoreName,[1])];
  f.current=listing({revision:1,files:[manifestFile(scoreName,[1])]});
  let asked=0;
  const sync=f.makeSync({files:local,decide:async(kind)=>{assert.equal(kind,'claim');asked++;return 'cancel';}});
  assert.equal(await beforeStart(sync),'continue');
  f.current=listing({revision:2});
  assert.equal(await beforeStart(sync),'continue');
  sync.started('th06');await Promise.resolve();sync.finished();await sync.flush();
  assert.equal(asked,1);assert.equal(f.uploaded.length,0);
});

for (const action of ['export', 'restore']) test(`account change during ${action} archive decoding invalidates even a later login with the same name`, async () => {
  environment();
  const account = {status:'member', user:{username:'alice', name:'Alice'}};
  const membership = new AbortController();
  api.setAccountSession({...account, signal:membership.signal});
  const bytes = Uint8Array.of(3, 2, 1);
  const selected = {...snapshot([manifestFile(scoreName,bytes)]), owner:'alice'};
  const reading = Promise.withResolvers(), content = Promise.withResolvers();
  globalThis.__downloadBlob = {size:128, arrayBuffer() {reading.resolve(); return content.promise;}};
  const result = action === 'export' ? api.exportCloudSave(selected,signal()) : api.readCloudSaveArchive(selected,signal(),allowed);
  await reading.promise;
  membership.abort();
  api.setAccountSession({status:'guest'});
  api.setAccountSession({...account, signal:signal()});
  content.resolve(zipSync({[scoreName]:bytes}).buffer);
  await assert.rejects(result, {name:'AbortError'});
});

for (const problem of ['quota', 'wrong-bytes', 'ignored-delete']) test(`restore rolls back the whole file set after ${problem}`, async () => {
  const original = new Map([[scoreName,[1,1]], [allowed[1],[2,2]]]);
  const files = new Map(original);
  let retired = false, syncs = 0;
  const access = {
    async send(command, {path, bytes}) {
      if (command === 'read') {
        if (!files.has(path)) throw Object.assign(Error('missing'), {errno:44});
        return {bytes:files.get(path)};
      }
      if (command === 'write') files.set(path,[...bytes]);
      if (command === 'remove' && problem !== 'ignored-delete') files.delete(path);
      return {};
    },
    async sync() {
      if (++syncs !== 1) return;
      if (problem === 'quota') throw new DOMException('Quota exceeded','QuotaExceededError');
      if (problem === 'wrong-bytes') files.set(scoreName,[9,0]);
    },
    async retire() {retired = true;},
  };
  await assert.rejects(api.writeCloudSaveArchive(access, {[scoreName]:Uint8Array.of(9,9)}, signal(), allowed),
    problem === 'quota' ? {name:'QuotaExceededError'} : /verification/i);
  assert.deepEqual(files, original);
  assert.equal(syncs, 2);
  assert.equal(retired, false);
});

test('empty or oversized cloud restore input never touches local files', async () => {
  let calls = 0;
  const access = {async send() {calls++; throw Error('unexpected read');}};
  for (const archive of [{}, {[scoreName]:new Uint8Array()}, {[scoreName]:new Uint8Array(4*1024*1024+1)}]) {
    await assert.rejects(api.writeCloudSaveArchive(access,archive,signal(),allowed),/Invalid cloud save/);
  }
  assert.equal(calls,0);
});

test('a successful cloud restore verifies both replacements and deletions before retiring once', async () => {
  const files = new Map([[scoreName,[1,1]], [allowed[1],[2,2]]]);
  const checked = [];
  let synced = false, retired = 0;
  const access = {
    async send(command, {path, bytes}) {
      if (command === 'read') {
        if (synced) checked.push(path);
        if (!files.has(path)) throw Object.assign(Error('missing'), {errno:44});
        return {bytes:files.get(path)};
      }
      if (command === 'write') files.set(path,[...bytes]);
      if (command === 'remove') files.delete(path);
      return {};
    },
    async sync() {synced = true;},
    async retire() {
      assert.deepEqual(checked, [scoreName, allowed[1]]);
      retired++;
    },
  };
  await api.writeCloudSaveArchive(access, {[scoreName]:Uint8Array.of(9,0,255)}, signal(), allowed);
  assert.deepEqual(files, new Map([[scoreName,[9,0,255]]]));
  assert.equal(retired, 1);
});

for (const choice of ['cancel','local']) test('manual preview expires on '+choice+' and cannot replace an approved file selection', async()=>{
  const f=environment(), files=[makeFile(scoreName,[1,0,255]),makeFile(allowed[1],[2])];
  f.current=listing({revision:3,files:[manifestFile(scoreName,[8])]});
  let preview;
  const sync=f.makeSync({files,decide:async(_kind,_product,_signal,comparison)=>{
    assert.ok(!f.requests.some(r=>r.body instanceof FormData));
    preview=comparison.preview;
    await preview.request(signal());
    assert.equal(f.uploaded.length,0);
    files.splice(0,2,makeFile(scoreName,[99]));
    return choice;
  }});
  await sync.resolve('th06',signal());
  const outgoing=f.requests.filter(r=>r.body instanceof FormData);
  assert.deepEqual(outgoing.map(r=>[r.path,r.body.get('baseRevision')]),[
    ['v1/me/cloud-saves/th06/preview',null],
    ...(choice==='local'?[['v1/me/cloud-saves/th06','3']]:[]),
  ]);
  for(const {body} of outgoing)assert.deepEqual(await Promise.all(body.getAll('files').map(async file=>
    [file.name,[...new Uint8Array(await file.arrayBuffer())]])),[[scoreName,[1,0,255]],[allowed[1],[2]]]);
  await assert.rejects(preview.request(signal()),{name:'AbortError'});
  assert.equal(f.uploaded.length,choice==='local'?1:0);
  assert.equal(f.reads.length,1);
});

for (const outcome of ['unchanged','restored','partial','silent','missing','unreadable','malformed','sync-failure','failed-sync-changed'])
  test('a rejected first write and rollback require confirmed original bytes: '+outcome, async()=>{
    const f=environment(), original=[1,0,255];
    f.current=listing({revision:2,files:[manifestFile(scoreName,[9])]});
    let bytes=[...original],writes=0,reads=0,syncs=0;
    const access={
      async send(command,{path,bytes:input}) {
        if(command==='read'){
          if(path!==scoreName)throw Object.assign(Error('missing'),{errno:44});
          if(syncs){
            reads++;
            if(outcome==='unreadable')throw Error('device unavailable');
            if(outcome==='malformed')return {bytes:[256]};
            if(outcome==='missing')throw Object.assign(Error('missing'),{errno:44});
          }
          return {bytes:[...bytes]};
        }
        assert.equal(path,scoreName);
        assert.equal(command,'write');
        if(++writes===1){
          if(outcome!=='unchanged')bytes=[...input];
          throw Error('first write failed');
        }
        if(outcome==='silent')return {};
        if(outcome!=='partial' && outcome!=='failed-sync-changed')bytes=[...input];
        throw Error('rollback write failed');
      },
      async sync(){syncs++;if(outcome==='sync-failure' || outcome==='failed-sync-changed')throw Error('sync failed');},
      async retire(){},
    };
    const sync=f.makeSync({files:[makeFile(scoreName,original)],decide:async()=> 'cloud',
      restore:(_product,_snapshot,signal,names)=>api.writeCloudSaveArchive(access,{[scoreName]:Uint8Array.of(9)},signal,names)});
    const result=await beforeStart(sync);
    const confirmed=outcome==='unchanged'||outcome==='restored';
    assert.equal(writes,2);
    assert.equal(syncs,1);
    assert.equal(reads,1,'the rollback must be read back even after a write error');
    assert.equal(result,confirmed?'continue':'cancel');
    assert.deepEqual(sync.getRecoveries().map(entry=>entry.names),confirmed?[]:[[scoreName]]);
    if(confirmed)assert.deepEqual(bytes,original);
    const mismatch=['partial','silent','missing'].includes(outcome);
    const warning=confirmed?'cloudSave.restoreFailed':mismatch?'cloudSave.restoreIncomplete':'cloudSave.restoreUnverified';
    assert.deepEqual(f.requests.filter(item=>item.notify).map(item=>item.notify),[warning]);
    assert.deepEqual(sync.getSnapshot(),{product:'th06',error:warning});
    assert.ok(f.storage.getItem('eagler-cloud-sync-v1:review:th06'));
    assert.equal(journal(f),null);
    await sync.flush();
    assert.equal(f.uploaded.length,0);
  });

test('a failed creation must also verify the removal of the new file', async()=>{
  let saved=false,removed=false;
  const access={
    async send(command) {
      if(command==='read'){
        if(!saved)throw Object.assign(Error('missing'),{errno:44});
        return {bytes:[9]};
      }
      if(command==='write'){saved=true;throw Error('write failed after create');}
      if(command==='remove')removed=true;
      return {};
    },
    async sync(){},async retire(){},
  };
  await assert.rejects(api.writeCloudSaveArchive(access,{[scoreName]:Uint8Array.of(9)},signal(),[scoreName]),
    {name:'CloudSaveRecoveryError',recovery:'incomplete'});
  assert.equal(removed,true);
});

test('repeated failed cloud restores keep independent local downloads only until account or page exit',async()=>{
  const f=environment(), downloads=[];
  f.current=listing({revision:2,files:[manifestFile(scoreName,[9])]});
  let original=[0,1,255];
  const sync=f.makeSync({files:[makeFile(scoreName,original)],decide:async()=> 'cloud',
    download(name,bytes,mime){downloads.push([name,[...new Uint8Array(bytes)],mime]);new Uint8Array(bytes).fill(0);},
    restore:(_product,_snapshot,signal,names)=>{
      let changed=false;
      return api.writeCloudSaveArchive({
        async send(command,{path}){
          if(path!==scoreName)throw Object.assign(Error('absent'),{errno:44});
          if(command==='read')return {bytes:changed?[99]:original};
          changed=true;
          throw Error('failed write');
        },
        async sync(){},async retire(){},
      },{[scoreName]:Uint8Array.of(9)},signal,names);
    }});
  await sync.resolve('th06',signal());
  original=[4,5,6];
  await sync.resolve('th06',signal());
  const [first,second]=sync.getRecoveries();
  assert.notEqual(first.id,second.id);
  assert.equal(downloads.length,0);
  for(const item of [second,first,first])await sync.downloadRecovery(item.id);
  assert.deepEqual(downloads,[[4,5,6],[0,1,255],[0,1,255]].map(bytes=>[scoreName,bytes,'application/octet-stream']));
  assert.ok(!JSON.stringify([...f.storage.values]).includes('0,1,255'));
  assert.deepEqual(f.uploaded,[]);
  api.setAccountSession({status:'member',user:{username:'bob',name:'Bob'}});
  api.setAccountSession({status:'member',user:{username:'alice',name:'Alice'}});
  assert.deepEqual(sync.getRecoveries(),[]);
  await sync.downloadRecovery(first.id);
  await sync.resolve('th06',signal());
  const [third]=sync.getRecoveries();
  assert.notEqual(third.id,first.id);
  sync.dispose();
  assert.deepEqual(sync.getRecoveries(),[]);
  await sync.downloadRecovery(third.id);
  assert.equal(downloads.length,3);
});
