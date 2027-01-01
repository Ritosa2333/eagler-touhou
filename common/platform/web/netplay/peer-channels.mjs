export function createPeerChannels({createAdaptivePeerRoute, hostRouteControl, Module}) {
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
