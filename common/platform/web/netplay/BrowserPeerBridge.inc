// Emscripten bindings. Update generated sections with common/tools/sync-adaptive-peer-route.mjs.
#if defined(__wasi__) && defined(EAGLER_WASI_BROWSER_PEER) && !defined(__EMSCRIPTEN__)
// WASI reactors use the same JS bindings as the Emscripten host. Declare
// the imports here, and let the assembly script emit the matching JS bodies.
#define EM_JS(result,name,params,...) \
    __attribute__((import_module("browser_peer"),import_name(#name))) result name params
#endif

EM_JS(int, eagler_peer_connect, (const char *relayUrlPtr, const char *tagPtr, int localPlayer, int playerCount, int stageSpectatorHistory), {
    // The existing five-argument Wasm import uses bit 0 for stage history.
    const hostRouteControl = !!(stageSpectatorHistory & 2);
    const waitOnInputLoss = !!(stageSpectatorHistory & 4);
    stageSpectatorHistory &= 1;
    const decode = ptr => {
        const end = HEAPU8.indexOf(0, ptr);
        return new TextDecoder().decode(HEAPU8.slice(ptr, end >= 0 ? end : HEAPU8.length));
    };
    const relayUrl = decode(relayUrlPtr);
    const tag = decode(tagPtr);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(tag)) return 0;
    const legacyGlobal = `__${tag}PeerTransport`;
    try {
        if (globalThis.__eaglerPeerTransport?.close) globalThis.__eaglerPeerTransport.close();
        const relay = new URL(relayUrl, location.href);
        relay.searchParams.set('player', String(localPlayer));
        relay.searchParams.set('players', String(playerCount));
        const signalUrl = new URL(relay.href);
        signalUrl.searchParams.set('signal', '1');
        const requestedRoute = Module.eaglerOptions?.netplayRouteChoice;
        const choosesRoute = playerCount === 2 && ['auto','direct','swarm','turn'].includes(requestedRoute);
        if (choosesRoute) signalUrl.searchParams.set('rtcRoute',requestedRoute);
        const preferTurn = !choosesRoute && Module.eaglerOptions?.netplayPreferTurn === true;
        if (playerCount === 2 && typeof RTCPeerConnection === 'function' &&
            !preferTurn && Module.eaglerOptions?.netplayAdaptiveTurn !== false) {
            signalUrl.searchParams.set('rtcStartup', '1');
            signalUrl.searchParams.set('rtcKeepPrimary', '1');
            if (!choosesRoute || requestedRoute === 'auto') signalUrl.searchParams.set('rtcTurnOnDemand', '1');
        }

        // BEGIN generated adaptive-peer-route
        // Shared game transport policy. Embedded into BrowserPeerTransport by
        // tools/sync-adaptive-peer-route.mjs; no runtime module download is required.
        // Design references and the wire contract live in docs/design/netplay-protocol.md.
        function createAdaptivePeerRoute(options) {
            const prefix = 'etr1:';
            const now = options.now || (() => globalThis.performance?.now?.() ?? Date.now());
            const later = options.later || setTimeout, cancel = options.cancel || clearTimeout;
            const controller = options.localPlayer < options.peerId;
            const primary = options.primary;
            const pendingControl = new Map(), receivedControl = new Map();
            let active = primary, backup = null, previous = null, previousUntil = 0;
            let planned = null, retained = null, standbySerial = 0, lastSlowReport = -Infinity;
            let started = false, closed = false, supported = false;
            let helloChannel = null, receivedHello = false;
            let peerSwitching = true;
            let directRetry = false, pairedQuality = false, verificationTicket = 0;
            let timer = null, lastTick = 0, quietUntil = 0, retryAt = 0, generation = 0;
            let sequence = 0, receivedSequence = 0, pendingBytes = 0, receivedBytes = 0;
            let replayQueue = [];
            let epoch = 0, proposal = null, verification = null, switchedAt = -Infinity;
            let recoveryUntil = 0, recoveryProbe = 0, lastNeed = -Infinity, verifyAfter = 0;
            let ackPending = false;
            let manualSwitch = false, offered = null;
            let startup = false, startupPrimaryUntil = 0;
            const StartupSamples = 6, StartupInterval = 50, StartupTimeout = 1000;
            const PrimaryStandbyConnectMs = 12000, WarmStandbyStallMs = 1250;
            const policy = Object.freeze({
                windowMs: 6000, probeTimeoutMs: 1000, primaryIntervalMs: 250,
                standbyIntervalMs: 10000, verificationIntervalMs: 50,
                verificationMs: 4000, minimumSamples: 12, cooldownMs: 60000,
                maxControlMessages: 256, maxControlBytes: 1024 * 1024,
                ...options.policy,
            });
            const initialize = path => {
                path.samples = [];
                path.probeSequence = 0;
                path.lastProbe = -Infinity;
                path.lastSuccessfulProbe = 0;
                path.lastRoundTripAt = -Infinity;
                path.lastTrafficAt = -Infinity;
                path.baseline = Infinity;
                return path;
            };
            initialize(primary);
            const open = dc => dc?.readyState === 'open';
            const awaitingHello = path => options.enabled && !receivedHello && path === active &&
                helloChannel && helloChannel === path.controlDc;
            const ready = path => !!path && open(path.controlDc) && open(path.inputDc) && !path.closed;
            const alive = () => !closed && options.alive();
            const eligible = () => alive() && options.running() && options.visible();
            const paths = () => [primary, backup, planned, retained].filter(Boolean);
            const pathName = path => path === primary ? 'primary' : path.path;
            const wireGeneration = path => path.surveySerial || generation;
            const measuring = () => planned?.measuring && !planned.reported && !planned.closed;
            const otherPath = () => [planned, backup, retained, primary].find(path =>
                path !== active && ready(path) && !path.measuring);
            const switching = () => options.allowSwitching !== false && peerSwitching;
            const surveyEnabled = () => options.surveyEnabled?.() === true && options.enabled && switching();
            const onDemandTurn = () => options.onDemandTurn?.() === true;
            const activeRoute = () => active.surveySerial ? active.path :
                active.path === 'direct' ? 'direct' : options.initialRelayRoute?.() || 'turn';
            const offerRoute = path => {
                const route = path === active ? activeRoute() : path === primary ?
                    (path.path === 'direct' ? 'direct' : options.initialRelayRoute?.() || 'turn') :
                    path === backup && path.path === 'turn' ? options.initialRelayRoute?.() || 'turn' : path.path;
                return route?.startsWith('swarm') ? 'Swarm' : route === 'direct' ? '直连' : 'TURN';
            };
            const offerReady = () => !!offered && offered.path !== active && ready(offered.path) && eligible() &&
                now() - offered.at <= 10000 && now() - offered.path.lastRoundTripAt <= 3000;
            const activeStalled = time => !ready(active) ||
                time - Math.max(switchedAt, quietUntil, active.lastRoundTripAt, active.lastTrafficAt) >= WarmStandbyStallMs;
            const diagnostic = reason => options.changed?.({
                selected: pathName(active), generation, epoch, reason,
                verifying: !!verification, standbyReady: ready(backup),
            });
            function sendMessage(path, message) {
                if (!alive() || !open(path?.controlDc) || path.controlDc.bufferedAmount > 32768) return false;
                try { path.controlDc.send(prefix + JSON.stringify(message)); return true; }
                catch { return false; }
            }
            function sendEverywhere(message) {
                let sent = false;
                for (const path of paths()) sent = sendMessage(path, message) || sent;
                return sent;
            }
            function envelope(payload, id) {
                const packet = new Uint8Array(payload.byteLength + 8);
                packet.set([69, 84, 82, 49]);
                new DataView(packet.buffer).setUint32(4, id, true);
                packet.set(payload, 8);
                return packet;
            }
            function replay(path) {
                if (!ready(path)) return;
                while (replayQueue.length) {
                    if (path.controlDc.bufferedAmount > 32768) break;
                    const id = replayQueue[0], packet = pendingControl.get(id);
                    if (!packet) { replayQueue.shift(); continue; }
                    try { path.controlDc.send(packet); replayQueue.shift(); } catch { break; }
                }
            }
            function stats(path, time, since = time - policy.windowMs, count = 128) {
                const samples = path.samples.filter(s => s.at >= since && time - s.at >= policy.probeTimeoutMs).slice(-count);
                const rtts = samples.filter(s => s.rtt != null).map(s => s.rtt).sort((a, b) => a - b);
                const loss = samples.length ? (samples.length - rtts.length) / samples.length : 1;
                const p95 = rtts.length ? rtts[Math.ceil(rtts.length * .95) - 1] : Infinity;
                return {count: samples.length, received: rtts.length, lost: samples.length - rtts.length,
                    loss, p95, score: p95 + loss * 1000};
            }
            function qualityReport(quality) {
                return {count: quality.count, received: quality.received, p95: quality.received ? Math.ceil(quality.p95) : null};
            }
            function surveyQuality(quality) {
                return {sent: quality.count, received: quality.received, p95: quality.received ? Math.ceil(quality.p95) : null};
            }
            function readQuality(value) {
                if (!value || !Number.isInteger(value.count) || value.count < 0 || value.count > 128 ||
                    !Number.isInteger(value.received) || value.received < 0 || value.received > value.count) return null;
                const {count, received, p95} = value;
                if (received ? !Number.isInteger(p95) || p95 < 0 || p95 > 10000 : p95 !== null) return null;
                return {count, received, p95: p95 ?? Infinity, loss: count ? (count - received) / count : 1};
            }
            function pairedScore(local, remote) {
                const loss = Math.max(local.loss, remote.loss);
                const p95 = Math.max(local.p95, remote.p95);
                return {loss, p95, received: Math.min(local.received, remote.received), score: p95 + loss * 1000};
            }
            function discardBackup() {
                const path = backup;
                if (!path || active === path || proposal?.path === path) return;
                sendMessage(primary, {kind: 'retire', generation: path.generation});
                closePath(path);
                backup = null;
                retryAt = now() + policy.cooldownMs;
                if (verification?.target === path) verification = null;
                diagnostic('standby-unavailable');
            }
            function closePath(path) {
                path.closed = true;
                path.pc.onicecandidate = path.pc.onconnectionstatechange = path.pc.ondatachannel = null;
                for (const dc of [path.inputDc, path.controlDc]) {
                    if (dc) dc.onopen = dc.onmessage = dc.onclose = dc.onerror = null;
                }
                try { path.pc.close(); } catch {}
                if (previous === path) previous = null;
                if (verification?.target === path) verification = null;
                if (offered?.path === path) offered = null;
            }
            function backupServers(route) {
                const protocol = route === 'direct' ? /^stuns?:/i : /^turns?:/i;
                return options.iceServers().flatMap(server => {
                    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url => protocol.test(String(url)));
                    return urls.length ? [{...server, urls}] : [];
                });
            }
            async function ensureBackup() {
                if (startup || onDemandTurn() || !controller || !started || !supported || !switching() || !alive() || backup || planned || now() < retryAt) return;
                const route = primary.path === 'direct' ? 'turn' : primary.path === 'turn' && directRetry ? 'direct' : null;
                if (!route) return;
                const servers = backupServers(route);
                if (route === 'turn' && !servers.length) return;
                const path = makeBackup(++generation, route, servers);
                try {
                    await path.pc.setLocalDescription(await path.pc.createOffer());
                    if (!alive() || backup !== path) return;
                    sendDescription(path);
                } catch { if (backup === path) discardBackup(); }
            }
            function sendDescription(path) {
                sendStandbySignal(path, {description: path.pc.localDescription});
                path.descriptionSent = true;
                for (const candidate of path.localCandidates.splice(0))
                    sendStandbySignal(path, {candidate});
            }
            function sendStandbySignal(path, payload) {
                if (path.surveySerial) {
                    options.surveySignal?.({type: 'rtc-standby-signal', serial: path.surveySerial, ...payload});
                } else {
                    sendMessage(primary, {kind: payload.description ? 'description' : 'candidate', generation: path.generation, ...payload,
                        ...(payload.description && path.path === 'direct' && {route: 'direct'})});
                }
            }
            function makeBackup(id, route, iceServers, phase) {
                const pc = new (options.PeerConnection || RTCPeerConnection)({iceServers, iceTransportPolicy: route === 'direct' ? 'all' : 'relay'});
                const path = initialize({pc, generation: id, inputDc: null, controlDc: null,
                    pendingCandidates: [], localCandidates: [], createdAt: now(), path: route});
                if (phase) {
                    path.surveySerial = id;
                    path.measuring = phase === 'measure';
                    planned = path;
                } else backup = path;
                pc.onicecandidate = event => {
                    if (!event.candidate || path.closed || !alive()) return;
                    const candidate = event.candidate.toJSON ? event.candidate.toJSON() : event.candidate;
                    if (path.descriptionSent) sendStandbySignal(path, {candidate});
                    else if (path.localCandidates.length < 64) path.localCandidates.push(candidate);
                };
                const attach = dc => {
                    if (path.closed || !alive()) { dc.close(); return; }
                    const kind = dc.label === options.tag + '-route-control' ? 'control' :
                        dc.label === options.tag + '-route-input' ? 'input' : null;
                    if (!kind) { dc.close(); return; }
                    path[kind + 'Dc'] = dc;
                    dc.binaryType = 'arraybuffer';
                    dc.onmessage = event => receive(path, kind, event.data);
                    dc.onopen = () => { if (path.closed || !alive()) return; path.lastProbe = -Infinity; diagnostic('standby-open'); };
                    dc.onclose = dc.onerror = () => {
                        if (!alive() || path.closed) return;
                        pathUnavailable(path);
                    };
                };
                pc.onconnectionstatechange = () => {
                    if (pc.connectionState === 'failed' && !path.closed && alive()) pathUnavailable(path);
                };
                if (controller) {
                    attach(pc.createDataChannel(options.tag + '-route-control', {ordered: true}));
                    attach(pc.createDataChannel(options.tag + '-route-input', {ordered: false, maxRetransmits: 0}));
                } else pc.ondatachannel = event => attach(event.channel);
                return path;
            }
            function pathUnavailable(path) {
                if (startup && path === planned) {
                    if (!path.reported)
                        path.reported = options.surveySignal?.({type:'rtc-startup-quality', serial:path.surveySerial, quality:null});
                    return;
                }
                if (active === path) {
                    if (!recover()) options.failed('RTC active standby connection unavailable');
                } else if (path === backup) discardBackup();
                else if (path === planned && !path.reported) {
                    if (path.measuring) options.surveySignal?.({type: 'rtc-route-report', serial: path.surveySerial, quality: null});
                    path.reported = true;
                }
            }
            async function relayStandby(message) {
                if (!started || (!startup && !surveyEnabled()) || !alive()) return;
                const {serial, phase, route, iceServers} = message;
                if (!Number.isSafeInteger(serial) || serial <= 0 || serial > 0xffffffff) return;
                if (message.type === 'rtc-standby-signal') {
                    if (planned?.surveySerial === serial) await applyStandbySignal(planned, message);
                    return;
                }
                if (serial <= standbySerial || !['idle', 'measure', 'select'].includes(phase)) return;
                if (phase !== 'idle' && (!/^(direct|turn|swarm-[0-9]+)$/.test(route) || !Array.isArray(iceServers))) return;
                if (planned && proposal?.path === planned) return;
                standbySerial = serial;
                if (planned === active) {
                    if (retained) closePath(retained);
                    retained = planned;
                } else if (planned) closePath(planned);
                planned = null;
                if (phase === 'idle') return;
                try {
                    const path = makeBackup(serial, route, iceServers, phase);
                    if (controller) {
                        await path.pc.setLocalDescription(await path.pc.createOffer());
                        if (alive() && !path.closed) sendDescription(path);
                    }
                } catch {
                    if (phase === 'measure')
                        options.surveySignal?.({type: startup ? 'rtc-startup-quality' : 'rtc-route-report', serial, quality: null});
                }
            }
            async function applyStandbySignal(path, message) {
                if (path.closed) return;
                if (message.description) {
                    if (message.description.type !== (controller ? 'answer' : 'offer')) return;
                    await path.pc.setRemoteDescription(message.description);
                    if (!alive() || path.closed) return;
                    for (const candidate of path.pendingCandidates.splice(0)) await path.pc.addIceCandidate(candidate);
                    if (!controller) {
                        await path.pc.setLocalDescription(await path.pc.createAnswer());
                        if (alive() && !path.closed) sendDescription(path);
                    }
                } else if (message.candidate) {
                    if (path.pc.remoteDescription) await path.pc.addIceCandidate(message.candidate);
                    else if (path.pendingCandidates.length < 64) path.pendingCandidates.push(message.candidate);
                }
            }
            let negotiation = Promise.resolve();
            async function receiveNegotiation(message) {
                const id = message.generation;
                if (!supported || !options.enabled || !Number.isSafeInteger(id) || id < 1 || id > 1000000 || !alive()) return;
                if (message.kind === 'description') {
                    const description = message.description;
                    if (!description || typeof description.sdp !== 'string' || description.sdp.length > 16384 ||
                        description.type !== (controller ? 'answer' : 'offer')) return;
                    const route = message.route === 'direct' && directRetry ? 'direct' : message.route == null ? 'turn' : null;
                    if (!route) return;
                    if (!controller && id > generation && !backup) {
                        const servers = backupServers(route);
                        if (route === 'turn' && !servers.length) return;
                        generation = id;
                        makeBackup(id, route, servers);
                    }
                    const path = backup;
                    if (!path || path.generation !== id || path.path !== route || path.closed) return;
                    await path.pc.setRemoteDescription(description);
                    if (!alive() || backup !== path) return;
                    for (const candidate of path.pendingCandidates.splice(0)) await path.pc.addIceCandidate(candidate);
                    if (!controller) {
                        await path.pc.setLocalDescription(await path.pc.createAnswer());
                        if (alive() && backup === path) sendDescription(path);
                    }
                } else {
                    const path = backup, candidate = message.candidate;
                    if (!path || path.generation !== id || !candidate || typeof candidate.candidate !== 'string' ||
                        candidate.candidate.length > 2048) return;
                    if (path.pc.remoteDescription) await path.pc.addIceCandidate(candidate);
                    else if (path.pendingCandidates.length < 64) path.pendingCandidates.push(candidate);
                }
            }
            function select(path, id) {
                if (!ready(path) || id < epoch) return false;
                if (active !== path) {
                    previous = active;
                    previousUntil = now() + 5000;
                    active = path;
                    switchedAt = now();
                    options.selected(path);
                }
                epoch = id;
                offered = null;
                recoveryUntil = 0;
                replayQueue = [...pendingControl.keys()];
                replay(path);
                diagnostic('selected');
                return true;
            }
            function beginHandoff(path, offerTicket) {
                if (proposal || path === active || !ready(path)) return false;
                if (onDemandTurn() && manualSwitch && !offerTicket && !activeStalled(now())) return false;
                const id = epoch + 1;
                if (!sendMessage(path, {kind:'switch', path:pathName(path), epoch:id, generation:wireGeneration(path),
                    ...(offerTicket && {offerTicket})})) return false;
                proposal = {id, path, at:now()};
                offered = null;
                return true;
            }
            function confirmOffer() {
                if (!offerReady() || proposal || offered.confirmed) return false;
                if (controller) return beginHandoff(offered.path, offered.ticket);
                if (!sendMessage(offered.path, {kind:'route-confirm', ticket:offered.ticket, epoch, generation:wireGeneration(offered.path)})) return false;
                offered.confirmed = true;
                return true;
            }
            function verify(force = false, target = otherPath()) {
                if (!supported || !switching() || !eligible()) return;
                if (offerReady()) {
                    if (force && controller) beginHandoff(offered.path);
                    return;
                }
                if (!ready(target)) return;
                const startupStandby = target === primary && startupPrimaryUntil && !epoch;
                if (!force && (now() < verifyAfter || (!startupStandby && !target.surveySerial && now() - switchedAt < policy.cooldownMs))) return;
                if (!verification) {
                    const ticket = pairedQuality && controller ? ++verificationTicket : 0;
                    verification = {since: now(), force, ticket, target};
                    if (target.surveySerial && ticket) sendMessage(target, {kind: 'verify', ticket, serial: target.surveySerial});
                    else sendEverywhere({kind: 'verify', ...(ticket && {ticket})});
                    diagnostic('verifying');
                } else if (force) verification.force = true;
            }
            function recover() {
                if (!started || !supported || !switching() || !eligible()) return false;
                let surveying = surveyEnabled() && ((planned && planned !== active) || options.surveyPending?.());
                if (!ready(otherPath()) && !surveying) {
                    if (!onDemandTurn() || !surveyEnabled() || !pairedQuality) return false;
                    if (!recoveryUntil && !options.surveySignal?.({type:'rtc-route-unavailable', route:activeRoute()})) return false;
                    surveying = true;
                }
                if (!recoveryUntil) {
                    recoveryUntil = now() + (surveying ? 16000 : 7000);
                    recoveryProbe = active.probeSequence;
                }
                verify(true);
                if (!controller && now() - lastNeed >= 1000) {
                    lastNeed = now(); sendEverywhere({kind: 'need'});
                }
                return true;
            }
            function finishRecovery(path) {
                // A fresh input round trip and acknowledgement of all queued controls
                // prove progress. An open DataChannel or a pre-failure pong does not.
                // Preserve accepted epochs until the reliable handoff completes.
                if (!recoveryUntil || path !== active || !ready(path) || proposal ||
                    pendingControl.size || path.lastSuccessfulProbe <= recoveryProbe ||
                    now() - path.lastRoundTripAt > policy.probeTimeoutMs) return;
                recoveryUntil = 0;
                if (verification) verification.force = false;
                diagnostic('recovered');
            }
            function receive(path, kind, data) {
                if (!alive() || path.closed) return true;
                if (typeof data === 'string') {
                    if (!data.startsWith(prefix) || data.length > 24576) return true;
                    let m; try { m = JSON.parse(data.slice(prefix.length)); } catch { return true; }
                    if (!m || typeof m !== 'object' || Array.isArray(m)) return true;
                    if (startup && kind === 'input' && Number.isSafeInteger(m.id) && m.id > 0) {
                        if (m.kind === 'startup-ping') {
                            try { path.inputDc.send(prefix + JSON.stringify({kind:'startup-pong', id:m.id})); } catch {}
                            return true;
                        }
                        if (m.kind === 'startup-pong') {
                            const sample = path.startupSamples?.[m.id - 1], elapsed = sample && now() - sample.at;
                            if (sample && sample.rtt == null && elapsed <= StartupTimeout) sample.rtt = elapsed;
                            return true;
                        }
                    }
                    if (m.kind === 'hello' && (path === primary || path === active || startup && path === planned) && kind === 'control') {
                        supported = m.enabled === true && options.enabled;
                        peerSwitching = m.switching !== false;
                        directRetry = supported && m.directRetry === true && options.directRetry !== false;
                        pairedQuality = supported && m.pairedQuality === true && options.pairedQuality !== false;
                        manualSwitch = pairedQuality && options.manualSwitch === true && m.manualSwitch === true;
                        // Our first hello can precede the peer's open event. On its first
                        // hello, confirm once on that same ordered channel, before sending
                        // enveloped controls. A confirmation cannot start a reply loop.
                        const confirm = supported && awaitingHello(path);
                        receivedHello = true;
                        hello(confirm);
                        ensureBackup().catch(() => {});
                    } else if (supported && switching() && !onDemandTurn() && ['description', 'candidate'].includes(m.kind) && path === primary && kind === 'control') {
                        negotiation = negotiation.then(() => receiveNegotiation(m)).catch(() => discardBackup());
                    } else if (supported && m.kind === 'ping' && kind === 'input' && Number.isSafeInteger(m.id) && m.id > 0) {
                        if (!eligible()) { if (!path.measuring) sendMessage(path, {kind: 'pause'}); return true; }
                        try { path.inputDc.send(prefix + JSON.stringify({kind: 'pong', id: m.id})); } catch {}
                    } else if (supported && m.kind === 'pong' && kind === 'input') {
                        const sample = path.samples.find(s => s.id === m.id);
                        const receivedAt = now();
                        if (sample && sample.rtt == null && receivedAt - sample.at <= policy.probeTimeoutMs) {
                            sample.rtt = Math.max(0, receivedAt - sample.at);
                            path.baseline = Math.min(path.baseline, sample.rtt);
                            path.lastSuccessfulProbe = Math.max(path.lastSuccessfulProbe, sample.id);
                            path.lastRoundTripAt = receivedAt;
                            finishRecovery(path);
                        }
                    } else if (supported && kind === 'control' && !path.measuring) {
                        if (m.kind === 'pause') suspend();
                        else if (m.kind === 'retire' && path === primary && backup?.generation === m.generation && active !== backup) discardBackup();
                        else if (m.kind === 'verify' && switching() && eligible()) {
                            if (!pairedQuality && now() >= verifyAfter) verification ||= {since: now(), force: false, target: otherPath()};
                            else if (pairedQuality && controller && m.ticket == null) verify();
                            else if (pairedQuality && !controller && Number.isInteger(m.ticket) && m.ticket > verificationTicket &&
                                m.ticket <= 0xffffffff) {
                                const target = m.serial == null ? otherPath() : path;
                                if (!target || (m.serial != null && (path !== planned || path.surveySerial !== m.serial))) return true;
                                verificationTicket = m.ticket;
                                verification = {since: now(), force: !!recoveryUntil, ticket: m.ticket, target};
                            }
                        }
                        else if (m.kind === 'quality' && pairedQuality && controller && verification?.ticket && verification.ticket === m.ticket &&
                            path === verification.target && m.generation === wireGeneration(path) && m.epoch === epoch) {
                            const present = readQuality(m.present), candidate = readQuality(m.candidate);
                            if (present && candidate?.count >= policy.minimumSamples) verification.remote = {present, candidate};
                        }
                        else if (m.kind === 'route-offer' && manualSwitch && !controller && path !== active && ready(path) &&
                            m.ticket === verificationTicket && m.epoch === epoch && m.generation === wireGeneration(path) &&
                            Number.isInteger(m.toMs) && m.toMs >= 0 && m.toMs <= 10000 &&
                            (m.fromMs === null || Number.isInteger(m.fromMs) && m.fromMs >= 0 && m.fromMs <= 10000)) {
                            offered = {path, ticket:m.ticket, fromMs:m.fromMs, toMs:m.toMs, at:now()};
                            verification = null;
                        } else if (m.kind === 'route-confirm' && manualSwitch && controller && offerReady() && path === offered.path &&
                            m.ticket === offered.ticket && m.epoch === epoch && m.generation === wireGeneration(path)) beginHandoff(path, offered.ticket);
                        else if (m.kind === 'need' && controller) verify(true);
                        else if (m.kind === 'ack' && Number.isSafeInteger(m.sequence) && m.sequence >= 0 && m.sequence <= sequence) {
                            for (const [id, packet] of pendingControl) {
                                if (id <= m.sequence) { pendingBytes -= packet.byteLength; pendingControl.delete(id); }
                            }
                            finishRecovery(path);
                        } else if (m.kind === 'switch' && switching() && !controller && Number.isSafeInteger(m.epoch) && m.epoch === epoch + 1 &&
                            m.generation === wireGeneration(path) && m.path === pathName(path)) {
                            if (!ready(path) || !eligible() || (proposal && proposal.path !== path)) return true;
                            if (m.offerTicket !== undefined && (!offerReady() || offered.path !== path || m.offerTicket !== offered.ticket)) return true;
                            proposal = {id: m.epoch, path, at: now()};
                            offered = null;
                            sendMessage(path, {kind: 'accept', epoch: m.epoch, generation: wireGeneration(path)});
                        } else if (m.kind === 'accept' && controller && proposal && m.epoch === proposal.id &&
                            m.generation === wireGeneration(path) && path === proposal.path && ready(path)) {
                            // Commit travels on the new reliable channel before any
                            // replayed controls. Receiver ordering spans both paths.
                            if (sendMessage(path, {kind: 'commit', epoch: proposal.id, generation: wireGeneration(path)})) {
                                select(path, proposal.id);
                                proposal.committed = true; proposal.lastSent = now(); verification = null;
                            }
                        } else if (m.kind === 'commit' && !controller && proposal && m.epoch === proposal.id &&
                            m.generation === wireGeneration(path) && path === proposal.path) {
                            select(path, proposal.id);
                            sendMessage(path, {kind: 'committed', epoch: proposal.id, generation: wireGeneration(path)});
                            proposal = null; verification = null;
                        } else if (m.kind === 'commit' && !controller && m.epoch === epoch && m.generation === wireGeneration(path) && path === active) {
                            sendMessage(path, {kind: 'committed', epoch, generation: wireGeneration(path)});
                        } else if (m.kind === 'committed' && controller && proposal?.committed &&
                            m.epoch === proposal.id && m.generation === wireGeneration(path) && path === proposal.path) {
                            proposal = null;
                        }
                    }
                    return true;
                }
                if (path.measuring) return true;
                if (data?.byteLength) path.lastTrafficAt = now();
                // A single-hello peer may already have heard us even if we missed
                // its hello. Decode its ordered replies only on the channel where
                // we advertised support. Do not infer switching capability from data.
                if (kind === 'control' && (supported || awaitingHello(path))) {
                    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) :
                        ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
                    if (bytes?.length >= 8 && bytes[0] === 69 && bytes[1] === 84 && bytes[2] === 82 && bytes[3] === 49) {
                        const id = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
                        if (!id || id > receivedSequence + policy.maxControlMessages || bytes.length > policy.maxControlBytes) return true;
                        if (id > receivedSequence && !receivedControl.has(id)) {
                            if (receivedBytes + bytes.length > policy.maxControlBytes) { options.failed('RTC route control receive limit exceeded'); return true; }
                            receivedControl.set(id, bytes.slice(8)); receivedBytes += bytes.length;
                            while (receivedControl.has(receivedSequence + 1)) {
                                const payload = receivedControl.get(++receivedSequence);
                                receivedControl.delete(receivedSequence); receivedBytes -= payload.length + 8;
                                options.receive(payload);
                            }
                        }
                        ackPending = !sendMessage(path, {kind: 'ack', sequence: receivedSequence});
                        return true;
                    }
                }
                if (path !== active && !(path === previous && now() <= previousUntil)) return true;
                // Existing game input/repair packets retain their native frame/session
                // identity. The native SessionChannel already owns their deduplication.
                options.receive(data);
                return true;
            }
            function suspend() {
                offered = null;
                quietUntil = now() + 2000;
                if (recoveryUntil) {
                    // Hidden pages and scheduler gaps cannot spend the active recovery
                    // budget. Require new probes after the existing settling window.
                    recoveryUntil = quietUntil + 7000;
                    recoveryProbe = active.probeSequence;
                }
                verification = null;
                // An accepted/committed epoch is a promise, not a quality sample.
                // Keep it across browser suspension so a delayed commit cannot leave
                // the two endpoints permanently selecting different paths.
                if (proposal && controller && !proposal.committed) proposal = null;
                else if (proposal) proposal.at = now();
                for (const path of paths()) path.samples.length = 0;
            }
            function hello(confirm = false) {
                if (!open(active.controlDc) || (helloChannel && !confirm)) return;
                if (sendMessage(active, {kind: 'hello', enabled: !!options.enabled, switching: options.allowSwitching !== false,
                    directRetry: options.directRetry !== false, pairedQuality: options.pairedQuality !== false,
                    ...(options.manualSwitch && {manualSwitch:true})})) helloChannel = active.controlDc;
            }
            function probeStartup(path, time) {
                if (!ready(path) || path.reported) return;
                const samples = path.startupSamples ||= [];
                if (samples.length < StartupSamples && (!samples.length || time - samples.at(-1).at >= StartupInterval)) {
                    samples.push({at:time});
                    try { path.inputDc.send(prefix + JSON.stringify({kind:'startup-ping', id:samples.length})); } catch {}
                }
                if (samples.length !== StartupSamples || samples.some(sample => sample.rtt == null && time - sample.at < StartupTimeout)) return;
                const rtts = samples.flatMap(sample => sample.rtt == null ? [] : [sample.rtt]);
                const quality = {sent:StartupSamples, received:rtts.length, p95:rtts.length ? Math.ceil(Math.max(...rtts)) : null};
                path.reported = true;
                Promise.resolve(path === primary ? options.detectDirect?.(path.pc) : false).then(direct => {
                    if (startup && alive() && !path.closed)
                        options.surveySignal?.({type:'rtc-startup-quality', serial:path.surveySerial ?? 0, direct:direct === true, quality});
                });
            }
            function tick() {
                timer = null;
                if (!alive() || !started) return;
                const time = now();
                if (startup) {
                    for (const path of paths()) probeStartup(path, time);
                    timer = later(tick, StartupInterval);
                    return;
                }
                if (time - lastTick > 750 || !eligible()) {
                    if (verification || time - lastTick > 750) sendEverywhere({kind: 'pause'});
                    suspend();
                }
                lastTick = time;
                if (startupPrimaryUntil && active !== primary && !ready(primary) && time >= startupPrimaryUntil) {
                    closePath(primary);
                    startupPrimaryUntil = 0;
                }
                if (startupPrimaryUntil && ready(primary) && !primary.pathChecking && !primary.path) {
                    primary.pathChecking = true;
                    Promise.resolve(options.detectDirect?.(primary.pc)).then(direct => {
                        primary.path = direct ? 'direct' : 'turn';
                    }).catch(() => {}).finally(() => {primary.pathChecking = false;});
                }
                if (ackPending && (supported || awaitingHello(active)) && time >= quietUntil && eligible())
                    ackPending = !sendMessage(active, {kind: 'ack', sequence: receivedSequence});
                if (supported && time >= quietUntil && eligible()) {
                    if (offered && !offerReady()) offered = null;
                    if (onDemandTurn() && previous && !proposal && time > previousUntil &&
                        !(previous === primary && startupPrimaryUntil && !epoch)) {
                        const retired = previous;
                        closePath(retired);
                        if (retired === planned) planned = null;
                        if (retired === retained) retained = null;
                        if (retired === primary) startupPrimaryUntil = 0;
                    }
                    replay(active);
                    ensureBackup().catch(() => {});
                    if (backup && !ready(backup) && time - backup.createdAt > 15000) discardBackup();
                    if (planned && planned !== active && proposal?.path !== planned && time - planned.createdAt > 15000) {
                        closePath(planned); planned = null;
                    }
                    for (const path of paths()) {
                        if (!ready(path) || path.measuring && path.reported) continue;
                        const interval = path.measuring || verification ? policy.verificationIntervalMs :
                            path === active || path === offered?.path || (path === primary && startupPrimaryUntil && !epoch)
                                ? policy.primaryIntervalMs : policy.standbyIntervalMs;
                        path.samples = path.samples.filter(s => time - s.at <= policy.windowMs).slice(-128);
                        if (time - path.lastProbe < interval) continue;
                        const id = ++path.probeSequence;
                        if (path.inputDc.bufferedAmount <= 4096) {
                            try { path.inputDc.send(prefix + JSON.stringify({kind: 'ping', id})); } catch {}
                        }
                        path.samples.push({id, at: time, rtt: null});
                        path.lastProbe = time;
                    }
                    const current = stats(active, time);
                    if (offered && !offered.confirmed && current.count >= policy.minimumSamples &&
                        current.score <= offered.toMs * 1.1 + 5) offered = null;
                    // A recently tested spare can cover silence before the ICE watchdog runs.
                    if (!proposal && offerReady() && time - offered.path.lastRoundTripAt <= policy.probeTimeoutMs && activeStalled(time))
                        recover();
                    const route = activeRoute();
                    const initialSurvey = standbySerial === 0 && options.initialSwarmSurvey?.() === true && route !== 'direct';
                    if (surveyEnabled() && pairedQuality && current.count >= policy.minimumSamples &&
                        (!offered || recoveryUntil) && (current.p95 > 150 || current.loss > .05 || initialSurvey) && time - lastSlowReport >= 5000) {
                        options.surveySignal?.({type: 'rtc-route-slow', route, quality: surveyQuality(stats(active, time, time - policy.windowMs, 40))});
                        lastSlowReport = time;
                    }
                    if (measuring() && ready(planned)) {
                        const result = stats(planned, time, planned.createdAt, 40);
                        if (result.count >= policy.minimumSamples)
                            planned.reported = options.surveySignal?.({type: 'rtc-route-report', serial: planned.surveySerial, quality: surveyQuality(result)});
                    }
                    const selectPlanned = controller && planned && !planned.measuring && planned !== active && ready(planned);
                    if (selectPlanned && !verification && !proposal) verify(!!recoveryUntil, planned);
                    if (controller && startupPrimaryUntil && !epoch && !primary.compared && !verification && !proposal &&
                        current.count >= policy.minimumSamples && ready(primary))
                        verify(false, primary);
                    if (controller && !planned?.measuring && !verification && !proposal && current.count >= policy.minimumSamples &&
                        ((active === primary && backup?.path === 'direct' && !backup.compared && ready(backup)) ||
                         (current.lost >= 3 && current.loss >= .1) ||
                         current.p95 > Math.max(120, active.baseline * 1.6 + 30))) verify();
                    if (!controller && !planned?.measuring && !verification && !proposal && current.count >= policy.minimumSamples && current.lost >= 3 && current.loss >= .1)
                        verify();
                    if (verification && time - verification.since >= policy.probeTimeoutMs + 600) {
                        const next = verification.target ?? otherPath();
                        if (ready(next) && !proposal) {
                            const localCandidate = stats(next, time, verification.since);
                            const present = stats(active, time, verification.since);
                            if (!controller && pairedQuality && verification.ticket && !verification.reported &&
                                localCandidate.count >= policy.minimumSamples && (!ready(active) || present.count >= policy.minimumSamples)) {
                                verification.reported = sendMessage(next, {kind: 'quality', ticket: verification.ticket, epoch, generation: wireGeneration(next),
                                    present: qualityReport(present), candidate: qualityReport(localCandidate)});
                            } else if (controller && localCandidate.count >= policy.minimumSamples && (!pairedQuality || verification.remote)) {
                                next.compared = true;
                                const candidate = pairedQuality ? pairedScore(localCandidate, verification.remote.candidate) : localCandidate;
                                const current = pairedQuality ? pairedScore(present, verification.remote.present) : present;
                                if (candidate.received >= policy.minimumSamples && candidate.loss <= .05 &&
                                    (verification.force && !ready(active) || candidate.score * 1.1 + 5 < current.score)) {
                                    const automatic = verification.force && (!onDemandTurn() || activeStalled(time));
                                    if (!manualSwitch || automatic) beginHandoff(next);
                                    else {
                                        const fromMs = Number.isFinite(current.p95) ? Math.ceil(current.p95) : null;
                                        const toMs = Math.ceil(candidate.p95), ticket = verification.ticket;
                                        if (sendMessage(next, {kind:'route-offer', ticket, epoch, generation:wireGeneration(next), fromMs, toMs})) {
                                            offered = {path:next, ticket, fromMs, toMs, at:time};
                                            verification = null;
                                        }
                                    }
                                }
                            }
                        }
                        if (verification && time - verification.since > policy.verificationMs) { verification = null; verifyAfter = time + 10000; }
                    }
                    if (proposal?.committed) {
                        if (time - proposal.at > 7000) options.failed('RTC route commit confirmation exhausted');
                        else if (time - proposal.lastSent >= 250) {
                            sendMessage(proposal.path, {kind: 'commit', epoch: proposal.id, generation: wireGeneration(proposal.path)});
                            proposal.lastSent = time;
                        }
                    } else if (controller && proposal && time - proposal.at > 3000) { proposal = null; verification = null; verifyAfter = time + 10000; }
                    if (recoveryUntil && time > recoveryUntil) { recoveryUntil = 0; options.failed('RTC route recovery exhausted'); }
                }
                options.onRouteStatus?.();
                timer = later(tick, verification || measuring() ? policy.verificationIntervalMs : policy.primaryIntervalMs);
            }
            return {
                beginStartup() {
                    startup = true;
                    // The relay starts every survey with serial 1. A later run may reuse
                    // this peer, so the previous run's dedupe marker must not swallow it.
                    standbySerial = 0;
                    if (!started) {
                        started = true;
                        lastTick = now();
                        timer = later(tick, 0);
                    }
                },
                selectStartup(serial, keepPrimary = false) {
                    if (!startup) return false;
                    const path = serial === 0 ? primary : planned?.surveySerial === serial && planned;
                    if (!path || !select(path, 0)) return false;
                    startup = false;
                    lastTick = now();
                    if (path === primary && planned) {
                        closePath(planned);
                        planned = null;
                    } else if (path !== primary) {
                        path.measuring = false;
                        helloChannel = null;
                        if (keepPrimary) startupPrimaryUntil = now() + PrimaryStandbyConnectMs;
                        else closePath(primary);
                    }
                    hello();
                    return true;
                },
                start() {
                    if (started || closed) return;
                    started = true; lastTick = now(); hello();
                    timer = later(tick, policy.primaryIntervalMs);
                    ensureBackup().catch(() => {});
                },
                opened(kind) { if (kind === 'control') hello(); },
                receivePrimary(kind, data) { return receive(primary, kind, data); },
                relayStandby,
                routeSwitchStatus() {
                    if (!manualSwitch) return null;
                    if (proposal || offered?.confirmed && offerReady()) return {switching:true};
                    return offerReady() ? {from:offerRoute(active), to:offerRoute(offered.path),
                        fromMs:offered.fromMs, toMs:offered.toMs, switching:false} : null;
                },
                confirmOffer,
                activeRelayMode() {
                    const route = activeRoute();
                    return route === 'direct' ? null : route === 'turn' ? 'turn' : 'swarm';
                },
                activeProbeLossPermille() {
                    if (!supported || startup || !eligible() || !ready(active)) return null;
                    const time = now();
                    const quality = stats(active, time, Math.max(switchedAt, time - policy.windowMs));
                    return quality.count ? Math.round(quality.loss * 1000) : null;
                },
                canSend(control, size = 0) {
                    return open(control ? active.controlDc : active.inputDc) && (!control ||
                        (!replayQueue.length && active.controlDc.bufferedAmount <= 32768)) && (!control || !supported ||
                        (pendingControl.size < policy.maxControlMessages && pendingBytes + size + 8 <= policy.maxControlBytes));
                },
                send(payload, control) {
                    if (!alive() || !this.canSend(control, payload.byteLength)) return false;
                    const dc = control ? active.controlDc : active.inputDc;
                    if (control && supported) {
                        if (sequence >= 0xffffffff) { options.failed('RTC route control sequence exhausted'); return false; }
                        const id = ++sequence, packet = envelope(payload, id);
                        pendingControl.set(id, packet); pendingBytes += packet.byteLength;
                        try { dc.send(packet); } catch {
                            // Accepted reliable data owns this sequence even when the
                            // browser temporarily refuses the send. Retry it before
                            // admitting another control; a standby may not exist yet.
                            replayQueue.push(id);
                            if (!manualSwitch) recover();
                        }
                        return true;
                    }
                    try { dc.send(payload); return true; } catch { return false; }
                },
                recover,
                recovering: () => recoveryUntil > 0,
                snapshot: () => ({selected: pathName(active), epoch, generation, supported,
                    pendingControl: pendingControl.size, pendingBytes, receivedBytes, standbyReady: ready(backup),
                    primary: stats(primary, now()), turn: backup ? stats(backup, now()) : null}),
                close() {
                    if (closed) return;
                    closed = true;
                    if (timer != null) cancel(timer);
                    for (const path of paths()) if (path !== primary) closePath(path);
                    pendingControl.clear(); receivedControl.clear();
                    replayQueue.length = 0;
                    pendingBytes = receivedBytes = 0;
                    primary.samples.length = 0;
                },
            };
        }
        // END generated adaptive-peer-route
        // BEGIN generated route-switch-hud
        function createRouteSwitchHud(canvas, transport) {
            const document = globalThis.document;
            if (!document?.body) return null;
            if (!canvas) canvas = document.querySelector('canvas');
            if (!canvas) return null;
            let element;
            function remove() {
                element?.remove();
                element = null;
            }
            function refresh() {
                const status = transport.routeSwitchStatus();
                if (!status || transport.closed || !canvas.isConnected || document.hidden) return remove();
                const language = document.documentElement.lang;
                const words = /^ja/i.test(language) ? ['切替','切替中…'] :
                    /^en/i.test(language) ? ['Switch','Switching…'] : ['切换','正在切换…'];
                if (!element) {
                    const row = document.createElement('div');
                    const button = document.createElement('button');
                    const label = document.createElement('span');
                    row.style.cssText = 'position:fixed;z-index:10;display:flex;align-items:center;gap:7px;color:#f2f5f0;font:12px/1.3 system-ui;text-shadow:0 1px 2px #000;white-space:nowrap;pointer-events:none';
                    button.type = 'button';
                    button.style.cssText = 'pointer-events:auto;padding:2px 6px;background:#171514;color:inherit;font:inherit';
                    button.textContent = words[0];
                    button.addEventListener('mousedown', event => event.preventDefault());
                    button.addEventListener('click', () => {
                        transport.confirmRouteSwitch();
                        refresh();
                    });
                    label.setAttribute('role','status');
                    row.append(button,label);
                    document.body.append(row);
                    element = row;
                }
                const bounds = canvas.getBoundingClientRect();
                const row = element;
                row.style.right = Math.max(12, innerWidth - bounds.right + 12) + 'px';
                row.style.bottom = Math.max(30, innerHeight - bounds.bottom + 30) + 'px';
                row.firstElementChild.hidden = status.switching;
                const label = status.switching ? words[1] :
                    status.from + ' ' + (status.fromMs ?? '--') + ' ms \u2192 ' + status.to + ' ' + status.toMs + ' ms';
                if (row.lastElementChild.textContent !== label) row.lastElementChild.textContent = label;
            }
            return {refresh, remove};
        }
        // END generated route-switch-hud
        // BEGIN generated peer-channels
        function createPeerChannels({createAdaptivePeerRoute, hostRouteControl, Module}) {
            return {
                retirePeers() {
                    const retired = [...this.peers.values()];
                    this.peers.clear();
                    for (const peer of retired) {
                        this.clearPeerRecovery(peer);
                        if (peer.observationPoll != null) clearTimeout(peer.observationPoll);
                        peer.observationPoll = null;
                        // The adaptive route owns its standbys, even when one is selected.
                        peer.adaptive?.close();
                        const primary = peer.primary || peer;
                        for (const dc of [primary.inputDc, primary.controlDc]) {
                            if (!dc) continue;
                            dc.onmessage = dc.onopen = dc.onclose = dc.onerror = null;
                            try { dc.close(); } catch {}
                        }
                        const pc = primary.pc;
                        if (!pc) continue;
                        pc.onicecandidate = pc.ondatachannel = null;
                        pc.onconnectionstatechange = pc.oniceconnectionstatechange = null;
                        try { pc.close(); } catch {}
                    }
                },
                recordChannelEvent(peerId, dc, kind, event, error) {
                    const peer = this.peers.get(peerId), pc = peer?.pc;
                    const text = value => typeof value === 'string' ? value.slice(0, 512) : null;
                    const number = value => Number.isFinite(value) ? value : null;
                    this.channelEvents.push({time: new Date().toISOString(), peer: peerId, kind, event,
                        frame: number(globalThis.__eaglerNetplayLanFrame),
                        channel: {label: text(dc.label), readyState: text(dc.readyState), bufferedAmount: number(dc.bufferedAmount)},
                        connection: {connectionState: text(pc?.connectionState), iceConnectionState: text(pc?.iceConnectionState),
                            signalingState: text(pc?.signalingState), sctpState: text(pc?.sctp?.state)},
                        error: error ? {name: text(error.name), message: text(error.message), errorDetail: text(error.errorDetail),
                            sctpCauseCode: number(error.sctpCauseCode), receivedAlert: number(error.receivedAlert), sentAlert: number(error.sentAlert)} : null});
                    if (this.channelEvents.length > 8) this.channelEvents.shift();
                },
                setupChannel(peerId, dc, kind) {
                    const peer = this.peers.get(peerId);
                    if (!peer || (kind !== 'control' && kind !== 'input')) return;
                    const primary = peer.primary;
                    if (!primary || peer.pc === primary.pc) peer[kind + 'Dc'] = dc;
                    if (primary) primary[kind + 'Dc'] = dc;
                    dc.binaryType = 'arraybuffer';
                    // Events queued by a retired channel/peer cannot update its
                    // replacement. Primary messages may still arrive during the
                    // adaptive handoff's grace window; that route owns admission.
                    const current = () => !this.closed && !this.disconnected && this.peers.get(peerId) === peer &&
                        (primary ? primary[kind + 'Dc'] === dc : peer[kind + 'Dc'] === dc);
                    const activePrimary = () => current() && (!primary || peer.pc === primary.pc);
                    // Route release is broadcast to every endpoint, so one peer
                    // can process `route=rtc` a task earlier than another and send
                    // its first HELLO/input immediately. Keep RTC packets that
                    // arrive while our local route is still undecided, exactly as
                    // the WebSocket fallback path does. If the room ultimately
                    // selects relay, no conforming peer can have sent RTC gameplay
                    // traffic; if it selects RTC, the queued packet is already in
                    // order for DrainPackets().
                    dc.onmessage = event => {
                        if (!current()) return;
                        if (peer.adaptive) { peer.adaptive.receivePrimary(kind, event.data); return; }
                        this.receivePeerData(peer, event.data);
                    };
                    dc.onopen = () => {
                        if (!activePrimary()) return;
                        if (kind === 'control') peer.controlOpen = true;
                        else peer.inputOpen = true;
                        peer.adaptive?.opened(kind);
                        this.maybeReportRtcReady();
                    };
                    dc.onclose = () => {
                        if (!activePrimary()) return;
                        this.recordChannelEvent(peerId, dc, kind, 'close');
                        if (kind === 'control') peer.controlOpen = false;
                        else peer.inputOpen = false;
                        this.handleChannelUnavailable(peer, `RTC peer P${peerId + 1} ${kind} channel closed`);
                    };
                    dc.onerror = event => {
                        if (!activePrimary()) return;
                        this.recordChannelEvent(peerId, dc, kind, 'error', event?.error);
                        this.handleChannelUnavailable(peer, `RTC peer P${peerId + 1} ${kind} channel error`);
                    };
                },
                receivePeerData(peer, data) {
                    peer.lastReceivedAt = Date.now();
                    if ((peer.restartInFlight && peer.lastReceivedAt > peer.restartObservedAt) ||
                        (!peer.restartInFlight && (peer.recoveryPending || peer.recoveryTimer))) {
                        this.clearPeerRecovery(peer);
                        peer.restartAttempts = 0;
                    }
                    if (!this.route || this.route === 'rtc') this.receiveBinary(data, peer.id);
                },
                maybeReportRtcReady() {
                    if (this.rtcReadySent || this.peers.size !== this.playerCount - 1) return;
                    if (![...this.peers.values()].every(peer => peer.inputOpen && peer.controlOpen)) return;
                    this.rtcReadySent = true;
                    this.sendSignal({type: 'rtc-ready', rtcReplace: this.playerCount === 2,
                        ...(this.playerCount === 2 && this.waitOnInputLoss && {rtcWait:true}),
                        ...(this.canSurveySwarm() && {rtcRouteSurvey: true})});
                },
                canSurveySwarm() {
                    return this.adaptiveSwarm && this.playerCount === 2 && this.iceTransportPolicy !== 'relay' &&
                        Module.eaglerOptions?.netplayAdaptiveTurn !== false;
                },
                routeSwitchStatus() {
                    return this.route === 'rtc' && !this.failed && !this.disconnected &&
                        this.peers.get(1 - this.localPlayer)?.adaptive?.routeSwitchStatus() || null;
                },
                confirmRouteSwitch() {
                    return this.route === 'rtc' && !this.failed && !this.disconnected &&
                        this.peers.get(1 - this.localPlayer)?.adaptive?.confirmOffer() === true;
                },
                sendSurveySignal(payload) {
                    if ((this.route !== 'rtc' && !this.rtcStartupActive) || this.rtcReplacing || this.signal?.readyState !== WebSocket.OPEN) return false;
                    try { this.signal.send(JSON.stringify({...payload, generation: this.rtcGeneration})); return true; }
                    catch { return false; }
                },
                async peerProgressSnapshot(peer) {
                    let traffic = null;
                    try {
                        const stats = await peer.pc.getStats();
                        let selected = null;
                        for (const report of stats.values()) {
                            if (report.type === 'transport' && report.selectedCandidatePairId) {
                                selected = stats.get(report.selectedCandidatePairId);
                                if (selected) break;
                            }
                        }
                        for (const report of stats.values()) {
                            if (!selected && report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded') selected = report;
                        }
                        if (selected) {
                            const report = selected;
                            const received = Number(report.bytesReceived);
                            // Outbound bytes can keep increasing while the peer is
                            // unreachable, so only inbound traffic proves progress.
                            if (Number.isFinite(received)) traffic = received;
                        }
                    } catch {}
                    const confirmed = Number(globalThis.__eaglerNetplayLanConfirmed);
                    return { traffic, confirmed: Number.isFinite(confirmed) ? confirmed : null };
                },
                peerProgressed(before, after) {
                    return (before.traffic != null && after.traffic != null && after.traffic > before.traffic) ||
                        (before.confirmed != null && after.confirmed != null && after.confirmed > before.confirmed);
                },
                clearPeerRecovery(peer) {
                    if (peer.recoveryTimer) clearTimeout(peer.recoveryTimer);
                    if (peer.restartWatchdog) clearTimeout(peer.restartWatchdog);
                    peer.recoveryTimer = null;
                    peer.restartWatchdog = null;
                    peer.restartInFlight = false;
                    peer.recoveryPending = false;
                },
                async schedulePeerRecovery(peerId, immediate = false, silentStall = false) {
                    const peer = this.peers.get(peerId);
                    if (!peer || this.closed || this.disconnected || this.relayReleased || this.route !== 'rtc' || this.rtcReplacing ||
                        this.gameplayStopped || this.rtcReplaceRequested || peer.recoveryTimer || peer.restartInFlight) return;
                    const failed = peer.pc.connectionState === 'failed' || peer.pc.iceConnectionState === 'failed';
                    const disconnected = peer.pc.connectionState === 'disconnected' || peer.pc.iceConnectionState === 'disconnected';
                    const inputStalled = () => {
                        if (!peer.lastInputSentAt || performance.now() < this.inputStallResumeAt ||
                            Date.now() - peer.lastReceivedAt < 3000) return false;
                        const buffered = Number(peer.inputDc?.bufferedAmount || 0) + Number(peer.controlDc?.bufferedAmount || 0);
                        if (buffered >= 32768) return true;
                        // A background tab can stop sampling input with both channels
                        // still open. Leave that wait to the game. A backed-up lane,
                        // actual ICE loss and negotiated route replacement still probe.
                        if (this.waitOnInputLoss && !this.rtcReplaceCapable && peer.pc.connectionState === 'connected' &&
                            ['connected','completed'].includes(peer.pc.iceConnectionState) &&
                            peer.inputDc?.readyState === 'open' && peer.controlDc?.readyState === 'open') return false;
                        return globalThis.__eaglerNetplayLanActive === true;
                    };
                    const stalled = silentStall && inputStalled();
                    if (!failed && !disconnected && !stalled) return;
                    if (peer.adaptive?.recover()) return;
                    peer.recoveryPending = true;
                    if (failed || immediate) {
                        this.requestPeerIceRestart(peerId);
                        return;
                    }
                    const pc = peer.pc;
                    const current = () => !this.closed && !this.disconnected && this.route === 'rtc' &&
                        this.peers.get(peerId) === peer && peer.pc === pc && peer.recoveryPending;
                    const receivedAt = peer.lastReceivedAt;
                    const before = silentStall ? null : await this.peerProgressSnapshot(peer);
                    if (!current()) return;
                    peer.recoveryTimer = setTimeout(async () => {
                        if (!current()) return;
                        peer.recoveryTimer = null;
                        const stillDisconnected = peer.pc.connectionState === 'disconnected' || peer.pc.iceConnectionState === 'disconnected';
                        const nowFailed = peer.pc.connectionState === 'failed' || peer.pc.iceConnectionState === 'failed';
                        const stillStalled = stalled && inputStalled();
                        if (!stillDisconnected && !nowFailed && !stillStalled) {this.clearPeerRecovery(peer);return;}
                        const after = silentStall ? null : await this.peerProgressSnapshot(peer);
                        if (!current()) return;
                        const progressed = silentStall ? peer.lastReceivedAt > receivedAt :
                            this.peerProgressed(before, after);
                        if (!nowFailed && progressed) {
                            this.schedulePeerRecovery(peerId, false, silentStall).catch(() => {});
                            return;
                        }
                        this.requestPeerIceRestart(peerId);
                    }, stalled && this.rtcReplaceCapable ? 1000 : 2500);
                },
                requestPeerIceRestart(peerId) {
                    const peer = this.peers.get(peerId);
                    if (!peer || this.closed || this.disconnected || this.route !== 'rtc' || peer.restartInFlight) return;
                    if (peer.adaptive?.recover()) return;
                    if (this.rtcReplaceCapable) {this.requestRtcReplacement();return;}
                    if (peer.primary && peer.pc !== peer.primary.pc) {
                        this.fail(`RTC peer P${peerId + 1} standby path unavailable`);
                        return;
                    }
                    if (this.localPlayer < peerId) {
                        this.restartPeerIce(peerId).catch(error => {
                            peer.restartInFlight = false;
                            this.fail(`RTC peer P${peerId + 1} ICE restart error: ${error}`);
                        });
                    } else {
                        if(peer.restartAttempts>=2){this.fail(`RTC peer P${peerId + 1} ICE restart exhausted`);return;}
                        peer.restartAttempts+=1;
                        peer.restartInFlight = true;
                        peer.restartObservedAt = peer.lastReceivedAt;
                        this.sendSignal({ type: 'ice-restart-request', to: peerId });
                        peer.restartWatchdog = setTimeout(() => {
                            peer.restartWatchdog = null;
                            peer.restartInFlight = false;
                            this.schedulePeerRecovery(peerId, true, true).catch(() => {});
                        }, 7000);
                    }
                },
                async restartPeerIce(peerId) {
                    const peer = this.peers.get(peerId);
                    if (!peer || this.closed || this.disconnected || this.route !== 'rtc' || peer.restartInFlight) return;
                    if (peer.primary && peer.pc !== peer.primary.pc) return;
                    if (peer.restartAttempts >= 2) {
                        this.fail(`RTC peer P${peerId + 1} ICE restart exhausted`);
                        return;
                    }
                    peer.restartInFlight = true;
                    peer.restartObservedAt = peer.lastReceivedAt;
                    peer.restartAttempts += 1;
                    this.openSignal();
                    const pc = peer.pc;
                    const current = () => !this.closed && !this.disconnected && !this.relayReleased &&
                        this.peers.get(peerId) === peer && peer.pc === pc && pc.signalingState !== 'closed';
                    try {
                        if (typeof pc.restartIce === 'function') pc.restartIce();
                        const offer = await pc.createOffer({ iceRestart: true });
                        if (!current()) return;
                        await pc.setLocalDescription(offer);
                        if (!current()) return;
                        this.sendSignal({ type: 'signal', to: peerId, description: pc.localDescription });
                    } catch (error) {
                        if (current()) throw error;
                        return;
                    }
                    peer.restartWatchdog = setTimeout(() => {
                        peer.restartWatchdog = null;
                        peer.restartInFlight = false;
                        const healthy = peer.pc.connectionState === 'connected' || peer.pc.iceConnectionState === 'connected' || peer.pc.iceConnectionState === 'completed';
                        if (healthy && peer.lastReceivedAt > peer.restartObservedAt) return;
                        this.schedulePeerRecovery(peerId, true, true).catch(() => {});
                    }, 7000);
                },
                handlePeerConnectionState(peerId) {
                    const peer = this.peers.get(peerId);
                    if (!peer || this.closed) return;
                    const healthy = peer.pc.connectionState === 'connected' || peer.pc.iceConnectionState === 'connected' || peer.pc.iceConnectionState === 'completed';
                    if (healthy) {
                        // ICE state alone cannot clear a recovery attempt: the
                        // data channels must receive a packet on the new path.
                        if (peer.restartInFlight && peer.lastReceivedAt <= peer.restartObservedAt) return;
                        this.clearPeerRecovery(peer);
                        peer.restartAttempts = 0;
                        this.pendingSignals = this.pendingSignals.filter(message => {
                            try {
                                const payload = JSON.parse(message);
                                return payload.type !== 'ice-restart-request' || Number(payload.to) !== peerId;
                            } catch { return true; }
                        });
                        if (this.route === 'rtc') this.updateRtcPath().catch(() => {});
                        return;
                    }
                    if (this.rtcReplacing && this.rtcWaitGranted &&
                        (peer.pc.connectionState === 'failed' || peer.pc.iceConnectionState === 'failed')) {
                        this.replacementFailed();
                        return;
                    }
                    if (!this.route && (peer.pc.connectionState === 'failed' || peer.pc.iceConnectionState === 'failed')) {
                        this.sendSignal({ type: 'rtc-failed' });
                        return;
                    }
                    this.schedulePeerRecovery(peerId).catch(() => {});
                },
                async selectedCandidateSummary(pc, quality = false) {
                    const stats = await pc.getStats();
                    let pair = null;
                    for (const report of stats.values()) {
                        if (report.type === 'transport' && report.selectedCandidatePairId)
                            pair = stats.get(report.selectedCandidatePairId);
                    }
                    if (!pair) {
                        for (const report of stats.values()) {
                            if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
                                pair = report;
                                break;
                            }
                        }
                    }
                    if (!pair) return null;
                    const local = stats.get(pair.localCandidateId);
                    const remote = stats.get(pair.remoteCandidateId);
                    const turn = local?.candidateType === 'relay' || remote?.candidateType === 'relay';
                    const address = String(local?.address || local?.ip || remote?.address || remote?.ip || String());
                    const ipv4Parts = address.split('.');
                    const family = address.includes(':') ? 'IPv6' :
                        ipv4Parts.length === 4 && ipv4Parts.every(part => part.length && Number.isInteger(Number(part)) && Number(part) >= 0 && Number(part) <= 255) ? 'IPv4' : null;
                    const summary = { path: turn ? 'turn' : 'direct', protocol: local?.protocol || null, family };
                    if (quality) {
                        const selected = pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.()?.remote;
                        summary.nat4 = !turn && selected?.type === 'srflx' && selected.protocol === 'udp' &&
                            /^[A-Za-z0-9+/]{1,28}next$/.test(selected.foundation ?? String());
                        summary.pairId = pair.id ?? pair.localCandidateId + '/' + pair.remoteCandidateId;
                        summary.rtt = Number.isFinite(pair.currentRoundTripTime) ? Math.round(pair.currentRoundTripTime * 1000) : -1;
                    }
                    return summary;
                },
                async updateRtcPath() {
                    const summaries = [];
                    for (const [peerId, peer] of this.peers) {
                        const pc = peer.pc;
                        const summary = await this.selectedCandidateSummary(pc).catch(() => null);
                        if (this.closed || this.disconnected || this.peers.get(peerId) !== peer || peer.pc !== pc) return;
                        if (summary) {
                            if (pc === peer.primary?.pc) peer.primary.path = summary.path;
                            const relayMode = summary.path === 'turn' ? peer.adaptive?.activeRelayMode() : null;
                            summaries.push({peer: peerId, ...summary, ...(relayMode && {relayMode})});
                        }
                    }
                    globalThis.__eaglerNetplayRtcPaths = summaries;
                    const paths = new Set(summaries.map(summary => summary.path));
                    globalThis.__eaglerNetplayPath = paths.size === 1 ? [...paths][0] : paths.size > 1 ? 'mixed' : 'rtc';
                },
                closePreparedRtc() {
                    try { this.preparedRtc?.pc.close(); } catch {}
                    this.preparedRtc = null;
                },
                prepareRtc() {
                    if (this.preparedRtc || this.peers.size || this.playerCount !== 2 ||
                        typeof RTCPeerConnection !== 'function') return;
                    try {
                        const pc = new RTCPeerConnection({iceServers: this.iceServers,
                            iceTransportPolicy: this.initialIceRelayOnly ? 'relay' : this.iceTransportPolicy});
                        this.preparedRtc = {pc, iceServers: this.iceServers};
                    } catch {}
                },
                async ensurePeer(peerId) {
                    if (!Number.isInteger(peerId) || peerId < 0 || peerId >= this.playerCount) return;
                    if (this.rtcFailureReported || peerId === this.localPlayer || this.peers.has(peerId) || typeof RTCPeerConnection !== 'function') return;
                    if (this.preparedRtc && this.preparedRtc.iceServers !== this.iceServers) this.closePreparedRtc();
                    const pc = this.preparedRtc?.pc ?? new RTCPeerConnection({iceServers: this.iceServers,
                        iceTransportPolicy: this.initialIceRelayOnly ? 'relay' : this.iceTransportPolicy});
                    this.preparedRtc = null;
                    const peer = {
                        pc,
                        inputDc: null, controlDc: null, inputOpen: false, controlOpen: false,
                        pendingCandidates: [], recoveryTimer: null, restartWatchdog: null,
                        restartInFlight: false, restartAttempts: 0, recoveryPending: false,
                        lastReceivedAt: Date.now(), lastInputSentAt: 0, restartObservedAt: 0
                    };
                    Object.defineProperty(peer, 'id', {value: peerId});
                    this.peers.set(peerId, peer);
                    peer.primary = {pc: peer.pc, inputDc: null, controlDc: null, path: null};
                    peer.adaptive = createAdaptivePeerRoute({
                        primary: peer.primary, localPlayer: this.localPlayer, peerId, tag: this.tag,
                        enabled: Module.eaglerOptions?.netplayAdaptiveTurn !== false,
                        allowSwitching: this.iceTransportPolicy !== 'relay',
                        manualSwitch: hostRouteControl || !!this.routeHud,
                        onRouteStatus: this.routeHud?.refresh,
                        iceServers: () => this.fallbackIceServers ?? this.iceServers,
                        onDemandTurn: () => this.onDemandTurn === true,
                        surveyEnabled: () => this.canSurveySwarm(),
                        surveyPending: () => Date.now() < this.rtcSurveyUntil,
                        initialSwarmSurvey: () => this.initialSwarmSurvey,
                        surveySignal: message => this.sendSurveySignal(message),
                        initialRelayRoute: () => this.initialRelayRoute,
                        detectDirect: pc => this.selectedCandidateSummary(pc).then(summary => summary?.path === 'direct').catch(() => false),
                        alive: () => !this.closed && !this.failed && !this.disconnected && this.route !== 'relay',
                        running: () => this.route === 'rtc' && !this.rtcReplacing &&
                            (globalThis.__eaglerNetplayLanActive === true || (this.waitOnInputLoss && peer.adaptive?.recovering())),
                        visible: () => !globalThis.document?.hidden && !globalThis.__eaglerNetplayCalibrationSuspended,
                        receive: data => this.receivePeerData(peer, data),
                        failed: message => {
                            if (this.route === 'rtc' && this.rtcReplaceCapable) this.requestRtcReplacement();
                            else this.fail(message);
                        },
                        selected: path => {
                            this.clearPeerRecovery(peer);
                            peer.pc = path.pc; peer.inputDc = path.inputDc; peer.controlDc = path.controlDc;
                            peer.inputOpen = peer.controlOpen = true;
                            peer.restartAttempts = 0;
                            this.updateRtcPath().catch(() => {});
                        },
                        changed: diagnostic => {
                            globalThis.__eaglerNetplayRouteSelection ||= {};
                            globalThis.__eaglerNetplayRouteSelection[peerId] = diagnostic;
                        },
                    });
                    const primaryPc = peer.pc;
                    const pendingObservations = new Map();
                    const current = () => !this.closed && !this.disconnected && this.peers.get(peerId) === peer &&
                        primaryPc.signalingState !== 'closed';
                    peer.observationPoll = null;
                    const reportObservations = async () => {
                        peer.observationPoll = null;
                        if (!current() || !pendingObservations.size) return;
                        try {
                            const stats = await primaryPc.getStats();
                            if (!current()) return;
                            for (const row of stats.values()) {
                                if (row.type !== 'local-candidate' || row.candidateType !== 'srflx' ||
                                    !this.nat4Observers.includes(row.url)) continue;
                                const key = `${row.address}:${row.port}`;
                                const candidate = pendingObservations.get(key);
                                if (!candidate) continue;
                                pendingObservations.delete(key);
                                this.sendSignal({type: 'signal', to: peerId, candidate, observer: row.url});
                            }
                        } catch { pendingObservations.clear(); }
                    };
                    peer.pc.onicecandidate = event => {
                        if (!current() || !event.candidate) return;
                        const candidate = event.candidate.toJSON ? event.candidate.toJSON() : event.candidate;
                        this.sendSignal({type: 'signal', to: peerId, candidate});
                        if (this.nat4Observers.length && event.candidate.type === 'srflx' && event.candidate.protocol === 'udp') {
                            pendingObservations.set(`${event.candidate.address}:${event.candidate.port}`, candidate);
                            if (peer.observationPoll === null) peer.observationPoll = setTimeout(reportObservations, 25);
                        }
                    };
                    primaryPc.onconnectionstatechange = primaryPc.oniceconnectionstatechange = () => {
                        if (current() && peer.pc === primaryPc) this.handlePeerConnectionState(peerId);
                    };
                    if (this.localPlayer > peerId) {
                        primaryPc.ondatachannel = event => {
                            if (!current()) return;
                            if (event.channel.label === this.controlLabel) this.setupChannel(peerId, event.channel, 'control');
                            else if (event.channel.label === this.inputLabel) this.setupChannel(peerId, event.channel, 'input');
                        };
                        return;
                    }
                    const controlDc = primaryPc.createDataChannel(this.controlLabel, { ordered: true });
                    const inputDc = primaryPc.createDataChannel(this.inputLabel, { ordered: false, maxRetransmits: 0 });
                    this.setupChannel(peerId, controlDc, 'control');
                    this.setupChannel(peerId, inputDc, 'input');
                    try {
                        const offer = await primaryPc.createOffer();
                        if (!current()) return;
                        await primaryPc.setLocalDescription(offer);
                        if (!current()) return;
                        this.sendSignal({ type: 'signal', to: peerId, description: primaryPc.localDescription });
                    } catch (error) {
                        if (current()) throw error;
                    }
                },
                async handleSignal(message) {
                    if (this.rtcFailureReported || (message.generation ?? 0) !== this.rtcGeneration) return;
                    const peerId = Number(message.from);
                    if (!Number.isInteger(peerId) || peerId < 0 || peerId >= this.playerCount || peerId === this.localPlayer) return;
                    await this.ensurePeer(peerId);
                    if (this.rtcFailureReported || (message.generation ?? 0) !== this.rtcGeneration) return;
                    const peer = this.peers.get(peerId);
                    if (!peer) return;
                    const path = peer.primary || peer;
                    const current = () => !this.closed && !this.disconnected && !this.relayReleased &&
                        this.peers.get(peerId) === peer && path.pc.signalingState !== 'closed';
                    if (!current()) return;
                    try {
                        if (message.description) {
                            await path.pc.setRemoteDescription(message.description);
                            if (!current()) return;
                            while (peer.pendingCandidates.length) {
                                await path.pc.addIceCandidate(peer.pendingCandidates.shift());
                                if (!current()) return;
                            }
                            if (message.description.type === 'offer') {
                                const answer = await path.pc.createAnswer();
                                if (!current()) return;
                                await path.pc.setLocalDescription(answer);
                                if (!current()) return;
                                this.sendSignal({ type: 'signal', to: peerId, description: path.pc.localDescription });
                            }
                        }
                        if (message.candidate) {
                            if (path.pc.remoteDescription) await path.pc.addIceCandidate(message.candidate);
                            else peer.pendingCandidates.push(message.candidate);
                        }
                    } catch (error) {
                        if (current() && peer.pc === path.pc) throw error;
                    }
                },
            };
        }
        // END generated peer-channels
        // BEGIN generated peer-signaling
        function createPeerSignaling({relay, signalUrl}) {
            let departureSent = false;
            function notifyPeer(state) {
                // A final notice is best effort. Never queue it for a later socket.
                if (departureSent || state.closed || state.disconnected || state.relayReleased ||
                    state.route !== 'rtc' || state.signal?.readyState !== WebSocket.OPEN) return;
                departureSent = true;
                try { state.sendSignal({type:'peer-disconnected'}); } catch {}
            }
            function detach(socket) {
                if (socket) socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
            }
            return {
                stopSignaling() {
                    clearTimeout(this.rtcReplaceTimer);
                    this.rtcReplaceTimer = null;
                    this.rtcReplacing = this.rtcReplaceRequested = false;
                    clearTimeout(this.signalReconnectTimer);
                    clearTimeout(this.signalConnectTimer);
                    clearInterval(this.rtcHealthTimer);
                    this.signalReconnectTimer = this.signalConnectTimer = this.rtcHealthTimer = null;
                    this.pendingSignals.length = 0;
                },
                closeSockets(reason) {
                    this.stopSignaling();
                    for (const socket of [this.signal, this.relay]) {
                        detach(socket);
                        try { socket?.close(1000, reason); } catch {}
                    }
                    this.signal = this.relay = null;
                    this.onRoomMessage = null;
                },
                sendSignal(payload) {
                    if (this.gameplayStopped || this.closed || this.disconnected || this.relayReleased) return;
                    if (this.rtcGeneration && ['signal', 'rtc-ready'].includes(payload.type))
                        payload.generation = this.rtcGeneration;
                    const message = JSON.stringify(payload);
                    if (this.signal?.readyState === WebSocket.OPEN) {
                        this.signal.send(message);
                        return;
                    }
                    if (this.route === 'rtc') {
                        this.pendingSignals.push(message);
                        if (this.pendingSignals.length > 64) this.pendingSignals.shift();
                        this.openSignal();
                    }
                },
                // Only the current player's explicit return can end this run early.
                // close() also runs during replacement, reload and normal completion.
                notifyRunDeparture() {
                    // A player can also choose to leave during an ICE restart.
                    if (this === globalThis.__eaglerPeerTransport && !this.failed)
                        notifyPeer(this);
                },
                // A confirmed team decision ends gameplay before our matching lobby
                // receipt. Keep the sockets alive and the HUD drawing for retries.
                stopGameplayForAbandonment() {
                    if (this.gameplayStopped || this.closed || this.failed || this.disconnected || this.relayReleased) return;
                    this.gameplayStopped = true;
                    this.received.length = this.receivedHead = this.receivedBytes = 0;
                    this.stopSignaling();
                    detach(this.signal);
                    detach(this.relay);
                    this.routeHud?.remove();
                    for (const peer of this.peers.values()) { this.clearPeerRecovery(peer); peer.adaptive?.close(); }
                },
                fail(message, notify = true) {
                    if (this.closed || this.failed || this.disconnected || this.gameplayStopped) return;
                    if (notify) notifyPeer(this);
                    // Closed SCTP channels cannot be reopened by an ICE restart.
                    // Keep the world intact and report a connection-ended state.
                    this.disconnected = true;
                    this.routeHud?.remove();
                    this.stopSignaling();
                    this.closePreparedRtc();
                    this.error = String(message || 'peer transport failed');
                    for(const peer of this.peers.values()) { this.clearPeerRecovery(peer); peer.adaptive?.close(); }
                    this.onDisconnect?.();
                    this.onReceive?.();
                },
                isRecovering() {
                    return !this.disconnected && (this.rtcReplacing || this.rtcReplaceRequested || [...this.peers.values()].some(peer =>
                        peer.recoveryPending || peer.recoveryTimer || peer.restartInFlight || peer.adaptive?.recovering()));
                },
                requestRtcReplacement() {
                    if (this.closed || this.disconnected || this.relayReleased || this.rtcReplacing || this.rtcReplaceRequested) return;
                    this.rtcReplaceRequested = true;
                    this.sendSignal({type:'rtc-replace-request', generation:this.rtcGeneration});
                    this.rtcReplaceTimer = setTimeout(() => this.fail('WebRTC transport replacement timed out'), 17000);
                    this.onReceive?.();
                },
                handleChannelUnavailable(peer, message) {
                    if (this.gameplayStopped) return;
                    if (!this.route) this.sendSignal({type: 'rtc-failed'});
                    else if (this.rtcReplacing && this.rtcWaitGranted) this.replacementFailed();
                    else if (this.route === 'rtc' && !peer.adaptive?.recover()) {
                        if (this.rtcReplaceCapable) this.requestRtcReplacement();
                        else this.fail(message);
                    }
                },
                replacementFailed(reason = 'WebRTC transport replacement failed') {
                    if (!this.rtcReplacing || this.rtcFailureReported || this.closed || this.disconnected || this.relayReleased) return;
                    this.rtcFailureReported = true;
                    clearTimeout(this.rtcReplaceTimer);
                    this.rtcReplaceTimer = null;
                    this.sendSignal({type:'rtc-replace-failed', generation:this.rtcGeneration});
                    if (!this.rtcWaitGranted) return this.fail(reason);
                    // The server owns retry timing. Keep the run and its departure
                    // control live, without accepting more signals for this attempt.
                    this.retirePeers();
                    this.onReceive?.();
                },
                async replaceRtcTransport(message) {
                    const {generation, type} = message;
                    if (this.closed || this.disconnected || this.relayReleased ||
                        !this.rtcReplaceCapable || this.route !== 'rtc') return;
                    if (type === 'rtc-replacing' && generation === this.rtcGeneration + 1) {
                        clearTimeout(this.rtcReplaceTimer);
                        this.rtcReplaceRequested = false;
                        this.rtcReplacing = true;
                        this.rtcWaitGranted = this.waitOnInputLoss && message.rtcWait === true;
                        this.rtcFailureReported = false;
                        this.rtcGeneration = generation;
                        this.rtcSurveyUntil = 0;
                        this.rtcReadySent = false;
                        this.retirePeers();
                        this.rtcReplaceTimer = setTimeout(() => {
                            if (!this.rtcReplacing || generation !== this.rtcGeneration) return;
                            if (this.rtcWaitGranted) this.replacementFailed();
                            else this.fail('WebRTC transport replacement timed out');
                        }, 17000);
                        this.onReceive?.();
                    } else if (this.rtcReplacing && generation === this.rtcGeneration) {
                        if (type === 'rtc-replace-failed') return this.fail('WebRTC transport replacement failed', false);
                        if (this.rtcFailureReported) return;
                        if (type === 'rtc-replace') {
                            this.rtcWaitGranted ||= this.waitOnInputLoss && message.rtcWait === true;
                            if (Array.isArray(message.iceServers)) this.iceServers = message.iceServers;
                            if (Array.isArray(message.fallbackIceServers)) this.fallbackIceServers = message.fallbackIceServers;
                            await this.ensurePeer(1 - this.localPlayer);
                            if (generation !== this.rtcGeneration || this.rtcFailureReported) return;
                            for (const peer of this.peers.values()) peer.adaptive?.start();
                        }
                        if (type === 'rtc-replaced' && this.rtcReadySent) {
                            clearTimeout(this.rtcReplaceTimer);
                            this.rtcReplaceTimer = null;
                            this.rtcReplacing = this.rtcWaitGranted = false;
                            this.updateRtcPath().catch(() => {});
                            this.onReceive?.();
                        }
                    }
                },
                setRoute(mode) {
                    if (this.closed || this.disconnected || this.route) return;
                    if (mode === 'failed' || (mode === 'relay' && !this.allowWebsocketFallback)) {
                        this.fail(mode === 'failed' ? 'WebRTC connection unavailable' : 'WebRTC connection unavailable; WebSocket gameplay fallback is disabled', false);
                        return;
                    }
                    this.route = mode;
                    globalThis.__eaglerNetplayTransport = mode;
                    if (mode === 'rtc') {
                        if (this.spectatorCount === 0 && !this.retainSpectatorHistory) {
                            try { this.relay?.close(1000, 'RTC route selected'); } catch {}
                        }
                        this.updateRtcPath().catch(() => {});
                        for (const peer of this.peers.values()) peer.adaptive?.start();
                        // An SCTP association can remain "connected" after its TURN
                        // path stops carrying data. Probe a backed-up input lane
                        // before the confirmed-input watchdog has to end the game.
                        this.rtcHealthTimer = setInterval(() => {
                            for (const peerId of this.peers.keys())
                                this.schedulePeerRecovery(peerId, false, true).catch(() => {});
                        }, 1000);
                    } else {
                        this.closePreparedRtc();
                        this.retirePeers();
                        try { this.signal?.close(1000, 'relay route selected'); } catch {}
                    }
                },
                scheduleSignalReconnect() {
                    if (this.closed || this.disconnected || this.relayReleased || this.route !== 'rtc' || this.signalReconnectTimer) return;
                    const delay = this.signalReconnectDelayMs;
                    this.signalReconnectDelayMs = Math.min(this.rtcReplaceCapable ? 1500 : 5000, delay * 2);
                    this.signalReconnectTimer = setTimeout(() => {
                        this.signalReconnectTimer = null;
                        this.openSignal();
                    }, delay);
                },
                openSignal() {
                    if (this.gameplayStopped || this.closed || this.disconnected || this.relayReleased || this.route === 'relay' || this.signal?.readyState === WebSocket.OPEN || this.signal?.readyState === WebSocket.CONNECTING) return;
                    detach(this.signal);
                    clearTimeout(this.signalConnectTimer);
                    clearTimeout(this.signalReconnectTimer);
                    this.signalConnectTimer = this.signalReconnectTimer = null;
                    const socket = new WebSocket(signalUrl.href);
                    this.signal = socket;
                    if (this.route === 'rtc' && this.rtcReplaceCapable) {
                        this.signalConnectTimer = setTimeout(() => {
                            this.signalConnectTimer = null;
                            if (this.signal === socket && socket.readyState === WebSocket.CONNECTING) socket.close();
                        }, 2500);
                    }
                    socket.onopen = () => {
                        if (this.signal !== socket || this.closed || this.disconnected) return;
                        clearTimeout(this.signalConnectTimer);
                        this.signalConnectTimer = null;
                        this.signalReconnectDelayMs = 500;
                        const pending = this.pendingSignals.splice(0);
                        for (const message of pending) socket.send(message);
                        if (typeof RTCPeerConnection !== 'function') this.sendSignal({ type: 'rtc-failed' });
                    };
                    socket.onmessage = event => {
                        if (this.signal !== socket || this.closed || this.disconnected) return;
                        let message;
                        try { message = JSON.parse(String(event.data)); } catch { return; }
                        if (!message || typeof message.type !== 'string') return;
                        if (message.type === 'peers') {
                            if (this.route === 'rtc' && this.rtcReplaceCapable && message.route !== 'rtc') {
                                this.fail('The room no longer owns this WebRTC connection', false);
                                return;
                            }
                            this.rtcReplaceCapable ||= message.rtcReplace === true;
                            this.adaptiveSwarm = message.adaptiveSwarm === true;
                            this.onDemandTurn = message.onDemandTurn === true;
                            this.initialSwarmSurvey = message.surveyInitialSwarm === true;
                            this.initialRelayRoute = message.turnMode !== 'swarm' ? 'turn' :
                                Number.isSafeInteger(message.initialSwarmWorker) ? 'swarm-' + message.initialSwarmWorker : 'swarm';
                            if (Array.isArray(message.iceServers)) this.iceServers = message.iceServers;
                            this.initialIceRelayOnly = message.initialIceRelayOnly === true;
                            this.fallbackIceServers = Array.isArray(message.fallbackIceServers) ? message.fallbackIceServers : null;
                            if (Array.isArray(message.nat4Observers)) this.nat4Observers = message.nat4Observers;
                            // The first seat may spend several seconds constructing its
                            // first peer connection. Warm it while the other seat is joining.
                            if (!this.route && !message.route && !message.peers?.length) this.prepareRtc();
                            for (const peer of message.peers || []) this.ensurePeer(Number(peer)).catch(error => this.sendSignal({ type: 'rtc-failed', error: String(error) }));
                            if (message.route) this.setRoute(message.route);
                            if (this.rtcReplaceRequested) this.sendSignal({type:'rtc-replace-request', generation:this.rtcGeneration});
                            // Room metadata belongs to the current run, including after a signal reconnect.
                            this.onRoomMessage?.(message);
                        } else if (message.type === 'peer-join') {
                            this.ensurePeer(Number(message.player)).catch(error => this.sendSignal({ type: 'rtc-failed', error: String(error) }));
                        } else if (message.type === 'signal') {
                            this.signalTasks = this.signalTasks.then(() => this.closed || this.disconnected || this.relayReleased ? null : this.handleSignal(message)).catch(error => {
                                if ((message.generation ?? 0) !== this.rtcGeneration) return;
                                if (!this.route) this.sendSignal({ type: 'rtc-failed', error: String(error) });
                                else if (this.rtcReplacing && this.rtcWaitGranted) this.replacementFailed();
                                else this.fail(`RTC signaling error: ${error}`);
                            });
                        } else if (message.type === 'rtc-startup') {
                            this.rtcStartupActive = true;
                            this.peers.get(1 - this.localPlayer)?.adaptive?.beginStartup();
                        } else if (message.type === 'rtc-startup-select') {
                            this.signalTasks = this.signalTasks.then(() => {
                                const peer = this.peers.get(1 - this.localPlayer);
                                if (!this.rtcStartupActive || this.closed ||
                                    !peer?.adaptive?.selectStartup(message.serial, message.keepPrimary === true)) return;
                                this.rtcStartupActive = false;
                                this.rtcReadySent = true;
                                if (message.serial === 1) {
                                    this.initialSwarmSurvey = false;
                                    this.iceServers = [
                                        ...this.iceServers.filter(server => [].concat(server.urls).every(url => /^stuns?:/i.test(url))),
                                        ...this.rtcStartupTurnIce,
                                    ];
                                }
                                this.rtcStartupTurnIce = null;
                                this.sendSignal({type:'rtc-startup-selected', serial:message.serial, rtcReplace:true,
                                    ...(this.playerCount === 2 && this.waitOnInputLoss && {rtcWait:true}), rtcRouteSurvey:this.canSurveySwarm()});
                            });
                        } else if (message.type === 'rtc-standby' || message.type === 'rtc-standby-signal') {
                            if (this.rtcStartupActive && message.type === 'rtc-standby' && message.serial === 1)
                                this.rtcStartupTurnIce = message.iceServers;
                            if (message.type === 'rtc-standby' && message.generation === this.rtcGeneration &&
                                Number.isSafeInteger(message.serial) && this.canSurveySwarm()) {
                                this.rtcSurveyUntil = message.phase === 'idle' ? 0 :
                                    Date.now() + (message.phase === 'measure' ? 8000 : 5000);
                            }
                            this.signalTasks = this.signalTasks.then(() => {
                                if (this.closed || this.rtcReplacing || message.generation !== this.rtcGeneration) return;
                                return this.peers.get(1 - this.localPlayer)?.adaptive?.relayStandby(message);
                            }).catch(() => {
                                if (message.phase === 'measure') this.sendSurveySignal({
                                    type:this.rtcStartupActive ? 'rtc-startup-quality' : 'rtc-route-report',
                                    serial:message.serial, quality:null});
                            });
                        } else if (message.type === 'rtc-replace-capable') {
                            this.rtcReplaceCapable = true;
                        } else if (['rtc-replacing','rtc-replace','rtc-replaced','rtc-replace-failed'].includes(message.type)) {
                            // The previous createOffer/setRemoteDescription may still be
                            // pending when the relay retires an unsuccessful generation.
                            if (message.type === 'rtc-replacing' && this.rtcWaitGranted &&
                                message.generation === this.rtcGeneration + 1) this.signalTasks = Promise.resolve();
                            this.signalTasks = this.signalTasks.then(() => this.replaceRtcTransport(message)).catch(error => {
                                if (message.generation === this.rtcGeneration)
                                    this.replacementFailed(`RTC transport replacement error: ${error}`);
                            });
                        } else if (message.type === 'ice-restart-request') {
                            const peerId = Number(message.from);
                            if (Number.isInteger(peerId) && this.localPlayer < peerId)
                                this.restartPeerIce(peerId).catch(error => this.fail(`RTC peer P${peerId + 1} ICE restart error: ${error}`));
                        } else if (message.type === 'route') {
                            this.setRoute(message.mode);
                        } else if (message.type === 'peer-disconnected' && this.route === 'rtc') {
                            const peerId=Number(message.from);
                            if(Number.isInteger(peerId) && peerId>=0 && peerId<this.playerCount && peerId!==this.localPlayer)
                                this.fail(`RTC peer P${peerId + 1} disconnected`,false);
                        } else this.onRoomMessage?.(message);
                    };
                    socket.onerror = () => {
                        if (this.signal === socket && !this.route && this.relay?.readyState !== WebSocket.OPEN) this.fail('WebRTC signaling unavailable', false);
                    };
                    socket.onclose = () => {
                        detach(socket);
                        if (this.signal !== socket) return;
                        clearTimeout(this.signalConnectTimer);
                        this.signalConnectTimer = null;
                        this.signal = null;
                        if (this.closed) return;
                        if (this.rtcReplacing && this.rtcWaitGranted) this.fail('WebRTC replacement signaling closed', false);
                        else if (this.route === 'rtc') this.scheduleSignalReconnect();
                        else if (!this.route && this.relay?.readyState !== WebSocket.OPEN) this.fail('WebRTC signaling unavailable', false);
                    };
                },
                openRelay() {
                    if (this.closed || this.disconnected || this.relayReleased || this.relay) return;
                    const socket=new WebSocket(relay.href);
                    this.relay=socket;socket.binaryType='arraybuffer';
                    socket.onopen=()=>{
                        if(this.closed || this.relay!==socket)return;
                        this.onReceive?.();
                    };
                    socket.onmessage=event=>{
                        if(this.closed || this.relay!==socket)return;
                        if(typeof event.data==='string'){
                            let message;try{message=JSON.parse(event.data);}catch{return;}
                            if (typeof message?.type === 'string' && message.type !== 'route') this.onRoomMessage?.(message);
                            if(message?.type==='route' && (message.mode==='rtc'||message.mode==='relay'||message.mode==='failed'))this.setRoute(message.mode);
                        }else if(!this.route || this.route==='relay')this.receiveBinary(event.data);
                    };
                    socket.onerror=()=>{if(this.route==='relay' && this.relay===socket)this.fail('WebSocket relay error');};
                    socket.onclose=event=>{
                        detach(socket);
                        if(this.closed || this.relay!==socket || this.route==='rtc')return;
                        if(!this.route && this.signal?.readyState!==WebSocket.OPEN) {
                            this.fail('WebRTC connection unavailable', false);
                            return;
                        }
                        if(this.route!=='relay')return;
                        // Reopening a retired relay stream would invent missing history.
                        // A confirmed team exit closes the other seats as a normal disconnect.
                        const teamExit = event.code === 1001 && event.reason === 'run abandoned';
                        this.fail(teamExit || !event.reason ? 'WebSocket relay session ended' : event.reason);
                    };
                },
                // The run is complete for this seat: leave the relay's run while
                // the peer data channels keep answering the final input/ACK
                // exchange. Only the RTC route owns sockets the game no longer
                // needs; relay-routed gameplay keeps its lane until close().
                releaseRelayPresence() {
                    if (this.closed || this.relayReleased || this.route !== 'rtc') return;
                    this.relayReleased = true;
                    for (const peer of this.peers.values()) this.clearPeerRecovery(peer);
                    this.closeSockets('run complete');
                },
                close() {
                    if (this.closed) return;
                    this.closed = true;
                    this.routeHud?.remove();
                    this.closePreparedRtc();
                    if (this.replayTimer != null) clearTimeout(this.replayTimer);
                    this.replayTimer = null;
                    this.onReceive = this.onDisconnect = this.pollHiddenInput = null;
                    this.closeSockets('transport close');
                    this.retirePeers();
                    this.received.length = 0;
                    this.receivedHead = 0;
                    this.receivedBytes = this.pendingReceivedBytes = this.pendingReceivedPackets = 0;
                },
            };
        }
        // END generated peer-signaling
        const state = {
            relay: null, signal: null, peers: new Map(), received: [], receivedHead: 0, pendingSignals: [],
            receivedBytes: 0, pendingReceivedBytes: 0, pendingReceivedPackets: 0,
            maxReceivedPackets: 16384, maxReceivedBytes: 16 * 1024 * 1024,
            localPlayer, playerCount, tag, legacyGlobal, waitOnInputLoss,
            restartVote: relay.searchParams.get('restartVote') === '1',
            controlLabel: `${tag}-control`, inputLabel: `${tag}-input`,
            route: null, failed: false, disconnected: false, error: String(), closed: false,
            channelEvents: [],
            spectatorCount: Math.max(0, Number(Module.eaglerOptions?.netplaySpectatorCount) || 0),
            retainSpectatorHistory: !!stageSpectatorHistory && localPlayer === 0,
            flushSpectatorSession() {
                if (!this.pendingSpectatorSession) return true;
                if (this.relay?.readyState !== WebSocket.OPEN || this.relay.bufferedAmount > 64000) return false;
                try { this.relay.send(JSON.stringify(this.pendingSpectatorSession)); this.pendingSpectatorSession = null; return true; }
                catch { return false; }
            },
            rtcReadySent: false, signalReconnectTimer: null, signalConnectTimer: null, signalReconnectDelayMs: 500,
            rtcHealthTimer: null,
            relayReleased: false,
            preparedRtc: null,
            rtcReplaceCapable: false, rtcGeneration: 0, rtcReplacing: false, rtcReplaceTimer: null,
            rtcReplaceRequested: false, rtcWaitGranted: false, rtcFailureReported: false,
            signalTasks: Promise.resolve(),
            adaptiveSwarm: false, initialRelayRoute: 'turn', rtcSurveyUntil: 0,
            nat4Observers: [],
            iceServers: Array.isArray(Module.eaglerOptions?.netplayIceServers)
                ? Module.eaglerOptions.netplayIceServers : [],
            iceTransportPolicy: preferTurn ? 'relay' : 'all',
            allowWebsocketFallback: Module.eaglerOptions?.netplayAllowWebsocketFallback === true,
            // rAF pauses in a hidden tab. A live RTC partner can still fill
            // the bounded queue with retries. Only an active player shell
            // may drain them through its existing network-only native poll.
            canPollHiddenInput() {
                return this.waitOnInputLoss && this.route === 'rtc' && !this.rtcReplacing &&
                    !this.closed && !this.failed && !this.disconnected && !this.relayReleased &&
                    globalThis.__eaglerPeerTransport === this && globalThis.document?.hidden &&
                    globalThis.__eaglerNetplayLanActive && !globalThis.__eaglerNetplayCalibrationSuspended &&
                    !this.onReceive && this.received.length - this.receivedHead >= 32;
            },
            scheduleHiddenPoll() {
                const poll = this.pollHiddenInput;
                if (!poll || this.hiddenPollPending || !this.canPollHiddenInput()) return;
                this.hiddenPollPending = true;
                queueMicrotask(() => {
                    try {
                        if (poll !== this.pollHiddenInput || !this.canPollHiddenInput()) return;
                        if (!poll()) this.pollHiddenInput = null;
                    } finally {
                        this.hiddenPollPending = false;
                    }
                });
            },
            receiveBinary(data, rtcPeer = -1) {
                if (this.closed || this.failed || this.disconnected || this.gameplayStopped) return;
                const size = data instanceof Blob ? data.size : data?.byteLength;
                if (!Number.isSafeInteger(size) || size <= 0) return;
                // Include in-flight Blob conversions and check before copying.
                // A suspended simulation must not accumulate unlimited input.
                if (this.received.length - this.receivedHead + this.pendingReceivedPackets >= this.maxReceivedPackets ||
                    size > this.maxReceivedBytes - this.receivedBytes - this.pendingReceivedBytes) {
                    this.failed = true;
                    this.error = 'Peer receive queue limit exceeded';
                    const {onDisconnect, onReceive} = this;
                    this.close();
                    onDisconnect?.call(this);
                    onReceive?.call(this);
                    return;
                }
                const enqueue = packet => {
                    if (this.closed || this.failed || this.disconnected || this.gameplayStopped) return;
                    this.receivedBytes += packet.byteLength;
                    if (rtcPeer >= 0) packet.rtcPeer = rtcPeer;
                    this.received.push(packet);
                    this.onReceive?.();
                    if (this.pollHiddenInput) this.scheduleHiddenPoll();
                };
                if (data instanceof ArrayBuffer) enqueue(new Uint8Array(data));
                else if (ArrayBuffer.isView(data)) enqueue(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
                else if (data instanceof Blob) {
                    ++this.pendingReceivedPackets;
                    this.pendingReceivedBytes += size;
                    const release = () => {
                        if (this.closed) return false;
                        --this.pendingReceivedPackets;
                        this.pendingReceivedBytes -= size;
                        return true;
                    };
                    data.arrayBuffer().then(buffer => {
                        if (release()) enqueue(new Uint8Array(buffer));
                    }, release);
                }
            },
            ...createPeerChannels({createAdaptivePeerRoute, hostRouteControl, Module}),
            ...createPeerSignaling({relay, signalUrl}),
        };
        state.routeHud = !hostRouteControl && playerCount === 2 ? createRouteSwitchHud(Module.canvas, state) : null;
        globalThis.__eaglerPeerTransport = state;
        globalThis[legacyGlobal] = state;
        globalThis.__eaglerNetplayTransport = 'connecting';
        globalThis.__eaglerNetplayPath = 'connecting';
        globalThis.__eaglerNetplayRtcPaths = [];
        globalThis.__eaglerNetplayRouteSelection = {};

        // Once the server releases the relay barrier, one peer may process the
        // route message a task earlier than another. Buffer packets that arrive
        // while our local route is still undecided; no sender can legally send
        // before the server has selected relay, so these are safe to retain.
        state.openRelay();
        state.openSignal();
        return 1;
    } catch (error) {
        try { globalThis.__eaglerPeerTransport?.close?.(); } catch {}
        const failed = { failed: true, error: String(error), close() {}, legacyGlobal };
        globalThis.__eaglerPeerTransport = failed;
        globalThis[legacyGlobal] = failed;
        return 0;
    }
});

EM_JS(int, eagler_spectator_connect,
      (const char *relayUrlPtr, const char *spectatorIdPtr, const char *tagPtr, int playerCount, int stageSpectatorHistory, const char *prefixPtr), {
    const decode = ptr => {
        const end = HEAPU8.indexOf(0, ptr);
        return new TextDecoder().decode(HEAPU8.slice(ptr, end >= 0 ? end : HEAPU8.length));
    };
    const tag = decode(tagPtr);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(tag)) return 0;
    const legacyGlobal = `__${tag}PeerTransport`;
    try {
        if (globalThis.__eaglerPeerTransport?.close) globalThis.__eaglerPeerTransport.close();
        const relay = new URL(decode(relayUrlPtr), location.href);
        relay.searchParams.delete('player');
        relay.searchParams.delete('signal');
        relay.searchParams.set('spectator', decode(spectatorIdPtr));
        relay.searchParams.set('players', String(playerCount));
        const state = {
            relay: null, peers: new Map(), received: [], receivedHead: 0,
            playerCount, tag, legacyGlobal, route: 'spectator', failed: false, error: String(), closed: false,
            restartVote: relay.searchParams.get('restartVote') === '1',
            maxReceivedPackets: stageSpectatorHistory ? 131072 : 16384,
            // A complete stage can exceed the legacy packet count even while
            // remaining comfortably inside its byte budget. Keep both bounded.
            maxReceivedBytes: stageSpectatorHistory ? 16 * 1024 * 1024 : Infinity,
            receivedBytes: 0, pendingReceivedBytes: 0, pendingReceivedPackets: 0,
            receiveEpoch: 0, reconnectAttempt: 0, reconnectTimer: null, connectTimer: null,
            close() {
                this.closed = true;
                if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
                if (this.connectTimer !== null) clearTimeout(this.connectTimer);
                this.reconnectTimer = this.connectTimer = null;
                this.spectatorReplay = this.replayReceiving = null;
                if (this.relay) {
                    this.relay.onopen = this.relay.onclose = this.relay.onmessage = this.relay.onerror = null;
                    try { this.relay.close(1000, 'spectator close'); } catch {}
                    this.relay = null;
                }
                this.received.length = 0;
                this.receivedHead = 0;
                this.receivedBytes = this.pendingReceivedBytes = this.pendingReceivedPackets = 0;
            },
            receiveBinary(data) {
                if (!stageSpectatorHistory) {
                    // Keep the legacy lane on its existing
                    // packet admission and asynchronous Blob behavior.
                    const append = packet => {
                        if (this.closed || this.failed) return;
                        if (this.received.length - this.receivedHead >= this.maxReceivedPackets) {
                            this.failed = true; this.error = 'Spectator fell too far behind';
                            try {this.relay?.close(1008, 'spectator fell too far behind');} catch {}
                            return;
                        }
                        this.received.push(packet); this.receivedBytes += packet.byteLength;
                    };
                    if (data instanceof ArrayBuffer) append(new Uint8Array(data));
                    else if (data instanceof Blob) data.arrayBuffer().then(buffer => append(new Uint8Array(buffer))).catch(() => {});
                    return;
                }
                if (this.closed || this.failed) return;
                const epoch = this.receiveEpoch;
                const bytes = data instanceof Blob ? data.size : data?.byteLength;
                if (!Number.isSafeInteger(bytes) || bytes <= 0) return;
                if (this.received.length - this.receivedHead + this.pendingReceivedPackets >= this.maxReceivedPackets ||
                    bytes > this.maxReceivedBytes - this.receivedBytes - this.pendingReceivedBytes) {
                    this.failed = true; this.error = 'Spectator fell too far behind';
                    try {this.relay?.close(1008, this.error);} catch {}
                    return;
                }
                const append = packet => {
                    if (this.closed || this.failed || this.receiveEpoch !== epoch) return;
                    if (this.received.length - this.receivedHead >= this.maxReceivedPackets) {
                        this.failed = true;
                        this.error = 'Spectator fell too far behind';
                        try { this.relay?.close(1008, 'spectator fell too far behind'); } catch {}
                        return;
                    }
                    this.received.push(packet);
                    this.receivedBytes += packet.byteLength;
                };
                if (data instanceof ArrayBuffer) append(new Uint8Array(data));
                else if (data instanceof Blob) {
                    ++this.pendingReceivedPackets; this.pendingReceivedBytes += bytes;
                    const release = () => {
                        if (this.closed || this.receiveEpoch !== epoch) return false;
                        --this.pendingReceivedPackets; this.pendingReceivedBytes -= bytes; return true;
                    };
                    data.arrayBuffer().then(buffer => {if (release()) append(new Uint8Array(buffer));}, release);
                }
            },
        };
        globalThis.__eaglerPeerTransport = state;
        globalThis[legacyGlobal] = state;
        globalThis.__eaglerNetplayTransport = 'spectator';
        globalThis.__eaglerNetplayPath = 'relay';
        // BEGIN generated replay-receiver
        const SPECTATOR_REPLAY_LIMITS = Object.freeze({bytes:8*1024*1024,chunk:32768,header:20});
        function parseSpectatorReplayChunk(wire){
         const {bytes,chunk,header}=SPECTATOR_REPLAY_LIMITS;
         if(!(wire instanceof Uint8Array)||wire.length<=header||wire.length>header+chunk||wire[0]!==0xe9||wire[1]!==1||wire[2]>1||wire[3])return null;
         const v=new DataView(wire.buffer,wire.byteOffset,wire.byteLength),total=v.getUint32(12,true),offset=v.getUint32(16,true);
         const session=v.getUint32(8,true).toString(16).padStart(8,'0')+v.getUint32(4,true).toString(16).padStart(8,'0');
         if(/^0+$/.test(session)||!total||total>bytes||offset>total||wire.length-header>total-offset)return null;
         return {session,total,offset,extended:wire[2]===1,data:wire.subarray(header)};
        }
        class SpectatorReplayTransfer {
         constructor(session){this.session=session;this.received=0;this.bytes=null;this.complete=false;this.extended=false;}
         accept(wire){
          const part=parseSpectatorReplayChunk(wire);
          if(!part||part.session!==this.session||this.complete||part.offset!==this.received)return false;
          if(!this.bytes){if(part.offset)return false;this.bytes=new Uint8Array(part.total);this.extended=part.extended;}
          if(part.total!==this.bytes.length||part.extended!==this.extended)return false;
          this.bytes.set(part.data,part.offset);this.received+=part.data.length;
          this.complete=this.received===this.bytes.length;return true;
         }
         static fromBytes(session,bytes,extended){
          if(!bytes.length||bytes.length>SPECTATOR_REPLAY_LIMITS.bytes)throw new RangeError('Invalid spectator replay length');
          const file=new SpectatorReplayTransfer(session);
          file.bytes=bytes;file.received=bytes.length;file.complete=true;file.extended=!!extended;
          return file;
         }
         *chunks(){
          if(!this.complete)return;
          for(let offset=0;offset<this.bytes.length;offset+=SPECTATOR_REPLAY_LIMITS.chunk){
           const data=this.bytes.subarray(offset,offset+SPECTATOR_REPLAY_LIMITS.chunk),wire=new Uint8Array(20+data.length),v=new DataView(wire.buffer);
           wire.set([0xe9,1,Number(this.extended),0]);v.setUint32(4,parseInt(this.session.slice(8),16),true);v.setUint32(8,parseInt(this.session.slice(0,8),16),true);
           v.setUint32(12,this.bytes.length,true);v.setUint32(16,offset,true);wire.set(data,20);yield wire;
          }
         }
        }

        function acceptSpectatorReplay(state, wire, prefix) {
            const session = state.spectatorSession?.session;
            if (!session || state.spectatorReplay?.session === session) return;
            const file = state.replayReceiving ?? new SpectatorReplayTransfer(session);
            if (!file.accept(wire)) return;
            if (!file.complete) {
                state.replayReceiving = file;
                return;
            }
            const suffix = ((parseInt(session.slice(0,8),16) ^ parseInt(session.slice(8),16)) >>> 0)
                .toString(36).slice(-4).padStart(4, '0');
            state.spectatorReplay = {session, bytes:file.bytes, name:prefix + '_ud' + suffix + (file.extended ? '.rpyx' : '.rpy')};
            state.replayReceiving = null;
        }
        // END generated replay-receiver
        const prefix = typeof prefixPtr === 'number' && prefixPtr ? decode(prefixPtr) : tag;
        const open = () => {
            if (state.closed) return;
            const socket = state.relay = new WebSocket(relay.href);
            socket.binaryType = 'arraybuffer';
            if (stageSpectatorHistory && socket.readyState === WebSocket.CONNECTING)
                state.connectTimer = setTimeout(() => {if (state.relay === socket && socket.readyState === WebSocket.CONNECTING) socket.close();}, 8000);
            socket.onopen = () => {if (state.relay === socket && state.connectTimer !== null) {clearTimeout(state.connectTimer);state.connectTimer = null;}};
            socket.onmessage = event => {
                if (state.closed || state.relay !== socket) return;
                if(stageSpectatorHistory&&event.data instanceof ArrayBuffer){
                    const wire=new Uint8Array(event.data);
                    if (wire[0] === 0xe9) {
                        acceptSpectatorReplay(state, wire, prefix);
                        return;
                    }
                }
                if (typeof event.data !== 'string') { state.receiveBinary(event.data); return; }
                if (!stageSpectatorHistory) return;
                let message; try { message = JSON.parse(event.data); } catch { return; }
                if (message.type !== 'spectator-session') return;
                if (typeof message.session !== 'string' || !/^[a-f0-9]{16}$/.test(message.session) || /^0+$/.test(message.session) ||
                    !Number.isInteger(message.seed) || message.seed < 0 || message.seed > 65535 ||
                    !Number.isSafeInteger(message.generation) || message.generation < 0) return;
                ++state.receiveEpoch;
                state.received = []; state.receivedHead = 0;
                state.receivedBytes = state.pendingReceivedBytes = state.pendingReceivedPackets = 0;
                state.pendingSpectatorSession = message;
                state.spectatorSession = message;
                state.replayReceiving=null;state.spectatorReplay=null;
                state.failed = false; state.error = String();
            };
            socket.onerror = () => {
                if (!stageSpectatorHistory && !state.closed && state.relay === socket) {
                    state.failed = true; state.error = 'Spectator relay error';
                }
            };
            socket.onclose = event => {
                if (state.closed || state.relay !== socket) return;
                socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null;
                state.relay = null;
                if (state.connectTimer !== null) {clearTimeout(state.connectTimer);state.connectTimer = null;}
                if (stageSpectatorHistory && !state.failed &&
                    [1006, 1012, 1013].includes(event.code) && state.reconnectAttempt < 3) {
                    state.reconnectTimer = setTimeout(() => {state.reconnectTimer = null; open();},
                        500 * 2 ** state.reconnectAttempt++);
                    return;
                }
                state.failed = true; state.error = event.reason || 'Spectator relay closed';
            };
        };
        open();
        return 1;
    } catch (error) {
        try { globalThis.__eaglerPeerTransport?.close?.(); } catch {}
        const failed = { failed: true, error: String(error), close() {}, legacyGlobal };
        globalThis.__eaglerPeerTransport = failed;
        globalThis[legacyGlobal] = failed;
        return 0;
    }
});

