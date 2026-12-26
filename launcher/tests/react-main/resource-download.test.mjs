import {test, vi, beforeAll as before, afterAll as after} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
let directory, createResourceDownloader, resourcePath;
before(async () => {
  directory = await mkdtemp(resolve(import.meta.dirname, '../../.cache/resource-download-test-'));
  const file = resolve(directory, 'download.mjs');
  await build({entryPoints: [resolve(import.meta.dirname, '../../src/launcher/resource-download.mts')], outfile: file,
    bundle: true, platform: 'node', format: 'esm', logLevel: 'silent'});
  ({createResourceDownloader,resourcePath} = await import(pathToFileURL(file)));
});
after(async () => {await rm(directory, {recursive: true, force: true});});
const source = new URL('https://play.example/games/th07/th07.data?v=abc');
test('resource paths use the established content directories',()=>{
  assert.equal(resourcePath(new URL('https://play.example/games/th075/language/lang_en.zip')),true);
  assert.equal(resourcePath(new URL('https://play.example/language/th075/en.zip')),true);
  assert.equal(resourcePath(new URL('https://play.example/language-updates/th075/en.zip')),false);
});
const nodes = ['https://a.example', 'https://b.example'];
const route = (bytes = 4, overrides = {}) => Response.json({schema: 'eagler-touhou/resource-routes/1',
  path: source.pathname, bytes, sha256: 'a'.repeat(64), sources: nodes.map(origin => origin + source.pathname + source.search), ...overrides});
const abortable = (signal, stream) => {
  let owner; const body = new ReadableStream({start(controller) {owner = controller; stream?.(controller);}});
  signal.addEventListener('abort', () => owner.error(signal.reason), {once: true});
  return new Response(body);
};

test('failed node switches automatically, preserves version and Range, then prefers the working node', async () => {
  const requests = [], progress = [];
  const download = createResourceDownloader({fetchImpl: async (input, init) => {
    const url = new URL(input); requests.push([url.href, init]);
    if (url.pathname === '/_eagler/resource-routes') return route();
    if (url.origin === nodes[0]) return new Response('unavailable', {status: 503});
    return new Response('game');
  }});
  for (let i = 0; i < 2; i++) assert.equal(await (await download(source, {headers: {Range: 'bytes=0-3', Authorization: 'local-only'}},
    (loaded, total, url) => progress.push({loaded, total, url}))).text(), 'game');
  assert.deepEqual(requests.filter(([url]) => !url.includes('/_eagler/resource-routes')).map(([url]) => new URL(url).origin), [nodes[0], nodes[1], nodes[1]]);
  for (const [url, init] of requests.filter(([url]) => !url.includes('/_eagler/resource-routes'))) {
    assert.equal(new URL(url).search, '?v=abc'); assert.equal(init.headers.get('Range'), 'bytes=0-3');
    assert.equal(init.headers.has('Authorization'), false); assert.equal(init.credentials, 'omit');
  }
  assert.equal(progress.at(-1).loaded, 4);
});


test('user cancellation stops both in-flight candidates', async () => {
  const controller = new AbortController(), visited = [], cancelled = [];
  const download = createResourceDownloader({fetchImpl: async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route();
    visited.push(url.origin); init.signal.addEventListener('abort', () => cancelled.push(url.origin), {once: true});
    queueMicrotask(() => controller.abort()); return abortable(init.signal);
  }});
  await assert.rejects(download(source, {signal: controller.signal}), {name: 'AbortError'});
  assert.deepEqual(visited, nodes); assert.deepEqual(cancelled.sort(), nodes);
});

test('ordinary static hosting probes once and preserves a single source', async () => {
  let probes = 0, downloads = 0;
  const download = createResourceDownloader({fetchImpl: async input => {
    if (new URL(input).pathname === '/_eagler/resource-routes') {probes++; return new Response('game');}
    downloads++; return new Response('game');
  }});
  for (let i = 0; i < 2; i++) assert.equal(await (await download(source)).text(), 'game');
  assert.equal(probes, 1); assert.equal(downloads, 2);
});

