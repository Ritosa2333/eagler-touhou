export const RESOURCE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, If-Range, If-None-Match',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Timing-Allow-Origin': '*',
};

export function resourceError(request, status, message, headers = {}) {
  return new Response(request.method === 'HEAD' ? null : message, {
    status, headers: {...RESOURCE_HEADERS, 'Cache-Control': 'no-store', ...headers},
  });
}

export function selectRange(value, size) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) throw new Error('range');
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) throw new Error('range');
  return { offset: start, length: end - start + 1 };
}

export async function serveResources(request, env, ctx, cache, catalog, now = Date.now(), strictQuery = false) {
  const expires = env.RESOURCE_ENDS_AT ? Date.parse(env.RESOURCE_ENDS_AT) : Infinity;
  if (env.RESOURCE_ENABLED !== 'true' || env.RESOURCE_LIMIT_MODE !== 'workers-free' || Number.isNaN(expires) || now >= expires) {
    return resourceError(request, 503, 'Resources closed');
  }
  const url = new URL(request.url);
  const asset = Object.hasOwn(catalog, url.pathname) ? catalog[url.pathname] : null;
  const query = [...url.searchParams];
  if (!asset || (strictQuery && (query.length > 1 || query.some(([key, value]) => key !== 'v' || ![asset.sha256, asset.sha256.slice(0, 16)].includes(value))))) {
    return resourceError(request, 404, 'Not found');
  }
  const headers = new Headers({
    'Content-Type': asset.contentType || 'application/octet-stream',
    'Content-Length': String(asset.bytes),
    'ETag': `"${asset.sha256}"`, 'Accept-Ranges': 'bytes',
    'Cache-Control': `public, max-age=${Math.min(3600, Math.floor((expires - now) / 1000))}, no-transform`,
    ...RESOURCE_HEADERS,
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'OPTIONS') {
    headers.delete('Content-Length');
    return new Response(null, { status: 204, headers });
  }
  if (!['GET', 'HEAD'].includes(request.method)) return resourceError(request, 405, 'Method not allowed', {Allow: 'GET, HEAD, OPTIONS'});
  if (request.headers.get('If-None-Match') === headers.get('ETag')) {
    headers.delete('Content-Length');
    return new Response(null, { status: 304, headers });
  }
  const head = request.method === 'HEAD';
  let range;
  try {
    const ifRange = request.headers.get('If-Range');
    range = selectRange(head || (ifRange && ifRange !== headers.get('ETag')) ? null : request.headers.get('Range'), asset.bytes);
  } catch {
    return resourceError(request, 416, null, {'Content-Range': `bytes */${asset.bytes}`});
  }
  // One canonical cache key prevents arbitrary query/header cache fragmentation.
  const cacheUrl = new URL(`/__resource-cache/${asset.sha256}`, url.origin);
  const cacheRequest = new Request(cacheUrl, { headers: range ? { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : {} });
  const hit = await cache.match(cacheRequest).catch(() => undefined);
  if (hit) {
    if (head) hit.body?.cancel().catch(() => {});
    const response = new Response(head ? null : hit.body, hit);
    for (const [name, value] of Object.entries(RESOURCE_HEADERS)) response.headers.set(name, value);
    response.headers.set('Content-Type', headers.get('Content-Type'));
    response.headers.set('Cache-Control', headers.get('Cache-Control'));
    response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    response.headers.set('Timing-Allow-Origin', '*');
    response.headers.set('X-Eagler-Resource-Cache', 'HIT');
    return response;
  }
  // The only R2 operation reachable from a public request. No HEAD/LIST/retry/write.
  let object;
  try {
    object = await env.RESOURCES.get(asset.key, range ? { range } : undefined);
  } catch {
    return resourceError(request, 503, 'Unavailable');
  }
  if (!object) return resourceError(request, 503, 'Unavailable');
  if (object.size !== asset.bytes) {
    await object.body.cancel().catch(() => {});
    return resourceError(request, 503, 'Generation mismatch');
  }
  if (head) {
    await object.body.cancel().catch(() => {});
    return new Response(null, {headers});
  }
  if (range) {
    headers.set('Content-Length', String(range.length));
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${asset.bytes}`);
  }
  headers.set('X-Eagler-Resource-Cache', 'MISS');
  const response = new Response(object.body, { status: range ? 206 : 200, headers });
  // Keep the R2 native stream: no per-chunk JavaScript work in large downloads.
  if (!range) ctx.waitUntil(cache.put(new Request(cacheUrl), response.clone()).catch(() => {}));
  return response;
}
