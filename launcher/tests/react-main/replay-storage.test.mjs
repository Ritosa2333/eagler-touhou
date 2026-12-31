import {test, beforeAll as before, afterAll as after} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {IDBFactory,IDBKeyRange} from 'fake-indexeddb';
import {openStore as openTh12Store} from '../../../ports/th12/src/storage.mjs';
import {openStore as openTh12MultiplayerStore} from '../../../ports/th12-mp/src/storage.mjs';
import {OwnedReplayStore} from '../../../ports/th128/site/runtime/sound.mjs';
import {replayFile} from '../../../ports/th128/tests/launcher-session/replay-idb.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));let work,createReplayStorageReader;
before(async()=>{await mkdir(resolve(root,'.cache'),{recursive:true});work=await mkdtemp(resolve(root,'.cache/replay-storage-'));const out=resolve(work,'reader.mjs');await build({entryPoints:[resolve(root,'app/services/replay-storage.ts')],outfile:out,bundle:true,platform:'node',format:'esm',logLevel:'silent'});({createReplayStorageReader}=await import(pathToFileURL(out).href));});
after(async()=>{if(work)await rm(work,{recursive:true,force:true});});
const match={schema:'eagler-touhou/th09-match-replay/1',names:['甲','乙'],startedAt:1000,frames:600,winner:1,roundStarts:[0,160,400]};
async function seed(factory,name,entries,version=21){const db=await new Promise((ok,no)=>{const r=factory.open(name,version);r.onupgradeneeded=()=>r.result.createObjectStore('FILE_DATA');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});await new Promise((ok,no)=>{const tx=db.transaction('FILE_DATA','readwrite');for(const [path,contents]of entries)tx.objectStore('FILE_DATA').put({contents,mode:0o100666,timestamp:new Date(2000)},name+'/'+path);tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});db.close();}
function signedBytes(bytes){const buffer=new ArrayBuffer(bytes.length+8);new Uint8Array(buffer,3,bytes.length).set(bytes);return new Int8Array(buffer,3,bytes.length);}
function extendedReplay(magic,version,payload){
  const bytes=new Uint8Array(4+payload.length+24),view=new DataView(bytes.buffer),end=bytes.length-24;
  bytes.set([128,255,84,57]);bytes.set(payload,4);
  bytes.set(new TextEncoder().encode(magic),end);view.setUint32(end+8,9,true);view.setUint32(end+12,version,true);view.setUint32(end+16,payload.length,true);
  let hash=2166136261;for(let offset=4;offset<end;offset++)hash=Math.imul(hash^bytes[offset],16777619)>>>0;view.setUint32(end+20,hash,true);return bytes;
}
test('th16 multiplayer lists only matching multiplayer slots in the active language directory', async () => {
  const factory = new IDBFactory(), reader = createReplayStorageReader(() => ({indexedDB: factory, keyRange: IDBKeyRange}));
  await seed(factory, '/savesth16mp', [
    ['jp/replay/th16mp_01.rpy', Uint8Array.of(1)],
    ['chs/replay/th16mp_02.rpy', Uint8Array.of(2)],
    ['chs/replay/th16_03.rpy', Uint8Array.of(3)],
  ]);
  await seed(factory, '/savesth16', [['jp/replay/th16_01.rpy', Uint8Array.of(4)]]);
  assert.deepEqual((await reader.read('th16mp')).map(file => file.path), ['replay/th16mp_01.rpy']);
  assert.deepEqual((await reader.read('th16mp', {language: 'lang_zh-hans'})).map(file => file.path), ['replay/th16mp_02.rpy']);
  assert.deepEqual((await reader.read('th16')).map(file => file.path), ['replay/th16_01.rpy']);
});

