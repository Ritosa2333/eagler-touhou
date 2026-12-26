import {useSyncExternalStore} from 'react';
import {useLocation} from 'react-router';
import {launcherHomeLocale} from './initial-ui-locale';
import {isUiLocale, type UiLocale} from '../../src/launcher/i18n.mts';

export function sitePageTitle(label: string) {
  return `${label} - TouhouOnline`;
}

function subscribeLocale(listener: () => void) {
  window.addEventListener('eagler-ui-locale-change', listener);
  return () => window.removeEventListener('eagler-ui-locale-change', listener);
}

export function useDocumentUiLocale(): UiLocale {
  const {pathname, search} = useLocation();
  const explicit = new URLSearchParams(search).get('lang');
  // Static documents are prerendered per path, before any query is known.
  const staticLocale = launcherHomeLocale(pathname) ?? 'zh-CN';
  const publishedLocale = isUiLocale(explicit) ? explicit : staticLocale;
  return useSyncExternalStore(subscribeLocale, () => {
    if (isUiLocale(explicit) || staticLocale !== 'zh-CN') return publishedLocale;
    const value = document.documentElement.dataset.uiLocale;
    return isUiLocale(value) ? value : publishedLocale;
  }, () => staticLocale);
}