EM_JS(void, eagler_peer_release_relay, (), {
    try { globalThis.__eaglerPeerTransport?.releaseRelayPresence?.(); } catch {}
});

EM_JS(void, eagler_peer_close, (), {
    const state = globalThis.__eaglerPeerTransport;
    const legacyGlobal = state?.legacyGlobal;
    try { state?.close?.(); } catch {}
    globalThis.__eaglerPeerTransport = null;
    if (legacyGlobal) globalThis[legacyGlobal] = null;
});

EM_JS(int, eagler_peer_is_open, (), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.failed || state.disconnected || state.gameplayStopped || state.rtcReplacing || !state.route) return 0;
    if (state.route === 'relay' || state.route === 'spectator') return state.relay?.readyState === WebSocket.OPEN ? 1 : 0;
    // readyState can change before onclose clears the open flags. Waiting rooms
    // must stop ticking here until the channel event resolves recovery or departure.
    if (state.route === 'rtc') return [...state.peers.values()].every(peer =>
        peer.inputOpen && peer.controlOpen && (!state.waitOnInputLoss ||
            (peer.inputDc?.readyState === 'open' && peer.controlDc?.readyState === 'open'))) ? 1 : 0;
    return 0;
});

EM_JS(int, eagler_peer_failed, (), { return globalThis.__eaglerPeerTransport?.failed ? 1 : 0; });
EM_JS(int, eagler_peer_recovering, (), {
    // Hold the session gate without disconnecting or starting a replacement.
    const state = globalThis.__eaglerPeerTransport;
    return state?.gameplayStopped || state?.isRecovering?.() ? 1 : 0;
});
EM_JS(int, eagler_peer_disconnected, (), { return globalThis.__eaglerPeerTransport?.disconnected ? 1 : 0; });
EM_JS(int, eagler_calibration_suspended, (), { return globalThis.__eaglerNetplayCalibrationSuspended ? 1 : 0; });

