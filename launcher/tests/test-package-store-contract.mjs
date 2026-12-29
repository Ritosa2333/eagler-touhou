import {test} from 'vitest';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {IDBFactory, IDBObjectStore, IDBKeyRange} from 'fake-indexeddb';
import {createHash} from 'node:crypto';
import {zlibSync} from 'fflate';
import {th075ResourcePackage,openTh075ManagedResources,splitTh075DataPackage,readTh075ResourceStatus} from '../package/th075-resources.mjs';
import {RESOURCE_SCHEMA,RESOURCE_LAYOUT} from '../src/contracts/th075-content.mts';
import {installPackageFromAcquisition} from '../package/package-installer.mjs';
import {readManagedRuntimeData,readManagedRuntimeResource} from '../src/launcher/runtime-preparation.mts';
import {createGameInstallation} from '../app/services/game-installation';
import {createPackageAcquisition} from '../app/services/package-acquisition';
import {startPreparedGameBackground} from '../app/services/game-preparation-background';
import {usesOnDemandOgg} from '../app/services/game-music-selection';
import {putPackageResourceObjects,readPackageObject,putPackageObject,garbageCollectPackageStore,retainPackageGeneration,releasePackageGeneration,readCurrentPackageGeneration} from '../package/package-store.mjs';
import { generationKey, openPackageStore, putPackageObjects, readPackageObjects, readPackageLeaseIds,
  PACKAGE_STORE_DB, PACKAGE_STORE_DB_VERSION, PACKAGE_LEASES } from "../package/package-store.mjs";

