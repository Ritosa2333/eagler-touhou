const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');
const {runtimeShell, lan} = require('../input/runtime-shell.cjs');

async function checkProfile(coarse, touchEnabled, limitPresentationTo60) {
  const {configure, Module} = runtimeShell('th07', {coarse});
  const options = {touchEnabled, limitPresentationTo60};
  await configure(options);
  assert.equal(Module.eaglerOptions.limitPresentationTo60, limitPresentationTo60);
  assert.equal(Module.eaglerOptions.netplayInputDelayFrames, 0);
  assert.equal(Module.eaglerOptions.netplayRollbackPolicy, 'full');

  for (const override of [{}, {netplayInputDelayFrames: 0, netplayRollbackPolicy: 'full'}]) {
    await configure({...lan, ...options, ...override});
    const multi = Module.eaglerOptions;
    assert.equal(multi.limitPresentationTo60, limitPresentationTo60);
    assert.equal(multi.netplayPerformanceProfile, 'responsive');
    assert.equal(multi.netplayInputDelayFrames, 0);
    assert.equal(multi.netplayRollbackPolicy, 'full');
    assert.equal(multi.netplaySnapshotPolicy, 'frontier');
    assert.equal(multi.netplaySnapshotLayout, 'runs');
    assert.equal(multi.netplaySnapshotCopy, 'bulk');
    assert.equal(multi.netplaySnapshotRestore, 'coalesced');
    assert.equal(multi.netplayBulletSnapshot, 'live');
    assert.equal(multi.netplaySnapshotCheckpointFrames, 3);
    assert.equal(multi.netplayReliableInputRepair, true);
  }
  await configure({...lan, ...options, netplaySnapshotCheckpointFrames: 1, netplayBulletSnapshot: 'journal',
    netplayReliableInputRepair: false});
  assert.equal(Module.eaglerOptions.netplayReliableInputRepair, false);
  assert.equal(Module.eaglerOptions.netplaySnapshotCheckpointFrames, 1);
  assert.equal(Module.eaglerOptions.netplayBulletSnapshot, 'journal');
  await configure({...lan, ...options, netplaySpectator: true});
  assert.equal(Module.eaglerOptions.netplayReliableInputRepair, false);
  assert.equal(Module.eaglerOptions.netplayBulletSnapshot, 'journal');
}

async function main() {
  for (const coarse of [false, true])
    for (const touch of [false, true])
      for (const cap of [false, true]) await checkProfile(coarse, touch, cap);

  const {configure, Module} = runtimeShell('th07');
  const fixture = {...lan, debugHarness: 'netplay-lan-stage1', netplayTestDenseBullets: 960,
    netplayTouchDeltaPredictionFrames: 3};
  await configure(fixture);
  assert.equal(Module.eaglerOptions.netplayTestDenseBullets, undefined);
  assert.equal(Module.eaglerOptions.netplayTouchDeltaPredictionFrames, undefined);
  assert.equal(Module.eaglerOptions.debugHarness, undefined);
  await configure({...fixture, netplayInputDelayFrames: 6}, false);
  await configure({...fixture, netplayRollbackPolicy: 'buffered'}, false);
  await configure({...fixture, netplayPerformanceProfile: 'manual'}, false);

  // Only the separately built fixture can install manual performance settings.
  const source = readFileSync(resolve(__dirname, '../runtime/callback/browser-options.js'), 'utf8');
  for (const delay of [0, 1, 3, 6, 12]) {
    const runtime = runtimeShell('th07');
    vm.runInNewContext(source, runtime.context);
    await runtime.configure({...fixture, netplayPerformanceProfile: 'manual', netplayInputDelayFrames: delay,
      netplayRollbackPolicy: delay ? 'buffered' : 'full'});
    await runtime.send('launch');
    const manual = runtime.Module.eaglerOptions;
    assert.equal(manual.netplayInputDelayFrames, delay);
    assert.equal(manual.netplayRollbackPolicy, delay ? 'buffered' : 'full');
    assert.equal(manual.netplaySnapshotPolicy, 'always');
    assert.equal(manual.netplaySnapshotCheckpointFrames, 2);
    assert.equal(manual.netplayTestDenseBullets, 960);
    assert.equal(manual.netplayTouchDeltaPredictionFrames, 3);
  }
  console.log('PASS th07 configure and launch | production defaults, spectators and isolated test workloads');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
