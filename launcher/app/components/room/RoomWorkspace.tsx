import {RoomMusicStrip,RoomMusicPanel,RoomMusicToggle,type MusicPanelTab} from './RoomMusic';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../ui/tabs';
import {Button as UiButton} from '../../ui/controls';
import {BookProductMenu} from '../launcher/BookDirectoryGames';
import {ChevronDown, RotateCcw} from 'lucide-react';
import {useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {useLocale} from '../../i18n';
import {LoadingActivity} from '../../ui/loading-activity';
import {CompetitionContext} from '../../models/competition-context';
import {competitiveGameForProduct,ratingGameForProduct} from '../../models/competitive-games';
import {RatingCardsContext, emptyRatingCards, useRatings} from '../../services/ratings';
import type {RoomViewProps, RoomPanelKind} from './types';
import {roomPresentation, roomConnectionMessage} from './presentation';
import {RoomSeats} from './RoomSeats';
import {RoomProgress} from './RoomProgress';
import {RoomGameSettings} from './RoomGameSettings';
import {RoomQuickChat} from './RoomQuickChat';
import {RoomSpectators} from './RoomSpectators';
import {RoomSpectatorPreview} from './RoomSpectatorPreview';
import {RoomPlaybackPanel} from './RoomPlaybackPanel';
import {RoomPanel} from './RoomPanel';
import {RoomPersonal} from './RoomPersonal';
import {RoomNetwork} from './RoomNetwork';
import {FullscreenIcons} from '../player/utility-icons';
import {useWorkspaceLayout} from '../player/workspace-layout';
import {readTh075RoomScore} from '../../../src/launcher/th09-room-stats.mts';
import './room-workspace.css';

const noMusicSubscription = () => () => {};

export function RoomWorkspace(props: RoomViewProps) {
  const {t} = useLocale(), {service, network, context, assetUrl} = props;
  const state = useSyncExternalStore(service.subscribe, service.getSnapshot, service.getSnapshot);
  const product = state.resolvingProduct ? null : state.product;
  const ratingGame = ratingGameForProduct(product);
  const {players, mine, cards} = useRatings(ratingGame??'th09',
    props.visible !== false && !!props.workspaceHost && !!props.workspaceStage && !!ratingGame && !!state.room,
    [...(state.room?.seats ?? []), ...(state.room?.spectators ?? [])].map(entry => entry?.profile?.username));
  useSyncExternalStore(network.subscribe, network.getSnapshot, network.getSnapshot);
  const [tab, setTab] = useState<'chat'|'game'>('chat');
  const [musicOpen,setMusicOpen]=useState(false);
  const [musicTab,setMusicTab]=useState<MusicPanelTab>('search');
  const musicJoined = useSyncExternalStore(
    props.music?.subscribe ?? noMusicSubscription, () => props.music?.getSnapshot().joined === true, () => false,
  );
  const {compact: narrow, shortLandscape} = useWorkspaceLayout(props.visible === false ? undefined : 'room');
  const [loungeHost, setLoungeHost] = useState<HTMLDivElement | null>(null);
  const [playbackHost, setPlaybackHost] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const focusMusicSearch = useRef(false);
  const retainedPanel = useRef<NonNullable<RoomViewProps['panel']>>({kind:'personal'});
  if (props.panel) retainedPanel.current = props.panel;
  const currentPanel = props.panel || retainedPanel.current;
  const code = state.room?.code;
  // biome-ignore lint/correctness/useExhaustiveDependencies: A different room starts on its chat tab.
  useLayoutEffect(()=>{setTab('chat');setMusicOpen(false);setMusicTab('search');}, [state.product,code]);
  useLayoutEffect(()=>{if(musicJoined)setMusicOpen(true);}, [musicJoined]);
  useLayoutEffect(()=>{service.setRoomSettingsOpen(props.visible !== false && tab === 'game');return ()=>service.setRoomSettingsOpen(false);}, [service,tab,props.visible]);
  const view = roomPresentation(state,t);
  if (!view || !props.workspaceHost || !props.workspaceStage || props.visible === false) return null;
  const {room,game,config,ready,owner} = view;
  const roomLabel = t('multiplayer.roomAria');
  const th075Score = product === 'th075mp' ? readTh075RoomScore(room.seats) : undefined;
  const statusHost = product ? props.workspaceStage.querySelector<HTMLElement>('.game-viewport') : props.workspaceStage;
  const activePanel = props.panel?.kind === 'personal' || props.panel?.kind === 'network' || props.panel?.kind === 'spectators' ||
    (props.panel?.kind === 'music' && !!props.music);
  const openPanel = (kind:RoomPanelKind, element:HTMLElement, peerId?:string)=>{
    trigger.current=element;
    props.onOpenPanel(kind,peerId);
  };
  const sideLounge = narrow;
  const locked = room.phase !== 'lobby' || state.launchBusy || !!context.launchStage;
  const canChangeProduct = owner && state.globalRoomCodes && props.products.length > 1;
  const selecting = state.seat != null && !state.spectatorRequested;
  const preparation = state.preparation;
  const checking = context.checking && preparation?.status !== 'failed' && preparation?.status !== 'cancelled';
  const startingSpectator = state.spectatorRequested && state.launchBusy && preparation?.status === 'ready' && !context.launched;
  const launching = !!context.launchStage || startingSpectator || checking;
  const canExpand = context.previewReady || context.launched || launching || context.transfer?.hidden === false;
  const preparing = preparation?.status === 'preparing' || preparation?.status === 'importing';
  // The last roster stays available until the replacement lobby socket opens.
  const reconnecting = room.phase === 'lobby' && !context.launched && !state.connected && room.connection === 'reconnecting';
  const awaitingRoom = (!room.synced || reconnecting) && preparation?.status !== 'failed' && preparation?.status !== 'cancelled';
  const connecting = !!product && awaitingRoom && !launching && !preparing;
  const loading = launching || preparing || awaitingRoom;
  const showPreparation = !props.reloadPending && (launching || awaitingRoom || !(context.previewReady || context.launched));
  const connectionText = !ready ? roomConnectionMessage(state,t) : '';
  const loadingText = !product ? '' : t(context.launchStage === 'path' ? 'multiplayer.connection' : checking ? 'multiplayer.checkingGame' :
    startingSpectator || context.launchStage && state.spectatorRequested ? 'room.loadingSpectator' : context.launchStage ? 'room.preparingRuntime' :
    loading ? 'room.workspaceLoading' : preparation?.status === 'ready' ? selecting ? 'room.workspaceReady' : state.spectatorRequested ? 'room.workspaceSpectating' : 'multiplayer.chooseSeatOrSpectate' : preparation?.status === 'cancelled' ? 'room.resourcesCancelled' : 'room.resourcesUnavailable');
  const icon = (name:string)=><img className="room-icon" src={assetUrl(`assets/${name}.svg`)} alt=""/>;
  const lounge = <RoomSpectatorPreview state={state} service={service} assetUrl={assetUrl} open={props.panel?.kind==='spectators'} onOpen={element=>openPanel('spectators',element)}/>;
  const roster = <div className="room-workspace-roster" data-side-lounge={sideLounge} data-player-count={room.playerCount}><RoomSeats state={state} service={service} network={network} context={context} openPanel={openPanel} ratings={players} myRating={mine}/><div className="room-workspace-lounge-host" ref={setLoungeHost}/></div>;
  return <CompetitionContext.Provider value={competitiveGameForProduct(product)??'th09'}><RatingCardsContext.Provider value={ratingGame ? cards : emptyRatingCards}>
    {createPortal(<section id="mpRoomView" className="mp-room-view room-workspace-view" data-public-names={state.nickname ? 'true' : undefined} data-roster-identities="true" data-resolving-product={state.resolvingProduct || undefined}
      aria-label={product ? `${game.title} ${roomLabel}` : roomLabel} inert={props.settingsOpen}>
      <header className="mp-room-head room-workspace-header">
        <UiButton variant="icon" className="mp-room-back mp-room-top-action" id="mpLeaveRoom" type="button" aria-label={t('action.back')} onClick={()=>{void props.onLeave();}}>{icon('room-caret-left')}</UiButton>
        <div className="room-workspace-heading">
          <div className="workspace-product-heading">
            <h2 id="mpRoomTitle">{product ? game.title : roomLabel}</h2>
            {canChangeProduct && product && <BookProductMenu products={props.products} value={product}
              assetUrl={assetUrl} onChange={service.switchProduct}
              trigger={<UiButton id="roomProductSelect" variant="unstyled" className="workspace-product-trigger"
                disabled={locked || !state.connected || state.checkBusy} aria-label={t('lobby.game')} title={t('lobby.game')}>
                <ChevronDown aria-hidden="true"/>
              </UiButton>}/>}
          </div>
          {product && <div className="room-workspace-meta"><span id="mpRoomMode">{t(config.gameplay === 'versus' ? 'room.versus' : config.gameplay === 'parallel' ? 'room.parallel' : 'room.coop',{count:room.playerCount})}</span><span id="mpRoomDifficultyBadge">{config.difficulties[room.difficulty] || 'Normal'}</span>{room.challengeMode && <span className="room-challenge-on">{t(product==='th02mp'||product==='th04mp'?'room.pc98ChallengeEnabled':'room.challengeEnabled')}</span>}{product==='th01mp'&&(room.ballCount??2)!==2&&<span className="room-challenge-on">{t('room.th01SpecialBalls',{count:room.ballCount??2})}</span>}{product==='th02mp'&&room.disableFocus===true&&<span className="room-challenge-on">{t('room.th02SpecialFocus')}</span>}{product==='th02mp'&&room.rapidFire===false&&<span className="room-challenge-on">{t('room.th02NoRapidFire')}</span>}{product==='th03mp'&&room.disableFocus===false&&<span className="room-challenge-on">{t('room.th03SpecialFocus')}</span>}</div>}
        </div>
        <div className="room-workspace-top-actions">
          {th075Score && <strong className="room-workspace-score" role="img" aria-label={`${t('th09.score')} ${th075Score.wins.join(' : ')}`}>
            {th075Score.wins.join(' : ')}
          </strong>}
          <UiButton size="lg" className="mp-room-code mp-room-top-action" id="mpCopyRoomCode" type="button" aria-label={t('multiplayer.copyRoomCode')} onClick={()=>{void props.onCopyRoomCode(room.code);}}><span className="mp-room-code-label">{t('multiplayer.roomCode')}</span><strong id="mpRoomCode">{room.code}</strong>{icon('room-copy')}</UiButton>
          {product && <UiButton size="lg" className="mp-room-top-action" id="mpSettingsRoomDrawerToggle" type="button" aria-label={t('settings.title')} aria-expanded={props.settingsOpen} aria-controls="mpSettingsRoomDrawer" disabled={locked} onClick={props.onOpenSettings}>{icon('room-gear-six')}<span>{t('room.gameSettingsGroup')}</span></UiButton>}
        </div>
      </header>
      {product && <>
      <div className="room-workspace-column"><Tabs value={tab} onValueChange={value=>setTab(value as 'chat'|'game')} asChild><aside className="room-workspace-sidebar"><div className="room-workspace-tab-bar"><TabsList asChild><div className="room-workspace-tabs" role="tablist" aria-label={t('multiplayer.gameSettings')}>
        {(['chat','game'] as const).map(name=><TabsTrigger key={name} value={name} id={`roomWorkspaceTab-${name}`} aria-controls={`roomWorkspacePanel-${name}`}>{t(name==='chat'?'chat.title':'multiplayer.gameSettings')}</TabsTrigger>)}
      </div></TabsList>
        {props.music && <RoomMusicToggle model={props.music} open={musicOpen} onToggle={()=>setMusicOpen(open=>!open)}/>}
      </div><div className="room-workspace-panels">
        <TabsContent value="chat" forceMount asChild>
          <div className="room-workspace-chat" id="roomWorkspacePanel-chat" role="tabpanel" aria-labelledby="roomWorkspaceTab-chat" hidden={tab!=='chat'}>
            {props.quickChat && <>
              <RoomQuickChat model={props.quickChat} part="log" mobile={narrow} decisions={props.decisions}/>
              <RoomQuickChat model={props.quickChat} part="actions" mobile={narrow}/>
            </>}
          </div>
        </TabsContent>
        <TabsContent value="game" forceMount asChild><div id="roomWorkspacePanel-game" role="tabpanel" aria-labelledby="roomWorkspaceTab-game" hidden={tab!=='game'}><fieldset disabled={locked}><RoomGameSettings state={state} service={service} hidden={false}/></fieldset><UiButton variant="quiet" size="sm" id="mpRoomGuideOpen" asChild><a href={props.guideHref} target="_blank" rel="noopener noreferrer">{t('multiplayerGuide.action')}</a></UiButton></div></TabsContent>
      </div></aside></Tabs>
      <div className="room-workspace-playback-host" ref={setPlaybackHost}/>
      {props.music && musicOpen && <RoomMusicStrip model={props.music} open={props.panel?.kind==='music'} onOpen={(element,tab,keyboard)=>{
        focusMusicSearch.current = tab === 'search' && keyboard;
        setMusicTab(tab);
        openPanel('music',element);
      }}/>}
      {!sideLounge && lounge}
      </div>
      <footer className="room-workspace-actions" hidden={!room.synced || !selecting}>
        <UiButton variant="primary" className="mp-ready-button" id="mpReady" type="button" disabled={!ready || locked || state.loadoutPending || state.checkBusy || (!state.ready && preparation?.status !== 'ready')} aria-pressed={state.ready} onClick={()=>{void service.toggleReady();}}>{t(state.ready ? 'room.cancelReady' : 'multiplayer.ready')}</UiButton>
        <UiButton variant="primary" className="mp-start-button" id="mpStartGame" type="button"
          disabled={locked || (owner ? !state.canStart : !state.canNudge)} onClick={owner ? service.start : service.nudge}>
          {t(owner ? 'multiplayer.startGame' : 'room.nudge')}
        </UiButton>
      </footer>
      <RoomPanel open={!!activePanel} kind={currentPanel.kind} peerId={currentPanel.peerId} trigger={trigger}
        initialFocus={currentPanel.kind==='music' && focusMusicSearch.current ? '#roomMusicQuery' : undefined}
        onCloseRequest={props.onClosePanel}>
        <RoomPersonal state={state} service={service} network={network} assetUrl={assetUrl} th09NetworkOverlayOpen={context.th09NetworkOverlayOpen} hidden={currentPanel.kind!=='personal'}/>
        <RoomNetwork state={state} network={network} context={context} peerId={currentPanel.peerId} hidden={currentPanel.kind!=='network'}/>
        {props.music && <RoomMusicPanel model={props.music} hidden={currentPanel.kind!=='music'} tab={musicTab} onTabChange={setMusicTab}/>}
        <RoomSpectators state={state} service={service} hidden={currentPanel.kind!=='spectators'}/>
      </RoomPanel>
      </>}
    </section>,props.workspaceHost)}
    {product && context.saveNotice && createPortal(
      <p className={context.saveNotice === 'temporarySave' ? 'room-temporary-save' : 'room-legacy-save-risk'}
        role="status" title={t(`room.${context.saveNotice}`)}>
        {t(`room.${context.saveNotice}${context.launched ? 'Label' : ''}`)}
      </p>, props.workspaceStage)}
    {product && createPortal(roster,props.workspaceStage)}
    {playbackHost && createPortal(<RoomPlaybackPanel workspace={props.workspaceHost}>{props.playbackControls}</RoomPlaybackPanel>, playbackHost)}
    {sideLounge && loungeHost && createPortal(lounge,loungeHost)}
    {statusHost && createPortal(<>
      {props.reloadPending && !context.launched && <section className="room-resource-reload" aria-label={t('room.reloadResources')}>
        <p role="status">{t('room.reloadSettingsPrompt')}</p>
        <div><UiButton variant="primary" type="button" className="room-resource-reload-confirm" onClick={props.onReloadResources}>{t('room.reloadResources')}</UiButton><UiButton type="button" onClick={props.onRestoreSettings}>{t('room.restoreSettings')}</UiButton></div>
      </section>}
      <div className="room-workspace-preparation" role="status" data-preview-ready={context.previewReady || context.launched || undefined} hidden={!showPreparation}>
        <div className="room-preparation-caption">
          {loading && showPreparation ? <LoadingActivity assetUrl={assetUrl} status={connecting ? connectionText : loadingText}
            context="multiplayer" wordmarkOnly={!product && shortLandscape} statusId={connecting ? 'mpRoomConnection' : undefined}/> : <strong>{loadingText}</strong>}
          {!connecting && <span id="mpRoomConnection">{connectionText}</span>}
          {preparation && <RoomProgress state={state} service={service} transfer={context.transfer} showLabel={preparation.status !== 'failed' && preparation.status !== 'cancelled'}/>}
          {preparation?.error && preparation.error !== loadingText && <p>{preparation.error}</p>}
        </div>
      </div>
      {product && <div className="room-workspace-viewport-tools" data-th128-coop={product === 'th128mp' || undefined}>
        {config.gameplay === 'cooperative' && context.launched && selecting && room.restartAvailable && !room.restartVote &&
          <UiButton variant="unstyled" className="room-workspace-restart" type="button" aria-label={t('room.restartRequest')} title={t('room.restartRequest')}
            disabled={state.launchBusy || !state.connected} onClick={()=>service.requestRestart()}><RotateCcw aria-hidden="true"/></UiButton>}
        {canExpand && <UiButton variant="unstyled" className="room-workspace-fullscreen" type="button" aria-label={t('player.enterFullscreen')} onClick={props.onFullscreen}><FullscreenIcons/></UiButton>}
        {props.playerSettings}
      </div>}
    </>,statusHost)}
  </RatingCardsContext.Provider></CompetitionContext.Provider>;
}
