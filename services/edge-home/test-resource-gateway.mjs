import assert from 'node:assert/strict';
import test from 'node:test';
import { serveResources } from './resource-gateway.mjs';

const path = '/runtime/th06/generation/th06.js';
const catalog = { [path]: { bytes: 3, sha256: 'a'.repeat(64), key: 'sha256/test', contentType: 'application/javascript' } };

test('缓存命中采用当前清单的响应类型而不读取存储', async () => {
  const cache = { match: async () => new Response('abc', { headers: { 'Content-Type': 'application/octet-stream' } }) };
  const env = { RESOURCE_ENABLED: 'true', RESOURCE_LIMIT_MODE: 'workers-free', RESOURCES: {
    get: async () => { throw new Error('缓存命中不应读取存储'); },
  } };
  const response = await serveResources(new Request('https://touhou.vip' + path), env, {}, cache, catalog);
  assert.equal(response.headers.get('Content-Type'), 'application/javascript');
  assert.equal(response.headers.get('X-Eagler-Resource-Cache'), 'HIT');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(await response.text(), 'abc');
});

test('range errors and missing objects expose their real status across origins', async () => {
  const env = {RESOURCE_ENABLED: 'true', RESOURCE_LIMIT_MODE: 'workers-free', RESOURCES: {get: async () => null}};
  const cache = {match: async () => undefined};
  for (const [url, headers, status] of [
    ['https://ritosa.cyou' + path, {Range: 'bytes=3-'}, 416],
    ['https://ritosa.cyou/missing', {}, 404],
    ['https://ritosa.cyou' + path, {}, 503],
  ]) {
    const response = await serveResources(new Request(url, {headers}), env, {}, cache, catalog);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
    if (status === 416) assert.equal(response.headers.get('Content-Range'), 'bytes */3');
  }
});

test('storage exceptions and missing HEAD objects return readable failures, while cache outages use storage', async () => {
  let reads = 0;
  const cache = {match: async () => {throw new Error('cache unavailable');}};
  const env = {RESOURCE_ENABLED: 'true', RESOURCE_LIMIT_MODE: 'workers-free', RESOURCES: {
    get: async () => {reads++; throw new Error('storage credentials must not leak');},
  }};
  for (const method of ['GET', 'HEAD']) {
    const response = await serveResources(new Request('https://ritosa.cyou' + path, {method}), env, {}, cache, catalog);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(await response.text(), method === 'HEAD' ? '' : 'Unavailable');
  }
  env.RESOURCES.get = async () => {reads++; return null;};
  assert.equal((await serveResources(new Request('https://ritosa.cyou' + path, {method: 'HEAD'}), env, {}, cache, catalog)).status, 503);
  env.RESOURCES.get = async () => {reads++; return {size: 3, body: new Response('abc').body};};
  const response = await serveResources(new Request('https://ritosa.cyou' + path), env, {waitUntil() {}}, {...cache, put: async () => {}}, catalog);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'abc');
  assert.equal(reads, 4);
});

test('正式资源入口使用固定清单和原生流，查询参数不产生新缓存键', async () => {
  const keys = [];
  const stored = [];
  const tasks = [];
  let reads = 0;
  const cache = {
    match: async request => { keys.push(request.url); return undefined; },
    put: async (_request, response) => stored.push(await response.text()),
  };
  const env = { RESOURCE_ENABLED: 'true', RESOURCE_LIMIT_MODE: 'workers-free', RESOURCES: {
    get: async () => { reads++; return { size: 3, body: new Response('abc').body }; },
  } };
  const ctx = { waitUntil: promise => tasks.push(promise) };
  for (const query of ['?hosted=1&managedData=1', '?v=old&random=123']) {
    const response = await serveResources(new Request('https://touhou.vip' + path + query), env, ctx, cache, catalog);
    assert.equal(response.headers.get('Content-Type'), 'application/javascript');
    assert.equal(await response.text(), 'abc');
  }
  await Promise.all(tasks);
  assert.equal(reads, 2);
  assert.equal(keys[0], keys[1]);
  assert.deepEqual(stored, ['abc', 'abc']);
  assert.equal((await serveResources(new Request('https://touhou.vip/runtime/missing'), env, ctx, cache, catalog)).status, 404);
  env.RESOURCE_LIMIT_MODE = 'paid';
  assert.equal((await serveResources(new Request('https://touhou.vip' + path), env, ctx, cache, catalog)).status, 503);
  assert.equal(reads, 2);
});
