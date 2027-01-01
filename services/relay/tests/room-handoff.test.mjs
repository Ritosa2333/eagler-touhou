import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';
import {issueRoomNickname} from '../../../common/contracts/account-nickname-ticket.mjs';

test('the th10mp room owner can move between the lobby and game without dropping membership', {timeout:20000}, async () => {
  const secret = 'room-handoff-fixture-secret-at-least-32-bytes';
  let nextMessageId = 0, output = '', finishPendingMessage;
  const api = createServer(async (request, response) => {
    response.setHeader('Content-Type','application/json');
    if (request.url.includes('/events')) {
      await delay(100);
      response.end('[]');
    } else if (request.url.includes('/history')) {
      response.end('{"entries":[],"throughId":0}');
    } else if (request.url.endsWith('/messages')) {
      let body = '';
      for await (const chunk of request) body += chunk;
      const {userId,sessionId,clientId,text,seat} = JSON.parse(body);
      assert.equal(sessionId,'handoff-fixture-session');
      if (text === 'pending during transfer')
        await new Promise(resolve => {finishPendingMessage = resolve;});
      response.end(JSON.stringify({type:'free-chat',messageId:++nextMessageId,authorId:userId,clientId,text,seat}));
    } else {
      response.end('{"bannedUntil":0}');
    }
  });
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  const relay = spawn(process.execPath,[fileURLToPath(new URL('../src/netplay-relay.mjs',import.meta.url))],{
    env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',
      EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',ACCOUNT_RELAY_SECRET:secret,
      ACCOUNT_API_INTERNAL_URL:'http://127.0.0.1:'+api.address().port},
    stdio:['ignore','pipe','pipe'],windowsHide:true,
  });
  relay.stdout.on('data', bytes => {output += bytes;});
  relay.stderr.on('data', bytes => {output += bytes;});
  const sockets = [];
  async function waitFor(check, name) {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const value = check();
      if (value) return value;
      await delay(10);
    }
    assert.fail(name+'\n'+output);
  }
  const message = (client, predicate, name) => waitFor(() => client.messages.find(predicate),name);
  const state = client => client.messages.findLast(row => row.type === 'state')?.room;
  const send = (client, payload) => client.socket.send(JSON.stringify(payload));
  const room = 'th10mp-345671';
  let address;
  async function open(clientId, intent = 'join', memberId = clientId+'-member') {
    const socket = new WebSocket(address+'/?'+new URLSearchParams({room,lobby:clientId,member:memberId,intent}));
    const client = {socket,messages:[],closed:null,id:clientId};
    sockets.push(socket);
    socket.on('message', bytes => client.messages.push(JSON.parse(String(bytes))));
    socket.on('close', code => {client.closed = code;});
    await once(socket,'open');
    return client;
  }
  async function prepare(client, owner, serial) {
    const from = client.messages.length;
    send(client,{type:'prepare-room-handoff',owner,serial});
    return waitFor(() => client.messages.slice(from).find(row => row.type === 'room-handoff-ready'),'handoff ticket');
  }
  async function redeem(clientId, ticket, member) {
    const candidate = await open(clientId,'handoff',member);
    send(candidate,{type:'complete-room-handoff',ticket});
    const result = await message(candidate,row => row.type === 'room-handoff-result','handoff result');
    return {candidate,result};
  }
  async function say(client, text, serial, recipient) {
    send(client,{type:'free-chat',text,serial});
    const delivered = await message(recipient,row => row.type === 'free-chat' && row.text === text,text);
    assert.equal(delivered.authorId,'fixture-player');
    assert.equal(delivered.clientId,'handoff-player');
    assert.equal(delivered.seat,0);
    const ack = await message(client,row => row.type === 'chat-result' && row.ok,'chat acknowledgement');
    assert.equal(ack.chatRequest,null);
    assert.equal(delivered.chatRequest,null);
  }
  try {
    address = (await waitFor(() => /listening (ws:\/\/[^\s]+)/.exec(output),'Relay startup'))[1];
    const lobby = await open('handoff-player','create');
    const guest = await open('handoff-guest');
    const spectator = await open('handoff-viewer');
    const first = await message(lobby,row => row.type === 'state','initial room state');
    assert.equal(first.roomHandoff,1);
    send(lobby,{type:'account-nickname',ticket:issueRoomNickname(secret,first.accountChallenge,'Player',{
      userId:'fixture-player',sessionId:'handoff-fixture-session',profile:{username:'fixture-player'},
    })});
    await message(lobby,row => row.type === 'chat-status' && row.registered,'account authentication');
    send(lobby,{type:'take-seat',seat:0,loadout:0});
    send(guest,{type:'take-seat',seat:1,loadout:0});
    send(spectator,{type:'spectate'});
    await waitFor(() => state(lobby)?.seats.slice(0,2).every(Boolean) &&
      state(lobby).spectators.some(row => row.clientId === spectator.id),'seats and spectator');
    send(lobby,{type:'set-ready',ready:true});
    send(guest,{type:'set-ready',ready:true});
    await waitFor(() => state(lobby)?.seats.slice(0,2).every(row => row?.ready),'ready');
    send(lobby,{type:'start',adonisMode:1,inputDelay:0,inputDelayAuto:false,predictionReserve:2});
    const {serial} = await message(lobby,row => row.type === 'start','start');
    const offer = await prepare(lobby,'game',serial);

    const wrongMember = await redeem(lobby.id,offer.ticket,'different-member');
    assert.equal(wrongMember.result.ok,false);
    assert.equal(lobby.socket.readyState,WebSocket.OPEN);
    await say(lobby,'before transfer',serial,guest);

    send(lobby,{type:'free-chat',text:'pending during transfer',serial,chatRequest:'request-7'});
    await waitFor(() => finishPendingMessage,'in-flight chat');
    send(lobby,{type:'free-chat',text:'another send',serial,chatRequest:'request-8'});
    const rejected = await message(lobby,row => row.type === 'chat-result' && !row.ok,'concurrent send rejected');
    assert.equal(rejected.code,'send-rate-limited');
    assert.equal(rejected.chatRequest,'request-8');
    const busy = await redeem(lobby.id,offer.ticket);
    assert.equal(busy.result.code,'busy');
    assert.equal(lobby.socket.readyState,WebSocket.OPEN);
    finishPendingMessage();
    await message(guest,row => row.type === 'free-chat' && row.text === 'pending during transfer','in-flight chat delivery');
    const echo = await message(lobby,row => row.type === 'free-chat' && row.text === 'pending during transfer','sender echo');
    assert.equal(echo.chatRequest,'request-7');
    await message(lobby,row => row.type === 'chat-result' && row.ok && row.chatRequest === 'request-7','pending send accepted');

    const {candidate: game,result} = await redeem(lobby.id,offer.ticket);
    assert.deepEqual(result,{type:'room-handoff-result',ok:true,owner:'game',serial});
    await waitFor(() => lobby.closed,'old connection closed');
    assert.equal(state(game).seats[0].clientId,lobby.id);
    assert.equal(state(game).seats[0].offline,false);
    await message(game,row => row.type === 'chat-status' && row.registered,'inherited chat account');
    await say(game,'in the game',serial,guest);

    const reused = await redeem(lobby.id,offer.ticket);
    assert.equal(reused.result.ok,false);
    const duplicate = await open(lobby.id);
    assert.equal((await message(duplicate,row => row.type === 'room-handoff-result','duplicate rejected')).ok,false);
    assert.equal(game.socket.readyState,WebSocket.OPEN);

    const viewOffer = await prepare(spectator,'game',serial);
    const {candidate:viewGame,result:viewResult} = await redeem(spectator.id,viewOffer.ticket);
    assert.equal(viewResult.ok,true);
    assert(state(viewGame).spectators.some(row => row.clientId === spectator.id));
    send(viewGame,{type:'quick-chat',phrase:'nice',serial});
    await message(guest,row => row.type === 'quick-chat' && row.clientId === spectator.id && row.spectator,'spectator chat');

    const returnOffer = await prepare(game,'lobby',serial);
    const {candidate:returned,result:returnResult} = await redeem(game.id,returnOffer.ticket);
    assert.equal(returnResult.owner,'lobby');
    await waitFor(() => game.closed,'game connection closed');
    assert.equal(state(returned).seats[0].clientId,lobby.id);
    await say(returned,'back in the lobby',serial,guest);
  } finally {
    finishPendingMessage?.();
    for (const socket of sockets) socket.terminate();
    if (relay.exitCode === null) {
      const closed = once(relay,'exit');
      relay.kill();
      await closed;
    }
    api.closeAllConnections();
    await new Promise(resolve => api.close(resolve));
  }
});
