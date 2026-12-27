// Browser-facing Request semantics, independent of the server runtime's defaults.
import {Request} from 'undici/index.js';
import {test} from 'vitest';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash, webcrypto } from "node:crypto";
import vm from "node:vm";

const source = await readFile(new URL("../src/app-shell-sw.js", import.meta.url), "utf8");
const sha = text => createHash("sha256").update(text).digest("hex");
class MemoryCache {
  entries = new Map();
  key(input) { return typeof input === "string" ? input : input.url; }
  async put(input, response) { this.entries.set(this.key(input), response.clone()); }
  async match(input) { return this.entries.get(this.key(input))?.clone(); }
  async keys() { return [...this.entries.keys()].map(url => new Request(url)); }
}
function harness({ stores = new Map(), scope = "https://example.test/", build = "test", files = {}, deferredPaths = [], fetchImpl,
  clientIds = ["client-1"], clock = Date } = {}) {
  const listeners = new Map();
  const requests = [];
  let skipped = 0, claimed = 0;
  const caches = {
    async keys() { return [...stores.keys()]; },
    async open(name) { if (!stores.has(name)) stores.set(name, new MemoryCache()); return stores.get(name); },
    async delete(name) { return stores.delete(name); },
  };
  const self = {
    __WB_MANIFEST: Object.entries(files).map(([url, body]) => ({ url, revision: sha(body) })),
    registration: { scope },
    addEventListener(type, callback) { listeners.set(type, callback); },
    async skipWaiting() { skipped++; }, clients: {
      async claim() { claimed++; },
      async matchAll() { return clientIds.map(id => ({ id, url: new URL(id, scope).href })); },
    },
  };
  vm.runInNewContext(source.replaceAll("__APP_SHELL_BUILD_ID__", build)
    .replace("__APP_SHELL_DEFERRED_PATHS__", JSON.stringify(deferredPaths)), {
    self, caches, URL, Request, Response, Headers, Date: clock, Promise, console,
    crypto: webcrypto, AbortController, setTimeout, clearTimeout, Uint8Array,
    fetch: async request => {
      requests.push(request.url);
      if (fetchImpl) return fetchImpl(request);
      const path = new URL(request.url).pathname.slice(new URL(scope).pathname.length) || "./";
      return new Response(files[path] ?? "not found", { status: path in files ? 200 : 404 });
    },
  });
  const lifecycle = async type => {
    let task;
    listeners.get(type)({ waitUntil(value) { task = value; } });
    await task;
  };
  const request = async path => {
    let task;
    listeners.get("fetch")({ request: new Request(new URL(path, scope)), respondWith(value) { task = value; } });
    return task ? await task : null;
  };
  const message = async (data, sourceId = "client-1") => {
    let response, task;
    listeners.get("message")({ data, source: { id: sourceId }, ports: [{ postMessage(value) { response = value; } }], waitUntil(value) { task = value; } });
    await task; return JSON.parse(JSON.stringify(response));
  };
  const meta = async () => (await request("__app-shell-update-status__")).json();
  return { stores, caches, requests, lifecycle, request, message, meta, forced: () => ({ skipped, claimed }) };
}

