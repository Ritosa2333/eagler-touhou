import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {encodeReplay,decodeReplay} from '../web/native-replay.mjs';

test('each match saves only its confirmed rows, even when another begins before persistence completes',async()=>{
 const source=(await readFile(new URL('../web/native-room-recorder.worker.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');
 const messages=[],saved=[];let release;
 const gate=new Promise(resolve=>release=resolve),worker={postMessage:message=>messages.push(message)};
 runInNewContext(source,{globalThis:worker,crypto,Date,Promise,encodeReplay,async writeRoomReplay(path,bytes){await gate;saved.push({path,bytes});}});
 const send=data=>worker.onmessage({data});
 const row=n=>[[n,n],[n,n,0,0],null,null,null,0];
 send({type:'begin'});
 send({type:'append',rows:[row(1),row(2)]});
 send({type:'save',id:1,frames:2,native:Uint8Array.of(1),focus:true,match:{start:60,frames:2,winner:0,characters:[0,1]}});
 send({type:'begin'});
 send({type:'append',rows:[row(4)]});
 send({type:'save',id:2,frames:1,native:Uint8Array.of(2),focus:true,match:{start:300,frames:1,winner:1,characters:[0,1]}});
 release();const deadline=Date.now()+3000;while(messages.length<2&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(saved.length,2);assert.ok(messages.every(message=>!message.error));
 const first=await decodeReplay(saved[0].bytes),second=await decodeReplay(saved[1].bytes);
 assert.deepEqual(first.rows,[row(1),row(2)]);assert.deepEqual(second.rows,[row(4)]);
 for(const replay of [first,second]){
  assert.equal(replay.rows.length,replay.match.frames);
  assert.equal(replay.inputFormat,'confirmed-match/1');
  assert.equal(replay.sharedIntermission,true);
  assert.equal(replay.shortKnockback,false);
  assert.equal(replay.chargeOpener,true);
 }
});
