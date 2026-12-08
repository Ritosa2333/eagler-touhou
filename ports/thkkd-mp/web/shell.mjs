import createModule from './thkkd.mjs';
import { Platform } from './platform.mjs';
import { Input } from './input.mjs';
import { createSaveSync } from './save-sync.mjs';
import { createDirectInputBridge } from './direct-input-bridge.mjs';
import { createLocalReplay } from './local-replay.mjs';
import { decodeReplay, encodeExtended } from './replay.mjs';
import { PresentationClock, ReplayPresentationClock } from './presentation-clock.mjs';
import { installDisplay } from './display.mjs';
import { ConfirmedEffects } from './confirmed-effects.mjs';
import { MultiplayerSimulation } from './multiplayer-simulation.mjs';
import { NetworkSession } from './network-session.mjs';
import { decodeMultiplayerReplay, MultiplayerPlayback } from './multiplayer-replay.mjs';
import { createMultiplayerReplayUi } from './multiplayer-replay-ui.mjs';
import { roomOptions } from './room-options.mjs';
import { createSpectatorPlaybackBridge } from '../../../common/browser/spectator-playback.mjs';

const game = 'thkkd', protocol = 'eagler-touhou/1', query = new URLSearchParams(location.search), epoch = Number(query.get('runtimeEpoch')), validEpoch = Number.isSafeInteger(epoch) && epoch > 0;
const canvas = document.querySelector('canvas'), loading = document.querySelector('#loading'), errorBox = document.querySelector('#error');
const saveRoot = '/savesthkkd-multiplayer', identity = { protocol, game, epoch, origin: location.origin };
let core, platform, configured = false, launched = false, roomOwned = false, roomPreview = false, stopping = false, first = false, options = { limitPresentationTo60: true, touchEnabled: false }, launchSerial, raf = 0, lastTime = null, accumulator = 0, lastDisplay = 0, healthTime = 0, logicFrames = 0, displayFrames = 0, queue = Promise.resolve(), savedQueue = Promise.resolve(), replayBridge, activeReplay, multiplayerPlayback, playbackState, replayHasStepped = false;
let networkTimer = 0, networkLast = 0, spectatorBridge, spectatorSaveButton, localEffectFrame = 0, disconnecting = false, stopPromise;
let liveDisconnect = false, runtimeBuildId = '', lastPresented = 0, runToken = 0;
let resourceBuffer, resourceTask;
const mpSampleKeys = new Uint8Array(256);
const runtimeInputActive = () => launched && !stopping && !liveDisconnect && !document.hidden && !options.netplaySpectator;

// 共享 BrowserPeerTransport 已在 __thkkdPeerTransport 暴露真实通道状态；这里只补充启动器读取的帧号与输入模式。
const netplayState = { active: false, frame: null, confirmed: null, rollback: 0, spectator: false };
function publishNetplay() {
  const n = globalThis.__thkkdRuntime?.network;
  let status = null;
  try { status = n?.status?.() ?? null; } catch {}
  netplayState.spectator = !!n?.spectator;
  netplayState.active = !!n?.connected && !!n?.started && !liveDisconnect && !n?.terminal && !n?.localResults;
  netplayState.frame = n?.simulation?.frame;
  netplayState.confirmed = status && status.confirmed !== 0xffffffff ? status.confirmed : undefined;
  netplayState.rollback = n?.rollbackCount ?? 0;
  globalThis.__eaglerNetplayLanActive = netplayState.active;
  globalThis.__eaglerNetplayLanFrame = netplayState.frame;
  globalThis.__eaglerNetplayLanConfirmed = netplayState.confirmed;
  globalThis.__eaglerNetplayLanRollback = netplayState.rollback;
  globalThis.__eaglerNetplayLanResimulated = n?.resimulated ?? 0;
  globalThis.__eaglerNetplaySpectator = netplayState.spectator;
  globalThis.__eaglerNetplayInputDelayFrames = netplayState.spectator ? 0 : status?.ready ? status.delay : n?.options?.delay ?? 0;
  globalThis.__eaglerNetplayAdonisMode = n?.mode === 'delay' ? 1 : 0;
  globalThis.__eaglerNetplayInputRepairs = status?.repairs ?? 0;
  globalThis.__eaglerNetplayPacketsSent = status?.sent ?? 0;
  globalThis.__eaglerNetplayPacketsReceived = status?.received ?? 0;
  if (n) { try { globalThis.__eaglerNetplayLanPacingScale = core._thkkd_net_interval(); } catch { globalThis.__eaglerNetplayLanPacingScale = null; } }
  globalThis.__eaglerNetplayChannelError = globalThis.__eaglerNetplayFailed ? String(globalThis.__eaglerNetplayError || '') : status?.disconnected ? String(globalThis.__thkkdPeerTransport?.error || '') : '';
}

