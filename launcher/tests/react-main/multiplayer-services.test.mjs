import { readUiHistoryText } from '../support/ui-history.mjs';
import { authoredSourcesPlugin } from './authored-sources.mjs';
/** Room and directory behavior with synthetic ports and local Relay protocol cases. */
import { test, vi, beforeAll as before, afterAll as after, describe } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocket } from 'ws';
import { runInNewContext } from 'node:vm';
import { access, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import {managedPlan, runtimeFixture} from './runtime-service-fixture.mjs';
import {issueRoomNickname} from '../../../common/contracts/account-nickname-ticket.mjs';
import {signReplayReceipt} from '../../../common/contracts/competition-replay-receipt.mjs';
import {createReplayUploads} from '../../../common/browser/competition-replay-upload.mjs';
import {PRODUCT_GAMES, multiplayerConfigForProduct, multiplayerInputTimingPolicy} from '../../../common/contracts/product-catalog.mjs';
const spectatorProducts = Object.entries(PRODUCT_GAMES).filter(([, product]) => product.multiplayer?.spectator).map(([game]) => game + 'mp');
const project = fileURLToPath(new URL('../../', import.meta.url));
let work, owner;
before(async () => {
  await mkdir(resolve(project, '.cache'), { recursive: true });
  work = await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || project, '.cache/room-owners-'));
  const file = resolve(work, 'owners.mjs');
  await build({
    absWorkingDir: project,
    stdin: {
      resolveDir: project,
      loader: 'ts',
      contents: `
    export {createLobbyDirectory,directoryRoomCanEnter} from './app/services/lobby-directory.ts';
    export {createMultiplayerRoom} from './app/services/multiplayer-room.ts';
    export {createRuntimeService} from './app/services/runtime.ts';
    export {readManagedRuntimeData} from './src/launcher/runtime-preparation.mts';
    export {AccountRequestError} from './app/services/account-client.ts';
    export {createRoomPreparation} from './app/services/room-preparation.ts';
    export {createPackageAcquisition} from './app/services/package-acquisition.ts';
    export {createNetworkActivityTracker} from './src/launcher/network-activity.mts';
    export {createDecisionStore} from './app/models/decisions.ts';
    export {createMultiplayerIdentityStore,multiplayerDisplayNameStorageKey} from './src/launcher/multiplayer-identity.mts';
    export {createMultiplayerRoomSessionStore,multiplayerRoomSessionStorageKey} from './src/launcher/multiplayer-room-session.mts';
    export {createMultiplayerPreferenceStore} from './src/launcher/multiplayer-preferences.mts';
    export {encodeRoomInvite,decodeRoomInvite} from './src/launcher/room-invite.mts';
    export {buildMultiplayerRuntimeOptions} from './src/launcher/multiplayer-runtime-options.mts';
    export {buildMultiplayerLobbyRelayUrl} from './src/launcher/multiplayer-relay-url.mts';
  `,
    },
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    logLevel: 'silent',
    plugins: [{name:'account-request-fixture',setup(context){
      context.onResolve({filter:/account-client/},()=>({path:'account-client-fixture',namespace:'fixture'}));
      context.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`
        export class AccountRequestError extends Error {constructor(code,status){super(code);this.name='AccountRequestError';this.code=code;this.status=status;}}
        export function cancelAccountRequests() {}
        export async function accountRequest(path,body,options){
          const request=globalThis.__multiplayerAccountRequest;
          if(!request)throw Error('room account API fixture is missing');
          return request(path,body,options);
        }
      `}));
    }},authoredSourcesPlugin(project)],
  });
  owner = await import(pathToFileURL(file).href);
});
after(async () => {
  if (work) await rm(work, { recursive: true, force: true });
});
const flush = async () => {
  for (let n = 0; n < 20; n++) await Promise.resolve();
};
class Storage {
  values = new Map();
  getItem(key) {
    return this.values.get(key) ?? null;
  }
  setItem(key, value) {
    this.values.set(key, String(value));
  }
  removeItem(key) {
    this.values.delete(key);
  }
}
class Clock {
  now = 0;
  sequence = 0;
  tasks = new Map();
  setTimeout = (fn, delay) => {
    const id = ++this.sequence;
    this.tasks.set(id, { fn, at: this.now + delay });
    return id;
  };
  clearTimeout = (id) => {
    this.tasks.delete(id);
  };
  tick(ms) {
    const end = this.now + ms;
    for (;;) {
      const next = [...this.tasks].filter(([, value]) => value.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      this.tasks.delete(next[0]);
      this.now = next[1].at;
      next[1].fn();
    }
    this.now = end;
  }
}
class Socket {
  readyState = 0;
  sent = [];
  listeners = new Map();
  closes = [];
  constructor(url) {
    this.url = url;
  }
  addEventListener(type, fn) {
    this.listeners.set(type, [...(this.listeners.get(type) || []), fn]);
  }
  emit(type, value = {}) {
    for (const fn of this.listeners.get(type) || []) fn(value);
  }
  open() {
    this.readyState = 1;
    this.emit('open');
  }
  message(value) {
    this.emit('message', { data: JSON.stringify(value) });
  }
  send(value) {
    assert.equal(this.readyState, 1);
    this.sent.push(JSON.parse(value));
  }
  close(code = 1000, reason = '') {
    this.readyState = 3;
    this.closes.push({ code, reason });
    this.emit('close', { code });
  }
}
function stores() {
  const persistent = new Storage(),
    session = new Storage();
  persistent.setItem(owner.multiplayerDisplayNameStorageKey, 'Alice Wonderland');
  return {
    persistent,
    session,
    identity: owner.createMultiplayerIdentityStore({
      persistentStorage: persistent,
      sessionStorage: session,
      randomWords: () => [1234567, 7654321],
    }),
    sessions: owner.createMultiplayerRoomSessionStore({ storage: session }),
    preferences: owner.createMultiplayerPreferenceStore({ storage: persistent }),
  };
}
const hash = 'a'.repeat(64);
const manifest = () => ({
  schema: 'eagler-touhou/site-manifest/1',
  protocol: 'eagler-touhou/1',
  profile: 'synthetic-test',
  shared: {
    resourceMode: 'hosted',
    vanillaFont: '../shared/msgothic.ttc',
    unicodeFont: '../shared/unifont.otf',
    netplayRelay: 'wss://relay.invalid/socket',
  },
  games: {
    th06: {
      runtime: 'runtime/th06/game.html',
      multiplayerRuntime: 'runtime/th06/mp.html',
      gameData: { version: `sha256-${hash}`, layout: `sha256-${hash}`, path: 'th06.data', bytes: 1, sha256: hash },
      music: { midi: { files: [] } },
    },
  },
});
function directory(extra = {}) {
  const storage = stores(),
    clock = new Clock(),
    sockets = [],
    navigation = [],
    normalized = [];
  const service = owner.createLobbyDirectory({
    loadSiteManifest: async () => manifest(),
    createSocket: (url) => {
      const socket = new Socket(url);
      sockets.push(socket);
      return socket;
    },
    memberId: () => 'member123456',
    ...storage,
    sessionStorage: storage.session,
    translate: (key) => key,
    launcherUrl: () => 'https://launcher.invalid/en.html',
    navigateToRoom: (url) => navigation.push(url),
    selectedProduct: 'th06mp',
    onSelectedProductNormalized: (product) => normalized.push(product),
    randomWord: () => 123,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    ...extra,
  });
  return { service, clock, sockets, navigation, normalized, ...storage };
}
const directoryState = (overrides = {}) => ({
  type: 'directory',
  version: 1,
  rooms: [],
  product: 'th06mp',
  total: 0,
  ...overrides,
});
async function liveDirectory(extra) {
  const fixture = directory(extra);
  await fixture.service.initialize();
  fixture.sockets[0].open();
  fixture.sockets[0].message(directoryState());
  return fixture;
}

test('directory preserves main host-existence product subset and 3s retry without declaring socket offline', async () => {
  const fixture = await liveDirectory();
  const { service, sockets, clock } = fixture,
    socket = sockets[0];
  assert.deepEqual(
    service.getSnapshot().products,
    ['th06mp'],
    'directory does not require general metadata multiplayerRuntime field',
  );
  assert.equal(new URL(socket.url).searchParams.get('member'), 'member123456');
  socket.message(directoryState({ product: '' }));
  service.refreshRooms();
  const sends = socket.sent.length;
  clock.tick(3000);
  assert.ok(socket.sent.length > sends);
  assert.equal(service.getSnapshot().connection, 'live');
  assert.equal(socket.closes.length, 0);
  assert.ok(
    socket.sent.every((message) => !Object.hasOwn(message, 'name')),
    'directory never sends display name',
  );
  clock.tick(17000);
  assert.equal(service.getSnapshot().connection, 'offline');
  assert.equal(socket.closes.length, 1);
  clock.tick(1500);
  assert.equal(sockets.length, 2);
  service.dispose();
});

for (const mode of ['normal', 'manifest-test', 'query-test'])
  test(`directory applies test-product visibility to filters and creation: ${mode}`, async () => {
    const published = manifest();
    published.games.th13 = {
      ...published.games.th06,
      runtime: 'runtime/th13/game.html',
      multiplayerRuntime: 'runtime/th13/mp.html',
      gameData: { ...published.games.th06.gameData, path: 'th13.data' },
    };
    if (mode === 'manifest-test') published.shared.testBuild = true;
    const { service, sockets } = directory({
      loadSiteManifest: async () => published,
      testBuild: mode === 'query-test',
      selectedProduct: 'th13mp',
    });
    try {
      await service.initialize();
      sockets[0].open();
      sockets[0].message(directoryState({ product: service.getSnapshot().selectedProduct }));
      assert.deepEqual(service.getSnapshot().products, mode === 'normal' ? ['th06mp'] : ['th06mp', 'th13mp']);
      assert.equal(service.getSnapshot().selectedProduct, mode === 'normal' ? 'th06mp' : 'th13mp');
      assert.equal(service.prepareForm('create'), true);
      service.updateForm({ product: 'th13mp' });
      assert.equal(service.getSnapshot().form.product, mode === 'normal' ? 'th06mp' : 'th13mp');
    } finally {
      service.dispose();
    }
  });

test('directory 10s manifest timeout and StrictMode-style suspend/resume do not strand leaving', async () => {
  const blocked = directory({ loadSiteManifest: () => new Promise(() => {}) });
  const initializing = blocked.service.initialize();
  blocked.clock.tick(10000);
  await initializing;
  assert.equal(blocked.service.getSnapshot().connection, 'offline');
  blocked.service.dispose();
  const fixture = await liveDirectory();
  fixture.service.pageHide();
  assert.equal(fixture.service.getSnapshot().leaving, true);
  fixture.service.resumeView();
  assert.equal(fixture.service.getSnapshot().leaving, false);
  assert.equal(fixture.sockets.length, 2);
  fixture.service.dispose();
});

test('directory retains form values across cancel and enters only after committed form close', async () => {
  const fixture = await liveDirectory(),
    { service, navigation } = fixture;
  assert.equal(service.prepareForm('create'), true);
  service.updateForm({ code: '4567', visibility: 'private', disableCheatMovement: true, difficulty: 2 });
  service.formDidClose();
  assert.equal(navigation.length, 0);
  assert.equal(service.prepareForm('join'), true);
  const form = service.getSnapshot().form;
  assert.equal(form.code, '4567');
  assert.equal(form.visibility, 'private');
  assert.equal(form.disableCheatMovement, true);
  assert.equal(form.difficulty, 1);
  assert.equal(service.submitForm(), 'close');
  assert.equal(navigation.length, 0);
  service.formDidClose();
  assert.equal(navigation.length, 1);
  const invite = owner.decodeRoomInvite(new URL(navigation[0]).searchParams.get('j'));
  assert.deepEqual(invite, {
    g: 'th06mp',
    r: '4567',
    f: true,
    a: 'join',
    p: undefined,
    d: undefined,
    v: undefined,
    c: false,
  });
  service.formDidClose();
  assert.equal(navigation.length, 1);
  service.dispose();
});

test('directory release retains membership/session until authoritative removal and snapshots are bounded', async () => {
  const fixture = await liveDirectory(),
    { service, sockets, sessions, session } = fixture,
    socket = sockets[0];
  sessions.save('th06mp', {
    room: { code: '1234', playerCount: 2, difficulty: 1, created: true },
    seat: 0,
    ready: false,
    spectatorRequested: false,
    roomSettingsOpen: false,
  });
  const mine = { product: 'th06mp', code: '1234', recoveryToken: 'recovery-token' };
  socket.message(
    directoryState({
      mine,
      membershipRecovery: true,
      rooms: Array.from({ length: 205 }, (_, n) => ({
        product: 'th06mp',
        code: String(1000 + n),
        capacity: 2,
        phase: 'lobby',
        joinable: true,
        seats: ['Alice', null],
      })),
    }),
  );
  assert.equal(service.getSnapshot().rooms.length, 200);
  assert.equal(service.getSnapshot().rooms[0].seats[0].initial, 'A');
  service.releaseMembership();
  assert.ok(service.getSnapshot().mine);
  assert.ok(service.getSnapshot().recovering);
  assert.ok(session.getItem(owner.multiplayerRoomSessionStorageKey('th06mp')));
  socket.message(directoryState({ mine, membershipRecovery: true }));
  assert.ok(service.getSnapshot().recovering);
  socket.message(directoryState({ mine: null, membershipRecovery: true }));
  assert.equal(service.getSnapshot().mine, null);
  assert.equal(service.getSnapshot().recovering, null);
  assert.equal(session.getItem(owner.multiplayerRoomSessionStorageKey('th06mp')), null);
  assert.equal(service.getSnapshot().notice, 'lobby.released');
  service.dispose();
});

function roomFixture(extra = {}) {
  const storage = stores(),
    clock = new Clock(),
    sockets = [],
    events = [],
    decisions = owner.createDecisionStore();
  const settings = { touchMovementMode: 'joystick', touchEnabled: false, mobileDevice: false, iceServers: [] };
  const ports = {
    ...storage,
    decisions,
    memberId: () => 'member123456',
    createSocket: (url) => {
      const socket = new Socket(url);
      sockets.push(socket);
      return socket;
    },
    relayUrl: () => 'wss://relay.invalid/socket',
    settings: () => settings,
    setMovementMode: (mode) => {
      settings.touchMovementMode = mode;
    },
    translate: (key) => key,
    notify: (message) => events.push(['notify', message]),
    prepareResources: async (context) => {
      events.push(['prepare', context]);
    },
    preparationFailed: (error) => events.push(['prepare-error', error]),
    beginManualImport: (context) => events.push(['import', context]),
    launch: async (context) => {
      events.push(['launch', context]);
    },
    checkGame: async (context) => {
      events.push(['check', context]);
    },
    operationFailed: (error, kind) => events.push(['operation-error', kind, error]),
    isLaunched: () => false,
    routes: {
      restore: (value) => events.push(['restore', value]),
      enter: (value) => events.push(['enter', value]),
      settleInvite: () => events.push(['settle']),
      leave: (value) => events.push(['leave', value]),
    },
    network: { reset() {}, receive: (message) => events.push(['network', message]), minimumRtt: () => null },
    quickChat: { receive: (message) => events.push(['quick-chat', message]) },
    online: () => true,
    visible: () => true,
    now: () => clock.now,
    random: () => 0,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    ...extra,
  };
  const service = owner.createMultiplayerRoom(ports);
  return { service, ports, clock, sockets, events, decisions, settings, ...storage };
}
test('th09 missing charge settings use native rules and preserve an explicit opt-in', () => {
  for(const [value,expected] of [[undefined,true],[false,false],[true,true]]){
    const setting=value===undefined?{}:{disableLocalChargePriority:value};
    const runtime=owner.buildMultiplayerRuntimeOptions({url:'wss://relay.invalid/?room=th09mp-1234',player:0,playerCount:2,seed:1,difficulty:1,loadouts:[{character:0,shot:0},{character:1,shot:0}],...setting},PRODUCT_GAMES.th09.multiplayer);
    assert.equal(runtime.netplayDisableLocalChargePriority,expected);
    const relay=owner.buildMultiplayerLobbyRelayUrl('wss://relay.invalid/',{product:'th09mp',roomCode:'1234',clientId:'client123456',intent:'create',...setting});
    assert.equal(new URL(relay.url).searchParams.get('disableLocalChargePriority'),expected?'1':'0');
    const store=owner.createMultiplayerRoomSessionStore({storage:stores().session});
    store.save('th09mp',{room:{code:'1234',playerCount:2,difficulty:1,created:true,...setting},seat:0,ready:false,spectatorRequested:false,roomSettingsOpen:false});
    assert.equal(store.load({product:'th09mp',roomCode:'1234',playerCounts:[2],difficulties:['0','1']}).room.disableLocalChargePriority,expected);
  }
});

test('directory TH09 creation keeps original charging when the saved room is restored', async () => {
  const published = manifest();
  published.games.th09 = {
    ...published.games.th06,
    runtime: 'runtime/th09/th09.html',
    multiplayerRuntime: 'runtime/th09/th09.html',
    gameData: {...published.games.th06.gameData, path: 'th09.data'},
  };
  const directory = await liveDirectory({selectedProduct: 'th09mp', loadSiteManifest: async () => published});
  const room = roomFixture({sessions: directory.sessions, identity: directory.identity});
  try {
    assert.equal(directory.service.prepareForm('create'), true);
    assert.equal(directory.service.getSnapshot().form.product, 'th09mp');
    assert.equal(directory.service.submitForm(), 'close');
    directory.service.formDidClose();
    assert.equal(room.service.restoreInvite(directory.navigation[0]), true);
    const socket = room.sockets[0];
    assert.equal(new URL(socket.url).searchParams.get('disableLocalChargePriority'), '1');
    socket.open();
    assert.equal(socket.sent.find(message => message.type === 'take-seat')?.seat, 0);
    assert.equal(socket.sent.some(message => message.type === 'settings'), false);
  } finally {
    room.service.dispose();
    directory.service.dispose();
  }
});
test('th09 reclaims the host seat without overriding the last edit accepted by Relay', () => {
  const {service, sockets, identity} = roomFixture();
  try {
    const id = identity.lobbyClientId('th09mp');
    service.enterRoom('th09mp', '1234', true);
    sockets[0].open();
    sockets[0].message({type: 'state', room: roomState(id, {visibility: 'public'})});
    service.setRoomSettings({visibility: 'private'});
    assert.equal(sockets[0].sent.at(-1).visibility, 'private');
    sockets[0].close(1006);
    service.reconnect();
    const next = sockets[1];
    next.open();
    assert.equal(next.sent.find(message => message.type === 'take-seat')?.seat, 0);
    service.setRoomSettings({reworkPoFV: true});
    next.message({type: 'state', room: roomState(id, {visibility: 'private'})});
    assert.equal(next.sent.some(message => message.type === 'settings'), false);
    assert.equal(service.getSnapshot().room.visibility, 'private');
    service.setRoomSettings({visibility: 'public'});
    assert.equal(next.sent.at(-1).visibility, 'public');
  } finally {
    service.dispose();
  }
});

test('room name draft stays out of the invite and is submitted once after host seating', async () => {
  const directory = await liveDirectory();
  const room = roomFixture({sessions:directory.sessions,identity:directory.identity});
  try {
    directory.sockets[0].message(directoryState({roomNames:true}));
    assert.equal(directory.service.prepareForm('create'),true);
    directory.service.updateForm({roomName:'弹'.repeat(11)});
    assert.equal(directory.service.submitForm(),'unavailable');
    const text = '速通练习';
    directory.service.updateForm({roomName:text});
    assert.equal(directory.service.submitForm(),'close');
    directory.service.formDidClose();
    const invite = directory.navigation[0];
    const token = new URL(invite).searchParams.get('j');
    assert.ok(!Buffer.from(token,'base64url').toString().includes(text));
    assert.equal(room.service.restoreInvite(invite),true);
    const socket = room.sockets[0], id = directory.identity.lobbyClientId('th06mp');
    socket.open();
    const messages=()=>socket.sent.filter(m=>m.type==='set-room-name');
    socket.message({type:'state',roomNames:true,room:roomState(id,{seats:[null,null]})});
    assert.deepEqual(messages(),[]);
    socket.message({type:'state',room:roomState(id)});
    const saved = directory.sessions.load({product:'th06mp',roomCode:room.service.getSnapshot().room.code,playerCounts:[2],difficulties:[0]});
    assert.ok(saved);
    assert.equal(saved.initialRoomName,undefined);
    socket.message({type:'state',room:roomState(id)});
    assert.deepEqual(messages(),[{type:'set-room-name',roomName:text}]);
    socket.message({type:'room-name-status',status:'reviewing'});
    assert.equal(room.service.getSnapshot().roomNameStatus,'reviewing');
    assert.equal(room.service.getSnapshot().room.roomName,null);
    socket.message({type:'state',room:roomState(id,{roomName:text})});
    assert.equal(room.service.getSnapshot().room.roomName,text);
  } finally {
    room.service.dispose();
    directory.service.dispose();
  }
});
test('room creation and restored invites follow each product rollback default',async()=>{
  for(const product of ['th06mp','th07mp','th08mp','th09mp','th10mp','th11mp']){
    const f=roomFixture();f.service.enterRoom(product,'1234',true);await flush();
    const rollback=product!=='th11mp';assert.equal(f.service.getSnapshot().rollbackEnabled,rollback,product);
    const socket=f.sockets[0],id=f.identity.lobbyClientId(product);socket.open();
    socket.message({type:'state',room:roomState(id,{predictionLimit:product==='th11mp'?12:8,seats:[{clientId:id,name:'A',loadout:0,ready:true},{clientId:'guest12345',name:'B',loadout:1,ready:true}]})});
    if(product==='th11mp')f.service.setRollbackEnabled(true);
    f.service.setTimingChoice(7);f.service.start();const started=socket.sent.findLast(m=>m.type==='start');
    assert.ok(started,product);if(['th08mp','th09mp','th10mp'].includes(product)){assert.equal(started.adonisMode,0);assert.equal(started.inputDelay,0);assert.equal(started.inputDelayAuto,false);
      f.service.setRollbackEnabled(false);f.service.start();const delay=socket.sent.findLast(m=>m.type==='start');assert.equal(delay.adonisMode,1);assert.equal(delay.inputDelay,7);
    }
    if(product==='th11mp'){assert.equal(started.adonisMode,0);assert.equal(started.inputDelay,0);assert.equal(started.predictionLimit,12);}
    f.service.dispose();
    const restored=roomFixture();assert.equal(restored.service.restoreInvite('https://launcher.invalid/?j='+fOwnerInvite(product),product),true);assert.equal(restored.service.getSnapshot().rollbackEnabled,rollback,product+' restore');restored.service.dispose();
  }
});
function fOwnerInvite(product) {
  return owner.encodeRoomInvite({ g: product, r: '1234', f: true, a: 'create' });
}

function roomState(clientId, overrides = {}) {
  return {
    code: '1234',
    playerCount: 2,
    difficulty: 1,
    phase: 'lobby',
    inputDelay: 0,
    predictionLimit: 8,
    startSerial: 0,
    seats: [{ clientId, name: 'A', loadout: 0, ready: false }, null],
    spectators: [],
    ...overrides,
  };
}
for (const {product, native, viewer = false, stale = false, mixed = false, modern = false} of [
  {product:'th01mp', native:true, mixed:true},
  {product:'th02mp', native:true, viewer:true, mixed:true},
  {product:'th03mp', native:true, mixed:true},
  {product:'th01mp', native:true, mixed:true, modern:true},
  {product:'th02mp', native:true, viewer:true, mixed:true, modern:true},
  {product:'th01mp', native:false, modern:true},
  {product:'th02mp', native:false, modern:true},
  {product:'th03mp', native:false, modern:true},
  {product:'th04mp', native:false, modern:true},
  {product:'th04mp', native:false, viewer:true, modern:true},
  {product:'th02mp', native:true, stale:true},
  {product:'th02mp', native:false},
  {product:'th02mp', native:'true'},
  {product:'th06mp', native:true},
  {product:'th06mp', native:true, modern:true},
]) test(`${product} selects a room protocol from the current seats (native=${JSON.stringify(native)}, viewer=${viewer}, stale=${stale}, modern=${modern})`, async () => {
  const f = roomFixture({
    prepareResources: async () => ({runtimeGeneration:hash}),
    relayUrl: () => mixed ? 'wss://relay.invalid/socket' : 'wss://relay.invalid/socket?pc98Native=1',
  });
  try {
    if (viewer) {
      const invite = owner.encodeRoomInvite({g:product, r:'1234', a:'join', s:true});
      f.service.restoreInvite('https://launcher.invalid/?j=' + invite, product);
    } else f.service.enterRoom(product, '1234', true);
    await flush();
    const socket = f.sockets[0], id = viewer ? 'other-host' : f.identity.lobbyClientId(product);
    socket.open();
    const seats = [
      {clientId:id, name:'A', loadout:0, ready:true, runtimeGeneration:hash},
      {clientId:'guest12345', name:'B', loadout:0, ready:true, nativeRuntime:native,
       runtimeGeneration:stale ? 'b'.repeat(64) : hash},
    ];
    const phase = modern ? 'running' : 'playing';
    const room = roomState(id, {seats, ...(modern ? {roomInstance:'current_room'} : {}),
      predictionLimit:product==='th02mp'?6:8, phase:viewer?phase:'lobby',
      spectatorTimeline:viewer, startSerial:viewer?4:0, runtimeGeneration:hash});
    socket.message({type:'state', roomDirectory:{runtimeVersions:true, ...(modern ? {runAbandon:true} : {})}, room});
    await flush();
    socket.message({type:viewer?'spectator-start':'start', serial:4, room:{...room, phase:viewer?phase:'starting', startSerial:4}});
    await flush();
    const launch = f.events.find(([kind]) => kind === 'launch');
    if (stale) return assert.equal(launch, undefined);
    assert.ok(launch);
    const query = new URL(launch[1].runtimeOptions.netplayUrl).searchParams;
    assert.equal(query.get('runtimeGeneration'), hash);
    assert.equal(query.get('pc98Native'), mixed ? '1' : null);
    assert.equal(query.has('spectator'), viewer);
    // PC-98 tags both Web and mixed runs. Only the latter use the native protocol.
    assert.equal(launch[1].waitOnInputLoss, /^th0[1-4]mp$/.test(product) && modern ? true : undefined);
  } finally { f.service.dispose(); }
});

test('th02 synchronizes the six-frame room cap and starts in the selected mode', async () => {
  for (const mode of [0, 1]) {
    const f = roomFixture();
    try {
      if (mode === 0) f.service.enterRoom('th02mp', '1234', true);
      else assert.equal(f.service.restoreInvite('https://launcher.invalid/?j=' + fOwnerInvite('th02mp'), 'th02mp'), true);
      await flush();
      assert.equal(f.service.getSnapshot().rollbackEnabled, true);
      const socket = f.sockets[0], id = f.identity.lobbyClientId('th02mp');
      socket.open();
      const state = roomState(id, {
        predictionLimit: 6, adonisMode: mode, timingChoice: 'auto',
        seats: [{clientId: id, name: 'A', loadout: 0, ready: true}, {clientId: 'guest12345', name: 'B', loadout: 1, ready: true}],
      });
      socket.message({type: 'state', room: state});
      const {room, rollbackEnabled} = f.service.getSnapshot();
      assert.equal(room.synced, true);
      assert.equal(room.rapidFire, true);
      assert.equal(rollbackEnabled, mode === 0);
      f.service.start();
      const start = socket.sent.findLast(m => m.type === 'start');
      assert.equal(start.adonisMode, mode);
      assert.equal(start.predictionLimit, 6);
      if (mode === 0) assert.equal(start.inputDelay, 0);
      socket.message({type: 'start', serial: 1, room: {...state, phase: 'starting', startSerial: 1}});
      await flush();
      const options = f.events.findLast(([kind]) => kind === 'launch')[1].runtimeOptions;
      assert.equal(options.netplayAdonisMode, mode);
      assert.equal(options.netplayPredictionLimit, 6);
      if (mode === 0) assert.equal(options.netplayInputDelay, 0);
    } finally {
      f.service.dispose();
    }
  }
});
test('a disconnected Leave needs the same membership in the first directory response', async () => {
  const mine = {product: 'th09mp', code: '1234', recoveryToken: 'seat-at-drop'};
  const frame = directoryState({membershipRecovery: true, mine});
  const cases = {
    same: frame,
    replacement: {...frame, mine: {...mine, recoveryToken: 'same-room-new-seat'}},
    product: {...frame, mine: {...mine, product: 'th10mp'}},
    room: {...frame, mine: {...mine, code: '4321'}},
    gone: {...frame, mine: null},
    unsupported: {...frame, membershipRecovery: false},
    invalid: {...frame, rooms: null},
    identity: frame,
    client: frame,
    hidden: frame,
    expired: frame,
    interrupted: frame,
  };
  for (const title of [false, true]) for (const [name, first] of Object.entries(cases)) {
    let memberId = 'member123456';
    const {service, identity, sockets, clock} = directory({memberId: () => memberId});
    const seat = {...mine, clientId: identity.lobbyClientId(mine.product), memberId, relayUrl: 'wss://relay.invalid/socket'};
    service.releaseDisconnectedSeat(seat, title ? 'title' : 'lobby');
    if (!title) {
      assert.equal(sockets.length, 0, 'the lobby reuses the regular directory request');
      await service.initialize();
    }
    const [socket] = sockets;
    socket.open();
    if (name === 'identity') memberId = 'other123456';
    if (name === 'client') identity.retainLobbyClientId(mine.product, 'other123456');
    if (name === 'hidden') service.pageHide();
    if (name === 'expired') clock.tick(8100);
    if (name === 'interrupted') socket.close(1006);
    socket.message(first);
    socket.message(frame);
    socket.message({...frame, mine: null});
    if (name === 'interrupted' && !title) {
      clock.tick(5000);
      assert.equal(sockets.length, 2);
      sockets[1].open();
      sockets[1].message(frame);
    }
    assert.deepEqual(sockets.flatMap(s => s.sent).filter(m => m.type === 'release-membership'),
      name === 'same' ? [{type: 'release-membership', recoveryToken: mine.recoveryToken}] : [], name);
    if (title) {
      assert.equal(socket.readyState, 3, name);
      clock.tick(30000);
      assert.equal(sockets.length, 1);
      assert.equal(service.getSnapshot().initialized, false);
      assert.equal(service.getSnapshot().mine, null);
    }
    service.dispose();
  }
});

test('only an acknowledged waiting seat can request release after a drop', () => {
  for (const scenario of ['waiting', 'no instance', 'old relay', 'gone', 'offline', 'running', 'pagehide', 'replaced', 'new room', 'rejoin']) {
    const {service, identity, sockets, session, clock} = roomFixture();
    const product = 'th08mp', recoveryToken = 'private-admission';
    service.enterRoom(product, '1234', true);
    const [socket] = sockets, id = identity.lobbyClientId(product);
    const room = roomState(id, scenario === 'no instance' ? {} : {roomInstance: 'current_room', settingsVersion: 1});
    const roomDirectory = {version: 1, ...(scenario !== 'old relay' && {recoveryToken})};
    socket.open();
    socket.message({type: 'state', room, roomDirectory});
    if (scenario === 'running') socket.message({type: 'state', room: {...room, startSerial: 1, phase: 'running'}});
    if (scenario === 'gone') socket.message({type: 'state', room: {...room, seats: [null, null]}});
    if (scenario === 'offline') socket.message({type: 'state', room: {...room, seats: [{...room.seats[0], offline: true}, null]}});
    assert.equal(JSON.stringify(service.getSnapshot()).includes(recoveryToken), false);
    assert.equal([...session.values.values()].some(s => s.includes(recoveryToken)), false);
    const requests = [], request = seat => requests.push(seat.recoveryToken);
    service.onDisconnectedLeave(request);
    assert.deepEqual(requests, [], 'live sockets already have normal Leave');
    socket.close(scenario === 'replaced' ? 4008 : 1006);
    if (scenario === 'pagehide') service.pageHide();
    if (scenario === 'new room') service.enterRoom(product, '4321', true);
    if (scenario === 'rejoin') {
      clock.tick(700);
      sockets[1].open();
      sockets[1].message({type: 'state', room, roomDirectory: {version: 1, recoveryToken: 'rejoined'}});
      socket.message({type: 'state', room, roomDirectory});
      sockets[1].close(1006);
    }
    service.onDisconnectedLeave(request);
    service.onDisconnectedLeave(request);
    assert.deepEqual(requests, scenario === 'waiting' ? [recoveryToken] : scenario === 'rejoin' ? ['rejoined'] : [], scenario);
    service.dispose();
  }
});

async function joinedRoom(extra = {}) {
  const fixture = roomFixture(extra);
  fixture.service.enterRoom('th06mp', '1234', true);
  await flush();
  const socket = fixture.sockets[0];
  socket.open();
  socket.message({
    type: 'state',
    roomDirectory: { version: 1, controlModes: true },
    room: roomState(fixture.identity.lobbyClientId('th06mp')),
  });
  return fixture;
}

for (const game of ['th03','th09']) test(`${game} scopes both upload halves to the launched duel when a room number is reused`, async () => {
  const frame = runtimeFixture(owner);
  await frame.prepare({...managedPlan(game),runtimeVariant:'multiplayer'}, {roomReturn:true});
  const epoch = frame.service.getSnapshot().epoch, product = game + 'mp';
  let account = 0;
  const {service, identity, sockets} = roomFixture({
    runtime: () => frame.service, isLaunched: () => frame.service.getSnapshot().launched,
    competitionAccountRevision: () => account,
    relayUrl: () => 'wss://relay.invalid/socket?replayScope=unrelated',
  });
  const uploads = [];
  vi.stubGlobal('fetch', (path,{headers,body}) => new Promise(resolve => {
    uploads.push({path, authorization:headers.Authorization, bytes:[...body],
      finish: receipt => resolve({ok:true,json:async () => ({receipt})})});
  }));
  const receipts = () => sockets.flatMap(s => s.sent.filter(m => m.type === 'competition-replay-saved').map(m => m.receipt));
  const id = identity.lobbyClientId(product);
  const grant = n => ({type:'competition-replay-upload',game,session:product+'-1234/1',serial:1,start:18,
    duelId:'00000000-0000-4000-8000-00000000000'+n, token:'grant-'+n, expiresAt:Date.now()+10000});
  const roster = n => ({type:'state',room:roomState(id,{phase:'running',startSerial:1,competitionDuelId:grant(n).duelId})});
  async function enter(n) {
    service.enterRoom(product,'1234',false);
    const socket=sockets.at(-1);
    socket.open();socket.message(roster(n));
    const options=service.runtimeOptions();
    const configuring=frame.service.configurePreparedRoom(epoch,options);
    await flush();frame.ack('configure');await configuring;
    const launch=frame.service.launch();
    await flush();const {launchSerial}=frame.ack('launch');await launch;
    const scope=new URL(options.netplayUrl).searchParams.get('replayScope');
    assert.ok(scope && scope!=='unrelated');
    return {socket,scope,launchSerial};
  }
  function record(value,replayScope) {
    frame.host.__eaglerCaptureReplayV1({game,epoch,session:grant(1).session,start:18,bytes:Uint8Array.of(value),replayScope});
  }
  try {
    const old=await enter(1);
    record(11); // An older package can still record its unambiguous first run.
    old.socket.message(grant(1));old.socket.message(grant(1));
    assert.equal(uploads.length,1);
    frame.event('room-menu',{launchSerial:old.launchSerial});await flush();frame.ack('configure');await flush();
    service.leave();
    const next=await enter(2);
    assert.notEqual(next.scope,old.scope);
    next.socket.message(grant(1));
    next.socket.message({...grant(2),duelId:undefined});
    next.socket.message(grant(2));
    record(98,old.scope);record(99);
    assert.equal(uploads.length,1,'neither a delayed nor an ambiguous old callback can use the new grant');
    record(22,next.scope);record(22,next.scope);next.socket.message(grant(2));
    assert.deepEqual(uploads.map(u=>[u.path,u.authorization,u.bytes]),[1,2].map(n=>['/api/v1/'+game+'/replays','Bearer grant-'+n,[11*n]]));
    uploads[0].finish('old');await flush();
    assert.deepEqual(receipts(),[]);
    next.socket.close(1006);
    uploads[1].finish('new');await flush();
    assert.deepEqual(receipts(),[]);
    service.reconnect();
    const resumed=sockets.at(-1);
    resumed.open();resumed.message(roster(2));resumed.message(grant(2));resumed.message(grant(2));
    await flush();
    assert.deepEqual(receipts(),['new']);
    const later={...grant(2),start:48,token:'later'};
    frame.host.__eaglerCaptureReplayV1({game,epoch,session:later.session,start:48,bytes:Uint8Array.of(33),replayScope:next.scope});
    resumed.message(later);
    assert.equal(uploads.length,3);
    const result = {game,start:48,frames:125,winner:0,characters:[0,1]};
    service.acceptMatch(result);service.acceptMatch(result);
    assert.equal(resumed.sent.filter(m=>m.type==='competition-match').length,1);
    account++;
    service.refreshAccount();
    const replacement=sockets.at(-1);
    replacement.open();replacement.message(roster(2));replacement.message(later);
    service.acceptMatch({...result,start:170});
    assert.equal(replacement.sent.some(m=>m.type==='competition-match'),false);
    uploads[2].finish('other-account');await flush();
    assert.deepEqual(receipts(),['new']);
    assert.equal(uploads.length,3);
  } finally {
    vi.unstubAllGlobals();
    service.dispose();
    await frame.service.close({discardUnsaved:true});frame.service.dispose();
  }
});

for (const transition of ['same run', 'reconnect', 'next run', 'late grant', 'leave and rejoin'])
  test(`late replay receipt after ${transition} stays with the accepted room and run`, async () => {
    const uploads = [];
    const queue = createReplayUploads('th09', {
      upload: (grant, bytes) => new Promise(resolve => uploads.push({grant, bytes, resolve})),
    });
    const {service, identity, sockets} = roomFixture({runtime: () => ({requestReplayUpload: queue.request})});
    const id = identity.lobbyClientId('th09mp');
    const roster = startSerial => ({type: 'state', room: roomState(id, {startSerial})});
    const grant = {type: 'competition-replay-upload', game: 'th09', serial: 2, session: 'th09mp-1234/2',
      start: 48, token: 'fixture', expiresAt: Date.now() + 10_000};
    try {
      service.enterRoom('th09mp', '1234', false);
      const first = sockets[0];
      first.open();
      first.message(roster(transition === 'late grant' ? 3 : 2));
      const scope = new URL(service.runtimeOptions().netplayUrl).searchParams.get('replayScope');
      queue.capture(grant.session, grant.start, Uint8Array.of(4, 8), scope);
      first.message({...grant, serial: 1});
      assert.equal(uploads.length, 0, 'a grant must identify the same run in its serial and session');
      first.message(grant);
      assert.equal(uploads.length, 1);
      assert.deepEqual([...uploads[0].bytes], [4, 8]);
      if (transition === 'next run') first.message(roster(3));
      else if (transition === 'reconnect' || transition === 'leave and rejoin') {
        if (transition === 'reconnect') {
          first.close(1006);
          service.reconnect();
        } else {
          service.leave();
          service.enterRoom('th09mp', '1234', false);
        }
        sockets[1].open();
        sockets[1].message(roster(2));
      }
      uploads[0].resolve('receipt');
      await flush();
      const receipts = sockets.flatMap(socket => socket.sent.filter(m => m.type === 'competition-replay-saved'));
      assert.deepEqual(receipts, ['same run', 'reconnect'].includes(transition)
        ? [{type: 'competition-replay-saved', game: 'th09', receipt: 'receipt'}] : []);
    } finally {
      queue.close();
      service.dispose();
    }
  });

for (const replacement of [undefined, 'other_room']) test('a bound reconnect waits for the original room before issuing a role (' + replacement + ')', async () => {
  const f = await joinedRoom(), id = f.identity.lobbyClientId('th06mp');
  const socket = f.sockets[0];
  socket.message({type: 'state', room: roomState(id, {roomInstance: 'first_room'})});
  socket.close(1006);
  f.clock.tick(650);
  const reconnect = f.sockets[1];
  assert.equal(new URL(reconnect.url).searchParams.get('roomInstance'), 'first_room');
  reconnect.open();
  assert.equal(reconnect.sent.length, 0);
  reconnect.message({type: 'state', room: roomState(id, {roomInstance: replacement, phase: 'starting', startSerial: 1})});
  assert.equal(reconnect.sent.length, 0);
  assert.equal(f.service.getSnapshot().room, null);
  assert.equal(f.events.some(([kind]) => kind === 'launch'), false);
  f.clock.tick(10000);
  assert.equal(f.sockets.length, 2);
  f.service.dispose();
});

test('a reconnect cannot take an expired seat or reuse its old loadout', async () => {
  for (const expired of [false, true]) {
    const {service, sockets, identity} = await joinedRoom();
    const id = identity.lobbyClientId('th06mp'), roomInstance = 'same_room';
    try {
      sockets[0].message({type: 'state', room: roomState(id, {roomInstance})});
      sockets[0].close(1006);
      service.reconnect();
      const next = sockets[1];
      next.open();
      const seats = [expired ? null : {clientId: id, name: 'A', loadout: 1}, null];
      next.message({type: 'state', room: roomState(id, {roomInstance, seats})});
      const claims = next.sent.filter(m => m.type === 'take-seat');
      assert.deepEqual(claims.map(m => [m.seat, m.loadout]), expired ? [] : [[0, 1]]);
      assert.equal(service.getSnapshot().seat, expired ? null : 0);
    } finally {
      service.dispose();
    }
  }
});

for (const outcome of [
  'game', 'lobby', 'busy', 'rejected', 'closed', 'expired', 'expired-before-open', 'replaced',
  'next-run', 'finished', 'reseated', 'wrong-room', 'wrong-owner', 'no-roster', 'bounds', 'timeout',
]) {
  test(`room handoff sends controls only to the confirmed participant (${outcome})`, async () => {
    const f = await joinedRoom({isLaunched: () => true});
    const id = f.identity.lobbyClientId('th06mp'), lobby = f.sockets[0];
    const state = {type: 'state', roomHandoff: 1, room: roomState(id, {
      phase: 'running', startSerial: 7, roomInstance: 'room_owned',
    })};
    const offer = owner => ({type: 'room-handoff-ready', owner, serial: 7, ticket: 'a'.repeat(43), expiresAt: Date.now() + 5000});
    const accept = owner => ({type: 'room-handoff-result', ok: true, owner, serial: 7});
    const send = phrase => f.service.sendControl({type: 'quick-chat', phrase, serial: 7});
    const chats = socket => socket.sent.filter(frame => frame.type === 'quick-chat').map(frame => frame.phrase);
    try {
      lobby.message(state);
      const moving = f.service.transferRoomToGame(7, f.ports.createSocket);
      lobby.message({...offer('game'), expiresAt: Date.now() + (outcome === 'timeout' ? 20000 : 5000)});
      const game = f.sockets[1];
      assert.equal(send('1'), true);
      assert.deepEqual(chats(lobby), ['1'], 'the old owner remains usable before redemption');
      if (outcome === 'expired-before-open') {
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6000);
        game.open();
        assert.equal(await moving, false);
        assert.deepEqual(game.sent, []);
        return;
      }
      game.open();
      assert.equal(send('2'), true);
      assert.equal(f.service.sendControl({type: 'quick-chat', phrase: 'old', serial: 6}), false);
      assert.equal(f.service.sendControl({type: 'room-probe', to: 'other-player', lane: 'relay'}), true);
      assert.equal(lobby.sent.at(-1).type, 'room-probe');
      assert.deepEqual(chats(lobby), ['1']);
      assert.deepEqual(chats(game), []);
      if (outcome === 'bounds') {
        const chat = text => f.service.sendControl({type: 'free-chat', text, serial: 7});
        assert.equal(chat('字'.repeat(12000)), true);
        assert.equal(chat('字'.repeat(12000)), false, 'UTF-8 bytes across buffered controls');
        for (let i = 0; i < 30; ++i) assert.equal(send('3'), true);
        assert.equal(send('4'), false, 'full buffer');
      }
      if (outcome === 'expired' || outcome === 'timeout') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6000);
      if (outcome === 'closed') game.close(1006);
      if (outcome === 'busy' || outcome === 'rejected') {
        game.message({type: 'room-handoff-result', ok: false, code: outcome === 'busy' ? 'busy' : 'unavailable'});
      }
      if (outcome === 'replaced') game.message({...state, room: {...state.room, seats: [{clientId:'other-player'}, null]}});
      else if (outcome === 'next-run') game.message({...state, room: {...state.room, startSerial: 8}});
      else if (outcome === 'finished') lobby.message({...state, room: {...state.room, phase: 'lobby'}});
      else if (outcome === 'wrong-room') game.message({...state, room: {...state.room, roomInstance: 'another_room'}});
      else if (outcome === 'reseated') {
        lobby.message({...state, room: {...state.room, seats: [null, {clientId: id}]}});
        lobby.message(state);
        game.message(state);
      } else if (outcome !== 'no-roster') game.message(state);
      if (['expired', 'timeout', 'finished', 'wrong-room', 'replaced', 'next-run', 'reseated'].includes(outcome)) assert.equal(send('3'), false);
      game.message(accept(outcome === 'wrong-owner' ? 'lobby' : 'game'));
      await moving;
      assert.deepEqual(chats(lobby), outcome === 'busy' ? ['1', '2'] : ['1']);
      const expected = outcome === 'bounds' ? ['2', ...Array(30).fill('3')] : ['game', 'lobby'].includes(outcome) ? ['2'] : [];
      assert.deepEqual(chats(game), expected);
      if (outcome === 'lobby') {
        const returning = f.service.restoreRoomOwner(7, true);
        game.message(offer('lobby'));
        const back = f.sockets[2];
        back.open();
        assert.equal(send('3'), true);
        assert.equal(send('4'), true);
        assert.deepEqual(chats(game), ['2']);
        back.message(state);
        back.message(accept('lobby'));
        await returning;
        assert.deepEqual(chats(back), ['3', '4']);
      }
    } finally {
      vi.restoreAllMocks();
      f.service.dispose();
    }
  });
}

