import {isLauncherHomePath} from './addresses';
import {isUiLocale, localeFromPath, localeHome, readUiLocalePreference, withUiLanguage} from '../../src/launcher/i18n.mts';

export const legacyRegionalLocaleKey = 'eagler-touhou-region-locale-v1';

export function launcherHomeLocale(pathname: string) {
  return isLauncherHomePath(pathname) ? localeFromPath(pathname) : null;
}

interface InitialLocaleOptions {
  href: string;
  base: string;
  storage: Storage | null;
  document?: Pick<Document, 'cookie'>;
  reload?: boolean;
}

/** A plain entry uses the Chinese document unless the user saved a language. */
export function initialUiLocaleAddress({href, base, storage, document, reload = false}: InitialLocaleOptions) {
  const address = new URL(href), mount = new URL(base, address);
  if (address.origin !== mount.origin || !address.pathname.startsWith(mount.pathname)) return;
  const route = address.pathname.slice(mount.pathname.length).replace(/\/$/, '');
  if (isUiLocale(address.searchParams.get('lang')) || route === 'ui-review.html') return;

  const locale = readUiLocalePreference(document, storage);
  const home = launcherHomeLocale('/' + route);
  if (home === 'en' || home === 'ja') {
    // Old builds navigated to the regional language document even for a plain entry.
    // A fresh localized link and a saved manual language still take precedence.
    if (reload && !locale) {
      try {
        if (storage?.getItem(legacyRegionalLocaleKey) === home) {
          const target = new URL(mount);
          target.search = address.search;
          target.hash = address.hash;
          return target;
        }
      } catch {}
    }
    return;
  }
  if (!locale || locale === 'zh-CN') return;
  if (home === 'zh-CN') {
    return new URL(localeHome(locale) + address.search + address.hash, mount);
  }
  return new URL(withUiLanguage(address.href, locale));
}