const display = installDisplay(canvas, () => platform?.fitFPS());
const emit = (event, fields = {}) => parent.postMessage({ protocol, game, epoch, event, ...((event === 'first-frame' || event === 'room-menu') && launchSerial !== undefined ? { launchSerial } : {}), ...fields }, location.origin);
const input = new Input(identity, runtimeInputActive);
input.isGameplay = () => !!core && launched && core._thkkd_word(0xa8ce58) === 100 && core._thkkd_word(0xa78e2c) === 0 && core._thkkd_word(0xa73060) === 0;
input.isDialogue = () => !!core && launched && core._thkkd_word(0xa8ce58) === 100 && core._thkkd_word(0xa78e2c) === 0 && core._thkkd_word(0xa73060) !== 0;
input.bindings = () => Array.from({ length: 9 }, (_, index) => core._thkkd_word(0xa733dc + index * 4));
const speedBuf = new ArrayBuffer(8), speedWords = new Uint32Array(speedBuf), speedView = new Float64Array(speedBuf);
input.speeds = () => {
  const n = globalThis.__thkkdRuntime?.network;
  if (n?.connected && core?._thkkd_mp_word) {
    const readD = offset => {
      speedWords[0] = core._thkkd_mp_word(n.local, offset);
      speedWords[1] = core._thkkd_mp_word(n.local, offset + 4);
      return speedView[0];
    };
    const fast = readD(0xb0), slow = readD(0xc0);
    if (fast > 0 && slow > 0) return { fast, slow };
  }
  return input.playerSpeeds;
};
input.onRestart = () => { if (globalThis.__thkkdRuntime?.network.connected) return; if (core?._thkkd_restart() === 1) input.resetRecording(); };
const sync = createSaveSync(() => core);
const presentationClock = new PresentationClock();
const replayPresentationClock = new ReplayPresentationClock();
const nativeError = () => core.UTF8ToString(core._thkkd_error());
function fatal(error) { launched = false; cancelAnimationFrame(raf); clearInterval(networkTimer); const message = error?.message || String(error); if (globalThis.__thkkdRuntime?.network?.connected) { globalThis.__eaglerNetplayFailed = true; globalThis.__eaglerNetplayError = message; } errorBox.textContent = message; emit('error', { error: message }); void platform?.suspend(); }
function path(value) {
  if (typeof value !== 'string') throw Error('用户文件路径无效');
  let name = value.replaceAll('\\', '/');
  if (name.startsWith(saveRoot + '/')) name = name.slice(saveRoot.length + 1);
  if (!/^(?:config\.txt|th_kaikeidou(?:01|_score00|_score10|_spell01|_spell10)\.dat|replay\/(?:[\p{L}\p{N} _().-]+\/)*[\p{L}\p{N} _().-]+\.(?:rpy|thkkdmpr))$/iu.test(name) || name.split('/').some(p => p === '..' || p === '.')) throw Error('用户文件路径超出允许范围');
  return name;
}
function listFiles() { const files = []; const visit = dir => { for (const name of core.FS.readdir(saveRoot + dir)) { if (name === '.' || name === '..') continue; const full = saveRoot + dir + '/' + name, stat = core.FS.stat(full); if (core.FS.isDir(stat.mode)) visit(dir + '/' + name); else { const relative = (dir + '/' + name).slice(1); try { path(relative); files.push({ path: relative, size: stat.size, mtime: stat.mtime.getTime() }); } catch {} } } }; visit(''); return files; }
function stop(status = 'success', fields = {}) {
  if (stopPromise) return stopPromise;
  if (status === 'success' && roomOwned && !options.replayViewer) {
    stopPromise = (async () => {
      await command({ command: 'return-room' });
      emit('room-menu');
    })().finally(() => { stopPromise = null; stopping = false; });
    return stopPromise;
  }
  stopPromise = stopRuntime(status, fields).finally(() => { stopPromise = null; stopping = false; });
  return stopPromise;
}
async function stopRuntime(status, fields) {
  ++runToken;
  stopping = true; launched = false; roomPreview = false; cancelAnimationFrame(raf); raf = 0; clearInterval(networkTimer); networkTimer = 0; spectatorBridge?.stop(); spectatorSaveButton?.remove(); spectatorSaveButton = null; platform?.multiplayerReplay?.invalidate();
  const n = globalThis.__thkkdRuntime?.network; await n?.drain(); n?.close(); globalThis.__thkkdPeerTransport = null; globalThis.__eaglerPeerTransport = null; replayBridge?.close(); replayBridge = null; activeReplay = null; multiplayerPlayback = null; input.replaying = false; input.replayMotion = null; input.clear(); core?._thkkd_stop(); await savedQueue; await sync(false); platform.effects.dispose(); platform.stopAllMusic?.(); await platform.suspend(); emit('exit', { code: status === 'success' ? 0 : 1, status, ...fields }); stopping = false; liveDisconnect = false; netplayState.active = false; publishNetplay();
}
function stepFixed60(time, onTick) {
  if (lastTime === null) lastTime = time;
  accumulator += Math.min(100, Math.max(0, time - lastTime));
  lastTime = time;
  let stepped = false, ticks = 0;
  while ((launched || roomPreview) && !stopping && !liveDisconnect && accumulator + 1e-7 >= 1000 / 60 && ticks < 4) {
    ticks++;
    stepped = true;
    onTick();
    accumulator = Math.max(0, accumulator - 1000 / 60);
  }
  return stepped;
}
function previewFrame(time) {
  if (!roomPreview || launched || stopping) return;
  try {
    display.check();
    if (document.hidden || !core) {
      lastTime = null;
      accumulator = 0;
      raf = requestAnimationFrame(previewFrame);
      return;
    }
    const stepped = stepFixed60(time, () => {
      input.syncToWasm();
      const result = core._thkkd_step();
      if (result < 0) throw Error(nativeError());
    });
    const limit60 = options.limitPresentationTo60 !== false;
    if (presentationClock.due(time, limit60, stepped)) {
      platform.syncVideos();
      platform.renderer.present(limit60 ? 0 : accumulator / (1000 / 60));
      loading.textContent = '';
    }
    raf = requestAnimationFrame(previewFrame);
  } catch (error) { fatal(error); }
}
async function disconnected(error) {
  if (disconnecting || stopping || liveDisconnect) return;
  const n = __thkkdRuntime?.network;
  if (!n || n.localResults) return;
  const message = error?.message || String(error);
  if (!n.connected) { fatal(error); return; }
  disconnecting = true;
  try {
    const peerLost = !n.spectator && (globalThis.__thkkdPeerTransport?.disconnected === true || /通道已断开|left the run|disconnect/i.test(message));
    if (!peerLost || !n.started) { globalThis.__eaglerNetplayFailed = true; globalThis.__eaglerNetplayError = message; globalThis.__eaglerNetplayChannelError = message; }
    liveDisconnect = true; netplayState.active = false;
    cancelAnimationFrame(raf); raf = 0; clearInterval(networkTimer); networkTimer = 0;
    input.clear(); lastTime = null; accumulator = 0; presentationClock.reset(); replayPresentationClock.reset();
    try { await platform.suspend(); } catch {}
    publishNetplay();
  } finally { disconnecting = false; }
}
function completeMultiplayer() {
  input.clear(); lastTime = null; accumulator = 0; localEffectFrame = __thkkdRuntime.simulation.frame;
  globalThis.__thkkdPeerTransport = null;
  publishNetplay();
}
function presented(time, stepped = false) {
  display.check();
  if (!presentationClock.due(time, options.limitPresentationTo60, stepped)) return;
  platform.syncVideos();
  platform.renderer.present(replayPresentationClock.alpha(time, playbackState, options.limitPresentationTo60));
  displayFrames++;
  if (!first && platform.presented) { first = true; loading.textContent = ''; emit('first-frame', launchSerial === undefined ? {} : { launchSerial }); }
}
function health(time) { if (time - healthTime >= 2000) { const elapsed = (time - healthTime) / 1000; emit('frame-health', { fps: displayFrames / elapsed, logicFps: logicFrames / elapsed, frameMs: elapsed * 1000 / Math.max(1, displayFrames) }); emit('audio-health', { backend: 'Web Audio / HTML Audio', ...platform.audioHealth(), robust: true }); healthTime = time; logicFrames = 0; displayFrames = 0; } }
function replayFrame(time) { if (!launched || stopping) return; try { if (!document.hidden && replayHasStepped) presented(time, false); health(time); raf = requestAnimationFrame(replayFrame); } catch (error) { fatal(error); } }

