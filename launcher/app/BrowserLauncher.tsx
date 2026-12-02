import {requiresTh128CompatibleGameData} from './services/metadata';
import {LaunchActions} from './components/launcher/LaunchActions';
import {UI_LOCALES, UI_LOCALE_LABELS, isUiLocale, localeHome, withUiLanguage} from '../src/launcher/i18n.mts';
import {lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {useLocation} from 'react-router';
import {gameIdForProduct, isMultiplayerProductId, PRODUCT_IDS, type ProductId} from '../src/contracts/product-catalog.mts';
import {descriptorGameVersion} from '../package/game-version.mjs';
import {touchMovementUsesJoystick} from '../src/launcher/game-preferences.mts';
import {playerUsesGameInput} from './models/player-mode';
import {multiplayerGuidePath} from '../lib/multiplayer-guide.mjs';
import {buildMultiplayerDiagnosticRelayUrl} from '../src/launcher/multiplayer-relay-url.mts';
import {generateMultiplayerRoomCode} from '../src/launcher/multiplayer-identity.mts';
import {readReactAppShellDeployment} from './services/app-shell-deployment';
import {hasBundledGameData} from './services/metadata';
import {siteOriginMigrationAvailable} from '../src/contracts/site-manifest.mts';
import {LauncherApplication, type LauncherHost} from './LauncherApplication';
import {createBrowserSession, type BrowserSession, type BrowserSessionSnapshot} from './session/browser-session';
import {useStoreSelector, shallowEqual} from './shared/react-store';
import {RoomComposition} from './session/RoomComposition';
import {RoomSettingsDrawer, MultiplayerSettingsControls, MultiplayerDiagnostics, MultiplayerOnlineFold} from './components/room';
import {LauncherMasthead, MainSelect, createLibraryProducts} from './components/launcher';
import type {LibraryProduct} from './components/launcher/products';
import {LobbyDirectoryView} from './components/directory/LobbyDirectoryView';
import {NetworkDiagnosticsDialog, type NetworkDiagnosticsHandle} from './components/directory/NetworkDiagnosticsDialog';
import {DirectoryRoomDialog} from './components/directory/DirectoryRoomDialog';
import {FirstUseNotice, DonationDialog, AppleRefreshDialog,
  type FirstUseNoticeHandle} from './components/notices';
import {GameDataImportWindows} from './components/player/GameDataImportWindows';
import {LoadingActivity, LoadingCover} from './ui/loading-activity';
import {GameInstallPage, GameInstallShortcut, GameInstallSidebarProgress} from './components/launcher/GameInstallProgress';
import {RequestedGameInstallDialog} from './components/launcher/GameInstallDialog';
import {LocalResourceManager} from './components/launcher/LocalResourceManager';
import {BeautyPackManager} from './components/launcher/BeautyPackManager';
import {MultiplayerQuickChat} from './components/player/MultiplayerQuickChat';
import {PlayerControls} from './components/player/PlayerControls';
import {FullscreenTransient} from './components/FullscreenTransient';
import {StartupError} from './components/feedback/StartupError';
import {InitialLauncher} from './components/startup/InitialLauncher';
import {Feedback} from './components/feedback/Feedback';
import {useSurfaceNavigation} from './navigation/surface-navigation';
import {isLauncherHomePath, launcherBaseUrl, routerDestination} from './navigation/addresses';
import {useLocale} from './i18n';
import {gameDownloadProgress} from './models/game-downloads';
import {recordBookLaunch} from './components/launcher/book-preferences';
import {testFeaturesEnabled, reloadTestFeatures} from '../src/launcher/test-features.mts';
import type {LobbySurfaceProps} from './components/launcher/LobbySurface';

const ReplayWorkspace = lazy(() => import('./components/player/ReplayWorkspace').then(module => ({default:module.ReplayWorkspace})));

/** Created after hydration, so SPA prerender never touches storage/native APIs. */
export function BrowserLauncher() {
  const entryLocation = useLocation();
  const initialPathname = useRef(entryLocation.pathname);
  const [session, setSession] = useState<BrowserSession | null>(null);
  useEffect(() => {
    const owner = createBrowserSession({document, window, baseUrl: launcherBaseUrl(window.location.href, initialPathname.current), appShellDeployment: readReactAppShellDeployment(document, window.location)}); setSession(owner);
    return () => {void owner.dispose();};
  }, []);
  return session ? <BrowserWorkspace session={session}/> : <InitialLauncher/>;
}
const workspaceView = (state: BrowserSessionSnapshot, session: BrowserSession) => ({
  locale: state.locale, playerOpen: state.playerOpen, runtimeLaunched: state.runtime?.launched,
  roomGameplayKeyboard: state.runtime?.launched === true && state.runtime.runtimeVariant === 'multiplayer' &&
    !state.runtime.spectator && !state.replayViewer && !state.th09NetworkOverlayOpen,
  bootTouchPreview: state.bootTouchPreview, bootTouchPreviewImage: state.bootTouchPreviewImage,
  roomPlayerExpanded: state.roomPlayerExpanded, th09NetworkOverlayOpen: state.th09NetworkOverlayOpen,
  metadataRevision: state.metadataRevision,
  fullscreen: session.nativeTouch.isFullscreen(), touchFireEnabled: session.touchFireState.getEnabled(),
  gameplayTouchOptions: state.playerOpen && playerUsesGameInput(session.getPlayerMode())
    ? session.getActiveSettings()?.options ?? (state.bootTouchPreview ? session.settings.getSnapshot()?.options : undefined) : undefined,
  replayModel: session.getReplays(),
});
function BrowserWorkspace({session}: {session: BrowserSession}) {
  const selectWorkspace = useMemo(() => (state: BrowserSessionSnapshot) => workspaceView(state, session), [session]);
  const state = useStoreSelector(session, selectWorkspace, shallowEqual);
  const replayModel = state.replayModel;
  const replayOpen = () => replayModel?.getSnapshot().open === true;
  const replayWorkspace = useSyncExternalStore(replayModel?.subscribe ?? emptySubscribe, replayOpen, replayOpen);
  const hasRoom = useStoreSelector(session.room.service, value => !!value.room);
  const roomWorkspace = hasRoom && !replayWorkspace && (state.th09NetworkOverlayOpen || !state.roomPlayerExpanded && !state.fullscreen);
  const metadataProducts = useStoreSelector(session.metadata, value => value.products);
  const lessMotion = useStoreSelector(session.preferences, value => value.lessMotion);
  const diagnostics = session.getDiagnostics();
  const diagnosticsEnabled = useSyncExternalStore(
    diagnostics?.subscribe ?? emptySubscribe,
    () => diagnostics?.getSnapshot().enabled ?? false,
    diagnosticsDisabled,
  );
  const beta = testFeaturesEnabled(window);
  const firstUse = useRef<FirstUseNoticeHandle>(null), network = useRef<NetworkDiagnosticsHandle>(null);
  const [networkRunning, setNetworkRunning] = useState(false);
  const [donationAvailable, setDonationAvailable] = useState(true);
  const [settingsClosing, setSettingsClosing] = useState(false);
  const [librarySearchTarget, setLibrarySearchTarget] = useState<HTMLDivElement | null>(null);
  const assetUrl = useMemo(() => (path: string) => new URL(path, session.baseUrl).href, [session]);
  const products = useMemo(() => createLibraryProducts(metadataProducts, assetUrl, id => `?game=${id}`), [metadataProducts, assetUrl]);
  const localPreviewRoom = metadataProducts.includes('th128mp');
  const catalogProducts = useMemo(() => createLibraryProducts(localPreviewRoom ? [...PRODUCT_IDS, 'th128mp'] : PRODUCT_IDS,
    assetUrl, id => `?game=${id}`), [assetUrl, localPreviewRoom]);
  const masthead = <Header session={session} firstUse={firstUse} donationAvailable={donationAvailable}
    librarySearchRef={setLibrarySearchTarget}/>;
  const host: LauncherHost = {
    desktopLibraryDetails: true,
    librarySearchTarget,
    installsPage: <GameInstallPage downloads={session.downloads} assetUrl={assetUrl}>
      <SessionBeautyPacks session={session} products={products}/>
    </GameInstallPage>,
    installProgress: <GameInstallSidebarProgress downloads={session.downloads}/>,
    locale: state.locale, lessMotion, products, catalogProducts, productAvailable: session.productAvailable, onProductSelected: session.reportProductSelection, onRouteSelection: session.selectRouteProduct, settings: session.settings, preferences: session.preferences, touchLayout: session.touchLayout,
    settingsContext: session.settingsContext, settingsActions: session.settingsActions, decisions: session.decisions, readLocalSaves:session.readLocalSaves, cloudSync:session.cloudSync,
    watchTh09Replay: session.accessTh09MatchReplay,
    bootTouchPreview: state.bootTouchPreview !== null, bootTouchPreviewImage: state.bootTouchPreviewImage,
    nativeTouch: session.nativeTouch, touchFireEnabled: state.touchFireEnabled, assetUrl, lobbyHref: assetUrl('lobby.html'), masthead,
    launcherPreferences: {
      languageControl: <LanguageControl session={session}/>,
      lessMotion, onToggleMotion: session.preferences.toggleMotion,
      diagnosticsEnabled, onToggleDiagnostics: () => diagnostics?.toggle(),
      testFeatures: beta, onToggleTestFeatures: () => reloadTestFeatures(window, !beta),
    },
    metadataRevision: state.metadataRevision,
    replayWorkspace,
    roomWorkspace,
    gameplayTouchOpacity: state.gameplayTouchOptions?.touchEnabled
      ? state.gameplayTouchOptions.touchControlOpacity / 100 : undefined,
    gameplayTouchJoystick: state.gameplayTouchOptions?.touchEnabled === true &&
      touchMovementUsesJoystick(state.gameplayTouchOptions.touchMovementMode),
    roomGameplayKeyboard: state.roomGameplayKeyboard,
    roomPlayerExpanded: state.roomPlayerExpanded,
    runtimeOpen: state.playerOpen, runtimeLaunched: state.runtimeLaunched, titleOverlayOpen: state.th09NetworkOverlayOpen, runtimeFrame: session.attachFrame, requestRuntimeClose: session.requestRuntimeClose, requestReplayClose: session.requestReplayManagerClose, requestRoomLeave: session.requestRoomLeave, requestRoomFullscreenExit: session.exitRoomPlayerFullscreen,
    optionsActions: <GameLaunchActions session={session}/>, multiplayerControls: <RoomSettingsControls session={session}/>, multiplayerDiagnostics: <InlineMultiplayerDiagnostics session={session}/>, multiplayerOnline: <LegacyMultiplayerOnline session={session}/>,
    roomSurface: <RoomComposition session={session} settingsClosing={settingsClosing} workspaceVisible={roomWorkspace}/>,
    roomDrawer: <RoomDrawer session={session} onClosingChange={setSettingsClosing}/>,
    runtimeControls: <><PlayerControls session={session} replayWorkspace={replayWorkspace} roomWorkspace={roomWorkspace}/>{replayModel && <ReplayWorkspaceHost session={session} products={metadataProducts}/>}<MultiplayerQuickChat model={session.room.quickChat} iconUrl={assetUrl('assets/player-chat.svg')} decisions={session.decisions}/></>,
    // The real directory renderer derives these slots from the live service;
    // this structural value is never rendered by BrowserWorkspace.
    lobby: {masthead, guideHref: null, onNetwork: null, roomTools: null, roomList: null, hasRooms: false, loading: true, emptyState: null, roomCount: ''},
    renderLobby: props => <Directory session={session} {...props} active={!replayWorkspace && props.interactive !== false} network={network} networkRunning={networkRunning}/>,
    overlays: <SessionOverlays session={session} firstUse={firstUse} assetUrl={assetUrl} onDonationUnavailable={() => setDonationAvailable(false)} network={network} onNetworkRunning={setNetworkRunning}/>,
  };
  return <><RecentLaunchRecorder session={session} replayWorkspace={replayWorkspace}/><LauncherApplication host={host}/></>;
}
function RecentLaunchRecorder({session, replayWorkspace}: {session: BrowserSession; replayWorkspace: boolean}) {
  const runtime = useStoreSelector(session, value => value.runtime), lastBookLaunch = useRef<unknown>(null);
  useEffect(() => {
    if (!runtime?.launched || runtime.spectator || replayWorkspace || lastBookLaunch.current === runtime.epoch) return;
    lastBookLaunch.current = runtime.epoch;
    if (runtime.game && runtime.runtimeVariant !== 'multiplayer') recordBookLaunch(runtime.game);
  }, [runtime?.launched, runtime?.epoch, runtime?.spectator, runtime?.game, runtime?.runtimeVariant, replayWorkspace]);
  return null;
}
const emptySubscribe = () => () => {};
const noDiagnostics = () => null;
const diagnosticsDisabled = () => false;

/** History stays active before the large replay view is requested or ready. */
export function ReplayWorkspaceHost({session, products}: {session: BrowserSession; products?: readonly ProductId[]}) {
  const {t} = useLocale();
  const navigation = useSurfaceNavigation(), model = session.getReplays()!;
  const files = useSyncExternalStore(model.subscribe,model.getSnapshot,model.getSnapshot);
  const routeOpen = navigation.infoDialogOpen('replayDialog'), routeVisible = useRef(false);
  const [requested,setRequested] = useState(routeOpen);
  useEffect(() => {
    if (routeOpen) {
      setRequested(true); routeVisible.current = true;
      if (!files.open && files.productId) void model.open(files.productId).catch(session.reportError);
    } else if (routeVisible.current) {
      routeVisible.current = false;
      if (files.open) model.close();
    }
  },[routeOpen,model,files.open,files.productId,session.reportError]);
  // Once requested, the view keeps its layer IDs for nested Back/Forward entries.
  return requested || routeOpen ? <Suspense fallback={routeOpen ? <LoadingCover assetUrl={path => new URL(path, session.baseUrl).href} status={t('player.loading')} context="solo" wordmarkOnly/> : null}><ReplayWorkspace session={session} products={products}/></Suspense> : null;
}

function InlineMultiplayerDiagnostics({session}: {session: BrowserSession}) {
  const navigation = useSurfaceNavigation();
  const {locale} = useLocale();
  if (navigation.context === 'lobby') return null;
  const path = multiplayerGuidePath(navigation.productId && gameIdForProduct(navigation.productId));
  return <MultiplayerDiagnostics model={session.networkDiagnostics} guideHref={withUiLanguage(new URL(path.slice(1), session.baseUrl).href, locale)}
    getRelayUrl={() => {const relay = session.metadata.getSnapshot().siteManifest?.shared.netplayRelay; return relay ? buildMultiplayerDiagnosticRelayUrl(relay) : '';}}/>;
}
function LegacyMultiplayerOnline({session}: {session: BrowserSession}) {
  const settings = useSyncExternalStore(session.settings.subscribe, session.settings.getSnapshot, session.settings.getSnapshot);
  const metadata = useSyncExternalStore(session.metadata.subscribe, session.metadata.getSnapshot, session.metadata.getSnapshot);
  const {t} = useLocale();
  const product = settings?.context.productId;
  const enter = (code: string, created: boolean) => {if (product && isMultiplayerProductId(product)) session.room.service.enterRoom(product, code, created);};
  const configuration = metadata.siteManifest?.shared.netplayRelay ? 'ready' : metadata.siteManifest || metadata.siteManifestError ? 'missing' : 'loading';
  return <MultiplayerOnlineFold configuration={configuration} onCreate={() => {enter(generateMultiplayerRoomCode(), true);}}
    onJoin={code => enter(code, false)} onInvalidCode={() => session.feedback.toast(t('status.enterRoomCode'))}/>;
}
function RoomSettingsControls({session}: {session: BrowserSession}) {
  const settings = useSyncExternalStore(session.settings.subscribe, session.settings.getSnapshot, session.settings.getSnapshot);
  if (!settings || !isMultiplayerProductId(settings.context.productId)) return null;
  return <MultiplayerSettingsControls
    {...(['th09mp','th19mp'].includes(settings.context.productId) ? {autoReplay: {enabled: settings.replayAutoSave !== false, onChange: session.settings.setReplayAutoSave}} : {})}
    onReplayViewer={() => {void session.openReplayViewer(settings.context.productId).catch(session.reportError);}} onImport={session.gameData.openManual}/>;
}
function RoomDrawer({session, onClosingChange}: {session: BrowserSession; onClosingChange(value: boolean): void}) {
  const navigation = useSurfaceNavigation(), playerOpen = useStoreSelector(session, value => value.playerOpen);
  // Escape LibrarySurface's z-index:2 stacking context without moving the
  // options carrier after layout effects have already acquired its ownership.
  return createPortal(<RoomSettingsDrawer roomOpen={navigation.roomCode !== null && navigation.productId !== null && isMultiplayerProductId(navigation.productId)} open={navigation.roomSettingsOpen} onCloseRequest={navigation.closeRoomSettings}
    foregroundActive={navigation.surface === 'touch' || playerOpen} onClosingChange={onClosingChange}/>, document.body);
}
function Header({session, firstUse, donationAvailable, librarySearchRef}: {
  session: BrowserSession; firstUse: React.RefObject<FirstUseNoticeHandle | null>; donationAvailable: boolean;
  librarySearchRef: React.Ref<HTMLDivElement>;
}) {
  const navigation = useSurfaceNavigation(), {locale} = useLocale();
  const prefs = useSyncExternalStore(session.preferences.subscribe, session.preferences.getSnapshot, session.preferences.getSnapshot);
  const metadata = useSyncExternalStore(session.metadata.subscribe, session.metadata.getSnapshot, session.metadata.getSnapshot);
  const diagnostics = session.getDiagnostics();
  const diagnosticState = useSyncExternalStore(diagnostics?.subscribe ?? emptySubscribe, diagnostics?.getSnapshot ?? noDiagnostics, noDiagnostics);
  const updatedAge = useSyncExternalStore(session.appShell.brandAge.subscribe, session.appShell.brandAge.getSnapshot, session.appShell.brandAge.getSnapshot);
  const [menuOpen, setMenuOpen] = useState(false), url = (path: string) => new URL(path, session.baseUrl).href;
  return <LauncherMasthead updatedAge={updatedAge} variant={navigation.context} assetUrl={url} launcherHref={url(localeHome(locale))}
    librarySearchRef={librarySearchRef}
    replayActive={navigation.infoDialogOpen('replayDialog')}
    onReplay={() => {const product = navigation.context === 'lobby' ? session.directory.getSnapshot().selectedProduct || session.directory.getSnapshot().products[0] || 'th06mp' : navigation.productId ?? session.settings.getSnapshot()?.context.productId ?? session.metadata.getSnapshot().products[0]; if (product) void session.openReplayViewer(product).catch(session.reportError);}}
    faqHref={withUiLanguage(url('faq.html'),locale)} aboutHref={withUiLanguage(url('about.html'),locale)} migrationPolicyKnown={metadata.siteManifest !== null} migrationHref={metadata.siteManifest && siteOriginMigrationAvailable(metadata.siteManifest, window.location.protocol) ? url('migrate.html') : undefined}
    menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} lessMotion={prefs.lessMotion} onToggleMotion={session.preferences.toggleMotion}
    diagnosticsEnabled={diagnosticState?.enabled ?? false} onToggleDiagnostics={() => diagnostics?.toggle()}
    donationAvailable={donationAvailable} onDonation={() => navigation.openInfoDialog('donationDialog')} onFirstUse={() => {void firstUse.current?.showManual();}}
    languageControl={<LanguageControl session={session} id="uiLanguageSelect"/>}/>;
}
function LanguageControl({session, id}: {session: BrowserSession; id?: string}) {
  const {locale, t} = useLocale();
  return <MainSelect id={id} density="compact" className="option-select ui-language-select" data-trigger-i18n="ui.language.menu"
    aria-label={t('ui.language')} value={locale} onChange={event => {if (isUiLocale(event.target.value)) session.setLocale(event.target.value);}}>
    {UI_LOCALES.map(value => <option key={value} value={value}>{t(UI_LOCALE_LABELS[value])}</option>)}
  </MainSelect>;
}
function ServerStatusNote({session}: {session: BrowserSession}) {
  const {status} = useSyncExternalStore(session.appShell.subscribe, session.appShell.getSnapshot, session.appShell.getSnapshot);
  const lastFailure = useRef('');
  useEffect(() => {
    const failure = status.kind === 'offline' ? status.text : '';
    if (failure && failure !== lastFailure.current) session.feedback.toast(failure, 6000);
    lastFailure.current = failure;
  }, [session, status.kind, status.text]);
  return <div className="visually-hidden" id="serverStatusNote" role={status.kind === 'offline' ? undefined : 'status'} data-kind={status.kind || undefined}>{status.text}</div>;
}
function Directory({session, network, active, ...props}: LobbySurfaceProps & {session: BrowserSession; active: boolean; network: React.RefObject<NetworkDiagnosticsHandle | null>}) {
  const navigation = useSurfaceNavigation();
  const {locale} = useLocale();
  const location = useLocation();
  const routeViewingProduct = useMemo(() => {
    const product = new URLSearchParams(location.search).get('game') || '';
    return isMultiplayerProductId(product) ? product : '';
  }, [location.search]);
  const directory = useSyncExternalStore(session.directory.subscribe, session.directory.getSnapshot, session.directory.getSnapshot);
  const hostManifest = useStoreSelector(session.metadata, value => value.siteManifest);
  // The Launcher already knows the published products before the lobby connects.
  const products = directory.siteManifest
    ? createLibraryProducts(directory.products, path => new URL(path, session.baseUrl).href, id => `?game=${id}`)
    : hostManifest ? props.products : [];
  const productFilters = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return [...new Set((params.get('games') || '').split(','))]
      .filter(id => isMultiplayerProductId(id) && (!directory.initialized || directory.products.includes(id)));
  }, [location.search, directory.initialized, directory.products]);
  const viewingProduct = productFilters.length ? '' : routeViewingProduct;
  useEffect(() => {
    if (!active) return;
    let attached = true;
    queueMicrotask(() => {if (attached) session.directory.resumeView();});
    const pageHide = () => session.directory.pageHide(), pageShow = (event: PageTransitionEvent) => session.directory.pageShow(event.persisted);
    const visible = () => session.directory.visibilityChanged(!document.hidden);
    window.addEventListener('pagehide', pageHide); window.addEventListener('pageshow', pageShow);
    window.addEventListener('online', session.directory.online); window.addEventListener('offline', session.directory.offline); document.addEventListener('visibilitychange', visible);
    const connection = (navigator as Navigator & {connection?: EventTarget}).connection;
    connection?.addEventListener('change', session.directory.networkChanged);
    return () => {attached = false; session.directory.pageHide(); window.removeEventListener('pagehide', pageHide); window.removeEventListener('pageshow', pageShow);
      window.removeEventListener('online', session.directory.online); window.removeEventListener('offline', session.directory.offline); document.removeEventListener('visibilitychange', visible); connection?.removeEventListener('change', session.directory.networkChanged);};
  }, [session, active]);
  useEffect(() => {session.directory.selectProduct(productFilters.length === 1 ? productFilters[0] : viewingProduct);}, [session, productFilters, viewingProduct]);
  return <LobbyDirectoryView {...props} interactive={active} initialRows={document.documentElement.hasAttribute('data-lobby-boot')} service={session.directory} products={products}
    viewingProduct={viewingProduct} onSelect={id => {
      const next = new URL(window.location.href); next.searchParams.delete('games');
      next.searchParams.delete('game'); if (id) next.searchParams.set('game', id);
      navigation.navigateAddress(routerDestination(next.href, session.baseUrl));
    }} productFilters={productFilters} onProductFiltersChange={ids => {
      const next = new URL(window.location.href); next.searchParams.delete('game'); next.searchParams.delete('games');
      if (ids.length) next.searchParams.set('games', ids.join(','));
      navigation.navigateAddress(routerDestination(next.href, session.baseUrl));
    }}
    assetUrl={path => new URL(path, session.baseUrl).href} guideHref={withUiLanguage(new URL(multiplayerGuidePath().slice(1), session.baseUrl).href, locale)}
    onNetwork={() => {navigation.openInfoDialog('lobbyNetworkDialog'); void network.current?.run();}}
    onReplay={() => {void session.openReplayViewer(directory.selectedProduct || directory.products[0] || 'th06mp').catch(session.reportError);}}
    onOpenForm={mode => {if (session.directory.prepareForm(mode)) navigation.openDirectoryForm(mode);}}/>;
}
function SessionBeautyPacks({session, products}: {session: BrowserSession; products: readonly LibraryProduct[]}) {
  const installed = useStoreSelector(session.metadata, value => value.beautyInstalled);
  const settings = session.settings;
  useSyncExternalStore(settings.subscribe, settings.getGameVersionsRevision, settings.getGameVersionsRevision);
  const works = products.filter(product => !product.multiplayer && !product.hidden &&
    product.gameId !== 'th075' && installed.has(product.gameId));
  return <BeautyPackManager works={works.map(work => ({...work, version: settings.getGameVersion(work.gameId)}))}
    onSetVersions={(games, version) => {
      const selected = settings.getSnapshot()?.gameId;
      const changed = settings.setGameVersions(games.filter(game => installed.has(game)), version);
      for (const game of changed) if (game !== selected) void session.metadata.refreshInstalled(game);
    }}/>;
}