test('a replacement room socket restores the same game once and cannot reclaim it after return',async()=>{
  const f=await joinedRoom({isLaunched:()=>true}), id=f.identity.lobbyClientId('th06mp');
  const state={type:'state',roomHandoff:1,room:roomState(id,{phase:'running',startSerial:7,roomInstance:'room_owned'})};
  const games=[];
  const accept=socket=>{
    socket.message({type:'room-handoff-ready',owner:'game',serial:7,ticket:'a'.repeat(43),expiresAt:Date.now()+5000});
    const game=games.at(-1);
    assert.equal(new URL(game.url).searchParams.get('roomInstance'),'room_owned');
    game.open();
    const spectators = [{clientId:'new-viewer',name:'V'}];
    game.message({...state,room:{...state.room,spectators}});
    assert.equal(f.service.getSnapshot().room.spectators.length,0);
    game.message({type:'room-handoff-result',ok:true,owner:'game',serial:7});
    assert.equal(f.service.getSnapshot().room.spectators[0]?.clientId,'new-viewer');
    return game;
  };
  const lobby=f.sockets[0];
  lobby.message(state);
  const moved=f.service.transferRoomToGame(7,url=>{
    const socket=new Socket(url);
    games.push(socket);
    return socket;
  });
  const first=accept(lobby);
  assert.equal(await moved,true);
  first.close(1006);
  f.clock.tick(650);
  const next=f.sockets[1];
  next.open();
  next.message(state);
  next.message(state);
  assert.deepEqual(next.sent.filter(row=>row.type==='prepare-room-handoff'),
    [{type:'prepare-room-handoff',owner:'game',serial:7}]);
  accept(next);
  assert.equal(games.length,2);
  f.service.refreshAccount();
  const replacement=f.sockets[2];
  replacement.open();
  replacement.message(state);
  await f.service.restoreRoomOwner(7,true);
  replacement.message({type:'room-handoff-ready',owner:'game',serial:7,ticket:'a'.repeat(43),expiresAt:Date.now()+5000});
  assert.equal(games.length,2,'a late offer cannot reopen the game');
  f.service.leave();
});

async function waitingRoom({supported = true} = {}) {
  const run = {epoch:41, launchSerial:2, player:0, spectator:false};
  const returns = [];
  let returned;
  const runtime = {
    getSnapshot: () => ({epoch:41, launched:true, roomReturnSupported:true}),
    getCurrentRoomRun: () => run,
    subscribeRoomReturns(listener) { returned = listener; return () => { returned = null; }; },
  };
  const f = await joinedRoom({runtime:() => runtime, onTeamExit: context => returns.push(context)});
  const id = f.identity.lobbyClientId('th06mp'), socket = f.sockets[0];
  const directory = {runReturn:true, runAbandon:supported};
  const room = roomState(id, {roomInstance:'current_room', startSerial:7, phase:'running',
    seats:[{clientId:id, loadout:0, ready:true},{clientId:'other-player', loadout:1, ready:true}]});
  socket.message({type:'state', roomDirectory:directory, room:roomState(id, {roomInstance:room.roomInstance})});
  socket.message({type:'start', serial:7, room:{...room, phase:'starting'}});
  await flush();
  const launch = f.events.findLast(([kind]) => kind === 'launch')[1];
  run.netplayUrl = launch.runtimeOptions.netplayUrl;
  socket.message({type:'state', room});
  const setWait = (waiting, serial = run.launchSerial) => f.service.receiveInputWait(serial, waiting);
  const status = () => f.service.getSnapshot().inputWait;
  const sent = (s = socket) => s.sent.filter(row => row.type === 'run-abandon');
  return {...f, run, returns, socket, room, launch, directory, setWait, status, sent, returnRoom: () => returned(run)};
}

test('input wait ignores other launches, cancels on recovery, and never exits on a stale confirmation', async () => {
  const f = await waitingRoom();
  assert.equal(f.launch.waitOnInputLoss, undefined);
  f.setWait(true, 1);
  f.service.receiveInputWait(undefined, true);
  assert.equal(f.status(), undefined);
  f.setWait(true);
  assert.equal(f.status(), 'waiting');
  const first = f.service.confirmInputWaitExit();
  assert.equal(f.decisions.getSnapshot().title, 'room.inputWaitTitle');
  assert.equal(f.decisions.getSnapshot().cancelText, 'room.inputWaitContinue');
  assert.equal(f.decisions.getSnapshot().confirmOnEnter, false);
  f.decisions.resolve('cancel');
  assert.equal(await first, false);
  const second = f.service.confirmInputWaitExit();
  f.setWait(false, 1);
  assert(f.decisions.getSnapshot());
  f.setWait(false);
  f.decisions.resolve('confirm');
  assert.equal(await second, false);
  assert.equal(f.status(), undefined);
  assert.equal(f.decisions.getSnapshot(), null);
  assert.deepEqual(f.sent(), []);
  f.service.dispose();
});

test('input wait retries the original request until the matching receipt, even after a lobby reconnect', async () => {
  const f = await waitingRoom();
  f.setWait(true);
  const result = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  assert.equal(f.status(), 'sending');
  assert.equal(await f.service.confirmInputWaitExit(), false);
  const [request] = f.sent();
  assert(request.id);
  assert.equal(request.serial, 7);
  assert.equal(request.roomInstance, 'current_room');
  f.socket.message({type:'state', room:{...f.room, abandonedBy:0}});
  assert.deepEqual(f.returns, []);
  f.socket.close(1006);
  f.clock.tick(1100);
  const next = f.sockets[1];
  next.open();
  f.clock.tick(1000);
  assert.deepEqual(f.sent(next), []);
  next.message({type:'state', roomDirectory:f.directory, room:{...f.room, abandonedBy:0}});
  f.clock.tick(1000);
  assert.deepEqual(f.sent(next), [request]);
  const receipt = {...request, type:'run-abandon-result', ok:true, seat:0};
  for (const override of [{id:'wrong'}, {roomInstance:'later_room'}, {serial:6}, {seat:3}, {seat:1}, {ok:false}])
    next.message({...receipt, ...override});
  assert.equal(f.status(), 'sending');
  next.message(receipt);
  next.message(receipt);
  assert.equal(await result, true);
  f.clock.tick(12000);
  assert.equal(f.sent(next).length, 1);
  assert.deepEqual(f.returns, []);
  f.service.dispose();
});

test('input wait keeps the deciding seat until its receipt even after all game sockets close', async () => {
  const f = await waitingRoom();
  f.setWait(true);
  const result = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  const [request] = f.sent();
  const lobby = {...f.room, phase:'lobby', abandonedBy:0};
  f.socket.message({type:'state', room:lobby});
  assert.equal(f.status(), 'sending');
  f.setWait(false);
  f.clock.tick(1000);
  assert.deepEqual(f.sent(), [request, request]);
  f.socket.message({type:'state', room:lobby});
  f.clock.tick(9000);
  assert.equal(await result, false);
  assert.equal(f.status(), 'failed');
  f.setWait(false);
  const retry = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  const next = f.sent().at(-1);
  assert.notEqual(next.id, request.id);
  const accept = row => f.socket.message({...row, type:'run-abandon-result', ok:true, seat:0});
  accept(request);
  assert.equal(f.status(), 'sending');
  accept(next);
  assert.equal(await retry, true);
  assert.equal(f.status(), undefined);
  f.clock.tick(10_000);
  assert.equal(f.sent().length, 11);
  assert.deepEqual(f.returns, []);
  f.service.dispose();
});

test('input wait cannot carry a terminal receipt into the next run', async () => {
  const f = await waitingRoom();
  f.setWait(true);
  const result = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  const [request] = f.sent();
  f.socket.message({type:'state', room:{...f.room, phase:'lobby', abandonedBy:0}});
  assert.equal(f.status(), 'sending');
  f.socket.message({type:'state', room:{...f.room, startSerial:8}});
  f.socket.message({...request, type:'run-abandon-result', ok:true, seat:0});
  assert.equal(await result, false);
  f.clock.tick(12000);
  assert.deepEqual(f.sent(), [request]);
  assert.equal(f.status(), undefined);
  f.service.dispose();
});

test('input wait retries a send that fails as the socket closes', async () => {
  const f = await waitingRoom();
  f.setWait(true);
  const send = f.socket.send.bind(f.socket);
  f.socket.send = data => {
    if (JSON.parse(data).type !== 'run-abandon') return send(data);
    f.socket.send = send;
    throw new DOMException('socket unavailable', 'InvalidStateError');
  };
  const result = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  assert.equal(f.status(), 'sending');
  assert.deepEqual(f.sent(), []);
  f.clock.tick(1000);
  const [request] = f.sent();
  f.socket.message({...request, type:'run-abandon-result', ok:true, seat:0});
  assert.equal(await result, true);
  f.service.dispose();
});

test('input wait times out without leaving, and requires a fresh receipt for a confirmed retry', async () => {
  const f = await waitingRoom();
  f.setWait(true);
  const start = async () => {
    const pending = f.service.confirmInputWaitExit();
    f.decisions.resolve('confirm');
    await flush();
    return {pending};
  };
  const {pending} = await start();
  f.clock.tick(10_000);
  assert.equal(await pending, false);
  assert.equal(f.status(), 'failed');
  const [request] = f.sent();
  assert.deepEqual(f.sent(), Array(10).fill(request));
  const retry = await start();
  const latest = f.sent().at(-1);
  assert.notEqual(latest.id, request.id);
  const accept = row => f.socket.message({...row, type:'run-abandon-result', ok:true, seat:0});
  accept(request);
  assert.equal(f.status(), 'sending');
  accept(latest);
  assert.equal(await retry.pending, true);
  f.clock.tick(10_000);
  assert.equal(f.sent().length, 11);
  assert.equal(f.status(), undefined);
  f.service.dispose();
});

test('input wait closes a stale decision on a later roster or a local return without waiting for the lobby', async () => {
  for (const leave of [f => f.socket.message({type:'state', room:{...f.room, startSerial:8}}), f => f.returnRoom()]) {
    const f = await waitingRoom();
    f.setWait(true);
    const pending = f.service.confirmInputWaitExit();
    leave(f);
    assert.equal(f.status(), undefined);
    assert.equal(f.decisions.getSnapshot(), null);
    assert.equal(await pending, false);
    assert.deepEqual(f.sent(), []);
    f.service.dispose();
  }
});

test('input wait cannot affect a later game or an unsupported room', async () => {
  const legacy = await waitingRoom({supported:false});
  legacy.setWait(true);
  assert.equal(legacy.status(), undefined);
  assert.equal(legacy.service.confirmInputWaitExit(), undefined);
  legacy.service.dispose();
  const f = await waitingRoom();
  f.setWait(true);
  const pending = f.service.confirmInputWaitExit();
  f.decisions.resolve('confirm');
  await flush();
  f.socket.message({type:'state', room:{...f.room, phase:'lobby'}});
  assert.equal(await pending, false);
  f.clock.tick(12000);
  assert.equal(f.sent().length, 1);
  assert.equal(f.status(), undefined);
  f.service.dispose();
});

test('input wait accepts a team exit from another seat once, without a local request', async () => {
  const f = await waitingRoom();
  const report = patch => f.socket.message({type:'state', room:{...f.room, abandonedBy:1, ...patch}});
  report({startSerial:6});
  report({roomInstance:'earlier_room'});
  report({abandonedBy:3});
  assert.deepEqual(f.returns, []);
  report({});
  report({});
  assert.deepEqual(f.returns, [f.run]);
  assert.deepEqual(f.sent(), []);
  f.service.dispose();
});

