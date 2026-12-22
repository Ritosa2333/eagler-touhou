import assert from 'node:assert/strict';import test from 'node:test';import {pruneCoopReplaySlots} from '../runtime/coop-local-replays.mjs';
test('multiplayer replay slots retain 25 local files and replace repeated saves without pruning the new archive',()=>{
 const old=Array.from({length:25},(_,i)=>({id:String(i),savedAt:i}));
 assert.deepEqual(pruneCoopReplaySlots(old,{id:'4',savedAt:26}),[]);
 assert.deepEqual(pruneCoopReplaySlots(old,{id:'new',savedAt:30}),['0']);
 assert.deepEqual(pruneCoopReplaySlots([...old,{id:'older',savedAt:-1}],{id:'new',savedAt:30}),['0','older']);
});
import * as storage from '../runtime/coop-local-replays.mjs';
import {listCoopReplayFiles, readCoopReplayFiles} from '../../th128/site/runtime/coop-replay-shelf.mjs';

test('dedicated numbered replay slots replace only the selected tape for the current build',()=>{
 assert.equal(typeof storage.coopReplaySlotKey,'function');
 const build={coreSHA256:'a'.repeat(64),resourceSHA256:'b'.repeat(64)};
 assert.equal(storage.coopReplaySlotKey(build,0),storage.coopReplaySlotKey({...build},0));
 assert.notEqual(storage.coopReplaySlotKey(build,24),storage.coopReplaySlotKey(build,0));
 assert.notEqual(storage.coopReplaySlotKey({...build,coreSHA256:'d'.repeat(64)},0),storage.coopReplaySlotKey(build,0));
 for(const slot of [-1,25,1.25,null])assert.throws(()=>storage.coopReplaySlotKey(build,slot));
});

test('listing stored multiplayer recordings does not open their bodies',async()=>{
 const bodyReads=[];
 class Tape extends Blob{
  constructor(name){super([name]);this.name=name;}
  arrayBuffer(){bodyReads.push(this.name);return super.arrayBuffer();}
 }
 const names=['a','b'];
 const blobs=new Map(names.map(name=>[name,new Tape(name)]));
 const request=result=>{const pending={result};queueMicrotask(()=>pending.onsuccess());return pending;};
 const stores={slots:{getAll:()=>request(names.map(id=>({id,path:`replay/${id}.th128mp`,savedAt:1})))},tapes:{get:id=>request(blobs.get(id))}};
 const idb={databases:async()=>[{name:'th128-multiplayer-replay-shelf-v1'}],open:()=>request({close(){},transaction:()=>({objectStore:name=>stores[name]})})};
 const rows=await listCoopReplayFiles(idb);
 assert.deepEqual(rows.map(({path,size})=>[path,size]),names.map(name=>[`replay/${name}.th128mp`,1]));
 assert.deepEqual(bodyReads,[]);
 const [row]=await readCoopReplayFiles(idb,'replay/b.th128mp');
 assert.equal(new TextDecoder().decode(row.bytes),'b');
 assert.deepEqual(bodyReads,['b']);
});
