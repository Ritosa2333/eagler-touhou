import {SPECTATOR_REPLAY_LIMITS, SpectatorReplayTransfer} from '../contracts/spectator-replay.mjs';

export function acceptSpectatorReplay(state, wire, prefix) {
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

export function shareSpectatorReplay(state, heap, data, size, extended) {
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
