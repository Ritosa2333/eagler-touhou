import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeReplay, encodeReplay} from '../../../../ports/th128/site/runtime/replay.mjs';
import {readTouchReplay} from '../../../../ports/th128/site/runtime/touch-replay.mjs';

test('actual native touch RPY preserves original payload and both ordinary USER blocks before touch and PRAC',()=>{
 assert.ok(process.env.TH128_TOUCH_REPLAY_SAMPLE,'Set TH128_TOUCH_REPLAY_SAMPLE to an archived native recording');
 const source=new Uint8Array(readFileSync(process.env.TH128_TOUCH_REPLAY_SAMPLE)),decoded=decodeReplay(source),original=decoded.rawPayload.slice();
 const block=(kind,data)=>{const raw=new Uint8Array(12),v=new DataView(raw.buffer);v.setUint32(0,0x52455355,true);v.setUint32(4,12+data.length,true);v.setUint32(8,kind,true);return{kind,headerRaw:raw,data:Uint8Array.from(data)};};
 const pair=[block(0,[1,2,3,0]),block(1,[255,7,0,0])];decoded.userBlocks.unshift(...pair);const read=decodeReplay(encodeReplay(decoded));
 assert.deepEqual(read.rawPayload,original);assert.deepEqual(read.userBlocks.map(b=>b.kind),[0,1,0x31484354,0x43415250]);for(let i=0;i<2;++i){assert.deepEqual(read.userBlocks[i].headerRaw,pair[i].headerRaw);assert.deepEqual(read.userBlocks[i].data,pair[i].data);}assert.equal(readTouchReplay(read)[0].worldFrames,11);
 decoded.userBlocks.push(decoded.userBlocks.at(-1));assert.throws(()=>encodeReplay(decoded));
});