EM_JS(int, eagler_peer_send, (const unsigned char *data, int size, int control), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.failed || state.disconnected || state.gameplayStopped || state.rtcReplacing || size <= 0) return 0;
    const payload = HEAPU8.slice(data, data + size);
    try {
        if (state.route === 'relay') {
            if (state.relay?.readyState !== WebSocket.OPEN) return 0;
            state.relay.send(payload);
            return 1;
        }
        if (state.route === 'rtc') {
            for (const peer of state.peers.values()) {
                const dc = control ? peer.controlDc : peer.inputDc;
                if (dc?.readyState !== 'open' || peer.adaptive && !peer.adaptive.canSend(!!control, payload.byteLength)) return 0;
            }
            for (const peer of state.peers.values()) {
                if (peer.adaptive) { if (!peer.adaptive.send(payload, !!control)) return 0; }
                else (control ? peer.controlDc : peer.inputDc).send(payload);
                if (!control) peer.lastInputSentAt = Date.now();
            }
            return 1;
        }
    } catch (error) {
        state.fail(String(error));
    }
    return 0;
});

EM_JS(int, eagler_peer_send_to, (int peerId, const unsigned char *data, int size), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.failed || state.disconnected || state.gameplayStopped || state.rtcReplacing || size <= 0 || !Number.isInteger(peerId) ||
        peerId < 0 || peerId >= state.playerCount || peerId === state.localPlayer) return 0;
    const payload = HEAPU8.slice(data, data + size);
    try {
        if (state.route === 'relay') {
            if (state.relay?.readyState !== WebSocket.OPEN) return 0;
            const envelope = new Uint8Array(payload.byteLength + 2);
            envelope[0] = 0xe7;
            envelope[1] = peerId;
            envelope.set(payload, 2);
            state.relay.send(envelope);
            return 1;
        }
        if (state.route === 'rtc') {
            const peer = state.peers.get(peerId), dc = peer?.inputDc;
            if (dc?.readyState !== 'open') return 0;
            if (peer.adaptive) { if (!peer.adaptive.send(payload, false)) return 0; }
            else dc.send(payload);
            state.peers.get(peerId).lastInputSentAt = Date.now();
            return 1;
        }
    } catch (error) {
        state.fail(String(error));
    }
    return 0;
});

