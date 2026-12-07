import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const output=resolve('ports/thkkd-mp/build/network-admission');mkdirSync(output,{recursive:true});
const relay=await localRelay(),host=await browserRuntime(),pages=[],report={category:'T16',build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(let i=0;i<2;i++)pages.push(await host.newPage());
  for(const kind of ['seed-mismatch','loadout-mismatch','fallback-disabled']){
    const room=await relay.room(2);
    await Promise.all(pages.map((page,local)=>page.evaluate(async({url,local,kind})=>{
      const r=__thkkdRuntime;if(!window.__realRTC)window.__realRTC=window.RTCPeerConnection;window.RTCPeerConnection=kind==='fallback-disabled'?undefined:__realRTC;
      window.__admissionError=null;await r.network.connect({url,sessionId:'9876543',local,count:2,seed:54321+(kind==='seed-mismatch'?local:0),selections:kind==='loadout-mismatch'&&local?[1,4]:[0,4],mode:'rollback',allowWebsocketFallback:false});
      window.__admissionTimer=setInterval(()=>{try{r.network.pump();}catch(error){__admissionError=String(error.message);clearInterval(__admissionTimer);}},8);
    },{url:room.urls[local],local,kind})));
    await Promise.all(pages.map(page=>page.waitForFunction(()=>__admissionError!==null,{timeout:45000,polling:50})));
    const rows=await Promise.all(pages.map(page=>page.evaluate(()=>({error:__admissionError,started:__thkkdRuntime.network.started,status:__thkkdRuntime.network.status()}))));
    for(const row of rows){assert.equal(row.started,false);assert.equal(row.status.captured,0);assert.ok(row.error.length>0);assert.doesNotMatch(row.error,/Aborted|RuntimeError|unreachable/);}
    for(const page of pages)assert.ok(Number.isInteger(await page.evaluate(()=>__thkkdRuntime.core._thkkd_word(0xa8ce58))));
    report.rows.push({kind,peers:rows,result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
    await Promise.all(pages.map(page=>page.evaluate(()=>{clearInterval(__admissionTimer);__thkkdRuntime.network.close();})));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