test('a missing route stays local without disabling discovery for the next file', async () => {
  const visited = [];
  const download = createResourceDownloader({fetchImpl: async input => {
    const url = new URL(input);
    if (url.pathname === '/_eagler/resource-routes') return url.searchParams.get('path') === source.pathname + source.search
      ? route(4, {primaryCount: 1}) : new Response(null, {status: 404});
    visited.push(url.origin);
    return new Response('game');
  }});
  await download(new URL('/language/th07/zh.zip', source));
  await download(source);
  assert.deepEqual(visited, [source.origin, nodes[0]]);
});

for (const status of [401, 403]) test(`discovery HTTP ${status} stops before mirror or file requests`, async () => {
  const visited = [];
  const download = createResourceDownloader({fetchImpl: async input => {
    visited.push(new URL(input).pathname);
    return new Response(null, {status});
  }});
  await assert.rejects(download(source), {name: 'ResourceDownloadError'});
  assert.deepEqual(visited, ['/_eagler/resource-routes']);
});

for (const bad of [{path: '/different'}, {sources: ['https://a.example/different']},
  {sources: [[nodes[0] + source.pathname + source.search]]},
  ...[-1, 3, 0.5, null, '1'].map(primaryCount => ({primaryCount})),
  {sources: ['https://a.example' + source.pathname]}, {sources: ['https://user:secret@a.example' + source.pathname + source.search]}]) {
  test(`invalid route locations remain on the declared source: ${JSON.stringify(bad)}`, async () => {
    const visited = [];
    const download = createResourceDownloader({fetchImpl: async input => {
      const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(4, bad);
      visited.push(url.href); return new Response('game');
    }});
    assert.equal(await (await download(source)).text(), 'game'); assert.deepEqual(visited, [source.origin + '/site-network.json', source.href]);
  });
}

const payload = new Uint8Array(Array.from({length: 512}, (_, i) => i % 251));
function partial(input, init, data = payload, body) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(init.headers.get('Range') || '');
  const from = range ? Number(range[1]) : 0, to = range?.[2] ? Number(range[2]) : data.length - 1;
  const bytes = data.slice(from, to + 1);
  return new Response(body?.(bytes) ?? bytes, {status: range ? 206 : 200, headers: {
    'Content-Length': String(bytes.length), ...(range ? {'Content-Range': 'bytes ' + from + '-' + to + '/' + data.length} : {}),
  }});
}
function paced(bytes, size, interval, {stall = false, onCancel = () => {}} = {}) {
  let tick, offset = 0, closed = false;
  return new ReadableStream({
    start(controller) {
      const send = () => {
        if (closed) return;
        if (offset === bytes.length) {if (!stall) {closed = true; clearInterval(tick); controller.close();} return;}
        controller.enqueue(bytes.slice(offset, offset + size)); offset += size;
      };
      tick = setInterval(send, interval); send();
    },
    cancel() {closed = true; clearInterval(tick); onCancel();},
  });
}
const downloadOptions = {idleMs: 80, hedgeDelayMs: 10, probeBytes: 16, slowWindowMs: 30, minimumRate: 100 * 1024};

function tiered(t, serve, {origins = nodes, primaryCount = 1, data = payload} = {}) {
  vi.useFakeTimers();
  t.onTestFinished(() => vi.useRealTimers());
  const requests = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/_eagler/resource-routes') {
      const path = url.searchParams.get('path');
      return route(data.length, {path: new URL(path, source).pathname, primaryCount, sources: origins.map(origin => origin + path)});
    }
    requests.push([url.origin, init.headers.get('Range')]);
    return serve(url, init);
  };
  const download = (url = source, init, progress) => createResourceDownloader({fetchImpl})(url, init, progress);
  return {download, requests};
}
const language = new URL('/language/th07/zh.zip', source);
const standby = 'https://c.example';

test('cold and warm downloads wait for primary data even when duplicate URLs precede the standby', async t => {
  const {download, requests} = tiered(t, async (url, init) => {
    await new Promise(resolve => setTimeout(resolve, 999));
    return partial(url, init);
  }, {origins: [nodes[0], ...nodes], primaryCount: 2});
  for (const url of [source, language]) {
    const result = download(url);
    await vi.advanceTimersByTimeAsync(999);
    assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), payload);
  }
  assert.deepEqual(requests, [[nodes[0], null], [nodes[0], null]]);
});