for (const change of ['retry', 'new seat', 'new run', 'reused room code']) {
  test('a failed reload can finish repairing only in its returned room (' + change + ')', async () => {
    let launch, recovery;
    const f = await joinedRoom({
      async launch(context) {
        if (context.restarting) {launch = context; throw new Error('missing DATA');}
      },
      operationFailed(error, kind, context) {recovery = context;},
    });
    try {
      const {service, sockets, identity} = f, socket = sockets[0], id = identity.lobbyClientId('th06mp');
      const seats = [{clientId:id, loadout:0, ready:true}, {clientId:'other-player', loadout:1, ready:true}];
      const room = roomState(id, {roomInstance:'instance_1234', startSerial:1, phase:'starting', seats});
      socket.message({type:'state', roomDirectory:{runReturn:true, programCheck:true}, room:roomState(id)});
      socket.message({type:'start', serial:1, room});
      await flush();
      socket.message({type:'start', serial:2, room:{...room, startSerial:2, restartFrom:1}});
      await flush();
      assert.deepEqual(socket.sent.filter(m => m.type === 'run-returned'), [{type:'run-returned', serial:2, launchFailed:true}]);
      const lobby = roomState(id, {roomInstance:room.roomInstance, startSerial:2});
      socket.message({type:'state', room:lobby});
      assert.equal(launch.isCurrent(), false);
      assert.equal(recovery.isCurrent(), true);
      assert.equal(service.getSnapshot().preparation.status, 'failed');
      if (change === 'retry') {
        service.retryPreparation(); await flush();
        assert.equal(service.getSnapshot().preparation.status, 'ready');
        assert.equal(f.events.filter(([name]) => name === 'prepare').length, 2);
      } else if (change === 'new seat') {
        socket.message({type:'state', room:{...lobby, seats:[null, lobby.seats[0]]}});
        assert.equal(recovery.isCurrent(), false);
        socket.message({type:'state', room:lobby});
      } else if (change === 'new run') socket.message({type:'state', room:{...lobby, startSerial:3}});
      else {
        service.leave(); service.enterRoom('th06mp', '1234', true);
        assert.equal(recovery.signal.aborted, true);
      }
      assert.equal(recovery.isCurrent(), false);
    } finally {f.service.dispose();}
  });
}

test('room return is pinned to the launched run and original seat; reconnect retries only on the current lobby socket',async()=>{
  const listeners=new Set(),runtime={getSnapshot:()=>({epoch:41}),subscribeRoomReturns(listener){listeners.add(listener);return()=>listeners.delete(listener);}};
  const f=await joinedRoom({runtime:()=>runtime}),id=f.identity.lobbyClientId('th06mp'),socket=f.sockets[0];
  const started=serial=>roomState(id,{startSerial:serial,phase:'starting',seats:[{clientId:id,loadout:0,ready:true},{clientId:'other-player',loadout:1,ready:true}]});
  socket.message({type:'state',roomDirectory:{runReturn:true},room:roomState(id)});
  socket.message({type:'start',serial:7,room:started(7)});await flush();
  const launched=f.events.findLast(([kind])=>kind==='launch')[1],callback=[...listeners][0];assert.ok(callback);
  const returned={epoch:41,launchSerial:1,netplayUrl:launched.runtimeOptions.netplayUrl,player:0,spectator:false};
  for(const override of [{epoch:40},{netplayUrl:returned.netplayUrl.replace('run=7','run=6')},{player:1},{spectator:true}])callback({...returned,...override});
  assert.equal(socket.sent.some(m=>m.type==='run-returned'),false,'another Runtime, run, seat or observer cannot return this run');
  callback(returned);callback(returned);
  assert.deepEqual(socket.sent.filter(m=>m.type==='run-returned'),[{type:'run-returned',serial:7}]);
  socket.close(1006);f.clock.tick(650);const next=f.sockets[1];next.open();
  assert.equal(next.sent.some(m=>m.type==='run-returned'),false,'reconnect waits for capability and run identity');
  next.message({type:'state',roomDirectory:{runReturn:true},room:{...started(7),phase:'running'}});
  assert.deepEqual(next.sent.filter(m=>m.type==='run-returned'),[{type:'run-returned',serial:7}]);
  next.message({type:'state',room:{...started(7),phase:'lobby'}});
  next.message({type:'start',serial:8,room:started(8)});await flush();
  callback(returned);assert.equal(next.sent.filter(m=>m.type==='run-returned').length,1,'old callback cannot return the next run');
  const current=[...listeners][0],nextLaunch=f.events.findLast(([kind])=>kind==='launch')[1];
  assert.notEqual(current,callback);assert.equal(listeners.size,1);
  current({...returned,launchSerial:2,netplayUrl:nextLaunch.runtimeOptions.netplayUrl});
  assert.deepEqual(next.sent.filter(m=>m.type==='run-returned').at(-1),{type:'run-returned',serial:8});
  f.service.leave();assert.equal(listeners.size,0);const sends=next.sent.length;
  current({...returned,netplayUrl:nextLaunch.runtimeOptions.netplayUrl});assert.equal(next.sent.length,sends);
  f.service.dispose();
});

test('room return waits for a supported connection and keeps a disconnected success until reconnect',async()=>{
  let returned;
  const runtime={getSnapshot:()=>({epoch:9}),subscribeRoomReturns(listener){returned=listener;return()=>{};}};
  const f=await joinedRoom({runtime:()=>runtime}),id=f.identity.lobbyClientId('th06mp'),socket=f.sockets[0];
  const room=roomState(id,{startSerial:2,phase:'starting'});
  socket.message({type:'start',serial:2,room});await flush();
  const launch=f.events.findLast(([kind])=>kind==='launch')[1];
  returned({epoch:9,launchSerial:1,netplayUrl:launch.runtimeOptions.netplayUrl,player:0,spectator:false});
  assert.equal(socket.sent.some(m=>m.type==='run-returned'),false,'old Relay does not receive a new protocol action');
  socket.close(1006);f.clock.tick(650);const next=f.sockets[1];next.open();
  next.message({type:'state',roomDirectory:{runReturn:true},room:{...room,phase:'running'}});
  assert.deepEqual(next.sent.filter(m=>m.type==='run-returned'),[{type:'run-returned',serial:2}]);
  f.service.dispose();
});

test('account refresh replaces only the lobby socket and fences late nickname tickets',async()=>{
  let resolveOldTicket;
  const oldTicket=new Promise(resolve=>{resolveOldTicket=resolve;});
  let nicknameCalls=0;
  let oldSignal;
  globalThis.__multiplayerAccountRequest=(path, _body, {signal})=>{
    assert.equal(path,'v1/me/room-nickname');
    nicknameCalls++;
    if (nicknameCalls===1) oldSignal=signal;
    return nicknameCalls===1?oldTicket:Promise.resolve({ticket:'current-ticket'});
  };
  const f=await joinedRoom({isLaunched:()=>true}), oldSocket=f.sockets[0], id=f.identity.lobbyClientId('th06mp');
  try{
    oldSocket.message({type:'state',accountChallenge:'old-challenge',room:roomState(id,{phase:'running',startSerial:11,
      seats:[{clientId:id,name:'A',loadout:0,ready:true},{clientId:'guest123456',name:'B',loadout:1,ready:true}]})});
    assert.equal(nicknameCalls,1);
    f.service.refreshAccount();
    assert.equal(f.sockets.length,2);
    assert.equal(oldSocket.readyState,3);
    assert.equal(oldSignal.aborted,true);
    assert.equal(f.service.getSnapshot().room.code,'1234');
    assert.equal(f.service.getSnapshot().room.phase,'running');
    assert.equal(f.service.getSnapshot().seat,0);
    assert.equal(f.service.getSnapshot().ready,true);
    assert.equal(f.events.some(event=>event[0]==='launch'||event[0]==='check'),false,
      'changing lobby identity does not recreate or check the active Runtime');
    const nextSocket=f.sockets[1];
    nextSocket.open();
    nextSocket.message({type:'state',accountChallenge:'new-challenge',room:roomState(id,{phase:'running',startSerial:11,
      seats:[{clientId:id,name:'A',loadout:0,ready:true},{clientId:'guest123456',name:'B',loadout:1,ready:true}]})});
    await flush();
    assert.equal(nicknameCalls,2);
    assert.ok(nextSocket.sent.some(message=>message.type==='account-nickname'&&message.ticket==='current-ticket'));
    resolveOldTicket({ticket:'late-old-ticket'});
    await flush();
    assert.equal(nextSocket.sent.some(message=>message.type==='account-nickname'&&message.ticket==='late-old-ticket'),false);
    assert.equal(oldSocket.sent.some(message=>message.type==='account-nickname'&&message.ticket==='late-old-ticket'),false);
    assert.equal(f.service.getSnapshot().room.code,'1234');
  }finally{
    globalThis.__multiplayerAccountRequest=undefined;
    f.service.dispose();
  }
});

test.each(['late', 'retry', 'approved'])('room identity follows game and lobby handoffs (%s)', async timing => {
  const requests = [];
  globalThis.__multiplayerAccountRequest = (path, {challenge}, {signal}) => {
    assert.equal(path, 'v1/me/room-nickname');
    return new Promise((resolve, reject) => requests.push({challenge, signal, resolve, reject}));
  };
  const f = await joinedRoom({isLaunched: () => true});
  const lobby = f.sockets[0], id = f.identity.lobbyClientId('th06mp');
  const state = challenge => ({type: 'state', roomHandoff: 1, accountChallenge: challenge,
    room: roomState(id, {phase: 'running', startSerial: 7, roomInstance: 'room_owned'})});
  const nicknames = socket => socket.sent.filter(m => m.type === 'account-nickname').map(m => m.ticket);
  const accept = (before, owner, challenge) => {
    before.message({type: 'room-handoff-ready', owner, serial: 7, ticket: 'a'.repeat(43), expiresAt: Date.now() + 5000});
    const next = f.sockets.at(-1);
    next.open();
    next.message(state(challenge));
    next.message({type: 'room-handoff-result', ok: true, owner, serial: 7});
    return next;
  };
  try {
    const temporary = () => new owner.AccountRequestError('ACCOUNT_API_UNAVAILABLE', 503);
    lobby.message(state('first'));
    if (timing === 'approved') {
      requests[0].resolve({ticket: 'first-response'});
      await flush();
      assert.deepEqual(nicknames(lobby), ['first-response']);
      lobby.message({type: 'nickname-status', name: 'Alice', status: 'approved', registered: true});
    }
    if (timing === 'retry') {
      requests[0].reject(temporary());
      await flush();
    }
    const moving = f.service.transferRoomToGame(7, f.ports.createSocket);
    const game = accept(lobby, 'game', 'second');
    assert(await moving);
    if (timing === 'approved') {
      assert.equal(requests.length, 1, 'Relay transfers the registered identity');
      assert.deepEqual(nicknames(game), []);
      return;
    }
    if (timing === 'late') requests[0].resolve({ticket: 'first-response'});
    await flush();
    assert.deepEqual(nicknames(game), [], 'do not send an old lobby reply to the game connection');
    assert.deepEqual(requests.map(r => r.challenge), ['first', 'second']);
    assert(requests[0].signal.aborted);
    game.message(state('second'));
    if (timing === 'retry') {
      for (let n = 1; n <= 3; ++n) {
        requests[n].reject(temporary());
        await flush();
        f.clock.tick(2000);
        await flush();
      }
      assert.deepEqual(requests.map(r => r.challenge), ['first', 'second', 'second', 'second']);
      return;
    }
    const returning = f.service.restoreRoomOwner(7, true);
    const back = accept(game, 'lobby', 'third');
    await returning;
    assert.deepEqual(requests.map(r => r.challenge), ['first', 'second', 'third']);
    assert(requests[1].signal.aborted);
    requests[2].resolve({ticket: 'third-response'});
    requests[1].resolve({ticket: 'second-response'});
    await flush();
    assert.deepEqual(nicknames(lobby), []);
    assert.deepEqual(nicknames(game), []);
    assert.deepEqual(nicknames(back), ['third-response']);
  } finally {
    globalThis.__multiplayerAccountRequest = undefined;
    f.service.dispose();
  }
});

test('room identity recovers from a temporary account API failure on the same connection', async () => {
  const challenges = [];
  globalThis.__multiplayerAccountRequest = (path, {challenge}) => {
    assert.equal(path, 'v1/me/room-nickname');
    challenges.push(challenge);
    if (challenges.length === 1) throw new owner.AccountRequestError('ACCOUNT_API_UNAVAILABLE', 503);
    return {ticket:'room-ticket'};
  };
  const f = await joinedRoom();
  const socket = f.sockets[0];
  const state = {type:'state', accountChallenge:'room-challenge', room:roomState(f.identity.lobbyClientId('th06mp'))};
  try {
    socket.message(state);
    await flush();
    socket.message(state);
    assert.deepEqual(challenges, ['room-challenge']);
    f.clock.tick(1000);
    await flush();
    assert.deepEqual(challenges, ['room-challenge', 'room-challenge']);
    assert.deepEqual(socket.sent.filter(message => message.type === 'account-nickname'), [{type:'account-nickname', ticket:'room-ticket'}]);
    assert.equal(f.sockets.length, 1);
    assert.equal(f.service.getSnapshot().seat, 0);
  } finally {
    delete globalThis.__multiplayerAccountRequest;
    f.service.dispose();
  }
});

test.each([401, 503])('room identity stops retrying after denial or disconnect (%s)', async status => {
  let requests = 0, pendingSignal;
  globalThis.__multiplayerAccountRequest = (_path, _body, {signal}) => {
    pendingSignal = signal;
    requests++;
    throw new owner.AccountRequestError(status === 401 ? 'SIGN_IN_REQUIRED' : 'ACCOUNT_API_UNAVAILABLE', status);
  };
  const f = await joinedRoom();
  try {
    f.sockets[0].message({type:'state', accountChallenge:'room-challenge', room:roomState(f.identity.lobbyClientId('th06mp'))});
    await flush();
    if (status === 503) {
      // A destroyed game document may never dispatch its socket close event.
      f.sockets[0].close = () => {};
      f.service.pageHide();
      assert(pendingSignal.aborted);
    }
    f.clock.tick(2000);
    await flush();
    assert.equal(requests, 1);
  } finally {
    delete globalThis.__multiplayerAccountRequest;
    f.service.dispose();
  }
});

test('room program versions refresh before readiness and pin the agreed generation into transport', async () => {
  let local, localProgress;
  const preparation = preparationFixture({
    prepareProgram: () => preparation.emit({active: [{loaded: 2, total: 5}]}),
  });
  const f = await joinedRoom({
      prepareResources: async (context, report) => {
        const result = await preparation.service.prepare(context, report);
        if (local) localProgress = local.getSnapshot().preparation;
        return result?.agreement;
      },
    }),
    socket = f.sockets[0],
    id = f.identity.lobbyClientId('th06mp');
  socket.message({ type: 'state', roomDirectory: { runtimeVersions: true }, room: roomState(id) });
  const beforeReady = socket.sent.length;
  local = f.service;
  await f.service.toggleReady();
  assert.equal(localProgress.status, 'preparing');
  assert.equal(localProgress.percent, 40);
  assert.equal(
    socket.sent.slice(beforeReady).some((m) => m.type === 'resources-changed' || m.type === 'resource-progress' && m.status !== 'ready'),
    false,
    'rechecking an already prepared program must not invalidate other players readiness',
  );
  assert.equal(preparation.events.filter(([type]) => type === 'runtime').length, 2, 'ready rechecks the current publication after lobby precache');
  assert.equal(socket.sent.findLast((m) => m.type === 'set-ready').runtimeGeneration, hash);
  const seats = [
    { clientId: id, loadout: 0, ready: true, runtimeGeneration: hash },
    { clientId: 'guest12345', loadout: 1, ready: true, runtimeGeneration: 'b'.repeat(64) },
  ];
  socket.message({ type: 'state', room: roomState(id, { seats }) });
  assert.equal(f.service.getSnapshot().canStart, false);
  seats[1].runtimeGeneration = hash;
  socket.message({ type: 'state', room: roomState(id, { seats }) });
  assert.equal(f.service.getSnapshot().canStart, true);
  socket.message({
    type: 'start',
    serial: 1,
    room: roomState(id, { seats, phase: 'starting', startSerial: 1, runtimeGeneration: hash }),
  });
  await flush();
  const launch = f.events.find(([kind]) => kind === 'launch');
  assert.ok(launch);
  assert.equal(new URL(launch[1].runtimeOptions.netplayUrl).searchParams.get('runtimeGeneration'), hash);
  socket.message({ type: 'state', room: roomState(id, { seats, startSerial: 1 }) });
  assert.equal(
    f.service.getSnapshot().room.runtimeGeneration,
    undefined,
    'next lobby cannot retain the last run identity',
  );
  f.service.dispose();
});

for (const matches of [false, true])
  test(`late spectator admission requires the running match program: matches=${matches}`, async () => {
    const localGeneration = matches ? hash : 'b'.repeat(64);
    const f = roomFixture({ prepareResources: async () => ({ runtimeGeneration: localGeneration }) });
    const invite = owner.encodeRoomInvite({ g: 'th06mp', r: '1234', a: 'join', s: true });
    f.service.restoreInvite('https://launcher.invalid/?j=' + invite, 'th06mp');
    await flush();
    const socket = f.sockets[0];
    socket.open();
    const room = roomState('other-host', {
      phase: 'playing',
      startSerial: 4,
      spectatorTimeline: true,
      runtimeGeneration: hash,
    });
    socket.message({ type: 'state', roomDirectory: { runtimeVersions: true }, room });
    await flush();
    socket.message({ type: 'spectator-start', serial: 4, room });
    await flush();
    assert.equal(
      f.events.some(([kind]) => kind === 'launch'),
      matches,
    );
    if (matches)
      assert.equal(
        new URL(f.events.find(([kind]) => kind === 'launch')[1].runtimeOptions.netplayUrl).searchParams.get(
          'runtimeGeneration',
        ),
        hash,
      );
    else {
      assert.equal(
        f.events.find(([kind]) => kind === 'operation-error')[2].message,
        'multiplayer.runtimeVersionMismatch',
      );
      assert.equal(f.service.getSnapshot().room.code, '1234');
      assert.equal(f.service.getSnapshot().spectatorRequested, true);
    }
    f.service.dispose();
  });

test('repeated Ready while verifying cannot restore readiness after the player cancels', async () => {
  const {service, ports, sockets: [socket], identity} = await joinedRoom();
  const checks = [];
  ports.prepareResources = () => new Promise(resolve => checks.push(resolve));
  try {
    const first = service.toggleReady();
    await flush();
    const second = service.toggleReady();
    await flush();
    checks[0]();
    await first;
    assert.equal(service.getSnapshot().ready, true);
    await service.toggleReady();
    checks[1]?.();
    await second;
    assert.deepEqual(socket.sent.filter(m => m.type === 'set-ready').map(m => m.ready), [true, false]);
    const id = identity.lobbyClientId('th06mp');
    const seats = [
      {clientId: id, loadout: 0, ready: true},
      {clientId: 'guest12345', loadout: 1, ready: true},
    ];
    socket.message({type: 'state', room: roomState(id, {seats})});
    assert.equal(service.getSnapshot().ready, false);
    assert.equal(service.getSnapshot().canStart, false);
    assert.equal(service.getSnapshot().room.seats[0].ready, false);
    seats[0].ready = false;
    socket.message({type: 'state', room: roomState(id, {seats})});
    ports.prepareResources = async () => {};
    await service.toggleReady();
    assert.equal(socket.sent.at(-1).ready, true);
  } finally {
    service.dispose();
  }
});

test('only the current seat and connection can confirm readiness after a delayed check', async () => {
  const f = await joinedRoom();
  const {service, ports, sockets, identity} = f;
  const self = {clientId: identity.lobbyClientId('th06mp'), loadout: 0};
  const sync = seats => sockets.at(-1).message({type: 'state', room: roomState(self.clientId, {seats})});
  try {
    for (const event of ['move', 'back', 'reconnect']) {
      let finish;
      ports.prepareResources = () => new Promise(resolve => {finish = resolve;});
      sync([self, null]);
      const pending = service.toggleReady();
      await flush();
      if (event === 'reconnect') {
        sockets.at(-1).close(1006);
        service.reconnect();
        sockets.at(-1).open();
        sync([self, null]);
      } else {
        await service.takeSeat(1);
        assert.equal(sockets.at(-1).sent.at(-1).type, 'take-seat');
        if (event === 'back') {
          sync([null, self]);
          sync([self, null]);
        }
      }
      finish();
      await pending;
      assert.equal(sockets.some(socket => socket.sent.some(message => message.type === 'set-ready' && message.ready)), false, event);
    }
    ports.prepareResources = async () => {};
    await service.toggleReady();
    assert.equal(sockets.at(-1).sent.at(-1).ready, true);
  } finally {
    service.dispose();
  }
});

test('a seat handoff blocks late readiness but a declined switch leaves the existing choice alone', async () => {
  for (const decision of ['waiting', 'declined']) {
    let settle;
    const {service, ports, sockets: [socket]} = await joinedRoom({
      beforeRoleChange: () => new Promise(resolve => {settle = resolve;}),
    });
    try {
      let finish;
      ports.prepareResources = () => new Promise(resolve => {finish = resolve;});
      const pending = service.toggleReady();
      await flush();
      const role = service.spectate();
      await flush();
      if (decision === 'declined') {
        settle(false);
        await role;
      }
      finish();
      await pending;
      if (decision === 'waiting') {
        settle(true);
        await role;
      }
      assert.deepEqual(socket.sent.filter(message => ['set-ready', 'spectate'].includes(message.type))
        .map(message => message.type === 'spectate' ? 'spectate' : message.ready), decision === 'waiting' ? ['spectate'] : [true]);
    } finally {
      service.dispose();
    }
  }
});

test('an obsolete check cannot fail a later verified Ready on the same seat', async () => {
  const {service, ports, sockets: [socket], identity} = await joinedRoom();
  try {
    let fail;
    ports.prepareResources = () => new Promise((_, reject) => { fail = reject; });
    const obsolete = service.toggleReady();
    await flush();
    const self = {clientId: identity.lobbyClientId('th06mp'), loadout: 0};
    for (const seats of [[null, self], [self, null]]) socket.message({type: 'state', room: roomState(self.clientId, {seats})});
    ports.prepareResources = async () => {};
    await service.toggleReady();
    fail(Error('obsolete check failed'));
    await obsolete;
    assert.equal(service.getSnapshot().preparation.status, 'ready');
    assert.equal(service.getSnapshot().ready, true);
    assert.deepEqual(socket.sent.filter(m => m.type === 'set-ready').map(m => m.ready), [true]);
  } finally {
    service.dispose();
  }
});

test('room program versions block old relay readiness and failed preparation launch', async () => {
  const old = await joinedRoom({ prepareResources: async () => ({ runtimeGeneration: hash }) });
  await old.service.toggleReady();
  assert.equal(old.service.getSnapshot().ready, false);
  assert.equal(
    old.events.some(([kind, value]) => kind === 'notify' && value === 'multiplayer.runtimeRelayUpgrade'),
    true,
  );
  assert.equal(
    old.sockets[0].sent.some((m) => m.type === 'set-ready' && m.ready),
    false,
  );
  old.service.dispose();
  const failed = await joinedRoom({
    prepareResources: async () => {
      throw new Error('new program incomplete');
    },
  });
  await failed.service.toggleReady();
  await failed.service.launch();
  assert.equal(failed.service.getSnapshot().ready, false);
  assert.equal(
    failed.events.some(([kind]) => kind === 'launch'),
    false,
  );
  failed.service.dispose();
});

test('host spectator moves bind the target, wait for relay state and preserve membership', async () => {
  const f = await joinedRoom(),
    socket = f.sockets[0],
    id = f.identity.lobbyClientId('th06mp');
  const seats = [
    { clientId: id, name: 'A', loadout: 0, ready: true },
    { clientId: 'guest12345', name: 'B', loadout: 1, ready: true },
  ];
  const receive = (patch) => socket.message({ type: 'state', room: roomState(id, { seats, ...patch }) });
  receive({});
  f.service.movePlayerToSpectator(1, 'old_client');
  f.service.movePlayerToSpectator(0, id);
  assert.ok(!socket.sent.some((m) => m.type === 'move-player-to-spectator'));
  f.service.movePlayerToSpectator(1, 'guest12345');
  assert.deepEqual(socket.sent.at(-1), { type: 'move-player-to-spectator', seat: 1, clientId: 'guest12345' });
  assert.equal(f.service.getSnapshot().room.seats[1].clientId, 'guest12345', 'only relay state changes the seat');
  const count = socket.sent.length;
  receive({ phase: 'running' });
  f.service.movePlayerToSpectator(1, 'guest12345');
  receive({ seats: [seats[0], { ...seats[1], offline: true }] });
  f.service.movePlayerToSpectator(1, 'guest12345');
  receive({ seats: [{ ...seats[0], clientId: 'other_host' }, seats[1]] });
  f.service.movePlayerToSpectator(1, 'guest12345');
  assert.equal(socket.sent.length, count, 'running, offline and non-host moves are rejected locally');
  receive({ seats: [seats[0], { ...seats[1], clientId: id }], spectators: [] });
  receive({ seats: [{ ...seats[0], clientId: 'other_host' }, null], spectators: [{ clientId: id, name: 'A' }] });
  assert.equal(f.service.getSnapshot().seat, null);
  assert.equal(f.service.getSnapshot().spectatorRequested, true);
  assert.equal(f.service.getSnapshot().ready, false);
  assert.equal(f.service.getSnapshot().connected, true);
  f.service.dispose();
});

test('legacy room wire minimizes names until the server advertises moderation and normalizes challenge/prank', async () => {
  const fixture = await joinedRoom(),
    { service, sockets, identity } = fixture,
    socket = sockets[0];
  assert.equal(socket.sent.find((message) => message.type === 'take-seat').name, 'A');
  service.setDisplayName('Beatrice');
  assert.equal(service.getSnapshot().displayName, 'Beatrice');
  assert.equal(socket.sent.findLast((message) => message.type === 'set-name').name, 'B');
  service.standUp();
  service.spectate();
  assert.equal(socket.sent.findLast((message) => message.type === 'spectate').name, 'B');
  service.sendControl({ type: 'set-name', name: 'Charlie' });
  assert.equal(socket.sent.at(-1).name, 'C');
  socket.message({
    type: 'state',
    room: roomState(identity.lobbyClientId('th06mp'), { challengeMode: true, prankMode: true }),
  });
  assert.equal(service.getSnapshot().room.challengeMode, true);
  assert.equal(service.getSnapshot().room.prankMode, false);
  const runtime = service.runtimeOptions();
  assert.equal(runtime.netplayChallengeMode, true);
  assert.equal(
    Object.hasOwn(runtime, 'netplayAdonisMode'),
    false,
    'TH06 must not receive measured-title-only arguments',
  );
  assert.equal(Object.hasOwn(runtime, 'netplayPredictionReserve'), false);
  assert.equal(new URL(runtime.netplayUrl).searchParams.get('member'), 'member123456');
  service.dispose();
});

for (const event of ['same turn', 'waiting', 'prior acknowledgement', 'target occupied', 'old target occupied', 'cancel', 'disconnect', 'leave']) {
  test('the latest available TH08 seat owns the pending handoff: ' + event, async () => {
    let release, checks = 0;
    const {service, sockets, identity, ports} = roomFixture();
    const self = {clientId: identity.lobbyClientId('th08mp'), loadout: 0};
    const peer = {clientId: 'other12345', loadout: 1};
    service.enterRoom('th08mp', '1234', false);
    const socket = sockets[0];
    const sync = (seats = [self, null, null]) => socket.message({type: 'state',
      room: roomState(self.clientId, {playerCount: 3, roomInstance: 'three_seats', seats})});
    try {
      socket.open();
      sync();
      await flush();
      if (event === 'prior acknowledgement') await service.takeSeat(1);
      ports.beforeRoleChange = () => new Promise(resolve => {checks++; release = resolve;});
      const first = service.takeSeat(event === 'prior acknowledgement' ? 2 : 1);
      if (event !== 'same turn') await flush();
      const latest = event === 'prior acknowledgement' ? undefined : service.takeSeat(2);
      await flush();
      assert.equal(checks, 1, 'share the preparation already in progress');
      await service.toggleReady();
      assert.equal(service.getSnapshot().seat, 0, 'a request cannot move the player before Relay replies');
      if (event === 'prior acknowledgement') sync([null, self, null]);
      if (event === 'target occupied') {sync([self, null, peer]); sync();}
      if (event === 'old target occupied') sync([self, peer, null]);
      if (event === 'disconnect') {socket.close(1006); service.reconnect(); sockets[1].open();}
      if (event === 'leave') {service.leave(); service.enterRoom('th08mp', '1234', false); sockets[1].open();}
      release(event !== 'cancel');
      await Promise.all([first, latest]);
      if (event === 'prior acknowledgement') {
        socket.message({type: 'error', error: 'P3 已被占用'});
        sync([null, self, peer]);
        sync([null, self, null]);
        assert.equal(service.getSnapshot().seat, 1, 'a rejected P3 must not retry when the peer leaves');
      }
      const moves = sockets.flatMap(s => s.sent.filter(m => m.type === 'take-seat').map(m => m.seat));
      assert.deepEqual(moves, event === 'prior acknowledgement' ? [1, 2] :
        ['waiting', 'same turn', 'old target occupied'].includes(event) ? [2] : []);
      assert.equal(socket.sent.some(m => m.type === 'set-ready'), false);
    } finally {
      service.dispose();
    }
  });
}

