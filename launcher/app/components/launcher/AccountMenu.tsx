import {useState} from 'react';
import {Menu} from '@base-ui/react/menu';
import {DropdownMenuContent} from '../../ui/action-menu';
import {Button} from '../../ui/button';
import {AccountAvatar} from './AccountAvatar';
import {NavigationIcon} from './NavigationIcon';
import {MastheadTooltip} from './MastheadTooltip';
import {ChevronDown, House, LogOut, Pencil, ShieldCheck} from 'lucide-react';
import {AppLink} from './AppLink';
import {accountRequest} from '../../services/account-client';
import {notifyAccountChange} from '../../services/account-session';
import {useLocale} from '../../i18n';
import {withUiLanguage,localeHome} from '../../../src/launcher/i18n.mts';
import {uiPortalHost} from '../../ui/portal';
import {useConfirmDiscardChanges} from '../../navigation/unsaved-changes';
import {IdentityMetadata, useAccountLinks, useLauncherIdentity} from './AccountIdentity';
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

export function AccountMenu({interactive,assetUrl}:{interactive:boolean;assetUrl:(path:string)=>string}) {
  const {locale,t} = useLocale(), {state,retry,user,nickname,avatar,country} = useLauncherIdentity(interactive);
  const {loginHref} = useAccountLinks();
  const [open,setOpen] = useState(false);
  const {logout,busy,failed}=useSignOut(()=>setOpen(true));
  if (state.status==='loading') return <span className="masthead-action account-loading" aria-busy="true"><span className="account-avatar account-avatar-loading"/></span>;
  if (state.status==='error') return <MastheadTooltip label={t('account.requestFailed')}>
    <Button variant="ghost" size="icon" className="masthead-action book-profile-trigger"
      onClick={retry} aria-label={`${t('nav.account')} | ${t('action.retry')}`}>
      <NavigationIcon name="profile"/>
    </Button>
  </MastheadTooltip>;
  if (!user) {
    const label=t('account.login');
    return <>
      <Button variant="ghost" size="lg" className="masthead-action account-login-link gap-1.5 px-2"
        render={<AppLink href={loginHref} rememberEntry aria-label={label}/>}>
        <NavigationIcon name="profile"/>
        <span>{label}</span>
      </Button>
    </>;
  }
  const avatarView = <AccountAvatar src={avatar} assetUrl={assetUrl}/>;
  const profile=withUiLanguage('/u/'+encodeURIComponent(user.username),locale);
  return <Menu.Root open={open} onOpenChange={setOpen}><MastheadTooltip label={t('account.actions')}><Menu.Trigger render={<Button variant="ghost" size="icon" className="masthead-action masthead-account-entry" aria-label={t('account.actions')+' '+nickname}>
    {avatarView}<span>{nickname}</span><ChevronDown aria-hidden="true"/>
  </Button>}/></MastheadTooltip>
    <DropdownMenuContent container={uiPortalHost()} sideOffset={8} className="ui-menu account-menu-panel">
      <div className="account-menu-identity">{avatarView}<span><strong>{nickname}</strong><IdentityMetadata username={user.username} country={country}/></span></div>
      <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profile} rememberEntry><House aria-hidden="true"/>{t('profile.pageTitle')}</AppLink>}/>
      <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profile+'#edit'} rememberEntry><Pencil aria-hidden="true"/>{t('profile.edit')}</AppLink>}/>
      <Menu.LinkItem closeOnClick render={<AppLink className="ui-menu-item" href={profile+'#settings'} rememberEntry><ShieldCheck aria-hidden="true"/>{t('profile.settings')}</AppLink>}/>
      <Menu.Separator className="ui-menu-separator"/>
      <Menu.Item className="ui-menu-item" disabled={busy} onClick={()=>{void logout();}}><LogOut aria-hidden="true"/>{t('account.signOut')}</Menu.Item>
      {failed && <span role="alert">{t('account.requestFailed')}</span>}
    </DropdownMenuContent></Menu.Root>;
}
