import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {WebSocket}=createRequire(new URL('../../../../services/relay/package.json',import.meta.url))('ws');
export async function localRelay({impaired=false,port:requestedPort=0,entry=fileURLToPath(new URL('../../../../services/relay/src/netplay-relay.mjs',import.meta.url)),node=process.execPath}={}){
  const child=spawn(node,[entry],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:String(requestedPort),EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:'1',EAGLER_NETPLAY_MAX_CONNECTIONS:'256',EAGLER_NETPLAY_MAX_CONNECTIONS_PER_IP:'256',EAGLER_NETPLAY_CONNECTIONS_PER_MINUTE:'1000',EAGLER_NETPLAY_ROOM_LOOKUPS_PER_MINUTE:'128',EAGLER_NETPLAY_MAX_ROOMS_PER_IP:'64',EAGLER_NETPLAY_RELAY_DELAY_MS:impaired?'35':'0',EAGLER_NETPLAY_RELAY_JITTER_MS:impaired?'25':'0',EAGLER_NETPLAY_RELAY_DROP_EVERY:impaired?'13':'0'}});
  let log='';const sockets=[];child.stdout.on('data',bytes=>log+=bytes);child.stderr.on('data',bytes=>log+=bytes);
  const wait=async(test,label)=>{const until=Date.now()+15000;while(!test()){if(Date.now()>until)throw Error(`${label} 超时\n${log}`);await new Promise(resolve=>setTimeout(resolve,10));}};
  await wait(()=>/listening ws:\/\/127\.0\.0\.1:(\d+)/.test(log),'Relay 启动');const port=Number(/listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log)[1]);
  let serial=0,observer=0;
  return {port,log:()=>log,async room(count,difficulty=1,selections=[0,4,8]){
    const room=`thkkdmp-${String(70000000+ ++serial)}`,members=[];
    for(let i=0;i<count;i++){
      const member=`member_${serial}_${i}`,client=`client_${serial}_${i}`,socket=new WebSocket(`ws://127.0.0.1:${port}/?room=${room}&lobby=${client}&member=${member}&intent=${i?'join':'create'}&players=${count}&difficulty=${difficulty}&visibility=private`),messages=[];
      sockets.push(socket);socket.on('message',data=>{try{messages.push(JSON.parse(String(data)));}catch{}});socket.on('error',()=>{});
      await wait(()=>socket.readyState===WebSocket.OPEN&&messages.some(m=>m.type==='state'),'加入房间');members.push({socket,messages,member,client});socket.send(JSON.stringify({type:'take-seat',seat:i,loadout:selections[i]}));
      await wait(()=>messages.some(m=>m.room?.seats?.[i]?.clientId===client),'占用席位');
    }
    for(const peer of members)peer.socket.send(JSON.stringify({type:'set-ready',ready:true}));
    await wait(()=>members[0].messages.some(m=>m.room?.seats?.slice(0,count).every(s=>s?.ready)),'全员准备');members[0].socket.send(JSON.stringify({type:'start'}));
    await wait(()=>members.every(p=>p.messages.some(m=>m.type==='start')),'房间开局');const start=members[0].messages.find(m=>m.type==='start');
    return {room,start,members,selections,urls:members.map(p=>`ws://127.0.0.1:${port}/?room=${room}&run=${start.serial}&players=${count}&member=${p.member}`),async spectate(){
      const spectatorId=`viewer_${++observer}`,member=`viewer_member_${observer}`,socket=new WebSocket(`ws://127.0.0.1:${port}/?room=${room}&lobby=${spectatorId}&member=${member}&intent=join`),messages=[];sockets.push(socket);socket.on('message',data=>{try{messages.push(JSON.parse(String(data)));}catch{}});socket.on('error',()=>{});
      await wait(()=>socket.readyState===WebSocket.OPEN&&messages.some(m=>m.type==='state'),'观众加入房间');socket.send(JSON.stringify({type:'spectate'}));await wait(()=>messages.some(m=>m.type==='spectator-start'),'观众获准入场');return {spectatorId,member,socket,url:`ws://127.0.0.1:${port}/?room=${room}&run=${start.serial}&players=${count}&member=${member}`};
    }};
  },async close(){for(const socket of sockets)if(socket.readyState<WebSocket.CLOSING)socket.terminate();if(child.exitCode===null){const ended=new Promise(resolve=>child.once('exit',resolve));child.kill();await ended;}}};
}
