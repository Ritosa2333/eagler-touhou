import test from 'node:test';
import assert from 'node:assert/strict';
import {once, EventEmitter} from 'node:events';
import {createSoloBroadcasts} from '../src/solo-broadcasts.mjs';
import {createBoundedRelaySender} from '../src/relay-flow-control.mjs';

class Socket extends EventEmitter {
  readyState = 1;
  messages = [];
  send(body, options) {
    this.messages.push(options.binary ? body : JSON.parse(body));
    this.emit('sent');
  }
  close(code) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.code = code;
    this.emit('close');
  }
  input(object) {
    const binary = Buffer.isBuffer(object);
    this.emit('message', binary ? object : Buffer.from(JSON.stringify(object)), binary);
  }
}

function fixture() {
  const settings = {visibility:'off', title:'一面练习'};
  const owners = new Set();
  const accept = createSoloBroadcasts({
    accounts:{
      identity:{challenge:() => 'nonce', verify:(_,ticket) => ticket === 'valid'
        ? {userId:'alice', sessionId:'private', name:'Player'} : null},
      soloStatus:async () => settings,
    },
    abuseGuard:{createRoom:id => owners.add(id), releaseRoom:id => owners.delete(id), allowRoomLookup:() => true},
    sendBounded:createBoundedRelaySender(),
  });
  const open = params => {
    const ws = new Socket();
    accept(ws, new URLSearchParams({game:'th15', ...params}));
    return ws;
  };
  const create = async (ticket = 'valid') => {
    const host = open({solo:'publish'});
    host.emit('message', Buffer.from(ticket), false);
    await new Promise(resolve => setImmediate(resolve));
    return host;
  };
  return {settings, owners, create, open};
}

function chunk(stage, offset) {
  const head = offset ? 0 : 36;
  const data = Buffer.alloc(26 + head);
  [data.length, stage, offset, 1, head].forEach((n,i) => data.writeUInt32LE(n,4*i));
  return data;
}
const first = {type:'stage', stage:1, difficulty:2, character:1, variant:0, mode:1, spell:-1, section:52, phase:3};

test('off and invalid identities never create a listing', async () => {
  const {settings, owners, create} = fixture();
  assert.equal((await create()).code,1008);
  settings.visibility = 'public';
  assert.equal((await create('other')).code,1008);
  assert.equal(owners.size,0);
});

test('late join, stage change, retry, revoke and free capacity', async t => {
  const {settings, owners, create, open} = fixture();
  settings.visibility = 'public';
  const host = await create();
  t.after(() => host.close());
  const room = host.messages.at(-1).id;
  host.input(first);
  host.input(chunk(1,0));
  host.input(chunk(1,1));
  const list = open({solo:'list'});
  await once(list,'close');
  const [entry] = list.messages[0].rooms;
  assert.deepEqual([entry.title,entry.current.section,entry.current.difficulty],['一面练习',52,2]);
  assert.doesNotMatch(JSON.stringify(entry),/sessionId|userId|private/);
  const guest = open({solo:'watch',room});
  await once(guest,'sent');
  assert.deepEqual(guest.messages.slice(1),[chunk(1,0),chunk(1,1)]);
  host.input({...first,stage:2});
  host.input(chunk(2,0));
  assert.equal(guest.messages.at(-2).stage,2);
  host.input({type:'reset'});
  host.input(first);
  host.input(chunk(1,0));
  const late = open({solo:'watch',room});
  await once(late,'sent');
  assert.deepEqual(late.messages.slice(1),[chunk(1,0)]);
  settings.visibility = 'off';
  const denied = open({solo:'watch',room});
  await once(denied,'close');
  assert.equal(denied.messages.length,0);
  assert.equal(guest.readyState,3);
  assert.equal(owners.size,0);
});

test('a viewer cannot publish and a discontinuity ends the feed', async t => {
  const {settings, create, open} = fixture();
  settings.visibility = 'public';
  const host = await create();
  t.after(() => host.close());
  const guest = open({solo:'watch', room:host.messages.at(-1).id});
  await once(guest,'sent');
  guest.input(chunk(1,0));
  assert.equal(guest.code,1008);
  host.input(first);
  host.input(chunk(1,0));
  host.input(chunk(1,2));
  assert.equal(host.code,1008);
});
