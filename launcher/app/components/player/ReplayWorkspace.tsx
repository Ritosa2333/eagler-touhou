import {Input} from '../../ui/input';
import {LoadingActivity, LoadingCover} from '../../ui/loading-activity';
import {Button as UiButton} from '../../ui/controls';
import {ArrowLeft, ChevronDown, Upload, Folder, FileText, MoreHorizontal, Play, Pause, RotateCcw} from 'lucide-react';
import {useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import type {BrowserSession} from '../../session/browser-session';
import {useSurfaceNavigation} from '../../navigation/surface-navigation';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {groupReplayFolders} from '../../models/replays';
import {isTh09ReplayDirectory} from '../../../src/launcher/th09-replay-match.mts';
import {isReplayImportFileName} from '../../../src/launcher/replay-files.mts';
import {replayFilePolicy} from '../../../src/launcher/replay-storage-policy.mts';
import {th03ReplayLabel} from '../../../src/launcher/th03-replay-label.mts';
import {th09CharacterLoadout} from '../../../src/launcher/th09-room-stats.mjs';
import {FullscreenIcons} from './utility-icons';
import {MainSelect} from '../launcher/MainSelect';
import {BookProductMenu} from '../launcher/BookDirectoryGames';
import {PlayerStage} from './PlayerSurface';
import {ReplayFileMenu} from './ReplayFileMenu';
import {ReplayTransport, type ReplayControlAction, type ReplayTransportState} from './ReplayTransport';
import {ReplayFileRow} from './ReplayFileRow';
import {CompetitionReplayArchive} from './CompetitionReplayArchive';
import {useLocale} from '../../i18n';
import {errorText} from '../../services/error-text';
import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES, type ProductId} from '../../../src/contracts/product-catalog.mts';
import type {ReplayDescription} from '../../../src/launcher/replay-description.mts';
import type {UiMessageKey} from '../../../src/launcher/i18n.mts';

export interface ReplayPlaybackState extends ReplayTransportState {
  kind: 'replay'; difficulty: number; left: number; right: number; stage: number;
  description?: ReplayDescription;
  inGameReview?: boolean;
}

