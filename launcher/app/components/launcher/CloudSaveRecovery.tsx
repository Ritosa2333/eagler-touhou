import {useState, useSyncExternalStore} from 'react';
import {Download} from 'lucide-react';
import {gameIdForProduct, PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import {useLocale} from '../../i18n';
import type {CloudSaveSync} from '../../services/cloud-save-sync';
import {Button} from '../../ui/button';
import {Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger} from '../../ui/dialog';

export function CloudSaveRecovery({sync, playerOpen}: {sync: CloudSaveSync; playerOpen: boolean}) {
  const {t} = useLocale();
  const entries = useSyncExternalStore(sync.subscribe, sync.getRecoveries, sync.getRecoveries);
  const [dismissed, dismiss] = useState(0);
  const [busy, setBusy] = useState<number>();
  const [failed, setFailed] = useState<number>();
  const latest = entries.at(-1);
  if (!latest || playerOpen) return null;

  async function download(id: number) {
    setBusy(id);
    setFailed(undefined);
    try { await sync.downloadRecovery(id); }
    catch { setFailed(id); }
    finally { setBusy(undefined); }
  }
  return <Dialog open={dismissed !== latest.id} onOpenChange={open => dismiss(open ? 0 : latest.id)}>
    <DialogTrigger asChild>
      <Button className="cloud-save-reopen fixed bottom-4 left-4 z-[var(--ui-layer-floating)] shadow-md">
        <Download aria-hidden="true"/>{t('cloudSave.downloadOriginal')}
      </Button>
    </DialogTrigger>
    <DialogContent className="cloud-save-recovery">
      <DialogTitle>{t('cloudSave.downloadOriginal')}</DialogTitle>
      <DialogDescription>{t('cloudSave.saveBeforeClosing')}</DialogDescription>
      <ol className="flex flex-col gap-4">
        {entries.map(({id, product, error, names}) => <li key={id} className="flex flex-col items-start gap-2">
          <strong>{PRODUCT_GAMES[gameIdForProduct(product)].title} · #{id}</strong>
          <span>{t(error)}</span>
          <span className="break-all text-muted-foreground">{names.join(', ')}</span>
          <Button variant="outline" data-original={id} disabled={busy !== undefined} onClick={() => void download(id)}>
            <Download aria-hidden="true"/>{t('cloudSave.downloadOriginal')}{names.length > 1 && ' (ZIP)'}
          </Button>
          {failed === id && <span role="alert">{t('cloudSave.originalDownloadFailed')}</span>}
        </li>)}
      </ol>
    </DialogContent>
  </Dialog>;
}