test('equal primaries still race without contacting their standby', async t => {
  const {download, requests} = tiered(t, (url, init) => url.origin === nodes[0] ? new Promise(() => {}) : partial(url, init),
    {origins: [...nodes, standby], primaryCount: 2});
  assert.deepEqual(new Uint8Array(await (await download()).arrayBuffer()), payload);
  assert.deepEqual(requests, nodes.map(origin => [origin, 'bytes=0-511']));
});

test('one primary 404 leaves a healthy peer to finish without contacting the standby', async t => {
  const {download, requests} = tiered(t, async (url, init) => {
    if (url.origin === nodes[0]) return new Response(null, {status: 404});
    if (url.origin === nodes[1]) await new Promise(resolve => setTimeout(resolve, 999));
    return partial(url, init);
  }, {origins: [...nodes, standby], primaryCount: 2});
  const result = download();
  await vi.advanceTimersByTimeAsync(999);
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), payload);
  assert.deepEqual(requests.map(([origin]) => origin), nodes);
});

test('a surviving hung primary gets one second from the initial race, even if the first standby fails', async t => {
  const last = 'https://d.example';
  const {download, requests} = tiered(t, async (url, init) => {
    if (url.origin === nodes[1]) return new Promise(() => {});
    if (url.origin === last) return partial(url, init);
    if (url.origin === nodes[0]) await new Promise(resolve => setTimeout(resolve, 600));
    return new Response(null, {status: 503});
  }, {origins: [...nodes, standby, last], primaryCount: 2});
  const result = download();
  await vi.advanceTimersByTimeAsync(999);
  assert.deepEqual(requests.map(([origin]) => origin), nodes);
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(requests.map(([origin]) => origin), [...nodes, standby, last]);
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), payload);
});

test('when both primaries fail the standby starts immediately with a full request', async t => {
  const {download, requests} = tiered(t, (url, init) => url.origin === standby
    ? partial(url, init) : new Response(null, {status: 503}), {origins: [...nodes, standby], primaryCount: 2});
  assert.deepEqual(new Uint8Array(await (await download()).arrayBuffer()), payload);
  assert.deepEqual(requests, [...nodes.map(origin => [origin, 'bytes=0-511']), [standby, null]]);
});

test('a route with zero primaries can use successive standbys', async t => {
  const {download, requests} = tiered(t, (url, init) =>
    url.origin === nodes[0] ? new Response(null, {status: 503}) : partial(url, init), {primaryCount: 0});
  assert.deepEqual(new Uint8Array(await (await download()).arrayBuffer()), payload);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], null]]);
});

test('a primary file 404 fails over immediately and does not affect the next file', async t => {
  const {download, requests} = tiered(t, (url, init) => url.origin === nodes[0] && url.pathname === source.pathname
    ? new Response(null, {status: 404}) : partial(url, init));
  assert.deepEqual(new Uint8Array(await (await download()).arrayBuffer()), payload);
  await download(language);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], null], [nodes[0], null]]);
});

for (const failure of ['503', 'connection']) test(`a primary ${failure} cools for 60 seconds without moving an active file`, async t => {
  const {download, requests} = tiered(t, (url, init) => {
    if (url.origin === nodes[0] && url.pathname === source.pathname) {
      if (failure === 'connection') throw new TypeError('Disconnected');
      return new Response(null, {status: 503});
    }
    if (url.pathname === language.pathname) return partial(url, init, payload, bytes => paced(bytes, 256, 250));
    return partial(url, init);
  });
  await download();
  await vi.advanceTimersByTimeAsync(59_999);
  const ongoing = download(language);
  await vi.advanceTimersByTimeAsync(1);
  await download(new URL('/shared/sound.zip', source));
  await vi.advanceTimersByTimeAsync(500);
  assert.deepEqual(new Uint8Array(await (await ongoing).arrayBuffer()), payload);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], null], [nodes[1], null], [nodes[0], null]]);
});

test('headers alone trigger a hedge at one second and the primary can still win', async t => {
  let primary, backup;
  const {download, requests} = tiered(t, (url, init) => {
    if (url.origin === nodes[0]) return abortable(init.signal, controller => {primary = controller;});
    backup = init.signal;
    return new Promise(() => {});
  });
  const result = download();
  await vi.advanceTimersByTimeAsync(999);
  assert.deepEqual(requests, [[nodes[0], null]]);
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], 'bytes=0-511']]);
  primary.enqueue(payload); primary.close();
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), payload);
  assert.equal(backup.aborted, true);
});