function uploadReplayMotion(motionMap) {
  if (!motionMap || motionMap.size === 0) {
    core._thkkd_set_replay_motion(0, 0, 0, 0);
    return;
  }
  const entries = [...motionMap.entries()].sort((a, b) => a[0] - b[0]);
  const n = entries.length;
  const cPtr = core._thkkd_alloc(n * 4);
  const xPtr = core._thkkd_alloc(n * 8);
  const yPtr = core._thkkd_alloc(n * 8);
  try {
    const H32 = core.HEAPU32, HF64 = core.HEAPF64;
    for (let i = 0; i < n; i++) {
      H32[(cPtr >>> 2) + i] = entries[i][0];
      HF64[(xPtr >>> 3) + i] = entries[i][1].x;
      HF64[(yPtr >>> 3) + i] = entries[i][1].y;
    }
    core._thkkd_set_replay_motion(cPtr, xPtr, yPtr, n);
  } finally {
    core._thkkd_free(cPtr);
    core._thkkd_free(xPtr);
    core._thkkd_free(yPtr);
  }
}

function readRecordedMotionFromWasm() {
  const count = core._thkkd_recorded_motion_count();
  const map = new Map();
  if (!count) return map;
  const ptr = core._thkkd_recorded_motion_ptr();
  const U32 = core.HEAPU32, F64 = core.HEAPF64;
  for (let i = 0; i < count; i++) {
    const base = ptr + i * 24;
    const cursor = U32[base >>> 2];
    const x = F64[(base + 8) >>> 3];
    const y = F64[(base + 16) >>> 3];
    map.set(cursor, { x, y });
  }
  return map;
}

