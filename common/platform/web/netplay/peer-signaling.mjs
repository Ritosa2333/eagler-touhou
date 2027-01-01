export function createPeerSignaling({relay, signalUrl}) {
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
