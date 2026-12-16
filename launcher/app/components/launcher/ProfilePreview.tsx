import type {CloudSaveSync} from '../../services/cloud-save-sync';
import {AccountRequestError, cachedPublicProfile, notifyPublicProfileChange, publicProfileChanged} from '../../services/account-client';
import {accountSession, notifyRoomProfileChange, useAccountSession} from '../../services/account-session';
import {fetchPublicProfile, usePublicProfileSnapshot} from '../../services/public-profile';

import {AccountAvatar} from './AccountAvatar';
import {ArrowUp, ArrowUpRight, CalendarDays, CloudCheck, CodeXml, Link2, MessageCircle, Pencil, TvMinimal} from 'lucide-react';
import {OverflowText} from '../../ui/overflow-text';
import {Button as UiButton} from '../../ui/controls';
import {Button} from '../../ui/button';
import {BookButton} from './BookButton';
import {AppLink} from './AppLink';
import {LauncherBack} from './LauncherBack';
import {launcherSectionHref} from './launcher-sections';
import {lazy, Suspense, useEffect, useState} from 'react';
import {Navigate, useHref, useLocation} from 'react-router';
import {useLocale, type UiMessageKey} from '../../i18n';
import {localeHome, withUiLanguage} from '../../../src/launcher/i18n.mts';
import {ProfileLoading} from './ProfileLoading';
import {ProfileGameDataCard} from './ProfileGameDataCard';
import type {WatchMatchReplay} from './ProfileDuels';
import {ProfileBanner} from './ProfileBanner';
import {CountryFlag} from './CountryFlag';
import {profileSocialTab, SocialCounts, SocialFollowControl, SocialProvider, SocialSection} from './SocialSection';
import {getProfileStatistics, type ProfileStatistics} from '../../services/cloud-saves';
import type {LocalSaveReader} from '../../services/local-save-storage';
import {normalizeProfileDisplay, type ProfileDisplay} from '../../models/profile-display';
const AccountSettings=lazy(()=>import('./AccountSettings').then(module=>({default:module.AccountSettings})));
type SocialLink = {label: string; url: string};
export type Profile = {name: string; bio: string; avatar: string; cover: string; links: SocialLink[]; roomAvatarReady?: boolean};
const blankProfile: Profile = {name: '', bio: '', avatar: '', cover: '', links: []};
const imageData = (value: string) => /^data:image\/(png|jpeg|webp);base64,/i.test(value);
const safeUrl = (value: string) => {try {const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url : null;} catch {return null;}};
export type ProfileReview = Partial<Record<'name' | 'bio' | 'avatar' | 'cover' | 'links', 'pending' | 'rejected'>>;
type RemoteProfile = {closed?: boolean; username: string; nickname: string; joinedAt: string | null; countryCode?:string | null; regionCode?:string | null; roomAvatarReady?:boolean; reviewPending?:boolean; characterRatingPreview?:boolean; details: (Profile & {display:unknown}) | null; media?: {avatar?: string; cover?: string}};
function profileUsername(pathname: string) {
  try {return decodeURIComponent(pathname.slice(3).replace(/\/$/, '')).toLowerCase();} catch {return '';}
}
export function ProfilePage({readLocalSaves,cloudSync,watchMatchReplay}:{readLocalSaves?:LocalSaveReader;cloudSync?:CloudSaveSync|null;watchMatchReplay?:WatchMatchReplay}={}) {
  const {pathname, search, hash, state: entryState} = useLocation();
  const {state,retry} = useAccountSession();
  const {locale} = useLocale();
  const viewer = state.status === 'member' ? state.user.username : '';
  if (/^\/profile\.html\/?$/.test(pathname)) {
    if (state.status === 'loading') return <ProfileLoading/>;
    if (state.status === 'error') return <ProfileLoading message="account.requestFailed" retry={retry}/>;
    const destination = viewer ? {pathname:'/u/'+encodeURIComponent(viewer),search,hash} :
      withUiLanguage('/login.html?next='+encodeURIComponent(pathname+search+hash),locale);
    return <><ProfileLoading/><Navigate to={destination} state={entryState} replace/></>;
  }
  return <AccountProfile key={pathname} pathname={pathname} viewer={viewer} viewerLoading={state.status==='loading'} readLocalSaves={readLocalSaves} cloudSync={cloudSync} watchMatchReplay={watchMatchReplay}/>;
}
function AccountProfile({pathname,viewer,viewerLoading,readLocalSaves,cloudSync,watchMatchReplay}: {
  pathname:string;viewer:string;viewerLoading:boolean;readLocalSaves?:LocalSaveReader;cloudSync?:CloudSaveSync|null;watchMatchReplay?:WatchMatchReplay;
}) {
  const {hash} = useLocation();
  const {t} = useLocale();
  const panel = ['#edit','#settings','#security','#game-settings'].includes(hash) ? hash : '';
  const name = profileUsername(pathname);
  const profile = usePublicProfileSnapshot<RemoteProfile>(name);
  const [error,setError] = useState<UiMessageKey>();
  const [attempt,setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter starts a new request for the same profile.
  useEffect(() => {
    const controller = new AbortController();
    let generation = 0, poll: ReturnType<typeof setTimeout> | undefined, latest = cachedPublicProfile<RemoteProfile>(name);
    const refresh = () => {if (latest?.reviewPending !== undefined) void load(true).catch(schedule);};
    const onChange = (event: Event) => {if (!(event instanceof CustomEvent) || event.detail === name) refresh();};
    const schedule = () => {
      clearTimeout(poll);
      if (controller.signal.aborted || !latest?.reviewPending) return;
      poll = setTimeout(() => {
        if (document.visibilityState === 'visible') refresh();
        else schedule();
      }, 10_000);
    };
    async function load(fresh = false) {
      const request = ++generation;
      if (!name) throw new AccountRequestError('PROFILE_NOT_FOUND',404);
      const profile = await fetchPublicProfile<RemoteProfile>(name, controller.signal, fresh);
      if (controller.signal.aborted || request !== generation) return;
      const previous = latest;
      latest = profile;
      setError(undefined);
      schedule();
      const session = accountSession.getSnapshot();
      if (session.status === 'member' && session.user.username === profile.username && previous?.reviewPending && (previous.nickname !== profile.nickname ||
        previous.media?.avatar !== profile.media?.avatar || previous.details?.avatar !== profile.details?.avatar || previous.roomAvatarReady !== profile.roomAvatarReady)) {
        notifyPublicProfileChange(profile.username);
        notifyRoomProfileChange();
      }
    }
    load().catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof AccountRequestError && error.status === 404) setError('profile.notFound');
      else if (!cachedPublicProfile(name)) setError('account.requestFailed');
    });
    window.addEventListener(publicProfileChanged,onChange);
    return () => {controller.abort();clearTimeout(poll);window.removeEventListener(publicProfileChanged,onChange);};
  }, [name,attempt]);
  if (!profile) return <ProfileLoading message={error} retry={error !== 'profile.notFound' ? ()=>setAttempt(value=>value+1) : undefined}/>;
  if (profile.closed) return <main className="profile-page"><h1>@{profile.username}</h1><p>{t('account.closed')}</p></main>;
  const owner = viewer === profile.username;
  if (panel && viewerLoading) return <ProfileLoading/>;
  return <ProfileBody key={owner ? 'owner' : 'public'} panel={panel} remote={profile} owner={owner}
    viewer={viewer} viewerLoading={viewerLoading} readLocalSaves={readLocalSaves} cloudSync={cloudSync} watchMatchReplay={watchMatchReplay}/>;
}
function ProfileBody({remote,owner,panel,viewer,viewerLoading,readLocalSaves,cloudSync,watchMatchReplay}: {
  remote:RemoteProfile;owner:boolean;panel:string;viewer:string;viewerLoading:boolean;readLocalSaves?:LocalSaveReader;cloudSync?:CloudSaveSync|null;watchMatchReplay?:WatchMatchReplay;
}) {
  const {locale,t}=useLocale();
  const location=useLocation();
  const socialTab=profileSocialTab(location.search,location.hash);
  const showingSocial=!!socialTab;
  const [legacySaved, setLegacySaved] = useState<{source:RemoteProfile;profile:Profile;display:ProfileDisplay}>();
  const local = legacySaved?.source === remote ? legacySaved : undefined;
  const profile = local?.profile ?? {...blankProfile,...remote.details,name:remote.nickname,roomAvatarReady:remote.roomAvatarReady};
  const settings = owner && !!panel;
  const display = local?.display ?? normalizeProfileDisplay(remote.details?.display);
  const showSaveStatistics = !showingSocial && !settings && (display.visible.career || display.visible.records);
  const [statistics,setStatistics]=useState<ProfileStatistics>(),[statisticsError,setStatisticsError]=useState(false);
  useEffect(()=>{
    if (!showSaveStatistics) return;
    let current:AbortController|undefined;
    const load=()=>{current?.abort();const controller=new AbortController();current=controller;setStatisticsError(false);void getProfileStatistics(remote.username,controller.signal,!owner).then(value=>{if(!controller.signal.aborted)setStatistics(value);}).catch(()=>{if(!controller.signal.aborted)setStatisticsError(true);});};
    load();window.addEventListener('cloud-save-change',load);
    return()=>{current?.abort();window.removeEventListener('cloud-save-change',load);};
  },[remote.username,showSaveStatistics,owner]);
  const country = remote.regionCode === 'TW' || remote.countryCode === 'TW' ? 'CN' : remote.countryCode;
  const countryName = country && /^[A-Z]{2}$/.test(country)
    ? new Intl.DisplayNames('en', {type:'region'}).of(country) : undefined;
  const visitor = !owner;
  const characterPreview = import.meta.env?.DEV && remote.characterRatingPreview === true;
  const profileHref = location.pathname + location.search;
  const launcherHref = useHref('/' + localeHome(locale).replace(/^\.\//, ''));
  const messagesHref = launcherSectionHref(launcherHref, 'messages');
  const showGameData = display.visible.versus || display.visible.career || display.visible.records;
  const links = [...new Map(profile.links.map(link => [link.url,link])).values()];
  const details = characterPreview ? null : <><p className="profile-bio">{profile.bio || t('profile.bio.missing')}</p>{remote.joinedAt && <dl className="profile-about-meta">
    <div><dt><CalendarDays/>{t('profile.registeredAt')}</dt><dd><time dateTime={remote.joinedAt}>{new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(remote.joinedAt))}</time></dd></div>
    </dl>}{links.length > 0 && <div className="profile-links">{links.map(link => {
      const host = safeUrl(link.url)?.hostname ?? '';
      const Icon = /(^|\.)github\.com$/.test(host) ? CodeXml : /(^|\.)(discord\.com|discord\.gg)$/.test(host) ? MessageCircle : /(^|\.)(bilibili\.com|b23\.tv)$/.test(host) ? TvMinimal : Link2;
      return <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer"><Icon aria-hidden="true"/><span>{link.label}</span><ArrowUpRight aria-hidden="true"/></a>;
    })}</div>}</>;
  if (settings) return <Suspense fallback={<ProfileLoading/>}><AccountSettings username={remote.username} initialProfile={profile} initialDisplay={display} reviewPending={remote.reviewPending}
    panel={panel} readLocalSaves={readLocalSaves} cloudSync={cloudSync}
    onSave={(next,visibility) => {if (remote.reviewPending === undefined) setLegacySaved({source:remote,profile:next,display:visibility});}}/></Suspense>;
  const actionButtons = owner ? <>
    <Button variant="outline" size="sm" asChild>
      <AppLink href={profileHref + '#game-settings'} rememberEntry><CloudCheck aria-hidden="true"/>{t('cloudSave.title')}</AppLink>
    </Button>
    <BookButton variant="action" size="sm" asChild>
      <AppLink href={profileHref + '#edit'} rememberEntry><Pencil aria-hidden="true"/>{t('profile.edit')}</AppLink>
    </BookButton>
  </> : !characterPreview && !viewerLoading ? <>
    {viewer && <Button variant="outline" size="sm" asChild>
      <AppLink href={messagesHref + '&' + new URLSearchParams({to: remote.username})} rememberEntry><MessageCircle aria-hidden="true"/>{t('messages.contact')}</AppLink>
    </Button>}
    <SocialFollowControl username={remote.username}/>
  </> : null;
  const actions = actionButtons && <div className="profile-action-buttons">{actionButtons}</div>;
  const overview = <>
    <ProfileBanner src={local ? profile.cover : remote.media?.cover || (imageData(profile.cover) ? profile.cover : undefined)}
      navigation={<LauncherBack href={launcherHref} className="launcher-mobile-back profile-page-back" replace returnToEntry/>}>
      <div className="profile-identity">
        {visitor ? <UiButton variant="unstyled" type="button" className="profile-avatar" disabled>
          <AccountAvatar src={local ? profile.avatar : remote.media?.avatar || profile.avatar} alt={t('profile.avatar.alt')}/>
        </UiButton> : <UiButton variant="unstyled" asChild className="profile-avatar">
          <AppLink href={profileHref + '#edit'} rememberEntry aria-label={t('profile.avatar.change')}>
            <AccountAvatar src={local ? profile.avatar : remote.media?.avatar || profile.avatar} alt={t('profile.avatar.alt')}/>
          </AppLink>
        </UiButton>}
        <div className="profile-name">
          <h1 id="profile-name" tabIndex={-1}><OverflowText>{profile.name || t('profile.name.missing')}</OverflowText></h1>
          <div className="profile-name-meta">
            <span className="profile-username">@{remote.username}</span>
            {country && countryName && <span className="profile-country" lang="en">
              <CountryFlag code={country}/>{countryName}
            </span>}
          </div>
        </div>
        <div className="profile-actions">
          {!characterPreview && <SocialCounts username={remote.username} compact/>}
          {actions}
        </div>
      </div>
    </ProfileBanner>
    <div className="profile-wrap">
      <div className="profile-columns">
        <aside className="profile-aside">
          <div className="profile-sidebar-details" data-empty={(!profile.bio.trim() && !links.length && !remote.joinedAt) || undefined}>{details}</div>
        </aside>
        <div className="profile-content">
          {showGameData && <ProfileGameDataCard key={remote.username} username={remote.username} viewer={viewer} watchMatchReplay={watchMatchReplay}
            display={display} statistics={statistics} statisticsError={statisticsError}/>}
          <div className="profile-end-actions"><BackToTop/></div>
        </div>
      </div>
    </div>
  </>;
  return <main className="player-profile profile-page" aria-labelledby={socialTab ? "profile-social-title" : "profile-name"}>
    {socialTab ? <div className="profile-wrap">
      <SocialProvider key={viewer} username={remote.username} includeLists list={socialTab} anonymous={!viewer}>
        <SocialSection username={remote.username} tab={socialTab}/>
      </SocialProvider>
    </div> : characterPreview ? overview : <SocialProvider key={viewer} username={remote.username} includeLists={false} anonymous={!viewer}>
      {overview}
    </SocialProvider>}
  </main>;
}

function BackToTop() {
  const {t} = useLocale();
  const [visible,setVisible] = useState(false);
  useEffect(() => {
    const update = () => setVisible(window.scrollY > 320);
    update(); window.addEventListener('scroll',update,{passive:true});
    return () => window.removeEventListener('scroll',update);
  }, []);
  return visible ? <BookButton variant="action" type="button" className="profile-back-to-top" aria-label={t('profile.backToTop')}
    onClick={() => {window.scrollTo({top:0});document.getElementById('profile-name')?.focus({preventScroll:true});}}><ArrowUp/></BookButton> : null;
}
