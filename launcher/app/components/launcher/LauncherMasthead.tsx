import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DropdownMenu, Tooltip } from 'radix-ui';
import { GitHubLogoIcon } from '@radix-ui/react-icons';
import {
  Languages,
  ChevronLeft,
  ChevronRight,
  Heart as HeartIcon,
  Info as InfoCircledIcon,
  Activity as ActivityLogIcon,
  BookOpen as ReaderIcon,
  Check as CheckIcon,
  PlaySquare,
  Download,
  Code,
  FlaskConical,
  FileText,
  ShieldCheck,
  Gamepad2,
  House,
  UsersRound,
} from 'lucide-react';
import { Button } from '../../ui/button';
import { ActionMenu, ActionMenuItem } from '../../ui/action-menu';
import { useLocale } from '../../i18n';
import { useCompactNavigation } from '../../navigation/navigation-motion';
import { useSurfaceLayerState } from '../../navigation/surface-layer';
import { AppLink } from './AppLink';
import { BookThemeToggle } from './BookThemeToggle';
import type { BackgroundSurface } from './CustomBackground';
import { isTh09RatingPage, SERVICE_STATUS_URL } from '../documents/catalog';
import { MastheadOverview, type MastheadSiteLink } from './MastheadOverview';
import { useLocation } from 'react-router';
import { AccountMenu } from './AccountMenu';
import { NavigationIcon } from './NavigationIcon';
import {SiteBottomNavigation} from './SiteNavigation';
import {LauncherWordmark} from './LauncherWordmark';
import {MastheadInbox} from './MastheadInbox';
import {launcherSectionHref, useLauncherSection} from './launcher-sections';
import { UI_LOCALES, UI_LOCALE_LABELS, withUiLanguage } from '../../../src/launcher/i18n.mts';
import { MULTIPLAYER_GUIDE_PATH } from '../../../lib/multiplayer-guide.mjs';
import { accountsEnabled, uiReviewEnabled } from '../../release-features';
import {testFeaturesEnabled,reloadTestFeatures} from '../../../src/launcher/test-features.mts';

export interface LauncherMastheadProps {
  /** Published pre-session markup has native links and no menu owner. */
  interactive?: boolean;
  variant: 'library' | 'lobby' | 'help';
  librarySearchRef?: React.Ref<HTMLDivElement>;
  nativeLinks?: boolean;
  assetUrl: (path: string) => string;
  launcherHref: string;
  faqHref: string;
  aboutHref: string;
  migrationHref?: string;
  migrationPolicyKnown?: boolean;
  updatedAge?: { text: string; title?: string; dateTime?: string };
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  lessMotion: boolean;
  onToggleMotion: () => void;
  diagnosticsEnabled: boolean;
  onToggleDiagnostics: () => void;
  onDonation: () => void;
  donationAvailable?: boolean;
  onCommunity?: () => void;
  onFirstUse: () => void;
  /** The shared MainSelect, with the original uiLanguageSelect native props. */
  languageControl: ReactNode;
  onReplay?: () => void;
  replayActive?: boolean;
}