function getReplay() {
  if (replayBridge) return replayBridge;
  replayBridge = createLocalReplay({
    inspect: async name => { const bytes = core.FS.readFile(saveRoot + '/' + path(name)); if (!name.endsWith('.thkkdmpr')) return (await decodeReplay(bytes)).description; const replay = await decodeMultiplayerReplay(bytes), s = replay.header.session; return { name: name.split('/').pop(), character: Math.floor(s.selections[s.host] / 3), shot: s.selections[s.host] % 3, difficulty: s.difficulty, mode: 'multiplayer', players: s.count, stages: [{ id: 0, label: s.difficulty === 4 ? '多人 EX' : '多人六面', score: null, frames: replay.count }], lastStage: s.difficulty === 4 ? 6 : 5 }; },
    async open(name, stage) {
      if (stage !== 0) throw Error('海惠堂录像按原作完整输入流播放');
      clearInterval(networkTimer); spectatorBridge?.stop(); spectatorSaveButton?.remove(); spectatorSaveButton = null; globalThis.__thkkdRuntime.network.close(); input.clear(); input.resetRecording(); input.replaying = true;
      if (name.endsWith('.thkkdmpr')) {
        core._thkkd_stop(); platform.effects.dispose(); platform.stopAllMusic();
        multiplayerPlayback = new MultiplayerPlayback(__thkkdRuntime.simulation); await multiplayerPlayback.open(core.FS.readFile(saveRoot + '/' + path(name))); activeReplay = multiplayerPlayback.record;
      } else {
        multiplayerPlayback = null; activeReplay = await decodeReplay(core.FS.readFile(saveRoot + '/' + path(name))); input.unlimitedUsed = activeReplay.description.slowdown === 100; input.replayMotion = activeReplay.motion;
        core._thkkd_stop(); platform.effects.dispose(); if (core._thkkd_start() < 0) throw Error(nativeError());
        uploadReplayMotion(activeReplay.motion);
        const temporary = 'replay/.thkkd-playback.rpy'; core.FS.writeFile(saveRoot + '/' + temporary, activeReplay.native);
        const nameBytes = new TextEncoder().encode(temporary + '\0'); core.HEAPU8.set(nameBytes, core._thkkd_replay_path());
        try { if (core._thkkd_replay_open() < 0) throw Error(nativeError()); if (core._thkkd_word(0xb4310c) !== 1 || core._thkkd_word(0xb43a08) !== activeReplay.count) throw Error('原生录像输入缓冲加载失败'); } finally { core.FS.unlink(saveRoot + '/' + temporary); }
      }
      first = false; launched = true; replayHasStepped = false; replayPresentationClock.reset(); healthTime = performance.now(); logicFrames = 0; displayFrames = 0; raf = requestAnimationFrame(replayFrame);
    },
    step() {
      input.syncToWasm();
      const result = multiplayerPlayback ? (multiplayerPlayback.step() ? 0 : 1) : core._thkkd_step();
      if (result < 0) throw Error(nativeError());
      logicFrames++; replayHasStepped = true; replayPresentationClock.stepped(performance.now(), multiplayerPlayback ? multiplayerPlayback.state().ended : core._thkkd_word(0xb43110) >= activeReplay.count - 1); platform.seekAudioTick(); return result === 0;
    },
    state() { if (multiplayerPlayback) return { frame: multiplayerPlayback.position, total: multiplayerPlayback.record.count, ended: multiplayerPlayback.state().ended, stage: 0, startStage: 0 }; const frame = core._thkkd_word(0xb43110), total = Math.max(0, (activeReplay?.count || 1) - 1); return { frame: Math.min(frame, total), total, ended: frame >= total, stage: 0, startStage: 0 }; },
    stopLoop() { cancelAnimationFrame(raf); lastTime = null; accumulator = 0; presentationClock.reset(); replayPresentationClock.reset(); },
    async relocate(from, to) { const a = core.FS.readFile(saveRoot + '/' + from), b = core.FS.readFile(saveRoot + '/' + to); if (a.length !== b.length || a.some((value, i) => value !== b[i])) throw Error('目标录像与当前录像内容不一致'); activeReplay.path = to; },
    audioState({ paused, hidden, seeking, ended }) {
      const stopAudio = paused || hidden || ended;
      platform.playbackPaused = stopAudio;
      platform.setSeeking(seeking);
      if (stopAudio && platform.context.state === 'running') void platform.suspend();
      else if (!stopAudio && !seeking && platform.context.state !== 'running') void platform.resume();
      return seeking || stopAudio || platform.context.state === 'running';
    },
    onState(playback) { playbackState = playback; replayPresentationClock.setPlayback(playback); emit('runtime-info', { playback }); },
    onError: fatal,
  });
  return replayBridge;
}