test("an incomplete shell keeps an older matching copy until the current files recover", async () => {
  const scope = "https://example.test/play/", stores = new Map();
  const script = "assets/entry.js", shared = "assets/shared.js", font = "assets/display.woff2";
  let time = 0;
  class Clock extends Date { static now() { return ++time; } }
  const site = { scope, stores, clock: Clock };
  for (const build of ["a", "b"]) {
    const worker = harness({ ...site, build, files: { "./": build, [script]: build, [shared]: build } });
    await worker.lifecycle("install");
    await worker.lifecycle("activate");
    await worker.meta();
  }

  const update = { ...site, build: "c", deferredPaths: [font],
    files: { "./": "c", [script]: "c", [shared]: "a", [font]: "font" } };
  const earlier = new Set(stores.values());
  const next = harness(update);
  await next.lifecycle("install");
  await next.lifecycle("activate");
  const status = { type: "GET_APP_SHELL_STATUS" };
  assert.equal((await next.message(status)).shellReady, true, "an unused font is optional");
  const cache = [...stores.values()].find(item => !earlier.has(item));
  assert.ok(cache);
  for (const path of [script, shared]) assert.ok(cache.entries.delete(new URL(path, scope).href));

  const offline = () => harness({ ...update, fetchImpl: () => { throw new Error("offline"); } });
  const reopened = offline();
  assert.equal(await (await reopened.request("./?game=th09")).text(), "c");
  assert.equal((await reopened.message(status)).shellReady, false);
  assert.equal((await reopened.request("__app-shell-update-status__")).status, 503);
  assert.equal(await (await reopened.request(shared)).text(), "a", "only the oldest cache has matching bytes");
  assert.deepEqual(reopened.requests, []);
  await assert.rejects(reopened.request(script), /offline/, "neither older script matches");
  assert.equal(await (await harness(update).request(script)).text(), "c");
  const repaired = offline();
  assert.equal(await (await repaired.request(script)).text(), "c");
  assert.equal((await repaired.message(status)).shellReady, true);
  assert.ok((await repaired.meta()).appliedAt > 0);
  assert.deepEqual(repaired.requests, []);
});

test("fetching a deferred font cannot replace a lost shell installation", async () => {
  const font = "assets/display.woff2";
  const site = { stores: new Map(), files: { "./": "home", [font]: "font" }, deferredPaths: [font] };
  await harness(site).lifecycle("install");
  site.stores.clear();
  assert.equal(await (await harness(site).request(font)).text(), "font");
  const reopened = harness(site);
  assert.equal((await reopened.message({ type: "GET_APP_SHELL_STATUS" })).shellReady, false);
  assert.equal((await reopened.request("__app-shell-update-status__")).status, 503);
});

