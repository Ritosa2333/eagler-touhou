import {useCallback,useEffect,useState} from 'react';
import {Download,FileCog,FolderOpen,PackageOpen,Trash2,Upload} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle,DialogHeading} from '../../ui/dialog';
import {Button} from '../../ui/controls';
import {useLocale} from '../../i18n';
import {PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import type {BrowserSession} from '../../session/browser-session';
import type {GameDownload} from '../../models/game-downloads';
import {GameInstallDialog} from './GameInstallDialog';
import {SettingsGroup,SettingsRowContent} from '../settings/SettingsGroup';
import {ConfirmationDialog} from '../ConfirmationDialog';
import {preparationErrorText} from '../../services/package-acquisition';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import './local-resource-manager.css';

export function LocalResourceManager({session,job,onClose}:{session:BrowserSession;job:GameDownload;onClose():void}) {
  const {t}=useLocale();
  const storage=PRODUCT_GAMES[job.game].storage;
  const scoreReadOnly='scoreReadOnly' in storage && storage.scoreReadOnly;
  const [page,setPage]=useSurfaceLayerState<'home'|'game'|'files'>('local-resources-page','home');
  const [files,setFiles]=useState<{path:string;size:number}[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [pendingAction,setPendingAction]=useSurfaceLayerState<string|null>('local-file-change',null);
  const pending=pendingAction===null?null:pendingAction==='import'?{action:'import' as const}:{action:'delete' as const,path:pendingAction.slice('delete:'.length)};
  const fileAction=useCallback(async(action:'list'|'download'|'import'|'delete',path?:string)=>{
    setBusy(true);setError('');
    try {
      const result=await session.localFiles(job.game,action,path);
      setFiles(action==='list'?result:await session.localFiles(job.game,'list'));
    }catch(error){setError(preparationErrorText(error));}finally{setBusy(false);}
  },[session,job.game]);
  useEffect(()=>{if(page==='files')void fileAction('list');},[page,fileAction]);
  if(page==='game')return <GameInstallDialog session={session} job={job} management onBack={()=>setPage('home')} onClose={onClose}/>;
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <DialogContent className="local-resource-manager" showClose={!busy} onCloseAutoFocus={event=>{event.preventDefault();document.getElementById('gamePackageImport')?.focus({preventScroll:true});}}>
      {page==='home'?<DialogTitle>{t('localResources.title')}</DialogTitle>:<DialogHeading disabled={busy} onBack={()=>setPage('home')} backLabel={t('localResources.title')}>{t('localResources.files')}</DialogHeading>}
      <DialogDescription className="sr-only">{t('localResources.title')}</DialogDescription>
      {page==='home'?<SettingsGroup>
        <Button variant="quiet" className="settings-navigation-row" onClick={()=>setPage('game')}><SettingsRowContent icon={<PackageOpen aria-hidden="true"/>}>{t('localResources.game')}</SettingsRowContent></Button>
        <Button variant="quiet" className="settings-navigation-row" onClick={()=>setPage('files')}><SettingsRowContent icon={<FileCog aria-hidden="true"/>}>{t('localResources.files')}</SettingsRowContent></Button>
      </SettingsGroup>:<>
        {busy && <p role="status">{t('player.loading')}</p>}
        {error && <p role="alert">{error}</p>}
        {!busy && !files.length && !error && <p>{t('localResources.empty')}</p>}
        <ul className="local-file-list">{files.map(file=><li key={file.path}>
          <FolderOpen aria-hidden="true"/><span>{file.path}<small>{(file.size/1024).toFixed(1)} KiB</small></span>
          <Button variant="icon" disabled={busy} aria-label={`${t('action.download')} ${file.path}`} onClick={()=>{void fileAction('download',file.path);}}><Download aria-hidden="true"/></Button>
          {(!scoreReadOnly || file.path!==storage.scoreFile) && <Button variant="icon" disabled={busy} aria-label={`${t('action.delete')} ${file.path}`} onClick={()=>setPendingAction(`delete:${file.path}`)}><Trash2 aria-hidden="true"/></Button>}
        </li>)}</ul>
        {(!scoreReadOnly || storage.configFiles.length>0) && <footer><Button disabled={busy} onClick={()=>setPendingAction('import')}><Upload aria-hidden="true"/>{t('action.import')}</Button></footer>}
      </>}
      <ConfirmationDialog open={!!pending} idPrefix="localFileChange" title={pending?.path??t('action.import')}
        message={t('localResources.fileChangeConfirm')} confirmText={t(pending?.action==='delete'?'action.delete':'action.import')} cancelText={t('action.cancel')} tone="danger"
        onCancel={()=>setPendingAction(null)} onConfirm={()=>{const action=pending;setPendingAction(null);if(action)void fileAction(action.action,'path' in action?action.path:undefined);}}/>
    </DialogContent>
  </Dialog>;
}
