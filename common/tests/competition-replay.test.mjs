import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createReplayUploads} from '../browser/competition-replay-upload.mjs';
import {normalizeMatch,COMPETITIONS} from '../contracts/competition.mjs';
import {signReplayReceipt,verifyReplayReceipt} from '../contracts/competition-replay-receipt.mjs';

const grant=(game,start=0,session='room/1')=>({game,start,session,token:'test',expiresAt:Date.now()+10000});
test('Host pairs recordings and grants by game, run and frame across iframe realms',async()=>{
  const uploaded=[];
  const queue=createReplayUploads('th03',{upload:async(g,bytes)=>{uploaded.push({g,bytes});return 'receipt';}});
  const first=grant('th03'),foreign=vm.runInNewContext('new Uint8Array([3,4,5])');
  const waiting=queue.request(first);
  queue.capture('other-room/1',0,Uint8Array.of(9));
  queue.capture(first.session,first.start,foreign);foreign[0]=0;
  assert.equal(await waiting,'receipt');
  assert.deepEqual(Array.from(uploaded[0].bytes),[3,4,5]);
  assert.equal(await queue.request(grant('th075')),undefined);
  queue.capture('room/2',50,Uint8Array.of(7));
  assert.equal(await queue.request(grant('th03',50,'room/2')),'receipt');
  assert.equal(uploaded.length,2);
  queue.close();
});
test('Host disposal lets an accepted upload finish and releases waiting grants',async()=>{
  let finish;
  const queue=createReplayUploads('th075',{upload:()=>new Promise(resolve=>{finish=resolve;})});
  queue.capture('room/1',0,Uint8Array.of(1));
  const pending=queue.request(grant('th075'));
  const missing=queue.request(grant('th075',100));
  queue.close();finish('saved');
  assert.equal(await pending,'saved');assert.equal(await missing,undefined);
});
test('native clocks and receipt domains are isolated by game',()=>{
  const secret='competition-test-secret-at-least-32-characters';
  const value={duelId:'00000000-0000-4000-8000-000000000001',roundId:'1:0',uploadedAt:Date.now()};
  for(const game of ['th03','th075','th09']){
    const receipt=signReplayReceipt(secret,value,game);
    assert.deepEqual(verifyReplayReceipt(secret,receipt,Date.now(),game),value);
    assert.equal(verifyReplayReceipt(secret,receipt,Date.now(),game==='th03'?'th075':'th03'),null);
    assert.ok(normalizeMatch(game,{game,version:1,start:1,frames:Math.floor(3600000/COMPETITIONS[game].frameMs),characters:[0,1]}));
    assert.equal(normalizeMatch(game,{game,start:0,frames:1,characters:[0,COMPETITIONS[game].characters]}),null);
  }
});

test('the Host chooses the account origin and never forwards cookies or follows redirects',async t=>{
  const origin='https://api.example.test';
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});
    return Response.json({receipt:'ok'});
  });
  for(const game of ['th03','th075','th09']){
    const queue=createReplayUploads(game,{apiOrigin:origin});
    const ticket={...grant(game),apiOrigin:'https://elsewhere.example'};
    const bytes=Uint8Array.of(1,2,3);
    queue.capture(ticket.session,ticket.start,bytes);
    assert.equal(await queue.request(ticket),'ok');
    const {url,options}=calls.at(-1);
    assert.equal(url,origin+'/api/v1/'+game+'/replays');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer '+ticket.token);
    assert.deepEqual(options.body,bytes);
    queue.close();
  }
});
