import {createAdaptivePeerRoute} from './adaptive-peer-route.mjs';
import {createMeshPeerRoute} from './mesh-peer-route.mjs';
import {createPeerRouteHud} from './peer-route-hud.mjs';

export function managedSignalUrl(base, options) {
  const url = new URL(base);
  url.searchParams.set('signal', '1');
  if (!options.netplayPreferTurn && options.netplayAdaptiveTurn !== false &&
      (!options.netplayRouteChoice || options.netplayRouteChoice === 'auto')) {
    url.searchParams.set('rtcMesh', '1');
  }
  return url;
}

export function managedRouteStatus(peers, environment) {
  let hud, closed = false;
  environment.__eaglerNetplayRouteSelection = {};
  const state = {
    playerCount:peers.size + 1,
    routeSwitchStatus() {
      if (closed) return null;
      for (const [peerId, peer] of peers) {
        if (peer.channel.readyState !== 'open') continue;
        const offer = peer.adaptive?.routeSwitchStatus();
        if (offer) return {...offer, peerId};
      }
      return null;
    },
    confirmRouteSwitch() {
      const offer = state.routeSwitchStatus();
      return !!offer && peers.get(offer.peerId).adaptive.confirmOffer();
    },
    refreshRouteSwitch() {
      if (closed) return;
      if (!hud) {
        // The managed room can create its canvas after signaling starts.
        const canvas = environment.document?.querySelector('#canvas, #game canvas') ||
          environment.document?.getElementById('game');
        if (canvas) hud = createPeerRouteHud(canvas, state);
      }
      hud?.refresh();
    },
    closeRouteSwitch() {
      closed = true;
      hud?.close();
    },
  };
  return state;
}

// Keep one PC-98 input sequencer (including its outstanding acknowledgements)
// across path changes. Only its two underlying data channels move.
export function createManagedMesh({peer, localPlayer, InputTransport, servers, signal, environment, status}) {
  const {pc, id:peerId, channel:{label}} = peer;
  const primary = {pc, path:'direct', inputDc:null, controlDc:null};
  const rtc = new InputTransport(label);
  const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true});
  const inputLabel = label + '-fast', controlLabel = label;
  const waiting = [];
  let active, closed = false, opened = false, queued = 0, retry;
  const failed = reason => { if (!closed) rtc.fail(Error(String(reason))); };
  const mesh = createMeshPeerRoute({
    localPlayer, peerId, primary, servers, inputLabel, controlLabel, failed,
    send:data => signal({type:'rtc-mesh', to:peerId, data}),
    onStatus:status.refreshRouteSwitch,
    changed(details) {
      environment.__eaglerNetplayRouteSelection[peerId] = details;
    },
  });
  const adaptive = createAdaptivePeerRoute({
    primary, mesh, localPlayer, peerId, enabled:true, failed,
    alive:() => !closed, running:() => opened, visible:() => true,
    selected(path) {
      active = path;
      mesh.selected(path);
      if (opened || !mesh.ready()) return;
      opened = true;
      control.onopen();
      input.onopen();
    },
    receive(bytes, kind) {
      rtc.guard(() => (kind === 'input' ? input : control).onmessage({data:decoder.decode(bytes)}));
    },
  });
  // During a handoff InputTransport already retries unacknowledged frames.
  // Retain reliable messages only until the route accepts their sequence.
  function flush() {
    retry = undefined;
    while (!closed && waiting.length) {
      if (!adaptive.send(waiting[0], true)) { retry = setTimeout(flush, 20); return; }
      queued -= waiting.shift().byteLength;
    }
  }
  function lane(fast) {
    return {
      label:fast ? inputLabel : controlLabel,
      ordered:!fast, maxRetransmits:fast ? 0 : null, maxPacketLifeTime:null,
      get readyState() { return closed ? 'closed' : opened ? 'open' : 'connecting'; },
      get bufferedAmount() { return (fast ? 0 : queued) + (active?.[fast ? 'inputDc' : 'controlDc']?.bufferedAmount || 0); },
      send(text) {
        const bytes = encoder.encode(text);
        if (fast) { adaptive.send(bytes, false); return; }
        if (!waiting.length && adaptive.send(bytes, true)) return;
        if (queued + bytes.byteLength > 262144) throw Error('同步发送积压');
        waiting.push(bytes);
        queued += bytes.byteLength;
        retry ??= setTimeout(flush, 20);
      },
      close() {
        if (closed) return;
        closed = true;
        clearTimeout(retry);
        waiting.length = queued = 0;
        adaptive.close();
        pc.close();
      },
    };
  }
  const control = lane(false), input = lane(true);
  rtc.bind(control, false);
  rtc.bind(input, true);
  peer.mesh = mesh;
  peer.adaptive = adaptive;
  mesh.bind(adaptive);
  function lost() {
    if (!closed && active === primary && !mesh.recover()) failed('RTC connection lost');
  }
  function attach(dc) {
    const kind = dc.label === inputLabel ? 'input' : dc.label === controlLabel ? 'control' : null;
    if (!kind || primary[kind+'Dc']) { dc.close(); return; }
    primary[kind+'Dc'] = dc;
    dc.binaryType = 'arraybuffer';
    dc.onmessage = event => adaptive.receivePrimary(kind, event.data);
    dc.onclose = dc.onerror = lost;
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') lost();
    else if (pc.connectionState === 'disconnected' && active === primary && !closed) mesh.recover();
  };
  pc.ondatachannel = event => attach(event.channel);
  if (localPlayer < peerId) {
    attach(pc.createDataChannel(controlLabel, {ordered:true}));
    attach(pc.createDataChannel(inputLabel, {ordered:false, maxRetransmits:0}));
  }
  return rtc;
}