EM_JS(int, eagler_peer_send_repair_to, (int peerId, const unsigned char *data, int size), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.failed || state.disconnected || state.gameplayStopped || state.rtcReplacing || state.closed || state.route !== 'rtc' ||
        !Number.isInteger(peerId) || peerId < 0 || peerId >= state.playerCount ||
        peerId === state.localPlayer || size <= 0 || size > 32768) return 0;
    const channel = state.peers.get(peerId)?.controlDc;
    // Session/control traffic has priority. Do not create unbounded reliable
    // head-of-line work when an RTC association is already unhealthy.
    if (channel?.readyState !== 'open' || channel.bufferedAmount > 32768) return 0;
    try {
        const peer = state.peers.get(peerId), payload = HEAPU8.slice(data, data + size);
        if (peer.adaptive) { if (!peer.adaptive.send(payload, true)) return 0; }
        else channel.send(payload);
        state.inputRepairSent = (state.inputRepairSent || 0) + 1;
        return 1;
    } catch {
        // The ordinary input/control health checks retain failure ownership.
        return 0;
    }
});

EM_JS(int, eagler_peer_send_spectator, (const unsigned char *data, int size), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.closed || state.spectatorStopped || size <= 0 ||
        state.relay?.readyState !== WebSocket.OPEN || (state.flushSpectatorSession && !state.flushSpectatorSession())) return 0;
    // Do not move an unbounded local backlog into the browser's socket queue.
    // A single large title packet is allowed only on an empty queue; subsequent
    // packets wait until it drains.
    const queued = Number(state.relay.bufferedAmount || 0);
    if (queued > 0 && queued + size + 1 > 65536) return 0;
    try {
        const payload = HEAPU8.slice(data, data + size);
        const envelope = new Uint8Array(payload.byteLength + 1);
        envelope[0] = 0xe8;
        envelope.set(payload, 1);
        state.relay.send(envelope);
        return 1;
    } catch { return 0; }
});

