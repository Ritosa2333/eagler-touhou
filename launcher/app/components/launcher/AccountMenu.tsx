import {useId, useLayoutEffect, useRef, useState, type CSSProperties} from 'react';
import {Menu} from '@base-ui/react/menu';
import {Popover, PopoverContent, PopoverTrigger, PopoverClose} from '../../ui/popover';
import {AccountLoginForm} from './AccountLoginForm';
import {DropdownMenuContent} from '../../ui/action-menu';
import {Button} from '../../ui/button';
import {AccountAvatar} from './AccountAvatar';
import {MastheadInbox, useMastheadInbox} from './MastheadInbox';
import {NavigationIcon} from './NavigationIcon';
import {MastheadTooltip} from './MastheadTooltip';
import {X} from 'lucide-react';
import {AppLink} from './AppLink';
import {accountRequest} from '../../services/account-client';
import {notifyAccountChange} from '../../services/account-session';
import {useLocale} from '../../i18n';
import {withUiLanguage,localeHome} from '../../../src/launcher/i18n.mts';
import {uiPortalHost} from '../../ui/portal';
import {useConfirmDiscardChanges} from '../../navigation/unsaved-changes';
import {CountryFlag} from './CountryFlag';
import {useAccountLinks, useLauncherIdentity} from './AccountIdentity';
import {SettingsRowContent} from '../settings/SettingsGroup';

function useSignOut(onFailure?:()=>void) {
  const {locale}=useLocale(),confirmDiscard=useConfirmDiscardChanges();
  const [failed,setFailed]=useState(false),[busy,setBusy]=useState(false);
  async function logout() {
    if(busy)return;
    setFailed(false);setBusy(true);
    if(!await confirmDiscard()){setBusy(false);return;}
    try{await accountRequest('auth/sign-out',{});notifyAccountChange();location.replace(new URL(localeHome(locale),location.origin+'/').href);}
    catch{setFailed(true);setBusy(false);onFailure?.();}
  }
  return{logout,busy,failed};
}

export function AccountSignOut() {
  const {t}=useLocale(),{logout,busy,failed}=useSignOut();
  return <>
    <Button type="button" variant="ghost" size="row" className="settings-navigation-row" disabled={busy} onClick={()=>{void logout();}}><SettingsRowContent>{t('account.signOut')}</SettingsRowContent></Button>
    {failed&&<span role="alert">{t('account.requestFailed')}</span>}
  </>;
}

// Only the trigger grows with the nickname. Fit both panels to the same login ticket.
function useTicketPlacement(open: boolean) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<{inset:number; style:CSSProperties}>();
  useLayoutEffect(() => {
    const paper = trigger.current?.querySelector<HTMLElement>('.ticket-print');
    if (!open || !paper) return;
    const measure = () => {
      const rect = paper.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const width = parseFloat(getComputedStyle(paper).getPropertyValue('--ticket-width'));
      const gutter = document.documentElement.clientWidth - rect.right;
      const scale = Math.min(5, (rect.right - gutter) / width,
        (window.innerHeight - rect.top - 10) / rect.height);
      setLayout({inset:paper.offsetTop, style:{'--ticket-scale':scale} as CSSProperties});
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(paper);
    window.addEventListener('resize',measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize',measure);
    };
  }, [open]);
  return {trigger, placement:{
    align:'end' as const, collisionPadding:6, style:layout?.style,
    sideOffset:({anchor}: {anchor:{height:number}}) => (layout?.inset ?? 0) - anchor.height,
  }};
}