function frame(time) {
  if (!launched || stopping || liveDisconnect) return;
  try {
    display.check();
    if (document.hidden) { lastTime = null; if (!__thkkdRuntime.network.connected) accumulator = 0; raf = requestAnimationFrame(frame); return; }
    const n = __thkkdRuntime.network;
    let stepped = false;
    if (!n.connected || n.localResults) {
      stepped = stepFixed60(time, () => {
        if (n.localResults) platform.effects.begin(localEffectFrame);
        input.syncToWasm();
        const result = core._thkkd_step();
        if (result < 0) throw Error(nativeError());
        if (n.localResults) { platform.effects.end(); platform.effects.confirm(localEffectFrame++); }
        if (result === 1 || n.localResults && core._thkkd_word(0xa8ce58) === 10) { void stop(); return; }
        logicFrames++;
      });
      if (!launched || stopping || liveDisconnect) return;
    }
    if (presentationClock.due(time, options.limitPresentationTo60, stepped)) {
      platform.syncVideos();
      platform.renderer.present(options.limitPresentationTo60 ? 0 : accumulator / (1000 / 60));
      displayFrames++; lastDisplay = time;
      if (!first && (n.connected || platform.presented !== lastPresented)) { first = true; lastPresented = platform.presented; loading.textContent = ''; emit('first-frame', launchSerial === undefined ? {} : { launchSerial }); }
    }
    health(time);
    raf = requestAnimationFrame(frame);
  } catch (error) { fatal(error); }
}

function sampleMultiplayer() {
  if (document.hidden) return 0;
  mpSampleKeys.fill(0);
  input.sample(mpSampleKeys);
  const pad = input.padState(), bindings = input.bindings();
  let held = 0;
  for (const [scan, action, binding] of [[203, 1, 0], [205, 2, 1], [200, 4, 2], [208, 8, 3], [44, 16, 4], [45, 32, 5], [42, 64, 6], [1, 256, 7]])
    if (mpSampleKeys[scan] || (pad & (1 << bindings[binding]))) held |= action;
  if (mpSampleKeys[19]) held |= 512;
  if (input.dialogueAdvance || mpSampleKeys[29]) held |= 128;
  return input.captureMultiplayer(held);
}

function networkTick() {
  if (!launched || stopping || disconnecting || liveDisconnect) return;
  try {
    const n = __thkkdRuntime.network, time = performance.now();
    if (n.localResults) { try { n.pump(); } catch (error) { console.error(error); } networkLast = time; publishNetplay(); return; }
    accumulator += Math.min(250, Math.max(0, time - networkLast)); networkLast = time;
    if (n.spectator) {
      const status = n.spectator.status(), budget = Math.min(15, Math.floor(accumulator / (1000 / 60)));
      if (budget || status.seeking || !status.initialized) {
        accumulator = Math.max(0, accumulator - budget * 1000 / 60);
        const token = runToken;
        void n.spectator.advance(budget).then(() => {
          if (token !== runToken || !launched || stopping) return;
          const current = n.spectator?.status();
          if (spectatorSaveButton && current) {
            spectatorSaveButton.textContent = current.ended && !current.interrupted ? '保存完整录像' : '保存已接收录像';
            if (current.interrupted) spectatorSaveButton.title = '连接已结束，可以继续播放并保存已接收的部分。';
          }
        }).catch(error => {
          if (token !== runToken || !launched || stopping) return;
          void disconnected(error);
        });
      } else n.spectator.pump();
      publishNetplay();
      return;
    }
    n.pump();
    if (n.localResults) { publishNetplay(); return; }
    accumulator = Math.max(0, accumulator - core._thkkd_net_phase_delay());
    const interval = 1000 / 60 * core._thkkd_net_interval();
    let ticks = 0;
    while (accumulator + 1e-7 >= interval && ticks++ < 15) {
      if (!n.advance(sampleMultiplayer)) { accumulator = Math.min(accumulator, interval); break; }
      accumulator -= interval; logicFrames++;
    }
    publishNetplay();
  } catch (error) { if (__thkkdRuntime.network?.localResults) { console.error(error); return; } void disconnected(error); }
}

