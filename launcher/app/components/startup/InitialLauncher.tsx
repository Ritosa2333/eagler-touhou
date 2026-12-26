import { MainSelect } from '../launcher/MainSelect';
import { useHref, useLocation } from 'react-router';
import { lazy, Suspense, useRef, type ReactNode } from 'react';
import { PRODUCT_IDS, productEnabledForBuild } from '../../../src/contracts/product-catalog.mts';
import { LocaleProvider, useLocale, translate } from '../../i18n';
import { LibrarySurface } from '../launcher/LibrarySurface';
import { LobbySurface } from '../launcher/LobbySurface';
import { LauncherMasthead } from '../launcher/LauncherMasthead';
import { ProfileLoading } from '../launcher/ProfileLoading';
import { AccountPageLoading } from '../launcher/AccountPageLoading';
import { createLibraryProducts } from '../launcher/products';
import { LobbyRoomTools } from '../directory/LobbyRoomTools';
import {
  UI_LOCALES,
  UI_LOCALE_LABELS,
  localeHome,
  withUiLanguage,
  type UiLocale,
} from '../../../src/launcher/i18n.mts';
import { accountRoute, LOBBY_PATH } from '../../navigation/addresses';
import { launcherHomeLocale } from '../../navigation/initial-ui-locale';
import { accountsEnabled } from '../../release-features';
import { TH09_RATINGS_DOCUMENT } from '../../../lib/frontend-static-manifest.mjs';

const AccountPage = lazy(() => import('../launcher/AccountPage').then(module => ({default:module.AccountPage})));
const ProfilePage = lazy(() => import('../launcher/ProfilePreview').then(module => ({default:module.ProfilePage})));

const assetUrl = (path: string) => path;
const inactive = () => {};
// Main's static compiler uses the default catalog gate, before Host/query policy.
const products = createLibraryProducts(PRODUCT_IDS, assetUrl, (id) => `?game=${id}`).map((product) => ({
  ...product,
  hidden: !productEnabledForBuild(product.id),
}));

/** Published main chrome/cards, using the same view components as the live
 * session. No storage, network, settings owner or Runtime exists in this phase. */
export function InitialLauncher() {
  const { pathname } = useLocation();
  const route = accountsEnabled ? accountRoute(pathname) : null;
  const locale = launcherHomeLocale(pathname) ?? 'zh-CN';
  return (
    <LocaleProvider locale={locale}>
      <InitialSurface
        account={route === 'account'}
        lobby={LOBBY_PATH.test(pathname)}
        profile={route === 'profile'}
      />
    </LocaleProvider>
  );
}

function useInitialHref() {
  const base = useHref('/').replace(/\/$/, '');
  return (path: string) => `${base}/${path.replace(/^\.\//, '')}`;
}

function InitialSurface({ lobby, profile, account }: { lobby: boolean; profile: boolean; account: boolean }) {
  const { locale, t } = useLocale();
  const mastheadUrl = useInitialHref();
  const masthead = (
    <LauncherMasthead
      interactive={false}
      variant={lobby ? 'lobby' : 'library'}
      assetUrl={mastheadUrl}
      launcherHref={mastheadUrl(localeHome(locale))}
      faqHref={withUiLanguage(mastheadUrl('faq.html'), locale)}
      aboutHref={withUiLanguage(mastheadUrl('about.html'), locale)}
      menuOpen={false}
      onMenuOpenChange={inactive}
      lessMotion={false}
      onToggleMotion={inactive}
      onDonation={inactive}
      onFirstUse={inactive}
      languageControl={
        <MainSelect
          className="option-select ui-language-select"
          id="uiLanguageSelect"
          density="compact"
          aria-label={t('ui.language')}
          data-trigger-i18n="ui.language.menu"
          defaultValue={locale}
          disabled
        >
          {UI_LOCALES.map((value) => (
            <option key={value} value={value}>
              {t(UI_LOCALE_LABELS[value])}
            </option>
          ))}
        </MainSelect>
      }
    />
  );
  return account ? (
    <>
      {masthead}
      <Suspense fallback={<AccountPageLoading/>}><AccountPage /></Suspense>
    </>
  ) : profile ? (
    <>
      {masthead}
      <Suspense fallback={<ProfileLoading/>}><ProfilePage /></Suspense>
    </>
  ) : lobby ? (
    <LobbySurface
      masthead={masthead}
      products={[]}
      interactive={false}
      onSelect={inactive}
      onActivate={inactive}
      rankingsHref={mastheadUrl(TH09_RATINGS_DOCUMENT.file)}
      onNetwork={inactive}
      roomTools={<LobbyRoomTools disabled />}
      roomList={null}
      hasRooms={false}
      loading
      emptyState={null}
      roomCount=""
      roomUsersArtwork="assets/room-users.svg"
    />
  ) : (
    <LibrarySurface
      masthead={masthead}
      homeHref={mastheadUrl(localeHome(locale))}
      products={products}
      interactive={false}
      onSelect={inactive}
      onActivate={inactive}
      optionsOpen={false}
    />
  );
}

/** Static help remains readable when scripting is unavailable. */
export function OriginalNoscript({ lobby, locale = 'zh-CN' }: { lobby: boolean; locale?: UiLocale }) {
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);
  const href = useInitialHref();
  const helpHref = (path: string) => href(locale === 'zh-CN' ? path : withUiLanguage(path, locale));
  return (
    <noscript>
      <style>{`
        #eaglerPreload,#lobbyPreload,main[aria-busy="true"]{display:none!important}
        .noscript-message{margin:0;padding:16px;background:var(--kit-card);color:var(--kit-foreground);text-align:center}
        .noscript-message a{display:inline-block;color:inherit;text-decoration:underline}
      `}</style>
      <p className="noscript-message">
        {lobby ? <>
          {t('startup.noScriptLobby')}
          <a href={href(localeHome(locale))}>{t('startup.noScriptHome')}</a>
        </> : <>
          {t('startup.noScriptLauncher')}
          <a href={helpHref('faq.html')}>{t('nav.faq')}</a>
          {t('startup.noScriptAnd')}
          <a href={helpHref('about.html')}>{t('startup.noScriptAbout')}</a>
          {t('startup.noScriptEnd')}
        </>}
      </p>
    </noscript>
  );
}

/** Static class seed only. LauncherApplication owns the live lobby-page token;
 * replacing body.className on navigation would erase other services' classes. */
export function InitialDocumentBody({ lobby, children }: { lobby: boolean; children: ReactNode }) {
  const initialClassName = useRef(lobby ? 'lobby-page' : undefined).current;
  return <body className={initialClassName}>{children}</body>;
}