function motionReplay(version){
  const payload=new Uint8Array(version===2?92:81),view=new DataView(payload.buffer);
  payload[0]=1;
  if(version===2){view.setUint32(80,31,true);view.setFloat32(84,12.5,true);view.setFloat32(88,-6.25,true);}
  return extendedReplay('THMOTION',version,payload);
}
test('th02 lists and downloads native REP files directly from the separate replay mount',async()=>{
  const factory=new IDBFactory(),reader=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  const bytes=Uint8Array.of(83,79,69,87,82,80,76,89,0,128,255);
  await seed(factory,'/soew/rep',[
    ['slot-00.rep',signedBytes(bytes)],['old.rep',bytes],['backup/slot-01.rep',bytes],
    ['slot-00.slowdown',bytes],['th02mp_00.rpy',bytes],
  ]);
  await seed(factory,'/soew/save',[['replay/slot-00.rep',Uint8Array.of(1)]]);
  const paths=['replay/old.rep','replay/slot-00.rep'];
  assert.deepEqual((await reader.list('th02')).map(row=>row.path),paths);
  assert.deepEqual((await reader.read('th02',{directory:'replay'})).map(row=>row.path),paths);
  for(const path of paths)assert.deepEqual((await reader.read('th02',{path}))[0].bytes,bytes);
  assert.deepEqual(await reader.read('th02mp'),[]);
});
test('th02 multiplayer reads its own replay slots and folders separately from solo',async()=>{
  const factory=new IDBFactory(),reader=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  await seed(factory,'/soew/savemp',[
    ['replay/th02mp_ud0000.rpy',Uint8Array.of(1)],['replay/A/th02mp_01.rpy',Uint8Array.of(2)],
    ['replay/th02_01.rpy',Uint8Array.of(3)],['replay/th02mp_01.rpyx',Uint8Array.of(4)],
  ]);
  assert.deepEqual((await reader.read('th02mp')).map(row=>row.path).sort(),['replay/A/th02mp_01.rpy','replay/th02mp_ud0000.rpy']);
  assert.equal((await reader.read('th02')).length,0);
});
test('readonly IDBFS snapshot isolates roots, exposes file time, keeps matching sidecars and original bytes',async()=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  await seed(factory,'/savesth09mp',[
    ['replay/A/th9_ud0000.rpy',new Uint8Array([1,2,3])],['replay/A/th9_ud0000.json',new TextEncoder().encode(JSON.stringify(match))],
    ['replay/AB/th9_ud0000.rpy',new Uint8Array([9])],['replay/A/../../score.dat',new Uint8Array([8])],['score.dat',new Uint8Array([7])],
  ]);await seed(factory,'/savesth09',[['replay/th9_01.rpy',new Uint8Array([6])]]);
  const rows=await read.read('th09mp');assert.equal(rows.length,2);assert.deepEqual([...rows.find(r=>r.replayMatch).bytes],[1,2,3]);assert.equal(rows[0].modifiedAt,2000);
  const folder=await read.read('th09mp',{directory:'replay/A'});assert.equal(folder.length,1);assert.deepEqual(folder[0].replayMatch,match);
  const single=await read.read('th09mp',{path:'replay/A/th9_ud0000.rpy'});assert.deepEqual([...single[0].bytes],[1,2,3]);single[0].bytes.fill(0);
  assert.deepEqual([...(await read.read('th09mp',{path:'replay/A/th9_ud0000.rpy'}))[0].bytes],[1,2,3],'download mutation cannot alter persisted bytes');
  assert.equal((await read.read('th09'))[0].path,'replay/th9_01.rpy');
});
test.each([motionReplay(2),motionReplay(3),extendedReplay('T9CHARGE',2,Uint8Array.of(40,0,0,0,1,0,0,0,0))])('native signed IDBFS byte views preserve offsets, rpyx exports and MP sidecars %#',async(bytes)=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  await seed(factory,'/savesth09mp',[
    ['replay/A/th9_ud0000.rpy',signedBytes(bytes)],
    ['replay/A/th9_ud0000.json',signedBytes(new TextEncoder().encode(JSON.stringify(match)))],
  ]);
  await seed(factory,'/savesth09',[['replay/th9_01.rpy',signedBytes(new Uint8Array([128,255,0,127]))]]);
  for(const selection of [{},{directory:'replay/A'},{path:'replay/A/th9_ud0000.rpyx'}]){
    const rows=await read.read('th09mp',selection);assert.equal(rows.length,1);assert.equal(rows[0].path,'replay/A/th9_ud0000.rpyx');
    assert.ok(rows[0].bytes instanceof Uint8Array);assert.deepEqual(rows[0].bytes,bytes);assert.equal(rows[0].size,bytes.length);assert.deepEqual(rows[0].replayMatch,match);
    rows[0].bytes.fill(0);
  }
  assert.deepEqual([...(await read.read('th09'))[0].bytes],[128,255,0,127]);
});
test('non-byte IDBFS contents remain invalid',async()=>{
  for(const contents of [[1,2],new ArrayBuffer(2),new Uint16Array([1,2]),new DataView(new ArrayBuffer(2))]){
    const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
    await seed(factory,'/savesth09mp',[['replay/th9_01.rpy',contents]]);
    await assert.rejects(read.read('th09mp'),/本地录像内容无效/);
  }
});
test('first use does not create IDBFS; unknown schema and unsafe paths fail without upgrading/writing',async()=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  assert.deepEqual(await read.read('th09'),[]);assert.deepEqual(await factory.databases(),[]);
  await seed(factory,'/savesth09',[['replay/th9_01.rpy',new Uint8Array([1])]],20);
  await assert.rejects(read.read('th09'),/存储版本/);assert.equal((await factory.databases())[0].version,20);
  for(const path of ['score.dat','replay/../../score.dat','replay/a/b/th9_01.rpy','replay/th6_01.rpy'])await assert.rejects(read.read('th09',{path}));
  assert.deepEqual(await read.read('th06'),[]);await assert.rejects(read.read('th09',{directory:'replay/../bad'}));
});


