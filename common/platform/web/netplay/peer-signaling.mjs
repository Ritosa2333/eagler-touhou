export function createPeerSignaling({relay, signalUrl}) {
    return {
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
            if (this.closed || this.disconnected || this.relayReleased || this.route === 'relay' || this.signal?.readyState === WebSocket.OPEN || this.signal?.readyState === WebSocket.CONNECTING) return;
            const socket = new WebSocket(signalUrl.href);
            this.signal = socket;
            if (this.route === 'rtc' && this.rtcReplaceCapable) {
                this.signalConnectTimer = setTimeout(() => {
                    this.signalConnectTimer = null;
                    if (this.signal === socket && socket.readyState === WebSocket.CONNECTING) socket.close();
                }, 2500);
            }
            socket.onopen = () => {
                if (this.signal !== socket || this.closed) return;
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
                } else if (message.type === 'peer-join') {
                    this.ensurePeer(Number(message.player)).catch(error => this.sendSignal({ type: 'rtc-failed', error: String(error) }));
                } else if (message.type === 'signal') {
                    this.signalTasks = this.signalTasks.then(() => this.closed || this.disconnected ? null : this.handleSignal(message)).catch(error => {
                        if (!this.route) this.sendSignal({ type: 'rtc-failed', error: String(error) });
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
                            rtcRouteSurvey:this.canSurveySwarm()});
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
                    this.signalTasks = this.signalTasks.then(() => this.closed ? null : this.replaceRtcTransport(message)).catch(error => {
                        this.sendSignal({type:'rtc-replace-failed', generation:this.rtcGeneration});
                        this.fail(`RTC transport replacement error: ${error}`);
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
                }
            };
            socket.onerror = () => {
                if (!this.route && this.relay?.readyState !== WebSocket.OPEN) this.fail('WebRTC signaling unavailable', false);
            };
            socket.onclose = () => {
                if (this.signal !== socket) return;
                clearTimeout(this.signalConnectTimer);
                this.signalConnectTimer = null;
                this.signal = null;
                if (this.closed) return;
                if (this.route === 'rtc') this.scheduleSignalReconnect();
                else if (!this.route && this.relay?.readyState !== WebSocket.OPEN) this.fail('WebRTC signaling unavailable', false);
            };
        },
        openRelay() {
            if(this.closed || this.disconnected || this.relayReleased)return;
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
                    if(message?.type==='route' && (message.mode==='rtc'||message.mode==='relay'||message.mode==='failed'))this.setRoute(message.mode);
                }else if(!this.route || this.route==='relay')this.receiveBinary(event.data);
            };
            socket.onerror=()=>{if(this.route==='relay' && this.relay===socket)this.fail('WebSocket relay error');};
            socket.onclose=event=>{
                if(this.closed || this.relay!==socket || this.route==='rtc')return;
                if(!this.route && this.signal?.readyState!==WebSocket.OPEN) {
                    this.fail('WebRTC connection unavailable', false);
                    return;
                }
                if(this.route!=='relay')return;
                // The relay retires a run when its stream closes. Reusing
                // that run would invent missing history; offer room return.
                this.fail(event.reason||'WebSocket relay session ended');
            };
        },
        // The run is complete for this seat: leave the relay's run while
        // the peer data channels keep answering the final input/ACK
        // exchange. Only the RTC route owns sockets the game no longer
        // needs; relay-routed gameplay keeps its lane until close().
        releaseRelayPresence() {
            if (this.closed || this.relayReleased || this.route !== 'rtc') return;
            this.relayReleased = true;
            if (this.signalReconnectTimer) { clearTimeout(this.signalReconnectTimer); this.signalReconnectTimer = null; }
            if (this.rtcHealthTimer) { clearInterval(this.rtcHealthTimer); this.rtcHealthTimer = null; }
            this.pendingSignals.length = 0;
            const signal = this.signal, relay = this.relay;
            this.signal = null;
            this.relay = null;
            try { signal?.close(1000, 'run complete'); } catch {}
            try { relay?.close(1000, 'run complete'); } catch {}
        },
        close() {
            this.closed = true;
            this.routeHud?.remove();
            this.closePreparedRtc();
            clearTimeout(this.rtcReplaceTimer);
            if (this.replayTimer != null) clearTimeout(this.replayTimer);
            this.replayTimer = null;
            if (this.signalReconnectTimer) clearTimeout(this.signalReconnectTimer);
            if (this.signalConnectTimer) clearTimeout(this.signalConnectTimer);
            if (this.rtcHealthTimer) clearInterval(this.rtcHealthTimer);
            try { this.signal?.close(1000, 'transport close'); } catch {}
            try { this.relay?.close(1000, 'transport close'); } catch {}
            for (const peer of this.peers.values()) {
                peer.adaptive?.close();
                this.clearPeerRecovery(peer);
                try { peer.inputDc?.close(); } catch {}
                try { peer.controlDc?.close(); } catch {}
                try { peer.pc?.close(); } catch {}
                try { peer.primary?.pc?.close(); } catch {}
            }
            this.peers.clear();
            this.received.length = 0;
            this.receivedHead = 0;
            this.receivedBytes = this.pendingReceivedBytes = this.pendingReceivedPackets = 0;
        },
    };
}
