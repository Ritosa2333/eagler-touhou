// One lower-seat coordinator per pair. Serial 0 is the existing direct PC.
// Both ends keep their own samples. Only completed pairs enter the ranking.
export function createMeshPeerRoute(options) {
    const {primary, servers, localPlayer, peerId} = options;
    const leader = localPlayer < peerId;
    const now = options.now || (() => performance.now());
    const count = 300, windowMs = 15000;
    const paths = new Map();
    const open = path => path && !path.closed && path.inputDc?.readyState === 'open' &&
        path.controlDc?.readyState === 'open';
    const send = (kind, path, extra) => options.send({kind, serial:path.surveySerial, ...extra});
    const name = path => !path ? null : path.node ? 'turn-' + path.node : 'direct';
    const report = () => options.changed?.({active:name(active), standby:name(spare), phase,
        paths:[...paths.values()].map(p => ({serial:p.surveySerial, node:name(p), ready:usable(p),
            local:p.local, remote:p.remote, score:p.score, sent:p.sentAt.length, received:p.received.size}))});
    let adaptive, timer, phase = 'connecting', deadline = Infinity;
    let active = null, spare = null, target = null, offer = null;
    let serial = servers.length, retryNode = 0, refillAt = Infinity, refreshing = null;
    let changingAt = 0, better = null, betterSince = 0, faultAt = null, nextHealth = 0;
    const usable = path => open(path) && path.proven && path.otherReady && now() - path.lastReply < 5500;
    const ranked = () => [...paths.values()].filter(p => usable(p) && Number.isFinite(p.score))
        .sort((a,b) => a.score - b.score || a.node - b.node);
    function register(path, id, node) {
        Object.assign(path, {surveySerial:id, node, path:node ? 'turn' : 'direct',
            sentAt:[], received:new Set(), replies:new Set(), rtts:[], nextProbe:0,
            lastReply:-Infinity, lastBeat:-Infinity, lastInput:now(), lastSend:-Infinity,
            outgoing:0, incoming:0, peerCount:0, priorReceived:0, badWindows:0});
        paths.set(id, path);
        return path;
    }
    register(primary, 0, 0);

    function retire(path) {
        if (!path || path.closed) return;
        path.closed = true;
        paths.delete(path.surveySerial);
        try { path.pc.close(); } catch {}
    }
    function negotiate(path, action) {
        path.task = path.task.then(() => path.closed ? null : action()).catch(() => {
            if (path !== active) retire(path);
        });
    }
    function addTurn(id, node) {
        let pc;
        try {
            pc = new RTCPeerConnection({iceServers:[servers[node-1]], iceTransportPolicy:'relay'});
        } catch { return null; }
        const path = register({pc, task:Promise.resolve(), ice:[]}, id, node);
        adaptive.attachCandidate(path);
        function attach(dc) {
            const kind = dc.label === options.inputLabel ? 'input' : dc.label === options.controlLabel ? 'control' : null;
            if (!kind || path[kind+'Dc'] || path.closed) { dc.close(); return; }
            path[kind+'Dc'] = dc;
            dc.binaryType = 'arraybuffer';
            dc.onmessage = event => { if (!path.closed) adaptive.deliver(path, kind, event.data); };
            dc.onclose = () => { if (!path.closed && active === path) recover(); };
        }
        pc.onicecandidate = event => {
            if (event.candidate && !path.closed) send('signal', path, {candidate:event.candidate});
        };
        if (leader) {
            attach(pc.createDataChannel(options.controlLabel, {ordered:true}));
            attach(pc.createDataChannel(options.inputLabel, {ordered:false, maxRetransmits:0}));
            negotiate(path, async () => {
                await pc.setLocalDescription(await pc.createOffer());
                if (!path.closed) send('signal', path, {description:pc.localDescription});
            });
        } else pc.ondatachannel = event => attach(event.channel);
        return path;
    }
    async function signal(path, data) {
        const {pc} = path;
        if (data.candidate) {
            if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
            else if (path.ice.length < 64) path.ice.push(data.candidate);
        } else if (!pc.remoteDescription && data.description?.type === (leader ? 'answer' : 'offer')) {
            await pc.setRemoteDescription(data.description);
            if (!leader) {
                await pc.setLocalDescription(await pc.createAnswer());
                if (!path.closed) send('signal', path, {description:pc.localDescription});
            }
            for (const candidate of path.ice.splice(0)) await pc.addIceCandidate(candidate);
        }
    }

    function write(path, value) {
        if (!open(path) || path.inputDc.bufferedAmount > 16384) return false;
        try { path.inputDc.send(value); return true; } catch { return false; }
    }
    function intercept(path, kind, data) {
        if (kind !== 'input') return false;
        if (typeof data !== 'string') {
            if (data?.byteLength) { path.incoming++; path.lastInput = now(); }
            return false;
        }
        if (data.length > 20) return true;
        const id = Number(data.slice(1)), time = now();
        if (!Number.isSafeInteger(id) || id < 0) return true;
        switch (data[0]) {
        case 'p':
            if (id < count) { path.received.add(id); write(path, 'r' + id); }
            break;
        case 'r':
            if (id < path.sentAt.length && !path.replies.has(id)) {
                path.replies.add(id);
                path.rtts.push(time - path.sentAt[id]);
                path.lastReply = time;
            }
            break;
        case 'h': write(path, 'y' + id); break;
        case 'y':
            if (id === path.lastBeat) {
                path.lastReply = time;
                path.latency = Math.ceil(time - id);
                if (path === active && phase === 'settled' && usable(spare)) {
                    path.slow = path.latency > 1.25 * spare.latency + 30 ? (path.slow || 0) + 1 : 0;
                    if (path.slow === 3) suggest();
                }
            }
            break;
        case 'n':
            if (id > path.peerCount) {
                const sent = id - path.peerCount, got = path.incoming - path.priorReceived;
                path.badWindows = got < sent * .9 ? path.badWindows + 1 : 0;
                path.peerCount = id;
                path.priorReceived = path.incoming;
                if (path === active && phase === 'settled' && path.badWindows === 2) suggest();
            }
        }
        return true;
    }
    function measure(path, time) {
        if (!open(path)) return;
        if (!path.nextProbe) path.nextProbe = time;
        for (let i = 0; i < 3 && path.sentAt.length < count && time >= path.nextProbe; i++) {
            if (!write(path, 'p' + path.sentAt.length)) break;
            path.sentAt.push(time);
            path.nextProbe = Math.max(time - 48, path.nextProbe) + (path.sentAt.length < 10 ? 15 : 24);
            if (path.sentAt.length === count) {
                path.finished = time;
                send('survey', path);
            }
        }
        if (!path.proven && path.rtts.length >= 8 && path.received.size >= 8) {
            path.proven = true;
            send('ready', path);
        }
        if (!path.local && path.finished && path.peerFinished &&
            time >= Math.max(path.finished,path.peerFinished) + 800 &&
            path.rtts.length >= 120 && path.received.size >= 120) {
            let burst = 0, run = 0;
            for (let i = 0; i < count; i++) {
                run = path.received.has(i) ? 0 : run + 1;
                burst = Math.max(run, burst);
            }
            const samples = path.rtts.slice().sort((a,b) => a-b);
            const percentile = q => Math.ceil(samples[Math.ceil(q * samples.length)-1]);
            path.local = {med:percentile(.5), p95:percentile(.95), miss:count-path.received.size, burst};
            send('quality', path, path.local);
            score(path);
        }
    }
    function score(path) {
        if (!path.local || !path.remote) return;
        const both = [path.local, path.remote];
        const losses = both.map(x => x.miss / count);
        path.score = Math.round(Math.max(...both.map(x => (x.med+x.p95)/2)) +
            3000*Math.max(...losses) + 1000*Math.min(...losses) + 16*Math.max(0,...both.map(x => x.burst-1)));
        report();
    }

    function switchTo(path, time) {
        if (!target && path !== active && usable(path) && adaptive.handoff(path)) {
            target = path;
            changingAt = time;
            options.onStatus?.();
            return true;
        }
        return false;
    }
    function choose(time) {
        if (target) {
            if (time - changingAt > 2300 && adaptive.cancelBeforeCommit(target)) {
                target.lastReply = -Infinity;
                target = null;
                offer = null;
                options.onStatus?.();
            }
            return;
        }
        const order = ranked();
        if (faultAt !== null) {
            const rescue = order.find(p => p !== active) || [...paths.values()].find(p => p !== active && usable(p));
            if (rescue) switchTo(rescue, time);
            return;
        }
        if (phase !== 'survey') return;
        const best = order[0];
        if (time >= deadline) {
            if (best && best !== active) { switchTo(best, time); return; }
            // A surviving unmeasured path can carry the game if none qualified.
            // It never displaces a measured path or takes the standby slot.
            const runner = order.find(p => p !== active);
            send('settle', active, {standby:runner?.surveySerial ?? null});
            settle(runner);
        } else if (best && best !== active && active.score >= best.score + 12) {
            if (better !== best) { better = best; betterSince = time; }
            else if (time - betterSince >= 1200) switchTo(best, time);
        } else better = null;
    }
    function settle(runner) {
        phase = 'settled';
        spare = runner || null;
        refreshing = null;
        for (const path of paths.values()) if (path !== active && path !== spare) retire(path);
        refillAt = Infinity;
        report();
    }
    function maintain(time) {
        if (target) return;
        if (spare && !usable(spare)) {
            send('retire', spare);
            retire(spare);
            spare = null;
            refillAt = time;
            retryNode = 0;
            offer = null;
            options.onStatus?.();
            report();
        }
        if (spare) return;
        if (refreshing) {
            if (usable(refreshing)) {
                spare = refreshing;
                refreshing = null;
                send('settle', active, {standby:spare.surveySerial});
                report();
            } else if (time >= refillAt) {
                send('retire', refreshing);
                retire(refreshing);
                refreshing = null;
                refillAt = time + 5000;
            }
        } else if (time >= refillAt) {
            const nodes = servers.map((_, i) => i+1).filter(node => node !== active.node);
            if (retryNode >= nodes.length) return;
            const node = nodes[retryNode++];
            refillAt = time + 8000;
            refreshing = addTurn(++serial, node);
            if (refreshing) send('refill', refreshing, {node});
        }
    }
    function recover() {
        if (phase === 'closed') return false;
        if (!active) return true;
        if (faultAt === null) {
            faultAt = now();
            if (!leader) send('fault', active);
        }
        return true;
    }
    function suggest() {
        if (offer || target || !usable(spare) || faultAt !== null) return;
        if (!leader) { send('request', active); return; }
        offer = spare;
        send('suggest', spare);
        options.onStatus?.();
    }
    function selected(path) {
        const previous = active;
        active = path;
        if (spare === path) spare = previous;
        target = better = offer = faultAt = null;
        path.lastInput = now();
        path.lastSend = -Infinity;
        path.badWindows = path.slow = 0;
        options.onStatus?.();
        report();
    }
    function tick() {
        if (phase === 'closed') return;
        const time = now();
        for (const path of paths.values()) {
            if (!open(path)) continue;
            if (phase !== 'settled' || (path === refreshing && !path.proven)) measure(path, time);
            if ((phase === 'settled' || path.finished) && time - path.lastBeat >= 2000) {
                path.lastBeat = Math.floor(time);
                write(path, 'h' + path.lastBeat);
            }
            if (leader && !active && usable(path)) {
                send('initial', path);
                adaptive.selectInitial(path);
            }
        }
        if (active) {
            adaptive.retryCommit();
            if (time >= nextHealth) {
                nextHealth = time + 250;
                if (!open(active) || (time - active.lastSend < 500 && time - active.lastInput > 1250 &&
                    time - active.lastReply > 2200)) recover();
                if (faultAt !== null && open(active) && active.lastInput > faultAt && !target) faultAt = null;
                if (faultAt !== null && time - faultAt > 7000) {
                    faultAt = null;
                    options.failed('RTC peer recovery timed out');
                }
                if (phase === 'settled' && leader) maintain(time);
            }
            if (leader) choose(time);
        }
        if (phase !== 'closed') timer = setTimeout(tick, phase === 'settled' && !refreshing && !target ? 200 : 16);
    }
    function message(data) {
        if (phase === 'closed' || !data) return;
        const {kind, node, serial:id} = data;
        if (kind === 'refill' && !leader && phase === 'settled' && !refreshing &&
            id > serial && Number.isInteger(node) && node > 0 && node <= servers.length && node !== active.node) {
            serial = id;
            refreshing = addTurn(id, node);
            return;
        }
        const path = paths.get(id);
        if (!path) return;
        if (kind === 'signal' && id > 0) negotiate(path, () => signal(path, data));
        if (kind === 'ready') path.otherReady = true;
        if (kind === 'survey') path.peerFinished ??= now();
        if (kind === 'quality' && !path.remote && [data.med,data.p95,data.miss,data.burst].every(
            n => Number.isInteger(n) && n >= 0 && n <= windowMs) &&
            data.med <= data.p95 && data.miss <= count - 120 && data.burst <= data.miss) {
            path.remote = {med:data.med,p95:data.p95,miss:data.miss,burst:data.burst};
            score(path);
        }
        if (leader) {
            if (kind === 'fault' && path === active) recover();
            if (kind === 'request' && path === active) suggest();
            if (kind === 'confirm' && path === offer) switchTo(path, now());
        } else {
            if (kind === 'initial' && !active && path.proven) adaptive.selectInitial(path);
            if (kind === 'settle' && active) {
                // Commit uses the new DC. The settle message may overtake it via Relay.
                if (active === path) settle(paths.get(data.standby));
                else path.settleAfterCommit = data;
            }
            if (kind === 'retire' && path !== active) {
                if (refreshing === path) refreshing = null;
                if (spare === path) spare = offer = null;
                retire(path);
                options.onStatus?.();
                report();
            }
            if (kind === 'suggest' && path === spare && usable(path)) {
                offer = path;
                options.onStatus?.();
            }
        }
    }
    return {
        bind(route) {
            adaptive = route;
            servers.forEach((_, i) => addTurn(i+1, i+1));
            tick();
        },
        start() {
            if (phase !== 'connecting') return;
            phase = 'survey';
            deadline = now() + windowMs;
            report();
        },
        selected(path) {
            selected(path);
            if (path.settleAfterCommit) {
                message(path.settleAfterCommit);
                delete path.settleAfterCommit;
            }
        },
        ready: () => !!active && open(active),
        intercept, message, recover,
        recovering: () => faultAt !== null,
        sent(path) {
            path.lastSend = now();
            if (++path.outgoing % 60 === 0) write(path, 'n' + path.outgoing);
        },
        status() {
            if (!offer || !usable(offer)) return null;
            return {switching:!!target, from:name(active), to:name(offer),
                fromMs:active.latency ?? active.local?.p95, toMs:offer.latency ?? offer.local?.p95 ?? 0};
        },
        confirm() {
            if (!offer || !usable(offer)) return false;
            if (leader) return switchTo(offer, now());
            send('confirm', offer);
            return true;
        },
        close() {
            phase = 'closed';
            clearTimeout(timer);
            for (const path of paths.values()) if (path !== primary) retire(path);
            paths.clear();
        },
    };
}