async function initializeTitle() {
  if (!resourceTask) resourceTask = (async () => {
    let percent = -1;
    emit('transfer', { mode: 'runtime', loaded: 0, total: resourceBuffer.byteLength });
    await platform.load(resourceBuffer, value => {
      const next = Math.floor(value * 100);
      if (next === percent) return;
      percent = next;
      loading.textContent = `正在准备東方海恵堂资源 ${percent}%`;
      emit('transfer', { mode: 'runtime', loaded: Math.round(value * resourceBuffer.byteLength), total: resourceBuffer.byteLength });
    });
    resourceBuffer = null;
    await document.fonts.load('16px "Thkkd Unifont"'); await document.fonts.ready;
  })();
  await resourceTask;
}
async function prepareRoom() {
  if (launched || options.replayViewer) throw Error('房间预览需要未启动的多人标题页');
  if (roomPreview) return { presented: true };
  await initializeTitle();
  const limit60 = options.limitPresentationTo60 !== false;
  platform.renderer.setSmoothing(!limit60);
  core._thkkd_set_high_refresh(limit60 ? 0 : 1);
  if (core._thkkd_word(0xa8ce58) !== 10 && core._thkkd_start() < 0) throw Error(nativeError());
  input.clear(); lastTime = null; accumulator = 1000 / 60; presentationClock.reset();
  if (document.hidden) await platform.suspend();
  else void platform.resume().catch(fatal);
  roomPreview = true;
  raf = requestAnimationFrame(previewFrame);
  const deadline = performance.now() + 60000;
  do {
    if (stopping || errorBox.textContent || performance.now() > deadline) throw Error(errorBox.textContent || '房间标题初始化未完成');
    await new Promise(requestAnimationFrame);
  } while (core._thkkd_word(0xa8ce58) !== 10);
  return { presented: true };
}
async function command(m) {
  if (m.command === 'keyboard-clear' || m.command === 'touch-cancel') { if (core) input.command(m); return {}; }
  if (m.command === 'keyboard' || m.command === 'direct-touch' || m.command === 'touch-controls') { if (core && runtimeInputActive()) input.command(m); return {}; }
  if (stopping && ['configure', 'launch'].includes(m.command)) await stopPromise;
  switch (m.command) {
  case 'configure':
    if (launched) throw Error('游戏已启动');
    if (!['ogg', 'none'].includes(m.music)) throw Error('音乐模式无效');
    options = { limitPresentationTo60: true, touchEnabled: false, ...m.options };
    if (options.touchSensitivity !== undefined && (!Number.isFinite(options.touchSensitivity) || options.touchSensitivity < 100 || options.touchSensitivity > 300)) throw Error('触控灵敏度无效');
    input.configure(options);
    platform.renderer.setSmoothing(!options.limitPresentationTo60);
    core._thkkd_set_high_refresh(options.limitPresentationTo60 ? 0 : 1);
    core._thkkd_set_always_hitbox(options.alwaysHitbox ? 1 : 0);
    platform.music = m.music === 'ogg';
    if (!platform.music) platform.stopAllMusic?.();
    core.eaglerOptions = { ...options };
    configured = true;
    return {};
  case 'resources': if (!Array.isArray(m.resources)) throw Error('资源列表无效'); if (m.resources.length) throw Error('此版本资源由完整 DATA 包提供'); return {};
  case 'launch':
    if (!configured) throw Error('请先配置游戏');
    if (launched) throw Error('游戏已经运行');
    launchSerial = m.launchSerial === undefined ? undefined : (Number(m.launchSerial) || 0);
    ++runToken;
    await initializeTitle();
    cancelAnimationFrame(raf); raf = 0; roomPreview = false; clearInterval(networkTimer); networkTimer = 0;
    spectatorBridge?.stop(); spectatorSaveButton?.remove(); spectatorSaveButton = null; platform?.multiplayerReplay?.invalidate();
    input.clear(); input.resetRecording(); input.replaying = false; input.replayMotion = null;
    presentationClock.reset(); replayPresentationClock.reset(); errorBox.textContent = '';
    liveDisconnect = false; disconnecting = false; netplayState.active = false;
    globalThis.__thkkdPeerTransport = null; globalThis.__eaglerPeerTransport = null;
    globalThis.__eaglerNetplayFailed = false; globalThis.__eaglerNetplayError = ''; globalThis.__eaglerNetplayChannelError = ''; globalThis.__eaglerNetplayLanResimulated = 0;
    if (options.netplayMode === 'lan') {
      core._thkkd_stop(); platform.effects.dispose(); platform.stopAllMusic?.();
      core.eaglerOptions = { ...options };
      await __thkkdRuntime.network.connect({ ...await roomOptions(options), buildId: runtimeBuildId });
    } else {
      platform.effects.dispose(); platform.stopAllMusic?.();
      core.eaglerOptions = { ...options };
      if (core._thkkd_start() < 0) throw Error(nativeError());
    }
    core._thkkd_mp_set_local_results(0);
    core._thkkd_set_always_hitbox(options.alwaysHitbox ? 1 : 0);
    void platform.resume().catch(fatal); launched = true; first = false; lastPresented = platform.presented; lastTime = null; accumulator = 1000 / 60; healthTime = performance.now(); logicFrames = 0; displayFrames = 0;
    if (__thkkdRuntime.network.connected) { networkLast = performance.now(); networkTimer = setInterval(networkTick, 8); }
    publishNetplay();
    if (__thkkdRuntime.network.spectator) {
      input.replaying = true; spectatorBridge.start(); spectatorSaveButton = document.createElement('button'); spectatorSaveButton.textContent = '保存已接收录像';
      spectatorSaveButton.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:10;padding:8px 14px;background:#192936;color:#fff;border:1px solid #7392a8;border-radius:6px';
      spectatorSaveButton.onclick = async () => { const button = spectatorSaveButton; try { button.disabled = true; const name = `replay/spectator-${Date.now()}.thkkdmpr`; await command({ command: 'save-multiplayer-replay', path: name }); button.title = '已保存至多人录像列表'; } catch (error) { button.title = error.message; } finally { button.disabled = false; } };
      document.body.append(spectatorSaveButton);
    }
    raf = requestAnimationFrame(frame); emit('runtime-info', { renderer: 'WebGL2 Instanced / C++ NativeDisplay', architecture: protocol, version: 'thkkd-multiplayer-1' }); return {};
  case 'prepare-room':
    roomOwned = true;
    if (options.netplayMode === 'lan') throw Error('房间预览需要未启动的多人标题页');
    return prepareRoom();
  case 'list': return { files: listFiles() };
  case 'read': return { bytes: Array.from(core.FS.readFile(saveRoot + '/' + path(m.path))) };
  case 'write': { const name = path(m.path); if (!Array.isArray(m.bytes) && !(m.bytes instanceof Uint8Array)) throw Error('文件内容无效'); if (m.bytes.length > 64 * 1024 * 1024 || Array.from(m.bytes).some(n => !Number.isInteger(n) || n < 0 || n > 255)) throw Error('文件内容无效'); const full = saveRoot + '/' + name; core.FS.mkdirTree(full.slice(0, full.lastIndexOf('/'))); core.FS.writeFile(full, Uint8Array.from(m.bytes)); await sync(false); return {}; }
  case 'remove': core.FS.unlink(saveRoot + '/' + path(m.path)); await sync(false); return {};
  case 'sync': await savedQueue; await sync(false); return {};
  case 'save-multiplayer-replay': { const n = __thkkdRuntime.network, recording = n.spectator || n.recording; if (!recording) throw Error('本次对局还没有录像'); const name = path(m.path); if (!name.endsWith('.thkkdmpr')) throw Error('多人录像使用 .thkkdmpr 扩展名'); const ending = m.ending || (n.spectator ? 'stopped' : n.saveEnding()); const result = m.result !== undefined ? m.result : n.spectator ? null : n.saveResult(); const bytes = await recording.encode(ending, result); core.FS.writeFile(saveRoot + '/' + name, bytes); await sync(false); return { path: name, frames: n.spectator ? n.spectator.status().received : recording.inputs.length }; }
  case 'spectator-playback': { const result = await spectatorBridge.command(m); __thkkdRuntime.network.spectator?.audio(); return result; }
  case 'playback': return getReplay().command({ ...m, ...(m.path !== undefined ? { path: path(m.path) } : {}), ...(m.target !== undefined ? { target: path(m.target) } : {}) });
  case 'retry-music': if (launched || roomPreview) await platform.resume(); return {};
  case 'return-room':
    roomOwned = true;
    ++runToken;
    stopping = true; launched = false; roomPreview = false; cancelAnimationFrame(raf); raf = 0; clearInterval(networkTimer); networkTimer = 0;
    try {
      spectatorBridge?.stop(); spectatorSaveButton?.remove(); spectatorSaveButton = null; platform?.multiplayerReplay?.invalidate();
      const n = globalThis.__thkkdRuntime?.network;
      if (m.drain !== false) await n?.drain();
      n?.close();
      globalThis.__thkkdPeerTransport = null; globalThis.__eaglerPeerTransport = null;
      liveDisconnect = false; disconnecting = false; netplayState.active = false;
      globalThis.__eaglerNetplayFailed = false; globalThis.__eaglerNetplayError = ''; globalThis.__eaglerNetplayChannelError = ''; globalThis.__eaglerNetplayLanResimulated = 0;
      publishNetplay();
      replayBridge?.close(); replayBridge = null; activeReplay = null; multiplayerPlayback = null; input.replaying = false; input.replayMotion = null; input.clear(); input.resetRecording();
      core?._thkkd_mp_set_local_results?.(0);
      core?._thkkd_stop(); await savedQueue; await sync(false); platform.effects.dispose(); platform.stopAllMusic?.();
      loading.textContent = '';
      errorBox.textContent = '';
      first = false; lastPresented = platform.presented;
      if (!options.replayViewer) {
        stopping = false;
        await prepareRoom();
      } else {
        await platform.suspend();
      }
      return { presented: !options.replayViewer };
    } finally { stopping = false; }
  case 'network-cancel':
    if (roomOwned && !options.replayViewer) return command({ command: 'return-room', drain: false });
    await stop();
    return {};
  default: throw Error('不支持的 Runtime 命令：' + m.command);
  }
}

