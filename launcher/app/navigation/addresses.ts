/** Document addresses are browser URLs; Router destinations exclude basename. */
export function isLauncherHomePath(pathname: string): boolean {
  return /^\/(?:(?:index|en|ja)\.html\/?)?$/.test(pathname);
}

export function launcherBaseUrl(address: string, routerPathname?: string): string {
  const url = new URL(address);
  if (routerPathname && url.pathname.endsWith(routerPathname)) {
    url.pathname = url.pathname.slice(0, -routerPathname.length).replace(/\/?$/, '/');
    return new URL('./', url).href;
  }
  url.pathname = url.pathname.replace(/\/(?:index\.html|en\.html|ja\.html|login\.html|profile\.html|lobby(?:\.html)?|u\/[^/]+)\/?$/, '/');
  return new URL('./', url).href;
}

export function routerDestination(address: string, baseUrl: string): string {
  const base = new URL(baseUrl), url = new URL(address, base);
  const mount = base.pathname.replace(/\/$/, '');
  if (url.origin !== base.origin || (url.pathname !== mount && !url.pathname.startsWith(mount + '/'))) throw new Error('Navigation must stay within the Launcher mount');
  return (url.pathname.slice(mount.length) || '/') + url.search + url.hash;
}

const directOrigin = import.meta.env?.VITE_ACCOUNT_DIRECT_ORIGIN;
const productionApi = 'https://direct-api.touhouonline.com';

export function accountOrigin() {
  // A production build also runs on mirrors. Keep unrelated self-hosts isolated.
  const site = globalThis.location?.origin;
  if (!directOrigin || !site?.startsWith('https://')) return '';
  if (directOrigin === 'https://direct-api.' + site.slice('https://'.length)) return directOrigin;
  if (directOrigin !== productionApi && directOrigin !== productionApi + ':8443') return '';
  if (site === 'https://test.touhouonline.com') return 'https://direct-api.test.touhouonline.com';
  return site === 'https://touhouonline.com' || site === 'https://ritosa.cyou' ||
    site === 'https://cn-site.touhouonline.com:8443' ? directOrigin : '';
}

export function accountAssetUrl(path: string) {
  return path.startsWith('/api/') ? accountOrigin() + path : path;
}
