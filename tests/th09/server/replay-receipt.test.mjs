import {test} from 'node:test';
import assert from 'node:assert/strict';
import {signReplayReceipt,verifyReplayReceipt} from '../../../common/contracts/competition-replay-receipt.mjs';
import {loadRuntime} from './runtime.mjs';

const {uploadTh09Replay, reportTh09ReplayUpload} = await loadRuntime('th09-replay-upload.mjs');

test('a saved replay receipt binds the duel, round and time and expires', () => {
  const secret='test-relay-bridge-secret-at-least-32-bytes';
  const now=Date.now();
  const claim={duelId:'9dcc33a7-ffe0-4d60-99c1-a4c0009da553',roundId:'1:1000',uploadedAt:now};
  const receipt=signReplayReceipt(secret,claim);
  assert.deepEqual(verifyReplayReceipt(secret,receipt,now),claim);
  assert.equal(verifyReplayReceipt('different-key',receipt,now),null);
  assert.equal(verifyReplayReceipt(secret,receipt.replace('1:1000','1:1001'),now),null);
  assert.equal(verifyReplayReceipt(secret,receipt,now+300001),null);
  assert.equal(verifyReplayReceipt(secret,receipt,now-5001),null);
});

test('the browser forwards a receipt only after a successful upload', async t => {
  const grant={token:'test-token',expiresAt:Date.now()+60000};
  const bytes=new Uint8Array([1,2,3]);
  t.mock.method(globalThis,'fetch',async () => Response.json({recorded:true,receipt:'saved-receipt'}));
  assert.equal(await uploadTh09Replay(grant,bytes),'saved-receipt');
  globalThis.fetch=async () => Response.json({recorded:false,receipt:'saved-receipt'});
  assert.equal(await uploadTh09Replay(grant,bytes),'saved-receipt');
  globalThis.fetch=async () => Response.json({error:'rejected'}, {status:400});
  assert.equal(await uploadTh09Replay(grant,bytes),undefined);
});

test('old relays receive no new receipt messages until they advertise support', () => {
  const messages=[];
  const socket={readyState:1,send:message=>messages.push(JSON.parse(message))};
  assert.equal(reportTh09ReplayUpload({},'saved-receipt',socket),false);
  assert.equal(reportTh09ReplayUpload({notify:false},'saved-receipt',socket),false);
  assert.deepEqual(messages,[]);
  assert.equal(reportTh09ReplayUpload({notify:true},'saved-receipt',socket),true);
  assert.deepEqual(messages,[{type:'th09-replay-saved',receipt:'saved-receipt'}]);
  assert.equal(reportTh09ReplayUpload({notify:true},undefined,socket),false);
  assert.equal(reportTh09ReplayUpload({notify:true},'saved-receipt',{...socket,readyState:3}),false);
  assert.equal(messages.length,1);
});
