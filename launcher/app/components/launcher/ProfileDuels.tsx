import {CompetitionContext} from '../../models/competition-context';
import {COMPETITIONS} from '../../../../common/contracts/competition.mjs';
import {RatingHistory} from '../ratings/RatingHistory';
import {characterRating, ratingPoint, rankPoint} from '../../models/ratings';
import {ArrowLeft, ChevronDown, UserRound} from 'lucide-react';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {useLocation, useNavigate} from 'react-router';
import {z} from 'zod';
import {formatTh09WinRate, parseTh09AccountSummary, type Th09AccountSummary} from '../../../src/launcher/th09-room-stats.mjs';
import {useLocale} from '../../i18n';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {useCompactNavigation} from '../../navigation/navigation-motion';
import {competitionDuel, type WatchMatchReplay} from '../../models/competition-replay-archive';
import {competitiveGames,competitionApi,competitionCharacterName,competitionCharacterFromSearch,type RatedGame} from '../../models/competitive-games';
import {accountRequest} from '../../services/account-client';
import {Button} from '../../ui/button';
import {Disclosure, DisclosurePanel} from '../../ui/disclosure';
import {useContentMotion} from '../../ui/use-surface-motion';
import {DuelReplayGroup} from '../player/DuelReplayGroup';
import {formatPlaytime} from '../../services/cloud-saves';
import {AccountAvatar} from './AccountAvatar';
import {IdentityMetadata} from './AccountIdentity';
import {AppLink} from './AppLink';
import {MainSelect} from './MainSelect';
import {ProfilePanelLoading} from './ProfileLoading';
import {PlayerAvatarCard} from './PlayerProfileCard';
import {CharacterPortrait} from './CharacterPortrait';
import './profile-th09-duels.css';

const initialCharacterCount = 3;
const initialDuelRows = 2;

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const duration = count.positive().nullish();
const characterRecord = (game:RatedGame)=>z.object({character: count.max(competitiveGames[game].characterCount-1), games: count.positive(), wins: count})
  .refine(value => value.wins <= value.games);
type ChartSeries = 'whr' | 'rank';
const page = (game:RatedGame)=>z.object({summary: z.custom<Th09AccountSummary>(value => !!parseTh09AccountSummary(value)),
  durationFrames: duration, characters: z.array(characterRecord(game)).max(competitiveGames[game].characterCount).optional(),
  characterRatings:z.array(characterRating(game)).max(competitiveGames[game].characterCount).optional(),
  characterRatingPreview:z.object({rating:z.number().int()}).optional(),
  ratingHistory: z.array(ratingPoint).optional(), rankHistory: z.array(rankPoint).optional(), duels: z.array(competitionDuel).max(30), nextCursor: z.string().max(256).nullable().optional()});

export type {WatchMatchReplay} from '../../models/competition-replay-archive';

