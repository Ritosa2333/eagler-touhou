import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
import {localRelay} from './support/local-relay.mjs';
const output=resolve('ports/thkkd-mp/build/room-launch');mkdirSync(output,{recursive:true});
const relay=await localRelay(),host=await browserRuntime(),pages=[],report={category:'T08/T16/T17',build:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(let i=0;i<3;i++)pages.push(await host.newPage());
  for(const count of [2,3])for(const difficulty of [1,4]){
    const room=await relay.room(count,difficulty),active=pages.slice(0,count),mode=difficulty===4?1:0;
    await Promise.all(active.map((page,seat)=>page.evaluate(async({url,count,seat,difficulty,mode,selections})=>{
      const r=__thkkdRuntime;await r.stop();
      await r.command({command:'configure',music:'ogg',options:{netplayMode:'lan',netplayUrl:url,netplayPlayer:seat,netplayPlayerCount:count,netplaySeed:4321,netplayDifficulty:difficulty,netplayAdonisMode:mode,netplayInputDelayAuto:true,netplayLoadouts:selections.slice(0,count).map(n=>({character:Math.floor(n/3),shot:n%3})),limitPresentationTo60:false}});
      if(!r.network.testAdvance)r.network.testAdvance=r.network.advance.bind(r.network);r.network.advance=sample=>r.network.testAdvance(sample,{limit:180});
      await r.command({command:'launch'});r.input.key('KeyZ',true,'test');r.input.key(seat===0?'ArrowLeft':'ArrowRight',true,'test');
    },{url:room.urls[seat],count,seat,difficulty,mode,selections:room.selections})));
    await Promise.all(active.map(page=>page.waitForFunction(()=>__thkkdRuntime.network.started&&__thkkdRuntime.simulation.confirmedThrough===179||document.querySelector('#error')?.textContent,{timeout:60000,polling:50})));
    const peers=await Promise.all(active.map(page=>page.evaluate(async()=>{
      const r=__thkkdRuntime,error=document.querySelector('#error').textContent;if(error)throw Error(error);
      const name='replay/room-launch.thkkdmpr',saved=await r.command({command:'save-multiplayer-replay',path:name}),bytes=(await r.command({command:'read',path:name})).bytes;
      const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes)))].map(v=>v.toString(16).padStart(2,'0')).join('');
      return {digest:await r.simulation.digest(),recordingSha:sha,frames:saved.frames,status:r.network.status(),local:r.core._thkkd_mp_local_seat(0xffffffff),inputs:r.simulation.confirmedInputs};
    })));
    for(const [i,peer] of peers.entries()){assert.equal(peer.digest,peers[0].digest);assert.equal(peer.recordingSha,peers[0].recordingSha);assert.equal(peer.frames,180);assert.equal(peer.local,i);assert.ok(peer.inputs.some(row=>row[i]&(i===0?1:2)),'普通键盘进入本机席位');}
    report.rows.push({count,difficulty,mode,peers:peers.map(({inputs,...p})=>p),result:'passed'});console.log(JSON.stringify(report.rows.at(-1)));
    await Promise.all(active.map(page=>page.evaluate(()=>__thkkdRuntime.stop())));
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();await relay.close();}
