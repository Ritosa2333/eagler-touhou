import {startTransition, StrictMode} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {HydratedRouter} from 'react-router/dom';
import {initialDocumentUrl} from './navigation/addresses';
import {initialUiLocaleAddress, legacyRegionalLocaleKey} from './navigation/initial-ui-locale';

function start() {
  const base = import.meta.env.BASE_URL;
  const address = initialDocumentUrl(window.location.href, base);
  let storage: Storage | null = null;
  try {storage = window.localStorage;} catch {}
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const target = initialUiLocaleAddress({href: address.href, base, storage, document, reload: navigation?.type === 'reload'}) ?? address;
  if (target.pathname !== address.pathname) {
    if (/\/(?:en|ja)\.html\/?$/.test(address.pathname)) {
      try {storage?.removeItem(legacyRegionalLocaleKey);} catch {}
    }
    window.location.replace(target.href);
    return;
  }
  if (target.href !== window.location.href) window.history.replaceState(window.history.state, '', target.href);
  startTransition(() => {hydrateRoot(document, <StrictMode><HydratedRouter/></StrictMode>);});
}
start();