export function LauncherMasthead(props: LauncherMastheadProps) {
  const { t, locale } = useLocale();
  const { pathname } = useLocation();
  const profileOpen = /^(?:\/(?:profile|login)\.html|\/u\/[^/]+)\/?$/.test(pathname);
  const { variant, menuOpen, onMenuOpenChange, interactive = true } = props;
  const themeSurfaces: readonly BackgroundSurface[] | undefined = variant === 'help'
    ? isTh09RatingPage(pathname) ? ['navigation', 'panel'] : ['navigation']
    : undefined;
  const selectedSection = useLauncherSection();
  const section = interactive ? selectedSection : null;
  const currentPage = profileOpen || section || props.replayActive || variant === 'help' ? undefined : variant;
  const compact = useCompactNavigation();
  const [overviewOpen, setOverviewOpen] = useSurfaceLayerState<boolean>('masthead-overview', false);
  useLayoutEffect(() => {
    if (!compact && overviewOpen) setOverviewOpen(false);
  }, [compact, overviewOpen, setOverviewOpen]);
  const Link = interactive && !props.nativeLinks ? AppLink : 'a';
  const language = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null),
    returnToLanguage = useRef(false),
    [languagesOpen, setLanguagesOpen] = useState(false);
  const [developerOpen,setDeveloperOpen]=useState(false);
  const returnToDeveloper=useRef(false);
  const [testFeatures,setTestFeatures]=useState(false);
  useLayoutEffect(() => {if (interactive) setTestFeatures(testFeaturesEnabled(window));}, [interactive]);
  const toggleTestFeatures = () => reloadTestFeatures(window, !testFeatures);
  const masthead = useRef<HTMLElement>(null);
  const mobileNavigation = !profileOpen && !props.replayActive && variant !== 'help' && (!section || section === 'home');
  const mobileHeader = mobileNavigation && variant === 'library' && section !== 'home';
  useLayoutEffect(() => {
    if (!interactive) return;
    const header = masthead.current,
      container = header?.parentElement;
    if (!header || !container) return;
    const property = '--site-header-height',
      previous = container.style.getPropertyValue(property);
    let applied = '';
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize;
      if (height == null) return;
      applied = `${height}px`;
      if (container.style.getPropertyValue(property) !== applied) container.style.setProperty(property, applied);
    });
    observer?.observe(header);
    return () => {
      observer?.disconnect();
      if (applied && container.style.getPropertyValue(property) === applied) {
        if (previous) container.style.setProperty(property, previous);
        else container.style.removeProperty(property);
      }
    };
  }, [interactive]);
  const backToMenu = () => {
    if(developerOpen)returnToDeveloper.current=true;
    else returnToLanguage.current = true;
    setLanguagesOpen(false);
    setDeveloperOpen(false);
  };
  useLayoutEffect(() => {
    if (!menuOpen) return;
    if(developerOpen)
      content.current?.querySelector<HTMLElement>('#runtimeDiagnosticsToggle')?.focus();
    else if (languagesOpen)
      content.current?.querySelector<HTMLElement>('[role="menuitemradio"][data-state="checked"]')?.focus();
    else if(returnToDeveloper.current){
      returnToDeveloper.current=false;
      content.current?.querySelector<HTMLElement>('.masthead-developer-trigger')?.focus();
    } else if (returnToLanguage.current) {
      returnToLanguage.current = false;
      content.current?.querySelector<HTMLElement>('.masthead-language-trigger')?.focus();
    }
  }, [languagesOpen, developerOpen, menuOpen]);
  const lobbyHref = withUiLanguage(props.assetUrl('lobby.html'), locale);
  const installsLink: MastheadSiteLink | undefined = section === 'installs' ? undefined : {
    href: launcherSectionHref(props.launcherHref, 'installs'), icon: <Download aria-hidden="true"/>, label: t('downloadTasks.pageTitle'),
  };
  const desktopInstallsLink = variant === 'library' && !section && !profileOpen ? undefined : installsLink;
  const faqLink: MastheadSiteLink = {href: props.faqHref, icon: <NavigationIcon name="faq"/>, label: t('nav.faq')};
  const feedbackLink: MastheadSiteLink = {href: 'https://feedback.touhouonline.com/', icon: <NavigationIcon name="feedback"/>, label: t('nav.feedback'), external: true};
  const helpLinks: MastheadSiteLink[] = [
    faqLink,
    {href: withUiLanguage(props.assetUrl(MULTIPLAYER_GUIDE_PATH.slice(1)), locale), icon: <NavigationIcon name="multiplayerGuide"/>, label: t('multiplayerGuide.title')},
  ];
  const handbookLink = uiReviewEnabled ? [{href: withUiLanguage(props.assetUrl('ui-review.html'), locale), icon: <NavigationIcon name="handbook"/>, label: t('nav.uiHandbook'), external: true}] : [];
  const statusLink: MastheadSiteLink = {href: withUiLanguage(SERVICE_STATUS_URL, locale), external: true, icon: <ActivityLogIcon aria-hidden="true"/>, label: t('nav.serviceStatus')};
  const aboutLinks: MastheadSiteLink[] = [
    {href: props.aboutHref, icon: <InfoCircledIcon/>, label: t('nav.siteInfo')},
    {href: 'https://github.com/YomotsuHisami/eagler-touhou', icon: <GitHubLogoIcon/>, label: 'GitHub', external: true},
    ...(props.migrationHref ? [{href: props.migrationHref, icon: <ReaderIcon/>, label: t('nav.oldSiteMigration'), policy: props.migrationPolicyKnown ? 'host-manifest-origin-migration-policy/1' : undefined}] : []),
    {href: withUiLanguage(props.assetUrl('terms.html'), locale), icon: <FileText aria-hidden="true"/>, label: t('document.terms')},
    {href: withUiLanguage(props.assetUrl('privacy.html'), locale), icon: <ShieldCheck aria-hidden="true"/>, label: t('nav.privacyPolicy')},
  ];
  const menuLinks = (links: readonly MastheadSiteLink[]) => links.map(({href, icon, label, external, policy}) => <ActionMenuItem key={href} asChild>
    <a href={href} data-policy={policy} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
      {icon}{label}
    </a>
  </ActionMenuItem>);
  const menuTrigger = <Button variant="ghost" size="icon" className="masthead-action masthead-text-action masthead-menu-toggle"
    id="mastheadMenuToggle" aria-label={t(compact ? 'nav.settings' : 'nav.more')} disabled={!interactive}>
    <NavigationIcon name="menu"/><span className="masthead-action-label">{t('nav.more')}</span>
  </Button>;
  return <>
    <header
      ref={masthead}
      className={`masthead book-masthead${variant === 'lobby' ? ' lobby-masthead' : ''}`}
      data-mobile-header={mobileHeader}
    >
      <Link className="brand book-brand" id="launcherLink" href={props.launcherHref} aria-label="東方 Online">
        <LauncherWordmark/>
        <time
          className="brand-version"
          id="brandUpdateAge"
          title={props.updatedAge?.title}
          dateTime={props.updatedAge?.dateTime}
        >
          {props.updatedAge?.text ?? t('brand.neverUpdated')}
        </time>
      </Link>
      <nav className="book-main-nav" aria-label={t('nav.main')}>
        <Link
          href={props.launcherHref}
          aria-label={t('nav.single')}
          aria-current={currentPage === 'library' ? 'page' : undefined}
        >
          <NavigationIcon name="single" />
          <span>{t('nav.single')}</span>
        </Link>
        <Link
          className="book-lobby-link"
          href={lobbyHref}
          aria-label={t('nav.lobby')}
          aria-current={currentPage === 'lobby' ? 'page' : undefined}
        >
          <NavigationIcon name="multiplayer" />
          <span>{t('nav.lobby')}</span>
        </Link>
      </nav>
      <Tooltip.Provider delayDuration={0} disableHoverableContent>
      <nav className="masthead-links" aria-label={t('nav.siteInfo')}>
        <a
          className="masthead-link"
          id="originMigrationOpen"
          href={props.migrationHref ?? 'migrate.html'}
          hidden={!props.migrationHref}
          data-policy={props.migrationPolicyKnown ? 'host-manifest-origin-migration-policy/1' : undefined}
        >
          {t('nav.oldSiteMigration')}
        </a>
        <ActionMenu label={t('nav.help')} open={interactive ? undefined : false} align="start" sideOffset={8}
          minimumWidth={220} className="masthead-menu-panel" content={{id:'mastheadHelpPanel','aria-labelledby':'mastheadHelpToggle'}}
          trigger={<Button variant="ghost" size="sm" className="masthead-action masthead-text-action masthead-help-toggle"
              id="mastheadHelpToggle" aria-label={t('nav.help')} disabled={!interactive}>
              <NavigationIcon name="faq"/><span className="masthead-action-label">{t('nav.help')}</span>
            </Button>}>
          {menuLinks([feedbackLink])}
          <ActionMenuItem id="firstUseNoticeOpen" onAction={props.onFirstUse}>
            <NavigationIcon name="firstUse"/>{t('nav.firstUseNotice')}
          </ActionMenuItem>
          {menuLinks([...helpLinks, ...handbookLink])}
        </ActionMenu>
        {props.donationAvailable !== false && (
          <Button variant="ghost" size="sm" className="masthead-action masthead-text-action book-top-donation"
              aria-label={t('nav.donate')} onClick={props.onDonation} disabled={!interactive}>
              <span className="masthead-action-label">{t('nav.donate')}</span>
            </Button>
        )}
        <BookThemeToggle interactive={interactive} surfaces={themeSurfaces} textLabel={t('nav.theme')}/>
        {!compact && <div hidden ref={language}>
          {props.languageControl}
        </div>}
        {compact ? <MastheadOverview host={props} developerSettings={{
          diagnosticsEnabled:props.diagnosticsEnabled, onToggleDiagnostics:props.onToggleDiagnostics,
          testFeatures, onToggleTestFeatures:toggleTestFeatures,
        }} open={interactive && overviewOpen} onOpenChange={setOverviewOpen} trigger={menuTrigger} installsLink={installsLink} statusLink={statusLink} aboutLinks={aboutLinks} themeSurfaces={themeSurfaces}/> : <ActionMenu
          trigger={menuTrigger} label={t('nav.more')} open={interactive && menuOpen}
          align="start" sideOffset={8} minimumWidth={220} className="masthead-menu-panel"
          onOpenChange={(open) => {
            if (open) {
              setLanguagesOpen(false);
              setDeveloperOpen(false);
            }
            onMenuOpenChange(open);
          }} content={{ref:content, id:'mastheadMenuPanel','aria-labelledby':'mastheadMenuToggle',
              onEscapeKeyDown: event => {
                if (languagesOpen||developerOpen) {
                  event.preventDefault();
                  backToMenu();
                }
              },
              onKeyDown: event => {
                if ((languagesOpen||developerOpen) && event.key === 'ArrowLeft') {
                  event.preventDefault();
                  backToMenu();
                }
              },
            }}>
              {developerOpen ? <>
                <DropdownMenu.Item className="ui-menu-item" onSelect={event=>{event.preventDefault();backToMenu();}}>
                  <ChevronLeft aria-hidden="true"/>{t('developer.options')}
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="ui-menu-separator"/>
                <DropdownMenu.CheckboxItem className="ui-menu-item" id="runtimeDiagnosticsToggle"
                  checked={props.diagnosticsEnabled} onCheckedChange={props.onToggleDiagnostics}>
                  <ActivityLogIcon/>{t('diagnostics.toggle')}<DropdownMenu.ItemIndicator><CheckIcon/></DropdownMenu.ItemIndicator>
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem className="ui-menu-item" id="betaFeaturesToggle" checked={testFeatures}
                  onCheckedChange={toggleTestFeatures}>
                  <FlaskConical/>{t('developer.betaFeatures')}<DropdownMenu.ItemIndicator><CheckIcon/></DropdownMenu.ItemIndicator>
                </DropdownMenu.CheckboxItem>
              </> : languagesOpen ? (
                <>
                  <DropdownMenu.Item
                    className="ui-menu-item"
                    aria-label={`${t('action.back')} | ${t('ui.language')}`}
                    onSelect={(event) => {
                      event.preventDefault();
                      backToMenu();
                    }}
                  >
                    <ChevronLeft aria-hidden="true" />
                    {t('ui.language')}
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="ui-menu-separator" />
                  <DropdownMenu.RadioGroup
                    className="masthead-menu-language"
                    aria-label={t('ui.language')}
                    value={locale}
                    onValueChange={(value) => {
                      const select = language.current?.querySelector('select');
                      if (select) {
                        select.value = value;
                        select.dispatchEvent(new Event('change', { bubbles: true }));
                      }
                    }}
                  >
                    {UI_LOCALES.map((value) => (
                      <DropdownMenu.RadioItem key={value} className="ui-menu-item" value={value}>
                        {t(UI_LOCALE_LABELS[value])}
                        <DropdownMenu.ItemIndicator>
                          <CheckIcon />
                        </DropdownMenu.ItemIndicator>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </>
              ) : (
                <>
                  {desktopInstallsLink && <DropdownMenu.Item asChild>
                    <Link className="ui-menu-item" href={desktopInstallsLink.href} {...(props.nativeLinks ? {} : {rememberEntry:true})}>
                      {desktopInstallsLink.icon}{desktopInstallsLink.label}
                    </Link>
                  </DropdownMenu.Item>}
                  {variant === 'lobby' && props.onReplay && <>
                    <ActionMenuItem id="watchReplayButton" onAction={props.onReplay}><PlaySquare aria-hidden="true"/>{t('lobby.watchReplay')}</ActionMenuItem>
                    <DropdownMenu.Separator className="ui-menu-separator" />
                  </>}
                  <DropdownMenu.Group aria-label={t('nav.site')}>
                    <DropdownMenu.Label className="masthead-menu-heading">{t('nav.site')}</DropdownMenu.Label>
                    {props.onCommunity && <ActionMenuItem id="communityOpen" onAction={props.onCommunity}>
                      <UsersRound aria-hidden="true"/>{t('nav.community')}
                    </ActionMenuItem>}
                    {props.donationAvailable !== false && (
                      <DropdownMenu.Item className="ui-menu-item book-menu-donation" onSelect={props.onDonation}>
                        <HeartIcon aria-hidden="true" />
                        {t('nav.donate')}
                      </DropdownMenu.Item>
                    )}
                    {menuLinks([statusLink])}
                  </DropdownMenu.Group>
                  <DropdownMenu.Separator className="ui-menu-separator" />
                  <DropdownMenu.Group aria-label={t('nav.settings')}>
                    <DropdownMenu.Label className="masthead-menu-heading">{t('nav.settings')}</DropdownMenu.Label>
                    <DropdownMenu.CheckboxItem
                      className="ui-menu-item"
                      id={variant === 'lobby' ? 'lobbyLessMotion' : 'lessMotionToggle'}
                      checked={props.lessMotion}
                      onCheckedChange={props.onToggleMotion}
                    >
                      <ActivityLogIcon />
                      {t('nav.lessMotion')}
                      <DropdownMenu.ItemIndicator>
                        <CheckIcon />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.CheckboxItem>
                    <DropdownMenu.Item
                      className="ui-menu-item masthead-language-trigger"
                      onSelect={(event) => {
                        event.preventDefault();
                        setLanguagesOpen(true);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowRight') {
                          event.preventDefault();
                          setLanguagesOpen(true);
                        }
                      }}
                    >
                      <Languages aria-hidden="true" />
                      {t('ui.language')}
                      <span className="masthead-language-name">{t(UI_LOCALE_LABELS[locale])}</span>
                      <ChevronRight aria-hidden="true" />
                    </DropdownMenu.Item>
                    <DropdownMenu.Item className="ui-menu-item masthead-developer-trigger"
                      onSelect={event=>{event.preventDefault();setDeveloperOpen(true);}}
                      onKeyDown={event=>{if(event.key==='ArrowRight'){event.preventDefault();setDeveloperOpen(true);}}}>
                      <Code aria-hidden="true"/>{t('developer.options')}<ChevronRight aria-hidden="true"/>
                    </DropdownMenu.Item>
                  </DropdownMenu.Group>
                  <DropdownMenu.Separator className="ui-menu-separator" />
                  <DropdownMenu.Group aria-label={t('nav.aboutSite')}>
                    <DropdownMenu.Label className="masthead-menu-heading">{t('nav.aboutSite')}</DropdownMenu.Label>
                    {menuLinks(aboutLinks)}
                  </DropdownMenu.Group>
                </>
              )}
        </ActionMenu>}
      </nav>
      {props.librarySearchRef && <div className="masthead-library-search" ref={props.librarySearchRef}/>}
      <div className="masthead-trailing">
        <MastheadInbox compact={compact} interactive={interactive} homeHref={props.launcherHref} assetUrl={props.assetUrl} nativeLinks={props.nativeLinks}/>
        {accountsEnabled && !compact && <AccountMenu interactive={interactive} assetUrl={props.assetUrl}/>}
      </div>
      </Tooltip.Provider>
    </header>
    {mobileNavigation && <SiteBottomNavigation className="launcher-bottom-navigation" activeId={section ?? currentPage ?? ''}
      items={[
        {id:'library', href:props.launcherHref, label:t('nav.single'), icon:Gamepad2},
        {id:'lobby', href:lobbyHref, label:t('nav.lobby'), icon:UsersRound},
        {id:'home', href:launcherSectionHref(props.launcherHref, 'home'), label:t('launcher.home'), icon:House},
      ]}
      renderLink={(item, link) => <Link href={item.href} {...link}/>}
    />}
  </>;
}
