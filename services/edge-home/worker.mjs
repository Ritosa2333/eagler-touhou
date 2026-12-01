import { serveResources, resourceError, RESOURCE_HEADERS } from './resource-gateway.mjs';

/** Static Assets owns the shell; the published catalog owns overseas resources. */
export function createEdgeHandler(catalog = {}, originalResources = []) {
 const blocked = new Set(originalResources);
 return {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    if (!['ritosa.cyou', 'online-preview.ritosa.cyou', 'touhouonline.com'].includes(url.hostname))
      return new Response('Not found', { status: 404 });
    let decoded;
    try {
      const targetPath = url.pathname === '/_eagler/resource-routes'
        ? new URL(url.searchParams.get('path') || '/', url.origin).pathname : url.pathname;
      decoded = decodeURIComponent(targetPath);
    } catch { return resourceError(request, 404, 'Not found'); }
    if (url.hostname !== 'online-preview.ritosa.cyou' && blocked.has(decoded)) {
      if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: RESOURCE_HEADERS});
      return resourceError(request, 404, 'Not found');
    }
    if (env.RESOURCE_ENABLED !== undefined && url.pathname === '/_eagler/resource-routes') {
      if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: RESOURCE_HEADERS});
      if (!['GET', 'HEAD'].includes(request.method)) return resourceError(request, 405, null, {Allow: 'GET, HEAD, OPTIONS'});
      const path = url.searchParams.get('path');
      // Accept only catalog-owned same-origin paths, including existing version queries.
      if (!path?.startsWith('/') || path.startsWith('//')) return resourceError(request, 404, 'Not found');
      const target = new URL(path, url.origin);
      const asset = target.origin === url.origin && Object.hasOwn(catalog, target.pathname) ? catalog[target.pathname] : null;
      if (!asset) return resourceError(request, 404, 'Not found');
      const body = JSON.stringify({ schema: 'eagler-touhou/resource-routes/1', path: target.pathname,
        bytes: asset.bytes, sha256: asset.sha256, sources: [target.href] });
      return new Response(request.method === 'HEAD' ? null : body, { headers: {
        ...RESOURCE_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      } });
    }
    if (env.RESOURCE_ENABLED !== undefined && ['/runtime/', '/games/', '/shared/'].some(prefix => url.pathname.startsWith(prefix))) {
      return serveResources(request, env, ctx, caches.default, catalog);
    }
    const clientIp = request.headers.get('CF-Connecting-IP');
    if (!clientIp) return new Response('Missing edge client address', { status: 400 });
    if (url.hostname === 'touhouonline.com' && url.pathname.startsWith('/api/')) {
      const path = decodeURIComponent(url.pathname);
      if (/^\/api\/internal(?:\/|$)/i.test(path))
        return new Response('Not found', { status: 404 });
      const target = new URL('https://api.touhouonline.com');
      target.pathname = url.pathname;
      target.search = url.search;
      const headers = new Headers(request.headers);
      headers.delete('Host');
      const upstream = await fetch(new Request(target, {
        method: request.method, headers, body: request.body, redirect: 'manual', cache: 'no-store',
      }));
      const response = new Response(upstream.body, upstream);
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }
    if (url.pathname.startsWith('/netplay-stats/') || url.pathname === '/uptime/summary') {
      const target = new URL(url.pathname + url.search, 'https://relay.touhouonline.com');
      const headers = new Headers(request.headers);
      headers.delete('Host');
      headers.set('X-Real-IP', clientIp);
      return fetch(new Request(target, { method: request.method, headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
        redirect: 'manual' }));
    }
    return new Response('Not found', { status: 404 });
  },
 };
}

export default createEdgeHandler();