globalThis.__eaglerDirectInputBridge = createDirectInputBridge({ ...identity, ready: runtimeInputActive, dispatch: m => runtimeInputActive() && input.command(m) });
async function dispatchCommand(m) {
  try { const result = await command(m); if (m.request !== undefined) emitResponse(m, { ok: true, ...result }); }
  catch (error) { if (m.request !== undefined) emitResponse(m, { ok: false, error: error.message }); else fatal(error); }
}
addEventListener('message', event => {
  const m = event.data;
  if (!validEpoch || event.source !== parent || event.origin !== location.origin || m?.protocol !== protocol || m.game !== game || m.epoch !== epoch || typeof m.command !== 'string') return;
  if (m.command === 'keyboard' || m.command === 'keyboard-clear' || m.command === 'direct-touch' || m.command === 'touch-controls' || m.command === 'touch-cancel') { void dispatchCommand(m); return; }
  queue = queue.then(async () => { await initialized; await dispatchCommand(m); }).catch(fatal);
});
function emitResponse(m, result) { parent.postMessage({ protocol, game, epoch, request: m.request, ...result }, location.origin); }
for (const [name, down] of [['keydown', true], ['keyup', false]]) addEventListener(name, event => {
  if (down && (launched || roomPreview) && (!replayBridge?.active || !playbackState?.paused)) void platform?.resume();
  if (!core || !runtimeInputActive()) return;
  if (input.keyboard.mapNative(event, down)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  if (input.keyboard.mapped()) return;
  if (input.keyboard.event(event, down)) event.preventDefault();
}, { capture: true });
addEventListener('pointerdown', () => { if ((launched || roomPreview) && !document.hidden && (!replayBridge?.active || !playbackState?.paused) && platform?.context.state !== 'running') void platform?.resume(); }, { capture: true });
const clear = () => { input.clear(); lastTime = null; accumulator = 0; presentationClock.reset(); replayPresentationClock.reset(); };
addEventListener('blur', clear);
document.addEventListener('visibilitychange', () => { clear(); if (document.hidden || (!launched && !roomPreview)) { void platform?.suspend(); if (launched) void sync(false); } else if (!platform?.playbackPaused && !liveDisconnect) void platform?.resume(); });
addEventListener('pagehide', () => { clear(); ++runToken; cancelAnimationFrame(raf); raf = 0; clearInterval(networkTimer); networkTimer = 0; globalThis.__thkkdRuntime?.network?.close(); void platform?.suspend(); void sync(false); });
addEventListener('pageshow', () => { if ((launched || roomPreview) && !stopping && !liveDisconnect && !document.hidden) { if (!platform?.playbackPaused) void platform?.resume(); if (!raf) raf = requestAnimationFrame(launched ? (replayBridge?.active ? replayFrame : frame) : previewFrame); } });
canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); clear(); fatal(Error('图形环境已失效，请退出后重新开始。')); });