test('cancellation during the first second never starts the standby', async t => {
  const controller = new AbortController();
  const {download, requests} = tiered(t, (url, init) => abortable(init.signal));
  const result = download(source, {signal: controller.signal});
  await vi.advanceTimersByTimeAsync(999);
  controller.abort();
  await assert.rejects(result, {name: 'AbortError'});
  await vi.advanceTimersByTimeAsync(4_000);
  assert.deepEqual(requests, [[nodes[0], null]]);
});

test('no progress waits four idle seconds before resuming instead of starting a speed probe', async t => {
  const data = new Uint8Array(128 * 1024).fill(33);
  const {download, requests} = tiered(t, (url, init) => url.origin === nodes[0]
    ? abortable(init.signal, controller => controller.enqueue(data.slice(0, 32))) : partial(url, init, data), {data});
  const result = download();
  await vi.advanceTimersByTimeAsync(3_999);
  assert.deepEqual(requests, [[nodes[0], null]]);
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), data);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], 'bytes=32-']]);
});

const KiB = 1024;
const largePayload = Uint8Array.from({length: 192 * KiB}, (_, i) => i % 251);
const slowPrimary = (url, init) => partial(url, init, largePayload, bytes => paced(bytes, 8 * KiB, 450));

test('a faster 64 KiB sample overlaps the still-running primary and continues after the sample', async t => {
  const progress = [];
  const {download, requests} = tiered(t, async (url, init) => {
    if (url.origin === nodes[0]) return slowPrimary(url, init);
    await new Promise(resolve => setTimeout(resolve, 200));
    return partial(url, init, largePayload);
  }, {data: largePayload});
  const result = download(source, {}, (loaded, total, url) => progress.push([loaded, new URL(url).origin]));
  await vi.advanceTimersByTimeAsync(2_999);
  assert.deepEqual(requests, [[nodes[0], null]]);
  await vi.advanceTimersByTimeAsync(1);
  assert.deepEqual(requests[1], [nodes[1], `bytes=${56 * KiB}-${120 * KiB - 1}`]);
  await vi.advanceTimersByTimeAsync(150);
  assert.deepEqual(progress.at(-1), [64 * KiB, nodes[0]]);
  await vi.advanceTimersByTimeAsync(250);
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), largePayload);
  assert.deepEqual(requests.slice(2), [[nodes[1], `bytes=${120 * KiB}-`]]);
});

test('a 1 second sample exactly 25% faster keeps the primary', async t => {
  let sample;
  const {download, requests} = tiered(t, (url, init) => {
    if (url.origin === nodes[0]) return slowPrimary(url, init);
    sample = init.signal;
    return partial(url, init, largePayload, bytes => new ReadableStream({start(controller) {
      controller.enqueue(bytes.slice(0, 20 * KiB));
    }}));
  }, {data: largePayload});
  const result = download();
  await vi.advanceTimersByTimeAsync(3_999);
  assert.equal(sample.aborted, false);
  await vi.advanceTimersByTimeAsync(1);
  assert.equal(sample.aborted, true);
  await vi.advanceTimersByTimeAsync(7_000);
  assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), largePayload);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], `bytes=${56 * KiB}-${120 * KiB - 1}`]]);
});

for (const status of [404, 503]) test(`a probe HTTP ${status} keeps the primary and only a service outage cools the standby`, async t => {
  const {download, requests} = tiered(t, (url, init) => url.origin === nodes[0]
    ? slowPrimary(url, init) : new Response(null, {status}), {data: largePayload});
  for (const url of [source, language]) {
    const result = download(url);
    await vi.advanceTimersByTimeAsync(11_000);
    assert.deepEqual(new Uint8Array(await (await result).arrayBuffer()), largePayload);
  }
  assert.deepEqual(requests.map(([origin]) => origin), status === 404 ? [...nodes, ...nodes] : [...nodes, nodes[0]]);
});

test('a broken transfer resumes from the last byte when there is only one download node', async () => {
  const ranges = [];
  const download = createResourceDownloader({...downloadOptions, fetchImpl: async (input, init) => {
    if (new URL(input).pathname === '/_eagler/resource-routes') {
      return route(payload.length, {sources: [nodes[0] + source.pathname + source.search]});
    }
    const range = init.headers.get('Range');
    ranges.push(range);
    if (range) return partial(input, init);
    let started = false;
    return partial(input, init, payload, bytes => new ReadableStream({pull(controller) {
      if (started) controller.error(new TypeError('Connection interrupted'));
      else {
        started = true;
        controller.enqueue(bytes.slice(0, 64));
      }
    }}));
  }});
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.deepEqual(ranges, [null, 'bytes=64-']);
});

