import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {issueRoomNickname} from '../../../common/contracts/account-nickname-ticket.mjs';
import {createRoomChat} from '../src/room-chat.mjs';

test('only retained messages and their immediate neighbours are available as evidence', () => {
  const chat = createRoomChat();
  const messages = Array.from({length:51}, (_, i) => chat.append(
    {userId:i % 2 ? 'a' : 'b', name:'same'},
    {clientId:'client' + i, serial:1, seat:i % 2, text:String(i), createdAt:i},
  ));
  const guest = {clientId:'other'};
  assert.deepEqual(chat.history({id:'test', instanceId:'instance'}).entries.map(m => m.text), messages.slice(1).map(m => m.text));
  assert.equal(chat.evidence(messages[0].messageId, guest), undefined);
  assert.equal(chat.evidence(messages[20].messageId, {userId:'b'}), undefined);
  assert.equal(chat.evidence(messages[20].messageId, {clientId:'client20'}), undefined);
  assert.deepEqual(chat.evidence(messages[20].messageId, guest), {
    authorId:'b', text:'20', createdAt:20,
    before:[{speaker:0, text:'18'}, {speaker:1, text:'19'}],
    after:[{speaker:1, text:'21'}, {speaker:0, text:'22'}],
  });
  chat.retract({authorId:'b', createdAt:20, bannedUntil:21});
  assert.equal(chat.evidence(messages[20].messageId, guest), undefined);
  assert.equal(chat.evidence(messages[22].messageId, guest).text, '22');
});

test('two live rooms hold their own chat and report the selected line, never a client payload', async t => {
  const key = 'local-chat-test-secret-with-enough-characters';
  const calls = [], events = [], sockets = [];
  const api = createServer(async (req, res) => {
    let body = '';
    for await (const bytes of req) body += bytes;
    if (req.headers.authorization !== 'Bearer ' + key) return res.writeHead(401).end();
    if (req.url.startsWith('/api/internal/chat/events?')) {
      await wait(50);
      const after = +new URL(req.url, 'http://test').searchParams.get('after');
      return res.end(JSON.stringify(events.filter(item => item.id > after)));
    }
    calls.push({path:req.url, input:body && JSON.parse(body)});
    if (req.url === '/api/internal/chat/status') return res.end(JSON.stringify({checkedAt:Date.now(), bannedUntil:0}));
    if (req.url === '/api/internal/chat/reports') return res.end('{"reported":true}');
    res.writeHead(404).end('{}');
  });
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/netplay-relay.mjs',import.meta.url))], {
    windowsHide:true, stdio:['ignore','pipe','pipe'], env:{
      ...process.env, EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1', EAGLER_NETPLAY_RELAY_PORT:'0',
      EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0', EAGLER_NETPLAY_MAX_ROOMS_PER_IP:'4',
      EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS:'150', ACCOUNT_RELAY_SECRET:key,
      ACCOUNT_API_INTERNAL_URL:'http://127.0.0.1:' + api.address().port,
    },
  });
  t.after(async () => {
    for (const socket of sockets) socket.close();
    if (child.exitCode === null) {const exited = once(child,'exit'); child.kill(); await exited;}
    api.closeAllConnections();
    await new Promise(resolve => api.close(resolve));
  });
  let log = '';
  child.stdout.on('data', bytes => log += bytes);
  child.stderr.on('data', bytes => log += bytes);
  async function until(select, label) {
    for (let i = 0; i < 600; i++) {
      const result = select();
      if (result) return result;
      await wait(10);
    }
    assert.fail(label + '\n' + log);
  }
  const base = (await until(() => log.match(/listening (ws:\/\/[^\s]+)/), 'startup'))[1];
  async function join(code, name, seat) {
    const id = 'client_' + name + '_' + sockets.length;
    const socket = new WebSocket(base + '/?' + new URLSearchParams({room:'th09mp-'+code,lobby:id,member:'member_'+id}));
    sockets.push(socket);
    const messages = [];
    socket.onclose = event => log += name + ' ' + event.code + ' ' + event.reason;
    socket.onmessage = ({data}) => messages.push(JSON.parse(data));
    const send = value => socket.send(JSON.stringify(value));
    const find = (select, label) => until(() => messages.find(select), label);
    const {accountChallenge} = await find(m => m.accountChallenge,'challenge');
    const ticket = issueRoomNickname(key, accountChallenge, name, {userId:name, sessionId:'session-' + name, profile:{username:name}});
    send({type:'account-nickname',ticket});
    await find(m => m.type === 'nickname-status' && m.registered, 'identity');
    if (seat !== undefined) {
      send({type:'take-seat',seat,loadout:0});
      await find(m => m.room?.seats?.[seat]?.clientId === id,'seat');
    }
    return {send,find,messages,socket};
  }
  async function say(peer, text) {
    peer.send({type:'free-chat',text,serial:0, authorId:'forged',profile:{username:'forged'}});
    return peer.find(m => m.type === 'free-chat' && m.text === text,text);
  }
  const alice = await join('8123','alice',0);
  const bob = await join('8123','bob',1);
  const elsewhere = await join('8124','alice',0);
  const before = await say(bob,'before');
  const target = await say(alice,'reported');
  assert.equal(target.profile.username, 'alice');
  await wait(760);
  const other = await say(elsewhere,'other room');
  await say(bob,'after');
  const late = await join('8123','carol');
  const history = await late.find(m => m.type === 'chat-history','late history');
  assert.deepEqual(history.entries.map(m => m.text), ['before','reported','after']);
  assert.equal(history.entries[1].profile.username, 'alice');
  assert.ok(calls.every(c => c.path === '/api/internal/chat/status' && !('text' in c.input) && !('room' in c.input)));
  bob.send({type:'chat-report',messageId:target.messageId, reason:'reason', evidence:{text:'invented'},room:'8124'});
  await bob.find(m => m.type === 'chat-result' && m.action === 'chat-report' && m.ok,'report');
  const report = calls.find(c => c.path.endsWith('/reports')).input;
  assert.equal(report.messageId, target.messageId);
  assert.equal(report.evidence.authorId,'alice');
  assert.equal(report.evidence.text,'reported');
  assert.deepEqual(report.evidence.before.map(m=>m.text), ['before']);
  assert.deepEqual(report.evidence.after.map(m=>m.text), ['after']);
  assert.doesNotMatch(JSON.stringify(report), /invented|other room/);
  assert.notEqual(other.messageId,before.messageId);
  events.push({id:1,userId:'alice',createdAt:Date.now(),bannedUntil:Date.now()+60000});
  for (const peer of [bob,elsewhere]) await peer.find(m => m.type==='chat-retract' && m.authorId==='alice','retraction');
  const another = await join('8123','dave');
  const clean = await another.find(m => m.type === 'chat-history','removed from history');
  assert.deepEqual(clean.entries.map(m => m.text), ['before','after']);
  for (const peer of [alice,bob,late,another]) peer.socket.close();
  await wait(500);
  const fresh = await join('8123','newcomer',0);
  const empty = await fresh.find(m => m.type === 'chat-history','fresh room');
  assert.deepEqual(empty.entries, []);
  assert.equal(history.instanceId, clean.instanceId);
  assert.notEqual(history.instanceId, empty.instanceId);
});