EM_JS(void, eagler_peer_begin_spectator_session, (unsigned low, unsigned high, unsigned seed), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.closed || !state.retainSpectatorHistory || seed > 65535) return;
    const session = (high >>> 0).toString(16).padStart(8, '0') + (low >>> 0).toString(16).padStart(8, '0');
    if (state.spectatorSession?.session === session && state.spectatorSession.seed === seed) return;
    const generation = state.spectatorSession ? state.spectatorSession.generation + 1 : 0;
    state.spectatorSession = state.pendingSpectatorSession = {type: 'spectator-session', session, seed, generation};
    state.spectatorStopped = false;
    if(state.replayTimer)clearTimeout(state.replayTimer);state.replayTimer=null;state.sharedReplaySession=null;
    state.flushSpectatorSession();
});

EM_JS(void, eagler_peer_share_replay, (const unsigned char* data,int size,int extended), {
    // BEGIN generated replay-sender
    const SPECTATOR_REPLAY_LIMITS = Object.freeze({bytes:8*1024*1024,chunk:32768,header:20});
    function parseSpectatorReplayChunk(wire){
     const {bytes,chunk,header}=SPECTATOR_REPLAY_LIMITS;
     if(!(wire instanceof Uint8Array)||wire.length<=header||wire.length>header+chunk||wire[0]!==0xe9||wire[1]!==1||wire[2]>1||wire[3])return null;
     const v=new DataView(wire.buffer,wire.byteOffset,wire.byteLength),total=v.getUint32(12,true),offset=v.getUint32(16,true);
     const session=v.getUint32(8,true).toString(16).padStart(8,'0')+v.getUint32(4,true).toString(16).padStart(8,'0');
     if(/^0+$/.test(session)||!total||total>bytes||offset>total||wire.length-header>total-offset)return null;
     return {session,total,offset,extended:wire[2]===1,data:wire.subarray(header)};
    }
    class SpectatorReplayTransfer {
     constructor(session){this.session=session;this.received=0;this.bytes=null;this.complete=false;this.extended=false;}
     accept(wire){
      const part=parseSpectatorReplayChunk(wire);
      if(!part||part.session!==this.session||this.complete||part.offset!==this.received)return false;
      if(!this.bytes){if(part.offset)return false;this.bytes=new Uint8Array(part.total);this.extended=part.extended;}
      if(part.total!==this.bytes.length||part.extended!==this.extended)return false;
      this.bytes.set(part.data,part.offset);this.received+=part.data.length;
      this.complete=this.received===this.bytes.length;return true;
     }
     static fromBytes(session,bytes,extended){
      if(!bytes.length||bytes.length>SPECTATOR_REPLAY_LIMITS.bytes)throw new RangeError('Invalid spectator replay length');
      const file=new SpectatorReplayTransfer(session);
      file.bytes=bytes;file.received=bytes.length;file.complete=true;file.extended=!!extended;
      return file;
     }
     *chunks(){
      if(!this.complete)return;
      for(let offset=0;offset<this.bytes.length;offset+=SPECTATOR_REPLAY_LIMITS.chunk){
       const data=this.bytes.subarray(offset,offset+SPECTATOR_REPLAY_LIMITS.chunk),wire=new Uint8Array(20+data.length),v=new DataView(wire.buffer);
       wire.set([0xe9,1,Number(this.extended),0]);v.setUint32(4,parseInt(this.session.slice(8),16),true);v.setUint32(8,parseInt(this.session.slice(0,8),16),true);
       v.setUint32(12,this.bytes.length,true);v.setUint32(16,offset,true);wire.set(data,20);yield wire;
      }
     }
    }

    function shareSpectatorReplay(state, heap, data, size, extended) {
        const session = state?.spectatorSession?.session;
        if (!session || state.closed || !state.retainSpectatorHistory || state.localPlayer !== 0 ||
            size <= 0 || size > SPECTATOR_REPLAY_LIMITS.bytes || data < 0 || data + size > heap.length ||
            state.sharedReplaySession === session) return;
        const file = SpectatorReplayTransfer.fromBytes(session, heap.slice(data, data + size), extended);
        const chunks = file.chunks(), deadline = Date.now() + 15000;
        state.sharedReplaySession = session;
        const flush = () => {
            state.replayTimer = null;
            if (state.closed || state.spectatorSession?.session !== session || Date.now() > deadline) return;
            if (state.relay?.readyState === WebSocket.OPEN && state.relay.bufferedAmount <= SPECTATOR_REPLAY_LIMITS.chunk &&
                (!state.flushSpectatorSession || state.flushSpectatorSession())) {
                const next = chunks.next();
                if (next.done) return;
                try { state.relay.send(next.value); } catch { return; }
            }
            state.replayTimer = setTimeout(flush, 16);
        };
        state.replayTimer = setTimeout(flush, 0);
    }
    // END generated replay-sender
    shareSpectatorReplay(globalThis.__eaglerPeerTransport, HEAPU8, data, size, extended);
});