for (const event of [
  'both replies', 'between replies', 'P3 rejected', 'P2 occupied', 'cancel', 'disconnect', 'leave', 'start',
  'movement cancelled', 'movement pending', 'movement confirmed',
]) {
  test('TH08 P2 then P3 then P2 keeps the last valid choice across earlier replies: ' + event, async () => {
    const {service, sockets, identity, ports, decisions, settings} = roomFixture();
    const id = identity.lobbyClientId('th08mp');
    const self = {clientId: id, loadout: 0}, peer = {clientId: 'other12345', loadout: 1};
    service.enterRoom('th08mp', '1234', false);
    const socket = sockets[0];
    const sync = (seats, extra) => socket.message({type: 'state', room: roomState(id, {
      playerCount: 3, roomInstance: 'three_seats', settingsVersion: 3, seats, ...extra,
    })});
    const moves = () => sockets.flatMap(s => s.sent.filter(m => m.type === 'take-seat').map(m => m.seat + 1));
    try {
      socket.open();
      sync([self, null, null]);
      await service.takeSeat(1);
      await service.takeSeat(2);
      assert.deepEqual(moves(), [2, 3]);
      let release;
      ports.beforeRoleChange = () => new Promise(resolve => {release = resolve;});
      const last = service.takeSeat(1);
      await flush();
      sync([null, self, null]);
      sync([null, self, null]);
      assert.equal(service.getSnapshot().seat, 1);
      if (event === 'between replies') {
        release(true);
        await last;
      }
      if (event === 'P3 rejected') {
        socket.message({type: 'error', error: 'P3 已被占用'});
        sync([null, self, peer]);
        sync([null, self, null]);
      } else {
        sync([null, null, self]);
        sync([null, null, self]);
      }
      if (event === 'both replies') {
        sync([null, peer, self], {settingsVersion: 2});
        sync([null, peer, self], {roomInstance: 'another_room'});
      }
      if (event === 'P2 occupied') {sync([null, peer, self]); sync([null, null, self]);}
      if (event === 'disconnect') {socket.close(1006); service.reconnect(); sockets[1].open();}
      if (event === 'leave') {service.leave(); service.enterRoom('th08mp', '4321', false); sockets[1].open();}
      if (event === 'start') sync([null, null, self], {startSerial: 1, phase: 'starting'});
      if (event.startsWith('movement')) {
        settings.touchMovementMode = 'touch-unlimited';
        sync([null, null, self], {disableCheatMovement: true});
        assert.ok(decisions.getSnapshot());
        if (event !== 'movement cancelled') {
          release(true);
          await flush();
          assert.deepEqual(moves(), [2, 3], 'no seat changes behind the movement dialog');
        }
        decisions.resolve(event === 'movement confirmed' ? 'confirm' : 'cancel');
        await flush();
      }
      if (!['between replies', 'movement pending', 'movement confirmed'].includes(event)) release(event !== 'cancel');
      await last;
      const accepted = ['both replies', 'between replies', 'movement confirmed'].includes(event);
      assert.deepEqual(moves(), accepted ? [2, 3, 2] : [2, 3]);
      if (accepted) {
        assert.equal(service.getSnapshot().seat, 2, 'only the final Relay reply can move us back');
        sync([null, self, null]);
        assert.equal(service.getSnapshot().seat, 1);
      }
      if (event === 'P3 rejected') assert.equal(service.getSnapshot().seat, 1);
      assert.equal(sockets.some(s => s.sent.some(m => m.type === 'set-ready')), false);
    } finally {
      service.dispose();
    }
  });
}

test('a movement confirmation keeps its own seat and blocks a second choice behind the dialog', async () => {
  const {service, sockets, decisions, settings} = roomFixture();
  settings.touchMovementMode = 'touch-unlimited';
  service.enterRoom('th08mp', '1234', false);
  const socket = sockets[0];
  try {
    socket.open();
    socket.message({type: 'state', room: roomState('host_1234', {playerCount: 3, disableCheatMovement: true})});
    const first = service.takeSeat(1);
    assert.ok(decisions.getSnapshot());
    await service.takeSeat(2);
    assert.equal(socket.sent.some(m => m.type === 'take-seat'), false);
    decisions.resolve('confirm');
    await first;
    assert.deepEqual(socket.sent.filter(m => m.type === 'take-seat').map(m => m.seat), [1]);
  } finally {
    service.dispose();
  }
});

test('a delayed seat switch ends when its connection, role or target is replaced', async () => {
  for (const event of ['same', 'connection', 'role', 'target']) {
    const {service, sockets, identity, ports} = await joinedRoom();
    const self = {clientId: identity.lobbyClientId('th06mp'), loadout: 0};
    const other = {clientId: 'other12345', loadout: 1};
    const sync = seats => sockets.at(-1).message({type: 'state', room: roomState(self.clientId, {seats})});
    try {
      let release;
      ports.beforeRoleChange = () => new Promise(resolve => {release = resolve;});
      const pending = service.takeSeat(1);
      await flush();
      if (event === 'connection') {
        service.refreshAccount();
        sockets.at(-1).open();
      }
      if (event === 'role') sync([null, self]);
      if (event === 'target') sync([self, other]);
      sync([self, null]);
      const moves = () => sockets.flatMap(socket => socket.sent.filter(m => m.type === 'take-seat').map(m => m.seat));
      const before = moves();
      if (event !== 'same') {
        ports.beforeRoleChange = async () => true;
        await service.takeSeat(1);
        assert.deepEqual(moves(), [...before, 1], event);
      }
      release(true);
      await pending;
      assert.deepEqual(moves(), [...before, 1], event);
    } finally {
      service.dispose();
    }
  }
});

test('room take-seat commits only relay snapshot, and stale movement confirmation cannot seat in successor', async () => {
  const fixture = roomFixture(),
    { service, sockets, identity, decisions, settings } = fixture;
  service.enterRoom('th06mp', '1234', false);
  await flush();
  const socket = sockets[0];
  socket.open();
  socket.message({ type: 'state', room: roomState('otherhost123') });
  await service.takeSeat(1);
  assert.equal(service.getSnapshot().seat, null);
  assert.equal(socket.sent.at(-1).type, 'take-seat');
  socket.message({
    type: 'state',
    room: roomState('otherhost123', {
      seats: [
        { clientId: 'otherhost123', name: 'H', loadout: 0 },
        { clientId: identity.lobbyClientId('th06mp'), name: 'A', loadout: 1 },
      ],
    }),
  });
  assert.equal(service.getSnapshot().seat, 1);
  service.standUp();
  settings.touchMovementMode = 'touch-unlimited';
  socket.message({ type: 'state', room: roomState('otherhost123', { disableCheatMovement: true }) });
  const before = socket.sent.length,
    pending = service.takeSeat(1);
  assert.ok(decisions.getSnapshot());
  service.leave();
  assert.equal(decisions.getSnapshot(), null);
  service.enterRoom('th06mp', '1234', false);
  const next = sockets[1];
  next.open();
  next.message({ type: 'state', room: roomState('otherhost123', { disableCheatMovement: true }) });
  const retry = service.takeSeat(1);
  assert.ok(decisions.getSnapshot());
  await pending;
  assert.equal(socket.sent.length, before);
  assert.equal(settings.touchMovementMode, 'touch-unlimited');
  decisions.resolve('secondary');
  await retry;
  assert.equal(settings.touchMovementMode, 'joystick');
  assert.deepEqual(next.sent.filter(packet => packet.type === 'take-seat').map(packet => packet.seat), [1]);
  service.dispose();
});

test('movement cannot change settings after another player takes the seat or the lobby disconnects', async () => {
  const {service, sockets, settings, decisions} = roomFixture();
  settings.touchMovementMode = 'touch-unlimited';
  service.enterRoom('th06mp', '1234', false);
  const socket = sockets[0];
  socket.open();
  const host = {clientId: 'otherhost123', name: 'A', loadout: 0};
  const update = peer => socket.message({type: 'state', room: roomState(host.clientId, {
    disableCheatMovement: true, seats: [host, peer],
  })});
  update(null);
  const first = service.takeSeat(1);
  assert.ok(decisions.getSnapshot());
  update({clientId: 'guest12345', name: 'B', loadout: 1});
  assert.equal(decisions.getSnapshot(), null);
  update(null);
  const second = service.takeSeat(1);
  assert.ok(decisions.getSnapshot());
  socket.close(1006);
  assert.equal(decisions.getSnapshot(), null);
  decisions.resolve('confirm');
  await Promise.all([first, second]);
  assert.equal(settings.touchMovementMode, 'touch-unlimited');
  assert.equal(socket.sent.some(packet => packet.type === 'take-seat'), false);
  service.dispose();
});

test('a room removal belongs to one host, connection and continuous membership of the selected target', async () => {
  for (const type of ['remove-player', 'remove-spectator']) {
    const {service, sockets, decisions, identity} = await joinedRoom();
    const host = {clientId: identity.lobbyClientId('th06mp'), name: 'A', loadout: 0};
    const peer = {clientId: 'guest12345', name: 'B', loadout: 1};
    const update = patch => sockets.at(-1).message({type: 'state', room: roomState(host.clientId, {
      startSerial: service.getSnapshot().startSerial,
      seats: [host, type === 'remove-player' ? peer : null],
      spectators: type === 'remove-spectator' ? [peer] : [],
      ...patch,
    })});
    const remove = () => type === 'remove-player' ? service.removePlayer(1) : service.removeSpectator(peer.clientId);
    update();
    const otherHost = {...host, clientId: 'otherhost123'};
    for (const change of [
      {seats: [host, null], spectators: []},
      {phase: 'running', startSerial: 1},
      {seats: [otherHost, type === 'remove-player' ? peer : null]},
    ]) {
      const pending = remove();
      assert.ok(decisions.getSnapshot());
      update(change);
      assert.equal(decisions.getSnapshot(), null);
      update();
      decisions.resolve('confirm');
      await pending;
    }
    const old = remove();
    decisions.resolve('confirm');
    service.refreshAccount();
    sockets.at(-1).open();
    update();
    await old;
    assert.equal(sockets.some(socket => socket.sent.some(packet => packet.type === type)), false);
    const current = remove();
    update({difficulty: 2});
    assert.ok(decisions.getSnapshot());
    decisions.resolve('confirm');
    await current;
    assert.deepEqual(sockets.at(-1).sent.filter(packet => packet.type === type), [
      type === 'remove-player' ? {type, seat: 1, clientId: peer.clientId} : {type, clientId: peer.clientId},
    ]);
    service.dispose();
  }
});

test('movement consent follows the starting round through reconnect but ends on return or cancellation', async () => {
  for (const event of ['running', 'lobby', 'reconnect', 'cancel']) {
    const {service, sockets, identity, decisions, settings, events} = await joinedRoom();
    settings.touchMovementMode = 'touch-unlimited';
    const id = identity.lobbyClientId('th06mp');
    const starting = roomState(id, {
      startSerial: 7, phase: 'starting', disableCheatMovement: true,
      seats: [{clientId: id, loadout: 0, ready: true}, {clientId: 'guest12345', loadout: 1, ready: true}],
    });
    sockets[0].message({type: 'start', serial: 7, room: starting});
    await flush();
    assert.ok(decisions.getSnapshot());
    if (event === 'reconnect') {
      sockets[0].close(1006);
      assert.equal(decisions.getSnapshot(), null);
      await flush();
      service.reconnect();
      sockets.at(-1).open();
    }
    if (event === 'cancel') {
      decisions.resolve('cancel');
      await flush();
    }
    const phase = event === 'lobby' || event === 'running' ? event : 'starting';
    sockets.at(-1).message({type: 'state', room: {...starting, phase}});
    await flush();
    const allowed = event === 'running' || event === 'reconnect';
    assert.equal(!!decisions.getSnapshot(), allowed, event);
    decisions.resolve('confirm');
    await flush();
    assert.equal(settings.touchMovementMode, allowed ? 'touch' : 'touch-unlimited', event);
    assert.deepEqual(events.filter(([kind]) => kind === 'launch').map(([, input]) => input.snapshot.startSerial),
      allowed ? [7] : [], event);
    service.dispose();
  }
});

test('room restores created directory session and dispose preserves reload storage', async () => {
  const fixture = roomFixture(),
    { service, sessions, session } = fixture;
  sessions.save('th06mp', {
    room: {
      code: '4321',
      playerCount: 2,
      difficulty: 2,
      created: true,
      visibility: 'private',
      disableCheatMovement: true,
    },
    seat: 0,
    ready: true,
    spectatorRequested: false,
    roomSettingsOpen: true,
  });
  const token = owner.encodeRoomInvite({ g: 'th06mp', r: '4321', f: true, a: 'create', p: 2, d: 1 });
  assert.equal(service.restoreInvite(`https://launcher.invalid/?j=${token}`), true);
  const socket = fixture.sockets[0];
  const request = new URL(socket.url).searchParams;
  assert.equal(request.get('intent'), 'create');
  assert.equal(request.get('visibility'), 'private');
  assert.equal(request.get('difficulty'), '2');
  socket.open();
  assert.equal(socket.sent.some(message => message.type === 'settings'), false);
  assert.equal(service.getSnapshot().room.difficulty, 2);
  assert.equal(service.getSnapshot().seat, 0);
  assert.equal(service.getSnapshot().ready, false);
  assert.equal(request.get('resetReady'), '1');
  assert.equal(service.getSnapshot().roomSettingsOpen, true);
  service.dispose();
  assert.ok(session.getItem(owner.multiplayerRoomSessionStorageKey('th06mp')));
});

for (const product of ['th08mp', 'th09mp', 'th10mp']) {
  test(`${product} ignores a stale roster and mismatched start before changing room capabilities`, async () => {
    const {service, sockets, identity, events} = roomFixture();
    service.enterRoom(product, '1234', false);
    const socket = sockets[0], id = identity.lobbyClientId(product);
    socket.open();
    const current = roomState(id, {roomInstance: 'first_room', phase: 'running', startSerial: 5});
    const older = roomState('host', {roomInstance: 'first_room', phase: 'lobby', startSerial: 4, difficulty: 0});
    socket.message({type: 'state', room: current});
    await flush();
    const before = service.getSnapshot();
    for (const incoming of [
      {type: 'state', roomNames: true, room: older},
      {type: 'state', roomNames: true, room: {...older, startSerial: '6'}},
      {type: 'state', roomNames: true, room: {...older, startSerial: undefined}},
      {type: 'state', roomNames: true, room: {...older, startSerial: 5, phase: 'starting'}},
      {type: 'start', serial: 6, room: current},
      {type: 'start', serial: '6', room: {...current, startSerial: 6}},
      {type: 'start', serial: 6, room: {...current, startSerial: 6, phase: 'lobby'}},
    ]) {
      socket.message(incoming);
      await flush();
      assert.equal(service.getSnapshot(), before, JSON.stringify(incoming));
    }
    assert.deepEqual(events.filter(([kind]) => kind === 'launch'), []);
    service.dispose();
  });
}

test('a finished run stays closed across reconnect and only the next launch takes the seat', async () => {
  const {service, sockets, clock, identity, events} = roomFixture();
  service.enterRoom('th09mp', '1234', false);
  const id = identity.lobbyClientId('th09mp');
  const closed = roomState(id, {roomInstance: 'first_room', phase: 'lobby', startSerial: 5});
  const starting = {...closed, phase: 'starting'};
  sockets[0].open();
  sockets[0].message({type: 'state', room: closed});
  sockets[0].close(1006);
  clock.tick(650);
  const socket = sockets[1];
  socket.open();
  socket.message({type: 'state', room: starting});
  socket.message({type: 'start', serial: 5, room: starting});
  await flush();
  assert.equal(service.getSnapshot().room.phase, 'lobby');
  assert.equal(socket.sent.some(message => message.type === 'take-seat'), false);
  assert.equal(events.some(([kind]) => kind === 'launch'), false);
  socket.message({type: 'state', room: closed});
  assert.equal(socket.sent.filter(message => message.type === 'take-seat').length, 1);
  socket.message({type: 'start', serial: 6, room: {...starting, startSerial: 6}});
  await flush();
  assert.deepEqual(events.filter(([kind]) => kind === 'launch').map(([, c]) => c.snapshot.startSerial), [6]);
  service.dispose();
});

test('a late spectator admission cannot reopen a finished room while its observer stays seated', async () => {
  const {service, sockets, identity, events} = roomFixture();
  service.enterRoom('th10mp', '1234', false);
  const socket = sockets[0];
  socket.open();
  const observer = {clientId: identity.lobbyClientId('th10mp'), name: 'Viewer'};
  const closed = roomState('host', {roomInstance: 'first_room', spectators: [observer], startSerial: 3});
  socket.message({type: 'state', room: closed});
  assert.equal(service.getSnapshot().spectatorRequested, true);
  for (const type of ['spectator-waiting', 'spectator-start'])
    socket.message({type, serial: 3, room: {...closed, phase: 'running', spectatorTimeline: true}});
  await flush();
  assert.equal(service.getSnapshot().room.phase, 'lobby');
  assert.equal(events.some(([kind]) => kind === 'launch'), false);
  service.dispose();
});

test('a slow previous preparation cannot consume the next one-shot start', async () => {
  let finish;
  const resources = new Promise(resolve => { finish = resolve; });
  const {service, sockets, identity, events} = roomFixture({prepareResources: () => resources});
  service.enterRoom('th08mp', '1234', false);
  const socket = sockets[0], id = identity.lobbyClientId('th08mp');
  socket.open();
  const starting = roomState(id, {roomInstance: 'first_room', phase: 'starting', startSerial: 1});
  socket.message({type: 'state', room: starting});
  await flush();
  assert.equal(service.getSnapshot().launchBusy, true);
  socket.message({type: 'state', room: {...starting, phase: 'lobby'}});
  socket.message({type: 'start', serial: 2, room: {...starting, startSerial: 2}});
  finish();
  await flush();
  assert.deepEqual(events.filter(([kind]) => kind === 'launch').map(([, c]) => c.snapshot.startSerial), [2]);
  assert.equal(service.getSnapshot().launchBusy, false);
  service.dispose();
});

for (const outcome of ['running', 'returned', 'left']) {
  test(`a queued launch after a slow room handoff follows the latest seat and run (${outcome})`, async () => {
    let finish;
    const slow = new Promise(resolve => { finish = resolve; });
    const launches = [];
    const {service, sockets, identity, events} = roomFixture({
      async launch(context) {
        launches.push(context);
        if (launches.length === 1) {
          await slow;
          throw new Error('superseded launch');
        }
      },
    });
    service.enterRoom('th10mp', '1234', false);
    const socket = sockets[0], id = identity.lobbyClientId('th10mp');
    socket.open();
    const starting = roomState(id, {roomInstance: 'first_room', phase: 'starting', startSerial: 1});
    const second = {...starting, startSerial: 2};
    socket.message({type: 'state', room: starting});
    await flush();
    assert.equal(launches.length, 1);
    socket.message({type: 'state', room: {...starting, phase: 'running'}});
    assert.equal(launches[0].isCurrent(), true);
    socket.message({type: 'state', room: {...starting, phase: 'lobby'}});
    assert.equal(launches[0].isCurrent(), false);
    assert.equal(launches[0].signal.aborted, true);
    socket.message({type: 'state', room: second});
    socket.message({type: 'start', serial: 2, room: second});
    assert.equal(launches.length, 1, 'the same runtime cannot process concurrent launches');
    socket.message({type: 'state', room: {...second, phase: outcome === 'returned' ? 'lobby' : 'running'}});
    if (outcome === 'left') service.leave();
    finish();
    await flush();
    assert.deepEqual(launches.map(c => c.snapshot.startSerial), outcome === 'running' ? [1, 2] : [1]);
    assert.equal(events.some(([kind]) => kind === 'operation-error'), false);
    assert.equal(service.getSnapshot().launchBusy, false);
    service.dispose();
  });
}

test('room serial/reconnect/terminal handling distinguishes observed rounds from applied starts and rejects old sockets', async () => {
  const fixture = await joinedRoom(),
    { service, sockets, clock, identity, events } = fixture;
  const snapshot = roomState(identity.lobbyClientId('th06mp'), { phase: 'running', startSerial: 7 });
  sockets[0].message({ type: 'state', room: snapshot });
  sockets[0].message({ type: 'start', serial: 7, room: snapshot });
  await flush();
  assert.equal(events.filter(([kind]) => kind === 'launch').length, 1);
  sockets[0].message({ type: 'start', serial: 8, room: {...snapshot, startSerial: 8} });
  await flush();
  assert.equal(events.filter(([kind]) => kind === 'launch').length, 2);
  const previous = sockets[0];
  previous.close(1006);
  clock.tick(650);
  assert.equal(sockets.length, 2);
  sockets[1].open();
  const before = service.getSnapshot().startSerial;
  previous.message({ type: 'start', serial: 1000, room: {...snapshot, startSerial: 1000} });
  assert.equal(service.getSnapshot().startSerial, before);
  sockets[1].close(4009);
  assert.equal(service.getSnapshot().room, null);
  assert.equal(events.findLast(([kind]) => kind === 'leave')[1].message, 'lobby.conflict');
  clock.tick(10000);
  assert.equal(sockets.length, 2);
  service.dispose();
});

for (const scenario of ['initial', 'restart', 'active', 'copied', 'cached', 'new run', 'new seat', 'new identity', 'legacy'])
  test('TH11 a document unloaded during startup must re-ready only its own pending run (' + scenario + ')', async () => {
    const product = 'th11mp', serial = scenario === 'initial' ? 1 : 2;
    const prepareResources = async () => ({runtimeGeneration: hash});
    const previous = roomFixture({prepareResources}), local = previous.identity.lobbyClientId(product);
    const room = roomState(local, {phase: 'starting', startSerial: serial, roomInstance: 'pending-run', predictionLimit: 12, runtimeGeneration: hash,
      seats: [local, 'second-seat'].map(clientId => ({clientId, name: 'test', ready: true, loadout: 0, runtimeGeneration: hash})),
      ...(serial === 2 ? {restartFrom: 1} : {})});
    const directory = {version: 1, runtimeVersions: true, runReturn: true, programCheck: true, recoveryToken: 'local-only'};
    function admit(socket, snapshot, capabilities = directory) {
      socket.open();
      socket.message({type: 'state', room: snapshot, roomDirectory: capabilities});
    }
    previous.service.enterRoom(product, '1234', true);
    admit(previous.sockets[0], room);
    await flush();
    const saved = () => previous.sessions.load({product, roomCode: '1234', playerCounts: [2], difficulties: [0, 1]});
    assert.equal(saved().unloadedStart, undefined);
    if (scenario !== 'copied') previous.service.pageHide(scenario === 'cached');
    assert.deepEqual(saved().unloadedStart,
      ['cached', 'copied'].includes(scenario) ? undefined : {clientId: local, serial});
    assert.equal([...previous.session.values.values()].some(value => value.includes(directory.recoveryToken)), false);
    const fresh = roomFixture({prepareResources, sessions: previous.sessions, identity: previous.identity});
    try {
      if (scenario === 'new identity') fresh.identity.retainLobbyClientId(product, 'replacement11');
      const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g: product, r: '1234', f: true});
      assert.equal(fresh.service.restoreInvite(url), true);
      assert.equal(saved().unloadedStart, undefined);
      const snapshot = {...room};
      if (scenario === 'active') snapshot.phase = 'running';
      if (scenario === 'new run') Object.assign(snapshot, {startSerial: 3, restartFrom: 2});
      if (scenario === 'new seat') snapshot.seats = [...room.seats].reverse();
      if (scenario === 'new identity') snapshot.seats = [{...room.seats[0], clientId: 'replacement11'}, room.seats[1]];
      let socket = fresh.sockets[0];
      admit(socket, snapshot, scenario === 'legacy' ? {runtimeVersions: true} : directory);
      await flush();
      const returned = () => fresh.sockets.flatMap(s => s.sent).filter(message => message.type === 'run-returned');
      const launches = () => fresh.events.filter(([kind]) => kind === 'launch');
      if (scenario !== 'initial' && scenario !== 'restart') {
        assert.deepEqual(returned(), []);
        if (scenario === 'active') assert.deepEqual(launches(), []);
        return;
      }
      assert.deepEqual(returned(), [{type: 'run-returned', serial, launchFailed: true}]);
      assert.deepEqual(launches(), []);
      socket.message({type: 'state', room});
      socket.message({type: 'start', serial, room});
      await flush();
      socket.close(1006);
      fresh.clock.tick(650);
      socket = fresh.sockets[1];
      admit(socket, room);
      await flush();
      assert.equal(returned().length, 1);
      assert.deepEqual(launches(), []);
      socket.message({type: 'state', room: {...room, phase: 'lobby', restartFrom: undefined,
        seats: room.seats.map(seat => ({...seat, ready: false}))}});
      await flush();
      assert.equal(fresh.service.getSnapshot().ready, false);
      assert.equal(fresh.service.getSnapshot().seat, 0);
      const next = {...room, startSerial: serial + 1, restartFrom: undefined};
      socket.message({type: 'start', serial: serial + 1, room: next});
      await flush();
      assert.equal(launches().length, 1);
      assert.equal(launches()[0][1].snapshot.startSerial, serial + 1);
    } finally {
      fresh.service.dispose();
      previous.service.dispose();
    }
  });

test('a reconnect snapshot recovers a missed player start exactly once', async () => {
  const f = await joinedRoom(),
    id = f.identity.lobbyClientId('th06mp');
  f.sockets[0].close(1006);
  f.clock.tick(650);
  const socket = f.sockets[1];
  socket.open();
  const room = roomState(id, { phase: 'starting', startSerial: 1 });
  socket.message({ type: 'state', room });
  await flush();
  assert.equal(f.events.filter(([kind]) => kind === 'launch').length, 1);
  socket.message({ type: 'state', room });
  socket.message({ type: 'start', serial: 1, room });
  await flush();
  assert.equal(f.events.filter(([kind]) => kind === 'launch').length, 1);
  socket.close(1006);
  f.clock.tick(650);
  f.sockets[2].open();
  f.sockets[2].message({ type: 'state', room });
  await flush();
  assert.equal(f.events.filter(([kind]) => kind === 'launch').length, 1);
  f.service.dispose();
});

test('room snapshots do not start a lobby, an already running round or an unadmitted spectator', async () => {
  for (const phase of ['lobby', 'running', 'playing']) {
    const f = await joinedRoom(),
      id = f.identity.lobbyClientId('th06mp');
    f.sockets[0].message({ type: 'state', room: roomState(id, { phase, startSerial: 1 }) });
    await flush();
    assert.equal(
      f.events.some(([kind]) => kind === 'launch'),
      false,
      phase,
    );
    f.service.dispose();
  }
  const f = await joinedRoom();
  f.sockets[0].message({
    type: 'state',
    room: roomState('other-host', { phase: 'starting', startSerial: 1, seats: [{ clientId: 'other-host' }, null] }),
  });
  await flush();
  assert.equal(
    f.events.some(([kind]) => kind === 'launch'),
    false,
  );
  f.service.dispose();
});

// A seat change invalidates Ready. Each socket receives the new roster independently.
function bothSeated(host, guest) {
  const a = host.getSnapshot(), b = guest.getSnapshot();
  return a.seat === 0 && b.seat === 1 && a.room?.seats[1] && b.room?.seats[0] &&
    a.room.roomInstance === b.room.roomInstance && a.room.settingsVersion === b.room.settingsVersion;
}

async function withLocalRelay(exercise, env = {}) {
  const cwd = resolve(project, '../services/relay');
  const entry = 'src/netplay-relay.mjs';
  await access(resolve(cwd, entry));
  const relay = spawn(process.execPath, [entry], {
    cwd,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...env,
      EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1',
      EAGLER_NETPLAY_RELAY_PORT: '0',
      EAGLER_NETPLAY_STUN_URLS: '',
    },
  });
  await once(relay, 'spawn');
  let log = '';
  const sockets = [], fixtures = [];
  const wait = async (predicate, label) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      if (relay.exitCode !== null || relay.signalCode !== null) throw Error(label + ': Relay stopped. ' + log);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error(label + ': ' + log);
  };
  relay.stdout.on('data', (data) => {
    log += data;
  });
  relay.stderr.on('data', (data) => {
    log += data;
  });
  try {
    await wait(() => /listening ws:\/\/127\.0\.0\.1:(\d+)/.test(log), 'relay startup');
    const port = /listening ws:\/\/127\.0\.0\.1:(\d+)/.exec(log)[1],
      url = `ws://127.0.0.1:${port}/`;
    const fixture = options => {
      const f = roomFixture({
        relayUrl: () => url,
        createSocket(address) {
          const socket = new WebSocket(address);
          sockets.push(socket);
          return socket;
        },
        ...options,
      });
      fixtures.push(f);
      return f;
    };
    await exercise({fixture, url, sockets, wait});
  } finally {
    for (const f of fixtures) f.service.dispose();
    for (const socket of sockets) socket.terminate();
    if (relay.exitCode === null && relay.signalCode === null) {
      const exit = once(relay, 'exit');
      relay.kill();
      await exit;
    }
  }
}

