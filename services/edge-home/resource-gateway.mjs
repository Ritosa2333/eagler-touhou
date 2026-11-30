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
    return new Response('Resources closed', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const url = new URL(request.url);
  const asset = Object.hasOwn(catalog, url.pathname) ? catalog[url.pathname] : null;
  const query = [...url.searchParams];
  if (!asset || (strictQuery && (query.length > 1 || query.some(([key, value]) => key !== 'v' || ![asset.sha256, asset.sha256.slice(0, 16)].includes(value))))) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const headers = new Headers({
    'Content-Type': asset.contentType || 'application/octet-stream',
    'Content-Length': String(asset.bytes),
    'ETag': `"${asset.sha256}"`, 'Accept-Ranges': 'bytes',
    'Cache-Control': `public, max-age=${Math.min(3600, Math.floor((expires - now) / 1000))}, no-transform`,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, If-Range, If-None-Match',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Timing-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'OPTIONS') {
    headers.delete('Content-Length');
    return new Response(null, { status: 204, headers });
  }
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } });
  if (request.headers.get('If-None-Match') === headers.get('ETag')) {
    headers.delete('Content-Length');
    return new Response(null, { status: 304, headers });
  }
  if (request.method === 'HEAD') return new Response(null, { headers });
  let range;
  try {
    const ifRange = request.headers.get('If-Range');
    range = selectRange(ifRange && ifRange !== headers.get('ETag') ? null : request.headers.get('Range'), asset.bytes);
  } catch {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${asset.bytes}` } });
  }
  // One canonical cache key prevents arbitrary query/header cache fragmentation.
  const cacheUrl = new URL(`/__resource-cache/${asset.sha256}`, url.origin);
  const cacheRequest = new Request(cacheUrl, { headers: range ? { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : {} });
  const hit = await cache.match(cacheRequest);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set('Content-Type', headers.get('Content-Type'));
    response.headers.set('Cache-Control', headers.get('Cache-Control'));
    response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    response.headers.set('Timing-Allow-Origin', '*');
    response.headers.set('X-Eagler-Resource-Cache', 'HIT');
    return response;
  }
  // The only R2 operation reachable from a public request. No HEAD/LIST/retry/write.
  const object = await env.RESOURCES.get(asset.key, range ? { range } : undefined);
  if (!object) return new Response('Unavailable', { status: 503 });
  if (object.size !== asset.bytes) {
    await object.body.cancel();
    return new Response('Generation mismatch', { status: 503 });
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