test('cold selection cancels an unresponsive node and reuses every byte of the winning Range', async () => {
  const requests = []; let cancelled = false;
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    requests.push([url.origin, init.headers.get('Range')]);
    if (url.origin === nodes[0]) {
      init.signal.addEventListener('abort', () => {cancelled = true;}, {once: true});
      return new Promise(() => {}); // Deliberately ignores AbortSignal.
    }
    return partial(input, init);
  };
  const actual = await (await createResourceDownloader({...downloadOptions, fetchImpl})(source)).arrayBuffer();
  assert.deepEqual(new Uint8Array(actual), payload); assert.equal(cancelled, true);
  assert.deepEqual(requests, [[nodes[0], 'bytes=0-15'], [nodes[1], 'bytes=0-15'], [nodes[1], 'bytes=16-']]);
  requests.length = 0;
  // A new factory, as used for a later language package, shares the session policy.
  await createResourceDownloader({...downloadOptions, fetchImpl})(source);
  assert.deepEqual(requests, [[nodes[1], null]]);
});

test('a stalled warmed node resumes on the backup from the last received byte', async () => {
  const requests = [], progress = []; let stall = false, cancelled = false;
  const fetchImpl = async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    requests.push([url.origin, init.headers.get('Range')]);
    if (url.origin === nodes[0] && stall) return partial(input, init, payload,
      bytes => paced(bytes.slice(0, 8), 8, 5, {stall: true, onCancel: () => {cancelled = true;}}));
    if (url.origin === nodes[1] && !stall) return new Promise(() => {});
    return partial(input, init);
  };
  const download = createResourceDownloader({...downloadOptions, slowWindowMs: 0, fetchImpl});
  await download(source); stall = true; requests.length = 0;
  const actual = await (await download(source, {}, loaded => progress.push(loaded))).arrayBuffer();
  assert.deepEqual(new Uint8Array(actual), payload); assert.equal(cancelled, true);
  assert.deepEqual(requests, [[nodes[0], null], [nodes[1], 'bytes=8-']]);
  assert.ok(progress.every((value, i) => i === 0 || value >= progress[i - 1]));
});

test('an ignored continuation Range restarts cleanly instead of appending a full file to its prefix', async () => {
  let warm = true; const requested = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    if (url.origin === nodes[1]) {
      if (warm) return new Promise(() => {});
      requested.push(init.headers.get('Range')); return new Response(payload);
    }
    return partial(input, init, payload, warm ? undefined : bytes => paced(bytes.slice(0, 8), 8, 5, {stall: true}));
  };
  const download = createResourceDownloader({...downloadOptions, slowWindowMs: 0, fetchImpl});
  await download(source); warm = false;
  const response = await download(source);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), payload);
  assert.deepEqual(requested, ['bytes=8-']); assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Length'), String(payload.length)); assert.equal(response.headers.has('Content-Range'), false);
});

test('rolling low speed checks detect a later slowdown and switch only after a faster backup probe', async () => {
  let warm = true; const requests = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    requests.push([url.origin, init.headers.get('Range')]);
    if (url.origin === nodes[1] && warm) return new Promise(() => {});
    return partial(input, init, payload, url.origin === nodes[0] && !warm ? bytes => {
      let slow = false, tick, offset = 0;
      return new ReadableStream({start(controller) {
        controller.enqueue(bytes.slice(0, 128)); offset = 128;
        tick = setInterval(() => {if (offset >= bytes.length) {clearInterval(tick); controller.close(); return;}
          const end = Math.min(offset + (slow ? 2 : 64), bytes.length); controller.enqueue(bytes.slice(offset, end)); offset = end; slow = true;
        }, 15);
      }, cancel() {clearInterval(tick);}});
    } : undefined);
  };
  const download = createResourceDownloader({...downloadOptions, minimumRate: 1_000, fetchImpl});
  await download(source); warm = false; requests.length = 0;
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.ok(requests.filter(([node]) => node === nodes[1]).length >= 2, 'probe followed by continuation');
  const backupRanges = requests.filter(([node]) => node === nodes[1]).map(([, range]) => range);
  assert.match(backupRanges[0], /^bytes=\d+-\d+$/); assert.match(backupRanges.at(-1), /^bytes=\d+-$/);
});