test('every title and variant reads its real native namespace, with TH10 language and TH15 MP filename isolation',async()=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  const cases=[['th06','/savesth06','th6'],['th06mp','/savesth06-multiplayer','th6'],['th07','/savesth07','th7'],['th07mp','/savesth07-multiplayer','th7'],['th08','/savesth08','th8'],['th08mp','/savesth08-multiplayer','th8'],['th11','/savesth11','th11'],['th11mp','/savesth11mp','th11'],['th15','/savesth15','th15'],['th15mp','/savesth15mp','th15mp']];
  for(let i=0;i<cases.length;i++){const [product,database,prefix]=cases[i];await seed(factory,database,[[`replay/${prefix}_01.rpy`,new Uint8Array([i+1])],['replay/wrong_01.rpy',new Uint8Array([255])]]);const rows=await read.read(product);assert.equal(rows.length,1,product);assert.deepEqual([...rows[0].bytes],[i+1],product);}
  for(const [product,database]of [['th10','/savesth10'],['th10mp','/savesth10-multiplayer']]){
    await seed(factory,database,[['jp/replay/th10_01.rpy',new Uint8Array([1])],['chs/replay/th10_01.rpy',new Uint8Array([2])]]);
    const japanese=await read.read(product,{language:'ja'}),chinese=await read.read(product,{language:'lang_zh-hans'});assert.deepEqual([...japanese[0].bytes],[1]);assert.deepEqual([...chinese[0].bytes],[2]);
    if(product==='th10mp'){assert.equal(japanese[0].path,'replay/th10_01.rpyx');assert.deepEqual([...(await read.read(product,{path:japanese[0].path}))[0].bytes],[1]);}
  }
});


test('th12 multiplayer persists in its own database and the Launcher reads its native paths',async()=>{
  const factory=new IDBFactory(),previous=globalThis.indexedDB;globalThis.indexedDB=factory;
  try{
    const normal=await openTh12Store(),mp=await openTh12MultiplayerStore();
    await normal.write('/savesth12/th12.cfg',new Uint8Array([11]));
    assert.equal(await mp.read('/savesth12/th12.cfg'),undefined);
    await mp.write('/savesth12/th12.cfg',new Uint8Array([22]));
    assert.deepEqual([...await normal.read('/savesth12/th12.cfg')],[11]);
    await mp.write('/savesth12/replay/th12_mp_01.rpy',new Uint8Array([33]));
    const read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
    const rows=await read.read('th12mp');assert.equal(rows.length,1);assert.deepEqual([...rows[0].bytes],[33]);
    assert.equal((await read.read('th12')).length,0);
    assert.deepEqual((await factory.databases()).map(d=>d.name).sort(),['/savesth12','/savesth12mp']);
  }finally{globalThis.indexedDB=previous;}
});

