import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Download,FileCog,FolderOpen,PackageOpen,Trash2,Upload} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '../../ui/dialog';
import {Button} from '../../ui/controls';
import {useLocale} from '../../i18n';
import {PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import type {BrowserSession} from '../../session/browser-session';
import type {GameDownload} from '../../models/game-downloads';
import {GameInstallDialog} from './GameInstallDialog';
import {SettingsGroup,SettingsRowContent} from '../settings/SettingsGroup';
import {ConfirmationDialog} from '../ConfirmationDialog';
import {gameDataFileAccept} from '../../services/browser-ports';
import type {LocalFileAction} from '../../services/files';
import {preparationErrorText} from '../../services/package-acquisition';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import './local-resource-manager.css';

export function LocalResourceManager({session,job}: {session: BrowserSession; job: GameDownload}) {
  const {t}=useLocale();
  const storage=PRODUCT_GAMES[job.game].storage;
  const scoreReadOnly='scoreReadOnly' in storage && storage.scoreReadOnly;
  const [page,setPage]=useSurfaceLayerState<'home'|'game'|'files'>('local-resources-page','home');
  const [files,setFiles]=useState<{path:string;size:number}[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [pendingAction,setPendingAction]=useSurfaceLayerState<string|null>('local-file-change',null);
  const pending=pendingAction===null?null:pendingAction==='import'?{action:'import' as const}:{action:'delete' as const,path:pendingAction.slice('delete:'.length)};
  const picker=useRef<HTMLInputElement>(null);
  const fileAction=useCallback(async(...action:LocalFileAction)=>{
    setBusy(true);setError('');
    try {
      const result=await session.localFiles(job.game,...action);
      setFiles(action[0]==='list'?result:await session.localFiles(job.game,'list'));
    }catch(error){setError(preparationErrorText(error));}finally{setBusy(false);}
  },[session,job.game]);
  useEffect(()=>{if(page==='files')void fileAction('list');},[page,fileAction]);
  const origin=useRef<HTMLButtonElement|null>(null);
  const [gameMounted,setGameMounted]=useState(false);
  useLayoutEffect(()=>{
    if(page==='game')setGameMounted(true);
    if(page==='home' && !gameMounted)origin.current?.focus({preventScroll:true});
  },[page,gameMounted]);
  const home=()=>setPage('home');
  const menu=<SettingsGroup>
    <Button variant="quiet" className="settings-navigation-row" onClick={event=>{origin.current=event.currentTarget;setPage('game');}}>
      <SettingsRowContent icon={<PackageOpen aria-hidden="true"/>}>{t('localResources.game')}</SettingsRowContent>
    </Button>
    <Button variant="quiet" className="settings-navigation-row" onClick={event=>{origin.current=event.currentTarget;setPage('files');}}>
      <SettingsRowContent icon={<FileCog aria-hidden="true"/>}>{t('localResources.files')}</SettingsRowContent>
    </Button>
  </SettingsGroup>;
  return <>
    <div className="local-resource-home">{menu}</div>
    {page==='game'||gameMounted?<GameInstallDialog session={session} job={job} management originRef={origin}
      dismiss={page!=='game'} onClose={()=>{setGameMounted(false);if(page==='game')home();}}/>
    : page==='files' && <Dialog open onOpenChange={open=>{if(!open&&!busy)home();}}>
    <DialogContent className="local-resource-manager" showClose={!busy} originRef={origin}
      finalFocus={() => origin.current}>
      <DialogTitle>{t('localResources.files')}</DialogTitle>
      <DialogDescription className="sr-only">{t('localResources.title')}</DialogDescription>
      {files.length > 0 && <ul className="local-file-list">{files.map(file=><li key={file.path}>
        <FolderOpen aria-hidden="true"/><span>{file.path}<small>{(file.size/1024).toFixed(1)} KiB</small></span>
        <Button variant="icon" disabled={busy} aria-label={`${t('action.download')} ${file.path}`} onClick={()=>{void fileAction('download',file.path);}}><Download aria-hidden="true"/></Button>
        {(!scoreReadOnly || file.path!==storage.scoreFile) && <Button variant="icon" disabled={busy} aria-label={`${t('action.delete')} ${file.path}`} onClick={()=>setPendingAction(`delete:${file.path}`)}><Trash2 aria-hidden="true"/></Button>}
      </li>)}</ul>}
      <footer>
        {busy ? <p role="status">{t('player.loading')}</p> : error ? <p role="alert">{error}</p>
          : !files.length && <p>{t('localResources.empty')}</p>}
        {(!scoreReadOnly || storage.configFiles.length>0) &&
          <Button variant="primary" disabled={busy} onClick={()=>setPendingAction('import')}><Upload aria-hidden="true"/>{t('action.import')}</Button>}
      </footer>
      <input ref={picker} hidden type="file" accept={typeof navigator==='undefined'?undefined:gameDataFileAccept(navigator,'.dat,.cfg,.ini,.bin,.txt,.json')}
        onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void fileAction('import',file);}}/>
      <ConfirmationDialog open={!!pending} idPrefix="localFileChange" title={pending?.path??t('action.import')}
        message={t('localResources.fileChangeConfirm')} confirmText={t(pending?.action==='delete'?'action.delete':'action.import')} cancelText={t('action.cancel')} tone="danger"
        onConfirmGesture={pending?.action==='import'?()=>picker.current?.click():undefined}
        onCancel={()=>setPendingAction(null)} onConfirm={()=>{setPendingAction(null);if(pending?.action==='delete')void fileAction('delete',pending.path);}}/>
    </DialogContent>
  </Dialog>}
  </>;
}