EM_JS(int, eagler_peer_take_spectator_session, (unsigned *words), {
    const state = globalThis.__eaglerPeerTransport, session = state?.pendingSpectatorSession;
    if (state?.route !== 'spectator' || !session) return 0;
    HEAPU32[words >>> 2] = parseInt(session.session.slice(8), 16);
    HEAPU32[(words >>> 2) + 1] = parseInt(session.session.slice(0, 8), 16);
    HEAPU32[(words >>> 2) + 2] = session.seed;
    state.pendingSpectatorSession = null;
    return 1;
});

EM_JS(int, eagler_peer_has_spectators, (), {
    return (globalThis.__eaglerPeerTransport?.spectatorCount || 0) > 0 ? 1 : 0;
});

EM_JS(int, eagler_peer_spectator_state, (), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.closed || state.spectatorStopped || !state.relay ||
        state.relay.readyState >= WebSocket.CLOSING) return -1;
    return state.relay.readyState === WebSocket.OPEN ? 1 : 0;
});

EM_JS(void, eagler_peer_stop_spectators, (int graceful), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state || state.closed || state.spectatorStopped || state.localPlayer !== 0) return;
    state.spectatorStopped = true;
    state.spectatorCount = 0;
    // Never close a socket here: relay may carry player input too. The small
    // terminal marker is sent ONCE even under backpressure. RTC signaling can
    // notify the server without waiting behind a blocked spectator upload.
    try {
        if (!graceful && state.route === 'rtc') state.sendSignal?.({type: 'spectator-stop', generation: state.spectatorSession?.generation});
    } catch {}
    try {
        if (state.relay?.readyState === WebSocket.OPEN)
            state.relay.send(new Uint8Array([0xe8, 0x53, 0x54, 0x4f, 0x50, 1]));
    } catch {}
});

