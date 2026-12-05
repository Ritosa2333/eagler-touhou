import {useEffect, useId, useRef, useState, useSyncExternalStore} from 'react';
import {AlertTriangle, CircleAlert, Download, Upload, PackageOpen, Type, Music2, Languages, CircleCheck, FolderInput, LoaderCircle, Trash2} from 'lucide-react';
import {useNavigationType} from 'react-router';
import {Dialog, DialogContent, DialogDescription, DialogTitle, DialogHeading} from '../../ui/dialog';
import {Button, Check} from '../../ui/controls';
import {ButtonGroup} from '../../ui/button-group';
import type {MultiplayerResourceMode} from '../../../src/launcher/multiplayer-preferences.mts';
import {FieldHelp} from '../../ui/field-help';
import {Progress} from '../../ui/progress';
import {useLocale} from '../../i18n';
import type {BrowserSession} from '../../session/browser-session';
import type {GameDownload} from '../../models/game-downloads';
import type {GameInstallPlan, InstallResource} from '../../services/game-installation';
import {oggStartup} from '../../services/game-music-selection';
import {gameDataFileAccept} from '../../services/browser-ports';
import {preparationErrorText, type PreparationProgress} from '../../services/package-acquisition';
import {ConfirmationDialog} from '../ConfirmationDialog';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {useStoreSelector} from '../../shared/react-store';
import './game-install-dialog.css';

// Original releases only: remasters may use incompatible resource formats.
const steamApps:Readonly<Record<string,string>>={th06:'4924840',th09:'1420810',th10:'1100140',th11:'1100150',th12:'1100160',th13:'1043230',th14:'1043240',th15:'937580',th17:'1079160'};

/** A session request opens one child entry, so phone Back dismisses installation first. */
export function RequestedGameInstallDialog({session,job}:{session:BrowserSession;job:GameDownload}) {
  const reason=useStoreSelector(session,value=>value.installationJob===job?value.installationReason:'');
  const completed=useStoreSelector(session,value=>value.installationCompleted===job);
  const [open,setOpen]=useSurfaceLayerState<boolean>('game-installation',false);
  const navigationType=useNavigationType();
  const opened=useRef(false);
  useEffect(()=>{
    if(completed){setOpen(false);session.dismissInstallation(job);return;}
    if(open)opened.current=true;
    else if(opened.current && navigationType==='POP')session.dismissInstallation(job);
    else setOpen(true);
  },[completed,open,navigationType,session,job,setOpen]);
  return <GameInstallDialog session={session} job={job} reason={reason} room={session.isRoomInstallation(job)} onClose={()=>{
    setOpen(false);session.dismissInstallation(job);
  }}/>;
}

