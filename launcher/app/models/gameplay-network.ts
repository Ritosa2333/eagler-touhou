import {appendRttSample, describeNetplayPeerStatus, describeNetplayConnection, selectedRtcPair, selectedRtcPath, type NetplayConnectionView, type NetplayPeerStatus} from '../../src/launcher/runtime-diagnostics-model.mts';
import type {ProductId} from '../../src/contracts/product-catalog.mts';
import {RuntimeSessionSupersededError, type RuntimeService} from '../services/runtime';
import {readRuntimeNetplay, type RuntimeNetplaySnapshot, type RuntimePeerTransport, type RuntimePeerQuality} from './gameplay-network/native-snapshot';
import {formatNetplayDiagnostics, type NetplayDisplayContext} from './gameplay-network/diagnostic-lines';
import {parseSpectatorPlayback} from '../../src/launcher/spectator-playback.mts';

export interface GameplayNetworkContext extends NetplayDisplayContext {
  product: ProductId; spectator: boolean; replayViewer: boolean;
  swarmSelected?: boolean;
}
type GameplayPeerStatus = NetplayPeerStatus & {title?: string; routeLabel?: 'Swarm' | 'NAT4'};
export interface GameplayNetworkSnapshot {
  connection: Readonly<NetplayConnectionView> | null;
  returnToRoom: boolean;
  calibrationEligible: boolean;
  playerStatusVisible: boolean;
  playerStatus: readonly GameplayPeerStatus[];
  diagnostics: Readonly<Record<string, string>>;
}
export interface GameplayNetworkOptions {
  runtime: Pick<RuntimeService, 'getSnapshot' | 'subscribe' | 'getMidiEventContext'> & Partial<Pick<RuntimeService, 'getRoomHud'>>;
  context(): GameplayNetworkContext;
  english(): boolean;
  translate(key: string, params?: Record<string, string | number>): string;
  timers: Pick<Window, 'setTimeout' | 'clearTimeout' | 'setInterval' | 'clearInterval'>;
  now?: () => number;
}
/** Original main gameplay path and telemetry owner. Room signalling probes are
 * deliberately not accepted as evidence that game input channels are ready. */
