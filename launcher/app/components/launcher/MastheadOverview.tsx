import {useLayoutEffect, useRef, type MouseEvent, type ReactElement, type ReactNode} from 'react';
import {ArrowLeft, Code, Contrast, Heart, Info, Languages, PlaySquare, X} from 'lucide-react';
import {NavigationIcon} from './NavigationIcon';
import {useLocale} from '../../i18n';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {Button} from '../../ui/button';
import {Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger} from '../../ui/dialog';
import {useContentMotion} from '../../ui/use-surface-motion';
import {SettingsField, SettingsGroup, SettingsRowContent} from '../settings/SettingsGroup';
import {MastheadTooltip} from './MastheadTooltip';
import type {LauncherMastheadProps} from './LauncherMasthead';
import {BookWordmark} from './SiteBrand';
import {LauncherDeveloperFields, type LauncherDeveloperSettings} from './LauncherPreferences';

export interface MastheadSiteLink {
  href: string;
  icon: ReactNode;
  label: ReactNode;
  external?: boolean;
  policy?: string;
}
type OverviewPanel = 'language' | 'developer' | 'about';

export function MastheadOverview({host, developerSettings, open, onOpenChange, trigger, communityLinks, statusLink, aboutLinks, helpLinks, appearanceReady}: {
  host: LauncherMastheadProps & {onAppearance(): void};
  developerSettings: LauncherDeveloperSettings;
  open: boolean;
  onOpenChange(open: boolean): void;
  trigger: ReactElement;
  communityLinks: readonly MastheadSiteLink[];
  statusLink: MastheadSiteLink;
  aboutLinks: readonly MastheadSiteLink[];
  helpLinks: {articles: readonly MastheadSiteLink[]; handbook: readonly MastheadSiteLink[]};
  appearanceReady: boolean;
}) {
  const {t} = useLocale();
  const [panel, setPanel] = useSurfaceLayerState<OverviewPanel | null>('masthead-subpage',null);
  const panelMotion = useContentMotion<HTMLDivElement>(open ? panel ?? 'main' : null);
  const back = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  const returnPanel = useRef<OverviewPanel | undefined>(undefined);
  const actionAfterClose = useRef<'onAppearance' | 'onDonation' | 'onFirstUse' | 'onReplay' | null>(null);
  const currentHost = useRef(host);
  useLayoutEffect(() => {currentHost.current = host;}, [host]);
  useLayoutEffect(() => {
    if (!open) return;
    if (panel) back.current?.focus();
    else if (returnPanel.current) {
      const menu = content.current?.querySelector('.masthead-overview-scroll');
      if (menu) menu.scrollTop = scrollTop.current;
      content.current?.querySelector<HTMLButtonElement>(`[data-overview-panel="${returnPanel.current}"]`)?.focus({preventScroll:true});
      returnPanel.current = undefined;
    }
  }, [open, panel]);
  const title = panel === 'language' ? t('ui.language') : panel === 'developer' ? t('developer.options')
    : panel === 'about' ? t('nav.aboutSite') : t('nav.main');
  function openPanel(next: OverviewPanel) {
    scrollTop.current = content.current?.querySelector('.masthead-overview-scroll')?.scrollTop ?? 0;
    returnPanel.current = next;
    setPanel(next);
  }
  function openAfterClose(action: NonNullable<typeof actionAfterClose.current>) {
    actionAfterClose.current = action;
    onOpenChange(false);
  }
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const {href, target} = event.currentTarget;
    if (target === '_blank') onOpenChange(false);
    else if (href === window.location.href) {
      event.preventDefault();
      onOpenChange(false);
    } else {
      event.preventDefault();
      window.location.replace(href);
    }
  }
  function overviewLinks(links: readonly MastheadSiteLink[]) {
    return links.map(({href, icon, label, external, policy}) => <Button key={href} variant="ghost" size="row" className="settings-navigation-row"
      render={<a href={href} data-policy={policy} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}
        onClick={follow}/>}>
      <SettingsRowContent icon={icon}>{label}</SettingsRowContent>
    </Button>);
  }
  return <Dialog open={open} onOpenChange={(next, details) => {
    if (details.reason === 'escape-key' && panel) {
      details.cancel();
      setPanel(null);
      return;
    }
    const target = details.event.target;
    if (details.reason === 'outside-press' && (!open || (target instanceof Element && target.closest('#mastheadMenuToggle')))) {
      details.cancel();
      return;
    }
    if (next) {
      actionAfterClose.current = null;
      returnPanel.current = undefined;
      setPanel(null);
    }
    onOpenChange(next);
  }} onOpenChangeComplete={visible => {
    if (visible) return;
    const action = actionAfterClose.current;
    actionAfterClose.current = null;
    // Closing the drawer pops its history entry. Resolve the action on the
    // committed parent so a routed dialog cannot copy the retired drawer.
    if (action) queueMicrotask(() => currentHost.current[action]?.());
  }}>
    <MastheadTooltip label={t('nav.settings')}><DialogTrigger render={trigger}/></MastheadTooltip>
    <DialogContent ref={content} id="mastheadMenuPanel" className="masthead-overview" overlayClassName="masthead-overview-overlay" aria-describedby={undefined} showClose={false}>
      <header className="masthead-overview-heading">
        {panel ? <div className="masthead-overview-subheading">
          <Button ref={back} type="button" variant="ghost" size="icon" aria-label={t('action.back')} onClick={() => setPanel(null)}><ArrowLeft aria-hidden="true"/></Button>
          <DialogTitle>{title}</DialogTitle>
        </div> : <><DialogTitle className="sr-only">{title}</DialogTitle><BookWordmark/></>}
        <DialogClose render={<Button variant="ghost" size="icon" aria-label={t('action.close')}><X aria-hidden="true"/></Button>}/>
      </header>
      <div ref={panelMotion} className="masthead-overview-scroll" key={panel ?? 'main'}>
        {panel === 'language' ? <SettingsGroup>
          <SettingsField label={title}>{host.languageControl}</SettingsField>
        </SettingsGroup> : panel === 'developer' ? <SettingsGroup>
          <LauncherDeveloperFields settings={developerSettings}/>
        </SettingsGroup> : panel === 'about' ? <SettingsGroup>
          {overviewLinks(aboutLinks)}
        </SettingsGroup> : <>
          <section className="masthead-overview-group" aria-labelledby="masthead-overview-help">
            <h3 id="masthead-overview-help">{t('nav.help')}</h3>
            {overviewLinks(helpLinks.articles)}
            <Button id="firstUseNoticeOpen" variant="ghost" size="row" className="settings-navigation-row" onClick={() => openAfterClose('onFirstUse')}>
              <SettingsRowContent icon={<NavigationIcon name="firstUse"/>}>{t('nav.firstUseNotice')}</SettingsRowContent>
            </Button>
            {overviewLinks(helpLinks.handbook)}
          </section>
          <section className="masthead-overview-group" aria-labelledby="masthead-overview-more">
            <h3 id="masthead-overview-more">{t('nav.settings')}</h3>
            <Button variant="ghost" size="row" className="settings-navigation-row masthead-overview-theme"
              disabled={!appearanceReady} aria-haspopup="dialog" onClick={() => openAfterClose('onAppearance')}>
              <SettingsRowContent icon={<Contrast aria-hidden="true"/>}>{t('nav.appearance')}</SettingsRowContent>
            </Button>
            <Button variant="ghost" size="row" className="settings-navigation-row" data-overview-panel="language" onClick={() => openPanel('language')}>
              <SettingsRowContent icon={<Languages aria-hidden="true"/>}>{t('ui.language')}</SettingsRowContent>
            </Button>
            <Button variant="ghost" size="row" className="settings-navigation-row" data-overview-panel="developer" onClick={() => openPanel('developer')}>
              <SettingsRowContent icon={<Code aria-hidden="true"/>}>{t('developer.options')}</SettingsRowContent>
            </Button>
            {host.variant === 'lobby' && host.onReplay && <Button id="watchReplayButton" variant="ghost" size="row"
              className="settings-navigation-row" onClick={() => openAfterClose('onReplay')}>
              <SettingsRowContent icon={<PlaySquare aria-hidden="true"/>}>{t('lobby.watchReplay')}</SettingsRowContent>
            </Button>}
          </section>
          <section className="masthead-overview-group masthead-community" aria-label={t('nav.community')}>
            <h3>{t('nav.community')}</h3>
            {overviewLinks(communityLinks)}
          </section>
          <section className="masthead-overview-group" aria-label={t('nav.site')}>
            <h3>{t('nav.site')}</h3>
            {host.donationAvailable !== false && <Button variant="ghost" size="row" className="settings-navigation-row" onClick={() => openAfterClose('onDonation')}>
              <SettingsRowContent icon={<Heart aria-hidden="true"/>}>{t('nav.supportUs')}</SettingsRowContent>
            </Button>}
            {overviewLinks([{...statusLink, label:t('nav.shortServiceStatus')}])}
            <Button variant="ghost" size="row" className="settings-navigation-row" data-overview-panel="about" onClick={() => openPanel('about')}>
              <SettingsRowContent icon={<Info aria-hidden="true"/>}>{t('nav.aboutSite')}</SettingsRowContent>
            </Button>
          </section>
        </>}
      </div>
    </DialogContent>
  </Dialog>;
}