export function GameInstallDialog({session,job,onClose,management=false,room=false,onBack,reason}: {session:BrowserSession;job:GameDownload;onClose():void;management?:boolean;room?:boolean;onBack?():void;reason?:string}) {
  const {t,locale}=useLocale(), id=useId(), picker=useRef<HTMLInputElement>(null);
  const [plan,setPlan]=useState<GameInstallPlan|null>(null), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const product = room ? session.room.service.getSnapshot().product ?? job.game : job.game;
  const [mode,setMode] = useSurfaceLayerState<MultiplayerResourceMode|null>('game-install-mode',null);
  const choosingMode = !management && !!plan?.resourceModes && plan.resourceModes.length > 1 && mode === null && !plan.dataReady;
  const [importProgress,setImportProgress]=useState<PreparationProgress|null>(null);
  const importer=useRef<AbortController|null>(null);
  const refreshPlan=useRef<(() => void)|null>(null);
  const [planError,setPlanError]=useState('');
  const [removeId,setRemoveId]=useSurfaceLayerState<string|null>('remove-local-resource',null);
  const removeTarget=removeId===null?null:removeId==='all'?{id:undefined,title:t('localResources.uninstall')}:
    {id:removeId,title:[...(plan?.required??[]),...(plan?.languages??[]),...(plan?[plan.music]:[])].find(resource=>resource.id===removeId)?.title??removeId};
  const musicTask=job.version==='original'?session.acquisition.getOriginalMusicTask(job.game):undefined;
  const musicProgress=useSyncExternalStore(musicTask?.subscribe??(()=>()=>{}),musicTask?.getSnapshot??(()=>null),()=>null);
  const converting=!!musicProgress && !musicProgress.done && musicProgress.total > 0;
  const musicGeneration=musicProgress?.generation;
  const selected = session.settings.getSnapshot();
  const musicSettings = selected?.gameId === job.game ? selected : null;
  const canStartWithMusic=musicGeneration && oggStartup(musicGeneration, {
    productId: product, music: musicSettings?.musicPreference,
  }).ready &&
    plan?.required.every(resource=>resource.ready);
  const originalGame=job.game.replace(/mp$/, '');
  const originalFiles=job.version==='original' ? session.acquisition.originalFileNames(job.game) : [];
  const steamApp=steamApps[originalGame];
  const acquisitionUrl=steamApp?`https://store.steampowered.com/app/${steamApp}/`:['th07','th08','th075'].includes(originalGame)?'https://www16.big.or.jp/~zun/html/game.html':null;
  const [music,setMusic]=useState(true), [languages,setLanguages]=useState<readonly string[]>(()=>{
    const selected=session.settings.getSnapshot()?.language; return selected && selected!=='ja'?[selected]:[];
  });
  const controller=useRef<AbortController|null>(null);
  const [lockedFiles,setLockedFiles]=useState<File[]|null>(null), [password,setPassword]=useState('');
  useEffect(()=>{
    const abort=new AbortController(); controller.current=abort;
    let pending=false,again=false;
    const refresh=()=>{
      if(abort.signal.aborted)return;
      if(pending){again=true;return;}
      const phase=session.metadata.getSnapshot().phase;
      if(phase==='idle' || phase==='loading'){setPlan(null);setPlanError('');return;}
      pending=true;
      void session.installation.plan(job.game,job.version,abort.signal,product).then(value=>{
        if (!abort.signal.aborted) {setPlan(value);setPlanError('');}
      }).catch(error=>{if (!abort.signal.aborted) {setPlan(null);setPlanError(preparationErrorText(error));}})
        .finally(()=>{pending=false;if(again){again=false;refresh();}});
    };
    refreshPlan.current=refresh;
    refresh();
    const unsubscribe=session.metadata.subscribe(refresh);
    return ()=>{refreshPlan.current=null;abort.abort();importer.current?.abort();unsubscribe();};
  },[session,job.game,job.version,product]);
  const status=(resource:InstallResource)=>t(resource.shared?'installResources.sharedReady':resource.ready?'installResources.ready':resource.downloadable?'installResources.downloadable':'installResources.importOnly');
  function resourceStatus(resource:InstallResource) {
    if (resource.id==='music' && converting) return <span className="install-resource-status">
      <LoaderCircle aria-hidden="true" className="animate-spin"/>
      <span><span role="status">{t(canStartWithMusic ? 'installResources.musicCanPlay' : 'transfer.musicPreparing')}</span>{' '}
        {musicProgress.completed}/{musicProgress.total}</span>
    </span>;
    const Icon=resource.ready?CircleCheck:resource.downloadable?Download:FolderInput;
    return <span className="install-resource-status"><Icon aria-hidden="true"/>{status(resource)}</span>;
  }
  function removeButton(resource:InstallResource) {
    if(!management || resource.removable===false || resource.id==='data' || !resource.ready && !(resource.id==='music' && converting))return null;
    return <Button className="install-resource-remove" variant="icon" disabled={busy} aria-label={`${t('action.delete')} ${resource.title}`} onClick={event=>{event.preventDefault();setRemoveId(resource.id);}}><Trash2 aria-hidden="true"/></Button>;
  }
  async function removeResource() {
    if(!removeTarget)return;
    setBusy(true);setError('');
    try {
      if(session.downloads.getSnapshot().active?.game===job.game || session.downloads.getSnapshot().pending.some(entry=>entry.game===job.game))throw Error(t('localResources.downloadActive'));
      if(session.getRuntime()?.getSnapshot().launched)throw Error(t('localResources.closeGame'));
      await session.installation.remove(job.game,job.version,removeTarget.id);
      setPlan(await session.installation.plan(job.game,job.version,controller.current?.signal,product));
    }catch(error){setError(preparationErrorText(error));}finally{if(!controller.current?.signal.aborted){setBusy(false);setRemoveId(null);}}
  }
  function size(resource:InstallResource) {
    if (resource.bytes===undefined) return null;
    const unit=resource.bytes>=1048576?'MiB':'KiB';
    return <small>{new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(resource.bytes/(unit==='MiB'?1048576:1024))} {unit}</small>;
  }
  const musicMissing=!!plan && !converting && !plan.music.ready && !plan.music.downloadable;
  const showMusicWarning=!!plan && !converting && (!plan.music.ready || !music);
  const blocked=!!plan?.required.some(resource=>!resource.ready && !resource.downloadable);
  function preferences(withMusic:boolean) {
    // The dialog is tied to the captured work. A route change must never write
    // another game's preferences while an import is finishing.
    if (session.settings.getSnapshot()?.gameId!==job.game) return;
    const midi=session.settings.getSnapshot()?.context.musicAvailability.midiAvailable;
    session.settings.setMusic(withMusic?'ogg-stream':midi?'midi':'none',{prepare:withMusic});
    session.settings.setLanguage(languages.find(language=>plan?.languages.some(entry=>entry.id===language))??'ja');
  }
  async function importSelection(files:File[]) {
    if (!files.length || importer.current) return;
    const attempt = new AbortController(), signal = attempt.signal, lifetime = controller.current?.signal;
    importer.current = attempt;
    setBusy(true);setError('');setImportProgress(null);
    try {
      await session.installation.importFiles(job.game,job.version,files,signal,password||undefined,progress=>{
        if (importer.current === attempt && !signal.aborted) setImportProgress(progress);
      });
      const next=await session.installation.plan(job.game,job.version,signal,product);
      if (signal.aborted) return;
      setPlan(next);
      if (next.resourceModes?.includes('normal')) session.acquisition.setResourceMode(product,'normal');
      setLockedFiles(null);setPassword('');
      if (next.required.every(resource=>resource.ready) && (room || session.completeInstallation(job))) onClose();
    } catch(error) {if (!signal.aborted && !lifetime?.aborted) {
      if (error instanceof Error && error.name==='RetailArchivePasswordError') {setLockedFiles(files);setError(t(password?'package.archiveWrongPassword':'package.originalPassword'));}
      else {setLockedFiles(null);setError(preparationErrorText(error));}
    }}
    finally {
      if (importer.current === attempt) importer.current = null;
      if (!lifetime?.aborted) {
        setBusy(false);
        if (signal.aborted) refreshPlan.current?.();
      }
    }
  }
  const importLabel = importProgress?.presentation?.title || importProgress?.message || t('package.importing');
  const imported = importProgress?.presentation?.loaded ?? importProgress?.completed;
  const importTotal = importProgress?.presentation?.total ?? importProgress?.total;
  return <Dialog open onOpenChange={open=>{if (!open && !busy) onClose();}}>
    <DialogContent className="game-install-dialog" showClose={!busy}
      onCloseAutoFocus={event=>{event.preventDefault();document.getElementById(room?'mpLeaveRoom':'launch')?.focus({preventScroll:true});}}>
      {choosingMode ? <DialogTitle>{t('installResources.mode')}</DialogTitle> : mode !== null && plan?.resourceModes && !management ? <DialogHeading onBack={()=>setMode(null)} disabled={busy} backLabel={t('installResources.mode')}>{t('installResources.title')}</DialogHeading> : onBack?<DialogHeading onBack={onBack} disabled={busy} backLabel={t('localResources.title')}>{t('localResources.game')}</DialogHeading>
        :<DialogTitle>{t(management?'localResources.game':'installResources.title')}</DialogTitle>}
      <ConfirmationDialog open={!!removeTarget} idPrefix="removeLocalResource" title={removeTarget?.title??''} message={t('localResources.removeConfirm')}
        confirmText={t('action.delete')} cancelText={t('action.cancel')} tone="danger" onCancel={()=>setRemoveId(null)} onConfirm={()=>{void removeResource();}}/>
      {!plan && !planError && <p role="status">{t('player.loading')}</p>}
      {choosingMode && <ButtonGroup className="install-mode-choices" aria-label={t('installResources.mode')}>
        <Button data-install-action="lazy" className="install-mode-recommended" variant="primary" onClick={()=>{
          session.acquisition.setResourceMode(product,'lazy');preferences(music);onClose();
        }}><span>{t('installResources.lazy')}</span><small>{t('installResources.recommended')}</small></Button>
        <Button data-install-action="normal" variant="action" onClick={()=>setMode('normal')}>{t('installResources.normal')}</Button>
      </ButtonGroup>}
      {plan && !choosingMode && <>
        <section aria-labelledby={`${id}-required`}>
          <h3 id={`${id}-required`}>{t('installResources.required')}</h3>
          <ul className="install-resource-list install-resource-required">
            {plan.required.map(resource=>{
              const Icon=resource.id==='data'?PackageOpen:Type;
              return <li key={resource.id} data-ready={resource.ready}>
                <span className="install-resource-art"><Icon className="install-resource-icon" aria-hidden="true"/>{removeButton(resource)}</span>
                <div className="install-resource-name"><strong>{resource.title}</strong>{size(resource)}</div>
                {resourceStatus(resource)}
              </li>;
            })}
          </ul>
        </section>
        <section aria-labelledby={`${id}-optional`}>
          <h3 id={`${id}-optional`}>{t('installResources.optional')}</h3>
          <ul className="install-resource-list">
            <li className="install-resource-music" data-ready={plan.music.ready} data-converting={converting}>
              <Check id={`${id}-music`} aria-labelledby={`${id}-music-title`} checked={music} disabled={busy} onCheckedChange={setMusic}/>
              <span className="install-resource-art"><Music2 className="install-resource-icon" aria-hidden="true"/>{removeButton(plan.music)}</span>
              <div className="install-resource-name">
                <div className="install-resource-title">
                  <label htmlFor={`${id}-music`}><strong id={`${id}-music-title`}>{plan.music.title}</strong></label>
                  {showMusicWarning && !musicProgress?.error && <FieldHelp id={`${id}-music-help`} label={plan.music.title}>
                    {t(musicMissing?'installResources.musicMissing':'installResources.musicWarning')}
                  </FieldHelp>}
                </div>
                {size(plan.music)}
              </div>
              {resourceStatus(plan.music)}
              {showMusicWarning && musicProgress?.error && <p role="alert"><AlertTriangle aria-hidden="true"/>{musicProgress.error}</p>}
            </li>
            {plan.languages.map(resource=><li key={resource.id} data-ready={resource.ready}>
              <Check id={`${id}-${resource.id}`} aria-labelledby={`${id}-${resource.id}-title`} checked={languages.includes(resource.id)} disabled={busy} onCheckedChange={checked=>{
                setLanguages(value=>checked?[...value,resource.id]:value.filter(id=>id!==resource.id));
              }}/>
              <span className="install-resource-art"><Languages className="install-resource-icon" aria-hidden="true"/>{removeButton(resource)}</span>
              <label className="install-resource-name" htmlFor={`${id}-${resource.id}`}>
                <strong id={`${id}-${resource.id}-title`}>{resource.title}</strong>{size(resource)}
              </label>
              {resourceStatus(resource)}
            </li>)}
          </ul>
        </section>
      </>}
      {(planError || error || reason) && <p className="install-resource-error" role="alert">{planError || error || reason}</p>}
      {planError && !plan && <Button variant="quiet" onClick={()=>{setPlanError('');refreshPlan.current?.();void session.metadata.initialize().catch(session.reportError);}}>{t('action.retry')}</Button>}
      {lockedFiles && <input type="password" aria-label={t('package.originalPassword')} autoComplete="off" value={password}
        disabled={busy} onChange={event=>setPassword(event.target.value)}/>}
      {busy && (importer.current ? <div className="install-import-progress">
        <div><span role="status">{importLabel} {importProgress?.presentation?.statusText}</span>
          <Button variant="quiet" onClick={()=>importer.current?.abort()}>{t('action.cancel')}</Button></div>
        <Progress aria-label={importLabel} value={importTotal && imported !== undefined ? Math.min(100, imported / importTotal * 100) : null}/>
      </div> : <p role="status">{t('player.loading')}</p>)}
      <input ref={picker} type="file" multiple hidden accept={typeof navigator === 'undefined' ? undefined : gameDataFileAccept(navigator)}
        onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value='';void importSelection(files);}}/>
      {!choosingMode && <footer>
        <DialogDescription className="install-import-hint"><CircleAlert aria-hidden="true"/>{blocked ? t('installResources.missingRequired') : !plan?.dataReady && originalFiles.length ? originalFiles.join(' / ') : t('installResources.multiSelect')}</DialogDescription>
        <div className="install-resource-actions">
        {acquisitionUrl ? <Button asChild variant="quiet"><a href={acquisitionUrl} target="_blank" rel="noopener noreferrer">{t('installResources.acquire')}</a></Button>
          : <Button variant="quiet" disabled title={t('package.fallbackLinkUnavailable')}>{t('installResources.acquire')}</Button>}
        <Button data-install-action="import" variant={blocked?'primary':'action'} disabled={busy || !!lockedFiles && !password} onClick={()=>{if(lockedFiles)void importSelection(lockedFiles);else picker.current?.click();}}><Upload aria-hidden="true"/>{t('action.import')}</Button>
        {!blocked && <Button data-install-action="download" variant="primary" disabled={busy || !plan} onClick={()=>{
          if (!plan) return;
          const withMusic=music && !musicMissing;
          const selection={music:withMusic,languages:languages.filter(id=>plan.languages.some(entry=>entry.id===id))};
          if (!session.enqueueInstallation(job,selection)) {setError(t('localResources.downloadActive'));return;}
          if (plan.resourceModes?.includes('normal')) session.acquisition.setResourceMode(product,'normal');
          preferences(withMusic);
          if (musicMissing) session.feedback.toast(t('installResources.musicMissing'),6000);
          onClose();
        }}><Download aria-hidden="true"/>{t('action.download')}</Button>}
        </div>
      </footer>}
      {management && plan?.dataReady && <div className="install-remove-all"><Button variant="quiet" disabled={busy} onClick={()=>setRemoveId('all')}><Trash2 aria-hidden="true"/>{t('localResources.uninstall')}</Button></div>}
    </DialogContent>
  </Dialog>;
}