test('th12 multiplayer recovers only its former shared replays and does not resurrect removed files',async()=>{
  const factory=new IDBFactory(),previous=globalThis.indexedDB;globalThis.indexedDB=factory;
  try{
    const normal=await openTh12Store();
    await normal.write('/savesth12/scoreth12.dat',new Uint8Array([11]));
    await normal.write('/savesth12/replay/th12_01.rpy',new Uint8Array([22]));
    await normal.write('/savesth12/replay/th12_mp_01.rpy',new Uint8Array([33]));
    const mp=await openTh12MultiplayerStore();
    assert.equal(await mp.read('/savesth12/scoreth12.dat'),undefined);
    assert.equal(await mp.read('/savesth12/replay/th12_01.rpy'),undefined);
    assert.deepEqual([...await mp.read('/savesth12/replay/th12_mp_01.rpy')],[33]);
    assert.deepEqual([...await normal.read('/savesth12/replay/th12_mp_01.rpy')],[33]);
    await mp.remove('/savesth12/replay/th12_mp_01.rpy');
    const reopened=await openTh12MultiplayerStore();
    assert.equal(await reopened.read('/savesth12/replay/th12_mp_01.rpy'),undefined);
  }finally{globalThis.indexedDB=previous;}
});

test('thsss lists keyboard and touch replays from its save database',async()=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  assert.deepEqual(await read.read('thsss'),[]);
  const db=await new Promise((ok,no)=>{const request=factory.open('thsss-saves',1);request.onupgradeneeded=()=>request.result.createObjectStore('files');request.onsuccess=()=>ok(request.result);request.onerror=()=>no(request.error);});
  await new Promise((ok,no)=>{const tx=db.transaction('files','readwrite'),store=tx.objectStore('files');
    store.put(btoa('rpy'),'Replay/thSSS_01.rpy');store.put(btoa('trpy'),'Replay/thSSS_02.trpy');
    store.put(btoa('auto'),'Replay/AutoSave.rpy');store.put(btoa('score'),'Score.dat');
    tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
  db.close();
  const rows=await read.read('thsss');
  assert.deepEqual(rows.map(row=>row.path).sort(),['replay/thSSS_01.rpy','replay/thSSS_02.trpy']);
  assert.deepEqual([...(rows.find(row=>row.path.endsWith('.trpy')).bytes)],[...Buffer.from('trpy')]);
  const one=await read.read('thsss',{path:'replay/thSSS_01.rpy'});
  assert.equal(one.length,1);assert.deepEqual([...one[0].bytes],[...Buffer.from('rpy')]);
  assert.equal((await read.read('thsss',{path:'replay/thSSS_ud0001.rpy'})).length,0);
});

test('TH128 lists existing numbered and imported replays with the shared read-only browser',async()=>{
  const factory=new IDBFactory(),read=createReplayStorageReader(()=>({indexedDB:factory,keyRange:IDBKeyRange}));
  assert.deepEqual(await read.read('th128'),[]);
  assert.deepEqual(await factory.databases(),[]);
  const store=new OwnedReplayStore(factory),bytes=replayFile();
  try {
    await store.importAtSlot(1,bytes);
    await store.importUserReplay('th128_udtest.rpy',bytes);
  } finally {store.close();}
  const paths=['replay/th128_01.rpy','replay/th128_udtest.rpy'];
  assert.deepEqual((await read.read('th128')).map(row=>row.path),paths);
  const rows=await read.read('th128',{path:paths[1]});
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0].bytes,bytes);
  assert.deepEqual(await read.read('th128mp'),[]);
});