for (const [product, version, failure] of [
  ['th08mp', hash, 'one seat'],
  ['th08mp', hash, 'both seats'],
  ['th09mp', null, 'one seat'],
]) {
  test(`a ${version ? 'verified' : 'versionless'} room can start again after a launch fails before the gameplay path opens (${failure})`,
    {timeout: 15000}, async () => {
      await withLocalRelay(async ({fixture, sockets, wait}) => {
        const launched = [[], []];
        let fail = true;
        async function join(seat) {
          const id = 'launch_failure_' + seat;
          const player = fixture({
            memberId: () => 'member_' + id,
            prepareResources: async () => version ? {runtimeGeneration: version} : undefined,
            async launch(context) {
              launched[seat].push(context);
              if (fail && (seat === 1 || failure === 'both seats')) throw Error('prepared iframe lost');
            },
          });
          player.identity.retainLobbyClientId(product, id);
          player.service.enterRoom(product, '8044', seat === 0);
          const state = () => player.service.getSnapshot();
          await wait(() => state().room?.synced, 'joined');
          if (seat) await player.service.takeSeat(seat);
          await wait(() => state().seat === seat && state().preparation?.status === 'ready', 'seated');
          return player.service;
        }
        const players = [await join(0), await join(1)];
        await wait(() => bothSeated(...players), 'both players seated');
        const host = () => players[0].getSnapshot();
        const instance = host().room.roomInstance;
        async function start() {
          for (const player of players) await player.toggleReady();
          await wait(() => host().canStart, 'ready again');
          players[0].start();
        }
        await start();
        await wait(() => launched[1].length === 1, 'start reached guest');
        await wait(() => players.every(player => {
          const state = player.getSnapshot();
          return state.startSerial === 1 && state.room.phase === 'lobby' && !state.ready;
        }), 'failed start released without waiting for a gameplay connection');
        assert.equal(host().room.roomInstance, instance);
        assert.ok(launched.flat().every(context => !context.isCurrent()));
        fail = false;
        await start();
        await wait(() => launched.every(list => list.at(-1)?.snapshot.startSerial === 2), 'second start');
        sockets[1].send(JSON.stringify({type:'run-returned', serial:1, launchFailed:true}));
        const pong = once(sockets[1], 'pong');
        sockets[1].ping();
        await pong;
        assert.ok(launched.every(list => list.at(-1).isCurrent()));
        assert.equal(host().room.phase, 'starting');
        assert.equal(host().room.roomInstance, instance);
      });
    });
}

for (const change of ['retained', 'missing', 'missing after reconnect', 'substituted', 'rules']) {
  test(`an agreed room program is checked by both players before starting (${change})`, {timeout: 15000}, async () => {
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      const product = 'th10mp', next = 'b'.repeat(64);
      let published = hash, release;
      const blocked = new Promise(resolve => {release = resolve;});
      const checks = [[], []], launched = [];
      async function join(seat) {
        const id = 'program_8024_' + seat;
        const player = fixture({
          memberId: () => 'member_' + id,
          async prepareResources(context, report) {
            const generation = context.agreedGeneration;
            if (!generation) {
              if (published === next) {
                report({status:'preparing', stage:'package', percent:null, error:''}, 'reload');
                await new Promise(resolve => setTimeout(resolve, 50));
              }
              return {runtimeGeneration: published};
            }
            checks[seat].push(generation);
            if (seat === 1 && generation === hash) {
              await blocked;
              if (change === 'missing' || change === 'missing after reconnect') throw new Error('archived program unavailable');
              if (change === 'substituted') return {runtimeGeneration: next};
            }
            return {runtimeGeneration: generation};
          },
          launch: async context => {launched.push(context);},
        });
        player.identity.retainLobbyClientId(product, id);
        const service = player.service;
        service.enterRoom(product, '8024', seat === 0);
        await wait(() => service.getSnapshot().room?.synced, 'program room joined');
        if (seat) await service.takeSeat(seat);
        await wait(() => service.getSnapshot().seat === seat && service.getSnapshot().preparation?.status === 'ready', 'seated');
        return service;
      }
      const host = await join(0), guest = await join(1);
      await wait(() => bothSeated(host, guest), 'both players seated');
      const state = () => host.getSnapshot();
      async function start(reconnect = false) {
        await host.toggleReady();
        await guest.toggleReady();
        await wait(() => state().canStart, 'both players ready');
        if (reconnect) {
          sockets[1].terminate();
          await wait(() => !guest.getSnapshot().connected && state().room.seats[1]?.offline, 'guest offline');
          guest.reconnect();
          await wait(() => guest.getSnapshot().connected && state().canStart, 'same ready seat restored');
          // Relay must have received the restored seat before the host starts.
          const resumed = sockets.at(-1), pong = once(resumed, 'pong');
          resumed.ping();
          await pong;
        }
        host.start();
      }
      await start(change === 'missing after reconnect');
      published = next;
      const version = state().room.settingsVersion;
      await wait(() => checks.every(list => list.length) || launched.length, 'preflight');
      assert.deepEqual(checks, [[hash], [hash]]);
      assert.equal(launched.length, 0);
      assert.equal(state().room.phase, 'lobby');
      assert.equal(state().startSerial, 0);
      if (change === 'rules') {
        host.setRoomSettings({difficulty: state().room.difficulty === 0 ? 1 : 0});
        await wait(() => guest.getSnapshot().room.settingsVersion > version, 'rules changed during verification');
      } else if (change === 'retained') {
        host.setRoomSettings({visibility:'private'});
        await wait(() => guest.getSnapshot().room.visibility === 'private', 'changed visibility');
      }
      release();
      const retained = change === 'retained';
      if (!retained) {
        await wait(() => !state().ready && !guest.getSnapshot().ready, 'both votes cleared');
        assert.equal(state().startSerial, 0);
        assert.equal(launched.length, 0);
        assert.equal(state().room.phase, 'lobby');
        assert.ok([sockets[0], sockets.at(-1)].every(socket => socket.readyState === WebSocket.OPEN));
        await start();
      }
      await wait(() => launched.length === 2, 'exactly one launch per player');
      const expected = retained ? hash : next;
      assert.equal(state().startSerial, 1);
      for (const context of launched) {
        assert.equal(context.agreedGeneration, expected);
        assert.equal(new URL(context.runtimeOptions.netplayUrl).searchParams.get('runtimeGeneration'), expected);
      }
      for (const list of checks) assert.deepEqual(list, retained ? [hash] : [hash, next]);
    });
  });
}

for (const [stage, change] of [
  ['checking', 'difficulty'], ['sent', 'difficulty'],
  ['checking', 'restored'], ['sent', 'restored'],
  ['checking', 'visibility'], ['sent', 'visibility'],
]) {
  test(`a delayed guest ready belongs to the rules at the click (${stage}, ${change})`, {timeout: 15000}, async () => {
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      const product = 'th10mp', code = '8042';
      const host = fixture();
      const hostRoom = () => host.service.getSnapshot().room;
      let release, held, checking = false, started = false;
      const blocked = new Promise(resolve => {release = resolve;});
      const guest = fixture({
        memberId: () => 'ready_member_8042',
        async prepareResources() {if (checking) {started = true; await blocked;}},
      });
      const guestState = () => guest.service.getSnapshot();
      guest.identity.retainLobbyClientId(product, 'late_ready_8042');
      host.service.enterRoom(product, code, true);
      await wait(() => hostRoom()?.seats?.[0], 'host seated');
      guest.service.enterRoom(product, code, false);
      await wait(() => guestState().room?.synced, 'guest joined');
      await guest.service.takeSeat(1);
      await wait(() => guestState().seat === 1 && hostRoom().seats[1] &&
        guestState().preparation?.status === 'ready', 'guest seated');
      const socket = sockets[1], send = socket.send.bind(socket);
      socket.send = data => {
        const message = JSON.parse(String(data));
        if (stage === 'sent' && message.type === 'set-ready' && message.ready && !held) held = data;
        else send(data);
      };
      checking = stage === 'checking';
      const oldDifficulty = hostRoom().difficulty;
      const pending = guest.service.toggleReady();
      await wait(() => checking ? started : !!held, 'pending ready');
      const priorVersion = hostRoom().settingsVersion;
      if (held) assert.equal(JSON.parse(held).settingsVersion, priorVersion);
      const unchanged = change === 'visibility';
      if (unchanged) {
        host.service.setRoomSettings({visibility:'private'});
        await wait(() => guestState().room.visibility === 'private', 'changed visibility');
        assert.equal(guestState().room.settingsVersion, priorVersion);
      } else {
        host.service.setRoomSettings({difficulty: oldDifficulty === 0 ? 1 : 0});
        await wait(() => guestState().room.difficulty !== oldDifficulty, 'changed difficulty');
        if (change === 'restored') {
          host.service.setRoomSettings({difficulty: oldDifficulty});
          await wait(() => guestState().room.difficulty === oldDifficulty, 'restored difficulty');
        }
        assert.ok(guestState().room.settingsVersion > priorVersion);
      }
      release();
      await pending;
      if (held) send(held);
      // A later action on the same socket is a barrier for the delayed message.
      send(JSON.stringify({type:'resource-progress', status:'ready', stage:'runtime', percent:100, runtimePercent:99}));
      await wait(() => hostRoom().seats[1]?.resource?.runtimePercent === 99 &&
        guestState().room.seats[1]?.resource?.runtimePercent === 99, 'progress marker');
      assert.equal(hostRoom().seats[1].ready, unchanged);
      assert.equal(guestState().ready, unchanged);
      if (!unchanged) await guest.service.toggleReady();
      await host.service.toggleReady();
      await wait(() => host.service.getSnapshot().canStart, 'both ready for this version');
      if (held) send(held);
      host.service.setRoomSettings({visibility: unchanged ? 'public' : 'private'});
      await wait(() => guestState().room.visibility === (unchanged ? 'public' : 'private'), 'publicity only');
      assert.equal(host.service.getSnapshot().canStart, true);
    });
  });
}

// Exercise the browser's actual socket close, the first snapshot on a new
// document, a delayed old close, and the back-forward cache restore path.
for (const [product,transition] of [['th08mp','reload'], ['th09mp','bfcache'], ['th10mp','overlap']])
  test('a prepared seat needs a fresh click after ' + transition + ' in ' + product, {timeout:15000}, async () => {
    await withLocalRelay(async ({fixture,sockets,wait}) => {
      const code = '8040', memberId = () => 'returning_member_8040';
      const host = fixture(), guest = fixture({memberId});
      const lobby = () => host.service.getSnapshot();
      guest.identity.retainLobbyClientId(product,'returning_8040');
      host.service.enterRoom(product,code,true);
      await wait(() => lobby().room?.seats?.[0], 'host seated');
      guest.service.enterRoom(product,code,false);
      await wait(() => guest.service.getSnapshot().room?.synced, 'joined');
      await guest.service.takeSeat(1);
      await wait(() => guest.service.getSnapshot().seat === 1 && lobby().room.seats[1], 'guest seated');
      await host.service.toggleReady();
      await guest.service.toggleReady();
      await wait(() => lobby().canStart, 'both ready');
      const before = lobby().room, original = before.seats[1];
      const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g:product, r:code, f:true});
      const restored = transition === 'bfcache' ? guest :
        fixture({sessions:guest.sessions, identity:guest.identity, memberId});
      if (transition !== 'overlap') {
        guest.service.pageHide();
        if (transition === 'reload') guest.service.dispose();
        await wait(() => !lobby().canStart,'host start blocked');
        const seat = lobby().room.seats[1];
        assert.equal(seat?.clientId,original.clientId);
        assert.equal(seat.offline,true);
        assert.equal(seat.ready,false);
      }
      const published = [];
      restored.service.subscribe(() => published.push(restored.service.getSnapshot().ready));
      if (transition === 'bfcache') restored.service.pageShow(true);
      else assert.equal(restored.service.restoreInvite(url),true);
      assert.equal(restored.service.getSnapshot().ready,false);
      await wait(() => restored.service.getSnapshot().connected && restored.service.getSnapshot().room?.synced &&
        !lobby().room.seats[1]?.offline && !lobby().canStart, 'same seat online without consent');
      if (transition === 'overlap') guest.service.dispose();
      assert.equal(published.includes(true),false,'no transient ready before the first click');
      assert.equal(restored.service.getSnapshot().seat,1);
      assert.equal(lobby().room.roomInstance,before.roomInstance);
      assert.equal(lobby().room.seats[0].ready,true);
      assert.equal(lobby().room.seats[1].ready,false);
      // Relay must enforce it even if a previously enabled start was in flight.
      sockets[0].send(JSON.stringify({type:'start'}));
      await wait(() => host.events.some(([type]) => type === 'notify') || lobby().startSerial > 0,'start answered');
      assert.equal(lobby().startSerial,0);
      assert.equal(lobby().room.phase,'lobby');
      await restored.service.toggleReady();
      await wait(() => lobby().canStart,'manual re-confirmation');
      restored.service.leave();
      await wait(() => lobby().room.seats[1] === null,'deliberate departure bypasses the grace period');
      assert.equal(guest.session.getItem(owner.multiplayerRoomSessionStorageKey(product)),null);
    });
  });

async function withDelayedTh08SeatReply(check) {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const host = fixture(), observer = fixture({memberId: () => 'viewer_member'});
    const product = 'th08mp', code = '8038';
    observer.identity.retainLobbyClientId(product, 'viewer_client');
    const state = () => host.service.getSnapshot();
    const seats = () => observer.service.getSnapshot().room?.seats;
    host.service.enterRoom(product, code, true);
    await wait(() => state().room?.seats?.[0], 'owner joined');
    host.service.setRoomSettings({playerCount: 3});
    await wait(() => state().room.playerCount === 3, 'three seats');
    observer.service.enterRoom(product, code, false);
    await wait(() => seats()?.[0], 'viewer sees original seat');
    const id = seats()[0].clientId;

    // Relay receives the move, but only the other client sees its response.
    sockets[0].pause();
    await host.service.takeSeat(1);
    await wait(() => seats()[1]?.clientId === id, 'viewer sees P2');
    assert.equal(state().seat, 0);
    const finalSeat = await check({host, state, seats, id, wait, observer, socket: sockets[0]});
    // The rename follows any seat claim on the same connection.
    host.service.setDisplayName('Z');
    await wait(() => seats().some(seat => seat?.name === 'Z') && state().room.seats.some(seat => seat?.name === 'Z'),
      'both clients see the renamed player');
    assert.equal(seats()[0], null);
    assert.equal(seats()[finalSeat]?.clientId, id);
    assert.equal(state().seat, finalSeat);
  });
}

test('reconnecting after a missed seat acknowledgement keeps the move seen by the other client', {timeout: 15000}, async () => {
  await withDelayedTh08SeatReply(async ({host, state, wait, socket}) => {
    socket.terminate();
    socket.resume();
    await wait(() => !state().connected, 'old socket closed');
    host.clock.tick(650);
    await wait(() => state().connected && state().room.synced, 'new socket admitted');
    return 1;
  });
});

for (const clicks of [3, 4]) {
  test(`TH08 Relay keeps the last of ${clicks} alternating clicks when earlier seat replies arrive together`, {timeout: 15000}, async () => {
    await withDelayedTh08SeatReply(async ({host, state, seats, id, wait, observer, socket}) => {
      for (let i = 1; i < clicks - 1; i++) {
        const seat = 1 + i % 2;
        await host.service.takeSeat(seat);
        await wait(() => seats()[seat]?.clientId === id, 'viewer sees each earlier move');
      }
      assert.equal(state().seat, 0);
      const target = clicks % 2 ? 1 : 2;
      let release;
      host.ports.beforeRoleChange = () => new Promise(resolve => {release = resolve;});
      const choice = host.service.takeSeat(target);
      await wait(() => !!release, 'last choice in preparation');
      socket.resume();
      await wait(() => state().room.settingsVersion === observer.service.getSnapshot().room.settingsVersion, 'earlier replies');
      release(true);
      await choice;
      return target;
    });
  });
}

test('a lone owner can reload into the same private room without replacing the selected loadout', {timeout:15000}, async () => {
  await withLocalRelay(async ({fixture,wait,sockets}) => {
    const product = 'th08mp', code = '8042', host = fixture();
    const current = () => host.service.getSnapshot();
    host.service.enterRoom(product,code,true);
    await wait(() => current().room?.seats?.[0], 'only host seated');
    host.service.setRoomSettings({visibility:'private'});
    host.service.changeLoadout(1);
    await wait(() => current().room.visibility === 'private' && current().room.seats[0].loadout === 1, 'host settings');
    await host.service.toggleReady();
    await wait(() => current().room.seats[0].ready, 'host prepared');
    const {roomInstance} = current().room;
    host.service.pageHide();
    host.service.dispose();
    await wait(() => sockets[0].readyState === WebSocket.CLOSED, 'old document closed');
    // Local preferences may not have been saved, e.g. in a private window.
    const restored = fixture({sessions:host.sessions, identity:host.identity});
    const next = () => restored.service.getSnapshot();
    const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g:product,r:code,f:true});
    assert.equal(restored.service.restoreInvite(url),true);
    await wait(() => next().room?.seats?.[0]?.resource?.status === 'ready', 'resources rechecked');
    assert.equal(next().room.roomInstance,roomInstance);
    assert.equal(next().room.visibility,'private');
    assert.equal(next().seat,0);
    assert.equal(next().room.seats[0].loadout,1);
    assert.equal(next().ready,false);
    await restored.service.toggleReady();
    await wait(() => next().room.seats[0].ready, 'owner prepared again');
    sockets[1].terminate();
    await wait(() => !next().connected, 'socket lost without a document change');
    restored.clock.tick(650);
    await wait(() => next().connected && next().room.synced, 'owner socket recovered');
    assert.equal(next().ready,true,'an in-place transport retry keeps the fresh click');
  });
});

test('a page that stays closed releases a reserved host when the configured grace expires', {timeout:15000}, async () => {
  await withLocalRelay(async ({fixture,wait}) => {
    const product = 'th10mp', code = '8041', host = fixture(), guest = fixture({memberId:()=> 'member_8041'});
    guest.identity.retainLobbyClientId(product,'guest_8041');
    host.service.enterRoom(product,code,true);
    await wait(() => host.service.getSnapshot().room?.seats?.[0], 'host seated');
    guest.service.enterRoom(product,code,false);
    const seat = () => guest.service.getSnapshot().room?.seats?.[0];
    await wait(() => seat(), 'guest sees host');
    host.service.dispose();
    await wait(() => seat()?.offline || !seat(), 'disconnect observed');
    assert.equal(seat()?.offline,true);
    await wait(() => seat() === null,'reservation expired');
    await guest.service.takeSeat(0);
    await wait(() => guest.service.getSnapshot().seat === 0, 'freed seat usable');
  },{EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS:'600'});
});

test('live relay restores a private room without publishing stale host settings', { timeout: 15000 }, async () => {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const host = fixture(), product = 'th08mp', code = '8034';
    const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g: product, r: code, f: true});
    host.service.enterRoom(product, code, true);
    await wait(() => host.service.getSnapshot().room?.seats?.[0], 'host seated');
    const key = owner.multiplayerRoomSessionStorageKey(product);
    const beforeEdit = host.session.getItem(key);
    host.service.setRoomSettings({visibility: 'private', difficulty: 2});
    await wait(() => host.service.getSnapshot().room?.visibility === 'private', 'host edit accepted');
    sockets[0].terminate();
    await wait(() => !host.service.getSnapshot().connected, 'host disconnected');
    host.service.dispose();

    // Reload from the last saved state before Relay confirmed the change.
    host.session.setItem(key, beforeEdit);
    const resumed = fixture({sessions: host.sessions, identity: host.identity});
    assert.equal(resumed.service.restoreInvite(url), true);
    await wait(() => resumed.service.getSnapshot().room?.synced, 'restored roster');
    assert.equal(resumed.service.getSnapshot().seat, 0);
    resumed.service.sendControl({type: 'quick-chat', phrase: '1', serial: 0});
    await wait(() => resumed.events.some(([type, message]) => type === 'quick-chat' && message.phrase === '1'), 'host chat after recovery');
    const visitor = fixture({memberId: () => 'visitor_member_2'});
    visitor.identity.retainLobbyClientId(product, 'visitor_2');
    const invite = {g: product, r: code, f: true, a: 'join'};
    visitor.service.restoreInvite('https://launcher.invalid/?j=' + owner.encodeRoomInvite({...invite, s: true}));
    const snapshot = () => resumed.service.getSnapshot().room;
    await wait(() => snapshot()?.spectators?.some(s => s.clientId === 'visitor_2'), 'observer visible to host');
    assert.equal(snapshot().visibility, 'private');
    assert.equal(snapshot().difficulty, 2);
    assert.equal(snapshot().seats[1], null);
    assert.equal(visitor.service.getSnapshot().room.visibility, 'private');
    await visitor.service.takeSeat(1);
    await wait(() => snapshot()?.seats[1]?.clientId === 'visitor_2', 'observer took the requested seat');
    const extra = fixture({memberId: () => 'visitor_member_3'});
    extra.identity.retainLobbyClientId(product, 'visitor_3');
    extra.service.restoreInvite('https://launcher.invalid/?j=' + owner.encodeRoomInvite(invite));
    await wait(() => snapshot()?.spectators?.some(s => s.clientId === 'visitor_3'), 'full room offers spectating');
    assert.equal(snapshot().seats[1].clientId, 'visitor_2');
    assert.equal(extra.service.getSnapshot().seat, null);
  });
});

for (const stage of ['before', 'redeemed', 'old-closed', 'after']) for (const action of ['leave', 'pageHide', 'continue']) {
  test(`live relay controls and departures across handoff (${stage}, ${action})`, {timeout: 15000}, async () => {
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      let returning;
      function openLobby(address) {
        const socket = new WebSocket(address);
        sockets.push(socket);
        if (new URL(address).searchParams.get('intent') === 'handoff') {
          returning = socket;
          socket.addEventListener('open', () => socket.pause());
        }
        return socket;
      }
      const join = async (id, created = false) => {
        const f = fixture({memberId: () => 'member_' + id, createSocket: openLobby});
        f.identity.retainLobbyClientId('th09mp', id);
        f.service.enterRoom('th09mp', '9046', created);
        await wait(() => f.service.getSnapshot().room?.synced, id + ' joined');
        return f;
      };
      const host = await join('host_9046', true), guest = await join('guest_9046');
      await guest.service.takeSeat(1);
      await wait(() => bothSeated(host.service, guest.service), 'both players seated');
      await host.service.toggleReady();
      await guest.service.toggleReady();
      await wait(() => host.service.getSnapshot().canStart, 'players ready');
      host.service.start();
      await wait(() => host.events.some(([kind]) => kind === 'launch'), 'host launch');
      const previous = sockets[0];
      let candidate;
      if (stage === 'before') previous.pause();
      const transfer = host.service.transferRoomToGame(1, address => {
        candidate = new WebSocket(address);
        sockets.push(candidate);
        candidate.addEventListener('open', () => {
          if (stage === 'redeemed') previous.pause();
          if (stage === 'redeemed' || stage === 'old-closed') candidate.pause();
        });
        return candidate;
      });
      const hostSeat = () => guest.service.getSnapshot().room.seats[0];
      if (stage !== 'before') {
        // A frame sent on the new socket is visible to the peer only after
        // Relay has accepted the handoff, even if both acks are still paused.
        await wait(() => candidate?.readyState === WebSocket.OPEN, 'handoff socket');
        candidate.send(JSON.stringify({type: 'set-name', name: 'M'}));
        await wait(() => hostSeat()?.name === 'M', 'peer sees owner changed');
        if (stage === 'old-closed') await wait(() => previous.readyState === WebSocket.CLOSED, 'old socket closed');
        if (stage === 'after') assert.equal(await transfer, true);
      }
      assert.equal(host.service.sendControl({type: 'quick-chat', phrase: '1', serial: 1}), true);
      if (action !== 'continue') host.service[action]();
      previous.resume();
      candidate?.resume();
      const chats = () => guest.events.filter(([kind]) => kind === 'quick-chat');
      if (action === 'continue') {
        assert.equal(await transfer, true);
        assert.equal(host.service.sendControl({type: 'set-name', name: 'Z'}), true);
        await wait(() => hostSeat()?.name === 'Z', 'message after transfer');
        assert.equal(chats().length, 1);
        if (stage === 'after') {
          const restore = host.service.restoreRoomOwner(1, true);
          await wait(() => returning?.readyState === WebSocket.OPEN, 'return socket');
          returning.send(JSON.stringify({type: 'set-name', name: 'R'}));
          await wait(() => hostSeat()?.name === 'R', 'peer sees lobby owner again');
          assert.equal(host.service.sendControl({type: 'set-name', name: 'S'}), true);
          returning.resume();
          await restore;
          await wait(() => hostSeat()?.name === 'S', 'command issued during lobby handoff');
          assert.equal(chats().length, 1);
        }
        return;
      }
      assert.equal(await transfer, stage === 'after');
      await wait(() => !hostSeat() || hostSeat().offline, 'host left or reserved');
      assert.equal(!!hostSeat(), action === 'pageHide');
      if (stage === 'redeemed' || stage === 'old-closed') assert.equal(chats().length, 0);
    });
  });
}

for (const timing of ['early', 'late', 'late with timeline']) {
  test(`a TH09 viewer needs admission when the start and spectate request cross (${timing})`, {timeout: 15000}, async () => {
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      const product = 'th09mp', code = '9038';
      const join = async (id, created = false) => {
        const f = fixture({memberId: () => 'member_' + id});
        f.identity.retainLobbyClientId(product, id);
        f.service.enterRoom(product, code, created);
        await wait(() => f.service.getSnapshot().room?.synced, id + ' joined');
        return f;
      };
      const host = await join('host_9038', true), guest = await join('guest_9038');
      await guest.service.takeSeat(1);
      await wait(() => bothSeated(host.service, guest.service), 'both players seated');
      await host.service.toggleReady();
      await guest.service.toggleReady();
      await wait(() => host.service.getSnapshot().canStart, 'players ready');
      const viewer = await join('viewer_9038'), socket = sockets.at(-1), messages = [];
      socket.on('message', data => messages.push(JSON.parse(String(data))));
      const launches = () => viewer.events.filter(([kind]) => kind === 'launch');
      const request = async () => {
        await viewer.service.spectate();
        await wait(() => host.service.getSnapshot().room.spectators.length === 1, 'host sees the viewer');
      };
      if (timing === 'early') await request();
      // The viewer still sees the lobby when the host starts.
      socket.pause();
      host.service.start();
      await wait(() => host.service.getSnapshot().startSerial === 1, 'TH09 started');
      if (timing !== 'early') await request();
      socket.resume();
      const signal = timing === 'early' ? 'start' : timing === 'late' ? 'spectator-waiting' : 'spectator-start';
      await wait(() => messages.some(m => m.type === signal), signal);
      await flush();
      assert.equal(viewer.service.getSnapshot().spectatorRequested, true);
      assert.equal(messages.find(m => m.type === 'start').room.spectatorCount, timing === 'early' ? 1 : 0);
      assert.equal(launches().length, timing === 'late' ? 0 : 1);
      if (timing !== 'late') {
        const {snapshot, runtimeOptions} = launches()[0][1];
        assert.equal(snapshot.room.spectators[0]?.clientId, 'viewer_9038');
        assert.equal(runtimeOptions.netplaySpectator, true);
      }
    }, {EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE: timing === 'late with timeline' ? '1' : '0'});
  });
}

test('live relay admission in flight cannot put a departing viewer back into the same TH09 run', {timeout: 15000}, async () => {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const product = 'th09mp';
    const join = async (id, created = false) => {
      const f = fixture({
        memberId: () => 'member_' + id,
        runtime: () => ({getSnapshot: () => ({epoch: 41}), subscribeRoomReturns: () => () => {}}),
      });
      f.identity.retainLobbyClientId(product, id);
      f.service.enterRoom(product, '9035', created);
      await wait(() => f.service.getSnapshot().room?.synced, id + ' joined');
      return f;
    };
    const host = await join('host_9035', true), guest = await join('guest_9035');
    await guest.service.takeSeat(1);
    await wait(() => bothSeated(host.service, guest.service), 'both players seated');
    await host.service.toggleReady();
    await guest.service.toggleReady();
    await wait(() => host.service.getSnapshot().canStart, 'players ready');
    host.service.start();
    for (const player of [host, guest]) {
      await wait(() => player.events.some(([kind]) => kind === 'launch'), 'first run');
      assert.equal(await player.service.transferRoomToGame(1, player.ports.createSocket), true);
    }

    const viewer = await join('viewer_9035'), replies = [];
    const launches = () => viewer.events.filter(([kind]) => kind === 'launch');
    sockets.at(-1).on('message', data => replies.push(JSON.parse(String(data))));
    await viewer.service.spectate();
    await viewer.service.leaveSpectator();
    assert.equal(replies.length, 0, 'both commands left before the first response');
    await wait(() => replies.some(row => row.type === 'spectator-start') &&
      replies.findLast(row => row.room)?.room.spectators.length === 0, 'admission followed by departure');
    assert.deepEqual({watching: viewer.service.getSnapshot().spectatorRequested, launches: launches().length},
      {watching: false, launches: 0});

    sockets.at(-1).terminate();
    await wait(() => !viewer.service.getSnapshot().connected, 'viewer disconnected');
    viewer.service.reconnect();
    await wait(() => viewer.service.getSnapshot().connected && viewer.service.getSnapshot().room?.synced, 'viewer reconnected');
    assert.equal(viewer.service.getSnapshot().spectatorRequested, false);
    await viewer.service.spectate();
    await wait(() => launches().length > 0, 'fresh admission to the same run');
    assert.equal(launches().length, 1);
    assert.equal(launches()[0][1].runtimeOptions.netplaySpectator, true);
    assert.equal(launches()[0][1].snapshot.startSerial, 1);
    const game = new URL(launches()[0][1].runtimeOptions.netplayUrl);
    assert.ok(host.service.getSnapshot().room.roomInstance);
    assert.equal(game.searchParams.get('roomInstance'), host.service.getSnapshot().room.roomInstance);
    for (const player of [host, guest]) await player.service.restoreRoomOwner(1, true);
    await wait(() => guest.service.getSnapshot().room.phase === 'lobby', 'both players returned');
    await guest.service.standUp();
    await wait(() => viewer.service.getSnapshot().room.seats[1] === null, 'second seat released');
    await viewer.service.takeSeat(1);
    await wait(() => host.service.getSnapshot().room.seats[1]?.clientId === 'viewer_9035', 'viewer seated');
    assert.equal(host.service.getSnapshot().room.spectators.length, 0);
  }, {EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE: '1'});
});