export function ProfileDuels({game='th09',username, viewer, watchMatchReplay}: {
  game?:RatedGame;username: string; viewer: string; watchMatchReplay?: WatchMatchReplay;
}) {
  const {t, locale} = useLocale();
  const location = useLocation(), navigate = useNavigate();
  const compact = useCompactNavigation();
  const initialSelection = competitionCharacterFromSearch(game,location.search);
  const [data, setData] = useState<z.infer<ReturnType<typeof page>>>();
  const [request, setRequest] = useState<{cursor: string | null}>({cursor: null});
  const [pending, setPending] = useState(true);
  const [failed, setFailed] = useState(false);
  const [charactersExpanded, setCharactersExpanded] = useState(false);
  const [series, setSeries] = useState<ChartSeries>('whr');
  const [selectedCharacter, setSelectedCharacter] = useSurfaceLayerState<string | null>('profile-'+game+'-character-comparison', null, compact);
  function closeCharacter() {
    if (selectedCharacter !== null) {setSelectedCharacter(null); return;}
    if (initialSelection === null) return;
    const params = new URLSearchParams(location.search);
    params.delete('character');
    params.delete('loadout');
    void navigate({pathname:location.pathname,search:params.toString(),hash:location.hash},
      {state:location.state,replace:true,preventScrollReset:true});
  }
  const [duelsExpanded, setDuelsExpanded] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  const [duelColumns, setDuelColumns] = useState(1);
  const preview = import.meta.env?.DEV ? data?.characterRatingPreview : undefined;
  const available = data ? viewer === username || data.summary.games > 0 || !!data.characterRatings?.length : failed;
  useEffect(() => {
    if (!available || !section.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setDuelColumns(entry.contentRect.width >= 600 ? 2 : 1));
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [available]);
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setFailed(false);
    const path = competitionApi(game).profile(username);
    const query = request.cursor ? new URLSearchParams({cursor: request.cursor}) : undefined;
    void accountRequest(path, undefined, {signal: controller.signal, query, anonymous:!viewer}).then(value => {
      if (controller.signal.aborted) return;
      const next = page(game).parse(value);
      setData(current => request.cursor && current ? {
        ...next,
        ratingHistory: next.ratingHistory ?? current.ratingHistory,
        rankHistory: next.rankHistory ?? current.rankHistory,
        characterRatings: next.characterRatings ?? current.characterRatings,
        characterRatingPreview: next.characterRatingPreview ?? current.characterRatingPreview,
        duels: [...new Map([...current.duels, ...next.duels].map(item => [item.duelId, item])).values()],
      } : next);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setPending(false);
    });
    return () => controller.abort();
  }, [game,username, request, viewer]);
  const character = selectedCharacter === null ? initialSelection : Number(selectedCharacter);
  const activeRating = data?.characterRatings?.find(rating => rating.character === character);
  const selected = activeRating?.history?.length ? activeRating : undefined;
  const comparisonPage = compact && !!selected;
  const comparisonTitle = useRef<HTMLHeadingElement>(null);
  const comparisonTrigger = useRef<HTMLButtonElement | 'picker' | null>(null);
  const comparisonMotion = useContentMotion<HTMLDivElement>(comparisonPage ? 'comparison' : 'overview');
  function selectCharacter(value: string, trigger: HTMLButtonElement | 'picker') {
    if (compact && !comparisonPage) comparisonTrigger.current = trigger;
    setSelectedCharacter(value);
  }
  useLayoutEffect(() => {
    const target = comparisonPage ? comparisonTitle.current
      : comparisonTrigger.current === 'picker' ? section.current?.querySelector<HTMLButtonElement>('#profile'+game.replace('th','Th')+'Character-trigger')
      : comparisonTrigger.current;
    target?.focus({preventScroll:true});
  }, [comparisonPage,game]);
  if (!available) return <>{pending ? <ProfilePanelLoading label={t('th09.accountRecord')}/> :
    <p className="profile-muted">{t('th09.noDuels')}</p>}</>;
  const numbers = new Intl.NumberFormat(locale);
  const ratings = new Map(data?.characterRatings?.map(rating => [rating.character, rating]));
  const characters = [...(data?.characters ?? (preview ? data?.characterRatings : undefined) ?? [])]
    .sort((left, right) => right.games - left.games || left.character - right.character);
  const visibleCharacters = charactersExpanded ? characters : characters.slice(0, initialCharacterCount);
  const showChart = !!data?.ratingHistory?.length || !!data?.rankHistory?.length || !!preview
    || !!data?.characterRatings?.some(rating => rating.history?.length);
  const duels = data?.duels ?? [];
  const duelGroups = groupDuels(duels);
  const previewGroups = previewDuelGroups(duelGroups, duelColumns);
  const canExpandDuels = duels.length > previewGroups.reduce((count, [, games]) => count + games.length, 0);

  const durationLabel = data?.durationFrames == null ? undefined : formatPlaytime(data.durationFrames * COMPETITIONS[game].frameMs/1000, locale);

  return <CompetitionContext.Provider value={game}><div className="profile-th09" ref={section} aria-busy={pending} data-duel-columns={duelColumns}
    data-character-page={comparisonPage || undefined}>
    {comparisonPage ? <header className="profile-th09-comparison-page-heading">
      <Button className="rating-history-comparison-back" variant="ghost" size="icon-sm" aria-label={t('action.back')}
        onClick={closeCharacter}><ArrowLeft aria-hidden="true"/></Button>
      <h2 ref={comparisonTitle} tabIndex={-1}>{t('th09.characterRatingCompare')}</h2>
    </header> : <h2 className="sr-only">{t('th09.accountRecord')}</h2>}
    <div ref={comparisonMotion}>
    {data && <div className="profile-th09-overview-data">
      {showChart &&
        <RatingHistory ratingHistory={data.ratingHistory} rankHistory={data.rankHistory}
          id={"profile-"+game+"-rating-history"} previewRating={preview?.rating}
          characterRating={selected && {...selected, name:competitionCharacterName(game,selected.character,t), portrait:<CharacterPortrait game={game} character={selected.character}/>}}
          labels={{rank:t('th09.rank'), rankHistory:t('th09.rankHistory'), ratingHistory:t('th09.ratingHistory'), characterHistory:t('th09.characterRatingHistory')}}
          showRank={series === 'rank'} onCloseCharacter={closeCharacter} backInHeader={comparisonPage}
          onSeriesChange={setSeries} />}
      {!preview && <div className="profile-th09-summary-row">
        <dl className="profile-th09-summary">
          <div><dt>{t('th09.winSummary')}</dt>
            <dd className="profile-th09-win-summary">
              <span>{numbers.format(data.summary.wins)} /</span> <strong>{numbers.format(data.summary.games)}</strong>{' '}
              <span className="profile-th09-win-secondary">({formatTh09WinRate(data.summary, locale) ?? '—'})</span>
            </dd>
          </div>
          {durationLabel && <div><dt>{t('th09.recordedDuration')}</dt><dd>{durationLabel}</dd></div>}
        </dl>
      </div>}
    </div>}
    {data && <div className="profile-th09-records">
      {characters.length > 0 && <div className="profile-th09-character-record">
        <div className="profile-th09-record-toolbar">
          <RecordHeading title={t('th09.characterRecord')} controls="profile-th09-character-list"
            expanded={characters.length > initialCharacterCount ? charactersExpanded : undefined}
            onToggle={() => setCharactersExpanded(expanded => !expanded)} />
          {!comparisonPage && characters.some(item => ratings.get(item.character)?.history?.length) &&
            <MainSelect id={"profile"+game.replace("th","Th")+"Character"} aria-label={t('th09.characterRecord')} value={selected ? String(selected.character) : 'all'} onChange={event => {
              if (event.target.value === 'all') closeCharacter();
              else selectCharacter(event.target.value, 'picker');
            }}>
              <option value="all">{t('th09.allLoadouts')}</option>
              {characters.filter(item => ratings.get(item.character)?.history?.length).map(item =>
                <option key={item.character} value={item.character}>{competitionCharacterName(game,item.character,t)}</option>)}
            </MainSelect>}
        </div>
        <ul id={"profile-"+game+"-character-list"} className="profile-th09-characters">
          {visibleCharacters.map(item => {
            const label = competitionCharacterName(game,item.character,t);
            const rating = ratings.get(item.character);
            const isSelected = selected?.character === item.character;
            const score = rating && numbers.format(rating.rating);
            return <li className="profile-th09-character" key={item.character} data-selected={isSelected || undefined}>
              <div className="profile-th09-character-copy">
                <h4>{label}</h4>
                <div className="profile-th09-character-meta">
                  <span>{t('th09.characterGames',{count:numbers.format(item.games)})}</span>
                  {'wins' in item && <span>| {t('th09.winRate')} {formatTh09WinRate(item, locale)}</span>}
                  {rating && (rating.history?.length ? <Button variant="link" size="sm" className="profile-th09-rating-toggle"
                    aria-label={`${label} | ${t('th09.characterRatingHistory')} | ${score}`}
                    aria-pressed={isSelected} aria-controls={showChart ? 'profile-th09-rating-history' : undefined}
                    onClick={event => isSelected ? closeCharacter() : selectCharacter(String(item.character), event.currentTarget)}>
                    {t('th09.characterRating')} <strong>{score}</strong></Button> :
                    <span>{t('th09.characterRating')} <strong>{score}</strong></span>)}
                </div>
              </div>
              <CharacterPortrait game={game} character={item.character} />
            </li>;
          })}
        </ul>
      </div>}
      {!preview && !comparisonPage && <div className="profile-th09-duels">
        <RecordHeading title={t('th09.duelHistory')} controls="profile-th09-duel-list"
          action={t(duelsExpanded ? 'announcements.less' : 'th09.moreDuels')}
          expanded={canExpandDuels ? duelsExpanded : undefined}
          onToggle={() => setDuelsExpanded(expanded => !expanded)} />
        {duels.length ? <DuelHistory game={game} username={username} groups={duelsExpanded ? duelGroups : previewGroups} watchMatchReplay={watchMatchReplay}/> : <p className="profile-muted">{t('th09.noDuels')}</p>}
        {!failed && data.nextCursor && (!canExpandDuels || duelsExpanded) && <div className="profile-th09-actions">
          <Button variant="outline" size="sm" disabled={pending} onClick={() => {
            setDuelsExpanded(true);
            setRequest({cursor: data.nextCursor ?? null});
          }}>{t('th09.moreDuels')}</Button>
        </div>}
      </div>}
    </div>}
    {failed && <div className="profile-th09-actions" role="status">
      <span>{t('account.requestFailed')}</span>
      <Button variant="outline" size="sm" onClick={() => setRequest({...request})}>{t('action.retry')}</Button>
    </div>}
    </div>
  </div></CompetitionContext.Provider>;
}

