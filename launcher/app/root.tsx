import { useDocumentUiLocale } from './navigation/document-locale';
import type {LauncherWindow} from '../src/launcher/app-types.mts';
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useHref, useLocation, useNavigate } from 'react-router';
import { useEffect, useRef, lazy, Suspense, type ReactNode } from 'react';
import {
  OriginalBootstrapHead,
  OriginalPreloads,
  OriginalModuleRequestMark,
  OriginalBootstrapTail,
} from './components/startup/OriginalBootstrap';
import { AppShellDeploymentMeta } from './components/startup/AppShellDeploymentMeta';
import { InitialLauncher, InitialDocumentBody, OriginalNoscript } from './components/startup/InitialLauncher';
import './ui/foundation.css';
import '@fontsource-variable/noto-sans-sc';
import './components/launcher/lobby-options.css';
import './components/launcher/shared-options.css';
import './components/launcher/book-ui.css';
import './components/launcher/book-surfaces.css';
import './components/room/room-light.css';
import './ui/system.css';
import './ui/tailwind.css';
import './components/launcher/book-library.css';
import './components/launcher/masthead.css';
import './components/launcher/launcher-chrome.css';
import './components/launcher/options-sheet.css';
import './components/settings/settings-ui.css';
import './ui/scrollbars.css';
import { UiTheme } from './ui/theme';
import { BackgroundController } from './components/launcher/CustomBackground';
import { UiScrollbars } from './ui/scrollbars';
import { isLauncherHomePath, LOBBY_PATH } from './navigation/addresses';
import UptimeRoute from './routes/uptime';
import {StandalonePageLoading} from './standalone-pages';
import { helpDocumentAtPath, isStandalonePage, isTh09RatingPage } from './components/documents/catalog';
import { isPreviewOnlyPage } from './release-features';
import { SITE_BRAND_PREPAINT_SCRIPT } from '../lib/site-brand.mjs';
import {launcherSection, profileSettingsPanel} from './components/launcher/launcher-sections';
import {localLayerOwnsPageScroll, pageOf, type PageLocation} from './navigation/page-history';
import {documentEntranceCss, documentEntranceScript} from './navigation/page-entrance';

const BrowserLauncher = typeof window === 'undefined' ? InitialLauncher : lazy(async () => {
  try {
    const { BrowserLauncher } = await import('./BrowserLauncher');
    return { default: BrowserLauncher };
  } catch (error) {
    const {__eaglerBoot: boot}: LauncherWindow = window;
    if (boot) boot.fail('script-load', String(error));
    else if (document.documentElement.dataset.lobbyBoot) document.documentElement.dataset.lobbyBoot = 'failed';
    else throw error;
    return { default: InitialLauncher };
  }
});
const HelpRoute = lazy(() => import('./routes/help'));
const RatingsRoute = lazy(() => import('./routes/th09-ratings'));

// Inline layers share the page position. A full page restores its own history entry.
const pageScrollKey = (location: PageLocation & {key: string}) => {
  if (helpDocumentAtPath(location.pathname)) return location.key;
  if (localLayerOwnsPageScroll(location) || /^\/profile\.html\/?$/.test(location.pathname)) return location.key;
  if (/^\/u\/[^/]+\/?$/.test(location.pathname)) {
    if (profileSettingsPanel(location.hash)) return location.pathname + ':settings';
    if (new URLSearchParams(location.search).has('social') || location.hash === '#profile-friends')
      return location.pathname + ':social';
  }
  if (isLauncherHomePath(location.pathname) && pageOf(location) === 'single-options') return location.key;
  const section = launcherSection(location);
  return section ? `${location.pathname}?section=${section}` : location.pathname;
};

export function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const previewOnly = isPreviewOnlyPage(pathname);
  const review = !previewOnly && (/^\/ui-review\.html\/?$/.test(pathname) || isStandalonePage(pathname));
  const home = previewOnly || isLauncherHomePath(pathname);
  const locale = useDocumentUiLocale();
  const tabIcon = useHref('/assets/favicon.ico');
  const lobby = LOBBY_PATH.test(pathname);
  // Original boot owns removal. Keep this initial prop constant so later SPA
  // route renders cannot reintroduce the document's retired loading gate.
  const initialLobby = useRef(lobby).current;
  return (
    <html
      data-ui-app=""
      lang={locale}
      data-ui-locale={locale}
      data-ui-home={home ? '' : undefined}
      className="dark"
      data-book-theme="dark"
      data-original-entry={initialLobby ? 'lobby' : 'library'}
      data-lobby-boot={initialLobby ? 'loading' : undefined}
      suppressHydrationWarning
    >
      <head>
        <meta charSet="utf-8" />
        <link rel="icon" type="image/x-icon" href={tabIcon} />
        <style id="ui-style-layers">{'@layer properties,foundation,theme,base,components,utilities;'}</style>
        <style id="ui-document-entrance">{documentEntranceCss}</style>
        <script suppressHydrationWarning>{documentEntranceScript}</script>
        <meta name="darkreader-lock" />
        <script>{`try{var theme=JSON.parse(localStorage.getItem('eagler.book.theme'));if(theme==='light'||theme==='dark'){document.documentElement.setAttribute('data-book-theme',theme);document.documentElement.className=theme;}}catch(e){}`}</script>
        {!review && <OriginalBootstrapHead />}
        <AppShellDeploymentMeta />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=contain" />
        <Meta />
        <Links />
      </head>
      <InitialDocumentBody lobby={lobby}>
        <UiTheme />
        <BackgroundController />
        <UiScrollbars />
        {!review && <OriginalNoscript lobby={lobby} locale={locale} />}
        {!review && <OriginalPreloads />}
        {children}
        {/* The parser owns this bootstrap; server/client minifiers may rename its local functions. */}
        <script suppressHydrationWarning>{SITE_BRAND_PREPAINT_SCRIPT}</script>
        <ScrollRestoration getKey={pageScrollKey} />
        {!review && <OriginalModuleRequestMark />}
        <Scripts data-eagler-entry="true" />
        {!review && <OriginalBootstrapTail />}
      </InitialDocumentBody>
    </html>
  );
}
/** Framework's index.html SPA fallback renders this rather than App. */
export function HydrateFallback() {
  const pathname = useLocation().pathname;
  if (isTh09RatingPage(pathname) && !isPreviewOnlyPage(pathname)) return <Suspense fallback={<StandalonePageLoading titleKey="th09.ratingBoard"/>}><RatingsRoute /></Suspense>;
  const help = helpDocumentAtPath(pathname);
  return help ? (
    <Suspense fallback={<StandalonePageLoading titleKey={help.title}/>}>
      <HelpRoute />
    </Suspense>
  ) : isStandalonePage(pathname) && !isPreviewOnlyPage(pathname) ? (
    <UptimeRoute />
  ) : (
    <InitialLauncher />
  );
}
/** The document root, not a route component, owns the unkeyed Player/iframe. */
export default function App() {
  const location = useLocation(),
    navigate = useNavigate(),
    pathname = location.pathname,
    previewOnly = isPreviewOnlyPage(pathname);
  useEffect(() => {
    if (previewOnly) navigate({ pathname: '/', search: location.search }, { replace: true });
  }, [location.search, navigate, previewOnly]);
  if (previewOnly) return <InitialLauncher />;
  const review = /^\/ui-review\.html\/?$/.test(pathname) || isStandalonePage(pathname);
  return review ? (
    <Outlet />
  ) : (
    <>
      <Suspense fallback={<InitialLauncher />}><BrowserLauncher /></Suspense>
      <Outlet />
    </>
  );
}
