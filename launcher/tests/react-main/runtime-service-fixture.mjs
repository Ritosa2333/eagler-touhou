import assert from 'node:assert/strict';
export const origin = 'https://launcher.invalid', baseUrl = `${origin}/deploy/`;
export const flush = async () => {for (let i = 0; i < 30; i++) await Promise.resolve();};
function deterministicTimers() {
  let now = 0, serial = 0; const pending = new Map();
  const add = (callback, ms, interval = false) => {const id = ++serial; pending.set(id, {callback, at: now + ms, ms, interval}); return id;};
  return {pending, setTimeout: (fn, ms) => add(fn, ms), clearTimeout: id => pending.delete(id),
    setInterval: (fn, ms) => add(fn, ms, true), clearInterval: id => pending.delete(id),
    advance(ms) {const target = now + ms; while (true) {
      const next = [...pending.entries()].filter(([,item]) => item.at <= target).sort((a,b) => a[1].at - b[1].at)[0];
      if (!next) break; const [id,item] = next; now = item.at; pending.delete(id);
      if (item.interval) pending.set(id, {...item, at: now + item.ms}); item.callback();
    } now = target;},
  };
}
export function managedPlan(game = 'th10', options = {}) {
  return {game, runtimeVariant: 'normal', entry: `runtime/${game}/${game}.html`, publishedRuntime: true,
    generation: {id: `installed-${game}`, game, descriptor: {schema: 'eagler-touhou/package/1', game, revision: 'package-r1',
      runtimeRequirement: {protocol: 'eagler-touhou/1', target: game, dataFile: 'data'},
      files: {data: {source: `${game}.data`, target: `/${game}.data`, revision: 'data-r1', bytes: 3}},
      base: {files: ['data']}, components: {}}, files: {data: {objectId: `obj-${game}-data`, revision: 'data-r1'}}},
    configure: {music: 'none', options}};
}
export function runtimeFixture(owners, {onFrameRetired, onUpdateReady, onNetworkChange, worker, serviceOptions, ...overrides} = {}) {
  const messageListeners = new Set(), loadListeners = new Set(), eventContexts = [], outbound = [], navigations = [], retained = [], released = [], codeCalls = [], dataReads = [];
  const timers = deterministicTimers();
  const host = {location: {origin, href: `${baseUrl}?game=th06`},
    addEventListener(type, listener) {assert.equal(type, 'message'); messageListeners.add(listener);},
    removeEventListener(_type, listener) {messageListeners.delete(listener);}};
  const runtime = {document: {}, location: {href: 'about:blank', replace(href) {navigations.push(href); runtime.location.href = href; runtime.document = {};}},
    postMessage(data, target) {assert.equal(target, origin); outbound.push(data);},
    addEventListener() {}, removeEventListener() {}};
  const frame = {contentWindow: runtime, isConnected: true,
    addEventListener(type, listener) {assert.equal(type, 'load'); loadListeners.add(listener);}, removeEventListener(_type, listener) {loadListeners.delete(listener);}};
  const service = owners.createRuntimeService({translate: key => key, frame, hostWindow: host, baseUrl, timers,
    onFrameRetired, onUpdateReady, onNetworkChange, worker,
    fetchImpl: async () => {throw new Error('Unexpected network in deterministic service fixture');},
    onEvent: (message, context) => eventContexts.push({message, context, snapshot: service.getSnapshot()}),
    dependencies: {
      async prepareCode(entry, options) {codeCalls.push({entry, options}); return {url: `${baseUrl}__runtime/test-generation/entry.html`, generation: 'code-r1'};},
      async readData(generation) {dataReads.push(generation); return owners.readManagedRuntimeData(generation, {readObject: async id => {
        assert.equal(id, generation.files.data.objectId); return {data: new Uint8Array([1,2,3]).buffer};
      }});},
      async readResource() {throw new Error('Unexpected resource in lifecycle fixture');},
      async retainGeneration(game, generation, options) {retained.push({game, generation, options});},
      async releaseGeneration(id) {released.push(id);}, ...overrides,
    }, ...serviceOptions});
  const emit = (data, envelope = {}) => {for (const listener of messageListeners) listener({origin, source: runtime, data, ...envelope});};
  const event = (type, extra = {}, envelope = {}) => emit({protocol: 'eagler-touhou/1', game: service.getSnapshot().game,
    epoch: service.getSnapshot().epoch, event: type, ...extra}, envelope);
  const ack = (command, extra = {}) => {const message = [...outbound].reverse().find(item => item.command === command && item.request); assert.ok(message, `actual ${command} request exists`);
    emit({protocol: message.protocol, game: message.game, epoch: message.epoch, request: message.request, ok: true, ...extra}); return message;};
  async function prepare(plan, capabilities = {}) {
    const pending = service.prepare(plan); await flush(); assert.equal(service.getSnapshot().phase, 'loading');
    event('ready', capabilities); await flush(); assert.equal(service.getSnapshot().phase, 'configuring'); ack('configure'); await pending;
    assert.equal(service.getSnapshot().phase, 'prepared');
  }
  const result = {service, host, frame, runtime, timers, eventContexts, outbound, navigations, retained, released, codeCalls, dataReads, emit, event, ack, prepare, loadListeners};
  return result;
}
