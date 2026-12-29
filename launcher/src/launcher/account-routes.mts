const sites = ['https://touhouonline.com', 'https://ritosa.cyou', 'https://cn-site.touhouonline.com:8443'];
const testSite = 'https://test.touhouonline.com';
const direct = 'https://direct-api.touhouonline.com';

export function accountRoutes(site: string | undefined, configured: string | undefined): readonly [string, ...string[]] {
  if (!configured || !site?.startsWith('https://')) return [''];
  if (configured === direct || configured === direct + ':8443') {
    if (site === testSite) return ['https://direct-api.test.touhouonline.com'];
    if (sites.includes(site)) return configured === direct ? [direct] : [configured, 'https://api-fallback.touhouonline.com'];
  }
  return configured === 'https://direct-api.' + site.slice('https://'.length) ? [configured] : [''];
}

export function accountRouteManifest(configured: string | undefined) {
  return Object.fromEntries([...sites, testSite].map(site => [site, accountRoutes(site, configured)]));
}

// Snapshots created before a route or port change can contain absolute profile URLs.
export function accountMediaPath(path: string, routes: readonly string[]) {
  if (path.startsWith('/api/')) return path;
  if (!path.startsWith('https://')) return;
  for (const origin of routes) {
    if (origin && path.startsWith(origin + '/api/')) return path.slice(origin.length);
  }
  if (routes[0] === direct + ':8443' && path.startsWith(direct + '/api/')) return path.slice(direct.length);
}
