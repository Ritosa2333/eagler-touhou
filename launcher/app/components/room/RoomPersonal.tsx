import {Input} from '../../ui/input';
import {Button as UiButton} from '../../ui/controls';
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Link} from 'react-router';
import type {RoomOwnerSnapshot, MultiplayerRoomService} from '../../services/multiplayer-room';
import {useLocale} from '../../i18n';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {accountsEnabled} from '../../release-features';
import {useAccountSession} from '../../services/account-session';
import {roomPresentation} from './presentation';
import {RoomPacketLoss} from './RoomPacketLoss';
import {RoomLoadoutFields} from './RoomLoadoutFields';
import {RoomLoadoutGuide} from './RoomLoadoutGuide';
import {RoomLoadoutPortraits} from './RoomLoadoutPortraits';
import {RoomLoadoutArrow} from './RoomLoadoutArrow';
import {roomLoadoutFieldConfig} from '../../models/room-loadout-fields';
import type {RoomNetworkPresentation} from './types';
export function RoomPersonal({state, service, network, assetUrl, th09NetworkOverlayOpen, hidden}: {state: RoomOwnerSnapshot; service: Pick<MultiplayerRoomService, 'setDisplayName' | 'changeLoadout' | 'standUp' | 'checkGame' | 'setStartupRoute' | 'setPreferTurn'>; network: Pick<RoomNetworkPresentation, 'loss' | 'lossReady' | 'testLoss'>; assetUrl(path: string): string; th09NetworkOverlayOpen: boolean; hidden: boolean}) {
  const {locale,t} = useLocale(), {room, gameId, loadout, label, config} = roomPresentation(state, t)!;
  const fields = roomLoadoutFieldConfig(gameId, config);
  const {state:account} = useAccountSession(accountsEnabled);
  const member = account.status === 'member' ? account.user : null;
  const roomMember = state.seat == null ? room.spectators?.find(entry => entry.clientId === state.localClientId) : room.seats?.[state.seat];
  const memberName = roomMember?.profile?.username === member?.username.toLowerCase() ? roomMember?.name || member?.name : member?.name;
  const input = useRef<HTMLInputElement>(null), edited = useRef(false), latest = useRef(service); latest.current = service;
  const moderated = !member && !!state.nickname, moderatedRef = useRef(moderated); moderatedRef.current = moderated;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {if (!moderated || hidden) return; const timer=setInterval(()=>setClock(Date.now()),60000);return()=>clearInterval(timer);},[moderated,hidden]);
  const queued = state.nickname?.status === 'queued';
  const pending = queued || state.nickname?.status === 'reviewing', locked = !!state.nickname && state.nickname.nextChangeAt > clock;
  const statusKey = locked && state.nickname?.attemptsLeft === 0 ? 'nickname.exhausted' : state.nickname ? `nickname.${state.nickname.status}` as const : 'nickname.idle';
  const detail = queued ? t('nickname.queuedHint') : locked ? t('nickname.nextChange',{time:new Date(state.nickname!.nextChangeAt).toLocaleString(undefined,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}) : state.nickname?.attemptsLeft === 1 ? t('nickname.oneRetry') : state.nickname?.status === 'approved' && state.nickname.name ? t('nickname.firstApproved') : state.nickname?.status === 'idle' ? t('nickname.briefHint') : '';
  const draft = state.nickname?.pendingName || state.displayName;
  const save = useCallback(() => {if (input.current) input.current.value = latest.current.setDisplayName(input.current.value);}, []);
  const commit = useCallback(() => {if (!moderatedRef.current) save();}, [save]);
  useEffect(() => {
    if (member) return;
    const node = input.current;
    node?.addEventListener('change', commit);
    return () => node?.removeEventListener('change', commit);
  }, [commit, member]);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    if (field.value === draft && state.nickname?.status === 'approved') edited.current = false;
    if ((!moderated || !edited.current) && document.activeElement !== field) field.value = draft;
  }, [draft, moderated, state.nickname?.status]);
  const editor = <label className="mp-name-editor" id="mpNameEditor"><span>{t('multiplayer.name')}</span><Input ref={input} id="mpDisplayName" type="text" maxLength={12} autoComplete="off" placeholder={t('multiplayer.namePlaceholder')} aria-label={t('multiplayer.nameAria')} title={t(moderated ? 'nickname.hint' : 'multiplayer.nameEditableHint')} defaultValue={draft} onChange={() => {if (moderated) edited.current = true;}} onBlur={commit}/></label>;
  const arrow = (id: string, previous: boolean) => (config.inGameSelection || config.inGameCharacterSelection) ? null : <RoomLoadoutArrow id={id} previous={previous} assetUrl={assetUrl} label={t(previous ? 'multiplayer.previousCharacter' : 'multiplayer.nextCharacter')} onClick={() => service.changeLoadout(previous ? -1 : 1)}/>;
  const showLoadoutGuide = room.synced && room.phase === 'lobby' && state.seat != null && !state.spectatorRequested &&
    !config.inGameSelection && !config.inGameCharacterSelection;
  return <div className="mp-room-body" data-room-panel="personal" hidden={hidden}>
    {member ? <div className="room-personal-account">
      <strong>{memberName}</strong>
      <UiButton asChild variant="action" size="sm">
        <Link to={withUiLanguage('/u/' + encodeURIComponent(member.username) + '#edit', locale)} target="_blank" rel="noopener" discover="none">
          {t('room.editAccountNickname')}
        </Link>
      </UiButton>
    </div> : moderated ? <div className="mp-nickname-editor" data-status={state.nickname!.status}>
      {editor}
      <UiButton variant="primary" id="mpNicknameSave" className="lobby-button" type="button" disabled={!state.connected || locked || pending} onClick={save}>{t(queued ? 'nickname.submitted' : state.nickname!.status === 'reviewing' ? 'nickname.reviewing' : 'nickname.save')}</UiButton>
      <div className="mp-nickname-review" id="mpNicknameStatus" role="status"><strong>{t(statusKey)}</strong>{detail && <span>{detail}</span>}</div>
    </div> : editor}
    <section className="mp-spectator" id="mpUnseatedNote" hidden={room.synced === true && state.seat != null}>
      <div className="mp-spectator-title">{t(!room.synced ? 'multiplayer.connectingRoom' : state.spectatorRequested ? 'multiplayer.spectatorSeat' : 'multiplayer.notSeated')}</div>
      <div className="mp-spectator-hint">{t(!room.synced ? 'multiplayer.syncingState' : state.spectatorRequested ? 'multiplayer.waitSpectatorStream' : 'multiplayer.chooseSeatOrSpectate')}</div>
      {!fields.loadoutFields && <div className="mp-spectator-loadout" hidden={!room.synced || state.spectatorRequested}><div className="mp-local-character" aria-hidden="true" hidden={config.inGameSelection || config.inGameCharacterSelection}><span id="mpLocalCharacterGlyph">{loadout.glyph}</span></div><div className="mp-local-copy"><strong>{t('multiplayer.you')}</strong><span id="mpLocalLoadoutLabel" hidden={config.inGameSelection || config.inGameCharacterSelection}>{label(state.preferredLoadout)}</span></div><div className="mp-local-actions">{arrow('mpLoadoutPrev', true)}{arrow('mpLoadoutNext', false)}</div></div>}
    </section>
    <div className="mp-local-player" id="mpLocalPlayer" hidden={!room.synced || state.seat == null}>
      <UiButton className="mp-stand-button" id="mpStandUp" type="button" onClick={service.standUp}>{t('multiplayer.leaveSeat')}</UiButton>
      {!fields.loadoutFields && <>
        {showLoadoutGuide && <RoomLoadoutGuide game={gameId} loadout={loadout}/>}
        <div className="mp-seated-loadout">
          {arrow('mpLoadoutPrevSeat', true)}
          <span id="mpLocalRoleLabel" className="mp-seated-loadout-value" hidden={config.inGameSelection || config.inGameCharacterSelection}>
            <RoomLoadoutPortraits game={gameId} character={loadout.character}/>
            {label(state.preferredLoadout)}
          </span>
          {arrow('mpLoadoutNextSeat', false)}
        </div>
      </>}
    </div>
    {fields.loadoutFields && <>
      <RoomLoadoutFields game={gameId} config={fields} state={state} service={service} assetUrl={assetUrl}/>
      {showLoadoutGuide && <RoomLoadoutGuide game={gameId} loadout={loadout}/>}
    </>}
    <UiButton className="mp-game-check-button" id="mpCheckGame" type="button" hidden={state.seat == null || th09NetworkOverlayOpen} disabled={state.seat == null || !!room.phase && room.phase !== 'lobby' || state.ready || state.checkBusy || state.launchBusy} onClick={() => {void service.checkGame();}}>{t(state.checkBusy ? 'multiplayer.checkingGame' : 'multiplayer.checkGame')}</UiButton>
    <RoomPacketLoss state={state} network={network} service={service}/>
  </div>;
}