test('a slower backup does not interrupt a progressing download below 100 KiB/s', async () => {
  let warm = true, primaryCancelled = 0, backupRequests = 0;
  const fetchImpl = async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    if (url.origin === nodes[1]) {
      if (warm) return new Promise(() => {});
      backupRequests++;
      return partial(input, init, payload, bytes => paced(bytes, 2, 15));
    }
    return partial(input, init, payload, warm ? undefined : bytes => paced(bytes, 8, 5, {onCancel: () => {primaryCancelled++;}}));
  };
  const download = createResourceDownloader({...downloadOptions, idleMs: 200, fetchImpl});
  await download(source); warm = false;
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.equal(backupRequests, 1); assert.equal(primaryCancelled, 0);
});

test('all unresponsive nodes and a stuck route body have bounded deadlines', async () => {
  const began = performance.now();
  await assert.rejects(createResourceDownloader({...downloadOptions, idleMs: 25, fetchImpl: async input => {
    if (new URL(input).pathname === '/_eagler/resource-routes') return route(payload.length);
    return new Promise(() => {});
  }})(source), error => error.name === 'ResourceDownloadError' && error.cause?.name === 'TimeoutError');
  assert.ok(performance.now() - began < 500);
  const direct = [];
  const download = createResourceDownloader({...downloadOptions, routeTimeoutMs: 25, fetchImpl: async input => {
    if (new URL(input).pathname === '/_eagler/resource-routes') return new Response(new ReadableStream(), {headers: {'Content-Type': 'application/json'}});
    direct.push(String(input)); return new Response(payload);
  }});
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.deepEqual(direct, [source.origin + '/site-network.json', source.href]);
});

test('an explicit partial response is checked against its own range length', async () => {
  const download = createResourceDownloader({...downloadOptions, fetchImpl: async (input, init) =>
    new URL(input).pathname === '/_eagler/resource-routes' ? route(payload.length) : partial(input, init)});
  const response = await download(source, {headers: {Range: 'bytes=4-7'}});
  assert.equal(response.status, 206); assert.deepEqual(new Uint8Array(await response.arrayBuffer()), payload.slice(4, 8));
});

test('mismatched Content-Range is rejected before bytes enter the prefix', async () => {
  const download = createResourceDownloader({...downloadOptions, fetchImpl: async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    if (url.origin === nodes[0]) return new Response(payload.slice(1, 17), {status: 206, headers: {'Content-Range': 'bytes 1-16/512'}});
    return partial(input, init);
  }});
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
});

test('a truncated continuation preserves its valid prefix and resumes on another node', async () => {
  const requests = [];
  const download = createResourceDownloader({...downloadOptions, fetchImpl: async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    const range = init.headers.get('Range'); requests.push([url.origin, range]);
    if (url.origin === nodes[0] && range === 'bytes=16-') return partial(input, init, payload,
      bytes => new ReadableStream({start(controller) {controller.enqueue(bytes.slice(0, 8)); controller.close();}}));
    if (url.origin === nodes[1] && range === 'bytes=0-15') return new Promise(() => {});
    return partial(input, init);
  }});
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.ok(requests.some(([node, range]) => node === nodes[1] && range === 'bytes=24-'));
});

test('failed nodes cool down across files, then return as a last resort', async () => {
  let unavailable = nodes[0]; const visits = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/_eagler/resource-routes') return route(payload.length, {path: new URL(url.searchParams.get('path'), source).pathname,
      sources: nodes.map(origin => origin + url.searchParams.get('path'))});
    visits.push(url.origin);
    return url.origin === unavailable ? new Response('', {status: 503}) : partial(input, init);
  };
  const create = () => createResourceDownloader({...downloadOptions, fetchImpl});
  await create()(source); visits.length = 0;
  await create()(new URL('/language/th07/zh.zip', source)); assert.deepEqual(visits, [nodes[1]]);
  visits.length = 0; unavailable = nodes[1];
  assert.deepEqual(new Uint8Array(await (await create()(source)).arrayBuffer()), payload);
  assert.deepEqual(visits, [nodes[1], nodes[0]]);
});

