import {LayoutGrid} from 'lucide-react';
import {Activity, useLayoutEffect, useRef, useState} from 'react';
import {useLocation} from 'react-router';
import {useLocale} from '../../i18n';
import {useNavigationPageMotion} from '../../navigation/navigation-motion';
import {hasProfileSaveSection, type GameDataView, type ProfileDisplay} from '../../models/profile-display';
import type {ProfileStatistics} from '../../services/cloud-saves';
import {Button} from '../../ui/button';
import {ChoiceGroup, ChoiceItem} from '../../ui/choice-group';
import {ProfileAllGames} from './ProfileGameData';
import {ProfilePanelLoading} from './ProfileLoading';
import {ProfileDuels, type WatchMatchReplay} from './ProfileDuels';
import {bookGameArtwork} from './book-artwork';
import {ratedGames,competitionFromSearch} from '../../models/competitive-games';
import './profile-game-data-card.css';

const profileViews = [...ratedGames, 'all'] as const;
import {gameDataViewLabel} from '../../models/profile-display';

export function GameDataIcon({view}: {view:GameDataView}) {
  return view === 'all' ? <LayoutGrid aria-hidden="true"/> : <img src={bookGameArtwork(view)} alt="" width={24} height={24}/>;
}

export function ProfileGameDataCard({username, viewer, display, statistics, statisticsError, watchMatchReplay}: {
  username: string; viewer: string; display: ProfileDisplay; statistics?: ProfileStatistics; statisticsError: boolean; watchMatchReplay?: WatchMatchReplay;
}) {
  const {t} = useLocale();
  const {search,hash} = useLocation();
  const requested = ['game','character','loadout'].some(key=>new URLSearchParams(search).has(key)) ? competitionFromSearch(new URLSearchParams(search))
    : hash === '#profile-career' || hash === '#profile-records' ? 'all' : undefined;
  const visited=useRef(new Set<GameDataView>());
  const [selection, setSelection] = useState<GameDataView>();
  const [minimumHeight, setMinimumHeight] = useState(0);
  const restoreScroll = useRef<{view:GameDataView;top:number} | undefined>(undefined);
  const enabled = {all: display.visible.career || display.visible.records, th03:display.visible.versus,th075:display.visible.versus,th09: display.visible.versus};
  const views = profileViews.filter(view => enabled[view]);
  const preferred = selection ?? requested ?? display.gameDataDefault ?? 'th09';
  const view = views.includes(preferred) ? preferred : views[0];
  const tabContent = useNavigationPageMotion(view ?? null);
  useLayoutEffect(() => {
    const pending = restoreScroll.current;
    if (!pending || pending.view !== view) return;
    restoreScroll.current = undefined;
    window.scrollTo({top:pending.top, behavior:'instant'});
  }, [view]);
  if (!view) return null;
  const select = (next: string) => {
    if (!profileViews.includes(next as GameDataView) || next === view) return;
    const top = window.scrollY;
    const bounds = tabContent.current?.getBoundingClientRect();
    // A shorter destination needs enough height to keep the same viewport.
    setMinimumHeight(top > 0 && bounds
      ? Math.max(0, Math.ceil(Math.min(bounds.height, document.documentElement.clientHeight - bounds.top)))
      : 0);
    visited.current.add(view);
    restoreScroll.current = {view:next as GameDataView, top};
    setSelection(next as GameDataView);
  };
  const choices = <ChoiceGroup type="single" value={view} className="profile-game-data-switch" aria-label={t('profile.gameData')}
      onValueChange={select}>
      {views.map(item => <ChoiceItem key={item} value={item} aria-label={gameDataViewLabel(item,t)} title={gameDataViewLabel(item,t)}>
        <GameDataIcon view={item}/><span>{gameDataViewLabel(item,t)}</span>
      </ChoiceItem>)}
    </ChoiceGroup>;
  return <section className="profile-public-section profile-game-data profile-game-data-card" id="profile-versus" data-game-data-view={view}
    aria-labelledby="profile-game-data-title">
    <header className="profile-game-data-heading">
      <h2 id="profile-game-data-title">{t('profile.gameData')}</h2>
      {views.length > 1 && choices}
    </header>
    <div ref={tabContent} className="profile-game-data-body" style={{minHeight:minimumHeight || undefined}}>
      {ratedGames.map(game=>enabled[game]&&(view===game||visited.current.has(game))&&<Activity key={username+game} mode={view===game?'visible':'hidden'}>
        <ProfileDuels key={viewer} game={game} username={username} viewer={viewer} watchMatchReplay={watchMatchReplay}/>
      </Activity>)}
      {enabled.all && (view === 'all' || selection) && <Activity mode={view === 'all' ? 'visible' : 'hidden'}>
        {statistics
          ? <ProfileAllGames data={statistics} showCareer={display.visible.career && hasProfileSaveSection(statistics,'career')}
              showRecords={display.visible.records && hasProfileSaveSection(statistics,'records')}/>
          : statisticsError ? <p role="alert">{t('cloudSave.statisticsFailed')}{' '}
              <Button variant="ghost" onClick={()=>window.dispatchEvent(new Event('cloud-save-change'))}>{t('cloudSave.refresh')}</Button></p>
            : <ProfilePanelLoading label={t('profile.clear.allGames')}/>}
      </Activity>}
    </div>
  </section>;
}