function SessionLaunchActions({session}: {session: BrowserSession}) {
  const navigation = useSurfaceNavigation(), {t} = useLocale();
  const [launching,setLaunching]=useState(false);
  const settings = useSyncExternalStore(session.settings.subscribe, session.settings.getSnapshot, session.settings.getSnapshot);
  const metadata = useSyncExternalStore(session.metadata.subscribe, session.metadata.getSnapshot, session.metadata.getSnapshot);
  const preview = session.installPreview;
  const job = settings && {game: settings.gameId, version: settings.gameVersion};
  const task = useStoreSelector(session.downloads, value => {
    if (value.active && value.active.game === job?.game) return {state: 'active' as const, percent: gameDownloadProgress(value).percent, simulated: false};
    return {state: value.pending.some(item => item.game === job?.game) ? 'queued' as const : null, percent: null,
      simulated: !!(job && preview?.installed(job))};
  }, shallowEqual);
  const checking = useStoreSelector(session, value => value.soloResourceCheck === settings?.gameId);
  if (!job || settings.multiplayer || navigation.context === 'lobby') return null;
  const installed = metadata.installed.get(settings.gameId);
  const ready = preview ? task.simulated : settings.gameVersion === 'beauty' ? metadata.beautyInstalled.has(settings.gameId)
    : (!!installed && descriptorGameVersion(installed.descriptor) === 'original') || hasBundledGameData(metadata, settings.gameId);
  const labels = {
    active: t('downloadTasks.downloading'), queued: t('downloadTasks.queued'),
    start: t('action.start'), install: t('downloadTasks.acquire'),
  };
  const taskState=!preview&&ready?null:task.state;
  const label = labels[taskState ?? (ready ? 'start' : 'install')];
  return <LaunchActions primaryStateLabels={[...Object.values(labels), `${labels.active} 100%`]}
    loading={(checking||launching) && <LoadingActivity assetUrl={path => new URL(path, session.baseUrl).href}
      status={t('player.loading')} context="solo" wordmarkOnly/>} primary={{id: 'launch', textId: 'launchText',
    label: !taskState||task.percent === null ? label : `${label} ${task.percent}%`,
    icon: taskState === 'queued' ? 'clock' : !ready || taskState ? 'download' : undefined,
    activity: taskState ? {state: taskState, value: task.percent} : undefined,
    disabled: preview ? ready || !!task.state : launching || (metadata.phase !== 'ready' && !ready) || !ready && !!task.state,
    onClick: () => {
      if (preview) session.downloads.enqueue(job);
      else if (ready) {
        const product=navigation.productId;
        if(product){setLaunching(true);void(async()=>{await session.downloads.releaseForLaunch(job.game,job.version);await session.metadata.refreshInstalled(job.game);await session.launch(product);})().catch(session.reportError).finally(()=>setLaunching(false));}
      } else session.requestInstallation(job);
    }}}
    secondary={preview && ready ? {id: 'installPreviewAgain', label: t('downloadTasks.previewAgain'), icon: 'repeat', onClick: () => session.downloads.enqueue(job)}
      : {id: 'gamePackageImport', label: t('localResources.entry'), onClick: () => navigation.openInfoDialog('gameDataImportDialog')}}/>;
}
function SessionOverlays({session, firstUse, assetUrl, onDonationUnavailable, network, onNetworkRunning}: {
  session: BrowserSession; firstUse: React.RefObject<FirstUseNoticeHandle | null>;
  assetUrl(path: string): string; onDonationUnavailable(): void; network: React.RefObject<NetworkDiagnosticsHandle | null>; onNetworkRunning(running: boolean): void;
}) {
  const navigation = useSurfaceNavigation(), location = useLocation();
  const libraryDocument = isLauncherHomePath(location.pathname);
  const playerOpen = useStoreSelector(session, value => value.playerOpen);
  const installationJob = useStoreSelector(session,value=>value.installationJob);
  const releaseNavigation = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    // A child dialog completes its close in the same layout phase. Keep the
    // last committed Router port usable until this atomic replacement instead
    // of exposing a detached session between every route cleanup and setup.
    releaseNavigation.current = session.bindNavigation({...navigation, navigateToRoom: url => {navigation.navigateAddress(routerDestination(url, session.baseUrl));}});
  }, [session, navigation]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Navigation cleanup belongs to the session lifetime, while each route atomically replaces its port above.
  useLayoutEffect(() => () => {releaseNavigation.current?.(); releaseNavigation.current = null;}, [session]);
  // Initial room restoration writes the original replace/push seed. Wait for
  // the Router's own layout activation before using its navigation port; the
  // session still restores membership synchronously before requesting Host.
  useEffect(() => {void session.initialize().catch(session.reportError);}, [session]);
  useEffect(() => {
    document.body.classList.toggle('player-active', playerOpen);
    return () => {document.body.classList.remove('player-active');};
  }, [playerOpen]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Startup attaches per document path; the following effect owns query and hash restoration.
  useLayoutEffect(() => session.startup.attach({
    context: navigation.context, url: new URL(location.pathname+location.search+location.hash,session.baseUrl).href,
    boot: (window as Window & {__eaglerBoot?: {ready(): void}}).__eaglerBoot ?? {ready() {throw new Error('Original launcher bootstrap is not installed');}},
    waitDirectoryRendered: () => new Promise<void>(resolve => {if (session.directory.getSnapshot().initialized) return resolve();
      const unsubscribe = session.directory.subscribe(() => {if (session.directory.getSnapshot().initialized) {unsubscribe(); resolve();}});}),
    warnDiscouragedBrowser: session.warnDiscouragedBrowser,
    showFirstUseAutomatically: isCurrent => firstUse.current?.maybeShowAutomatically(isCurrent) ?? Promise.resolve(false),
    onError: session.reportError,
  }), [session, navigation.context, location.pathname, firstUse]);
  useEffect(() => {void session.restoreRoomFromUrl(new URL(location.pathname+location.search+location.hash,session.baseUrl).href).catch(session.reportError);}, [session, location.pathname, location.search, location.hash]);
  useLayoutEffect(() => session.settleRoomReturnPresentation(navigation.surface, navigation.productId), [session, navigation.surface, navigation.productId]);
  useLayoutEffect(() => {if (navigation.directoryFormMode) session.directory.restoreFormMode(navigation.directoryFormMode);}, [session, navigation.directoryFormMode]);
  return <><input id="fileInput" type="file" hidden/>{!playerOpen && <GameInstallShortcut downloads={session.downloads} assetUrl={assetUrl} onImport={job => session.requestInstallation(job)}/>}<FullscreenTransient><ServerStatusNote session={session}/><Feedback model={session.feedback}/><StartupError model={session.startupError}/>
    <GameDataImportWindows model={session.gameData} assetUrl={assetUrl} getRuntimeReady={() => session.getRuntime()?.getSnapshot().ready === true}/></FullscreenTransient>
    {navigation.infoDialogOpen('gameDataImportDialog') && session.settings.getSnapshot() && <LocalResourceManager session={session}
      job={{game:session.settings.getSnapshot()!.gameId,version:session.settings.getSnapshot()!.gameVersion}}
      onClose={()=>navigation.closeInfoDialog('gameDataImportDialog')}/>}
    {navigation.context === 'lobby' && <NetworkDiagnosticsDialog model={session.networkDiagnostics} ref={network} open={navigation.infoDialogOpen('lobbyNetworkDialog')} onCloseRequest={() => navigation.closeInfoDialog('lobbyNetworkDialog')}
      getRelayUrl={() => {const relay = session.directory.getSnapshot().siteManifest?.shared.netplayRelay; return relay ? buildMultiplayerDiagnosticRelayUrl(relay) : '';}} onRunningChange={onNetworkRunning}/>}
    {navigation.context === 'lobby' && <DirectoryRoomDialog service={session.directory} assetUrl={assetUrl} open={navigation.directoryFormMode !== null} onCloseRequest={navigation.closeDirectoryForm}
      completionContext={{locationKey: location.key, parentKey: navigation.directoryFormParentKey, href: location.pathname + location.search + location.hash}}/>}
    <FirstUseNotice ref={firstUse} open={navigation.infoDialogOpen('firstUseNoticeDialog')} onCloseRequest={() => navigation.closeInfoDialog('firstUseNoticeDialog')} onOpenRequest={() => navigation.openInfoDialog('firstUseNoticeDialog')} storage={session.storage} contentUrl={assetUrl('content/FIRST_USE_NOTICE.html')} edgeGestures={libraryDocument}/>
    <DonationDialog open={navigation.infoDialogOpen('donationDialog')} onCloseRequest={() => navigation.closeInfoDialog('donationDialog')} closeDurationMs={navigation.context === 'lobby' ? 0 : 220} assetUrl={assetUrl} onArtworkUnavailable={onDonationUnavailable}/>
    <AppleRefreshDialog open={navigation.infoDialogOpen('appleRefreshDialog')} onCloseRequest={() => navigation.closeInfoDialog('appleRefreshDialog')}/>
    {installationJob && <RequestedGameInstallDialog key={`${installationJob.game}:${installationJob.version}`} session={session} job={installationJob}/>}

  </>;
}

