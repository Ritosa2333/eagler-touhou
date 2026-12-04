import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAccountChatSource} from '../src/account-chat-source.mjs';
import {createCompetitionOutbox} from '../src/competition-outbox.mjs';

const secret='th09-outbox-test-account-bridge-secret-at-least-32-bytes';
const waitFor=async(predicate,timeout=3000)=>{
  const end=Date.now()+timeout;
  while(Date.now()<end){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}
  assert.ok(predicate(),'timed out waiting for the outbox');
};
const jsonResponse=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});

test('account relay bridge posts confirmed TH09 rounds to the private API with the bearer',async()=>{
  const requests=[];
  const source=createAccountChatSource({base:'https://accounts.example/',secret,fetch:async(url,options)=>{
    requests.push({url:new URL(url),options});
    return jsonResponse({recorded:true,players:[{games:5,wins:3},{games:5,wins:2}]});
  }});
  try {
    const round={duelId:'00000000-0000-4000-8000-000000000001',roundId:'12:9',startedAt:1_800_000_000_000,
      players:['user-alice','user-bob'],winner:0};
    assert.deepEqual(await source.recordRound(round),{recorded:true,players:[{games:5,wins:3},{games:5,wins:2}]});
    assert.equal(requests.length,1);
    assert.equal(requests[0].url.pathname,'/api/internal/th09/rounds');
    assert.equal(requests[0].options.method,'POST');
    assert.equal(requests[0].options.headers.authorization,`Bearer ${secret}`);
    assert.equal(requests[0].options.redirect,'error');
    assert.deepEqual(JSON.parse(requests[0].options.body),round);
  } finally {source.close();}
});

test('SQLite round outbox retries after restart and removes confirmed duplicate keys once',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'th09-round-outbox-'));
  const file=join(directory,'relay.sqlite');
  const firstRound={duelId:'00000000-0000-4000-8000-000000000001',roundId:'1:1',startedAt:1_800_000_000_000,
    players:['user-alice','user-bob'],winner:0};
  const secondRound={...firstRound,roundId:'2:1',winner:1};
  const firstAttempts=[];
  let reopened,empty;
  const first=createCompetitionOutbox({file,retryMs:60_000,send:async round=>{
    firstAttempts.push(round);
    const error=Object.assign(new Error('network unavailable'),{code:'ECONNRESET'});
    throw error;
  }});
  try {
    first.enqueue(firstRound);
    first.enqueue(firstRound);
    first.enqueue(secondRound);
    await waitFor(()=>firstAttempts.length===1);
    await new Promise(resolve=>setTimeout(resolve,15));
    assert.equal(firstAttempts.length,1,'one failed round blocks later records until it is delivered');
    first.close();

    const delivered=[],stored=[];
    reopened=createCompetitionOutbox({file,retryMs:5,send:async round=>{
      delivered.push(round);
      return {recorded:true,players:[{games:1,wins:1},{games:1,wins:0}]};
    },onStored:(round,players)=>stored.push({round,players})});
    reopened.enqueue(firstRound);
    reopened.enqueue(firstRound);
    await waitFor(()=>stored.length===2);
    assert.deepEqual(delivered,[firstRound,secondRound].map(round=>({...round,game:'th09'})));
    assert.equal(stored.length,2,'each confirmed round is announced exactly once');
    reopened.close();
    reopened=undefined;

    const afterEmptyRestart=[];
    empty=createCompetitionOutbox({file,retryMs:5,send:async round=>{afterEmptyRestart.push(round);return {recorded:true};}});
    await new Promise(resolve=>setTimeout(resolve,25));
    empty.close();
    empty=undefined;
    assert.deepEqual(afterEmptyRestart,[],'confirmed rows stay removed after a second restart');
  } finally {
    first.close();
    reopened?.close();
    empty?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
