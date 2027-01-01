// Keep each launch grant separate from the serializable game options and
// the agreement shared by peers. Only the original player can consume it.
const launches = new WeakMap();

export function bindRoomWait(options, {game, netplayWaitOnInputLoss, launchSerial}, emit) {
    launches.delete(options);
    if (netplayWaitOnInputLoss !== true || !Number.isSafeInteger(launchSerial) || launchSerial < 1 ||
        !/^th0[1-4]$/.test(game) || options.netplaySpectator || options.multiplayerPreflight || options.replayViewer) return;
    const {netplayUrl, netplayPlayer:seat, netplayPlayerCount:players} = options;
    if (!Number.isInteger(seat) || seat < 0 || seat >= players ||
        !(players === 2 || players === 3 && game !== 'th03')) return;
    const url = new URL(netplayUrl), query = url.searchParams;
    const room = query.get('room'), run = query.get('run'), prefix = game + 'mp-';
    if (!['ws:', 'wss:'].includes(url.protocol) || !room?.startsWith(prefix) ||
        !/^\d{4,8}$/.test(room.slice(prefix.length)) || !/^[1-9]\d*$/.test(run) || !Number.isSafeInteger(Number(run)) ||
        !query.get('roomInstance')?.trim() || !query.get('member')?.trim() || query.get('player') !== String(seat) ||
        query.has('spectator') || query.has('lobby') ||
        query.has('pc98Native') && (game === 'th04' || query.get('pc98Native') !== '1')) return;
    launches.set(options, {netplayUrl, seat, players, mixed:query.has('pc98Native'),
        notify:netplayInputWaiting => emit({event:'runtime-info', launchSerial, netplayInputWaiting})});
}

function consume(options, mixed) {
    const grant = launches.get(options);
    launches.delete(options);
    if (grant?.mixed === mixed && grant.netplayUrl === options.netplayUrl &&
        grant.seat === options.netplayPlayer && grant.players === options.netplayPlayerCount &&
        !options.netplaySpectator && !options.multiplayerPreflight && !options.replayViewer) return grant.notify;
}

// Mixed rooms already measure the stall in the shared session channel.
export function takeNativeRoomWait(options) {
    return consume(options, true);
}

export function takeRoomWait(options) {
    const notify = consume(options, false);
    if (!notify) return;
    let since, waiting = false;
    return (stalled, now = performance.now()) => {
        if (!stalled) since = undefined;
        else since ??= now;
        const next = since !== undefined && now - since >= 15000;
        if (next !== waiting) {
            waiting = next;
            notify(next);
        }
    };
}