for (const action of ['watching', 'stopped watching', 'took a seat']) {
  test(`a TH08 viewer reconnects after the host switches to TH10 (${action})`, {timeout: 15000}, async () => {
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      const product = 'th08mp', code = '8037', id = 'viewer_8037';
      const host = fixture(), viewer = fixture({memberId: () => 'member_8037'});
      const room = () => host.service.getSnapshot().room;
      const state = () => viewer.service.getSnapshot();
      const watching = () => room().spectators.some(s => s.clientId === id);
      // Once the invite has settled, only the new route carries the spectator intent.
      for (const f of [host, viewer]) f.ports.routes.switchProduct = input => {
        const invite = {g: input.product, r: input.code, f: input.fromDirectory};
        if (input.spectator) Object.assign(invite, {a: 'join', s: true});
        f.service.restoreInvite('https://launcher.invalid/?j=' + owner.encodeRoomInvite(invite));
      };
      viewer.identity.retainLobbyClientId(product, id);
      host.service.enterRoom(product, code, true);
      await wait(() => room()?.seats?.[0], 'host seated');
      const instance = room().roomInstance;
      viewer.service.enterRoom(product, code, false);
      await wait(() => state().room?.synced, 'viewer joined');
      await viewer.service.spectate();
      await wait(() => watching() && state().room.spectators.length, 'watching TH08');
      if (action === 'stopped watching') {
        await viewer.service.leaveSpectator();
        await wait(() => !watching(), 'voluntary departure');
      } else if (action === 'took a seat') {
        sockets[1].pause();
        await viewer.service.takeSeat(1);
        await wait(() => room().seats[1]?.clientId === id, 'seat claimed before disconnect');
        assert.equal(state().spectatorRequested, true, 'seat reply still in transit');
      }
      sockets[1].terminate();
      sockets[1].resume();
      await wait(() => !state().connected && !watching(), 'viewer disconnected');
      host.service.switchProduct('th10mp');
      await wait(() => host.service.getSnapshot().product === 'th10mp' && room()?.seats?.[0], 'TH10 host');
      viewer.service.reconnect();
      await wait(() => state().product === 'th10mp' && state().room?.synced, 'follow same room to TH10');
      // Wait for any role change to reach Relay before checking both rosters.
      const resumed = sockets.at(-1), pong = once(resumed, 'pong');
      resumed.ping();
      await pong;
      host.service.setRoomSettings({visibility: 'private'});
      await wait(() => state().room.visibility === 'private', 'updated TH10 roster');
      assert.equal(state().room.roomInstance, instance);
      assert.equal(watching(), action === 'watching');
      assert.equal(state().spectatorRequested, action === 'watching');
      assert.equal(state().seat, action === 'took a seat' ? 1 : null);
      assert.equal(room().seats[1]?.clientId, action === 'took a seat' ? id : undefined);
    });
  });
}

test('a fresh TH08 spectator invite can replace a former seat in the redirected TH10 room', {timeout: 15000}, async () => {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const host = fixture(), guest = fixture({memberId: () => 'member_8039'});
    const room = () => host.service.getSnapshot().room;
    host.service.enterRoom('th10mp', '8039', true);
    await wait(() => room()?.seats?.[0], 'host seated');
    for (const game of ['th08mp', 'th10mp']) guest.identity.retainLobbyClientId(game, 'viewer_8039');
    guest.service.enterRoom('th10mp', '8039', false);
    await wait(() => guest.service.getSnapshot().room?.synced, 'guest joined');
    await guest.service.takeSeat(1);
    await wait(() => guest.service.getSnapshot().seat === 1, 'guest seated');
    guest.service.dispose();
    await wait(() => room().seats[1]?.offline, 'seat held during page change');

    const viewer = fixture({identity: guest.identity, memberId: guest.ports.memberId});
    const invite = g => 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g, r: '8039', f: true, a: 'join', s: true});
    // The old invitation has not settled yet, so the route retains its spectator flag.
    viewer.ports.routes.switchProduct = ({product}) => viewer.service.restoreInvite(invite(product));
    viewer.service.restoreInvite(invite('th08mp'));
    const state = () => viewer.service.getSnapshot();
    await wait(() => state().product === 'th10mp' && state().room?.synced, 'invite followed');
    const socket = sockets.at(-1), pong = once(socket, 'pong');
    socket.ping();
    await pong;
    host.service.setRoomSettings({visibility: 'private'});
    await wait(() => state().room.visibility === 'private', 'updated TH10 roster');
    assert.equal(state().spectatorRequested, true);
    assert.equal(state().seat, null);
    assert.equal(room().seats[1], null);
    assert.equal(room().spectators[0]?.clientId, 'viewer_8039');
  });
});

for (const destination of ['th08mp', 'th10mp']) test('a saved participant cannot take a seat in a replacement room (' + destination + ')', {timeout: 15000}, async () => {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const product = 'th08mp', code = '8036';
    const host = fixture(), guest = fixture({memberId: () => 'private_8036'});
    guest.identity.retainLobbyClientId(product, 'guest_8036');
    host.service.enterRoom(product, code, true);
    await wait(() => host.service.getSnapshot().seat === 0 && host.service.getSnapshot().room?.synced, 'host seated');
    guest.service.enterRoom(product, code, false);
    await wait(() => guest.service.getSnapshot().room?.synced, 'guest connected');
    await guest.service.takeSeat(1);
    await wait(() => guest.service.getSnapshot().seat === 1, 'participant seated');
    const saved = guest.session.getItem(owner.multiplayerRoomSessionStorageKey(product));
    // Deliberately vacate both seats, then try the stale document snapshot.
    guest.service.leave();
    await wait(() => host.service.getSnapshot().room?.seats?.[1] === null, 'participant left');
    host.service.leave();
    await wait(() => sockets.every(s => s.readyState === WebSocket.CLOSED), 'first room closed');
    const fresh = fixture({memberId: () => 'replacement_8036'});
    fresh.identity.retainLobbyClientId(destination, 'new_host_8036');
    fresh.service.enterRoom(destination, code, true);
    await wait(() => fresh.service.getSnapshot().room?.seats?.[0], 'new host seated');

    const resumed = fixture({sessions: guest.sessions, identity: guest.identity, memberId: guest.ports.memberId});
    guest.session.setItem(owner.multiplayerRoomSessionStorageKey(product), saved);
    const redirects = [];
    resumed.ports.routes.switchProduct = request => redirects.push(request);
    const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g: product, r: code, f: true});
    assert.equal(resumed.service.restoreInvite(url), true);
    await wait(() => redirects.length || !resumed.service.getSnapshot().room || resumed.service.getSnapshot().room.synced, 'reload resolved');
    assert.equal(redirects.length, 0, 'stale membership cannot follow a reused code to another game');
    assert.equal(resumed.service.getSnapshot().seat, null);
    assert.equal(resumed.service.getSnapshot().room, null);
    assert.equal(resumed.events.find(([type]) => type === 'leave')[1].message, 'lobby.gone');
    assert.equal(fresh.service.getSnapshot().room.seats[1], null);
    assert.equal(resumed.events.some(([type]) => type === 'prepare' || type === 'launch'), false);
  });
});

test('live relay rejects a saved seat in an expired room without recreating it', { timeout: 15000 }, async () => {
  await withLocalRelay(async ({fixture, wait}) => {
    const f = fixture(), product = 'th09mp', code = '9034';
    f.sessions.save(product, {
      room: {code, playerCount: 2, difficulty: 1, visibility: 'private', created: true},
      seat: 0, ready: false, spectatorRequested: false, roomSettingsOpen: false,
    });
    const url = 'https://launcher.invalid/?j=' + owner.encodeRoomInvite({g: product, r: code, f: true});
    assert.equal(f.service.restoreInvite(url), true);
    await wait(() => !f.service.getSnapshot().room || f.service.getSnapshot().room.synced, 'restore response');
    assert.equal(f.service.getSnapshot().room, null);
    assert.equal(f.events.find(([type]) => type === 'leave')[1].message, 'lobby.gone');
    assert.equal(f.events.some(([type]) => type === 'prepare'), false);
    assert.equal(f.session.getItem(owner.multiplayerRoomSessionStorageKey(product)), null);
  });
});

test('live relay reconnect recovers a lost start without a duplicate Runtime launch', { timeout: 15000 }, async () => {
  await withLocalRelay(async ({fixture, url, sockets, wait}) => {
    const host = new WebSocket(
      url + '?' + new URLSearchParams({ room: 'th06mp-6432', lobby: 'host-public-id', member: 'host-private-member' }),
    );
    sockets.push(host);
    const hostMessages = [];
    host.on('message', (data) => hostMessages.push(JSON.parse(String(data))));
    await wait(() => hostMessages.some((message) => message.type === 'state'), 'host join');
    host.send(JSON.stringify({ type: 'take-seat', seat: 0, loadout: 0, name: 'host', movementMode: 'keyboard' }));
    let dropped = false,
      connections = 0;
    const f = fixture({
      prepareResources: async () => ({ runtimeGeneration: hash }),
      setTimeout,
      clearTimeout,
      createSocket: (address) => {
        const socket = new WebSocket(address),
          attempt = ++connections;
        sockets.push(socket);
        return {
          get readyState() {
            return socket.readyState;
          },
          send: (value) => socket.send(value),
          close: (...args) => socket.close(...args),
          addEventListener: (type, listener) =>
            socket.addEventListener(type, (event) => {
              if (type === 'message' && attempt === 1) {
                const message = JSON.parse(String(event.data));
                if (message.type === 'state' && message.room?.phase === 'starting') return;
                if (message.type === 'start') {
                  dropped = true;
                  socket.terminate();
                  return;
                }
              }
              listener(event);
            }),
        };
      },
    });
    f.service.enterRoom('th06mp', '6432', false);
    await wait(() => f.service.getSnapshot().connected, 'guest join');
    await f.service.takeSeat(1);
    await wait(() => f.service.getSnapshot().seat === 1, 'guest seat');
    host.send(JSON.stringify({ type: 'set-ready', ready: true, movementMode: 'keyboard', runtimeGeneration: hash }));
    await wait(() => f.service.getSnapshot().room?.seats[0]?.ready, 'host ready before guest');
    const readinessMessages = hostMessages.length;
    await f.service.toggleReady();
    await wait(() => {
      const room = f.service.getSnapshot().room;
      return room?.seats.slice(0, room.playerCount).every((seat) => seat?.ready);
    }, 'ready');
    assert.equal(
      hostMessages
        .slice(readinessMessages)
        .some((message) => message.type === 'state' && !message.room.seats[0]?.ready),
      false,
      'the other player stays ready throughout the guest current-program verification',
    );
    host.send(JSON.stringify({ type: 'start', inputDelay: 0 }));
    await wait(
      () => dropped && connections === 2 && f.events.some(([kind]) => kind === 'launch'),
      'reconnected launch',
    );
    assert.equal(f.service.getSnapshot().room.phase, 'starting');
    assert.equal(f.service.getSnapshot().startSerial, 1);
    assert.equal(f.events.filter(([kind]) => kind === 'launch').length, 1);
    sockets.at(-1).terminate();
    await wait(() => connections === 3 && f.service.getSnapshot().connected, 'second reconnect');
    await wait(() => f.service.getSnapshot().room?.synced, 'second snapshot');
    assert.equal(f.events.filter(([kind]) => kind === 'launch').length, 1);
  });
});

test('room preflight waits the real preparation and check ports, coalesces clicks, and ignores stale completion', async () => {
  let finishPreparation, finishCheck;
  const preparation = new Promise((resolve) => {
    finishPreparation = resolve;
  });
  const checking = new Promise((resolve) => {
    finishCheck = resolve;
  });
  let checkCalls = 0;
  const fixture = await joinedRoom({
    prepareResources: () => preparation,
    checkGame: async (context) => {
      checkCalls++;
      assert.equal(context.isCurrent(), true);
      await checking;
    },
  });
  const { service, events } = fixture;
  const first = service.checkGame(),
    second = service.checkGame();
  await flush();
  assert.equal(checkCalls, 0);
  assert.equal(service.getSnapshot().checkBusy, true);
  assert.equal(
    events.some(([kind, text]) => kind === 'notify' && text === 'multiplayer.checkGamePassed'),
    false,
  );
  finishPreparation();
  await flush();
  assert.equal(checkCalls, 1);
  service.leave();
  finishCheck();
  await Promise.all([first, second]);
  assert.equal(
    events.some(([kind, text]) => kind === 'notify' && text === 'multiplayer.checkGamePassed'),
    false,
    'an old room check cannot announce success in its successor',
  );
  assert.equal(service.getSnapshot().room, null);
  service.dispose();
});

test('room package cancel aborts only package work, unreaddies, prevents launch, and permits explicit retry', async () => {
  let report,
    finish,
    preparationContext,
    attempts = 0;
  const fixture = await joinedRoom({
    prepareResources: async (context, progress) => {
      attempts++;
      preparationContext = context;
      report = progress;
      if (attempts === 1)
        await new Promise((resolve) => {
          finish = resolve;
        });
    },
  });
  const { service, sockets, events } = fixture,
    socket = sockets[0];
  const readiness = service.toggleReady();
  await flush();
  assert.equal(service.getSnapshot().ready, false, 'pending preparation cannot ready');
  service.cancelPreparation();
  assert.equal(preparationContext.signal.aborted, true);
  assert.equal(service.getSnapshot().preparation.status, 'cancelled');
  assert.equal(service.getSnapshot().ready, false);
  assert.equal(
    socket.sent.some((message) => message.type === 'set-ready' && message.ready),
    false,
  );
  assert.equal(events.filter(([kind]) => kind === 'import').length, 1);
  const launch = service.launch();
  finish();
  await Promise.all([launch, readiness]);
  assert.equal(
    events.some(([kind]) => kind === 'launch'),
    false,
  );
  report({ status: 'ready', stage: 'runtime', percent: 100, error: '' });
  assert.equal(
    service.getSnapshot().preparation.status,
    'cancelled',
    'late aborted progress cannot overwrite cancellation',
  );
  service.retryPreparation();
  await flush();
  assert.equal(attempts, 2);
  assert.equal(service.getSnapshot().preparation.status, 'ready');
  await service.launch();
  assert.equal(events.filter(([kind]) => kind === 'launch').length, 1);
  service.dispose();
});

