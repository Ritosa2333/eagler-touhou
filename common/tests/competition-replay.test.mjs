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
test('repeated grants and captures reuse a completed upload while the next game keeps its own bytes',async()=>{
  const uploaded=[];
  const queue=createReplayUploads('th09',{upload:async(g,bytes)=>{
    uploaded.push([g.session,g.start,[...bytes]]);
    return 'saved-'+g.session;
  }});
  try {
    for(const run of [1,2]){
      const session='th09mp-1234/'+run;
      const approval=grant('th09',40,session);
      queue.capture(session,40,Uint8Array.of(run));
      assert.equal(await queue.request(approval),'saved-'+session);
      await Promise.resolve();
      queue.capture(session,40,Uint8Array.of(99));
      assert.equal(await queue.request(approval),'saved-'+session);
    }
    assert.deepEqual(uploaded,[['th09mp-1234/1',40,[1]],['th09mp-1234/2',40,[2]]]);
  } finally {queue.close();}
});

test('a failed upload can retry and expired receipts never satisfy a later request',async()=>{
  let clock=Date.now(),attempts=0;
  const queue=createReplayUploads('th03',{now:()=>clock,upload:async()=>{
    if (++attempts===1) throw Error('offline');
    return 'saved-'+attempts;
  }});
  const approval=grant('th03');
  const replay=()=>{
    queue.capture(approval.session,0,Uint8Array.of(1));
    return queue.request(approval);
  };
  try {
    assert.equal(await replay(),undefined);
    assert.equal(await replay(),'saved-2');
    assert.equal(await replay(),'saved-2');
    clock=approval.expiresAt;
    approval.expiresAt+=10000;
    assert.equal(await replay(),'saved-3');
  } finally {queue.close();}
});

test('the same public room, run and frame in two duels retain independent uploads and receipts', async () => {
  const uploads = [];
  const queue = createReplayUploads('th09', {
    upload: ({token}, bytes) => new Promise(resolve => uploads.push({token, bytes: [...bytes], resolve})),
  });
  const first = {...grant('th09'), replayScope: 'first', token: 'first-grant'};
  const second = {...grant('th09'), replayScope: 'second', token: 'second-grant'};
  try {
    queue.capture(first.session, first.start, Uint8Array.of(11), first.replayScope);
    const old = queue.request(first);
    const current = queue.request(second);
    queue.capture(first.session, first.start, Uint8Array.of(22), second.replayScope);
    queue.capture(first.session, first.start, Uint8Array.of(22), second.replayScope);
    assert.equal(queue.request({...second, token:'retry'}), current);
    assert.deepEqual(uploads.map(({token, bytes}) => [token, bytes]), [['first-grant',[11]],['second-grant',[22]]]);
    uploads[1].resolve('new receipt');
    assert.equal(await current, 'new receipt');
    uploads[0].resolve('late receipt');
    assert.equal(await old, 'late receipt');
    assert.equal(await queue.request(second), 'new receipt');
    assert.equal(uploads.length, 2);
  } finally {queue.close();}
});
