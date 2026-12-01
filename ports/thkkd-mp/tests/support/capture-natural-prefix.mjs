import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import puppeteer from '../../../../launcher/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import {decodeMultiplayerReplay,encodeMultiplayerReplay} from '../../web/multiplayer-replay.mjs';
const [endpoint,folder,cut]=process.argv.slice(2);assert.equal(new URL(endpoint).hostname,'127.0.0.1');const output=resolve(folder);mkdirSync(output,{recursive:true});
const browser=await puppeteer.connect({browserWSEndpoint:endpoint});
try{
  const pages=[];for(const page of await browser.pages())if(new URL(page.url()).hostname==='127.0.0.1'&&await page.evaluate(()=>!!globalThis.__aiRun))pages.push(page);assert.ok(pages.length===2||pages.length===3);
  await Promise.all(pages.map(page=>page.evaluate(()=>clearInterval(__aiTimer))));
  const peers=await Promise.all(pages.map(page=>page.evaluate(async()=>{const r=__thkkdRuntime,c=r.core,real=address=>{const b=new DataView(new ArrayBuffer(8));b.setUint32(0,c._thkkd_word(address),true);b.setUint32(4,c._thkkd_word(address+4),true);return b.getFloat64(0,true);};return {state:__aiRun,frame:r.simulation.frame,confirmed:r.simulation.confirmedThrough,stage:c._thkkd_word(0xb3e2ec),phase:c._thkkd_word(0xa733c0),dialogue:c._thkkd_word(0xa73060),circles:Array.from({length:32},(_,i)=>{const at=0xa8ce60+i*192;return {active:c._thkkd_word(at),kind:c._thkkd_word(at+4),x:real(at+16),y:real(at+24),radius:real(at+32)};}).filter(c=>c.active),bytes:[...await r.network.recording.encode('stopped')]};})));
  const records=await Promise.all(peers.map(peer=>decodeMultiplayerReplay(Uint8Array.from(peer.bytes)))),count=Math.min(...records.map(record=>record.count),cut===undefined?Infinity:Number(cut));assert.ok(Number.isSafeInteger(count)&&count>0);
  for(const record of records){assert.deepEqual(record.header,records[0].header);assert.deepEqual(record.inputs.slice(0,count),records[0].inputs.slice(0,count));}
  writeFileSync(resolve(output,'prefix.thkkdmpr'),await encodeMultiplayerReplay(records[0].header,records[0].inputs.slice(0,count)));
  for(const peer of peers)peer.bytes=peer.bytes.length;writeFileSync(resolve(output,'capture.json'),JSON.stringify({count,peers},null,2)+'\n');
  await Promise.all(pages.map(page=>page.evaluate(()=>{__aiRun.error='AI 对话与圆区策略更新，确认输入前缀已保存';})));
  console.log(JSON.stringify({count,players:pages.length,stage:peers[0].stage,phase:peers[0].phase,circles:peers[0].circles}));
}finally{browser.disconnect();}