function GameLaunchActions({session}: {session: BrowserSession}) {
  const game = useStoreSelector(session.settings, settings => settings?.gameId);
  return game === 'th128' ? <Th128LaunchActions session={session}/> : <SessionLaunchActions session={session}/>;
}
function Th128LaunchActions({session}: {session: BrowserSession}) {
  const navigation = useSurfaceNavigation(), {t} = useLocale();
  const [launching,setLaunching]=useState(false);
  const settings = useSyncExternalStore(session.settings.subscribe, session.settings.getSnapshot, session.settings.getSnapshot);
  const metadata = useSyncExternalStore(session.metadata.subscribe, session.metadata.getSnapshot, session.metadata.getSnapshot);
  const preview = session.installPreview;
  const job = settings && {game: settings.gameId, version: settings.gameVersion};
  const task = useStoreSelector(session.downloads, value => {
    if (value.active && value.active.game === job?.game) return {state: 'active' as const, percent: gameDownloadProgress(value).percent, simulated: false};
    return {state: value.pending.some(item => item.game === job?.game) ? 'queued' as const : null, percent: null,
      simulated: !!(job && preview?.installed(job))};
  }, shallowEqual);
  const checking = useStoreSelector(session, value => value.soloResourceCheck === settings?.gameId);
  if (!job || settings.multiplayer || navigation.context === 'lobby') return null;
  const installed = metadata.installed.get(settings.gameId);
  const th128 = settings.gameId === 'th128';
  const pendingTh128 = th128 && metadata.phase !== 'ready' &&
    (!metadata.installedChecked.has(settings.gameId) || !metadata.siteManifest);
  const publishedTh128 = th128 && !requiresTh128CompatibleGameData(metadata, settings.gameId);
  const importTh128 = th128 && !pendingTh128 && requiresTh128CompatibleGameData(metadata, settings.gameId);
  const ready = preview ? task.simulated : settings.gameVersion === 'beauty' ? metadata.beautyInstalled.has(settings.gameId)
    : (!!installed && descriptorGameVersion(installed.descriptor) === 'original') || hasBundledGameData(metadata, settings.gameId) || pendingTh128 || publishedTh128;
  const labels = {
    active: t('downloadTasks.downloading'), queued: t('downloadTasks.queued'),
    start: t('action.start'), install: t(importTh128 ? 'action.importGameData' : 'downloadTasks.acquire'),
  };
  const taskState=!preview&&ready?null:task.state;
  const label = labels[taskState ?? (ready ? 'start' : 'install')];
  return <LaunchActions primaryStateLabels={[...Object.values(labels), `${labels.active} 100%`]}
    loading={(checking||launching) && <LoadingActivity assetUrl={path => new URL(path, session.baseUrl).href}
      status={t('player.loading')} context="solo" wordmarkOnly/>} primary={{id: 'launch', textId: 'launchText',
    label: !taskState||task.percent === null ? label : `${label} ${task.percent}%`,
    icon: taskState === 'queued' ? 'clock' : !ready || taskState ? 'download' : undefined,
    activity: taskState ? {state: taskState, value: task.percent} : undefined,
    disabled: preview ? ready || !!task.state : checking || launching || (metadata.phase !== 'ready' && !ready) || !ready && !!task.state,
    onClick: () => {
      if (preview) session.downloads.enqueue(job);
      else if (ready || importTh128) {
        const product=navigation.productId;
        if(product){setLaunching(true);void(async()=>{if(ready&&!pendingTh128){await session.downloads.releaseForLaunch(job.game,job.version);await session.metadata.refreshInstalled(job.game);}await session.launch(product);})().catch(session.reportError).finally(()=>setLaunching(false));}
      } else session.requestInstallation(job);
    }}}
    secondary={preview && ready ? {id: 'installPreviewAgain', label: t('downloadTasks.previewAgain'), icon: 'repeat', onClick: () => session.downloads.enqueue(job)}
      : {id: 'gamePackageImport', label: t('localResources.entry'), onClick: () => navigation.openInfoDialog('gameDataImportDialog')}}/>;
}