test("app shell worker update status", async () => {
const first = harness({ files: { "./": "home" } });
await first.lifecycle("install"); await first.lifecycle("activate");
assert.equal((await first.meta()).updated, false);
assert.equal((await first.meta()).appliedAt, null);
assert.deepEqual(first.forced(), { skipped: 0, claimed: 0 });
assert.equal(await (await first.request("./?game=th06")).text(), "home");
for (const [name,value] of [['Cross-Origin-Opener-Policy','same-origin'],
  ['Cross-Origin-Embedder-Policy','require-corp'],['Cross-Origin-Resource-Policy','same-origin']]) {
  assert.equal((await first.request('./?game=th14')).headers.get(name),value,'repair cached document headers');
}
assert.equal(await first.request("unpublished"), null);
assert.deepEqual(await first.message({ type: "CHECK_APP_SHELL_ACTIVATION" }), { ok: true, soleClient: true });
assert.deepEqual(await first.message({ type: "ACTIVATE_APP_SHELL" }), { ok: true, activating: true });
assert.deepEqual(first.forced(), { skipped: 1, claimed: 0 });

const crowded = harness({ files: { "./": "home" }, clientIds: ["client-1", "client-2"] });
assert.deepEqual(await crowded.message({ type: "CHECK_APP_SHELL_ACTIVATION" }), { ok: true, soleClient: true });
assert.deepEqual(await crowded.message({ type: "ACTIVATE_APP_SHELL" }), { ok: true, activating: true });
assert.deepEqual(crowded.forced(), { skipped: 1, claimed: 0 });
const firefoxBlank = harness({ files: { "./": "home" }, clientIds: ["client-1", "about:blank"] });
assert.deepEqual(await firefoxBlank.message({ type: "CHECK_APP_SHELL_ACTIVATION" }), { ok: true, soleClient: true });

const runtime = "runtime/th06/game.wasm";
const a = harness({ files: { "./": "a", [runtime]: "wasm-a" }, deferredPaths: [runtime], build: "a" });
await a.lifecycle("install");
assert.equal(a.requests.length, 1, "unused Runtimes stay lazy");
assert.equal((await a.message({ type: "CACHE_APP_SHELL_PATHS", paths: [runtime] })).ok, true);
assert.deepEqual((await a.message({ type: "GET_APP_SHELL_STATUS" })).runtimeGroups, ["runtime/th06/"]);
const extra = "runtime/th06/new-helper.js";
const unused = Object.fromEntries(["th07", "th08", "th10"].map(game => [`runtime/${game}/game.wasm`, game]));
const b = harness({ stores: a.stores,
  files: { "./": "b", [runtime]: "wasm-b", [extra]: "helper", ...unused },
  deferredPaths: [runtime, extra, ...Object.keys(unused)], build: "b" });
await b.lifecycle("install");
await b.lifecycle("activate");
assert.deepEqual(b.requests, ["https://example.test/"], "updates do not prewarm even previously used Runtimes or new dependencies");
const applied = await b.meta();
assert.equal(applied.updated, true); assert.ok(applied.appliedAt > 0);
assert.equal((await b.meta()).appliedAt, applied.appliedAt);
assert.equal(applied.install.deferred, 5);
assert.deepEqual(applied.runtimeTrusted, {});
assert.deepEqual((await b.message({ type: "GET_APP_SHELL_STATUS" })).runtimeGroups, []);
const bCache = await b.caches.open("eagler-touhou-app-shell-%2F-b");
for (const path of [runtime, extra, ...Object.keys(unused)]) {
  assert.equal(await bCache.match(`https://example.test/${path}`), undefined, "install does not copy deferred Runtime bytes either");
}
assert.equal((await b.message({ type: "CACHE_APP_SHELL_PATHS", paths: [runtime, extra] })).ok, true);
assert.deepEqual((await b.message({ type: "GET_APP_SHELL_STATUS" })).runtimeGroups, ["runtime/th06/"]);
assert.deepEqual(b.requests, ["https://example.test/", `https://example.test/${runtime}`, `https://example.test/${extra}`],
  "explicit preparation fetches only the selected Runtime");
assert.equal(await (await a.request(runtime)).text(), "wasm-a", "a new preparation leaves the old worker's bytes intact");
assert.equal((await b.message({ type: "CACHE_APP_SHELL_PATHS", paths: ["https://other.test/x"] })).ok, false);
assert.equal((await b.message({ type: "CACHE_APP_SHELL_PATHS", paths: ["missing"] })).ok, false);

const reused = harness({ stores: b.stores, build: "reuse", files: { "./": "b", [runtime]: "wasm-b", [extra]: "helper" }, deferredPaths: [runtime, extra], fetchImpl: () => { throw new Error("must reuse"); } });
await reused.lifecycle("install");
assert.equal(reused.requests.length, 0);
assert.deepEqual((await reused.message({ type: "GET_APP_SHELL_STATUS" })).runtimeGroups, [], "replacements do not copy warm Runtime bytes");

const foreign = harness({ stores: a.stores, scope: "https://example.test/nested/", build: "foreign", files: { "./": "nested" } });
await foreign.lifecycle("install");
await foreign.lifecycle("activate");
assert.equal(await (await b.request(runtime)).text(), "wasm-b", "nested cleanup cannot evict the root scope");
await reused.lifecycle("activate");
assert.equal(await (await foreign.request("./")).text(), "nested", "root cleanup cannot evict a nested scope");

const before = [...a.stores.keys()].sort();
const corrupt = harness({ stores: a.stores, build: "corrupt", files: { "./": "c", "script.js": "good" }, fetchImpl: async () => new Response("HTML fallback") });
await assert.rejects(corrupt.lifecycle("install"), /integrity mismatch/);
assert.deepEqual([...a.stores.keys()].sort(), before, "a failed candidate is removed without touching committed caches");
const interrupted = harness({ stores: a.stores, build: "interrupted", files: { "./": "c", "script.js": "new" }, fetchImpl: async request => {
  if (request.url.endsWith("script.js")) { await new Promise(resolve => setTimeout(resolve, 15)); return new Response("new"); }
  return new Response("failed", { status: 503 });
} });
await assert.rejects(interrupted.lifecycle("install"), /HTTP 503/);
assert.deepEqual([...a.stores.keys()].sort(), before, "all writers drain before failed-cache cleanup");

// A replacement must not download even a never-used Runtime. Its absence or
// server failure is not a Launcher installation failure.
const lazyA = harness({ build: "lazy-a", files: { "./": "a", [runtime]: "a" }, deferredPaths: [runtime] });
await lazyA.lifecycle("install");
const lazyB = harness({ stores: lazyA.stores, build: "lazy-b", files: { "./": "b", [runtime]: "b" }, deferredPaths: [runtime],
  fetchImpl: async request => new Response(request.url.endsWith("game.wasm") ? "unavailable" : "b",
    { status: request.url.endsWith("game.wasm") ? 503 : 200 }) });
await lazyB.lifecycle("install");
await lazyB.lifecycle("activate");
assert.deepEqual(lazyB.requests, ["https://example.test/"]);
assert.deepEqual((await lazyB.message({ type: "GET_APP_SHELL_STATUS" })).runtimeGroups, []);
assert.equal((await lazyB.message({ type: "CACHE_APP_SHELL_PATHS", paths: [runtime] })).ok, false,
  "the unavailable Runtime fails only when explicitly requested, not during the shell update");
assert.equal(await (await lazyB.request("./")).text(), "b");

const legacyStores = new Map();
const legacy = new MemoryCache(); legacyStores.set("eagler-touhou-app-shell-legacy", legacy);
await legacy.put("https://example.test/__app-shell-meta__/legacy", new Response(JSON.stringify({
  createdAt: 1, entries: { "https://example.test/": sha("fresh") },
})));
await legacy.put("https://example.test/", new Response("incorrect but labelled with a revision"));
const migrated = harness({ stores: legacyStores, files: { "./": "fresh" } });
await migrated.lifecycle("install");
assert.equal(migrated.requests.length, 1, "legacy revision labels are not proof of verified bytes");
assert.equal(await (await migrated.request("./")).text(), "fresh");

let entryPolicy = 'china';
let policyFailure;
const policyRequests = [];
const policyBody = () => JSON.stringify({shared: {resourceMode: 'hosted', gameDataImportOnly: entryPolicy === 'japan'}});
const chinaPolicy = policyBody();
const policy = harness({files: {'./': 'home', 'site-manifest.json': chinaPolicy}, fetchImpl: async request => {
  if (!request.url.endsWith('/site-manifest.json')) return new Response('home');
  if (policyFailure === 'offline') throw Error('network unavailable');
  if (policyFailure === 'http') return new Response('unavailable', {status: 503});
  const etag = `"${entryPolicy}"`;
  const unchanged = request.headers.get('If-None-Match') === etag;
  policyRequests.push({etag: request.headers.get('If-None-Match'), status: unchanged ? 304 : 200});
  return new Response(unchanged ? null : policyBody(), {status: unchanged ? 304 : 200, headers: {ETag: etag}});
}});
await policy.lifecycle('install');
assert.equal((await (await policy.request('site-manifest.json')).json()).shared.gameDataImportOnly, false);
assert.equal(policyRequests.at(-1).status, 304, 'unchanged metadata reuses its cached body');
entryPolicy = 'japan';
assert.equal((await (await policy.request('site-manifest.json')).json()).shared.gameDataImportOnly, true,
  'a proxy/entry change must not reuse the former entry policy');
assert.equal(policyRequests.at(-1).etag, '"china"');
assert.equal(policyRequests.at(-1).status, 200);
assert.equal((await (await policy.request('site-manifest.json')).json()).shared.gameDataImportOnly, true);
assert.equal(policyRequests.at(-1).status, 304);
policyFailure = 'offline';
assert.equal((await (await policy.request('site-manifest.json')).json()).shared.gameDataImportOnly, true);
policyFailure = 'http';
assert.equal((await policy.request('site-manifest.json')).status, 503, 'server errors must reach the metadata owner for retry');
assert.equal(await (await (await policy.caches.open('eagler-touhou-app-shell-%2F-test')).match('https://example.test/site-manifest.json')).text(),
  chinaPolicy, 'live metadata must not replace the immutable precache or its hash proof');
console.log("app shell worker update status, integrity, on-demand Runtimes and scope isolation: PASS");
});
