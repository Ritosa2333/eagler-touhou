import type {MultiplayerRoomPorts} from './multiplayer-room';
import type {RuntimeRoomReturnContext} from './runtime';

export type RoomInputWaitState = 'waiting' | 'sending' | 'failed';

interface WaitingRun {
  roomInstance: string;
  serial: number;
  seat: number | null;
  players: number;
  live(terminalRoster?: boolean): RuntimeRoomReturnContext | null;
  send(message: Record<string, unknown>): boolean;
  changed(): void;
}

/** One original seat, one room run. The launcher and Relay number launches independently. */
export function createRoomInputWait(run: WaitingRun, ports: MultiplayerRoomPorts) {
  const later = ports.setTimeout ?? ((callback, delay) => setTimeout(callback, delay));
  const cancel = ports.clearTimeout ?? (timer => clearTimeout(timer));
  let state: RoomInputWaitState | undefined;
  let dialog: AbortController | undefined;
  let pending: {id: string; resolve(ok: boolean): void; timer?: ReturnType<typeof setTimeout>} | undefined;
  let first: number | undefined;
  let ended = false;

  function stop(ok: boolean) {
    dialog?.abort();
    dialog = undefined;
    if (pending?.timer !== undefined) cancel(pending.timer);
    pending?.resolve(ok);
    pending = undefined;
  }
  function close() {
    ended = true;
    state = undefined;
    stop(false);
  }
  function awaitingOwnReceipt() {
    return first === run.seat && (state === 'sending' || state === 'failed');
  }
  // The last gameplay socket may close before Relay can deliver our receipt.
  // Only this run's deciding seat can still be waiting in the terminal lobby.
  const currentRun = () => run.live(awaitingOwnReceipt());
  function observe(serial: unknown, waiting: unknown) {
    const current = run.live();
    if (ended || pending || awaitingOwnReceipt() || !current || run.seat === null || current.launchSerial !== serial ||
        typeof waiting !== 'boolean' || waiting === !!state) return;
    if (!waiting) stop(false);
    state = waiting ? 'waiting' : undefined;
    run.changed();
  }
  function originalSeat(seat: unknown): seat is number {
    return typeof seat === 'number' && Number.isInteger(seat) && seat >= 0 && seat < run.players;
  }
  function roster(seat: unknown) {
    if (ended || !originalSeat(seat) || first !== undefined && first !== seat) return;
    // A broadcast can arrive before the requester receives their own receipt.
    // The other players and viewers may have already lost the gameplay stream.
    first = seat;
    const current = run.live(true);
    if (!current) return;
    if (seat === run.seat) return awaitingOwnReceipt();
    close();
    ports.onTeamExit?.(current);
  }
  function receive(row: Record<string, unknown>) {
    if (!pending || !currentRun() || row.ok !== true || row.id !== pending.id ||
        row.roomInstance !== run.roomInstance || row.serial !== run.serial || !originalSeat(row.seat) ||
        first !== undefined && row.seat !== first) return;
    ended = true;
    state = undefined;
    stop(true);
    run.changed();
  }
  async function confirm() {
    const current = currentRun();
    if (!current || dialog || pending || ended || run.seat === null) return false;
    const owner = new AbortController();
    dialog = owner;
    const yes = await ports.decisions.askConfirmation({
      title: ports.translate('room.inputWaitTitle'),
      message: ports.translate('room.inputWaitDetail'),
      confirmText: ports.translate('room.inputWaitEnd'),
      cancelText: ports.translate('room.inputWaitContinue'),
      tone: 'danger', confirmOnEnter: false,
    }, owner.signal);
    if (dialog !== owner) return false;
    dialog = undefined;
    if (!yes || !state || ended || currentRun() !== current) return false;
    return new Promise<boolean>(resolve => {
      const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
      pending = {id, resolve};
      state = 'sending';
      run.changed();
      let attempts = 0;
      function transmit() {
        if (pending?.id !== id) return;
        if (currentRun() !== current) {
          close();
          run.changed();
          return;
        }
        if (attempts++ === 10) {
          stop(false);
          state = 'failed';
          run.changed();
          return;
        }
        pending.timer = later(transmit, 1000);
        try {run.send({type:'run-abandon', roomInstance:run.roomInstance, serial:run.serial, id});}
        catch {
          // The socket may close between checking it and sending. Keep the
          // same request and retry only while the original run is current.
        }
      }
      transmit();
    });
  }
  return {observe, roster, receive, close, get state() {return state;},
    request: () => state ? confirm() : undefined};
}
