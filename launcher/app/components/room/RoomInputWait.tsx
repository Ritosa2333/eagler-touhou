import {CircleAlert, Clock3, Send} from 'lucide-react';
import {useLocale} from '../../i18n';
import type {RoomOwnerSnapshot} from '../../services/multiplayer-room';
import type {BrowserSessionSnapshot} from '../../session/browser-session';
import {Button} from '../../ui/controls';
import './room-input-wait.css';

export function RoomInputWait({room, state, onExit}: {
  room: RoomOwnerSnapshot;
  state: BrowserSessionSnapshot;
  onExit(): void;
}) {
  const {t} = useLocale();
  const {runtime} = state;
  const {inputWait} = room;
  // Relay can already be back in the lobby while this seat retries its
  // decision. Only the original requester can retain that state.
  const receipt = room.room?.phase === 'lobby' && (inputWait === 'sending' || inputWait === 'failed');
  if (!inputWait || (room.room?.phase !== 'running' && !receipt) || room.seat === null || !state.playerOpen ||
      !runtime?.launched || runtime.runtimeVariant !== 'multiplayer' || runtime.spectator ||
      state.replayViewer || state.th09NetworkOverlayOpen) return null;

  const sending = inputWait === 'sending';
  const failed = inputWait === 'failed';
  const Icon = failed ? CircleAlert : sending ? Send : Clock3;
  return <div className="room-input-wait" data-state={inputWait}>
    <span role="status">
      <Icon aria-hidden="true"/>
      {t(failed ? 'room.inputWaitFailed' : sending ? 'room.inputWaitSending' : 'room.inputWaitWaiting')}
    </span>
    <Button size="sm" disabled={sending} onClick={onExit}>{t('room.inputWaitExit')}</Button>
  </div>;
}
