import {Fragment, useEffect, useId, useRef, useState, type ReactElement} from 'react';
import {AlarmClock, Eye, Infinity as InfinityIcon, Music2, Plus} from 'lucide-react';
import {PRODUCT_GAMES, gameIdForProduct, multiplayerConfigForProduct} from '../../../src/contracts/product-catalog.mts';
import {
  directoryRoomState,
  directoryRoomCanEnter,
  directoryRoomSpectatorEntry,
  type DirectoryRoom,
  type DirectorySnapshot,
  type LobbyDirectoryService,
} from '../../services/lobby-directory';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {OverflowText} from '../../ui/overflow-text';
import {BookButton} from '../launcher/BookButton';
import {RoomTicket} from './RoomTicket';
import {DifficultyLabel} from '../room/DifficultyLabel';
import {RoomElapsed} from '../room/RoomElapsed';
import {ParticipantAvatar} from '../room/ParticipantAvatar';
import {RatingText} from '../room/RatingText';
import {RatingCardsContext, emptyRatingCards, type Rating, type RatingCards, type GameRatings} from '../../services/ratings';
import {CompetitionContext} from '../../models/competition-context';
import {competitiveGameForProduct, ratingGameForProduct, type CompetitiveGame} from '../../models/competitive-games';
import {directoryRoomKey, roomHeading} from './directory-room-rules';
import './directory-room-list.css';

export interface DirectoryRoomRowsProps {
  snapshot: DirectorySnapshot;
  service: LobbyDirectoryService;
  rooms?: readonly DirectoryRoom[];
  ticketHeading?: ReactElement;
  /** Rows created during main's first visual gate permanently skip arrival motion. */
  initialRows?: boolean;
  arrivals?: ReadonlySet<string>;
  exiting?: ReadonlySet<string>;
  ratings?: Readonly<Record<string, Rating>>;
  myRating?: Rating;
  cards?: RatingCards;
  ratingsByGame?: Partial<Record<CompetitiveGame, GameRatings>>;
}

export function DirectoryRoomRows({
  snapshot,
  service,
  rooms = snapshot.visibleRooms,
  ticketHeading,
  initialRows = false,
  arrivals,
  exiting,
  ratings,
  myRating,
  cards,
  ratingsByGame,
}: DirectoryRoomRowsProps) {
  return rooms.map(room => {
    const key = directoryRoomKey(room);
    const game = competitiveGameForProduct(room.product) ?? 'th09';
    const rated = ratingGameForProduct(room.product);
    const view = rated && ratingsByGame?.[rated];
    return (
      <CompetitionContext.Provider key={key} value={game}>
        <RatingCardsContext.Provider value={view?.cards ?? (rated === 'th09' ? cards : emptyRatingCards)}>
          <RoomRow
            room={room}
            ticketHeading={ticketHeading}
            snapshot={snapshot}
            service={service}
            ratings={view?.players ?? (rated === 'th09' ? ratings : undefined)}
            myRating={view?.mine ?? (rated === 'th09' ? myRating : undefined)}
            initial={initialRows}
            arriving={arrivals?.has(key) ?? false}
            exiting={exiting?.has(key) ?? false}
          />
        </RatingCardsContext.Provider>
      </CompetitionContext.Provider>
    );
  });
}

function DuelScore({seats}: Pick<DirectoryRoom, 'seats'>) {
  const {t, locale} = useLocale();
  const [left, right] = seats;
  const first = left?.stats?.wins ?? 0;
  const second = right?.stats?.wins ?? 0;
  const score = left && right ? `${first} : ${second}` : 'VS';
  const compact = Math.max(first, second) >= 1000;
  const formatter = compact ? new Intl.NumberFormat(locale, {notation: 'compact', maximumFractionDigits: 0}) : undefined;
  function scoreNumber(value: number) {
    if (!formatter) return value;
    const number = formatter.format(value);
    return number.length <= 4 ? number : value.toExponential(0).replace('e+', 'e');
  }

  return (
    <strong className="book-room-score" role="img" aria-label={`${t('th09.score')} ${score}`} title={score}
      data-compact={compact || undefined} data-versus={score === 'VS' || undefined}>
      <span className="book-room-score-value">{left && right ? `${scoreNumber(first)} : ${scoreNumber(second)}` : score}</span>
    </strong>
  );
}

