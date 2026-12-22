// Run a real TURN-only TH02 match through a bidirectional UDP delay/jitter proxy.
// Usage: node ports/th02/tests/turn-udp-lab.mjs <added RTT ms> <jitter ms per leg> [seconds]
// Append th04 [udp|tcp|tls|direct|relay] to run the three-seat TH04 browser test.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createSocket} from 'node:dgram';
import {lookup} from 'node:dns/promises';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';

const [addedRtt=0,jitter=0,seconds=30] = process.argv.slice(2).map(Number);
assert([addedRtt,jitter,seconds].every(n=>Number.isInteger(n)&&n>=0)&&seconds>0);
const launcherPort=58444,relayPort=58445;
const base=`http://127.0.0.1:${launcherPort}/`;
const th04=process.argv[5]==='th04';
const mode=th04?(process.argv[6]??'udp'):'udp';
const turn=['udp','tcp','tls'].includes(mode);
assert(turn||mode==='direct'||mode==='relay');

async function publicTurn(){
  const url=process.env.TH02_TURN_DIAGNOSTIC??'wss://relay.touhouonline.com/eagler-netplay/?diagnostic=1';
  const ws=new WebSocket(url);
  const servers=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{ws.close();reject(Error('TURN diagnostic timed out'));},8000);
    ws.onerror=()=>{clearTimeout(timer);reject(Error('TURN diagnostic could not connect'));};
    ws.onmessage=({data})=>{
      const message=JSON.parse(data);
      if(message.type==='diagnostic-ready'){clearTimeout(timer);ws.close();resolve(message.iceServers);}
    };
  });
  const routes=servers.flatMap(({urls,username,credential})=>[urls].flat().flatMap(url=>{
    const match=/^(turns?):([^:]+):(\d+)\?transport=(udp|tcp)$/.exec(url);
    return match&&(match[1]==='turns'?'tls':match[4])===mode?[{host:match[2],port:Number(match[3]),username,credential,url}]:[];
  }));
  const route=routes[Number(process.env.TH02_TURN_ROUTE??0)];
  if(!route)throw Error('No relay for selected TURN route');
  return {...route,host:(await lookup(route.host,{family:4})).address};
}

let localTurn;
const route=!turn?{}:process.env.TH02_LOCAL_TURN_MODULE?(()=>{
  const Turn=createRequire(import.meta.url)(process.env.TH02_LOCAL_TURN_MODULE);
  const host='127.0.0.1',port=58446,username='turn-lab',credential=randomUUID();
  localTurn=new Turn({listeningIps:[host],relayIps:[host],listeningPort:port,minPort:58460,maxPort:58500,
    authMech:'long-term',credentials:{[username]:credential},debugLevel:'ERROR'});
  localTurn.start();
  return {host,port,username,credential};
})():await publicTurn();
const relay=createSocket('udp4'),clients=new Map(),pending=new Set(),children=[];
let prng=0x6b81fae1,packets=0;
function forward(fn){
  prng=(Math.imul(prng,1664525)+1013904223)>>>0;
  const wait=Math.max(0,addedRtt/4+jitter*(2*prng/2**32-1));
  ++packets;
  if(wait===0){fn();return;}
  const timer=setTimeout(()=>{pending.delete(timer);fn();},wait);
  pending.add(timer);
}
relay.on('message',(bytes,client)=>{
  const key=client.address+':'+client.port;
  let upstream=clients.get(key);
  if(!upstream){
    upstream=createSocket('udp4');
    upstream.on('message',(reply,from)=>{
      if(from.port===route.port&&from.address===route.host){
        forward(()=>relay.send(reply,client.port,client.address));
      }
    });
    clients.set(key,upstream);
  }
  forward(()=>upstream.send(bytes,route.port,route.host));
});
try{
  relay.bind(0,'127.0.0.1');await once(relay,'listening');
  console.log(`${mode}; added nominal RTT ${addedRtt} ms; jitter ±${jitter} ms per leg; ${seconds} s sample`);
  const run=(script,args,overrides)=>{
    const child=spawn(process.execPath,[script,...args],{windowsHide:true,stdio:'inherit',env:{...process.env,...overrides}});
    children.push(child);
    return child;
  };
  run('services/relay/src/netplay-relay.mjs',[],{
    EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:String(relayPort),
    EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:mode==='relay'?'1':'0',EAGLER_NETPLAY_STUN_URLS:'',
    EAGLER_NETPLAY_RELAY_DELAY_MS:mode==='relay'?String(addedRtt/2):'0',
    EAGLER_NETPLAY_RELAY_JITTER_MS:mode==='relay'?String(jitter):'0',
    EAGLER_NETPLAY_TURN_SHARED_SECRET:'',EAGLER_NETPLAY_TURN_URLS:mode==='udp'?`turn:127.0.0.1:${relay.address().port}?transport=udp`:route.url??'',
    EAGLER_NETPLAY_TURN_USERNAME:route.username,EAGLER_NETPLAY_TURN_CREDENTIAL:route.credential,
  });
  run('launcher/scripts/serve.mjs',[String(launcherPort)],{
    EAGLER_DEVELOPMENT_GAMES:th04?'th04':'th02',EAGLER_TOUHOU_NETPLAY_RELAY:`ws://127.0.0.1:${relayPort}`,
    ...(th04?{EAGLER_DEVELOPMENT_UNICODE_FONT:'ports/th04/build/fonts/unifont.otf'}:{}),
  });
  let ready=false;
  const deadline=Date.now()+20000;
  while(!ready&&Date.now()<deadline){
    ready=await fetch(base).then(r=>r.ok,()=>false);
    if(!ready)await sleep(200);
  }
  assert(ready,'Local Launcher did not start');
  const test=th04?spawn('uv',['run','--offline','--with','playwright','python','scripts/check-eagler-room.py'],{
    cwd:'ports/th04',windowsHide:true,stdio:'inherit',
    env:{...process.env,PC98_LAUNCHER_URL:base,TH04_ROUTE:mode,TH04_SECONDS:String(seconds),
      TH04_SEND_DELAY:String(mode==='udp'||mode==='relay'?0:addedRtt/2),TH04_SEND_JITTER:String(jitter)},
  }):run('ports/th02/tests/launcher-native-room-browser.mjs',[],{
    PC98_LAUNCHER_URL:base,TH02_TEST_TURN_SECONDS:String(seconds),
  });
  if(th04)children.push(test);
  const [exit]=await once(test,'exit');
  console.log(`TURN proxy ${clients.size} clients, ${packets} UDP datagrams forwarded`);
  process.exitCode=exit??1;
}finally{
  for(const child of children)if(child.exitCode===null)child.kill();
  for(const timer of pending)clearTimeout(timer);
  for(const client of clients.values())client.close();
  relay.close();
  localTurn?.stop();
}
