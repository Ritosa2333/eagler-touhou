// Emscripten --pre-js for the external browser test target. The ordinary
// Runtime owns configure. Apply scenario inputs only at the subsequent launch.
(() => {
  let scenario;
  addEventListener('message', event => {
    const data = event.data;
    if (event.source !== window.parent || event.origin !== location.origin ||
        data?.protocol !== 'eagler-touhou/1' || data.game !== window.__eaglerManagedDataState?.game ||
        !data.epoch || data.epoch !== window.__eaglerRuntimeEpochV1) return;
    if (data.command === 'configure') {
      scenario = null;
      const options = data.options;
      if (!options) return;
      if (data.game === 'th06') {
        scenario = {};
        for (const key of ['debugHarness', 'netplayScriptedInput', 'netplayScriptedStressInput',
          'netplayEliminationCycle', 'netplayCoopTransferCycle', 'netplayReplayPlaybackCycle',
          'netplayRollbackAudit', 'netplayPauseCycle', 'netplayRestartCycle', 'netplayRetryContinueCycle',
          'netplayDenseRollbackProfile', 'netplayLiveBulletAudit', 'netplayQuitCycle', 'netplayEndingCycle',
          'netplayStageTransition', 'netplayReplayFixtureStart', 'netplayTestFrames', 'netplayPhysicalInput']) {
          if (options[key] != null) scenario[key] = options[key];
        }
        return;
      }
      if (!options.debugHarness) return;
      scenario = {debugHarness: options.debugHarness, demoDeterminismIndex: options.demoDeterminismIndex ?? 0};
      for (const key of ['netplayScriptedInput', 'netplayPhysicalInput', 'netplayRollbackProbe',
        'netplayReplayPlaybackCycle', 'netplayPauseCycle', 'netplayRestartCycle', 'netplayStageTransition',
        'netplayReplayFixtureStart', 'netplayRollbackAudit', 'netplayTestFrames',
        'netplayTestStage', 'netplayAnalogInput', 'netplayTestDenseBullets', 'netplayTestDenseCurved', 'netplayTestIncrementalTouch',
        'netplayTestNoRollback', 'netplayTestKeepRollbackSnapshots', 'netplayTouchWorkload',
        'netplayTouchDeltaPredictionFrames', 'netplaySpectatorSizeProbeFrame', 'netplayLiveBulletAudit']) {
        if (options[key] != null) scenario[key] = options[key];
      }
      if (options.debugHarness !== 'netplay-lan-stage1') return;
      for (const key of ['netplaySnapshotPolicy', 'netplaySnapshotLayout', 'netplaySnapshotCopy', 'netplaySnapshotRestore']) {
        if (options[key] != null) scenario[key] = options[key];
      }
      scenario.netplayAllowWebsocketFallback = typeof RTCPeerConnection === 'undefined';
      const manual = options.netplayPerformanceProfile === 'manual';
      if (manual || options.netplayInputDelayFrames || options.netplayRollbackPolicy === 'buffered') {
        Object.assign(scenario, {
          netplayPerformanceProfile: manual ? 'manual' : 'responsive',
          netplayInputDelayFrames: options.netplayInputDelayFrames ?? 0,
          netplayRollbackPolicy: options.netplayRollbackPolicy || 'full',
          netplaySnapshotPolicy: options.netplaySnapshotPolicy || 'always',
          netplaySnapshotLayout: options.netplaySnapshotLayout || 'objects',
          netplaySnapshotCopy: options.netplaySnapshotCopy || 'wasm',
          netplaySnapshotRestore: options.netplaySnapshotRestore || 'sequential',
          netplaySnapshotCheckpointFrames: options.netplaySnapshotCheckpointFrames ?? 2,
          netplayBulletSnapshot: options.netplayBulletSnapshot || 'journal',
        });
        delete options.netplayPerformanceProfile;
        delete options.netplayInputDelayFrames;
        delete options.netplayRollbackPolicy;
      }
    } else if (data.command === 'launch' && scenario) {
      Object.assign(Module.eaglerOptions, scenario);
      scenario = null;
    }
  }, true);
})();
