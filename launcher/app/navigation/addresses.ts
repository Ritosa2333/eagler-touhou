/** Document addresses are browser URLs; Router destinations exclude basename. */
export function isLauncherHomePath(pathname: string): boolean {
  return /^\/(?:(?:index|en|ja)\.html\/?)?$/.test(pathname);
}

export const LOBBY_PATH = /^\/lobby(?:\.html)?\/?$/;

export function accountRoute(pathname: string): 'account' | 'profile' | null {
  if (/^\/login\.html\/?$/.test(pathname)) return 'account';
  if (/^(?:\/profile\.html|\/u\/[^/]+)\/?$/.test(pathname)) return 'profile';
  return null;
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
