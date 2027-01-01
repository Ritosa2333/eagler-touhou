import {TicketPrint} from './TicketPrint';
import {useLayoutEffect, useRef, useState, type CSSProperties} from 'react';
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
