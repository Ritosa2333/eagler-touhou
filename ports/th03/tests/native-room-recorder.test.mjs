import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {encodeReplay,decodeReplay} from '../web/native-replay.mjs';

test('saved match ends at its reported result and a later save cannot change its input prefix',async()=>{
 const source=(await readFile(new URL('../web/native-room-recorder.worker.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');
 const messages=[],saved=[];let release;
 const gate=new Promise(resolve=>release=resolve),worker={postMessage:message=>messages.push(message)};
 runInNewContext(source,{globalThis:worker,crypto,Date,Promise,encodeReplay,async writeRoomReplay(path,bytes){await gate;saved.push({path,bytes});}});
 const send=data=>worker.onmessage({data});
 send({type:'append',rows:[[0,0],[1,1],[2,2],[3,3]]});
 send({type:'save',id:1,frames:4,native:Uint8Array.of(1),focus:true,match:{start:1,frames:2,winner:0,characters:[0,1]}});
 send({type:'append',rows:[[4,4],[5,5]]});
 send({type:'save',id:2,frames:6,native:Uint8Array.of(2),focus:true,match:{start:4,frames:1,winner:1,characters:[0,1]}});
 release();const deadline=Date.now()+3000;while(messages.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(saved.length,2);assert.ok(messages.every(message=>!message.error));
 const first=await decodeReplay(saved[0].bytes),second=await decodeReplay(saved[1].bytes);
 assert.deepEqual(first.rows,[[0,0],[1,1],[2,2]]);assert.deepEqual(second.rows,[[0,0],[1,1],[2,2],[3,3],[4,4]]);
 for(const replay of [first,second]){
  assert.equal(replay.rows.length,replay.match.start+replay.match.frames);
  assert.equal(replay.sharedIntermission,true);
  assert.equal(replay.shortKnockback,true);
 }
});
