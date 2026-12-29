import assert from 'node:assert/strict';
import test from 'node:test';
import {assertBuildDelivery} from './formal-delivery.mjs';

import {sample} from './delivery-case.mjs';

test('all clients must receive the exact loader and WASM', () => {
  assert.equal(assertBuildDelivery(sample()).passed, true);
});
test('old build of the same length is rejected before start', () => {
  const input=sample(); input.delivery[3].sha256='c'.repeat(64);
  assert.throws(()=>assertBuildDelivery(input), /Seat 1: delivered th13-sdl.wasm hash/);
});
test('missing body, wrong length and a different later reload all fail', () => {
  const missing=sample(); missing.delivery.pop();
  assert.throws(()=>assertBuildDelivery(missing), /Seat 2: missing/);
  const length=sample(); length.delivery[0].bytes=122;
  assert.throws(()=>assertBuildDelivery(length), /Seat 0: delivered.*size/);
  const reload=sample(); reload.delivery.push({...reload.delivery[5],sha256:'d'.repeat(64)});
  assert.throws(()=>assertBuildDelivery(reload), /Seat 2: delivered.*hash/);
});
test('one client cannot stand in for another or supply only one executable', () => {
  const seats=sample(); seats.delivery[4].seat=0; seats.delivery[5].seat=0;
  assert.throws(()=>assertBuildDelivery(seats), /Seat 2: missing/);
  const files=sample(); files.expectedFiles=files.expectedFiles.slice(0,1);
  assert.throws(()=>assertBuildDelivery(files), /Expected runtime loader and WASM/);
});

test('rejects malformed response URLs, unexpected filenames and out-of-range seats', () => {
  for (const [patch, pattern] of [
    [{url:'relative/th13-sdl.wasm'}, /invalid URL/],
    [{url:'file:///tmp/th13-sdl.wasm'}, /invalid URL origin/],
    [{url:'http://user:pass@localhost/th13-sdl.wasm'}, /invalid URL origin/],
    [{url:'http://localhost/th13-sdl.wasm.backup'}, /unexpected executable filename/],
    [{url:'http://localhost/th13-sdl%2ewasm'}, /unexpected executable filename/],
    [{seat:-1}, /invalid seat/], [{seat:3}, /invalid seat/], [{seat:'1'}, /invalid seat/],
  ]) {
    const input=sample(); Object.assign(input.delivery[0],patch);
    assert.throws(()=>assertBuildDelivery(input),pattern);
  }
});
test('rejects null, malformed and extraneous responses instead of ignoring them', () => {
  for (const row of [null,{}, {seat:9,url:'http://localhost/unrelated'}]) {
    const input=sample(); input.delivery.push(row);
    assert.throws(()=>assertBuildDelivery(input));
  }
  const empty=sample();empty.delivery=[];
  assert.throws(()=>assertBuildDelivery(empty),/missing delivered/);
  assert.throws(()=>assertBuildDelivery({...sample(),delivery:null}),/Delivery response list/);
  assert.throws(()=>assertBuildDelivery({...sample(),expectedFiles:null}),/Expected executable list/);
});
test('matching reloads pass, mismatched reloads and invalid later seats fail', () => {
  const input=sample(); input.delivery.push({...input.delivery[0]});
  assert.equal(assertBuildDelivery(input).responses,7);
  input.delivery.at(-1).sha256='d'.repeat(64);
  assert.throws(()=>assertBuildDelivery(input),/Seat 0: delivered th13-sdl.mjs hash/);
  input.delivery.at(-1).seat=99;
  assert.throws(()=>assertBuildDelivery(input),/invalid seat/);
});

test('frame-bound deliveries must match the unique seat iframe, including all reloads', () => {
  const input=sample(); const frameGuids=['frame@one','frame@two','frame@three'];
  const documentEpochs=[1,2,0];
  input.delivery.forEach(row=>{row.frameGuid=frameGuids[row.seat];row.documentEpoch=documentEpochs[row.seat];});
  assert.match(assertBuildDelivery({...input,frameGuids,documentEpochs}).scope,/supplied frame\/document identities/);
  const child=structuredClone(input); child.delivery[0].frameGuid='frame@unrelated-child';
  assert.throws(()=>assertBuildDelivery({...child,frameGuids,documentEpochs}),/Seat 0: delivery frame identity/);
  const reload=structuredClone(input);reload.delivery.push({...reload.delivery[0],frameGuid:'frame@old'});
  assert.throws(()=>assertBuildDelivery({...reload,frameGuids,documentEpochs}),/Seat 0: delivery frame identity/);
  const absent=structuredClone(input);delete absent.delivery[0].frameGuid;
  assert.throws(()=>assertBuildDelivery({...absent,frameGuids,documentEpochs}),/Seat 0: delivery frame identity/);
  for (const invalid of [null,[],['frame@one'],['frame@one','frame@one','frame@three'],['frame@one','','frame@three']])
    assert.throws(()=>assertBuildDelivery({...input,frameGuids:invalid,documentEpochs}),/Delivery frame identit/);
});

test('legacy reports are explicitly hash-only and cannot satisfy frame-bound mode', () => {
  const input=sample();
  assert.match(assertBuildDelivery(input).scope,/frame identity not checked/);
  assert.throws(()=>assertBuildDelivery({...input,frameGuids:['frame@0','frame@1','frame@2'],documentEpochs:[0,0,0]}),/delivery frame identity/);
});

test('document epoch rejects older navigation in the same frame and requires paired identity', () => {
  const input=sample(), frameGuids=['f0','f1','f2'],documentEpochs=[3,1,7];
  input.delivery.forEach(row=>{row.frameGuid=frameGuids[row.seat];row.documentEpoch=documentEpochs[row.seat];});
  assert.equal(assertBuildDelivery({...input,frameGuids,documentEpochs}).passed,true);
  const stale=structuredClone(input); stale.delivery[0].documentEpoch=2;
  assert.throws(()=>assertBuildDelivery({...stale,frameGuids,documentEpochs}),/Seat 0: delivery document epoch/);
  const late=structuredClone(input);late.delivery.push({...late.delivery[0],documentEpoch:2});
  assert.throws(()=>assertBuildDelivery({...late,frameGuids,documentEpochs}),/Seat 0: delivery document epoch/);
  const absent=structuredClone(input);delete absent.delivery[1].documentEpoch;
  assert.throws(()=>assertBuildDelivery({...absent,frameGuids,documentEpochs}),/Seat 0: delivery document epoch/);
  assert.throws(()=>assertBuildDelivery({...input,frameGuids}),/must be paired/);
  assert.throws(()=>assertBuildDelivery({...input,documentEpochs}),/must be paired/);
  for(const invalid of [null,[],[1,2],[1,-1,2],[1,1.5,2],[1,Number.MAX_SAFE_INTEGER+1,2],[1,'2',3]])
    assert.throws(()=>assertBuildDelivery({...input,frameGuids,documentEpochs:invalid}),/Delivery document epoch/);
});