type DuelGroup = [day: string, duels: z.infer<typeof competitionDuel>[]];

function groupDuels(duels: z.infer<typeof competitionDuel>[]): DuelGroup[] {
  const days = new Map<string, typeof duels>();
  for (const item of duels) {
    const date = new Date(item.playedAt).toDateString();
    let items = days.get(date);
    if (!items) {
      items = [];
      days.set(date, items);
    }
    items.push(item);
  }
  return [...days];
}

function previewDuelGroups(groups: DuelGroup[], columns: number): DuelGroup[] {
  const preview: DuelGroup[] = [];
  let rows = initialDuelRows;
  for (const [day, duels] of groups) {
    const visible = duels.slice(0, rows * columns);
    preview.push([day, visible]);
    rows -= Math.ceil(visible.length / columns);
    if (!rows) break;
  }
  return preview;
}

function DuelHistory({game,username, groups, watchMatchReplay}: {game:RatedGame;username: string; groups: DuelGroup[]; watchMatchReplay?: WatchMatchReplay}) {
  const {t, locale} = useLocale();
  const numbers = new Intl.NumberFormat(locale);
  const dates = new Intl.DateTimeFormat(locale, {dateStyle:'medium'});
  const recentDates = new Intl.DateTimeFormat(locale, {month:'long', day:'numeric'});
  const weekday = new Intl.DateTimeFormat(locale, {weekday:'short'});
  const currentYear = new Date().getFullYear();
  return <div id={"profile-"+game+"-duel-list"} className="profile-th09-days">
    {groups.map(([date, items]) => <div key={date}>
      <h4 className="profile-th09-day">
        <time dateTime={new Date(items[0].playedAt).toISOString()}>
          {new Date(items[0].playedAt).getFullYear() === currentYear ? recentDates.format(items[0].playedAt) : dates.format(items[0].playedAt)}{' '}
          {weekday.format(items[0].playedAt)}
        </time>
      </h4>
      <ul className="profile-th09-history">
        {items.map(item => {
          const wins = numbers.format(item.wins);
          const losses = numbers.format(item.losses);
          const outcome = item.wins === item.losses ? 'draw' : item.wins > item.losses ? 'win' : 'loss';
          return <li key={item.duelId} className="profile-match" data-result={outcome}>
            <Disclosure>{({open, trigger, panel}) => <>
            <div className="profile-match-row">
            <span className="profile-match-result">{t(outcome === 'win' ? 'profile.matchWin' : outcome === 'loss' ? 'profile.matchLoss' : 'profile.matchDraw')}</span>
            <strong className="profile-match-score" role="img" aria-label={`${t('th09.score')} ${wins} : ${losses}`}>{wins}<span>:</span>{losses}</strong>
            {item.opponent ? <span className="profile-th09-opponent">
              <PlayerAvatarCard username={item.opponent.username} name={item.opponent.displayName}
                avatar={item.opponent.avatar ? `/api/v1/profiles/${encodeURIComponent(item.opponent.username)}/avatar/${item.opponent.avatar}` : undefined}>
                <button type="button" className="player-card-avatar-button" aria-label={item.opponent.displayName}><AccountAvatar src={item.opponent.avatar
                  ? `/api/v1/profiles/${encodeURIComponent(item.opponent.username)}/avatar/${item.opponent.avatar}`
                  : undefined} loading="lazy" fallback={<UserRound aria-hidden="true"/>}/></button>
              </PlayerAvatarCard>
              <AppLink className="profile-th09-opponent-name" href={'/u/' + encodeURIComponent(item.opponent.username)+'?game='+game} rememberEntry>
                <span>{item.opponent.displayName}</span>
                <IdentityMetadata username={item.opponent.username} country={item.opponent.countryCode}/>
              </AppLink>
            </span> : <span className="profile-th09-opponent">
              <span className="account-avatar profile-th09-guest-avatar" aria-hidden="true"><UserRound /></span>
              <span className="profile-th09-opponent-name">{t('th09.guestOpponent')}</span>
            </span>}
            <div className="profile-th09-history-meta">
              {!!item.replayCount && <Button type="button" size="sm" variant="ghost" {...trigger}>
                <span>{t('profile.matchReplays',{count:item.replayCount})}</span><ChevronDown aria-hidden="true"/>
              </Button>}
              {item.durationFrames != null && <small>{formatPlaytime(item.durationFrames * COMPETITIONS[game].frameMs/1000, locale)}</small>}
            </div>
            </div>
            {!!item.replayCount && <DisclosurePanel {...panel} className="profile-th09-replays">
              <DuelReplayGroup game={game} className="profile-match-replays" username={username} duelId={item.duelId}
                count={item.replayCount} watch={watchMatchReplay} open={open}/>
            </DisclosurePanel>}
            </>}</Disclosure>
          </li>;
        })}
      </ul>
    </div>)}
  </div>;
}

function RecordHeading({title, controls, expanded, onToggle, action}: {
  title: string; controls: string; expanded?: boolean; onToggle(): void; action?: string;
}) {
  const separateAction = !!action && expanded !== undefined;
  return <h3 className="profile-th09-record-heading" data-has-action={separateAction || undefined}>
    {separateAction && <span>{title}</span>}
    {expanded === undefined ? title : <Button variant="ghost" size="sm" aria-controls={controls}
      aria-expanded={expanded} onClick={onToggle}>{action ?? title}<ChevronDown aria-hidden="true" /></Button>}
  </h3>;
}
