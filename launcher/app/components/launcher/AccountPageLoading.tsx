import type {ReactNode} from 'react';
import {useLocale} from '../../i18n';
import {Skeleton} from '../../ui/skeleton';
import backgroundUrl from '../../../public/assets/launcher-background.webp?url';
import './account-page.css';

export function AccountPageFrame({children, artworkSrc = backgroundUrl, busy = false}: {children: ReactNode; artworkSrc?: string; busy?: boolean}) {
  return <main className="account-page" aria-busy={busy}>
    <aside className="account-art" aria-hidden="true"><img src={artworkSrc} alt="" className="account-art-image"/></aside>
    <section className="account-shell">{children}</section>
  </main>;
}

export function AccountFormLoading() {
  const {t} = useLocale();
  return <div className="account-content account-loading" role="status">
    <span className="sr-only">{t('player.loading')}</span>
    <Skeleton className="mb-6 h-8 w-36"/>
    <div className="grid gap-4"><Skeleton className="h-4 w-28"/><Skeleton className="h-11 w-full"/><Skeleton className="h-4 w-20"/><Skeleton className="h-11 w-full"/><Skeleton className="h-11 w-full"/></div>
  </div>;
}

export function AccountPageLoading() {
  return <AccountPageFrame busy><AccountFormLoading/></AccountPageFrame>;
}