test("package store contract", async () => {
assert.throws(() => generationKey("th99", "generation-1"), /game id/,
  "Package Store must share Product Catalog game identity");

const source = await readFile(new URL("../package/package-store.mjs", import.meta.url), "utf8");
assert.match(source, /db\.transaction\(\[PACKAGE_INSTALLATIONS, PACKAGE_GENERATIONS\], "readwrite"\)/,
  "current/pending generation commit must remain one IndexedDB transaction; crash atomicity is a structural contract");
assert.match(source, /currentGeneration: generationId,[\s\S]*pendingGeneration: null/,
  "the same commit transaction must advance current and clear pending");

// Chromium rejects one structured-cloned IndexedDB value above 127 MiB, which a
// retail archive can exceed (TH20's th20.data is 144 MiB). Object bytes must be
// persisted as a Blob above a limit that stays clear of that ceiling.
const arrayBufferLimit = Number(/PACKAGE_OBJECT_ARRAYBUFFER_LIMIT = (\d+) \* 1024 \* 1024/.exec(source)?.[1]);
assert.ok(Number.isFinite(arrayBufferLimit) && arrayBufferLimit > 0 && arrayBufferLimit < 127,
  "the Package Store ArrayBuffer limit must stay below the browser structured-clone ceiling");
assert.match(source, /data\.byteLength > PACKAGE_OBJECT_ARRAYBUFFER_LIMIT[\s\S]{0,240}blob: new Blob\(\[data\]/,
  "an over-limit Package object must be stored as a Blob, never as one ArrayBuffer value");
assert.match(source, /value instanceof Blob[\s\S]{0,200}value\.size > PACKAGE_OBJECT_ARRAYBUFFER_LIMIT\) return \{ blob: value/,
  "an over-limit Blob acquisition must be persisted without first materializing it");
assert.match(source, /value\?\.blob instanceof Blob \|\| value\?\.data instanceof ArrayBuffer/,
  "Package Store records must keep accepting both Blob and ArrayBuffer storage");

console.log("Package Store crash-atomic commit and large-object storage: PASS");
});

function idbResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

test('package store open rejects on timeout or blockage and closes late connections', async () => {
  const calls = [];
  let request;
  const indexedDBFactory = {open(...args) {calls.push(args); request = {}; return request;}};
  let closed = 0;
  const late = {target: {result: {close() {closed++;}}}};
  await assert.rejects(openPackageStore(indexedDBFactory, {timeoutMs: 0}), /Package Store open timed out/);
  request.onsuccess(late);
  assert.equal(closed, 1);
  const reading = readPackageLeaseIds('th08', {indexedDBFactory});
  request.onblocked();
  await assert.rejects(reading, /Package Store open blocked/);
  request.onsuccess(late);
  assert.equal(closed, 2);
  assert.deepEqual(calls, [[PACKAGE_STORE_DB, PACKAGE_STORE_DB_VERSION], [PACKAGE_STORE_DB]]);
});

test('package lease reads leave missing and older databases alone', async () => {
  const indexedDBFactory = new IDBFactory(), options = {indexedDBFactory};
  await assert.rejects(readPackageLeaseIds('th99', options), /game id/);
  await assert.rejects(readPackageLeaseIds('th08', {indexedDBFactory: null}), /IndexedDB unavailable/);
  assert.deepEqual(await readPackageLeaseIds('th08', options), []);
  assert.deepEqual(await indexedDBFactory.databases(), []);

  const request = indexedDBFactory.open(PACKAGE_STORE_DB, 1);
  request.onupgradeneeded = () => request.result.createObjectStore('objects');
  const older = await idbResult(request);
  let changes = 0;
  older.onversionchange = () => {changes++; older.close();};
  try {
    assert.deepEqual(await readPackageLeaseIds('th08', options), []);
    assert.equal(changes, 0);
    assert.deepEqual([...older.objectStoreNames], ['objects']);
    assert.deepEqual(await indexedDBFactory.databases(), [{name: PACKAGE_STORE_DB, version: 1}]);
  } finally {older.close();}
});

test('package lease reads observe committed competitors without renewing or cleaning records', async () => {
  const indexedDBFactory = new IDBFactory(), options = {indexedDBFactory, now: Date.UTC(2026, 0, 10)};
  const week = 7 * 24 * 60 * 60 * 1000;
  const retain = (game, leaseId, age) => retainPackageGeneration(game, 'data-a', {...options, leaseId, now: options.now - age});
  const [initial] = await Promise.all([readPackageLeaseIds('th10', options), retain('th10', 'first', 0)]);
  assert.deepEqual(initial, [], 'a missing-store probe cannot prevent the concurrent installation');
  await retain('th10', 'runtime-th10-2-other', week - 1);
  await retain('th10', 'expired', week);
  await retain('th10', 'older', week + 1);
  await retain('th10', 'multiplayer', 0);
  await retain('th08', 'another-game', 0);
  const db = await openPackageStore(indexedDBFactory);
  try {
    const rows = () => idbResult(db.transaction(PACKAGE_LEASES).objectStore(PACKAGE_LEASES).getAll());
    const before = await rows();
    assert.deepEqual(await readPackageLeaseIds('th10', options), ['first', 'multiplayer', 'runtime-th10-2-other']);
    assert.deepEqual(await readPackageLeaseIds('th08', options), ['another-game']);
    assert.deepEqual(await rows(), before, 'even expired leases must stay byte-for-byte unchanged');

    const writer = db.transaction(PACKAGE_LEASES, 'readwrite');
    writer.objectStore(PACKAGE_LEASES).delete('first');
    const pending = readPackageLeaseIds('th10', options);
    assert.deepEqual(await pending, ['multiplayer', 'runtime-th10-2-other']);
    await releasePackageGeneration('multiplayer', options);
    assert.deepEqual(await readPackageLeaseIds('th10', {...options, now: options.now + 1}), []);
  } finally {db.close();}
});

test('package object batches preserve bytes and reject partial writes', async () => {
  const indexedDBFactory = new IDBFactory(), options = {indexedDBFactory};
  const count = async () => {
    const db = await openPackageStore(indexedDBFactory);
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('objects').objectStore('objects').count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  };
  const backing = new Uint8Array([99, 1, 2, 99]);
  const ids = await putPackageObjects([backing.subarray(1, 3), new Blob(['abc'])], options);
  assert.equal(new Set(ids).size, 2);
  const objects = await readPackageObjects(ids, options);
  assert.deepEqual(new Uint8Array(await objects.get(ids[0]).blob.arrayBuffer()), new Uint8Array([1, 2]));
  assert.equal(await objects.get(ids[1]).blob.text(), 'abc');
  assert.deepEqual(await putPackageObjects([], options), []);
  await assert.rejects(putPackageObjects([new Uint8Array([3]), 'invalid'], options), /binary data/);
  assert.equal(await count(), 2);

  const detached = new ArrayBuffer(1);
  structuredClone(detached, {transfer: [detached]});
  await assert.rejects(putPackageObjects([new Uint8Array([3]), detached], options));
  assert.equal(await count(), 2, 'a synchronous clone failure rolls back earlier queued writes');

  const put = IDBObjectStore.prototype.put;
  let aborted = false;
  IDBObjectStore.prototype.put = function (...args) {
    const request = put.apply(this, args);
    if (!aborted) {
      aborted = true;
      queueMicrotask(() => this.transaction.abort());
    }
    return request;
  };
  try {
    await assert.rejects(putPackageObjects([new Uint8Array([4]), new Blob(['def'])], options));
  } finally { IDBObjectStore.prototype.put = put; }
  assert.equal(await count(), 2, 'aborting a batch preserves existing objects and writes no partial batch');
});

test('th075 music installation declares the album and fetches only tracks opened by playback',async()=>{
  const saved={indexedDB:globalThis.indexedDB,IDBKeyRange:globalThis.IDBKeyRange};
  globalThis.indexedDB=new IDBFactory();globalThis.IDBKeyRange=IDBKeyRange;
  const baseUrl='https://assets.invalid/',digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  try {
    const catalog=new Uint8Array(16),prepared=await th075ResourcePackage({schema:RESOURCE_SCHEMA,
      gameplayIdentity:'eagler-touhou/th075-netplay/1:'+digest(catalog),
      files:[{path:'/music/catalog.bin',bytes:catalog.length,sha256:digest(catalog)}]});
    const {descriptor,payloads}=prepared;
    for(const name of ['msgothic.ttc','unifont.otf']) {
      const bytes=new TextEncoder().encode('fixture '+name);
      descriptor.files[name]={target:'/'+name,source:name,revision:digest(bytes),sha256:digest(bytes),bytes:bytes.length};
      descriptor.base.files.push(name);payloads.set(name,new Blob([bytes]));
    }
    const localDescriptor=structuredClone(descriptor),responses=new Map();
    for(const [id,payload]of payloads)responses.set(new URL(descriptor.files[id].source,baseUrl).href,payload);
    descriptor.components.ogg={type:'ogg',files:[]};
    for(let n=0;n<34;n++) {
      const id='song'+n,name=n===0?'sys00_op.ogg':n+'.ogg',bytes=new TextEncoder().encode('OggS track '+n);
      descriptor.files[id]={target:'/music/'+name,source:'music/'+name,revision:digest(bytes),sha256:digest(bytes),bytes:bytes.length};
      descriptor.components.ogg.files.push(id);responses.set(baseUrl+'music/'+name,bytes);
    }
    responses.set(baseUrl+'th075.package.json',JSON.stringify(descriptor));
    const metadata={siteManifest:{shared:{resourceMode:'external'},games:{th075:{gameData:{layout:RESOURCE_LAYOUT},music:{}}}},
      releaseCatalog:{schema:'eagler-touhou/release-catalog/1',games:{th075:{revision:descriptor.revision,descriptor:'th075.package.json'}}}};
    const requests=[],fetchImpl=async url=>{requests.push(String(url));assert.ok(responses.has(String(url)),String(url));return new Response(responses.get(String(url)));};
    const acquisition=createPackageAcquisition({baseUrl,translate:key=>key,fetchImpl,
      metadata:{getSnapshot:()=>metadata,initialize:async()=>{}}});
    const installation=createGameInstallation({acquisition,baseUrl,translate:key=>key});
    // Exercise both a published installation and a DATA-only local import.
    for(const local of [false,true]) {
      if(local)await installPackageFromAcquisition({descriptor:localDescriptor,source:'local',desiredFileIds:localDescriptor.base.files,acquire:async id=>payloads.get(id)});
      requests.length=0;let ready=false;
      await installation.download({game:'th075',version:'original',music:true},{signal:new AbortController().signal,
        onTotals(){},onNetwork(){},onRequiredReady:()=>{ready=true;}},fetchImpl);
      const {generation}=await readCurrentPackageGeneration('th075');
      assert.equal(ready,true);assert.equal(generation.descriptor.components.ogg.files.length,34);
      assert.equal(usesOnDemandOgg(generation),true);
      assert.equal(requests.some(url=>url.endsWith('.ogg')),false,'installation must not fetch an album');
      assert.equal(Object.keys(generation.files).some(id=>id.startsWith('song')||id.startsWith('optional-ogg')),false);
      await startPreparedGameBackground({epoch:1,deferredUpdate:null,prepared:{music:'ogg-stream',plan:{game:'th075',generation}},
        input:{productId:'th075',settings:{gameVersion:'original'},acquisition,translate:key=>key,
          runtime:{getSnapshot:()=>({epoch:1,game:'th075',launched:true,music:'ogg'}),extendOggResources:()=>assert.fail('demand music must not be bulk mounted')}}});
      assert.equal(requests.some(url=>url.endsWith('.ogg')),false,'background preparation must not fetch an album');
    }
    const {generation}=await readCurrentPackageGeneration('th075'),options={readData:readManagedRuntimeData,readResource:readManagedRuntimeResource,baseUrl,fetchImpl};
    const reader=await openTh075ManagedResources(generation,options);requests.length=0;
    await Promise.all([reader.read('/music/sys00_op.ogg'),reader.read('/music/sys00_op.ogg')]);
    assert.deepEqual(requests,[baseUrl+'music/sys00_op.ogg']);
    const reopened=await openTh075ManagedResources(generation,options);
    await reopened.read('/music/sys00_op.ogg');assert.equal(requests.length,1,'reopening must reuse Package Store');
    await reopened.read('/music/1.ogg');assert.deepEqual(requests,[baseUrl+'music/sys00_op.ogg',baseUrl+'music/1.ogg']);
    assert.equal((await readTh075ResourceStatus(generation)).cachedObjects,2);
    const incomplete=structuredClone(generation);delete incomplete.descriptor.files['optional-ogg-0'].bytes;
    assert.equal(usesOnDemandOgg(incomplete),false,'unverified progressive imports use the existing import path');
    metadata.siteManifest.shared.gameDataImportOnly=true;requests.length=0;
    await assert.rejects(installation.download({game:'th075',version:'original',music:true},
      {signal:new AbortController().signal,onTotals(){},onNetwork(){}},fetchImpl),/installResources.musicMissing/);
    assert.equal(requests.some(url=>url.endsWith('.ogg')),false,'import-only policy still forbids remote music');
  } finally {Object.assign(globalThis,saved);}
});

test('th075 demand resources share imported bytes, survive live generations and reject stale reads',async()=>{
  const saved={indexedDB:globalThis.indexedDB,IDBKeyRange:globalThis.IDBKeyRange};
  globalThis.indexedDB=new IDBFactory();globalThis.IDBKeyRange=IDBKeyRange;
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const path='/resources/base/data/character/00.dat.z',catalog=new Uint8Array(16);
  const pack=text=>{const raw=new TextEncoder().encode(text),header=new Uint8Array(4);new DataView(header.buffer).setUint32(0,raw.length,true);return {raw,bytes:new Uint8Array([...header,...zlibSync(raw,{level:1})])};};
  async function prepare(text){
    const value=pack(text),file={path,bytes:value.bytes.length,sha256:digest(value.bytes),rawBytes:value.raw.length,rawSha256:digest(value.raw)};
    const prepared=await th075ResourcePackage({schema:RESOURCE_SCHEMA,gameplayIdentity:'eagler-touhou/th075-netplay/1:'+digest(text),files:[{path:'/music/catalog.bin',bytes:catalog.length,sha256:digest(catalog)},file]},{layout:RESOURCE_LAYOUT});
    return {...prepared,value,file,id:Object.keys(prepared.descriptor.files).find(id=>prepared.descriptor.files[id].target===path)};
  }
  const install=p=>installPackageFromAcquisition({descriptor:p.descriptor,desiredFileIds:['game-data'],source:'remote',acquire:async id=>p.payloads.get(id)});
  try{
    const prepared=await prepare('first'),installed=await install(prepared);let requests=0;
    const options={readData:readManagedRuntimeData,readResource:readManagedRuntimeResource,baseUrl:'https://assets.invalid/',fetchImpl:async()=>{requests++;return new Response(prepared.value.bytes);}};
    const content=await openTh075ManagedResources(installed.generation,options);
    const cancelled=new AbortController();cancelled.abort();
    await assert.rejects(content.read(path,cancelled.signal),{name:'AbortError'});
    assert.equal(requests,0,'an expired resource barrier cannot start another download');
    const read=await Promise.all([content.read(path),content.read(path)]);
    assert.equal(requests,1);assert.deepEqual(read[0],prepared.value.bytes);assert.deepEqual(read[1],prepared.value.bytes);
    await garbageCollectPackageStore();assert(await readPackageObject('obj-'+prepared.file.sha256));
    const status=await readTh075ResourceStatus(installed.generation);
    assert.equal(status.totalObjects,2);assert.equal(status.cachedObjects,1);assert.equal(status.cachedBytes,prepared.value.bytes.length);
    assert.equal(status.files.find(file=>file.path===path).present,true);
    const catalogId=Object.keys(prepared.descriptor.files).find(id=>prepared.descriptor.files[id].target==='/music/catalog.bin');
    await assert.rejects(putPackageResourceObjects('th075',installed.generation.id,[{fileId:catalogId,value:catalog},{fileId:prepared.id,value:new Uint8Array([9])}]),/declaration mismatch/);
    assert.equal(await readPackageObject('obj-'+digest(catalog)),null,'a failed cache batch writes no prefix');
    let selectedRequests=0;
    const downloader=createGameInstallation({baseUrl:'https://assets.invalid/',translate:key=>key,acquisition:{
      getOriginalMusicTask:()=>null,readCurrent:readCurrentPackageGeneration,refreshInstalled:async()=>{},
      getMetadata:()=>({siteManifest:{shared:{resourceMode:'hosted'}}}),
      getPackageFetch:()=>async()=>{selectedRequests++;return new Response(catalog);},
    }});
    const selected=await downloader.downloadResources('th075','original',[catalogId]);
    assert.equal(selectedRequests,1);assert.equal((await readTh075ResourceStatus(selected)).cachedObjects,2);
    await downloader.downloadResources('th075','original',[catalogId]);assert.equal(selectedRequests,1,'selected downloads reuse cached objects');
    const offline=await openTh075ManagedResources(installed.generation,{...options,fetchImpl:async()=>assert.fail('cached bytes must work offline')});
    assert.deepEqual(await offline.read(path),prepared.value.bytes);
    const imported=await installPackageFromAcquisition({descriptor:prepared.descriptor,source:'local',desiredFileIds:['game-data',prepared.id],acquire:async()=>assert.fail('import must reuse existing object')});
    assert.equal(imported.generation.files[prepared.id].objectId,'obj-'+prepared.file.sha256);
    await retainPackageGeneration('th075',imported.generation.id,{leaseId:'old-runtime'});
    const newer=await prepare('second'),next=await install(newer);
    await garbageCollectPackageStore();assert(await readPackageObject('obj-'+prepared.file.sha256),'an old running Runtime pins its resources');
    await releasePackageGeneration('old-runtime');await garbageCollectPackageStore();
    assert.equal(await readPackageObject('obj-'+prepared.file.sha256),null,'retired resources are collectible');
    let current=true,release,started;
    const requested=new Promise(resolve=>{started=resolve;});
    const guarded=await openTh075ManagedResources(next.generation,{...options,checkCurrent:()=>{if(!current)throw Error('session superseded');},fetchImpl:async()=>{started();return new Promise(resolve=>{release=()=>resolve(new Response(newer.value.bytes));});}});
    const pending=guarded.read(path);await requested;current=false;release();
    await assert.rejects(pending,/superseded/);assert.equal(await readPackageObject('obj-'+newer.file.sha256),null);
    const repaired=await openTh075ManagedResources(next.generation,{...options,fetchImpl:async()=>new Response(newer.value.bytes)});
    await repaired.read(path);await putPackageObject(new Uint8Array([0]),{objectId:'obj-'+newer.file.sha256});
    const retry=await openTh075ManagedResources(next.generation,{...options,fetchImpl:async()=>new Response(newer.value.bytes)});
    assert.deepEqual(await retry.read(path),newer.value.bytes,'corrupt cached bytes are fetched and repaired');
    const duplicate=await prepare('two paths share one object');
    duplicate.descriptor.files.alias={...duplicate.descriptor.files[duplicate.id],target:'/resources/base/data/character/01.dat.z'};
    duplicate.descriptor.components.resources.files.push('alias');
    let acquisitions=0;
    const shared=await installPackageFromAcquisition({descriptor:duplicate.descriptor,source:'remote',desiredFileIds:['game-data',duplicate.id,'alias'],
      acquire:async id=>{if(id==='game-data')return duplicate.payloads.get(id);acquisitions++;return duplicate.value.bytes;}});
    assert.equal(acquisitions,1,'identical logical resources are acquired once even within a write batch');
    assert.equal(shared.generation.files.alias.objectId,shared.generation.files[duplicate.id].objectId);
  }finally{globalThis.indexedDB=saved.indexedDB;globalThis.IDBKeyRange=saved.IDBKeyRange;}
});

test('th075 legacy migration preserves other resources and the original installation on failure',async()=>{
  const saved={indexedDB:globalThis.indexedDB,IDBKeyRange:globalThis.IDBKeyRange};
  globalThis.indexedDB=new IDBFactory();globalThis.IDBKeyRange=IDBKeyRange;
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  try{
    const raw=new TextEncoder().encode('original story resource'),header=new Uint8Array(4);new DataView(header.buffer).setUint32(0,raw.length,true);
    const z=new Uint8Array([...header,...zlibSync(raw,{level:6})]),catalog=new Uint8Array(16),payload=[catalog,z,new Uint8Array(4)];
    const paths=['/music/catalog.bin','/resources/base/data/character/sakuya/stage1.dat.z','/fonts/original-glyphs.bin'];let offset=0;
    const rows=payload.map((bytes,i)=>{const row={path:paths[i],offset,bytes:bytes.length,sha256:digest(bytes)};offset+=bytes.length;return row;});
    const table=new TextEncoder().encode(JSON.stringify({schema:'eagler-touhou/th075-content/1',files:rows})),head=new Uint8Array(12);head.set(new TextEncoder().encode('E75DATA1'));new DataView(head.buffer).setUint32(8,table.length,true);
    const data=new Blob([head,table,...payload]),font=new Blob(['font reference']);
    const descriptor={schema:'eagler-touhou/package/1',game:'th075',revision:'legacy',runtimeRequirement:{protocol:'eagler-touhou/1',target:'th075',dataFile:'game-data'},
      files:{'game-data':{target:'/th075.data',source:'th075.data',revision:'legacy',bytes:data.size,sha256:await digest(new Uint8Array(await data.arrayBuffer()))},font:{target:'/msgothic.ttc',source:'msgothic.ttc',revision:'font'}},base:{files:['game-data','font']},components:{}};
    const old=await installPackageFromAcquisition({descriptor,source:'local',desiredFileIds:['game-data','font'],acquire:async id=>id==='game-data'?data:font});
    const progress=[];
    const converted=await splitTh075DataPackage(old.generation,{readData:readManagedRuntimeData,onProgress:value=>progress.push(value)});
    assert.deepEqual(progress,[{completed:0,total:2},{completed:1,total:2},{completed:2,total:2}],
      'conversion progress counts usable resources and excludes retired glyphs');
    assert.equal(Object.values(converted.descriptor.files).some(file=>file.target.startsWith('/fonts/')),false);
    const cancelled=new AbortController();
    await assert.rejects(splitTh075DataPackage(old.generation,{readData:readManagedRuntimeData,signal:cancelled.signal,
      onProgress:()=>cancelled.abort()}),{name:'AbortError'});
    assert.equal((await readCurrentPackageGeneration('th075')).generation.id,old.generation.id);
    assert.equal(converted.descriptor.files['game-data'].target,'/th075.resources.json');
    assert.equal(converted.descriptor.runtimeRequirement.th075Resources,1);assert(converted.descriptor.files.font);
    await assert.rejects(installPackageFromAcquisition({descriptor:converted.descriptor,source:'local',reuseCurrent:true,expectedGenerationId:old.generation.id,
      desiredFileIds:['font',...converted.payloads.keys()],acquire:async()=>{throw Error('interrupted migration');}}),/interrupted/);
    assert.equal((await readCurrentPackageGeneration('th075')).generation.id,old.generation.id);
    const next=await installPackageFromAcquisition({descriptor:converted.descriptor,source:'local',reuseCurrent:true,expectedGenerationId:old.generation.id,
      desiredFileIds:['font',...converted.payloads.keys()],acquire:async id=>converted.payloads.get(id)});
    assert.equal(next.generation.files.font.objectId,old.generation.files.font.objectId);
    await garbageCollectPackageStore();assert.equal(await readPackageObject(old.generation.files['game-data'].objectId),null);
    const resource=Object.entries(converted.descriptor.files).find(([,file])=>file.target.endsWith('.z'));
    const bytes=await readManagedRuntimeResource(next.generation,resource[0]);
    assert.equal(resource[1].rawSha256,digest(raw));assert(bytes.buffer.byteLength>4);
  }finally{globalThis.indexedDB=saved.indexedDB;globalThis.IDBKeyRange=saved.IDBKeyRange;}
});
