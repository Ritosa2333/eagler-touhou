import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Menu as DropdownMenu } from '@base-ui/react/menu';
import { Tooltip } from '@base-ui/react/tooltip';
import { siGithub, siDiscord, siQq } from 'simple-icons';
import {
  Languages,
  ChevronDown,
  Contrast,
  Search,
  X,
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
  UsersRound,
} from 'lucide-react';
import { Button } from '../../ui/button';
import { ActionMenu, ActionMenuItem, ActionMenuLink } from '../../ui/action-menu';
import { useLocale } from '../../i18n';
import { useCompactNavigation } from '../../navigation/navigation-motion';
import { useSurfaceLayerState } from '../../navigation/surface-layer';
import { AppLink } from './AppLink';
import { useBookTheme } from './BookThemeToggle';
import { BackgroundSettings, type BackgroundSurface } from './CustomBackground';
import { AppearancePreferences } from './LauncherPreferences';
import { isTh09RatingPage, SERVICE_STATUS_URL } from '../documents/catalog';
import { MastheadOverview, type MastheadSiteLink } from './MastheadOverview';
import { useLocation } from 'react-router';
import { AccountMenu } from './AccountMenu';
import { NavigationIcon } from './NavigationIcon';
import {SiteBottomNavigation} from './SiteNavigation';
import { BookWordmark } from './SiteBrand';
import { useSearchShortcut } from './LibrarySearch';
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
  const theme = useBookTheme();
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
  type Submenu = 'language' | 'developer' | 'about';
  const changeLanguage = (value:string) => {
    const select = language.current?.querySelector('select');
    if (!select || value === select.value) return;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const content = useRef<HTMLDivElement>(null);
  const siteContent = useRef<HTMLDivElement>(null);
  const [submenu, setSubmenu] = useState<Submenu | null>(null);
  const returnTo = useRef<Submenu | null>(null);
  const [testFeatures,setTestFeatures]=useState(false);
  useLayoutEffect(() => {if (interactive) setTestFeatures(testFeaturesEnabled(window));}, [interactive]);
  const toggleTestFeatures = () => reloadTestFeatures(window, !testFeatures);
  const masthead = useRef<HTMLElement>(null);
  const mobileNavigation = !profileOpen && !props.replayActive && variant !== 'help' && !section;
  const mobileHeader = mobileNavigation || variant === 'help';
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
  function submenuTrigger(panel: Submenu, icon: ReactNode, label: string) {
    return <DropdownMenu.Item className={`ui-menu-item masthead-${panel}-trigger`} closeOnClick={false}
      onClick={() => setSubmenu(panel)} onKeyDown={event => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          setSubmenu(panel);
        }
      }}>
      {icon}{label}
      {panel === 'language' && <small>{t(UI_LOCALE_LABELS[locale])}</small>}
      <ChevronRight aria-hidden="true"/>
    </DropdownMenu.Item>;
  }
  const backToMenu = () => {
    returnTo.current = submenu;
    setSubmenu(null);
  };
  useLayoutEffect(() => {
    const site = submenu === 'about' || returnTo.current === 'about';
    if (!site && !menuOpen) return;
    const target = submenu === 'language' ? '[role="menuitemradio"][data-checked]'
      : submenu ? '.ui-menu-item' : returnTo.current ? `.masthead-${returnTo.current}-trigger` : '';
    if (target) (site ? siteContent : content).current?.querySelector<HTMLElement>(target)?.focus();
    returnTo.current = null;
  }, [submenu, menuOpen]);
  const lobbyHref = withUiLanguage(props.assetUrl('lobby.html'), locale);
  const installsLink: MastheadSiteLink | undefined = section === 'installs' ? undefined : {
    href: launcherSectionHref(props.launcherHref, 'installs'), icon: <Download aria-hidden="true"/>, label: t('downloadTasks.pageTitle'),
  };
  const desktopInstallsLink = variant === 'library' && !section && !profileOpen ? undefined : installsLink;
  const communityLinks: MastheadSiteLink[] = [
    {href:'https://discord.gg/D9HnWx4t86', label:'Discord', path:siDiscord.path},
    {href:'https://qm.qq.com/q/XFO8KoiegU', label:t('community.feedbackGroup'), path:siQq.path},
    {href:'https://qm.qq.com/q/eeUrxIltug', label:t('community.chatGroup'), path:siQq.path},
  ].map(({href,label,path}) => ({href,label,external:true,
    icon:<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" stroke="none" d={path}/></svg>}));
  const helpLinks: MastheadSiteLink[] = [
    {
      href: 'https://feedback.touhouonline.com/', external: true,
      icon: <span className="masthead-help-icon"><NavigationIcon name="feedback"/></span>,
      label: <span className="masthead-help-copy">{t('nav.feedback')}<small>{t('nav.feedbackDescription')}</small></span>,
    },
    {
      href: props.faqHref,
      icon: <span className="masthead-help-icon"><NavigationIcon name="faq"/></span>,
      label: <span className="masthead-help-copy">{t('nav.faq')}<small>{t('nav.faqDescription')}</small></span>,
    },
    {href: withUiLanguage(props.assetUrl(MULTIPLAYER_GUIDE_PATH.slice(1)), locale), icon: <NavigationIcon name="multiplayerGuide"/>, label: t('multiplayerGuide.title')},
  ];
  const handbookLink = uiReviewEnabled ? [{href: withUiLanguage(props.assetUrl('ui-review.html'), locale), icon: <NavigationIcon name="handbook"/>, label: t('nav.uiHandbook'), external: true}] : [];
  const statusLink: MastheadSiteLink = {href: withUiLanguage(SERVICE_STATUS_URL, locale), external: true, icon: <ActivityLogIcon aria-hidden="true"/>, label: t('nav.serviceStatus')};
  const aboutLinks: MastheadSiteLink[] = [
    {href: props.aboutHref, icon: <InfoCircledIcon/>, label: t('nav.siteInfo')},
    {href: 'https://github.com/YomotsuHisami/eagler-touhou', icon: <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" stroke="none" d={siGithub.path}/></svg>, label: 'GitHub', external: true},
    ...(props.migrationHref ? [{href: props.migrationHref, icon: <ReaderIcon/>, label: t('nav.oldSiteMigration'), policy: props.migrationPolicyKnown ? 'host-manifest-origin-migration-policy/1' : undefined}] : []),
    {href: withUiLanguage(props.assetUrl('terms.html'), locale), icon: <FileText aria-hidden="true"/>, label: t('document.terms')},
    {href: withUiLanguage(props.assetUrl('privacy.html'), locale), icon: <ShieldCheck aria-hidden="true"/>, label: t('nav.privacyPolicy')},
  ];
  const menuLinks = (links: readonly MastheadSiteLink[]) => links.map(({href, icon, label, external, policy}) => <ActionMenuLink key={href} href={href} data-policy={policy} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
    {icon}{label}
  </ActionMenuLink>);
  const menuTrigger = <Button ref={theme.trigger} variant="ghost" size="icon"
    className="masthead-action masthead-text-action masthead-menu-toggle" id="mastheadMenuToggle"
    aria-label={t(compact ? 'nav.expandSidebar' : 'nav.settings')} disabled={!interactive}>
    <NavigationIcon name="menu"/><span className="masthead-action-label">{t('nav.settings')}</span><ChevronDown aria-hidden="true"/>
  </Button>;
  const appearance = <BackgroundSettings originRef={theme.trigger} open={theme.open} onOpenChange={theme.setOpen}
    dark={theme.dark} onThemeChange={theme.changeTheme} surfaces={themeSurfaces}>
    <AppearancePreferences lessMotion={props.lessMotion} onToggleMotion={props.onToggleMotion}/>
  </BackgroundSettings>;
  const title = submenu === 'language' ? t('ui.language') : submenu === 'developer' ? t('developer.options')
    : t('nav.settings');
  const siteTitle = submenu === 'about' ? t('nav.aboutSite') : t('nav.site');
  const sectionTrigger = (id: string, label: string) =>
    <Button variant="ghost" size="sm" className="masthead-action masthead-text-action masthead-section-toggle"
      id={id} aria-label={label} disabled={!interactive}>{label}<ChevronDown aria-hidden="true"/></Button>;
  return <>
    <header
      ref={masthead}
      className={`masthead book-masthead${variant === 'lobby' ? ' lobby-masthead' : ''}`}
      data-mobile-header={mobileHeader}
    >
      <div className="masthead-leading">
      <Link className="brand book-brand" id="launcherLink" href={props.launcherHref} aria-label="東方 Online">
        <BookWordmark/>
        <time
          className="brand-version"
          id="brandUpdateAge"
          title={props.updatedAge?.title}
          dateTime={props.updatedAge?.dateTime}
        >
          {props.updatedAge?.text ?? t('brand.neverUpdated')}
        </time>
      </Link>
      <Tooltip.Provider delay={0}>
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
          minimumWidth={260} className="masthead-menu-panel" content={{id:'mastheadHelpPanel','aria-labelledby':'mastheadHelpToggle'}}
          trigger={sectionTrigger('mastheadHelpToggle', t('nav.help'))}>
          <MenuHeading label={t('nav.help')}/>
          {menuLinks(helpLinks)}
          <ActionMenuItem id="firstUseNoticeOpen" onAction={props.onFirstUse}>
            <NavigationIcon name="firstUse"/>{t('nav.firstUseNotice')}
          </ActionMenuItem>
          {menuLinks(handbookLink)}
          <DropdownMenu.Item className="masthead-menu-close" aria-label={t('action.close')}><X aria-hidden="true"/></DropdownMenu.Item>
        </ActionMenu>
        {!compact && <div hidden ref={language}>{props.languageControl}</div>}
        {compact ? <MastheadOverview host={{...props, onAppearance:() => theme.setOpen(true)}} developerSettings={{
          diagnosticsEnabled:props.diagnosticsEnabled, onToggleDiagnostics:props.onToggleDiagnostics,
          testFeatures, onToggleTestFeatures:toggleTestFeatures,
        }} open={interactive && overviewOpen} onOpenChange={setOverviewOpen} trigger={menuTrigger}
          communityLinks={communityLinks} statusLink={statusLink} aboutLinks={aboutLinks}
          helpLinks={{articles: helpLinks, handbook: handbookLink}}
          appearanceReady={theme.ready}/> : <ActionMenu
          trigger={menuTrigger} label={title} open={interactive && menuOpen}
          align="start" sideOffset={8} minimumWidth={280} className="masthead-menu-panel"
          onOpenChange={(open, details) => {
            if (details?.reason === 'escape-key' && submenu) {
              details.cancel();
              backToMenu();
              return;
            }
            if (open) setSubmenu(null);
            onMenuOpenChange(open);
          }} content={{ref:content, id:'mastheadMenuPanel','aria-labelledby':'mastheadMenuToggle',
              onKeyDown: event => {
                if (submenu && event.key === 'ArrowLeft') {
                  event.preventDefault();
                  backToMenu();
                }
              },
            }}>
              <MenuHeading label={title} back={submenu ? backToMenu : undefined}/>
              {submenu === 'developer' ? <>
                <DropdownMenu.CheckboxItem closeOnClick className="ui-menu-item" id="runtimeDiagnosticsToggle"
                  checked={props.diagnosticsEnabled} onCheckedChange={props.onToggleDiagnostics}>
                  <ActivityLogIcon/>{t('diagnostics.toggle')}<DropdownMenu.CheckboxItemIndicator><CheckIcon/></DropdownMenu.CheckboxItemIndicator>
                </DropdownMenu.CheckboxItem>
                <DropdownMenu.CheckboxItem closeOnClick className="ui-menu-item" id="betaFeaturesToggle" checked={testFeatures}
                  onCheckedChange={toggleTestFeatures}>
                  <FlaskConical/>{t('developer.betaFeatures')}<DropdownMenu.CheckboxItemIndicator><CheckIcon/></DropdownMenu.CheckboxItemIndicator>
                </DropdownMenu.CheckboxItem>
              </> : submenu === 'language' ? (
                  <DropdownMenu.RadioGroup
                    className="masthead-menu-language"
                    aria-label={t('ui.language')}
                    value={locale}
                    onValueChange={changeLanguage}
                  >
                    {UI_LOCALES.map((value) => (
                      <DropdownMenu.RadioItem closeOnClick key={value} className="ui-menu-item" value={value}>
                        {t(UI_LOCALE_LABELS[value])}
                        <DropdownMenu.RadioItemIndicator>
                          <CheckIcon />
                        </DropdownMenu.RadioItemIndicator>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
              ) : (
                <>
                  <ActionMenuItem className="book-theme-toggle" disabled={!theme.ready} aria-haspopup="dialog" onAction={() => theme.setOpen(true)}>
                    <Contrast aria-hidden="true"/>{t('nav.appearance')}<ChevronRight aria-hidden="true"/>
                  </ActionMenuItem>
                  {submenuTrigger('language', <Languages aria-hidden="true"/>, t('ui.language'))}
                  {submenuTrigger('developer', <Code aria-hidden="true"/>, t('developer.options'))}
                  {(desktopInstallsLink || (variant === 'lobby' && props.onReplay)) && <DropdownMenu.Separator className="ui-menu-separator"/>}
                  {desktopInstallsLink && <ActionMenuLink render={
                    <Link href={desktopInstallsLink.href} {...(props.nativeLinks ? {} : {rememberEntry:true})}>
                      {desktopInstallsLink.icon}{desktopInstallsLink.label}
                    </Link>
                  }/>}
                  {variant === 'lobby' && props.onReplay &&
                    <ActionMenuItem id="watchReplayButton" onAction={props.onReplay}><PlaySquare aria-hidden="true"/>{t('lobby.watchReplay')}</ActionMenuItem>}
                </>
              )}
          <DropdownMenu.Item className="masthead-menu-close" aria-label={t('action.close')}><X aria-hidden="true"/></DropdownMenu.Item>
        </ActionMenu>}
        {!compact && <>
          <ActionMenu trigger={sectionTrigger('mastheadCommunityToggle', t('nav.community'))} label={t('nav.community')}
            align="start" sideOffset={8} minimumWidth={260} className="masthead-menu-panel"
            content={{id:'mastheadCommunityPanel', 'aria-labelledby':'mastheadCommunityToggle'}}>
            <MenuHeading label={t('nav.community')}/>
            <DropdownMenu.Group className="masthead-community" aria-label={t('nav.community')}>
              {menuLinks(communityLinks)}
            </DropdownMenu.Group>
            <DropdownMenu.Item className="masthead-menu-close" aria-label={t('action.close')}><X aria-hidden="true"/></DropdownMenu.Item>
          </ActionMenu>
          <ActionMenu trigger={sectionTrigger('mastheadSiteToggle', t('nav.site'))} label={siteTitle}
            align="start" sideOffset={8} minimumWidth={260} className="masthead-menu-panel"
            onOpenChange={(open, details) => {
              if (details?.reason === 'escape-key' && submenu === 'about') {
                details.cancel();
                backToMenu();
                return;
              }
              if (open || submenu === 'about') setSubmenu(null);
            }}
            content={{ref:siteContent, id:'mastheadSitePanel', 'aria-labelledby':'mastheadSiteToggle',
              onKeyDown: event => {
                if (submenu === 'about' && event.key === 'ArrowLeft') {
                  event.preventDefault();
                  backToMenu();
                }
              },
            }}>
            <MenuHeading label={siteTitle} back={submenu === 'about' ? backToMenu : undefined}/>
            {submenu === 'about' ? menuLinks(aboutLinks) : <>
              {props.donationAvailable !== false && <ActionMenuItem className="book-menu-donation" onAction={props.onDonation}>
                <HeartIcon aria-hidden="true"/>{t('nav.supportUs')}
              </ActionMenuItem>}
              {menuLinks([statusLink])}
              <DropdownMenu.Separator className="ui-menu-separator"/>
              {submenuTrigger('about', <InfoCircledIcon aria-hidden="true"/>, t('nav.aboutSite'))}
            </>}
            <DropdownMenu.Item className="masthead-menu-close" aria-label={t('action.close')}><X aria-hidden="true"/></DropdownMenu.Item>
          </ActionMenu>
        </>}
        {appearance}
      </nav>
      </Tooltip.Provider>
      </div>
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
      <div className="masthead-trailing">
        {props.librarySearchRef && <MobileSearch target={props.librarySearchRef} active={compact && mobileHeader && interactive}
          label={t(variant === 'lobby' ? 'directory.search' : 'library.search')}/>}
        {accountsEnabled && <Tooltip.Provider delay={0}>
          <AccountMenu interactive={interactive} assetUrl={props.assetUrl} homeHref={props.launcherHref} nativeLinks={props.nativeLinks} compact={compact}/>
        </Tooltip.Provider>}
      </div>
    </header>
    {mobileNavigation && <SiteBottomNavigation className="launcher-bottom-navigation" activeId={section ?? currentPage ?? ''}
      items={[
        {id:'library', href:props.launcherHref, label:t('nav.single'), icon:Gamepad2},
        {id:'lobby', href:lobbyHref, label:t('nav.lobby'), icon:UsersRound},
      ]}
      renderLink={(item, link) => <Link href={item.href} {...link}/>}
    />}
  </>;
}

function MenuHeading({label, back}: {label:string; back?:() => void}) {
  const {t} = useLocale();
  return <div className="masthead-menu-heading">
    {back && <DropdownMenu.Item className="masthead-menu-back" aria-label={t('action.back')} closeOnClick={false} onClick={back}>
      <ChevronLeft aria-hidden="true"/>
    </DropdownMenu.Item>}
    <strong>{label}</strong>
  </div>;
}

function MobileSearch({target, active, label}: {target:React.Ref<HTMLDivElement>; active:boolean; label:string}) {
  const {t} = useLocale();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    row.current?.querySelector<HTMLButtonElement>('.book-compact-search button')?.click();
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }, []);
  useSearchShortcut(trigger, active && !open);
  useLayoutEffect(() => {
    const searchRow = row.current;
    if (!searchRow || !active || !open) return;
    searchRow.querySelector('input')?.focus({preventScroll:true});
    // The search field is portalled from the library or directory.
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    searchRow.addEventListener('keydown', onKeyDown);
    return () => searchRow.removeEventListener('keydown', onKeyDown);
  }, [active, open, close]);
  return <>
    <Button ref={trigger} variant="ghost" size="icon" className="masthead-search-toggle" aria-label={label} aria-keyshortcuts="/" disabled={!active}
      aria-controls="mastheadSearchRow" aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>
      <Search aria-hidden="true"/>
    </Button>
    {/* biome-ignore lint/a11y/useSemanticElements: Older browsers and the mounted DOM do not recognize the search element. */}
    <div role="search" ref={row} className="masthead-search-row" id="mastheadSearchRow" hidden={!active || !open}>
      <div className="masthead-library-search" ref={target}/>
      <Button variant="ghost" size="sm" onClick={close}>{t('action.cancel')}</Button>
    </div>
  </>;
}