/** Composes around the permanent game iframe. File selection never remounts it. */
export function ReplayWorkspace({session, products = []}: {session: BrowserSession; products?: readonly ProductId[]}) {
  const {t,locale} = useLocale();
  const characterName = (id: number, side: number) => {
    if (game === 'th03') return Number.isInteger(id) && id >= 0 && id < 9 ? t(`multiplayer.character.th03_${id}` as UiMessageKey) : `P${side + 1}`;
    const loadout = th09CharacterLoadout(id);
    return loadout ? t(loadout.labelKey as UiMessageKey) : `P${side + 1}`;
  };
  const model = session.getReplays()!, navigation = useSurfaceNavigation();
  const stage = useContext(PlayerStage);
  const viewport = stage?.querySelector<HTMLElement>('.game-viewport');
  const app = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const files = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
  const open = navigation.infoDialogOpen('replayDialog') && files.open;
  const game = files.productId ? gameIdForProduct(files.productId) : 'th09', versus = game === 'th09' || files.productId === 'th03mp';
  const displayName = (name: string) => game === 'th03' ? th03ReplayLabel(name, t('replay.ui.heading'), locale) : name;
  const filePolicy = files.productId && replayFilePolicy(files.productId);
  const fileOnly = filePolicy?.fileOnly;
  const supportsMove = filePolicy && !fileOnly && !filePolicy.flatReplayDirectory;
  const title = PRODUCT_GAMES[game].title;
  const multiplayer = files.productId !== null && isMultiplayerProductId(files.productId);
  const choices = useMemo(() => products.filter(product => isMultiplayerProductId(product) === multiplayer), [products, multiplayer]);
  const assetUrl = useCallback((path: string) => new URL(path, session.baseUrl).href, [session.baseUrl]);
  const [expanded, setExpanded] = useSurfaceLayerState<string | null>(`replay-details:${files.productId}`, null);
  const [requestedFolder, setFolder] = useSurfaceLayerState<string | null>(`replay-folder:${files.productId}`, null);
  const [moving, setMoving] = useSurfaceLayerState<string | null>(`replay-move:${files.productId}`, null);
  const [destination, setDestination] = useState('replay'), [newFolder, setNewFolder] = useState(''), [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const closing = useRef(false);
  const list = useRef<HTMLDivElement>(null), scrollPositions = useRef(new Map<string, number>());
  const playback = app.runtime?.runtimeInfo.playback as ReplayPlaybackState | undefined;
  const playbackLoading = app.replayViewer && (app.replayStarting || app.replayOpening);
  const archive = files.productId === (app.competitionReplay?.game??'th09')+'mp' ? app.competitionReplay : undefined;
  const folders = useMemo(() => groupReplayFolders(files.rows), [files.rows]);
  const folderExists = files.phase !== 'ready' || !requestedFolder || folders.some(item => item.key === requestedFolder);
  const folder = folderExists ? requestedFolder : null;
  const directory = folder ?? 'replay', scrollKey = `${files.productId}:${directory}`;
  const rows = useMemo(() => files.rows.filter(row => row.path.slice(0, row.path.lastIndexOf('/')) === directory), [files.rows, directory]);
  useEffect(() => {if (!folderExists) setFolder(null);}, [folderExists, setFolder]);
  useLayoutEffect(() => {
    if (open && files.phase === 'ready' && list.current) list.current.scrollTop = scrollPositions.current.get(scrollKey) ?? 0;
  }, [open, files.phase, scrollKey]);
  if (!open) return null;
  const report = (error: unknown) => {setError(error instanceof Error ? error.message : String(error));};
  async function switchProduct(product: ProductId) {
    setBusy(true); setError('');
    try {await session.switchReplayProduct(product);}
    catch (error) {report(error);}
    finally {setBusy(false);}
  }
  async function control(action: ReplayControlAction, value?: number) {
    setError(''); try {await session.getRuntime()!.send('playback', {action, ...(value !== undefined ? {value} : {})});} catch (error) {report(error);}
  }
  const importFile = async (file: File) => {
    setError('');
    if (!isReplayImportFileName(file.name, files.productId ?? undefined)) throw Error(t(game === 'hsob' ? 'replay.hsobImport' : 'file.chooseReplay'));
    await session.importFile('replay', file, files.productId!);
  };
  async function close() {
    if(closing.current) return;
    closing.current=true; setBusy(true);
    try {
      // Runtime owns save confirmation and teardown. Retire the workspace only
      // after it commits the close, keeping the current view usable on cancel.
      if (!app.replayViewer || await session.requestRuntimeClose()) {
        // The route effect retires the model after the Router commits Back.
        // Closing here publishes open=false while the old route is still live;
        // a delayed BrowserHistory commit then makes that effect open it again.
        navigation.closeInfoDialog('replayDialog');
      }
    } catch (error) {report(error);}
    finally {closing.current=false; setBusy(false);}
  }
  const icons = {'replay-upload-simple': Upload, 'replay-folder': Folder, 'replay-file-text': FileText, 'replay-dots-three': MoreHorizontal, 'player-play': Play, 'player-pause': Pause, 'replay-arrow-counter-clockwise': RotateCcw, 'replay-arrow-left': ArrowLeft};
  const icon = (name: string) => {const Icon = icons[name as keyof typeof icons]; return Icon ? <Icon aria-hidden="true"/> : <img src={new URL(`assets/${name}.svg`, session.baseUrl).href} alt=""/>;};
  const timestamp = (value?: number) => value && value > 0 && value <= 8.64e15 ? <time dateTime={new Date(value).toISOString()}>{new Date(value).toLocaleString(app.locale, {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false})}</time> : <span>{t('replay.ui.unknownTime')}</span>;
  return <>
    <header className="replay-workspace-header" data-replay-versus={versus}>
      <UiButton variant="icon" type="button" className="replay-back replay-button" aria-label={t('replay.ui.back')} disabled={busy} onClick={() => {void close();}}>{icon('replay-arrow-left')}</UiButton>
      <div className="workspace-product-heading">
        <h1 title={title}>{title}</h1>
        {!archive && choices.length > 1 && <BookProductMenu products={choices} value={files.productId ?? ''}
          assetUrl={assetUrl} onChange={product => {void switchProduct(product);}}
          trigger={<UiButton id="replayProductSelect" type="button" variant="unstyled" className="workspace-product-trigger"
            disabled={busy} aria-label={t('lobby.game')} title={t('lobby.game')}><ChevronDown aria-hidden="true"/></UiButton>}/>}
      </div>
    </header>
    {!fileOnly && viewport && (playbackLoading || !playback) && createPortal(
      playbackLoading ? <LoadingCover assetUrl={assetUrl} status={t('player.loading')} context="solo"/> :
      <div className="replay-workspace-idle" data-ui-surface="game">{icon('player-play')}<p>{versus ? t('replay.ui.choosePlay') : t('replay.ui.chooseStage')}</p><small>{t('replay.ui.browseWhileLoading')}</small></div>, viewport)}
    {!fileOnly && viewport && createPortal(<UiButton variant="icon" type="button" className="replay-fullscreen replay-fullscreen-exit replay-button" aria-label={t('replay.ui.exitFullscreen')} onClick={() => {void session.togglePlayerFullscreen();}} data-fullscreen="true"><FullscreenIcons/></UiButton>, viewport)}
    {!fileOnly && stage && createPortal(<div className="replay-stage-controls">
    <ReplayTransport playback={playback} fps={game === 'th03' || files.productId === 'th02mp' ? 526315 / 9328 : game === 'th04' || game === 'th05' ? 56 : 60} busy={busy} fullscreen={session.nativeTouch.isFullscreen()} speedId="replaySpeedSelect" onControl={(action, value) => {void control(action, value);}} onToggleFullscreen={() => {void session.togglePlayerFullscreen();}}/>
    <section className="replay-current" aria-label={t('replay.ui.info')}>
      <h2 title={archive?.name ?? playback?.path}>{archive?.name ?? (playback?.path ? displayName(playback.path.split('/').pop() || playback.path) : files.phase === 'loading' ? t('replay.ui.reading') : t('replay.ui.chooseOne'))}</h2>
      <p>{playback ? <><span>{PRODUCT_GAMES[game].title}</span><span>{['Easy','Normal','Hard','Lunatic','Extra'][playback.difficulty] ?? ''}</span>{versus ? <span>{characterName(playback.left, 0)} vs {characterName(playback.right, 1)}</span> : game !== 'th03' && <span>{playback.description?.name} | {playback.description?.stages.find(item => item.id === playback.stage)?.label ?? t('replay.ui.stageNumber',{stage:playback.stage})}</span>}</> : t('replay.ui.chooseToPlay')}</p>
      {error && <p className="replay-workspace-error" role="alert">{errorText(error,t)}</p>}
    </section>
    </div>, stage)}
    {archive ? <CompetitionReplayArchive key={(archive.game??'th09')+archive.username} current={archive} watch={session.accessMatchReplay} assetUrl={assetUrl}/> :
    <aside className="replay-file-browser" data-file-only={fileOnly || undefined} aria-label={t('replay.ui.files')} onDragOver={event => {if (!busy && event.dataTransfer.types.includes('Files')) event.preventDefault();}} onDrop={event => {event.preventDefault(); if (busy || files.phase !== 'ready') return; const list = [...event.dataTransfer.files]; if (list.length !== 1) {report(Error('请每次导入一个文件')); return;} void importFile(list[0]).catch(report);}}>
      <header><h2>{t('replay.ui.heading')}</h2><UiButton type="button" className="replay-button" disabled={busy || files.phase !== 'ready'} onClick={() => {setBusy(true); setError(''); void session.chooseReplayFile(files.productId!).catch(report).finally(() => setBusy(false));}}>{icon('replay-upload-simple')}<span>{t('replay.ui.import')}</span></UiButton></header>
      <nav className="replay-breadcrumb" aria-label={t('replay.ui.location')}>{icon('replay-folder')}<UiButton variant="quiet" size="sm" type="button" onClick={() => {if (folder) setFolder(null); else setMoving(null);}}>{t('replay.ui.all')}</UiButton>{folder && <span title={folder.slice(7)}>/ {folder.slice(7)}</span>}</nav>
      {supportsMove && moving && <form className="replay-workspace-move" onSubmit={event => {event.preventDefault();setBusy(true); void model.move(moving, destination === 'new' ? `replay/${newFolder.trim()}` : destination).then(ok => {if (ok) setMoving(null);}).finally(() => setBusy(false));}}>
        <strong title={moving}>{t('replay.ui.moving',{name:moving.split('/').pop()})}</strong><MainSelect id="replayMoveSelect" className="option-select" aria-label={t('replay.ui.moveTo')} value={destination} onChange={event => setDestination(event.target.value)}><option value="replay">{t('replay.ui.all')}</option>{folders.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}<option value="new">{t('replay.ui.newFolder')}</option></MainSelect>
        {destination === 'new' && <Input aria-label={t('replay.ui.folderName')} maxLength={128} value={newFolder} onChange={event => setNewFolder(event.target.value)}/>}
        <div><UiButton type="button" className="replay-button" onClick={() => setMoving(null)}>{t('replay.ui.cancel')}</UiButton><UiButton variant="primary" type="submit" className="replay-button" disabled={busy || !isTh09ReplayDirectory(destination === 'new' ? `replay/${newFolder.trim()}` : destination)}>{t('replay.ui.move')}</UiButton></div>
      </form>}
      <div className="replay-workspace-files" ref={list} aria-busy={files.phase === 'loading' || busy}
        onScroll={event => {if (files.phase === 'ready') scrollPositions.current.set(scrollKey, event.currentTarget.scrollTop);}}>
        {files.phase === 'loading' ? <div className="replay-workspace-empty" role="status"><LoadingActivity assetUrl={assetUrl} status={t('replay.ui.loading')} context="solo" compact/></div> : files.phase === 'error' ? <div className="replay-workspace-empty"><p>{t('replay.ui.failed')}</p><UiButton type="button" onClick={() => {void model.refresh().catch(report);}}>{t('replay.ui.retry')}</UiButton></div> : <>
          {!folder && folders.map(item => <div className="replay-workspace-file replay-workspace-folder" key={item.key}><UiButton variant="unstyled" type="button" data-replay-folder={item.key} onClick={() => {setFolder(item.key);}}>{icon('replay-folder')}<strong title={item.name}>{item.name}</strong><small>{t('replay.ui.count',{count:item.rows.length})}</small></UiButton><ReplayFileMenu disabled={busy} label={t('replay.ui.manageFolder',{name:item.name})} actions={[{label: t('replay.ui.download'), run: () => {void model.downloadFolder(item.key);}}]}/></div>)}
          {rows.map(row => <ReplayFileRow key={row.path} path={row.path} name={displayName(row.name)} size={row.size} versus={versus} selected={playback?.path === row.path} expanded={expanded === row.path} busy={busy}
            onOpen={fileOnly ? undefined : () => {setError(''); if (versus) {setBusy(true); void model.watch(row.path).finally(() => setBusy(false));} else {setExpanded(current => current === row.path ? null : row.path); void model.inspect(row.path);}}}
            metadata={!versus && files.descriptions[row.path] && game !== 'th03' ? <ReplaySummary description={files.descriptions[row.path]!} game={game}/> : <small title={row.replayMatch?.startedAt ? t('replay.ui.matchStarted') : t('replay.ui.modified')}>{timestamp(row.replayMatch?.startedAt || row.modifiedAt)}</small>}
            actions={[
              {label: t('replay.ui.download'), run: () => {void model.download(row.path);}},
              ...(files.productId === 'th14' ? [{label: t('replay.th14BeamCopy'), run: () => {setBusy(true); void model.downloadBeamCompatibilityCopy(row.path).finally(() => setBusy(false));}}] : []),
              ...(!fileOnly ? [
                ...(supportsMove ? [{label: t('replay.ui.move'), run: () => {setMoving(row.path); setDestination('replay'); setNewFolder('');}}] : []),
                {label: t('replay.ui.rename'), run: () => {void model.rename(row.path);}},
              ] : []),
              {label: t('replay.ui.delete'), destructive: true, run: () => {void model.remove(row.path);}},
            ]}>
            {!versus && expanded === row.path && <section className="replay-stage-list" aria-label={t('replay.ui.details',{name:displayName(row.name)})}>
              {files.descriptions[row.path] ? <>
                <ReplayMetadata description={files.descriptions[row.path]!} game={game}/>
                <div className="replay-stage-heading"><span>{t('replay.ui.stage')}</span><span>{t('replay.ui.lastScore')}</span></div>
                {files.descriptions[row.path]!.stages.map(item => <UiButton variant="unstyled" type="button" key={item.id} data-replay-stage={item.id} disabled={busy} onClick={() => {setBusy(true); void model.watch(row.path, item.id).finally(() => setBusy(false));}}><span>{item.label ?? t('replay.ui.stageNumber',{stage:item.id})}</span><span>{item.score === null ? '—' : Math.trunc(item.score).toLocaleString('en-US', {useGrouping: false})}</span></UiButton>)}
              </> : <p role="status">{files.inspecting === row.path ? t('replay.ui.parsing') : t('replay.ui.parseFailed')}{!files.inspecting && <UiButton type="button" onClick={() => {void model.inspect(row.path);}}>{t('replay.ui.retry')}</UiButton>}</p>}
            </section>}

          </ReplayFileRow>)}
          {!files.rows.length && <p className="replay-workspace-empty">{t('replay.ui.empty')}<br/><small>{t('replay.ui.drop')}</small></p>}
        </>}
      </div>
      {fileOnly && error && <p className="replay-workspace-error" role="alert">{errorText(error,t)}</p>}
      {fileOnly && <footer>{t('replay.hsobPlayback')}</footer>}
      <footer>{t('replay.ui.count',{count:files.rows.length})}</footer>
    </aside>}
  </>;
}

function ReplaySummary({description: d, game}: {description: ReplayDescription; game: keyof typeof PRODUCT_GAMES}) {
  const {locale,t} = useLocale();
  return <span className="replay-file-summary"><span title={t('replay.ui.playerName')}>{d.name || '—'}</span><span title={t('replay.ui.loadout')}>{replayLoadout(d, game, t)}</span><span title={t('replay.ui.date')}>{replayDate(d,locale)}</span><span title={d.spell ? t('replay.ui.spell') : t('replay.ui.difficulty')}>{d.spell || replayRank(d.difficulty)}</span></span>;
}
const replayRank = (difficulty: number) => difficulty < 0 ? '—' : ['Easy','Normal','Hard','Lunatic','Extra','Phantasm'][difficulty] ?? difficulty;
const replayDate = (d: ReplayDescription, locale: string) => d.date || (d.timestamp && d.timestamp <= 8.64e12 ? new Date(d.timestamp * 1000).toLocaleDateString(locale) : '—');
function replayLoadout(d: ReplayDescription, game: keyof typeof PRODUCT_GAMES, t: (key: UiMessageKey) => string) {
  if(d.loadout)return d.loadout;
  if(d.character < 0)return '—';
  if (game === 'th14' && Number.isInteger(d.character) && d.character >= 0 && d.character < 3 && [0, 1].includes(d.shot ?? 0)) {
    const keys = ['multiplayer.loadout.reimuA', 'multiplayer.loadout.reimuB', 'multiplayer.loadout.marisaA', 'multiplayer.loadout.marisaB', 'multiplayer.loadout.sakuyaA', 'multiplayer.loadout.sakuyaB'] as const;
    return t(keys[d.character * 2 + (d.shot ?? 0)]);
  }
  const product = PRODUCT_GAMES[game], loadouts = 'multiplayer' in product ? product.multiplayer.loadouts : [];
  return (game === 'th05' && d.characters ? d.characters : [d.character]).map(character => {
    const loadout = loadouts.find(item => item.character === character && item.shot === (d.shot ?? 0));
    return loadout ? t(loadout.labelKey as UiMessageKey) : String(character);
  }).join(' / ');
}
function ReplayMetadata({description: d, game}: {description: ReplayDescription; game: keyof typeof PRODUCT_GAMES}) {
  const {t}=useLocale();
  return <div className="replay-metadata">
    {d.score !== undefined && <span title={t('replay.ui.score')}>{Math.trunc(d.score)}</span>}
    {d.slowdown !== undefined && <span title={t('replay.ui.slowdown')}>{d.slowdown.toFixed(['th06','th07','th08'].includes(game) ? 3 : 2)}%</span>}
    {d.mode && <span title={t('replay.ui.mode')}>{d.mode}</span>}
    {d.spellName && <span className="replay-spell-name" title={t('replay.ui.spellName')}>{d.spellName}</span>}
  </div>;
}