function RoomRow({
  room, snapshot, service, ticketHeading, initial, arriving, exiting, ratings, myRating,
}: Pick<DirectoryRoomRowsProps, 'snapshot' | 'service' | 'ticketHeading' | 'ratings' | 'myRating'> & {
  room: DirectoryRoom;
  initial: boolean;
  arriving: boolean;
  exiting: boolean;
}) {
  const {t} = useLocale();
  const id = useId();
  const initiallyHiddenMotion = useRef(initial).current;
  const game = PRODUCT_GAMES[gameIdForProduct(room.product)];
  const duel = multiplayerConfigForProduct(room.product)?.gameplay === 'versus';
  const ratingGame = accountsEnabled && ratingGameForProduct(room.product);
  const {title, difficulty, rules, standard} = roomHeading(room, t);
  const state = directoryRoomState(room);
  const waitingSince = state === 'recruiting' ? room.createdAt : undefined;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (waitingSince === undefined) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waitingSince]);
  const waitingSeconds = waitingSince === undefined ? 0 : Math.max(0, Math.floor((now - waitingSince) / 1000));
  const waitTime = `${Math.floor(waitingSeconds / 60)}:${String(waitingSeconds % 60).padStart(2, '0')}`;
  const waitLabel = t('lobby.waitTime', {time: waitTime});
  const longWait = waitingSeconds >= 15 * 60;
  const showState = longWait || (ticketHeading && state !== 'recruiting');
  const statusLabel = t(longWait ? 'lobby.longWait' : `lobby.${state}`);
  const watchers = room.spectators > 0 ? t('th09.spectatorCount', {count: room.spectators}) : undefined;
  const running = room.phase !== 'lobby' && (duel || !!room.startedAt);
  const spectating = directoryRoomSpectatorEntry(room);
  const owned = snapshot.mine?.product === room.product && snapshot.mine.code === room.code;
  // Keep the last known action in place during refresh and background reconnects.
  const available = !snapshot.mine && !snapshot.leaving && directoryRoomCanEnter(room);
  const live = snapshot.connection === 'live';
  const disabled = !available || snapshot.loading || !live;
  const joining = available && !spectating && (live || snapshot.loading);
  const action = t(owned ? 'directory.mine' : spectating ? 'multiplayer.spectate' : joining ? 'lobby.join' : 'directory.paused');
  const entry = t(spectating ? 'multiplayer.joinSpectator' : 'lobby.joinRoom');
  const joinAtSeat = !ticketHeading && joining && room.seats.some(seat => !seat);
  const status = (
    <span id={ticketHeading ? `${id}-facts` : undefined}
      className={showState ? 'lobby-room-state' : 'lobby-room-state sr-only'} data-state={state}>{statusLabel}</span>
  );
  const entryButton = (
    <BookButton variant="unstyled" className={ticketHeading ? "lobby-join pass-stub" : "lobby-join"}
      data-entry={spectating ? 'spectate' : 'join'}
      data-at-seat={joinAtSeat || undefined}
      aria-busy={available && snapshot.loading || undefined}
      disabled={disabled}
      aria-label={`${disabled ? action : entry} ${game.title} #${room.code}`}
      aria-describedby={`${id}-title ${id}-players ${id}-facts${ticketHeading ? ` ${id}-details` : ''}`}
      title={snapshot.mine ? t('lobby.conflict') : undefined}
      onClick={() => service.joinRoom(room.product, room.code)}
    >
      {ticketHeading ? <>
        <span className="pass-action">{joining && <Plus size={17} aria-hidden="true"/>}{action}</span>
        {status}
      </> : joinAtSeat ? <>
        <span className="lobby-seat" data-empty="true" aria-hidden="true"><Plus/></span>
        <span className="lobby-seat-name">{action}</span>
      </> : <span className="lobby-entry-caption">{action}</span>}
    </BookButton>
  );

  const track = room.listeningTrack && [room.listeningTrack.name, room.listeningTrack.artist].filter(Boolean).join(' - ');
  const music = track && <span className="lobby-room-music">
    <Music2 aria-hidden="true"/>
    {ticketHeading ? <span>{track}</span> : <OverflowText autoScroll>{track}</OverflowText>}
  </span>;
  const details = <>
    {watchers && <span className="lobby-room-watchers" role="img" aria-label={watchers} title={watchers}>
      <Eye aria-hidden="true"/>{ticketHeading ? room.spectators : watchers}
    </span>}
    {running && <span className="lobby-room-duration">
      <AlarmClock aria-hidden="true"/>
      <RoomElapsed compact={!!ticketHeading} phase={room.phase} startedAt={room.startedAt}
        elapsedMinutes={duel && !room.startedAt ? Math.max(...room.seats.map(seat => seat?.stats?.minutes ?? 0)) : undefined}/>
    </span>}
    {waitingSince !== undefined && <span className="lobby-room-duration">
      <AlarmClock aria-hidden="true"/>
      {ticketHeading ? <span role="timer" aria-label={waitLabel}>{waitTime}</span> : waitLabel}
    </span>}
  </>;
  const code = <span className="lobby-room-code">#{room.code}</span>;
  const info = (
    <h3 id={`${id}-title`}>
      {difficulty && <DifficultyLabel className="lobby-difficulty" name={difficulty}/>}
      {title && <bdi className="lobby-room-name" data-custom={room.roomName ? true : undefined}>{title}</bdi>}
      {!ticketHeading && code}
      {!!rules.length && <span className={standard ? 'lobby-room-rules sr-only' : 'lobby-room-rules'}>
        {standard ? <span className="lobby-room-rules-standard">{rules[0]}</span> : ticketHeading
          ? rules.map(rule => <span key={rule}>{rule}</span>) : rules.join(' / ')}
      </span>}
      {ticketHeading && music}
    </h3>
  );
  const players = (
    <fieldset className="lobby-party"
      aria-label={t('lobby.count', {players: room.players, capacity: room.capacity})}>
      <div className="lobby-seats" id={`${id}-players`} data-duel={duel || undefined} data-capacity={room.capacity}>
        {room.seats.map((seat, index) => {
          const control = seat?.controlMode ? t(`multiplayer.control.${seat.controlMode}`) : '';
          const label = t(!seat ? 'lobby.seatEmpty' : !seat.online ? 'lobby.seatOffline' :
            seat.ready ? 'lobby.seatReady' : 'lobby.seatWaiting', {
            seat: index + 1, name: seat?.name || seat?.initial || '?',
          }) + (control ? ` | ${control}` : '');
          // Only legacy duel seats without a public name field use the machine label.
          const name = (seat?.name ?? (duel ? seat?.machineSign || seat?.initial : '')) || `P${index + 1}`;
          const profile = seat?.profile;
          const rating = ratingGame && profile ? ratings?.[profile.username] : undefined;
          const games = ratingGame && profile
            ? profile.competitions?.[ratingGame]?.games ?? (ratingGame === 'th09' ? profile.th09?.games : undefined)
            : undefined;
          // biome-ignore lint/suspicious/noArrayIndexKey: A numbered seat is the slot identity even when its occupant changes.
          return <Fragment key={index}>
            {duel && index === 1 && <DuelScore seats={room.seats}/>}
            {seat ? <ParticipantAvatar className="lobby-public-player" data-empty="false"
              profile={profile} name={name} title={label} aria-label={label}>
              {image => <>
                <span className="lobby-avatar">
                  <span className="lobby-seat" data-ready={String(seat.ready)} data-offline={String(!seat.online)}>
                    {image}
                  </span>
                  {seat.controlMode && <span className="lobby-seat-control" data-mode={seat.controlMode}
                    aria-hidden="true" title={control}>
                    {seat.controlMode === 'cheat' && <><i>v</i><sub><InfinityIcon/></sub></>}
                  </span>}
                </span>
                <span className="lobby-seat-text">
                  <OverflowText className="lobby-seat-name" data-long={name.length >= 10 || undefined}>{name}</OverflowText>
                  {(rating || games !== undefined) && <span className="book-room-duel-summary" data-side={index}>
                    <RatingText compact player={rating} mine={myRating} games={games}/>
                  </span>}
                </span>
              </>}
            </ParticipantAvatar> : <span className="lobby-public-player" data-empty="true">
              {joinAtSeat ? entryButton : <>
                <span className="lobby-seat" data-empty="true" role="img" aria-label={label}><Plus aria-hidden="true"/></span>
                <span className="lobby-seat-name">{t('directory.vacantSeat')}</span>
              </>}
            </span>}
          </Fragment>;
        })}
      </div>
    </fieldset>
  );

  return (
    <li
      className={`lobby-room-row${initiallyHiddenMotion ? ' lobby-room-initial' : ''}${arriving && !exiting ? ' lobby-room-arriving' : ''}${exiting ? ' lobby-room-exiting' : ''}`}
      inert={exiting || undefined}
      aria-hidden={exiting || undefined}
      data-key={directoryRoomKey(room)}
      data-state={state}
      data-long-wait={longWait || undefined}
      data-listening={room.listeningTrack ? '' : undefined}
    >
      {ticketHeading ? <RoomTicket
        heading={ticketHeading}
        details={<span className="pass-details" id={`${id}-details`}>{code}{details}</span>}
        info={info} players={players} action={entryButton}
      /> : <>
        <div className="lobby-room-title">
          {info}
          {!joinAtSeat && entryButton}
        </div>
        {players}
        <div className="lobby-room-facts" id={`${id}-facts`}>{status}{details}{music}</div>
      </>}
    </li>
  );
}