test('room runtime-stage preparation cannot take package cancellation path and progress is socket-deduplicated', async () => {
  let report, finish;
  const fixture = await joinedRoom({
    prepareResources: async (_context, progress) => {
      report = progress;
      await new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  const { service, sockets, events } = fixture,
    socket = sockets[0];
  const progress = { status: 'preparing', stage: 'package', percent: null, loaded: 13, total: 100, error: '' };
  report(progress);
  report({ ...progress, loaded: 14 });
  assert.equal(
    socket.sent.filter((message) => message.type === 'resource-progress' && message.percent === 10).length,
    1,
  );
  report({ ...progress, stage: 'runtime' });
  service.cancelPreparation();
  assert.equal(service.getSnapshot().preparation.status, 'preparing');
  assert.equal(
    events.some(([kind]) => kind === 'import'),
    false,
  );
  finish();
  await flush();
  assert.equal(service.getSnapshot().preparation.status, 'ready');
  service.dispose();
});

test('room resource switch aborts old preparation, requests all-seat unready, and ignores late completion', async () => {
  const tasks = [];
  const f = await joinedRoom({
    prepareResources(context, report) {
      return new Promise((resolve) => tasks.push({ context, report, resolve }));
    },
  });
  assert.equal(tasks.length, 1);
  f.service.resourcesChanged();
  await flush();
  assert.equal(tasks[0].context.signal.aborted, true);
  assert.equal(tasks.length, 2);
  assert.ok(f.sockets[0].sent.some((message) => message.type === 'resources-changed'));
  tasks[0].resolve();
  await flush();
  assert.equal(f.service.getSnapshot().preparation.status, 'preparing');
  const readiness = f.service.toggleReady();
  await flush();
  assert.equal(f.service.getSnapshot().ready, false);
  tasks[1].resolve();
  await readiness;
  assert.equal(f.service.getSnapshot().ready, true);
  f.service.dispose();
});

test('settings reload pauses resource work and readiness until explicit resume', async () => {
  const tasks = [];
  let released = 0;
  const f = await joinedRoom({
    releasePreparedResources() {
      released++;
    },
    prepareResources(context, report) {
      return new Promise((resolve) => tasks.push({ context, report, resolve }));
    },
  });
  const initialReleased = released;
  f.service.suspendForSettingsReload();
  assert.equal(released, initialReleased, 'draft settings must not retire the visible native title');
  assert.equal(tasks[0].context.signal.aborted, true);
  assert.ok(f.sockets[0].sent.some((message) => message.type === 'resources-changed'));
  tasks[0].resolve();
  await flush();
  f.service.retryPreparation();
  f.service.resourcesChanged();
  await f.service.toggleReady();
  await f.service.launch();
  await flush();
  assert.equal(tasks.length, 1, 'neither retry, Ready nor Start can bypass the settings decision');
  assert.equal(f.service.getSnapshot().ready, false);
  assert.equal(
    f.events.some(([kind]) => kind === 'launch'),
    false,
  );
  f.service.resumeAfterSettingsReload();
  await flush();
  assert.equal(released, initialReleased + 1, 'only the explicit reload may release the old resources');
  assert.equal(tasks.length, 2);
  tasks[1].resolve();
  await flush();
  assert.equal(f.service.getSnapshot().preparation.status, 'ready');
  f.service.dispose();
});

test('discarding draft room settings revalidates without releasing prepared resources', async () => {
  let released = 0;
  const f = await joinedRoom({
    releasePreparedResources() {
      released++;
    },
  });
  await flush();
  const before = released;
  f.service.suspendForSettingsReload();
  f.service.resumeAfterSettingsReload(true);
  await flush();
  assert.equal(released, before);
  assert.equal(f.service.getSnapshot().preparation.status, 'ready');
  f.service.dispose();
});

test('every playing or full directory room admits spectators even without mid-run playback', () => {
  for (const product of spectatorProducts) {
    assert.equal(
      owner.directoryRoomCanEnter({
        product,
        phase: 'playing',
        players: 2,
        capacity: 2,
        joinable: false,
        spectatable: false,
      }),
      true,
    );
    assert.equal(
      owner.directoryRoomCanEnter({ product, phase: 'lobby', players: 2, capacity: 2, joinable: false }),
      true,
    );
  }
});

function preparationFixture({
  installed = true,
  worker = null,
  installError,
  noCatalog = false,
  network,
  prepareProgram,
} = {}) {
  const events = [],
    progress = [],
    controller = new AbortController();
  let onChange;
  let generation = installed ? { game: 'th06' } : null;
  const host = {
    games: { th06: { multiplayerRuntime: 'runtime/th06/mp.html' } },
    shared: { runtimeManifest: 'runtime-manifest.json' },
  };
  const acquisition = {
    fetchImpl: async () => {
      throw new Error('fixture must not fetch');
    },
    catalogUrl: 'https://launcher.invalid/releases.json',
    getGameVersion: () => 'original',
    getPublication: async () => ({
      catalog: noCatalog ? null : { games: { th06: {} } },
      catalogUrl: 'https://launcher.invalid/releases.json',
    }),
    getMetadata: () => ({ siteManifest: host, releaseCatalog: noCatalog ? null : { games: { th06: {} } } }),
    readCurrent: async (game) => {
      events.push(['read', game]);
      return { generation };
    },
    installPublished: async (game, options) => {
      events.push(['install', game, options]);
      if (installError) throw installError;
      generation = { game };
    },
    refreshInstalled: async (game) => {
      events.push(['publish', game]);
    },
  };
  const context = {
    product: 'th06mp',
    roomCode: '1234',
    epoch: 1,
    signal: controller.signal,
    isCurrent: () => !controller.signal.aborted,
  };
  const service = owner.createRoomPreparation({
    acquisition,
    requestInstallation: async context => {
      events.push(['sheet']);
      if (!noCatalog) await acquisition.installPublished('th06', {addComponents: [], signal: context.signal});
    },
    metadataReady: async () => {
      events.push(['metadata']);
    },
    baseUrl: 'https://launcher.invalid/',
    translate: (key) => key,
    network,
    activeWorker: async () => {
      events.push(['worker']);
      return worker;
    },
    dependencies: {
      createTracker: (options) => {
        onChange = options.onChange;
        return {
          resourceFetch: async () => {
            throw new Error('fixture installer does not request bytes');
          },
        };
      },
      prepareRuntime: async (...args) => {
        events.push(['runtime', ...args]);
        await prepareProgram?.(args[1].onProgress);
        return { url: '', generation: hash, cached: true };
      },
    },
  });
  return {
    service,
    events,
    progress,
    controller,
    context,
    report: (value) => progress.push(value),
    emit: (snapshot) => onChange(snapshot),
  };
}

for(const mode of ['split','missing-index','import','local'])test(`th075 room resource source is shared with native preparation (${mode})`,async()=>{
  const controller=new AbortController(),events=[];
  let generation=mode==='local'?{game:'th075'}:null;
  const host={shared:{resourceMode:mode==='import'?'import':'external',runtimeManifest:'runtime-manifest.json'},games:{th075:{
    multiplayerRuntime:'runtime/th075/mp.html',
    ...(mode==='missing-index'?{}:{th075MultiplayerAssets:{path:'assets/th075mp/index.json',sha256:hash}}),
  }}};
  const service=owner.createRoomPreparation({
    acquisition:{getMetadata:()=>({siteManifest:host}),getGameVersion:()=> 'original',
      readCurrent:async()=>({generation,installation:generation?{source:'local'}:null}),refreshInstalled:async()=>{},
      fetchImpl:async()=>assert.fail('preparation gate cannot download full game data')},
    requestInstallation:async()=>{events.push('install');generation={game:'th075'};},metadataReady:async()=>{},
    activeWorker:async()=>null,baseUrl:'https://launcher.invalid/',translate:key=>key,
    dependencies:{prepareRuntime:async()=>{events.push('program');return {generation:hash};}},
  });
  const result=await service.prepare({product:'th075mp',signal:controller.signal,isCurrent:()=>true},()=>{});
  assert.equal(result.agreement.runtimeGeneration,hash);
  assert.deepEqual(events,mode==='local'?['program']:['install','program']);
});

test('a different program revokes room readiness before confirming the new program', async () => {
  let generation = hash;
  const {service, sockets: [socket]} = await joinedRoom({
    isLaunched: () => true,
    canReuseRuntime: () => true,
    prepareResources: async () => ({runtimeGeneration: generation}),
  });
  try {
    const id = service.getSnapshot().localClientId;
    socket.message({type: 'state', roomDirectory: {runtimeVersions: true}, room: roomState(id)});
    const first = socket.sent.length;
    generation = 'b'.repeat(64);
    await service.toggleReady();
    const sent = socket.sent.slice(first);
    const revoked = sent.findIndex(m => m.type === 'resources-changed' || m.type === 'resource-progress' && m.status !== 'ready');
    assert.ok(revoked >= 0);
    assert.ok(sent.findIndex(m => m.type === 'set-ready' && m.ready && m.runtimeGeneration === generation) > revoked);
  } finally {
    service.dispose();
  }
});

test('a restart vote cannot install missing DATA over an active game', async () => {
  const f = preparationFixture({installed: false});
  await assert.rejects(f.service.prepare({...f.context, agreedGeneration: hash, checkingRestart: true}, f.report),
    {message: 'room.resourcesUnavailable'});
  assert.deepEqual(f.events.map(([kind]) => kind), ['read']);
});

const invalidatedRestartChecks = ['new vote', 'ended vote', 'new run', 'new document', 'new owner', 'changed member',
  'new generation', 'new seat', 'returned', 'left'];
for (const outcome of ['warm', 'wrong document', 'retained', 'missing', 'substituted', 'decline', ...invalidatedRestartChecks])
  test(`TH10 restart vote checks the agreed program before consenting (${outcome})`, async () => {
    const warm = outcome === 'warm' || outcome === 'wrong document';
    const next = 'b'.repeat(64), calls = [];
    const document = {epoch: 3, game: 'th10', runtimeVariant: 'multiplayer', launched: true,
      roomReturnSupported: warm, codeGeneration: outcome === 'wrong document' ? next : hash};
    let runtime = {getSnapshot: () => document}, member = 'member123456';
    const {promise, resolve} = Promise.withResolvers();
    const {service, sockets, identity, events} = roomFixture({
      memberId: () => member,
      runtime: () => runtime,
      canReuseRuntime: () => warm,
      isLaunched: () => document.launched,
      async prepareResources(context) {
        if (!context.checkingRestart) return {runtimeGeneration: hash};
        calls.push(context);
        await promise;
        if (outcome === 'missing') throw new Error('no longer available');
        return {runtimeGeneration: outcome === 'substituted' ? next : hash};
      },
    });
    try {
      service.enterRoom('th10mp', '1234', true);
      const socket = sockets[0], clientId = identity.lobbyClientId('th10mp');
      const id = 'b5fb122b-6d20-4e6f-a43a-62d381ee52b5';
      const vote = {id, status: 'voting', accepted: [], remainingMs: 20000};
      const room = roomState(clientId, {phase: 'running', startSerial: 1, runtimeGeneration: hash,
        restartAvailable: true, restartVote: vote});
      const receive = patch => socket.message({type: 'state', roomDirectory: {runtimeVersions: true, restartVote: true},
        room: {...room, ...patch}});
      const votes = () => socket.sent.filter(m => m.type === 'restart-vote');
      socket.open();
      receive({});
      await flush();
      const initial = service.getSnapshot().preparation;
      service.requestRestart(true, 1, id);
      if (!warm) {
        service.requestRestart(true, 1, id);
        assert.deepEqual(votes(), []);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].agreedGeneration, hash);
        if (outcome === 'new vote') receive({restartVote: {...vote, id: '02c84dfc-0deb-4a62-a100-3fa49931eb00'}});
        if (outcome === 'ended vote') receive({restartVote: {...vote, status: 'expired'}});
        if (outcome === 'new owner') runtime = {...runtime};
        if (outcome === 'changed member') member = 'other123456';
        if (outcome === 'new generation') receive({runtimeGeneration: next});
        if (outcome === 'new seat') receive({seats: [{...room.seats[0], clientId: 'other12345'}, room.seats[0]]});
        if (outcome === 'returned') document.launched = false;
        if (outcome === 'new run') receive({startSerial: 2, restartVote: null});
        if (outcome === 'new document') document.epoch++;
        if (outcome === 'decline') service.requestRestart(false, 1, id);
        if (outcome === 'left') service.leave();
      } else assert.equal(calls.length, 0);
      resolve();
      await flush();
      if (invalidatedRestartChecks.includes(outcome)) {
        assert.equal(calls[0].isCurrent(), false);
        assert.deepEqual(votes(), []);
        return;
      }
      const accept = outcome === 'warm' || outcome === 'retained';
      assert.deepEqual(votes(), [{type: 'restart-vote', serial: 1, id, accept}]);
      assert.equal(service.getSnapshot().room.phase, 'running');
      assert.deepEqual(service.getSnapshot().preparation, initial);
      assert.equal(events.some(([event]) => event === 'notify'), !accept && outcome !== 'decline');
    } finally { resolve(); service.dispose(); }
  });

test('an agreed room still requires an online check for its exact program', async () => {
  const fixture = preparationFixture({});
  const prepared = await fixture.service.prepare({...fixture.context, agreedGeneration: hash}, fixture.report);
  const runtime = fixture.events.find(([kind]) => kind === 'runtime')[2];
  assert.equal(runtime.requireCurrent, true);
  assert.equal(runtime.agreedRoom, true);
  assert.equal(runtime.expectedGeneration, hash);
  assert.equal(prepared.agreement.runtimeGeneration, hash);
});

test('room preparation uses canonical package-only install and verifies current Runtime without app-shell worker', async () => {
  const fixture = preparationFixture({ installed: false });
  const prepared = await fixture.service.prepare(fixture.context, fixture.report);
  const install = fixture.events.find(([kind]) => kind === 'install');
  assert.deepEqual(install[2].addComponents, []);
  assert.equal(install[2].signal, fixture.context.signal);
  assert.equal(
    install[2].selectedComponentEntries,
    undefined,
    'room preparation does not acquire optional language/music',
  );
  assert.equal(
    fixture.events.filter(([kind]) => kind === 'read').length,
    2,
    'canonical install is re-read before ready',
  );
  const runtime = fixture.events.find(([kind]) => kind === 'runtime');
  assert.equal(runtime[2].requireCurrent, true);
  assert.equal(runtime[2].worker, undefined);
  assert.equal(prepared.agreement.runtimeGeneration, hash);
  assert.equal(fixture.progress.at(-1).stage, 'runtime');
  assert.equal(
    fixture.progress.some((value) => value.status === 'ready'),
    false,
    'room owner alone publishes final readiness',
  );
});

test('fresh development room installs declared DATA through canonical acquisition with an empty release catalog', async () => {
  const events = [],
    controller = new AbortController();
  let generation = null;
  const host = {
    profile: 'web-development',
    shared: {},
    games: {
      th10: {
        runtime: 'runtime/th10.html',
        multiplayerRuntime: 'runtime/th10-mp.html',
        gameData: {
          source: 'content/th10.data',
          path: 'th10.data',
          bytes: 3,
          sha256: 'a'.repeat(64),
          version: 'local-data',
          layout: 'sha256-' + 'b'.repeat(64),
        },
        music: {},
      },
    },
  };
  const acquisition = owner.createPackageAcquisition({
    baseUrl: 'https://launcher.invalid/',
    translate: (key) => key,
    metadata: {
      getSnapshot: () => ({ siteManifest: host, releaseCatalog: { games: {} } }),
      initialize: async () => {},
    },
    fetchImpl: async (url) => {
      events.push(['fetch', String(url)]);
      return new Response(new Uint8Array([1, 2, 3]));
    },
    dependencies: {
      readCurrent: async () => ({ generation }),
      installPublished: async () => {
        throw Error('development must not require a publication');
      },
      installAcquired: async (options) => {
        assert.deepEqual(options.desiredFileIds, ['game-data']);
        assert.equal(options.descriptor.game, 'th10');
        assert.deepEqual(
          [...new Uint8Array(await options.acquire('game-data', options.descriptor.files['game-data']))],
          [1, 2, 3],
        );
        generation = { game: 'th10', id: 'installed-development', descriptor: options.descriptor };
        return { generation };
      },
    },
  });
  const service = owner.createRoomPreparation({
    acquisition,
    requestInstallation: context => acquisition.acquire({productId: context.product, gameVersion: 'original', music: 'none', language: 'ja', signal: context.signal}),
    metadataReady: async () => {},
    baseUrl: 'https://launcher.invalid/',
    translate: (key) => key,
    activeWorker: async () => null,
  });
  await service.prepare(
    { product: 'th10mp', signal: controller.signal, isCurrent: () => !controller.signal.aborted },
    (value) => events.push(['progress', value.stage]),
  );
  assert.equal(generation.id, 'installed-development');
  assert.deepEqual(
    events.filter(([kind]) => kind === 'fetch'),
    [['fetch', 'https://launcher.invalid/content/th10.data']],
  );
  assert.ok(events.some(([kind, stage]) => kind === 'progress' && stage === 'runtime'));
});

test('room preparation verifies the current generation with its real worker and ignores aborted tracker callbacks', async () => {
  const worker = { postMessage() {} };
  const fixture = preparationFixture({ worker });
  await fixture.service.prepare(fixture.context, fixture.report);
  assert.equal(
    fixture.events.some(([kind]) => kind === 'install'),
    false,
  );
  const runtime = fixture.events.find(([kind]) => kind === 'runtime');
  assert.equal(runtime[1], 'runtime/th06/mp.html');
  assert.equal(runtime[2].worker, worker);
  assert.equal(runtime[2].baseUrl, 'https://launcher.invalid/');
  assert.equal(runtime[2].requireCurrent, true);
  const count = fixture.progress.length;
  fixture.controller.abort();
  fixture.emit({ active: [{ loaded: 50, total: 100, title: 'late' }] });
  assert.equal(fixture.progress.length, count);
});

for (const aborted of [false, true])
  test(`room program downloads share visible byte progress and release their own tasks (${aborted ? 'cancel' : 'complete'})`, async () => {
    const visible = [],
      network = owner.createNetworkActivityTracker({
        fetchImpl: async () => new Response(''),
        onChange: (value) => visible.push(value),
      });
    const unrelated = network.begin({ title: 'unrelated', loaded: 10, total: 20 });
    let late, fixture;
    fixture = preparationFixture({
      network,
      prepareProgram: async (report) => {
        late = report;
        report({ path: 'runtime/th06/game.wasm', phase: 'requesting', loaded: 0, total: 4096 });
        report({ path: 'runtime/th06/game.wasm', phase: 'receiving', loaded: 2048, total: 4096 });
        assert.equal(network.activeCount, 2);
        assert.ok(
          visible.some((value) =>
            value.active.some(
              (task) => task.label === 'th06 WebAssembly' && task.loaded === 2048 && task.total === 4096,
            ),
          ),
        );
        assert.ok(
          fixture.progress.some(
            (value) =>
              value.stage === 'runtime' && value.loaded === 2048 && value.total === 4096 && value.percent === 50,
          ),
        );
        if (aborted) fixture.controller.abort();
      },
    });
    await fixture.service.prepare(fixture.context, fixture.report);
    assert.equal(network.activeCount, 1, 'unrelated foreground downloads remain active');
    const count = fixture.progress.length;
    late({ path: 'runtime/th06/game.wasm', phase: 'receiving', loaded: 3072, total: 4096 });
    network.update(unrelated, { loaded: 15 });
    assert.equal(network.activeCount, 1, 'late program callbacks cannot create stale transfer tasks');
    assert.equal(fixture.progress.length, count, 'completed room preparation unsubscribes from foreground activity');
    network.finish(unrelated);
  });

test('room preparation classifies install errors while preserving original cancellation identity', async () => {
  const failure = new Error('checksum failed');
  const fixture = preparationFixture({ installed: false, installError: failure });
  await assert.rejects(
    fixture.service.prepare(fixture.context, fixture.report),
    (error) => error === failure,
  );
  const cancelled = { name: 'AbortError', message: 'cancel' };
  const aborted = preparationFixture({ installed: false, installError: cancelled });
  await assert.rejects(aborted.service.prepare(aborted.context, aborted.report), (error) => error === cancelled);
  const missing = preparationFixture({ installed: false, noCatalog: true });
  await assert.rejects(missing.service.prepare(missing.context, missing.report), {name: 'AbortError'});
  assert.equal(
    missing.events.some(([kind]) => kind === 'sheet'),
    true,
  );
  assert.equal(
    missing.events.some(([kind]) => kind === 'install'),
    false,
  );
});

test('room import failure cancels the existing import without opening a second modal or sending ready', async () => {
  const fixture = await joinedRoom(),
    { service, events, sockets } = fixture;
  service.setImporting(true);
  const sent = sockets[0].sent.filter((message) => message.type === 'set-ready').length;
  service.cancelImport();
  assert.equal(service.getSnapshot().preparation.status, 'cancelled');
  assert.equal(
    events.some(([kind]) => kind === 'import'),
    false,
  );
  assert.equal(sockets[0].sent.filter((message) => message.type === 'set-ready').length, sent);
  service.cancelImport();
  assert.equal(service.getSnapshot().preparation.status, 'cancelled');
  service.dispose();
});

test('room settings can change in the lobby and stay fixed during play', async () => {
  const { service, sockets, identity } = await joinedRoom();
  const socket = sockets[0];
  service.setRoomSettings({ difficulty: 2 });
  assert.equal(socket.sent.at(-1).difficulty, 2);
  socket.message({ type: 'state', room: roomState(identity.lobbyClientId('th06mp'), { phase: 'running', difficulty: 2 }) });
  const before = socket.sent.length;
  service.setRoomSettings({ difficulty: 1 });
  service.setRoomSettings({ playerCount: 3 });
  service.setRoomSettings({ challengeMode: true });
  assert.equal(socket.sent.length, before);
  assert.equal(service.getSnapshot().room.difficulty, 2);
  assert.equal(service.getSnapshot().room.playerCount, 2);
  service.dispose();
});

test('room failure awaits actual Player cleanup before clearing busy and shows check failure for4000ms', async () => {
  let finishFailure;
  const failure = new Promise((resolve) => {
      finishFailure = resolve;
    }),
    notices = [];
  const fixture = await joinedRoom({
    checkGame: async () => {
      throw new Error('preflight failure');
    },
    operationFailed: async () => {
      await failure;
    },
    notify: (message, duration) => notices.push({ message, duration }),
  });
  const check = fixture.service.checkGame();
  await flush();
  assert.equal(fixture.service.getSnapshot().checkBusy, true);
  assert.equal(fixture.service.getSnapshot().launchBusy, true);
  assert.equal(
    notices.some((notice) => notice.message === 'multiplayer.checkGameFailed'),
    false,
  );
  finishFailure();
  await check;
  assert.equal(fixture.service.getSnapshot().checkBusy, false);
  assert.equal(fixture.service.getSnapshot().launchBusy, false);
  assert.deepEqual(notices.at(-1), { message: 'multiplayer.checkGameFailed', duration: 4000 });
  fixture.service.dispose();
});

test('TH09 title-room reset clears membership without invoking ordinary departure route', async () => {
  const fixture = await joinedRoom();
  const before = fixture.events.filter(([kind]) => kind === 'leave').length;
  fixture.service.resetRoomWithoutNavigation();
  assert.equal(fixture.service.getSnapshot().room, null);
  assert.equal(fixture.events.filter(([kind]) => kind === 'leave').length, before);
  assert.equal(fixture.session.getItem(owner.multiplayerRoomSessionStorageKey('th06mp')), null);
  fixture.service.dispose();
});

test('only the current room roster can start preparing a joined game', async () => {
  const {service, sockets, events} = roomFixture();
  const prepared = () => events.filter(([type]) => type === 'prepare').map(([,context]) => context.product);
  try {
    service.enterRoom('th06mp', '1234', false);
    sockets[0].open();
    service.leave();
    service.enterRoom('th07mp', '1234', false);
    sockets[1].open();
    const state = {type: 'state', room: roomState('host')};
    sockets[0].message(state);
    sockets[1].message({type: 'state', room: null});
    await flush();
    assert.deepEqual(prepared(), []);
    sockets[1].message(state);
    sockets[1].message(state);
    await flush();
    assert.deepEqual(prepared(), ['th07mp']);
  } finally {
    service.dispose();
  }
});

for (const format of ['legacy', 'compact'])
  test(`a ${format} invitation looks up an existing room without claiming a seat`, async () => {
    const {service, sockets} = roomFixture();
    const invitation = format === 'legacy' ? '?game=th06mp&mpRoom=4079&fromLobby=1' :
      '?j=' + owner.encodeRoomInvite({g: 'th06mp', r: '4079', f: true});
    try {
      assert.equal(service.restoreInvite('https://launcher.invalid/' + invitation), true);
      const [socket] = sockets;
      assert.equal(new URL(socket.url).searchParams.get('intent'), 'join');
      socket.open();
      socket.message({type: 'state', room: roomState('room_owner', {code: '4079'})});
      await flush();
      assert.equal(service.getSnapshot().room.synced, true);
      assert.deepEqual(socket.sent.filter(m => ['take-seat', 'settings', 'spectate'].includes(m.type)), []);
    } finally {
      service.dispose();
    }
  });

for (const previous of ['spectator', 'player']) test(`a new directory join does not replay the previous ${previous} role`, async () => {
  const {service, sessions, sockets} = roomFixture();
  const player = previous === 'player';
  sessions.save('th06mp', {
    room: {code: '1234', playerCount: 2, difficulty: 1, created: false},
    seat: player ? 1 : null, ready: player, spectatorRequested: !player, roomSettingsOpen: false,
  });
  const token = owner.encodeRoomInvite({g: 'th06mp', r: '1234', f: true, a: 'join'});
  try {
    assert.equal(service.restoreInvite('https://launcher.invalid/?j=' + token), true);
    const [socket] = sockets;
    const actions = () => socket.sent.filter(m => ['take-seat', 'spectate', 'settings'].includes(m.type));
    socket.open();
    assert.deepEqual(actions(), []);
    socket.message({type: 'state', room: roomState('room_owner')});
    await flush();
    assert.deepEqual(actions().map(({type, seat, ready}) => [type, seat, ready]), [['take-seat', 1, false]]);
  } finally {
    service.dispose();
  }
});

test('original initial non-MP invite fallback selects default MP without changing supplied token', async () => {
  const fixture = roomFixture(),
    token = owner.encodeRoomInvite({ g: 'th20', r: '4321', f: true, a: 'join' });
  const source = `https://launcher.invalid/?j=${token}&keep=a%20b#original`;
  assert.equal(fixture.service.restoreInvite(source, 'th07mp'), true);
  assert.equal(fixture.service.getSnapshot().product, 'th07mp');
  assert.equal(new URL(fixture.sockets[0].url).searchParams.get('room'), 'th07mp-4321');
  assert.deepEqual(fixture.events.find(([kind]) => kind === 'restore')[1], {
    product: 'th07mp',
    code: '4321',
    fromDirectory: true,
  });
  assert.equal(owner.decodeRoomInvite(token).g, 'th20');
  fixture.service.dispose();
});

const pinnedMainRevision = 'edee9633e5e3ee79cd2e1aa334f84f6caf755090';
function pinnedRoomRetry({ status, attempt, present = true }) {
  const source = readUiHistoryText('edee9633e5e3ee79cd2e1aa334f84f6caf755090', 'src/launcher/app.mts');
  const start = source.indexOf('$("#mpRoomResourceRetry").addEventListener("click", () => {');
  assert.ok(start > 0);
  const end = source.indexOf('\n});', start);
  assert.ok(end > start);
  const events = [],
    room = {},
    sandbox = {
      mpUiState: { room: present ? room : null },
      roomPreparation: { room, status },
      gameDataAttempt: structuredClone(attempt),
      clearGameDataAttempt() {
        events.push('clear');
        sandbox.gameDataAttempt = null;
      },
      prepareRoomResources(value) {
        assert.equal(value, room);
        events.push('prepare');
      },
      $: (selector) => {
        assert.equal(selector, '#mpRoomResourceRetry');
        return {
          addEventListener(type, listener) {
            assert.equal(type, 'click');
            sandbox.retry = listener;
          },
        };
      },
    };
  runInNewContext(source.slice(start, end + '\n});'.length), sandbox);
  sandbox.retry();
  return { events, attempt: sandbox.gameDataAttempt };
}

describe('room Retry matches pinned handler eligibility, cleanup order and continuation filtering', () => {
  for (const status of ['cancelled', 'failed', 'preparing', 'ready', 'importing']) {
    for (const attempt of [
      null,
      { manual: true, continuation: { kind: 'install-only' } },
      { manual: true, continuation: { kind: 'launch' } },
      { manual: false, continuation: { kind: 'install-only' } },
    ]) {
      test(`${status} / ${JSON.stringify(attempt)}`, async () => {
        let report,
          currentAttempt = structuredClone(attempt),
          cleanupCalls = 0;
        const events = [],
          finish = [];
        const fixture = await joinedRoom({
          prepareResources: async (_context, progress) => {
            events.push('prepare');
            report = progress;
            await new Promise((resolve) => {
              finish.push(resolve);
            });
          },
          beforePreparationRetry() {
            cleanupCalls++;
            if (currentAttempt?.manual && currentAttempt.continuation?.kind === 'install-only') {
              events.push('clear');
              currentAttempt = null;
            }
          },
        });
        report({ status, stage: 'package', percent: null, error: '' });
        events.length = 0;
        const expected = pinnedRoomRetry({ status, attempt });
        fixture.service.retryPreparation();
        await flush();
        assert.deepEqual(events, expected.events);
        assert.deepEqual(currentAttempt, expected.attempt);
        assert.equal(
          cleanupCalls,
          expected.events.includes('prepare') ? 1 : 0,
          'ineligible Retry never reaches the cleanup port',
        );
        fixture.service.dispose();
        for (const resolve of finish) resolve();
        await flush();
      });
    }
  }
  test('absent room', async () => {
    let cleanupCalls = 0;
    const fixture = await joinedRoom({
      beforePreparationRetry() {
        cleanupCalls++;
      },
    });
    fixture.service.leave();
    const expected = pinnedRoomRetry({
      status: 'cancelled',
      attempt: { manual: true, continuation: { kind: 'install-only' } },
      present: false,
    });
    fixture.service.retryPreparation();
    assert.equal(cleanupCalls, 0);
    assert.deepEqual(expected.events, []);
    fixture.service.dispose();
  });
});

test('TH11 owner switches Direct D0/P12 and pure delay while preserving 2P/3P Extra runtime options', async () => {
  for (const playerCount of [2, 3]) {
    const f = roomFixture();
    f.service.enterRoom('th11mp', '1234', true);
    await flush();
    const socket = f.sockets[0];
    socket.open();
    const id = f.identity.lobbyClientId('th11mp');
    const seats = Array.from({ length: playerCount }, (_, i) => ({
      clientId: i ? `peer-seat${i}` : id,
      name: 'A',
      loadout: i ? 4 : 0,
      ready: true,
    }));
    socket.message({
      type: 'state',
      room: roomState(id, {
        playerCount,
        difficulty: 4,
        seats,
        predictionLimit: 12,
        adonisMode: 0,
      }),
    });
    f.service.setRollbackEnabled(true);
    assert.equal(f.service.getSnapshot().rollbackEnabled, true);
    f.service.start();
    let start = socket.sent.findLast((m) => m.type === 'start');
    assert.equal(start.adonisMode, 0);
    assert.equal(start.predictionLimit, 12);
    assert.equal(start.inputDelay, 0);
    assert.equal(start.inputDelayAuto, false);
    f.service.setRollbackEnabled(false);
    f.service.setTimingChoice(9);
    f.service.start();
    start = socket.sent.findLast((m) => m.type === 'start');
    assert.equal(start.adonisMode, 1);
    assert.equal(start.predictionLimit, 12, 'room envelope advertises cap, not active pure-delay prediction');
    assert.equal(start.inputDelay, 9);
    assert.equal(start.inputDelayAuto, false);
    socket.message({
      type: 'state',
      room: roomState(id, {
        playerCount,
        difficulty: 4,
        seats,
        phase: 'running',
        predictionLimit: 12,
        adonisMode: 1,
        inputDelay: 9,
        inputDelayAuto: false,
      }),
    });
    let options = f.service.runtimeOptions();
    assert.equal(options.netplayPredictionLimit, 0, 'pure delay bridge keeps legacy P0');
    assert.equal(options.netplayAdonisMode, 1);
    assert.equal(options.netplayInputDelay, 9);
    assert.equal(options.netplayDifficulty, 4);
    assert.equal(options.netplayPlayerCount, playerCount);
    assert.equal(options.netplayLoadouts[1].shot, 1);
    socket.message({
      type: 'state',
      room: roomState(id, {
        playerCount,
        difficulty: 4,
        seats,
        phase: 'running',
        predictionLimit: 12,
        adonisMode: 0,
        inputDelay: 0,
        inputDelayAuto: false,
      }),
    });
    options = f.service.runtimeOptions();
    assert.equal(options.netplayPredictionLimit, 12, 'real relay cap survives both typed boundaries');
    assert.equal(options.netplayAdonisMode, 0);
    assert.equal(options.netplayInputDelay, 0);
    assert.equal(options.netplayInputDelayAuto, false);
    // A relay room that requests a smaller window must not silently become a
    // different native fixed-P12 session.
    socket.message({
      type: 'state',
      room: roomState(id, {
        playerCount,
        difficulty: 4,
        seats,
        phase: 'running',
        predictionLimit: 8,
        adonisMode: 0,
        inputDelay: 0,
        inputDelayAuto: false,
      }),
    });
    assert.throws(() => f.service.runtimeOptions(), /th11mp/);
    f.service.dispose();
  }
});

test('rapid loadout changes ignore stale snapshots and cannot ready/start until latest socket echo', async () => {
  const f = await joinedRoom();
  const id = f.identity.lobbyClientId('th06mp'),
    socket = f.sockets[0];
  for (let i = 0; i < 4; i++) f.service.changeLoadout(1);
  assert.equal(f.service.getSnapshot().preferredLoadout, 0); // TH06 wraps its four choices.
  f.service.changeLoadout(1);
  assert.equal(f.service.getSnapshot().preferredLoadout, 1);
  socket.message({
    type: 'state',
    room: roomState(id, {
      seats: [
        { clientId: id, name: 'A', loadout: 0, ready: true },
        { clientId: 'peer_1234', name: 'B', loadout: 1, ready: true },
      ],
    }),
  });
  assert.equal(f.service.getSnapshot().preferredLoadout, 1);
  assert.equal(f.service.getSnapshot().loadoutPending, true);
  assert.equal(f.service.getSnapshot().ready, false);
  const before = socket.sent.length;
  await f.service.toggleReady();
  f.service.start();
  assert.equal(socket.sent.length, before);
  assert.throws(() => f.service.runtimeOptions(), /roomStateInvalid/);
  socket.message({
    type: 'state',
    room: roomState(id, {
      seats: [
        { clientId: id, name: 'A', loadout: 1, ready: false },
        { clientId: 'peer_1234', name: 'B', loadout: 1, ready: true },
      ],
    }),
  });
  assert.equal(f.service.getSnapshot().loadoutPending, false);
  await f.service.toggleReady();
  assert.equal(socket.sent.at(-1).type, 'set-ready');
  assert.equal(socket.sent.at(-1).ready, true);
  f.service.dispose();
});

test('only legacy rooms can start a viewer without a spectator roster', async () => {
  for (const roomInstance of [undefined, 'current_room']) {
    const f = roomFixture();
    const invite = owner.encodeRoomInvite({g: 'th09mp', r: '1234', a: 'join', s: true});
    f.service.restoreInvite('https://launcher.invalid/?j=' + invite);
    const socket = f.sockets[0];
    socket.open();
    const room = roomState('host', {roomInstance, spectators: undefined, phase: 'starting', startSerial: 1});
    socket.message({type: 'start', serial: 1, room});
    await flush();
    assert.equal(f.events.some(([kind]) => kind === 'launch'), !roomInstance);
    f.service.dispose();
  }
});

test('TH09 spectator invite joins without seating and waits for authoritative spectator-start', async () => {
  const f = roomFixture();
  const invite = owner.encodeRoomInvite({ g: 'th09mp', r: '1234', f: true, a: 'join', s: true });
  assert.equal(owner.decodeRoomInvite(invite).s, true);
  assert.equal(owner.decodeRoomInvite(owner.encodeRoomInvite({ g: 'th08mp', r: '1234', a: 'join', s: true })).s, true);
  f.service.restoreInvite('https://launcher.invalid/?j=' + invite, 'th09mp');
  await flush();
  const socket = f.sockets[0];
  socket.open();
  assert.equal(socket.sent.filter((m) => m.type === 'spectate').length, 1);
  const room = roomState('host', { phase: 'playing', spectatorTimeline: true, startSerial: 4 });
  socket.message({ type: 'state', room });
  await flush();
  assert.equal(
    socket.sent.some((m) => m.type === 'take-seat'),
    false,
  );
  assert.equal(
    f.events.some((e) => e[0] === 'launch'),
    false,
  );
  socket.message({ type: 'spectator-start', serial: 4, room });
  await flush();
  const launched = f.events.find((e) => e[0] === 'launch');
  assert.ok(launched);
  assert.equal(launched[1].runtimeOptions.netplaySpectator, true);
  f.service.dispose();
});

for(const product of spectatorProducts)
test(`${product} resumes an admitted spectator launch after explicit resource recovery`,async()=>{
 let installed=false;
 const f=roomFixture({testBuild:()=>true,th128LocalRoomAvailable:()=>true,prepareResources:async()=>{if(!installed)throw Error('DATA missing');}});
 f.service.enterRoom(product,'1234',false);await flush();const socket=f.sockets[0];socket.open();
 const timing=multiplayerInputTimingPolicy(multiplayerConfigForProduct(product));
 const room=roomState('host',{phase:'running',spectatorTimeline:true,startSerial:4,
  predictionLimit:timing.predictionLimit,adonisMode:timing.rollback?0:1,
  seats:[{clientId:'host',name:'A',loadout:0,ready:true},{clientId:'peer',name:'B',loadout:1,ready:true}]});
 socket.message({type:'state',room});f.service.spectate();
 socket.message({type:'spectator-start',serial:4,room});await flush();
 assert.equal(f.events.filter(e=>e[0]==='launch').length,0);assert.equal(f.service.getSnapshot().preparation.status,'failed');
 installed=true;f.service.retryPreparation();await flush();
 const launched=f.events.filter(e=>e[0]==='launch');assert.equal(launched.length,1,'resource recovery continues the already admitted launch');
 assert.equal(launched[0][1].runtimeOptions.netplaySpectator,true);
 f.service.setImporting(true);f.service.cancelImport();f.service.retryPreparation();await flush();
 assert.equal(f.events.filter(e=>e[0]==='launch').length,1,'a completed/exited same-run viewer is not restarted by another resource retry');
 f.service.dispose();
});

test('spectator resource recovery requires a pending authorized launch and current observer role', async () => {
  for (const mode of ['not-admitted', 'left-role', 'left-room', 'failed-again']) {
    let installed = false;
    const f = roomFixture({
      prepareResources: async () => {
        if (!installed) throw Error('DATA missing');
      },
    });
    f.service.enterRoom('th09mp', '1234', false);
    await flush();
    const socket = f.sockets[0];
    socket.open();
    const room = roomState('host', { phase: 'running', spectatorTimeline: true, startSerial: 4 });
    socket.message({ type: 'state', room });
    f.service.spectate();
    if (mode !== 'not-admitted') {
      socket.message({ type: 'spectator-start', serial: 4, room });
      await flush();
    }
    if (mode === 'left-role') f.service.leaveSpectator();
    if (mode === 'left-room') f.service.leave();
    installed = mode !== 'failed-again';
    f.service.retryPreparation();
    await flush();
    assert.equal(f.events.filter((e) => e[0] === 'launch').length, 0, mode);
    f.service.dispose();
  }
});

test('an in-flight spectator resource retry cannot launch after role departure or owner disposal', async () => {
  for (const action of ['leave-role', 'dispose']) {
    let recovering = false,
      finish;
    const f = roomFixture({
      prepareResources: async () => {
        if (!recovering) throw Error('DATA missing');
        await new Promise((resolve) => (finish = resolve));
      },
    });
    f.service.enterRoom('th09mp', '1234', false);
    await flush();
    const socket = f.sockets[0];
    socket.open();
    const room = roomState('host', { phase: 'running', spectatorTimeline: true, startSerial: 4 });
    socket.message({ type: 'state', room });
    f.service.spectate();
    socket.message({ type: 'spectator-start', serial: 4, room });
    await flush();
    recovering = true;
    f.service.retryPreparation();
    await flush();
    assert.equal(typeof finish, 'function');
    if (action === 'leave-role') f.service.leaveSpectator();
    else f.service.dispose();
    finish();
    await flush();
    assert.equal(f.events.filter((e) => e[0] === 'launch').length, 0, action);
    f.service.dispose();
  }
});

test('TH09 stream startup race retries the same match without a next-match warning', async () => {
  const f = roomFixture();
  f.service.enterRoom('th09mp', '1234', false);
  await flush();
  const socket = f.sockets[0];
  socket.open();
  const room = roomState('host', { phase: 'running', spectatorTimeline: true, startSerial: 4 });
  socket.message({ type: 'state', room });
  f.service.spectate();
  const count = () => socket.sent.filter((m) => m.type === 'spectate').length;
  assert.equal(count(), 1);
  const rejected = { type: 'error', error: '本局已经开始；已保留旁观席，将在下一局生效' };
  socket.message(rejected);
  socket.message(rejected);
  assert.equal(
    f.events.some((e) => e[0] === 'notify'),
    false,
  );
  f.clock.tick(999);
  assert.equal(count(), 1);
  f.clock.tick(1);
  assert.equal(count(), 2);
  socket.message(rejected);
  socket.message({ type: 'spectator-start', serial: 4, room });
  await flush();
  f.clock.tick(2000);
  assert.equal(count(), 2);
  assert.ok(f.events.some((e) => e[0] === 'launch'));
  f.service.dispose();
});

test('late starts after a successful spectator launch wait for a fresh choice or the next run', async () => {
  const attempts = [];
  const {service, sockets, identity, events} = roomFixture({
    launch: async ({snapshot}) => {
      attempts.push(snapshot.startSerial);
      if (attempts.length === 1) throw Error('failed before first frame');
    },
  });
  const id = identity.lobbyClientId('th09mp');
  service.enterRoom('th09mp', '1234', false);
  const socket = sockets[0];
  socket.open();
  const room = roomState('host', {phase: 'running', spectatorTimeline: true, startSerial: 4,
    spectators: [{clientId: id, name: 'Viewer'}]});
  socket.message({type: 'state', room});
  const admit = async (type = 'spectator-start', serial = 4) => {
    socket.message({type, serial, room: {...room, startSerial: serial}});
    await flush();
  };
  await admit();
  assert.ok(events.some(([kind, operation]) => kind === 'operation-error' && operation === 'launch'));
  await admit();
  assert.deepEqual(attempts, [4, 4], 'failed launches remain retryable');
  await admit('start');
  await admit();
  assert.deepEqual(attempts, [4, 4], 'neither delayed message reopens the same run');
  await service.leaveSpectator();
  await service.spectate();
  await admit();
  assert.deepEqual(attempts, [4, 4, 4], 'the viewer can explicitly rejoin');
  await admit('start', 5);
  await admit('spectator-start', 5);
  assert.deepEqual(attempts, [4, 4, 4, 5], 'next run starts exactly once');
  service.dispose();
});

for (const product of ['th01mp', 'th04mp', 'th10mp', 'th12mp'])
test(`${product} can leave and rejoin a spectator stream in the same restarted run`, async () => {
  const {service, sockets, identity, events} = roomFixture();
  const id = identity.lobbyClientId(product);
  service.enterRoom(product, '1234', false);
  const socket = sockets[0];
  socket.open();
  const timing = multiplayerInputTimingPolicy(multiplayerConfigForProduct(product));
  const room = roomState('host', {roomInstance: 'same_room', phase: 'running', spectatorTimeline: true,
    seats: [{clientId: 'host', loadout: 0}, {clientId: 'guest12345', loadout: 0}],
    predictionLimit: timing.predictionLimit, adonisMode: timing.rollback ? 0 : 1,
    spectators: [{clientId: id, name: 'Viewer'}], startSerial: 1});
  const next = {...room, startSerial: 2, restartFrom: 1};
  const launches = () => events.filter(([kind]) => kind === 'launch').map(([, input]) => input.snapshot.startSerial);
  const admit = (state) => socket.message({type: 'spectator-start', serial: state.startSerial, room: state});
  socket.message({type: 'state', room});
  admit(room);
  await flush();
  await service.leaveSpectator();
  await service.spectate();
  admit(room);
  await flush();
  assert.deepEqual(launches(), [1, 1]);
  socket.message({type: 'start', serial: 2, room: next});
  await flush();
  admit(next);
  await flush();
  assert.deepEqual(launches(), [1, 1, 2]);
  await service.leaveSpectator();
  admit(next);
  await service.spectate();
  admit(room);
  admit({...next, roomInstance: 'other_room'});
  socket.message({type: 'start', serial: 2, room: next});
  await flush();
  assert.deepEqual(launches(), [1, 1, 2], 'a delayed start cannot renew spectator admission');
  admit(next);
  await flush();
  admit(next);
  await flush();
  assert.deepEqual(launches(), [1, 1, 2, 2], 'one fresh admission reopens the same run');
  assert.equal(service.getSnapshot().seat, null);
  service.dispose();
});

test('late spectator messages cannot undo a departure or displace a new player on the same connection', async () => {
  const {service, sockets, identity, events, clock} = roomFixture();
  const id = identity.lobbyClientId('th09mp');
  service.enterRoom('th09mp', '1234', false);
  const socket = sockets[0];
  socket.open();
  const watching = roomState('host', {phase: 'running', spectatorTimeline: true, startSerial: 4,
    spectators: [{clientId: id, name: 'Viewer'}]});
  socket.message({type: 'state', room: watching});
  await service.leaveSpectator();
  const delayed = () => {
    socket.message({type: 'spectator-waiting', serial: 4, room: watching});
    socket.message({type: 'spectator-start', serial: 4, room: watching});
  };
  socket.message({type: 'state', room: watching});
  delayed();
  await flush();
  assert.equal(service.getSnapshot().spectatorRequested, false);
  assert.equal(events.some(([kind]) => kind === 'launch'), false);
  clock.tick(2000);
  assert.equal(socket.sent.some(row => row.type === 'spectate'), false);

  const lobby = roomState('host', {startSerial: 4});
  socket.message({type: 'state', room: lobby});
  await service.takeSeat(1);
  socket.message({type: 'state', room: {...lobby, seats: [lobby.seats[0], {clientId: id, loadout: 0}]}});
  delayed();
  assert.equal(service.getSnapshot().seat, 1);
  assert.equal(service.getSnapshot().room.phase, 'lobby');
  socket.message({type: 'state', room: {...lobby, spectators: watching.spectators}});
  assert.equal(service.getSnapshot().spectatorRequested, true, 'host can still move the new player to spectator');
  service.dispose();
});

test('a spectator admission must belong to its snapshot and cannot roll a newer run back', async () => {
  const {service, sockets, events} = roomFixture();
  service.enterRoom('th09mp', '1234', false);
  const socket = sockets[0];
  socket.open();
  const current = roomState('host', {phase: 'running', spectatorTimeline: true, startSerial: 5});
  const previous = {...current, startSerial: 4, difficulty: 0};
  socket.message({type: 'state', room: current});
  await service.spectate();
  socket.message({type: 'spectator-waiting', serial: 4, room: previous});
  socket.message({type: 'spectator-start', serial: 4, room: previous});
  socket.message({type: 'spectator-start', serial: 5, room: previous});
  socket.message({type: 'spectator-start', serial: 5, room: {...current, playerCount: 9}});
  await flush();
  assert.equal(service.getSnapshot().room.difficulty, current.difficulty);
  assert.equal(events.some(([kind]) => kind === 'launch'), false);
  socket.message({type: 'spectator-start', serial: 5, room: current});
  await flush();
  assert.deepEqual(events.filter(([kind]) => kind === 'launch').map(([, input]) => input.snapshot.startSerial), [5]);
  service.dispose();
});

test('leaving a pending TH09 spectator seat cancels admission retry', async () => {
  const f = roomFixture();
  f.service.enterRoom('th09mp', '1234', false);
  await flush();
  const socket = f.sockets[0];
  socket.open();
  socket.message({
    type: 'state',
    room: roomState('host', { phase: 'running', spectatorTimeline: true, startSerial: 4 }),
  });
  f.service.spectate();
  socket.message({ type: 'error', error: '本局已经开始；已保留旁观席，将在下一局生效' });
  f.service.leaveSpectator();
  f.clock.tick(2000);
  assert.equal(socket.sent.filter((m) => m.type === 'spectate').length, 1);
  f.service.dispose();
});

test('TH09 ordinary room entry during play neither seats nor starts the visitor', async () => {
  const f = roomFixture();
  const invite = owner.encodeRoomInvite({ g: 'th09mp', r: '1234', f: true, a: 'join' });
  f.service.restoreInvite('https://launcher.invalid/?j=' + invite, 'th09mp');
  await flush();
  const socket = f.sockets[0];
  socket.open();
  const room = roomState('host', { phase: 'running', spectatorTimeline: true, startSerial: 4 });
  socket.message({ type: 'state', room });
  await flush();
  socket.message({ type: 'spectator-start', serial: 4, room });
  await flush();
  assert.equal(f.service.getSnapshot().spectatorRequested, false);
  assert.equal(
    socket.sent.some((m) => m.type === 'take-seat' || m.type === 'spectate'),
    false,
  );
  assert.equal(
    f.events.some((e) => e[0] === 'launch'),
    false,
  );
  f.service.dispose();
});

test('TH09 directory admits full and starting rooms before spectator history is ready', () => {
  for (const phase of ['lobby', 'starting', 'running']) {
    assert.equal(
      owner.directoryRoomCanEnter({
        product: 'th09mp',
        code: '1234',
        phase,
        capacity: 2,
        players: 2,
        ready: 0,
        difficulty: 1,
        joinable: false,
        spectatable: false,
        seats: [
          { initial: 'A', online: true },
          { initial: 'B', online: true },
        ],
      }),
      true,
      phase,
    );
  }
});

for(const product of spectatorProducts.filter(product=>!multiplayerConfigForProduct(product).inGameSelection))test(`Directory observer intent never auto-reserves a player seat: ${product}`,async()=>{
  const f=roomFixture({testBuild:()=>true,th128LocalRoomAvailable:()=>true});
  assert.equal(f.service.restoreInvite('https://launcher.invalid/?j='+owner.encodeRoomInvite({g:product,r:'1234',f:true,a:'join',s:true}),product),true);
  await flush();const socket=f.sockets.at(-1);socket.open();
  socket.message({type:'state',room:roomState('other_host',{seats:[{clientId:'other_host',name:'A',loadout:0,ready:true},{clientId:'other_guest',name:'B',loadout:1,ready:true}]})});
  await flush();assert.equal(socket.sent.some(m=>m.type==='take-seat'),false);
  assert.equal(socket.sent.some(m=>m.type==='spectate'),true);
  assert.equal(f.service.getSnapshot().spectatorRequested,true);f.service.dispose();
});

for (const phase of ['lobby', 'playing'])
  test(`directory join falls back to a spectator when a room fills or starts: ${phase}`, async () => {
    const f = roomFixture();
    assert.equal(
      f.service.restoreInvite(
        'https://launcher.invalid/?j=' + owner.encodeRoomInvite({ g: 'th06mp', r: '1234', f: true, a: 'join' }),
        'th06mp',
      ),
      true,
    );
    await flush();
    const socket = f.sockets.at(-1);
    socket.open();
    socket.message({
      type: 'state',
      room: roomState('other_host', {
        phase,
        seats: [
          { clientId: 'other_host', name: 'A', loadout: 0, ready: true },
          { clientId: 'other_guest', name: 'B', loadout: 1, ready: true },
        ],
      }),
    });
    await flush();
    assert.equal(
      socket.sent.some((message) => message.type === 'take-seat'),
      false,
    );
    assert.equal(
      socket.sent.some((message) => message.type === 'spectate'),
      true,
    );
    assert.equal(f.service.getSnapshot().spectatorRequested, true);
    f.service.dispose();
  });

test('public nickname commits only an authoritative approval and ignores stale connection replies', async () => {
  const f = await joinedRoom(),
    socket = f.sockets.at(-1),
    before = f.service.getSnapshot().displayName;
  socket.message({ type: 'nickname-status', name: '', status: 'rejected', nextChangeAt: 0, retryAt: 0 });
  assert.equal(f.service.setDisplayName(' Ａlice '), 'Alice');
  assert.deepEqual(socket.sent.at(-1), { type: 'set-name', name: 'Alice' });
  assert.equal(f.service.getSnapshot().displayName, before);
  assert.equal(f.service.getSnapshot().nickname.status, 'reviewing');
  socket.message({
    type: 'nickname-status',
    name: before,
    status: 'queued',
    pendingName: 'Alice',
    nextChangeAt: 0,
    retryAt: 0,
  });
  assert.equal(f.service.getSnapshot().displayName, before);
  assert.equal(f.service.getSnapshot().nickname.pendingName, 'Alice');
  const queuedCount = socket.sent.length;
  assert.equal(f.service.setDisplayName('Replacement'), 'Alice');
  assert.equal(socket.sent.length, queuedCount, 'a saved pending draft cannot be overwritten');
  socket.message({
    type: 'nickname-status',
    name: 'Alice',
    status: 'approved',
    nextChangeAt: Date.now() + 86400000,
    retryAt: 0,
  });
  assert.equal(f.service.getSnapshot().displayName, 'Alice');
  socket.message({
    type: 'nickname-status',
    name: 'Alice',
    status: 'cooldown',
    nextChangeAt: Date.now() + 86400000,
    retryAt: 0,
  });
  assert.equal(f.service.getSnapshot().displayName, 'Alice');
  f.service.dispose();
  socket.message({ type: 'nickname-status', name: 'Stale', status: 'approved', nextChangeAt: 0, retryAt: 0 });
  assert.notEqual(f.service.getSnapshot().displayName, 'Stale');
});

test('existing local nickname migrates only after the moderation handshake without publishing the legacy initial', async () => {
  const f = await joinedRoom(),
    socket = f.sockets.at(-1);
  socket.message({ type: 'nickname-status', name: '', status: 'idle', nextChangeAt: 0, retryAt: 0 });
  assert.deepEqual(socket.sent.at(-1), { type: 'set-name', name: 'Alice Wonder' });
  assert.equal(f.service.getSnapshot().nickname.status, 'reviewing');
  f.service.dispose();
});

test('repeated replay grants publish a single saved notice per match even across reconnect', async () => {
  const queue = createReplayUploads('th09', {upload:async ()=>'saved'});
  const {service,identity,sockets}=roomFixture({runtime:()=>({requestReplayUpload:queue.request})});
  const id=identity.lobbyClientId('th09mp');
  const grant={type:'competition-replay-upload',game:'th09',serial:2,session:'th09mp-1234/2',
    start:48,token:'fixture',expiresAt:Date.now()+10000};
  try {
    service.enterRoom('th09mp','1234',false);
    const first=sockets[0];
    const state={type:'state',room:roomState(id,{startSerial:2})};
    first.open();first.message(state);
    const scope = new URL(service.runtimeOptions().netplayUrl).searchParams.get('replayScope');
    queue.capture(grant.session,grant.start,Uint8Array.of(1,2,3),scope);
    first.message(grant);first.message(grant);
    await flush();
    first.close(1006);service.reconnect();
    sockets[1].open();sockets[1].message(state);sockets[1].message(grant);
    await flush();
    assert.deepEqual(sockets.flatMap(socket=>socket.sent.filter(m=>m.type==='competition-replay-saved')),
      [{type:'competition-replay-saved',game:'th09',receipt:'saved'}]);
  } finally {queue.close();service.dispose();}
});

test('only a matching seated player reports a final result once, scoped to the gameplay run', async () => {
  let serial=1,role='player=0';
  const runtime={getLauncherControlContext:()=>({game:'th09',runtimeVariant:'multiplayer',
    options:{netplayUrl:'ws://relay.invalid/?room=th09mp-1234&run='+serial+'&'+role+
      '&replayScope='+new URL(service.runtimeOptions().netplayUrl).searchParams.get('replayScope')}})};
  const {service,identity,sockets}=roomFixture({runtime:()=>runtime,isLaunched:()=>true});
  const id=identity.lobbyClientId('th09mp');
  const match={game:'th09',start:15,frames:500,winner:0,characters:[1,2]};
  const roster=startSerial=>({type:'state',room:roomState(id,{phase:'running',startSerial})});
  try {
    service.enterRoom('th09mp','1234',false);
    const socket=sockets[0];
    socket.open();socket.message(roster(1));
    service.acceptMatch({...match,winner:undefined,frames:300});
    service.acceptMatch(match);service.acceptMatch(match);
    socket.message(roster(2));
    service.acceptMatch(match); // The game is still finishing run 1.
    serial=2;
    role='spectator='+id;service.acceptMatch(match);
    role='player=1';service.acceptMatch(match);
    role='player=0';service.acceptMatch({...match,winner:1});
    const reports=socket.sent.filter(m=>m.type==='competition-match').map(m=>[m.serial,m.frames,m.winner]);
    assert.deepEqual(reports,[[1,300,undefined],[1,500,0],[2,500,1]]);
  } finally {service.dispose();}
});

test('Web replay receipts stay with their Relay duel when room, run and start are reused', {timeout: 20000}, async () => {
  const game = 'th09', product = 'th09mp', code = '8937', start = 10;
  const secret = 'local-fixture-only-competition-at-least-32-characters';
  const rounds = [], uploads = [], notices = [];
  // Relay talks only to this loopback fixture. Replay bytes stay in memory.
  const api = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    response.setHeader('Content-Type', 'application/json');
    if (request.url.includes('/chat/events')) return setTimeout(() => response.end('[]'), 100);
    if (request.url.includes('/chat/history')) return response.end('{"entries":[],"throughId":0}');
    if (request.url !== '/api/internal/th09/rounds') return response.end('{"bannedUntil":0}');
    const round = JSON.parse(body);
    rounds.push(round);
    response.end(JSON.stringify({
      players: [{games: 1, wins: 1}, {games: 1, wins: 0}],
      settlement: {game, id: rounds.length, author: 'fixture', settledAt: Date.now(), changes: []},
      replayUpload: {game, token: 'local-grant-' + rounds.length, expiresAt: Date.now() + 15000},
    }));
  });
  // Keep both Web runtimes alive across the two distinct room lifetimes.
  const frames = [0, 1].map(() => runtimeFixture(owner, {prepareCode: async entry => ({url: entry, generation: hash})}));
  let username;
  vi.stubGlobal('__multiplayerAccountRequest', (_path, {challenge}) => ({
    ticket: issueRoomNickname(secret, challenge, username, {userId: username, sessionId: 'test-' + username, profile: {username}}),
  }));
  vi.stubGlobal('fetch', (path, {headers, body}) => new Promise(resolve => {
    uploads.push({path, token: headers.Authorization, bytes: [...body],
      finish: receipt => resolve({ok: true, json: async () => ({receipt})})});
  }));
  try {
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    for (const frame of frames) await frame.prepare({...managedPlan(game), runtimeVariant: 'multiplayer'}, {roomReturn: true});
    await withLocalRelay(async ({fixture, sockets, wait}) => {
      const seats = frames.map((frame, seat) => {
        const f = fixture({
          memberId: () => 'member_web_' + seat,
          runtime: () => frame.service,
          isLaunched: () => frame.service.getSnapshot().launched,
          prepareResources: async () => ({runtimeGeneration: hash}),
          async launch({runtimeOptions}) {
            const configuring = frame.service.configurePreparedRoom(frame.service.getSnapshot().epoch, runtimeOptions);
            await flush(); frame.ack('configure'); await configuring;
            const launching = frame.service.launch();
            await flush(); frame.ack('launch'); await launching;
          },
        });
        f.identity.retainLobbyClientId(product, 'web_user_' + seat);
        return f;
      });
      const players = seats.map(f => f.service);
      const primary = frames[0], epoch = primary.service.getSnapshot().epoch;
      // Inspect both sides of the handoff. A bad notice from Web must fail
      // the test even if Relay would then reject the stale receipt.
      function observe(socket, messages) {
        socket.on('message', data => messages.push(JSON.parse(data.toString())));
        const send = socket.send.bind(socket);
        socket.send = data => {
          const message = JSON.parse(data);
          if (message.type === 'competition-replay-saved') notices.push(message.receipt);
          send(data);
        };
        return socket;
      }
      let previous;
      for (const id of [1, 2]) {
        const messages = seats.map(() => []);
        for (const [seat, player] of players.entries()) {
          username = seat ? 'testbob' : 'testalice';
          player.enterRoom(product, code, seat === 0);
          observe(sockets.at(-1), messages[seat]);
          await wait(() => messages[seat].some(m => m.type === 'nickname-status' && m.registered), 'local player admitted');
          if (seat) await player.takeSeat(seat);
          await wait(() => player.getSnapshot().seat === seat && player.getSnapshot().preparation?.status === 'ready', 'seat ready');
        }
        await wait(() => bothSeated(...players), 'both players seated');
        for (const player of players) await player.toggleReady();
        await wait(() => players[0].getSnapshot().canStart, 'both ready');
        players[0].start();
        await wait(() => frames.every(frame => frame.service.getSnapshot().launched), 'both Web players launched');
        // Simulate the game frame's ready signal, then let the real Relay
        // admit both routes and replace each original lobby socket.
        const channels = [];
        for (const [seat, frame] of frames.entries()) {
          const url = new URL(frame.service.getLauncherControlContext().options.netplayUrl);
          url.searchParams.set('players', '2');
          for (const signal of [false, true]) {
            if (signal) url.searchParams.set('signal', '1');
            const socket = new WebSocket(url);
            channels.push(socket);
            sockets.push(socket);
            if (signal) socket.on('open', () => socket.send(JSON.stringify({type: 'rtc-ready'})));
          }
          const openGame = address => observe(seats[seat].ports.createSocket(address), messages[seat]);
          assert.equal(await players[seat].transferRoomToGame(1, openGame), true);
        }
        await wait(() => players.every(player => player.getSnapshot().room?.phase === 'running'), 'gameplay admitted');
        const room = messages[0].find(m => m.type === 'start').room;
        const options = primary.service.getLauncherControlContext().options;
        const url = new URL(options.netplayUrl), scope = url.searchParams.get('replayScope');
        const session = product + '-' + code + '/1';
        assert.equal(url.searchParams.get('run'), '1');
        assert.equal(url.searchParams.get('roomInstance'), room.roomInstance);
        assert.ok(scope?.endsWith('.' + room.competitionDuelId));
        const capture = (value, replayScope) => primary.host.__eaglerCaptureReplayV1({
          game, epoch, session, start, replayScope, bytes: Uint8Array.of(value),
        });
        if (previous) {
          assert.notEqual(room.roomInstance, previous.room.roomInstance);
          assert.notEqual(room.competitionDuelId, previous.room.competitionDuelId);
          assert.notEqual(scope, previous.scope);
          capture(99, previous.scope);
          // Old games echo only the public session. It is now ambiguous.
          capture(98);
        } else {
          // The first room is the only known owner of this session.
          capture(id);
          capture(97, scope);
        }
        capture(id, scope);
        capture(id, scope);
        const result = {game, version: 1, start, frames: 4000, winner: 0, characters: [0, 1]};
        for (const player of players) {player.acceptMatch(result); player.acceptMatch(result);}
        await wait(() => uploads.length === id, 'synthetic upload');
        const grant = messages[0].find(m => m.type === 'competition-replay-upload');
        assert.equal(grant.session, session);
        assert.equal(grant.start, start);
        assert.equal(grant.duelId, room.competitionDuelId);
        const round = rounds[id - 1];
        assert.deepEqual(round.players, ['testalice', 'testbob']);
        assert.equal(round.duelId, grant.duelId);
        assert.equal(round.roundId, '1:10');
        // Retrying the same grant must return the first task's receipt,
        // even after a different duel reuses this exact session and frame.
        const request = {...grant, replayScope: scope};
        const retry = primary.service.requestReplayUpload(request);
        assert.equal(uploads[id - 1].path, '/api/v1/th09/replays');
        assert.deepEqual(uploads[id - 1].bytes, [id]);
        assert.equal(uploads[id - 1].token, 'Bearer local-grant-' + id);
        const uploadedAt = Date.now();
        const receipt = signReplayReceipt(secret, {...round, uploadedAt}, game);
        if (previous) {
          // Finish A only after B has its own grant and upload in flight.
          uploads[0].finish(previous.receipt);
          assert.equal(await previous.retry, previous.receipt);
          await flush();
          assert.deepEqual(notices, [], 'the late first receipt cannot be forwarded to the new room');
          uploads[1].finish(receipt);
          assert.equal(await retry, receipt);
          assert.equal(await primary.service.requestReplayUpload(request), receipt);
          await wait(() => messages.every(list => list.some(m => m.settlement?.replayUploadedAt === uploadedAt)), 'both players see the current receipt');
          assert.deepEqual(notices, [receipt]);
          for (const list of messages) {
            assert.deepEqual(list.flatMap(m => m.settlement?.replayUploadedAt ? [m.settlement.id] : []), [2]);
          }
          assert.equal(uploads.length, 2);
          assert.equal(rounds.length, 2);
        }
        previous = {room, scope, receipt, retry};
        for (const socket of channels) socket.close();
        await wait(() => players.every(player => player.getSnapshot().room?.phase === 'lobby'), 'both games returned');
        for (const frame of frames) {
          const {launchSerial} = frame.outbound.findLast(m => m.command === 'launch');
          frame.event('room-menu', {launchSerial}); await flush(); frame.ack('configure'); await flush();
        }
        for (const player of players) player.leave();
        await wait(() => sockets.every(s => s.readyState === WebSocket.CLOSED), 'old room retired');
      }
    }, {ACCOUNT_RELAY_SECRET: secret, ACCOUNT_API_INTERNAL_URL: 'http://127.0.0.1:' + api.address().port,
      EAGLER_NETPLAY_PUBLIC_NICKNAMES: '0', EAGLER_NETPLAY_COMPETITION_OUTBOX: resolve(work, 'rounds.sqlite')});
  } finally {
    vi.unstubAllGlobals();
    for (const frame of frames) {await frame.service.close({discardUnsaved: true}); frame.service.dispose();}
    api.closeAllConnections();
    await new Promise(resolve => api.close(resolve));
  }
});

