import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {issueRoomNickname} from '../../../common/contracts/account-nickname-ticket.mjs';
import {signReplayReceipt} from '../../../common/contracts/competition-replay-receipt.mjs';

test('admitted players confirm each game through Relay, receive grants and announce signed uploads',async()=>{
  const secret='competition-pipeline-test-secret-at-least-32-characters';
  const work=await mkdtemp(join(tmpdir(),'competition-pipeline-')),requests=[],sockets=[];
  let log='',child,unavailable=true;
  const api=createServer(async(req,res)=>{
    let body='';for await(const chunk of req)body+=chunk;
    assert.equal(req.headers.authorization,'Bearer '+secret);
    res.setHeader('Content-Type','application/json');
    if (unavailable) {
      res.statusCode=503;
      res.end('{"code":"service-unavailable"}');
      return;
    }
    if (req.url.endsWith('/chat/messages')) {
      const input = JSON.parse(body);
      res.end(JSON.stringify({type:'free-chat',messageId:1,clientId:input.clientId,name:input.userId,
        authorId:input.userId,profile:{username:input.userId},seat:input.seat,serial:input.serial,text:input.text}));
      return;
    }
    if(req.url.includes('/chat/events')){await new Promise(resolve=>setTimeout(resolve,100));res.end('[]');return;}
    if(req.url.includes('/chat/history')){res.end('{"entries":[],"throughId":0}');return;}
    if(req.url.endsWith('/rounds')){
      const round=JSON.parse(body);requests.push({path:req.url,round});
      res.end(JSON.stringify({players:[{games:1,wins:1},{games:1,wins:0}],
        settlement:{game:round.game,id:requests.length,author:'ritosa',settledAt:Date.now(),changes:[]},
        replayUpload:{game:round.game,token:'fixture',expiresAt:Date.now()+10000}}));return;
    }
    res.end('{"bannedUntil":0}');
  });
  const wait=async(predicate,label)=>{const end=Date.now()+10000;while(!predicate()){
    if(Date.now()>end)throw Error(label+'\n'+log);await new Promise(resolve=>setTimeout(resolve,10));
  }};
  try{
    api.listen(0,'127.0.0.1');await once(api,'listening');
    child=spawn(process.execPath,[fileURLToPath(new URL('../src/netplay-relay.mjs',import.meta.url))],{
      windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,
        EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',
        EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',EAGLER_NETPLAY_MAX_ROOMS_PER_IP:'4',ACCOUNT_RELAY_SECRET:secret,
        ACCOUNT_API_INTERNAL_URL:'http://127.0.0.1:'+api.address().port,
        EAGLER_NETPLAY_COMPETITION_OUTBOX:join(work,'outbox.sqlite')},
    });
    child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
    await wait(()=>/listening ws:\/\/[^\s]+/.test(log),'Relay startup');
    const base=log.match(/listening (ws:\/\/[^\s]+)/)[1];
    for(const [index,game]of ['th03','th075','th09'].entries()){
      const room=game+'mp-'+(8100+index),clients=[];
      for(const [seat,username]of ['alice','bob'].entries()){
        const id=game+'_'+username,socket=new WebSocket(base+'/?'+new URLSearchParams({room,lobby:id,member:'member_'+id})),messages=[];
        sockets.push(socket);socket.addEventListener('message',({data})=>{if(typeof data==='string')messages.push(JSON.parse(data));});
        await wait(()=>messages.some(m=>m.accountChallenge),'account challenge');
        const challenge=messages.find(m=>m.accountChallenge).accountChallenge;
        socket.send(JSON.stringify({type:'account-nickname',ticket:issueRoomNickname(secret,challenge,username,{userId:username,sessionId:'session-'+username,profile:{username}})}));
        await wait(()=>messages.some(m=>m.type==='nickname-status'&&m.registered),'account binding');
        socket.send(JSON.stringify({type:'take-seat',seat,loadout:0}));
        await wait(()=>messages.some(m=>m.room?.seats?.[seat]?.clientId===id),'seat admission');
        clients.push({socket,messages});
      }
      clients[0].socket.send(JSON.stringify({type:'free-chat',serial:0, text:'hello', profile:{username:'someone_else'}}));
      if (unavailable) {
        await wait(()=>clients[0].messages.some(m=>m.type==='chat-result' && !m.ok && m.code==='service-unavailable'),'API unavailable');
        clients[0].socket.send(JSON.stringify({type:'quick-chat',serial:0,phrase:'thanks'}));
        await wait(()=>clients[1].messages.some(m=>m.type==='quick-chat' && m.phrase==='thanks'),'offline quick chat');
      } else {
        await wait(()=>clients[1].messages.some(m=>m.type==='free-chat' && m.profile?.username==='alice'),'verified chat author');
      }
      for(const c of clients)c.socket.send(JSON.stringify({type:'set-ready',ready:true}));
      await wait(()=>clients[0].messages.some(m=>m.room?.seats?.slice(0,2).every(s=>s?.ready)),'ready');
      clients[0].socket.send(JSON.stringify({type:'start',adonisMode:1,inputDelay:0,inputDelayAuto:false}));
      await wait(()=>clients[0].messages.some(m=>m.type==='start'),'start');
      unavailable=false;
      const serial=clients[0].messages.find(m=>m.type==='start').serial;
      const report={type:game==='th09'?'th09-match':'competition-match',game,version:1,serial,start:10,frames:4000,winner:0,characters:[0,1]};
      clients[0].socket.send(JSON.stringify(report));
      await new Promise(resolve=>setTimeout(resolve,30));assert.equal(requests.length,index,'one seat cannot settle a result');
      clients[1].socket.send(JSON.stringify(report));
      await wait(()=>clients.every(c=>c.messages.some(m=>m.type==='competition-replay-upload')),'upload grant');
      assert.equal(requests[index].path,'/api/internal/'+game+'/rounds');
      assert.deepEqual(requests[index].round.players,['alice','bob']);
      const grant=clients[0].messages.find(m=>m.type==='competition-replay-upload');
      assert.equal(grant.game,game);assert.equal(grant.session,room+'/'+serial);assert.equal(grant.start,10);
      clients[1].socket.send(JSON.stringify(report));
      const round=requests[index].round,uploadedAt=Date.now();
      const receipt=signReplayReceipt(secret,{duelId:round.duelId,roundId:round.roundId,uploadedAt},game);
      clients[0].socket.send(JSON.stringify({type:'competition-replay-saved',game,receipt}));
      await wait(()=>clients.every(c=>c.messages.some(m=>m.settlement?.replayUploadedAt===uploadedAt)),'upload receipt announcement');
      assert.equal(requests.length,index+1,'duplicate confirmations do not create another round');
    }
  }finally{
    sockets.forEach(socket=>socket.close());
    if(child&&child.exitCode===null){const closed=once(child,'exit');child.kill();await closed;}
    api.closeAllConnections();await new Promise(resolve=>api.close(resolve));
    await rm(work,{recursive:true,force:true});
  }
});