export function createGameplayNetwork(options: GameplayNetworkOptions) {
  const {runtime, timers} = options, now = options.now ?? (() => performance.now());
  const listeners = new Set<() => void>();
  let disposed = false, epoch = runtime.getSnapshot().epoch, document = runtime.getMidiEventContext()?.document;
  let connectionTransport: RuntimePeerTransport | null = null, connectedOnce = false;
  let qualityTransport: RuntimePeerTransport | null = null, qualitySerial = 0, sampling = false;
  const quality = {peers: new Map<number, RuntimePeerQuality>(), confirmed: null as number | null, confirmedAt: null as number | null};
  let snapshot: Readonly<GameplayNetworkSnapshot> = Object.freeze({connection: null, returnToRoom: false, calibrationEligible: false, playerStatusVisible: false, playerStatus: [], diagnostics: {}});
  const waits = new Set<{timer: number | null; reject(error: Error): void; onRuntime(): void}>();
  function resetQuality(transport: RuntimePeerTransport | null = null) {
    qualitySerial++; qualityTransport = transport; sampling = false;
    quality.peers.clear(); quality.confirmed = quality.confirmedAt = null;
  }
  function read(): RuntimeNetplaySnapshot | null {
    const token = runtime.getMidiEventContext();
    if (!token || token.epoch !== runtime.getSnapshot().epoch) return null;
    const context = options.context();
    return readRuntimeNetplay(token.target, {...context, netplay: {spectator: context.spectator}});
  }
  function measuredNetwork(net: RuntimeNetplaySnapshot | null): RuntimeNetplaySnapshot | null {
    const transport = net?.transport === 'rtc' ? net.peerState : null;
    if (qualityTransport !== transport) resetQuality(transport);
    if (!net || !transport) return net;
    const paths = new Map(net.rtcPaths.map(entry => [Number(entry.peer), entry]));
    for (const [peerId, sample] of quality.peers) {
      if (transport.peers.get(peerId)?.pc !== sample.pc) {quality.peers.delete(peerId); continue;}
      paths.set(peerId, {peer: peerId, path: sample.path, protocol: sample.protocol, family: sample.family});
    }
    const rtcPaths = [...paths.values()], routes = new Set(rtcPaths.map(entry => entry.path));
    return {...net, rtcPaths, path: routes.size > 1 ? 'mixed' : String(rtcPaths[0]?.path || net.path)};
  }
  function playerRows(net: RuntimeNetplaySnapshot, context: GameplayNetworkContext) {
    const count = Math.max(2, Math.min(3, Number(context.playerCount) || 2));
    const local = Math.max(0, Math.min(count - 1, Number(context.player) || 0));
    const paths = new Map(net.rtcPaths.filter(entry => Number.isInteger(Number(entry.peer)) && Number(entry.peer) >= 0 && Number(entry.peer) < count).map(entry => [Number(entry.peer), entry]));
    const rows: GameplayPeerStatus[] = [];
    for (let peerId = 0; peerId < count; peerId++) {
      if (peerId === local) continue;
      const peer = net.peerState?.peers.get(peerId), pcState = String(peer?.pc?.connectionState || peer?.pc?.iceConnectionState || '');
      const ready = peer?.inputOpen === true && peer?.controlOpen === true;
      let connected: boolean | undefined;
      if (net.transport === 'relay') connected = Number(net.peerState?.relay?.readyState) === 1 ? true : undefined;
      else if (ready || pcState === 'connected' || pcState === 'completed') connected = true;
      else if (['disconnected', 'failed', 'closed'].includes(pcState) || net.failed) connected = false;
      const path = paths.get(peerId), route = net.transport === 'relay' ? 'relay' : path?.path || (net.path === 'mixed' ? 'rtc' : net.path), sample = quality.peers.get(peerId);
      const row: GameplayPeerStatus = describeNetplayPeerStatus({player: peerId, route, rttMs: sample?.rttMs, variationMs: sample?.variationMs, connected});
      if (net.transport === 'rtc' && route === 'turn' && context.swarmSelected === true) row.routeLabel = 'Swarm';
      if (net.transport === 'rtc' && route === 'direct' && sample?.nat4 && sample.pc === peer?.pc) row.routeLabel = 'NAT4';
      if (row.rttMs != null) row.title = `${row.label} ${[row.routeLabel ?? row.route, path?.protocol, path?.family].filter(Boolean).join('/')} | RTT ${row.rttMs}ms` + (row.variationMs != null ? ` | variation ${row.variationMs}ms` : '');
      rows.push(row);
    }
    return rows;
  }
  function refresh() {
    if (disposed) return;
    const state = runtime.getSnapshot(), token = runtime.getMidiEventContext();
    if (epoch !== state.epoch || document !== token?.document) {
      epoch = state.epoch; document = token?.document; connectionTransport = null; connectedOnce = false; resetQuality();
    }
    const net = measuredNetwork(read()), context = options.context();
    let connection: NetplayConnectionView | null = null;
    if (net && !context.replayViewer && net.peerState) {
      if (!net.spectator && connectionTransport !== net.peerState) {connectionTransport = net.peerState; connectedOnce = false;}
      connection = describeNetplayConnection({english: options.english(), spectator: net.spectator, failed: net.failed, nativeFailed: net.nativeFailed, error: net.error, transport: net.transport, path: net.path, peerState: net.peerState, playerCount: context.playerCount, localPlayer: context.player, connectedOnce, webSocketOpenState: 1});
      connectedOnce = connection.connectedOnce;
    }
    const visible = !!net && state.launched && !context.replayViewer && !net.spectator && !runtime.getRoomHud?.()?.active;
    snapshot = Object.freeze({connection, calibrationEligible: !!net?.peerState && !context.replayViewer && !net.failed && !net.spectator && !net.peerState.disconnected && !net.peerState.isRecovering?.(), returnToRoom: !!net && (!net.spectator || net.nativeFailed) && !!connection && !connection.hidden && (!!connection.ended || connection.reconnecting), playerStatusVisible: visible,
      playerStatus: visible && net ? playerRows(net, context) : [],
      get diagnostics() {return net ? formatNetplayDiagnostics(net, context, quality, now, options.translate) : {};}});
    for (const listener of listeners) listener();
  }
  async function sampleQuality() {
    if (disposed || !runtime.getSnapshot().launched) return;
    if (runtime.getRoomHud?.()?.active) {
      if (quality.peers.size || sampling) resetQuality();
      return;
    }
    const net = read(), transport = net?.peerState;
    if (net?.transport !== 'rtc' || !transport?.peers) {if (qualityTransport) resetQuality(); return;}
    if (qualityTransport !== transport) resetQuality(transport);
    if (sampling) return;
    sampling = true; const id = qualitySerial, token = runtime.getMidiEventContext();
    const current = () => {
      const latest = read();
      return !disposed && id === qualitySerial && runtime.getSnapshot().epoch === token?.epoch && runtime.getMidiEventContext()?.document === token?.document && latest?.peerState === transport && latest.transport === 'rtc';
    };
    try {
      const seen = new Set<number>();
      for (const [peerId, peer] of transport.peers) {
        const pc = peer?.pc;
        if (!pc || typeof pc.getStats !== 'function') continue;
        seen.add(peerId);
        let stats: RTCStatsReport;
        try {stats = await pc.getStats();}
        catch {if (current()) quality.peers.delete(peerId); continue;}
        if (!current()) return;
        if (transport.peers.get(peerId)?.pc !== pc) {quality.peers.delete(peerId); continue;}
        const pair = selectedRtcPair(stats), route = selectedRtcPath(stats, pair);
        const selectedRemote = pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.()?.remote;
        // The Relay appends "next" to the foundation when predicting a different UDP port.
        const nat4 = route.path === 'direct' && selectedRemote?.type === 'srflx' &&
          selectedRemote.protocol === 'udp' && /^[A-Za-z0-9+/]{1,28}next$/.test(selectedRemote.foundation ?? '');
        const pairId = String(pair?.id || `${pair?.localCandidateId || ''}/${pair?.remoteCandidateId || ''}`);
        const rttMs = typeof pair?.currentRoundTripTime === 'number' ? pair.currentRoundTripTime * 1000 : NaN;
        let sample = quality.peers.get(peerId);
        if (!sample || sample.pc !== pc || sample.pairId !== pairId) {
          sample = {pc, pairId, ...route, nat4, samples: [], rttMs: null, variationMs: null, connectionState: '', iceState: ''}; quality.peers.set(peerId, sample);
        }
        Object.assign(sample, route, {nat4}, appendRttSample(sample.samples, rttMs));
        sample.connectionState = String(pc.connectionState || ''); sample.iceState = String(pc.iceConnectionState || '');
      }
      if (current()) for (const peerId of quality.peers.keys()) if (!seen.has(peerId)) quality.peers.delete(peerId);
    } catch { /* Closing a runtime can invalidate its stats report. */ }
    finally {if (id === qualitySerial) sampling = false;}
  }
  function waitForGameplayPath(context: {isCurrent(): boolean; onFirstFrame?(): void}, timeoutMs = 120_000): Promise<void> {
    const token = runtime.getMidiEventContext();
    let deadline: number | null = null;
    return new Promise((resolve, reject) => {
      const wait = {timer: null as number | null, reject, onRuntime() {
        // When the path was ready first, hand off on presentation without
        // another 250 ms delay. Keep polling transports without runtime events.
        const current = runtime.getSnapshot();
        if (!current.launched || current.error || (current.firstFrame && deadline === null)) {
          if (wait.timer !== null) timers.clearTimeout(wait.timer);
          poll();
        }
      }};
      waits.add(wait);
      const finish = (error?: Error) => {if (wait.timer !== null) timers.clearTimeout(wait.timer); waits.delete(wait); if (error) reject(error); else resolve();};
      const poll = () => {
        if (disposed || !context.isCurrent() || !runtime.getSnapshot().launched || !token || runtime.getSnapshot().epoch !== token.epoch || runtime.getMidiEventContext()?.document !== token.document) {finish(new RuntimeSessionSupersededError()); return;}
        const current = runtime.getSnapshot(), state = options.context();
        // A path seen before the first frame can close again. Re-read it
        // after presentation and give it its full, separate timeout.
        const awaitingFrame = current.roomInputPending && !current.firstFrame;
        if (current.roomInputPending && current.error) {finish(new Error(current.error)); return;}
        if (!awaitingFrame && deadline === null) {
          deadline = now() + timeoutMs;
          context.onFirstFrame?.();
        }
        if (deadline !== null && now() >= deadline) {finish(new Error(options.translate('room.gameplayPathTimeout'))); return;}
        if (current.game === 'th128' && current.runtimeVariant === 'multiplayer' && state.product === 'th128mp') {
          // The managed owner has no legacy Module/peer globals. Only its
          // authenticated and serial-checked, native first-frame receipt can
          // prove a usable route; runtime-info/socket open are insufficient.
          if (current.phase === 'error') {finish(new Error(current.error || options.translate('room.unavailable'))); return;}
          const path = current.th128RoomPath;
          if (current.firstFrame && (state.spectator ? path === 'spectator-relay' : path === 'rtc' || path === 'relay')) {finish(); return;}
          wait.timer = timers.setTimeout(poll, 250); return;
        }
        const net = read();
        if (net?.failed) {finish(new Error(net.error || options.translate('room.unavailable'))); return;}
        // An open spectator socket alone does not mean there's a world on
        // screen. TH14 and TH075 also present while catching up to live input.
        const restoreReady = !net?.spectator || current.game === 'th09' ||
          (() => {
            const playback = parseSpectatorPlayback(current.runtimeInfo?.spectatorPlayback);
            if (!playback) return false;
            if (!playback.seeking) return true;
            // TH14 uses a fixed catch-up target until its first reconstruction
            // finishes, even if it is already presenting restored frames.
            return (current.game === 'th14' || current.game === 'th075') &&
              current.firstFrame && playback.position > 0;
          })();
        if (!awaitingFrame && restoreReady && net?.peerState && describeNetplayConnection({spectator: net.spectator, failed: net.failed, nativeFailed: net.nativeFailed, error: net.error, transport: net.transport, path: net.path, peerState: net.peerState, playerCount: state.playerCount, localPlayer: state.player, webSocketOpenState: 1}).hidden) {finish(); return;}
        wait.timer = timers.setTimeout(poll, 250);
      }; poll();
    });
  }
  const unsubscribe = runtime.subscribe(() => {
    refresh();
    for (const wait of waits) wait.onRuntime();
  });
  const displayTimer = timers.setInterval(() => {if (runtime.getSnapshot().launched) refresh();}, 250);
  const qualityTimer = timers.setInterval(() => {void sampleQuality();}, 1000);
  refresh();
  return {
    getSnapshot: () => snapshot, subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    refresh, readNativeSnapshot: read, sampleQuality, waitForGameplayPath,
    dispose() {disposed = true; resetQuality(); unsubscribe(); timers.clearInterval(displayTimer); timers.clearInterval(qualityTimer); for (const wait of waits) {if (wait.timer !== null) timers.clearTimeout(wait.timer); wait.reject(new RuntimeSessionSupersededError());} waits.clear(); listeners.clear();},
  };
}
