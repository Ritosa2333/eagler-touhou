// Local production relay. Both native seats exercise the default split channels.
// The mixed cases use the unmodified browser TH19 PeerSocket and its one
// reliable, ordered channel. No STUN service, account or game data is needed.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadPlaywright} from '../../tools/browser/playwright.mjs';

const executable=resolve(process.argv[2]);
const peerSource=await readFile(new URL('../../ports/th19/web/sdl-runtime/peer-socket.mjs',import.meta.url),'utf8');
const relay=spawn(process.execPath,['src/netplay-relay.mjs'],{
  cwd:new URL('../../services/relay/',import.meta.url),
  env:{PATH:process.env.PATH,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',
    EAGLER_NETPLAY_STUN_URLS:',',EAGLER_NETPLAY_RTC_TIMEOUT_MS:'12000'},
});
let log='';
for(const stream of [relay.stdout,relay.stderr])stream.on('data',bytes=>log+=bytes);
async function until(ok,label) {
  const deadline=Date.now()+15000;
  while(Date.now()<deadline&&relay.exitCode===null) {
    if(ok())return;
    await delay(20);
  }
  throw Error(label+'\n'+log);
}
let browser;
async function exercise(origin,web,exit='native') {
  const room='th19mp-'+(4321+web+(exit==='web'?10:exit==='drop'?20:0)),generation='a'.repeat(64),clients=[],children=[];
  let page;
  try {
    for(const seat of [0,1]) {
      const ws=new WebSocket(origin+'/?room='+room+'&lobby=local_client_'+seat+'&member=local_member_'+seat);
      const client={ws,send:value=>ws.send(JSON.stringify(value))};
      clients.push(client);
      ws.onmessage=({data})=>{
        const message=JSON.parse(data);
        if(['state','start'].includes(message.type))client.state=message.room;
        if(message.type==='start')client.started=true;
      };
      await once(ws,'open',{signal:AbortSignal.timeout(5000)});
      client.send({type:'take-seat',seat,loadout:seat});
    }
    await until(()=>clients[0].state?.seats[0]&&clients[0].state.seats[1],'seat negotiation failed');
    clients.forEach((c,seat)=>c.send({type:'set-ready',ready:true,nativeRuntime:seat!==web,runtimeGeneration:generation}));
    await until(()=>clients[0].state.seats.slice(0,2).every(s=>s?.ready),'seats not ready');
    clients[0].send({type:'start'});
    await until(()=>clients[1].started,'start not confirmed');
    for(const seat of [0,1]) {
      const url=origin+'/?room='+room+'&run=1&players=2&player='+seat+'&member=local_member_'+seat+'&runtimeGeneration='+generation;
      if(seat!==web) {
        const mode=exit!=='native'?'browser-departure':web===-1?'split':web===-3?'departure':'ordered';
        const child=spawn(executable,[url+'&signal=1',String(seat),mode]);
        child.log='';child.errors='';
        child.stdout.on('data',bytes=>child.log+=bytes);
        child.stderr.on('data',bytes=>child.errors+=bytes);
        child.on('close',()=>child.finished=true);
        children.push(child);
      } else {
        page=await browser.newPage();
        await page.evaluate(async({url,peerSource})=>{
          const {PeerSocket}=await import('data:text/javascript,'+encodeURIComponent(peerSource));
          const socket=window.socket=new PeerSocket(url);
          window.received=0;
          socket.onclose=event=>window.closedReason=event.reason;
          socket.onmessage=event=>{
            if(typeof event.data==='string')return;
            const packet=new Uint8Array(event.data);
            if(packet.length!==12||packet[6]!==window.received)throw Error('unordered selection input');
            ++window.received;
            socket.send(packet);
          };
        },{url,peerSource});
      }
    }
    // Both native seats must consume every packet before either closes SCTP.
    await until(()=>children.some(c=>c.finished)||children.every(c=>c.log.includes('TH19 echo complete')),
      'native echo barrier');
    for(const child of children)assert.equal(child.finished,undefined,child.errors);
    if(exit==='native'){
      children[0].stdin.end('finish\n');
      if(web===-3){
        await until(()=>children[0].finished,'first native seat did not exit');
        assert.equal(children[0].exitCode,0,children[0].errors);
      }
      children[1]?.stdin.end('finish\n');
    }else{
      await page.evaluate(exit=>{
        if(exit==='web')window.socket.close();
        else window.socket.channel.close();
      },exit);
    }
    await until(()=>children.every(child=>child.finished),'RTC test did not finish');
    for(const child of children){
      assert.equal(child.exitCode,exit==='drop'?1:0,child.errors);
      if(exit==='drop')assert.match(child.errors,/TH19 transport failed/);
    }
    if(page){
      assert.equal(await page.evaluate(()=>window.received),64);
      if(exit==='native'){
        await page.waitForFunction(()=>window.closedReason,null,{timeout:5000});
        assert.equal(await page.evaluate(()=>window.closedReason),'对手已退出对局');
      }
    }
    console.log('TH19 local relay OK',web<0?(web===-1?'native split':web===-3?'departure':'native ordered'):'browser seat '+web+' exit '+exit);
  } finally {
    for(const child of children)if(child.exitCode===null)child.kill();
    for(const client of clients)client.ws.close();
    await page?.close();
  }
}
try {
  const address=/listening (ws:\/\/127\.0\.0\.1:\d+)/;
  await until(()=>address.test(log),'relay did not start');
  const origin=address.exec(log)[1];
  await exercise(origin,-1);
  await exercise(origin,-2);
  await exercise(origin,-3);
  const {chromium}=await loadPlaywright();
  browser=await chromium.launch({headless:true});
  await exercise(origin,0);
  await exercise(origin,1);
  await exercise(origin,0,'web');
  await exercise(origin,1,'web');
  await exercise(origin,0,'drop');
} finally {
  relay.kill();
  await browser?.close();
}
