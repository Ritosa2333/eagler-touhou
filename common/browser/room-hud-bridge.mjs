import {createMultiplayerQuickChatModel} from './multiplayer-quick-chat-model.mts';

/** Carry room snapshots and user actions across the Wasm boundary. */
export function createRoomHudBridge({module, versus = false, onReturn, clearKeys, heap = () => module.HEAPU8}) {
  let attachment = null, active = false, expanded = false, editor = null;
  let confirming = false, abandonment = null;
  let release, chat, roomSocket, round, nextSample = 0;
  const samples = new Map();
  const encode = new TextEncoder();
  const buffer = module._eagler_room_hud_buffer();

  // SDL's browser backend only receives keypress. IMEs and software keyboards
  // commit text through an editable element; ImGui still owns the draft.
  function beginEditing() {
    clearKeys();
    const input = document.createElement('input');
    editor = input;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.autocapitalize = 'off';
    input.maxLength = 500;
    input.setAttribute('aria-label', 'Chat');
    input.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px';
    const commit = () => {
      if (editor !== input || !input.value) return;
      const bytes = encode.encode(input.value.slice(0, 500));
      const memory = heap();
      memory.set(bytes, buffer);
      memory[buffer + bytes.length] = 0;
      module._eagler_room_hud_text(buffer);
      input.value = '';
    };
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) event.stopPropagation();
    });
    input.addEventListener('keypress', event => event.stopPropagation());
    input.addEventListener('input', event => { if (!event.isComposing) commit(); });
    input.addEventListener('compositionend', commit);
    document.body.append(input);
    input.focus({preventScroll:true});
  }

  function endEditing() {
    const input = editor;
    editor = null;
    if (!input) return;
    const restore = document.activeElement === input;
    input.remove();
    if (restore) module.canvas.focus({preventScroll:true});
  }

  function publish() {
    if (!active) return;
    const {context, registered, entries, muted, slots} = chat.getSnapshot();
    const {seats, language} = context;
    module._eagler_room_hud_begin(round, Number(registered));
    for (const [index,seat] of seats.entries()) {
      if (!seat?.name) continue;
      const name = encode.encode(seat.name);
      if (name.length > 512) continue;
      heap().set(name, buffer);
      module._eagler_room_hud_name(index, buffer, name.length);
    }
    for (const [slot, id] of slots.entries()) {
      const bytes = encode.encode(id);
      if (bytes.length > 64) continue;
      heap().set(bytes, buffer);
      module._eagler_room_hud_favorite(slot, buffer, bytes.length);
    }
    for (const entry of entries) {
      if (entry.delivery || entry.rating || muted.includes(entry.clientId)) continue;
      const name = encode.encode(entry.name || (entry.spectator ? '观战' : 'P' + (entry.seat + 1)));
      const body = encode.encode(language === 'en' ? entry.phrase.en : entry.phrase.zh);
      if (!name.length || name.length > 512 || !body.length || body.length > 2048) continue;
      const memory = heap();
      memory.set(name, buffer);
      memory.set(body, buffer + name.length);
      module._eagler_room_hud_message(buffer, name.length, buffer + name.length, body.length, entry.expiredInGame ? 0 : -1);
    }
    module._eagler_room_hud_commit();
  }

  function updateLink(transport, seat, peer, summary) {
    const loss = peer?.adaptive?.activeProbeLossPermille?.() ?? -1;
    let route = transport.route === 'relay' ? 'relay' : 'rtc';
    let rtt = -1, variation = -1;
    if (transport.disconnected || transport.isRecovering?.()) route = '重连中';
    else if (summary) {
      route = summary.nat4 ? 'nat4' : summary.path === 'turn' &&
        peer.adaptive?.activeRelayMode() === 'swarm' ? 'Swarm' : summary.path;
      let history = samples.get(seat);
      if (!history || history.pc !== peer.pc || history.pair !== summary.pairId) {
        history = {pc:peer.pc, pair:summary.pairId, values:[]};
        samples.set(seat, history);
      }
      rtt = summary.rtt;
      if (rtt >= 0) {
        const values = history.values;
        values.push(rtt);
        if (values.length > 20) values.shift();
        if (values.length >= 3) {
          const sorted = [...values].sort((a,b) => a-b);
          variation = sorted[Math.floor((values.length-1)*.95)] - sorted[Math.floor((values.length-1)/2)];
        }
      }
    } else samples.delete(seat);
    const bytes = encode.encode(route);
    heap().set(bytes, buffer);
    module._eagler_room_hud_peer(seat,buffer,bytes.length,rtt,variation,loss);
  }

  async function sampleLink(socket, transport, seat) {
    const peer = transport.peers.get(seat), pc = peer?.pc;
    const summary = transport.route === 'rtc' && pc
      ? await transport.selectedCandidateSummary(pc,true).catch(() => null) : null;
    if (socket !== roomSocket || !active || transport !== globalThis.__eaglerPeerTransport ||
        transport.closed || transport.peers.get(seat)?.pc !== pc) return;
    updateLink(transport, seat, peer, summary);
  }

  // The local wait prompt belongs to the running game. Chat additionally
  // needs an acknowledged handoff and can disappear while gameplay survives.
  function attach(url, serial) {
    if (!attachment && module.FS.analyzePath('/unifont.otf').exists) {
      module._eagler_room_hud_open(Number(versus));
      attachment = {url, serial, transport:globalThis.__eaglerPeerTransport, netplayUrl:module.eaglerOptions?.netplayUrl};
    }
    return attachment;
  }

  function returnToRoom(owner) {
    queueMicrotask(() => { if (attachment === owner) onReturn(); });
  }

  // A chat handoff can succeed for an old relay or for a different launch.
  // Waiting and the eventual team decision must refer to the same game.
  function currentGame(owner) {
    const {seat,roomInstance,transport,netplayUrl,serial} = owner;
    if (!owner.supported || !owner.running || !Number.isSafeInteger(serial) || serial < 1 ||
        !transport || transport !== globalThis.__eaglerPeerTransport ||
        transport.localPlayer !== seat || transport.closed || transport.disconnected ||
        transport.failed || transport.relayReleased) return;
    const options = module.eaglerOptions;
    if (options?.netplayMode !== 'lan' || options.netplaySpectator || options.replayViewer ||
        options.netplayPlayer !== seat || netplayUrl !== options.netplayUrl) return;
    const params = new URL(owner.url).searchParams;
    const member = params.get('member'), room = params.get('room');
    if (!params.get('lobby')?.trim() || !member?.trim() || !room?.trim() ||
        !params.get('roomInstance')?.trim() || params.get('roomInstance') !== roomInstance) return;
    let game;
    try { game = new URL(netplayUrl).searchParams; } catch { return; }
    if (game.get('room') !== room || game.get('roomInstance') !== roomInstance || game.get('member') !== member ||
        game.get('run') !== String(serial) || game.get('player') !== String(seat) || game.has('spectator')) return;
    return transport;
  }

  // An ordinary menu return says nothing about the fate of the other seats.
  // A roster may report the decision before this request's receipt arrives.
  function abandon(owner) {
    if (!owner.supported || !owner.running || !owner.roomInstance) {
      module._eagler_room_hud_abandon_failed?.();
      return;
    }
    const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
    owner.abandonRequested = true;
    const request = abandonment = {id};
    let attempts = 0;
    const message = JSON.stringify({type:'run-abandon',roomInstance:owner.roomInstance,serial:owner.serial,id});
    function send() {
      if (abandonment !== request || attachment !== owner) return;
      if (attempts++ === 10) {
        abandonment = null;
        module._eagler_room_hud_abandon_failed?.();
        return;
      }
      request.timer = setTimeout(send,1000);
      if (active && owner.supported && roomSocket?.readyState === WebSocket.OPEN) {
        try { roomSocket.send(message); } catch { /* Retry after the game regains its room socket. */ }
      }
    }
    send();
  }

  function disconnect() {
    release?.();
    roomSocket = release = null;
    if (!active) return;
    active = expanded = false;
    chat.dispose();
    chat = null;
    samples.clear();
    nextSample = 0;
    module._eagler_room_hud_begin(0,0);
    module._eagler_room_hud_commit();
    delete module.sendRoomHudChat;
    endEditing();
  }

  function close() {
    disconnect();
    if (!attachment) return;
    clearTimeout(abandonment?.timer);
    abandonment = null;
    confirming = false;
    attachment = null;
    module._eagler_room_hud_close();
  }

  // Listen from construction: Relay sends state before confirming the handoff.
  // The lobby may observe this same socket but owns neither the game view nor its sends.
  function openRoomSocket(url, serial) {
    // A dropped lobby may resume the same run. Keep the prompt and timer,
    // but do not send on a replacement until its seat and handoff are verified.
    if (attachment?.abandonRequested && !attachment.acknowledged && attachment.url === url && attachment.serial === serial) disconnect();
    else close();
    const socket = roomSocket = new WebSocket(url);
    attach(url,serial);
    const params = new URL(url).searchParams;
    const room = params.get('room'), localClientId = params.get('lobby');
    let state, supported = false;
    function context() {
      const seats = state?.seats;
      if (state?.startSerial !== serial || !Array.isArray(seats)) return null;
      const localSeat = seats.findIndex(s => s?.clientId === localClientId);
      if (localSeat < 0 || attachment?.seat !== undefined &&
          (attachment.seat !== localSeat || attachment.roomInstance !== state.roomInstance)) return null;
      return {room, serial, seats, localClientId, localSeat, spectators:state.spectators,
        visible:true, connected:true, runtimeHud:true, language:document.documentElement.lang};
    }
    function originalSeat(index) {
      return Number.isInteger(index) && index >= 0 && index < attachment.playerCount;
    }
    // Signaling can be offline while the game still owns the room. A decision
    // by another seat ends the original RTC run just like peer-disconnected.
    // The requesting seat still needs its own matching receipt.
    function applyTeamExit(first = state.abandonedBy) {
      if (!originalSeat(first)) return;
      const {seat} = attachment;
      const local = first === seat, peer = state.seats[first], peerId = peer?.clientId;
      if (!local && peer !== null && (typeof peerId !== 'string' || !peerId.trim() || peerId === localClientId)) return;
      const transport = currentGame(attachment);
      if (!transport || first >= transport.playerCount) return;
      if (local) {
        if (!attachment.abandonRequested || transport.gameplayStopped ||
            (transport.route !== 'rtc' && transport.route !== 'relay')) return;
        transport.stopGameplayForAbandonment?.();
      } else if (transport.route === 'rtc') transport.fail?.(`RTC peer P${first + 1} disconnected`,false);
    }
    function receive(event) {
      let row;
      try {row = JSON.parse(event.data);} catch {return;}
      if (row?.type === 'state') {
        state = row.room;
        if (row.roomDirectory) supported = row.roomDirectory.runAbandon === true;
        if (active) {
          const next = context();
          if (!next) return close();
          attachment.running = state.phase === 'running';
          attachment.supported = supported;
          applyTeamExit();
          chat.update(next);
        }
      } else if (row?.type === 'room-handoff-result' && row.ok) {
        if (row.owner !== 'game' || row.serial !== serial) return close();
        const initial = context();
        if (!initial) return close();
        if (active || !attach(url,serial)) return;
        Object.assign(attachment,{seat:initial.localSeat,roomInstance:state.roomInstance,supported,running:state.phase === 'running'});
        // The first confirmer can leave before we reconnect. Receipts name
        // seats in the original run, even after the lobby changes size.
        const count = state.playerCount ?? initial.seats.length;
        attachment.playerCount ??= Number.isInteger(count) && count >= 2 && count <= initial.seats.length ? count : 0;
        round = serial;
        chat = createMultiplayerQuickChatModel({
          timers:globalThis,
          voice() {}, // The lobby mirror already plays incoming phrases.
          send(message) {
            if (roomSocket === socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
          },
        });
        module.sendRoomHudChat = (run,action,text) => {
          if (roomSocket !== socket || run !== serial || !active) return;
          if (action === 0) chat.sendPhrase(text);
          if (action === 1) chat.sendText(text);
        };
        active = true;
        chat.subscribe(publish);
        chat.update(initial);
        applyTeamExit();
      } else if (active && abandonment && row?.type === 'run-abandon-result') {
        if (!supported || row.ok !== true || row.id !== abandonment.id || row.serial !== serial ||
            row.roomInstance !== attachment.roomInstance || attachment.netplayUrl !== module.eaglerOptions?.netplayUrl ||
            !originalSeat(row.seat) ||
            state.abandonedBy !== undefined && state.abandonedBy !== row.seat) return;
        if (row.seat === attachment.seat) applyTeamExit(row.seat);
        clearTimeout(abandonment.timer);
        abandonment = null;
        attachment.acknowledged = true;
        returnToRoom(attachment);
      } else if (active && row && typeof row.type === 'string') {
        chat.receive(row);
      }
    }
    socket.addEventListener('message',receive);
    socket.addEventListener('close',disconnect);
    release = () => {
      socket.removeEventListener('message',receive);
      socket.removeEventListener('close',disconnect);
    };
    return socket;
  }

  return Object.freeze({
    openRoomSocket, close,
    get active() {return active;},
    get canWaitForPeer() {
      if (!active || !attachment || roomSocket?.readyState !== WebSocket.OPEN || attachment.acknowledged) return false;
      const transport = currentGame(attachment);
      return !!transport && !transport.gameplayStopped && attachment.seat < attachment.playerCount &&
        transport.playerCount === attachment.playerCount && (transport.route === 'rtc' || transport.route === 'relay');
    },
    ownsKey(event) {
      // SDL receives DOM keyboard events in the bubble phase, after the game mapper.
      return confirming || active && (editor !== null || /^Alt(Left|Right)$/.test(event.code) ||
        expanded && /^(Digit[1-9]|ArrowLeft|ArrowRight|Escape)$/.test(event.code));
    },
    frame() {
      const owner = attachment;
      if (!owner) return;
      const action = module._eagler_room_hud_return_requested();
      if (!abandonment && !owner.acknowledged) {
        if (action === 2) abandon(owner);
        else if (action === 1 || action === true) returnToRoom(owner);
      }
      const input = module._eagler_room_hud_input();
      if (input === 3 && !confirming) clearKeys();
      confirming = input === 3;
      if (!active) return;
      const transport = globalThis.__eaglerPeerTransport;
      if (transport && !transport.closed && performance.now() >= nextSample) {
        nextSample = performance.now() + 1000;
        for (let i = 0; i < transport.playerCount; i++)
          if (i !== transport.localPlayer) void sampleLink(roomSocket,transport,i);
      }
      if (input && !confirming && !expanded) clearKeys();
      expanded = input !== 0;
      const typing = input === 2;
      if (typing && !editor) beginEditing();
      if (!typing && editor) endEditing();
    },
  });
}