const initialized = (async () => {
  if (!validEpoch) throw Error('Runtime 会话代次无效');
  const manifest = await fetch('./manifest.json').then(response => { if (!response.ok) throw Error('缺少海恵堂 Runtime 清单'); return response.json(); });
  const directory = new URL('.', location.href).pathname.split('/').filter(Boolean).at(-1) || '';
  runtimeBuildId = /^[a-f0-9]{64}$/i.test(directory) ? directory : String(manifest?.buildId || '');
  if (!runtimeBuildId) throw Error('海恵堂 Runtime 版本身份无效');
  core = await createModule({ print: () => {}, printErr: message => console.error(message) });
  globalThis.Module = core;
  platform = new Platform(canvas, input, emit);
  core.thkkdPlatform = platform;
  platform.bindWasm(core);
  input.bindWasm(core);
  core.eaglerSetAudioLevels = (music, effects) => { platform.bgmGain.gain.value = Math.max(0, Math.min(1, music)); platform.sfxGain.gain.value = Math.max(0, Math.min(1, effects)); };
  platform.effects = new ConfirmedEffects(platform);
  platform.multiplayerReplay = createMultiplayerReplayUi({ core, saveRoot, sync, getRecording: () => __thkkdRuntime?.network?.recording, getTerminal: () => __thkkdRuntime?.network?.terminal });
  platform.onConfirmedFile = (name, bytes) => { const relative = path(name), copy = new Uint8Array(bytes); savedQueue = savedQueue.then(async () => { core.FS.writeFile(saveRoot + '/' + relative, copy); await sync(false); }).catch(fatal); };
  platform.onFileSaved = () => {
    savedQueue = savedQueue.then(() => sync(false)).catch(fatal);
  };
  core.FS.mkdirTree(saveRoot); core.FS.mount(core.IDBFS, {}, saveRoot); await sync(true); core.FS.mkdirTree(saveRoot + '/replay');
  if (parent !== window && typeof parent.__eaglerPrepareManagedRuntimeDataV1 === 'function') resourceBuffer = (await parent.__eaglerPrepareManagedRuntimeDataV1({ game, generation: query.get('gameGeneration'), epoch })).buffer;
  else if (query.get('standalone') === '1') { const response = await fetch(query.get('data') || './thkkd.data'); if (!response.ok) throw Error('DATA 加载失败'); resourceBuffer = await response.arrayBuffer(); }
  else throw Error('请从 eagler-touhou 启动東方海恵堂');
  const simulation = new MultiplayerSimulation(core, platform);
  globalThis.__thkkdRuntime = { core, platform, input, command, stop, simulation, network: new NetworkSession(simulation), status: () => ({ launched, stopping, first, logicFrames, displayFrames }) };
  __thkkdRuntime.network.onComplete = completeMultiplayer;
  publishNetplay();
  spectatorBridge = createSpectatorPlaybackBridge({ active: () => launched && !stopping && !liveDisconnect && !!__thkkdRuntime.network.spectator?.ready, memory: () => core.HEAPU8, state: () => core._thkkd_sv_state(), control: (run, action, frame) => core._thkkd_sv_control(run, action, frame), allocate: size => core._thkkd_alloc(size), deallocate: pointer => core._thkkd_free(pointer), emit });
  emit('ready', query.get('standalone') === '1' ? { saveRoot } : { saveRoot, roomPreview: true, roomReturn: true });
  if (query.get('standalone') === '1') { await command({ command: 'configure', music: 'ogg', options: {} }); await command({ command: 'launch' }); }
})().catch(fatal);
