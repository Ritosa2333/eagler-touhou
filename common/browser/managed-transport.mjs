import {createManagedMesh, managedRouteStatus, managedSignalUrl} from './managed-peer-mesh.mjs';
import {InputTransport, createInputChannel, acceptInputChannel} from './input-transport.mjs';

// The Launcher owns membership. This adapter only owns one immutable run's
// gameplay and signaling sockets, using the main relay's selected route.
export function createManagedTransport(options, roles, fail, game, environment = globalThis) {
  const label = `${game.toLowerCase()}-inputs`;
  const local = options.netplayPlayer, count = options.netplayPlayerCount;
  if (![2,3].includes(count) || !Number.isInteger(local) || local < 0 || local >= count) throw Error('联机座位无效');
  const base = new URL(options.netplayUrl);
  if (!['ws:','wss:'].includes(base.protocol) || !base.searchParams.get('member') || !base.searchParams.get('run')) throw Error('缺少主项目房间会话');
  base.searchParams.set('player', String(local)); base.searchParams.set('players', String(count));
  let data, signal, route = null, closed = false, rtcFailed = false, rtcReported = false;
  let earlyBytes = 0, timeout, signalRetry;
  let endTask,endResolve,endReject,endTimer,endGrace,localEnded=false;
  const endSeen=new Set(),endAck=new Set();
  let abortTask,abortResolve,abortTimer;
  const abortAck=new Set();
  const peers = new Map(), early = [], encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true});
  const fatal = error => { if (!closed) {
    if(localEnded&&endSeen.size===peers.size&&endAck.size===peers.size){clearTimeout(endTimer);clearTimeout(endGrace);endReject=null;endResolve?.();return;}
    status.failed=true;status.error=String(error.message||error);close(); fail(error instanceof Error ? error : Error(String(error)));
  } };
  const guard = fn => (...args) => { if (!closed) try { const result = fn(...args); result?.catch?.(fatal); } catch (error) { fatal(error); } };
  const control = message => { if (!closed && signal?.readyState === 1) signal.send(JSON.stringify(message)); };
  function close() {
    if (closed) return; closed = true;status.disconnected=true;status.closeRouteSwitch();clearTimeout(timeout);clearTimeout(signalRetry);
    clearTimeout(endTimer);clearTimeout(endGrace);endReject?.(Error('本局网络在结束确认前关闭'));endReject=null;
    clearTimeout(abortTimer);abortResolve?.();
    for (const peer of peers.values()) {
      peer.channel.readyState = 'closed'; peer.channel.onclose?.();
      peer.rtc?.close(); peer.pc?.close();
    }
    early.length = 0; earlyBytes = 0;
    for (const socket of [data, signal]) if (socket) { socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null; socket.close(); }
  }
  function fallback() {
    if (closed || route || rtcFailed) return;
    rtcFailed = true; control({type:'rtc-failed'});
  }
  function relayControl(peer,message){
    if(data?.readyState!==1)return false;
    const bytes=encoder.encode(JSON.stringify(message)),packet=new Uint8Array(bytes.length+2);
    packet.set([0xe7,peer.id]);packet.set(bytes,2);data.send(packet);return true;
  }
  // Failure notices use the authenticated relay even on RTC, so missing input
  // fences cannot hide the reason when a native engine has already aborted.
  function abortControl(peer,text){
    const message=JSON.parse(text);
    if(message.type==='eagler-run-aborted'){
      if(typeof message.reason!=='string'||!message.reason||message.reason.length>512)throw Error('无效异常退出通知');
      relayControl(peer,{type:'eagler-run-abort-ack'});
      if(!abortTask)fatal(Error(`P${peer.id+1} 的 ${game} 发生错误，本局已停止：${message.reason}`));
      return true;
    }
    if(message.type==='eagler-run-abort-ack'){
      abortAck.add(peer.id);if(abortAck.size===peers.size)abortResolve?.();return true;
    }
    return false;
  }
  function abort(reason){
    if(abortTask)return abortTask;if(closed)return Promise.resolve();
    abortTask=new Promise(resolve=>{abortResolve=resolve;abortTimer=setTimeout(resolve,500);});
    const message={type:'eagler-run-aborted',reason:String(reason?.message??reason).slice(0,512)||`${game} runtime error`};
    for(const peer of peers.values())try{relayControl(peer,message);}catch{}
    return abortTask.finally(()=>{clearTimeout(abortTimer);close();});
  }
  function deliver(peer, text) {
    if (typeof text !== 'string' || encoder.encode(text).length > 16382) throw Error('同步消息过大');
    if(abortControl(peer,text))return;
    if (!route || peer.channel.readyState !== 'open') {
      earlyBytes += encoder.encode(text).length;
      if (early.length >= 512 || earlyBytes > 262144) throw Error('开局接收队列已满');
      early.push([peer,text]); return;
    }
    const message=JSON.parse(text);
    if(message.type==='eagler-run-ended'){
      endSeen.add(peer.id);peer.channel.send(JSON.stringify({type:'eagler-run-end-ack'}));checkEnd();return;
    }
    if(message.type==='eagler-run-end-ack'){endAck.add(peer.id);checkEnd();return;}
    peer.channel.onmessage?.({data:text});
  }
  function checkEnd(){
    if(!localEnded||endSeen.size!==peers.size||endAck.size!==peers.size||endGrace)return;
    // Every native engine has now confirmed its exit. Leave time for the
    // reliable acknowledgements to drain before either document is retired.
    endGrace=setTimeout(()=>{clearTimeout(endTimer);endReject=null;endResolve?.();},200);
  }
  function finish(){
    if(endTask)return endTask;
    if(closed||!route)return Promise.reject(Error('本局网络未就绪'));
    endTask=new Promise((resolve,reject)=>{endResolve=resolve;endReject=reject;endTimer=setTimeout(()=>reject(Error('等待全员结束确认超时')),10000);});
    localEnded=true;
    for(const peer of peers.values())peer.channel.send(JSON.stringify({type:'eagler-run-ended'}));
    checkEnd();return endTask;
  }
  function selected(mode, reason) {
    if (mode === 'failed') throw Error(reason || 'WebRTC 连接失败');
    if (!['rtc','relay'].includes(mode) || (route && route !== mode)) throw Error('无效网络路由');
    if (route) return;
    if (mode === 'rtc' && [...peers.values()].some(peer => peer.rtc?.readyState !== 'open')) throw Error('直连通道未就绪');
    route = mode; clearTimeout(timeout);
    environment.__eaglerNetplayTransport=mode;environment.__eaglerNetplayPath=mode;
    for (const peer of peers.values()) {
      if (mode === 'relay') { peer.rtc?.close(); peer.pc?.close(); }
      else peer.mesh?.start();
      peer.channel.readyState = 'open'; peer.channel.onopen?.();
    }
    for (const [peer,text] of early.splice(0)) deliver(peer,text);
    earlyBytes = 0;
  }
  function checkRtc() {
    if (!rtcReported && !rtcFailed && [...peers.values()].every(peer => peer.rtc?.readyState === 'open')) {
      rtcReported = true; control({type:'rtc-ready'});
    }
  }
  function attach(peer, rtc) {
    if (peer.rtc) throw Error('重复直连通道'); peer.rtc = rtc;
    rtc.onopen = checkRtc;
    rtc.onmessage = guard(event => { if (!route || route === 'rtc') deliver(peer,event.data); });
    rtc.onerror = () => route === 'rtc' ? fatal(Error('直连通道失败')) : fallback();
    rtc.onclose = () => { if (route === 'rtc') fatal(Error('直连通道已关闭')); else if (!route) fallback(); };
  }
  async function description(peer, value) {
    await peer.pc.setRemoteDescription(value);
    for (const candidate of peer.candidates.splice(0)) await peer.pc.addIceCandidate(candidate);
    if (value.type === 'offer') {
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      control({type:'signal',to:peer.id,description:peer.pc.localDescription.toJSON()});
    }
  }
  async function setupRtc(message) {
    if (!environment.RTCPeerConnection) { fallback(); return; }
    const iceServers = Array.isArray(message.iceServers) ? message.iceServers : [];
    for (const peer of peers.values()) {
      const pc = peer.pc = new environment.RTCPeerConnection({iceServers, ...(options.netplayPreferTurn ? {iceTransportPolicy:'relay'} : {})});
      pc.onicecandidate = guard(event => { if (event.candidate) control({type:'signal',to:peer.id,candidate:event.candidate.toJSON()}); });
      if (message.rtcMesh) {
        attach(peer, createManagedMesh({peer, localPlayer:local, InputTransport, servers:message.meshServers, signal:control, environment, status}));
      } else {
        pc.onconnectionstatechange = () => { if (['failed','closed'].includes(pc.connectionState)) { if (route === 'rtc') fatal(Error('玩家直连断开')); else if (!route) fallback(); } };
        pc.ondatachannel = guard(event => acceptInputChannel(pc,event.channel,label,rtc => attach(peer,rtc)));
      }
      if (local < peer.id && message.peers?.includes(peer.id)) offer(peer);
    }
    if (message.route) selected(message.route, message.reason);
  }
  function offer(peer) {
    if (peer.offered || !peer.pc || route) return;
    peer.offered = true;
    if (!peer.rtc) attach(peer,createInputChannel(peer.pc,label));
    peer.chain = peer.chain.then(async () => {
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      control({type:'signal',to:peer.id,description:peer.pc.localDescription.toJSON()});
    }).catch(fallback);
  }
  for (let id = 0; id < count; id++) if (id !== local) {
    const peer = {id, candidates:[], chain:Promise.resolve(),get inputOpen(){return this.channel.readyState==='open';},get controlOpen(){return this.channel.readyState==='open';}};
    peer.channel = {
      label, readyState:'connecting',
      get bufferedAmount() { return route === 'rtc' ? peer.rtc?.bufferedAmount ?? 0 : data?.bufferedAmount ?? 0; },
      get transportStats() { return route === 'rtc' ? peer.rtc?.transportStats : {route:'relay'}; },
      send(text) {
        if (closed || this.readyState !== 'open') throw Error('数据通道未打开');
        const bytes = encoder.encode(text);
        if (bytes.length > 16382 || this.bufferedAmount > 262144) throw Error('同步发送积压');
        if (route === 'rtc') peer.rtc.send(text);
        else { const packet = new Uint8Array(bytes.length+2); packet.set([0xe7,id]); packet.set(bytes,2); data.send(packet); }
      },
      close() { if (this.readyState === 'closed') return; this.readyState='closed'; peer.rtc?.close(); peer.pc?.close(); },
    };
    peers.set(id,peer);
  }
  const status={peers,...managedRouteStatus(peers,environment),disconnected:false,failed:false,error:'',get relay(){return data;},get rtcReadySent(){return rtcReported;}};
  function connectSignal() {
    const url = managedSignalUrl(base,options);
    signal = new environment.WebSocket(url);
    signal.onerror = fallback;
    signal.onclose = event => {
      // Once the route is live, signaling carries negotiation, not player input.
      const replaced = event.code === 1000 && event.reason === 'signaling reconnected';
      if (!route || replaced || event.code === 1008 || event.code >= 4000) {
        fatal(Error(event.reason || '本局网络连接已关闭'));
        return;
      }
      signalRetry = setTimeout(connectSignal,1000);
    };
    signal.onmessage = guard(event => {
      const message = JSON.parse(event.data);
      if (message.type === 'peers') {
        if (!route) return setupRtc(message).catch(fallback);
        return;
      }
      if (message.type === 'peer-join') { const peer=peers.get(message.player); if (peer && local<peer.id) offer(peer); return; }
      if (message.type === 'route') return selected(message.mode, message.reason);
      if (message.type === 'error') throw Error(message.error);
      if (message.type === 'rtc-mesh') return peers.get(message.from)?.mesh?.message(message.data);
      if (message.type === 'signal') {
        const peer = peers.get(message.from); if (!peer || !peer.pc || route === 'relay') return;
        peer.chain = peer.chain.then(async () => {
          if (closed || route === 'relay') return;
          if (message.description) await description(peer,message.description);
          if (message.candidate) { if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(message.candidate); else peer.candidates.push(message.candidate); }
        }).catch(fallback);
      }
    });
  }
  return {status,
    beginSpectatorSession(message){if(data?.readyState!==1)throw Error('Spectator upload socket unavailable');data.send(JSON.stringify(message));},
    sendSpectator(payload){if(data?.readyState!==1||data.bufferedAmount>512*1024)throw Error('Spectator upload is behind');const bytes=new Uint8Array(payload.length+1);bytes[0]=0xe8;bytes.set(payload,1);data.send(bytes);},
    stopSpectator(){if(data?.readyState===1)data.send(new Uint8Array([0xe8,0x53,0x54,0x4f,0x50,1]));},
    channelFor(role) { const peer=peers.get(roles.indexOf(role)); if (!peer) throw Error('未知玩家'); return peer.channel; },
    connect() {
      if (data || closed) throw Error('重复连接');
      data = new environment.WebSocket(base); data.binaryType = 'arraybuffer';
      connectSignal();
      data.onmessage = guard(event => {
        if (typeof event.data === 'string') { const message=JSON.parse(event.data); if (message.type==='route') selected(message.mode,message.reason); else if(message.type==='error') throw Error(message.error); return; }
        const packet = new Uint8Array(event.data), peer = peers.get(packet[1]);
        // 0xe6 is added by the authenticated main relay, never by the sender.
        if (packet.length<3 || packet[0]!==0xe6 || !peer) throw Error('同步消息来源无效');
        const text=decoder.decode(packet.subarray(2));
        if(route==='rtc'){abortControl(peer,text);return;}
        deliver(peer,text);
      });
      data.onerror = fallback;
      data.onclose = () => { if (route !== 'rtc') fatal(Error('本局网络连接已关闭')); };
      timeout=setTimeout(() => fatal(Error('等待主项目网络路由超时')),45000);
    }, close, finish, abort,
  };
}
