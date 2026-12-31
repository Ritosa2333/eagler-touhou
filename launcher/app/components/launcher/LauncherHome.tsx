import {LauncherBack} from './LauncherBack';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {localeHome, withUiLanguage} from '../../../src/launcher/i18n.mts';
import {LauncherAccountRow, useLauncherIdentity} from './AccountIdentity';
import {LauncherPreferences, type LauncherPreferencesProps} from './LauncherPreferences';
import {SocialCounts, SocialProvider} from './SocialSection';

export function LauncherHome({active, settings, assetUrl}: {active: boolean; settings?: LauncherPreferencesProps; assetUrl: (path: string) => string}) {
  const {locale, t} = useLocale();
  const identity = useLauncherIdentity(accountsEnabled && !!settings);
  const username = identity.user?.username;
  const profileHref = username && withUiLanguage('/u/' + encodeURIComponent(username), locale);
  return <main className="launcher-home" id={active ? 'main' : undefined} aria-labelledby="launcher-home-heading">
    <header>
      <LauncherBack href={assetUrl(localeHome(locale))} replace returnToEntry/>
      <h1 id="launcher-home-heading">{t('nav.settings')}</h1>
    </header>
    {accountsEnabled && <section className="launcher-home-account" data-member={!!username} aria-label={t('nav.account')}>
      <LauncherAccountRow identity={identity}/>
      {username && profileHref && <SocialProvider key={username} username={username} includeLists={false}>
        <div className="launcher-home-counts"><SocialCounts username={username} href={profileHref}/></div>
      </SocialProvider>}
    </section>}
    {settings && <LauncherPreferences settings={settings} profileHref={profileHref || undefined}/>}
  </main>;
}
