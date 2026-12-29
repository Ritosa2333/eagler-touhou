import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sample} from './delivery-case.mjs';
import {createHash} from 'node:crypto';
import {assertRuntimeBuildBinding, evaluateRequiredAcceptance} from './formal-required-acceptance.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');

function capturedDelivery() {
  const {expectedFiles, delivery, playerCount} = sample();
  const runtimeManifestBytes = Buffer.from(JSON.stringify({
    game: 'th13', kind: 'cpp-sdl3', loaderSha256: expectedFiles[0].sha256,
    sha256: expectedFiles[1].sha256, bytes: expectedFiles[1].bytes,
  }));
  const frameGuids = ['seat-0', 'seat-1', 'seat-2'], documentEpochs = [2, 2, 3];
  for (const row of delivery) Object.assign(row, {frameGuid: frameGuids[row.seat], documentEpoch: documentEpochs[row.seat]});
  return {runtimeManifestBytes, formalReport: {
    expectedFiles, delivery, playerCount, frameGuids, documentEpochs, errors: [],
    runtimeBuild: {path: 'runtime-build.json', sha256: sha(runtimeManifestBytes)},
    closedDelivery: {passed: true, seats: 3, responses: 6},
    deliveryBoundary: {closed: true, settled: true, pendingRequests: 0, pendingBodies: 0},
  }, readBytes: async () => { throw Error('no reference'); }};
}
function changeManifest(input, edit) {
  const changed=JSON.parse(input.runtimeManifestBytes.toString());edit(changed);
  const bytes=Buffer.from(JSON.stringify(changed));
  return {...input,runtimeManifestBytes:bytes,formalReport:{...input.formalReport,
    runtimeBuild:{path:'runtime-build.json',sha256:sha(bytes)}}};
}

test('missing evidence and arbitrary claimed success never certify fidelity', async()=>{
  const result=await evaluateRequiredAcceptance({formalReport:{passed:true,closedDelivery:{passed:true}},
    runtimeManifestBytes:Buffer.from('{}'),readBytes:async()=>{throw Error('missing')}});
  assert.equal(result.runtime.status,'BLOCKED');assert.equal(result.hud.status,'BLOCKED');
  assert.equal(result.original.status,'BLOCKED');assert.equal(result.pixel.status,'BLOCKED');
  assert.equal(result.coverage.status,'BLOCKED');assert.equal(result.passed,false);
});

test('wrong WASM, loader, manifest and delivery cannot pass binding', async()=>{
  const input=capturedDelivery();
  assert.equal((await evaluateRequiredAcceptance(input)).runtime.status, 'PASS');
  for(const edit of [m=>m.sha256='0'.repeat(64),m=>m.loaderSha256='0'.repeat(64),m=>m.bytes++,m=>m.game='th15']) {
    const changed=changeManifest(input,edit);
    assert.throws(()=>assertRuntimeBuildBinding({expectedFiles:changed.formalReport.expectedFiles,runtimeManifestBytes:changed.runtimeManifestBytes}));
    const result=await evaluateRequiredAcceptance(changed);
    assert.equal(result.runtime.status,'BLOCKED');assert.equal(result.hud.status,'BLOCKED');
  }
  const changedExpected=structuredClone(input.formalReport);changedExpected.expectedFiles.find(f=>f.name==='th13-sdl.mjs').sha256='0'.repeat(64);
  assert.throws(()=>assertRuntimeBuildBinding({expectedFiles:changedExpected.expectedFiles,runtimeManifestBytes:input.runtimeManifestBytes}),/loader hash/);
  for(const edit of [
    r=>r.delivery[0].sha256='0'.repeat(64), r=>r.delivery[1].documentEpoch--,
    r=>r.delivery.pop(), r=>delete r.closedDelivery, r=>r.runtimeBuild.sha256='0'.repeat(64),
    r=>r.errors.push({message:'late response failure'}),r=>r.deliveryBoundary.pendingBodies=1,
    r=>r.deliveryBoundary.closed=false,
  ]) {
    const report=structuredClone(input.formalReport);edit(report);
    const result=await evaluateRequiredAcceptance({...input,formalReport:report});
    assert.equal(result.runtime.status,'BLOCKED');assert.equal(result.hud.status,'BLOCKED');
  }
});

test('missing original, missing raw frame, tolerances and skipped coverage never certify pixel', async()=>{
  const input=capturedDelivery();
  const result=await evaluateRequiredAcceptance({...input,comparison:{passed:true,ignore:['alpha'],tolerance:1,skipped:['stage2']},
    readBytes:async () => { throw Error('missing frame index'); }});
  assert.match(result.original.reason,/missing or invalid/);assert.equal(result.original.captureIntegrity,undefined);
  assert.equal(result.pixel.status,'BLOCKED');assert.equal(result.coverage.status,'BLOCKED');assert.equal(result.passed,false);
});