test('TH19 live relay settles matching reports from both Web seats, including a late final before rematch',
  {timeout: 20000}, async () => {
  await withLocalRelay(async ({fixture, sockets, wait}) => {
    const product = 'th19mp', code = '1935', session = product + '-' + code + '/1';
    async function join(id, host) {
      let options;
      const runtime = {
        getSnapshot: () => ({epoch: 41}),
        getLauncherControlContext: () => ({game:'th19', runtimeVariant:'multiplayer', options}),
        subscribeRoomReturns: () => () => {},
      };
      const f = fixture({memberId: () => 'member_' + id, runtime: () => runtime,
        launch: async context => {options = context.runtimeOptions;}, isLaunched: () => !!options});
      f.identity.retainLobbyClientId(product, id);
      f.service.enterRoom(product, code, host);
      await wait(() => f.service.getSnapshot().room?.synced, id + ' joined');
      return {...f, options: () => options};
    }
    const host = await join('host_1935', true), guest = await join('guest_1935', false);
    const players = [host, guest];
    await guest.service.takeSeat(1);
    await wait(() => bothSeated(host.service, guest.service), 'both players seated');
    for (const player of players) await player.service.toggleReady();
    await wait(() => host.service.getSnapshot().canStart, 'both players ready');
    host.service.start();

    const channels = [];
    for (const player of players) {
      await wait(player.options, 'TH19 launch with gameplay URL');
      assert.equal(await player.service.transferRoomToGame(1, player.ports.createSocket), true);
      for (const signal of [false, true]) {
        const address = new URL(player.options().netplayUrl);
        address.searchParams.set('players', '2');
        if (signal) address.searchParams.set('signal', '1');
        const socket = new WebSocket(address);
        channels.push(socket);
        sockets.push(socket);
        if (signal) socket.on('open', () => socket.send(JSON.stringify({type:'rtc-failed'})));
      }
    }
    const all = check => players.every(p => check(p.service.getSnapshot().room));
    await wait(() => all(room => room.phase === 'running'), 'TH19 route barrier');
    for (const [player, f] of players.entries()) f.service.acceptMatch({session, player, start:0, frames:3600});
    await wait(() => all(room => room.seats.slice(0, 2).every(seat => seat.stats?.minutes === 1)), 'two Web progress reports');
    host.service.acceptMatch({session, player:0, start:0, frames:3611, winner:1});
    for (const socket of channels) socket.close();
    await wait(() => all(room => room.phase === 'lobby'), 'back to the same room');
    assert.equal(host.service.getSnapshot().room.seats[1].stats.wins, 0);
    guest.service.acceptMatch({session, player:1, start:0, frames:3611, winner:1});
    await wait(() => all(room => room.seats[1].stats.wins === 1 && room.seats[0].stats.losses === 1),
      'late P2 result matches P1 after gameplay sockets closed');
  }, {EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:'1'});
});

test('TH19 keeps final results with the original room, run and player when an iframe is reused', () => {
  const options = {netplayUrl:'ws://relay.invalid/?room=th19mp-1234&run=1&player=0', netplayPlayer:0};
  const controls = {game:'th19', runtimeVariant:'multiplayer', options};
  const runtime = {getLauncherControlContext: () => controls};
  const {service, identity, sockets} = roomFixture({runtime:() => runtime, isLaunched:() => true});
  const id = identity.lobbyClientId('th19mp');
  const report = {session:'th19mp-1234/1', player:0, start:0, frames:1818, winner:0};
  const roster = startSerial => ({type:'state', room:roomState(id, {phase:'running', startSerial})});
  try {
    service.enterRoom('th19mp', '1234', false);
    const socket = sockets[0];
    socket.open();
    socket.message(roster(1));
    service.acceptMatch({...report, frames:600, winner:undefined});
    socket.message(roster(2));
    service.acceptMatch(report); // The lobby has changed but the game is still finishing.
    options.netplayUrl = options.netplayUrl.replace('run=1', 'run=2');
    service.acceptMatch(report); // An old runtime-info event arrives in the reused iframe.
    const current = {...report, session:'th19mp-1234/2', winner:1};
    for (const patch of [{session:undefined}, {session:'th19mp-1235/2'}, {player:1}, {start:1}, {frames:0}, {winner:2}])
      service.acceptMatch({...current, ...patch});
    options.netplaySpectator = true;
    service.acceptMatch(current);
    options.netplaySpectator = false;
    service.acceptMatch(current);
    service.acceptMatch(current);
    service.acceptMatch({...current, frames:2400, winner:undefined});
    assert.deepEqual(socket.sent.filter(m => m.type.endsWith('-match')), [
      {type:'th09-match', serial:1, start:0, frames:600},
      {type:'th09-match', serial:2, start:0, frames:1818, winner:1},
    ]);
  } finally {service.dispose();}
});