test('a cold slow sample starts progress within its sampling window', async () => {
  let firstByte = 0; const began = performance.now();
  const download = createResourceDownloader({...downloadOptions, probeBytes: 256, probeWindowMs: 15, slowWindowMs: 0,
    fetchImpl: async (input, init) => {
      const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
      if (url.origin === nodes[1]) return new Promise(() => {});
      return partial(input, init, payload, bytes => paced(bytes, 16, 5));
    }});
  assert.deepEqual(new Uint8Array(await (await download(source, {}, loaded => {if (loaded && !firstByte) firstByte = performance.now() - began;})).arrayBuffer()), payload);
  assert.ok(firstByte < 100);
});

test('an unresponsive speed probe cools down across later downloads', async () => {
  let warm = true, probes = 0;
  const fetchImpl = async (input, init) => {
    const url = new URL(input); if (url.pathname === '/_eagler/resource-routes') return route(payload.length);
    if (url.origin === nodes[1]) {if (!warm) probes++; return new Promise(() => {});}
    return partial(input, init, payload, warm ? undefined : bytes => paced(bytes, 16, 5));
  };
  const options = {...downloadOptions, probeWindowMs: 20, fetchImpl};
  await createResourceDownloader(options)(source); warm = false;
  for (let i = 0; i < 2; i++) assert.deepEqual(new Uint8Array(await (await createResourceDownloader(options)(source)).arrayBuffer()), payload);
  assert.equal(probes, 1);
});

test('two timed-out nodes progress to a third node with no more than two active requests', async () => {
  const third = 'https://c.example'; let concurrent = 0, maximum = 0;
  const download = createResourceDownloader({...downloadOptions, idleMs: 25, fetchImpl: async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/_eagler/resource-routes') return route(payload.length, {sources: [...nodes, third].map(origin => origin + source.pathname + source.search)});
    concurrent++; maximum = Math.max(maximum, concurrent);
    init.signal.addEventListener('abort', () => {concurrent--;}, {once: true});
    return url.origin === third ? partial(input, init) : new Promise(() => {});
  }});
  assert.deepEqual(new Uint8Array(await (await download(source)).arrayBuffer()), payload);
  assert.equal(maximum, 2); assert.equal(concurrent, 0);
});


test('a stalled route lookup can download from the second node in a mirror’s verified list', async () => {
  const mirror = 'https://mirror.example';
  const requests = [];
  const download = createResourceDownloader({routeTimeoutMs: 15, fetchImpl: async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/site-network.json') return Response.json({schema: 'eagler-touhou/site-network/1', mirrors: [mirror + '/']});
    if (url.origin === source.origin) {
      assert.equal(url.pathname, '/_eagler/resource-routes');
      return new Promise(() => {});
    }
    if (url.origin === mirror) {
      assert.equal(init.credentials, 'omit');
      assert.equal(url.searchParams.get('path'), source.pathname + source.search);
      return route();
    }
    requests.push(url.origin);
    return url.origin === nodes[0] ? new Response(null, {status: 503}) : new Response('game');
  }});
  const response = await download(source, {headers: {Range: 'bytes=0-3'}});
  assert.equal(await response.text(), 'game');
  assert.deepEqual(requests, nodes);
});

test('discovery timeout queries the deployment mirror and preserves both node failures', async () => {
  const mirror = 'https://mirror.example';
  const download = createResourceDownloader({routeTimeoutMs: 15, fetchImpl: async (input, init) => {
    const url = new URL(input);
    if (url.pathname === '/site-network.json') return Response.json({schema: 'eagler-touhou/site-network/1', mirrors: [mirror + '/']});
    if (url.origin === source.origin) return new Promise(() => {});
    if (url.origin === mirror) {
      assert.equal(init.credentials, 'omit');
      assert.equal(url.searchParams.get('path'), source.pathname + source.search);
      return route();
    }
    return new Response(null, {status: url.origin === nodes[0] ? 503 : 504});
  }});
  await assert.rejects(download(source), error => {
    assert.equal(error.name, 'ResourceDownloadError');
    assert.deepEqual(error.attempts.map(({host, reason}) => [host, reason]).sort(),
      [['a.example','HTTP 503'],['b.example','HTTP 504'],['play.example','timeout']]);
    return true;
  });
});