EM_JS(int, eagler_peer_poll_size, (), {
    const state = globalThis.__eaglerPeerTransport;
    const packet = state?.received?.[state.receivedHead || 0];
    return packet ? packet.byteLength : 0;
});

EM_JS(int, eagler_peer_poll_source, (), {
    const state = globalThis.__eaglerPeerTransport;
    return state?.received?.[state.receivedHead || 0]?.rtcPeer ?? -1;
});

EM_JS(int, eagler_peer_poll_copy, (unsigned char *out, int capacity), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state) return 0;
    const head = state.receivedHead || 0;
    const packet = state.received?.[head];
    if (!packet || packet.byteLength > capacity) return 0;
    HEAPU8.set(packet, out);
    state.received[head] = undefined;
    state.receivedHead = head + 1;
    if (typeof state.receivedBytes === 'number') state.receivedBytes -= packet.byteLength;
    // Compact only occasionally. Normal polling is O(1), while a peer that
    // wakes from a long Restart stall no longer pays Array.shift()'s repeated
    // whole-array moves for every queued control/input packet.
    if (state.receivedHead >= 256 && state.receivedHead * 2 >= state.received.length) {
        state.received = state.received.slice(state.receivedHead);
        state.receivedHead = 0;
    } else if (state.receivedHead >= state.received.length) {
        state.received.length = 0;
        state.receivedHead = 0;
    }
    return packet.byteLength;
});