export function AccountMenu({interactive, assetUrl, homeHref, nativeLinks, compact = false}: {
  interactive: boolean; assetUrl: (path:string) => string; homeHref?:string; nativeLinks?:boolean; compact?:boolean;
}) {
  const {locale,t} = useLocale();
  const {state,retry,user,nickname,avatar,profile} = useLauncherIdentity(interactive);
  const {registerHref,resetHref} = useAccountLinks();
  const inbox = useMastheadInbox(user?.username);
  const [open,setOpen] = useState(false);
  const {trigger,placement} = useTicketPlacement(open);
  const {logout,busy,failed} = useSignOut(() => setOpen(true));
  if (state.status === 'loading') return <span className="account-ticket account-loading" aria-busy="true"><TicketPrint/></span>;
  if (state.status === 'error') return <MastheadTooltip label={t('account.requestFailed')}>
    <Button variant="ghost" size="icon" className="masthead-action account-ticket book-profile-trigger"
      onClick={retry} aria-label={`${t('nav.account')} | ${t('action.retry')}`}>
      <TicketPrint/><NavigationIcon name="profile"/>{t('action.retry')}
    </Button>
  </MastheadTooltip>;
  const close = () => setOpen(false);
  if (!user) return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button ref={trigger} variant="ghost" size="lg" className="masthead-action account-ticket account-login-link"
      aria-label={t('account.login')}>
      <TicketPrint/><NavigationIcon name="profile"/><span className="account-ticket-name">{t('account.login')}</span>
    </Button>}/>
    <PopoverContent {...placement} data-anchored="" className="account-ticket-panel account-login-panel" aria-label={t('account.login')}
      initialFocus={compact ? false : undefined}>
      <TicketPrint/>
      <div className="ticket-body account-content">
        <AccountLoginForm links={{register:registerHref,reset:resetHref}} nativeLinks={nativeLinks}
          onSuccess={close} onNavigate={close}/>
      </div>
      <PopoverClose className="ticket-close" aria-label={t('action.close')}><X aria-hidden="true"/></PopoverClose>
    </PopoverContent>
  </Popover>;
  const avatarView = <AccountAvatar src={avatar}/>;
  const profileUrl = withUiLanguage('/u/'+encodeURIComponent(user.username),locale);
  const count = inbox.unread + inbox.mail;
  const status = count ? ' | ' + t('messages.unread', {count}) : '';
  return <Menu.Root open={open} onOpenChange={setOpen}>
    <MastheadTooltip label={t('account.actions')}>
      <Menu.Trigger render={<Button ref={trigger} variant="ghost" size="lg" className="masthead-action account-ticket masthead-account-entry"
        aria-label={t('account.actions')+' '+nickname+status} data-unread={count > 0}>
        <TicketPrint/>{avatarView}<span className="account-ticket-name">{nickname}</span>
      </Button>}/>
    </MastheadTooltip>
    <DropdownMenuContent container={uiPortalHost()} {...placement} data-anchored="" className="ui-menu account-menu-panel account-ticket-panel">
      <TicketPrint/>
      <div className="ticket-body">
        <div className="account-menu-identity">
          {avatarView}
          <span>
            <strong>{nickname}</strong>
            <span className="ticket-handle">
              <CountryFlag player={profile}/>
              <span>@{user.username}</span>
            </span>
          </span>
        </div>
        <MastheadInbox inbox={inbox} compact={compact} homeHref={homeHref ?? localeHome(locale)} assetUrl={assetUrl}
          nativeLinks={nativeLinks} onNavigate={close}/>
        <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profileUrl} rememberEntry>
          {t('profile.pageTitle')}
        </AppLink>}/>
        <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profileUrl+'#edit'} rememberEntry>
          {t('profile.edit')}
        </AppLink>}/>
        <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profileUrl+'#settings'} rememberEntry>
          {t('profile.settings')}
        </AppLink>}/>
        <Menu.Item className="account-sign-out" aria-label={t('account.signOut')} disabled={busy} onClick={() => {void logout();}}>
          <span>{t('account.signOut')}</span>
        </Menu.Item>
        {failed && <span role="alert">{t('account.requestFailed')}</span>}
      </div>
      <Menu.Item className="ticket-close" aria-label={t('action.close')}><X aria-hidden="true"/></Menu.Item>
    </DropdownMenuContent>
  </Menu.Root>;
}

function TicketPrint() {
  const id = useId();
  return <span className="ticket-print" aria-hidden="true">
    <svg aria-hidden="true" viewBox="0 0 300 100">
      <defs>
        <clipPath id={id + '-fan'}>
          <path d="M-18 -21H18V-10.3923A20.7846 20.7846 0 0 0 0 0A20.7846 20.7846 0 0 0 -18 -10.3923Z"/>
        </clipPath>
        <path id={id + '-wave'} clipPath={`url(#${id}-fan)`} fill="none" stroke="currentColor" strokeWidth="1.08"
          d="M-20.7846 0a20.7846 20.7846 0 0 1 41.5692 0 M-16.64 0a16.64 16.64 0 0 1 33.28 0 M-12.47 0a12.47 12.47 0 0 1 24.94 0 M-8.31 0a8.31 8.31 0 0 1 16.62 0 M-4.16 0a4.16 4.16 0 0 1 8.32 0"/>
        <pattern id={id} width="36" height="20.7846" patternUnits="userSpaceOnUse">
          <use href={'#'+id+'-wave'} x="18" y="20.7846"/>
          <use href={'#'+id+'-wave'} y="10.3923"/><use href={'#'+id+'-wave'} x="36" y="10.3923"/>
          <use href={'#'+id+'-wave'} y="31.1769"/><use href={'#'+id+'-wave'} x="36" y="31.1769"/>
        </pattern>
      </defs>
      <path fill={`url(#${id})`} opacity=".62" d="M0 45Q48 28 110 77L275 3H300V100H0Z"/>
      <path fill="currentColor" opacity=".16" transform="translate(-9 -17) scale(.53 .52)"
        d="M600 46H390a6 6 0 0 0 0 12h85a5 5 0 0 1 0 10H254a10 10 0 0 0 0 20h78a6 6 0 0 1 0 12H130a7 7 0 0 0 0 14h92a5 5 0 0 1 0 10H42a10 10 0 0 0 0 20h313a6 6 0 0 1 0 12H251a12 12 0 0 0 0 24h179a5 5 0 0 1 0 10H175a5 5 0 0 0 0 10h92a5 5 0 0 1 0 10H88a12 12 0 0 0 0 24h512Z"/>
    </svg>
    <svg aria-hidden="true" viewBox="0 0 56 100" preserveAspectRatio="xMidYMid slice">
      <rect width="100%" height="100%" fill={`url(#${id})`}/>
    </svg>
  </span>;
}