EM_JS(double, eagler_peer_buffered_amount, (int lane), {
    const state = globalThis.__eaglerPeerTransport;
    if (!state) return 0;
    if (state.route === 'relay') return lane === 0 ? Number(state.relay?.bufferedAmount || 0) : 0;
    let total = 0;
    for (const peer of state.peers.values()) {
        if (lane !== 2) total += Number(peer.inputDc?.bufferedAmount || 0);
        if (lane !== 1) total += Number(peer.controlDc?.bufferedAmount || 0);
    }
    return total;
});

EM_JS(void, eagler_peer_copy_error, (char *out, int capacity), {
    if (capacity <= 0) return;
    const bytes = new TextEncoder().encode(globalThis.__eaglerPeerTransport?.error || String());
    const count = Math.min(bytes.byteLength, capacity - 1);
    HEAPU8.set(bytes.subarray(0, count), out);
    HEAPU8[out + count] = 0;
});

EM_JS(void, eagler_peer_copy_mode, (char *out, int capacity), {
    if (capacity <= 0) return;
    const bytes = new TextEncoder().encode(globalThis.__eaglerPeerTransport?.route || 'connecting');
    const count = Math.min(bytes.byteLength, capacity - 1);
    HEAPU8.set(bytes.subarray(0, count), out);
    HEAPU8[out + count] = 0;
});

#if defined(__wasi__) && defined(EAGLER_WASI_BROWSER_PEER) && !defined(__EMSCRIPTEN__)
#undef EM_JS
#endif
