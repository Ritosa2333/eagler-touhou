import {relayFailureDetail} from './network-failure';
import {th128RoomAvailable} from './runtime-entry-authority';
import type {RelayAttempt} from '../../src/launcher/relay-entry-routing.mts';
import {normalizePublicNickname} from '../../src/contracts/public-nickname.mts';
import {
  PRODUCT_IDS,
  gameIdForProduct,
  isMultiplayerProductId,
  multiplayerConfigForProduct,
  productEnabledForBuild,
  type MultiplayerProductId,
} from '../../src/contracts/product-catalog.mts';
import { validateSiteManifest, type SiteManifest } from '../../src/contracts/site-manifest.mts';
import {
  multiplayerControlMode,
  generateMultiplayerRoomCode,
  type MultiplayerIdentityStore,
} from '../../src/launcher/multiplayer-identity.mts';
import { buildMultiplayerDirectoryRelayUrl } from '../../src/launcher/multiplayer-relay-url.mts';
import type { MultiplayerRoomSessionStore } from '../../src/launcher/multiplayer-room-session.mts';
import {normalizeRoomName} from '../../../common/contracts/room-name.mjs';
import { encodeRoomInvite, ROOM_INVITE_KEY } from '../../src/launcher/room-invite.mts';
import type { UiMessageKey, UiMessageParams } from '../../src/launcher/i18n.mts';
import { parseTh09PlayerStats, type Th09PlayerStats } from '../../src/launcher/th09-room-stats.mts';
import {parseRoomAccountProfile, type RoomAccountProfile} from '../../src/launcher/room-account-profile.mts';

export type DirectoryConnection = 'loading' | 'live' | 'offline' | 'unsupported' | 'missing';
export type DirectoryFormMode = 'create' | 'join';
export interface DirectorySeat {
  loadout?: number;
  name?: string;
  profile?: RoomAccountProfile;
  machineSign?: string;
  stats?: Th09PlayerStats;
  initial: string;
  ready: boolean;
  online: boolean;
  controlMode: ReturnType<typeof multiplayerControlMode>;
}
export interface DirectoryRoom {
  roomName?: string;
  startedAt?: number;
  createdAt?: number;
  listeningTrack?: { name: string; artist: string };
  product: MultiplayerProductId;
  code: string;
  capacity: 2 | 3;
  players: number;
  ready: number;
  difficulty: number;
  spectators: number;
  phase: 'lobby' | 'playing';
  joinable: boolean;
  spectatable?: boolean;
  seats: readonly (DirectorySeat | null)[];
  disableCheatMovement: boolean;
  challengeMode: boolean;
  disableFocus?: boolean;
  rapidFire?: boolean;
  ballCount?: number;
  unrated?: boolean;
}
export interface DirectoryMembership {
  product: MultiplayerProductId;
  code: string;
  recoveryToken: string;
}
/** An in-memory binding for one admission, never saved in room or navigation state. */
export interface DisconnectedSeat extends DirectoryMembership {
  memberId: string;
  clientId: string;
  relayUrl: string;
}
export interface DirectoryForm {
  roomName?: string;
  mode: DirectoryFormMode;
  product: MultiplayerProductId | '';
  capacity: 2 | 3;
  difficulty: number;
  code: string;
  visibility: 'public' | 'private';
  disableCheatMovement: boolean;
  unrated?: boolean;
  validationMessage: string;
}
export interface DirectorySnapshot {
  roomNames?: boolean;
  products: readonly MultiplayerProductId[];
  selectedProduct: MultiplayerProductId | '';
  rooms: readonly DirectoryRoom[];
  visibleRooms: readonly DirectoryRoom[];
  roomCounts: ReadonlyMap<string, number>;
  mine: DirectoryMembership | null;
  recovering: DirectoryMembership | null;
  supportsRecovery: boolean;
  globalRoomCodes: boolean;
  connection: DirectoryConnection;
  connectionInterrupted: boolean;
  connectionDetail?: string;
  loading: boolean;
  initialized: boolean;
  leaving: boolean;
  total: number;
  notice: string;
  form: Readonly<DirectoryForm>;
  siteManifest: SiteManifest | null;
}
export interface DirectorySocket {
  readonly failedAttempts?: readonly RelayAttempt[];
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', listener: (event: { code: number; reason?: string }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
}
export interface LobbyDirectoryOptions {
  /** Separate original-directory 10s manifest request, not the 12s launcher bootstrap. */
  loadSiteManifest(signal: AbortSignal): Promise<unknown>;
  createSocket(url: string): DirectorySocket;
  memberId(): string;
  identity: MultiplayerIdentityStore;
  sessions: MultiplayerRoomSessionStore;
  sessionStorage: Pick<Storage, 'getItem' | 'removeItem'> | null;
  translate(key: UiMessageKey, params?: UiMessageParams): string;
  launcherUrl(): string;
  navigateToRoom(url: string): void;
  selectedProduct?: string;
  /** Prefer local filtering while the full directory fits in one response. */
  clientSideFiltering?: boolean;
  testBuild?: boolean;
  /** Router normalizes the directory filter; this service never writes history. */
  onSelectedProductNormalized?(product: MultiplayerProductId): void;
  randomWord?(): number;
  setTimeout?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
}
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
function readDirectory(data: unknown) {
  let message: Record<string, unknown> | null;
  try {
    message = record(JSON.parse(String(data)));
  } catch {
    return null;
  }
  if (message?.type !== 'directory' || message.version !== 1 || !Array.isArray(message.rooms)) return null;
  const active = record(message.mine);
  const mine: DirectoryMembership | null =
    active &&
    typeof active.product === 'string' &&
    isMultiplayerProductId(active.product) &&
    typeof active.code === 'string' &&
    /^\d{4,8}$/.test(active.code)
      ? {
          product: active.product,
          code: active.code,
          recoveryToken: typeof active.recoveryToken === 'string' ? active.recoveryToken : '',
        }
      : null;
  return {message, rooms: message.rooms, mine};
}
function sendRelease(socket: DirectorySocket, recoveryToken: string) {
  socket.send(JSON.stringify({type: 'release-membership', recoveryToken}));
}
const bounded = (value: unknown, max: number) =>
  Math.max(0, Math.min(max, Math.trunc(Number(value) || 0)));
export function directoryRoomState(room: DirectoryRoom): 'recruiting' | 'full' | 'playing' {
  return room.phase !== 'lobby' ? 'playing' : room.players >= room.capacity ? 'full' : 'recruiting';
}
export function directoryRoomCanEnter(room: DirectoryRoom): boolean {
  // Membership is independent of this engine's ability to catch up mid-game.
  // A full/playing room admits a spectator, who may wait for the next run.
  return directoryRoomState(room) !== 'recruiting' || room.joinable;
}
export function directoryRoomSpectatorEntry(room: DirectoryRoom): boolean {
  return directoryRoomState(room) !== 'recruiting' && directoryRoomCanEnter(room);
}
/** Source authority: main src/launcher/lobby.mts. No DOM, history, gameplay or
 * new form fields. Starting this owner is explicit; construction performs no I/O. */
export function createLobbyDirectory(options: LobbyDirectoryOptions) {
  const listeners = new Set<() => void>();
  const later = options.setTimeout ?? ((callback, delay) => setTimeout(callback, delay));
  const cancel = options.clearTimeout ?? ((timer) => clearTimeout(timer));
  type Timer = ReturnType<typeof setTimeout> | null;
  let reconnectTimer: Timer = null,
    handshakeTimer: Timer = null,
    filterTimer: Timer = null;
  let listTimer: Timer = null,
    directoryReplyTimer: Timer = null,
    recoveryTimer: Timer = null;
  let socket: DirectorySocket | null = null;
  let pendingLeave: {seat: DisconnectedSeat; title: boolean; source?: DirectorySocket; deadline: Timer} | null = null;
  let relay = '',
    requestedProduct = '',
    loadedProduct: string | null = null;
  let retryCount = 0,
    bootRunning = false,
    disposed = false;
  let bootController: AbortController | null = null;
  let bootGeneration = 0;
  let pendingEntry: { owner: object | undefined; run(): void } | null = null;
  let localFiltering = options.clientSideFiltering === true;
  const requestedFilter = (product = snapshot.selectedProduct) => localFiltering ? '' : product;
  const initialProduct = isMultiplayerProductId(options.selectedProduct || '')
    ? (options.selectedProduct as MultiplayerProductId)
    : '';
  let snapshot: DirectorySnapshot = Object.freeze({
    products: [],
    selectedProduct: initialProduct,
    rooms: [],
    visibleRooms: [],
    roomCounts: new Map(),
    mine: null,
    recovering: null,
    supportsRecovery: false,
    globalRoomCodes: false,
    connection: 'loading',
    connectionInterrupted: false,
    loading: true,
    initialized: false,
    leaving: false,
    total: 0,
    notice: '',
    siteManifest: null,
    form: Object.freeze({
      mode: 'create',
      product: '',
      capacity: 2,
      difficulty: 1,
      code: '',
      visibility: 'public',
      disableCheatMovement: false,
      validationMessage: '',
    }),
  });
  function publish(patch: Partial<DirectorySnapshot> = {}) {
    if (disposed) return;
    const next = { ...snapshot, ...patch };
    if (next.connection === 'live') {next.connectionInterrupted = false; next.connectionDetail = undefined;}
    else if (next.connection !== 'loading') next.connectionInterrupted = true;
    next.loading =
      next.connection === 'loading' ||
      (next.connection === 'live' && loadedProduct !== requestedFilter(next.selectedProduct));
    next.visibleRooms = next.loading
      ? []
      : next.rooms.filter((room) => !next.selectedProduct || room.product === next.selectedProduct);
    snapshot = Object.freeze(next);
    for (const listener of listeners) listener();
  }
  function notice(key: UiMessageKey) {
    publish({ notice: options.translate(key) });
  }
  function returnMessage() {
    try {
      const message = options.sessionStorage?.getItem('eagler-lobby-message');
      if (message) {
        publish({ notice: message });
        options.sessionStorage?.removeItem('eagler-lobby-message');
      }
    } catch {}
  }
  function clear(timer: Timer) {
    if (timer !== null) cancel(timer);
  }
  function disconnect() {
    if (pendingLeave?.source) cancelDisconnectedLeave();
    clear(reconnectTimer);
    clear(handshakeTimer);
    clear(listTimer);
    clear(directoryReplyTimer);
    clear(recoveryTimer);
    reconnectTimer = handshakeTimer = listTimer = directoryReplyTimer = recoveryTimer = null;
    const previous = socket;
    socket = null;
    if (snapshot.recovering) publish({ recovering: null });
    if (previous && previous.readyState < 2) previous.close(1000, 'leave directory');
  }
  function scheduleReconnect() {
    if (disposed || snapshot.leaving) return;
    clear(reconnectTimer);
    reconnectTimer = later(
      () => {
        reconnectTimer = null;
        if (relay) connect();
        else void initialize();
      },
      Math.min(20000, 1500 * 2 ** Math.min(retryCount++, 4)),
    );
  }
  function refresh() {
    if (disposed || socket?.readyState !== 1) return;
    requestedProduct = requestedFilter();
    socket.send(JSON.stringify({ type: 'refresh', product: requestedProduct }));
    if (directoryReplyTimer === null) {
      const requestedSocket = socket;
      directoryReplyTimer = later(() => {
        if (socket !== requestedSocket) return;
        publish({connection: 'offline', connectionDetail: options.translate('network.relayNoReply')});
        disconnect();
        scheduleReconnect();
      }, 20000);
    }
    clear(listTimer);
    listTimer = null;
    if (loadedProduct !== requestedFilter())
      listTimer = later(() => {
        listTimer = null;
        if (socket?.readyState === 1 && loadedProduct !== requestedFilter()) refresh();
      }, 3000);
  }
  function parseRoom(value: unknown): DirectoryRoom | null {
    const row = record(value);
    if (
      !row ||
      typeof row.product !== 'string' ||
      !isMultiplayerProductId(row.product) ||
      !snapshot.products.includes(row.product) ||
      typeof row.code !== 'string' ||
      !/^\d{4,8}$/.test(row.code)
    )
      return null;
    const policy = multiplayerConfigForProduct(row.product)!;
    const capacity = Number(row.capacity) as 2 | 3;
    if (!policy.playerCounts.includes(capacity)) return null;
    const input = Array.isArray(row.seats)
      ? row.seats
      : Array.isArray(row.initials)
        ? row.initials
        : [];
    const seats = Array.from({ length: capacity }, (_, index): DirectorySeat | null => {
      const value = input[index];
      if (value == null) return null;
      const seat = record(value);
      const initial =
        [
          ...String(seat?.initial ?? value)
            // biome-ignore lint/suspicious/noControlCharactersInRegex: Strip C0 and DEL controls from remote player initials.
            .replace(/[\u0000-\u001f\u007f]/g, '')
            .trim(),
        ][0] || '?';
      const profile = parseRoomAccountProfile(seat?.profile);
      return Object.freeze({
        initial,
        ...(profile ? {profile} : {}),
        ...(Number.isInteger(seat?.loadout) && Number(seat?.loadout) >= 0 && Number(seat?.loadout) < policy.loadouts.length ? {loadout: Number(seat?.loadout)} : {}),
        ...(row.publicNames === true ? {name:normalizePublicNickname(seat?.name)} : {}),
        ...((row.product === 'th03mp' || row.product === 'th075mp' || row.product === 'th09mp' || row.product === 'th19mp')
          ? {
              machineSign:
                typeof seat?.machineSign === 'string'
                  ? [
                      ...seat.machineSign
                        .replace(
                          // biome-ignore lint/suspicious/noControlCharactersInRegex: Remote machine labels must exclude C0, DEL and invisible direction controls.
                          /[\u0000-\u001f\u007f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g,
                          '',
                        )
                        .trim(),
                    ]
                      .slice(0, 128)
                      .join('')
                  : '',
              stats: parseTh09PlayerStats(seat?.stats),
            }
          : {}),
        ready: seat?.ready === true,
        online: seat?.online !== false,
        controlMode: multiplayerControlMode(seat?.controlMode),
      });
    });
    const track = record(row.listeningTrack);
    const trackName = typeof track?.name === 'string' ? track.name.slice(0, 64).trim() : '';
    const roomName = normalizeRoomName(row.roomName);
    return Object.freeze({
      ...(roomName ? {roomName} : {}),
      ...(trackName ? {listeningTrack: {
        name: trackName,
        artist: typeof track?.artist === 'string' ? track.artist.slice(0, 64).trim() : '',
      }} : {}),
      product: row.product,
      code: row.code,
      capacity,
      seats: Object.freeze(seats),
      disableCheatMovement: row.disableCheatMovement === true,
      challengeMode: row.challengeMode === true,
      ...(row.product === 'th02mp' ? {disableFocus: row.disableFocus === true,rapidFire:row.rapidFire !== false} : {}),
      ...(row.product === 'th01mp' ? {ballCount:[1,2,3,4,6,8,9].includes(row.ballCount as number) ? row.ballCount as number : 2} : {}),
      ...(row.unrated === true && row.product === 'th09mp' ? {unrated: true} : {}),
      players: seats.filter(Boolean).length,
      ready: bounded(row.ready, capacity),
      spectators: bounded(row.spectators, 999),
      difficulty: bounded(row.difficulty, policy.difficulties.length - 1),
      phase: row.phase === 'lobby' ? 'lobby' : 'playing',
      joinable: row.joinable === true,
      spectatable: row.phase !== 'lobby' && row.spectatable === true,
      ...(typeof row.startedAt === 'number' && Number.isSafeInteger(row.startedAt) && row.startedAt > 0 ? {startedAt: row.startedAt} : {}),
      ...(typeof row.createdAt === 'number' && Number.isSafeInteger(row.createdAt) && row.createdAt > 0 ? {createdAt: row.createdAt} : {}),
    });
  }
  function cancelDisconnectedLeave() {
    const request = pendingLeave;
    if (!request) return;
    pendingLeave = null;
    clear(request.deadline);
    if (request.title && request.source && request.source.readyState < 2)
      request.source.close(1000, 'leave directory');
  }
  function checkDisconnectedLeave(source: DirectorySocket, memberId: string, reply: ReturnType<typeof readDirectory>) {
    const request = pendingLeave;
    if (request?.source !== source) return;
    const {seat, title} = request, mine = reply?.mine;
    // Only the first response on the original attempt can authorize release.
    // Re-entry (even at the same address) rotates the membership token.
    try {
      if (source.readyState !== 1 || reply?.message.membershipRecovery !== true ||
          seat.memberId !== memberId || options.memberId() !== memberId ||
          options.identity.lobbyClientId(seat.product) !== seat.clientId ||
          mine?.product !== seat.product || mine.code !== seat.code || mine.recoveryToken !== seat.recoveryToken)
        return;
      if (title) sendRelease(source, seat.recoveryToken);
      else if (socket === source && snapshot.mine === mine) releaseMembership();
    } finally {
      if (request === pendingLeave) cancelDisconnectedLeave();
    }
  }
  function releaseDisconnectedSeat(seat: DisconnectedSeat, destination: 'lobby' | 'title' = 'lobby') {
    cancelDisconnectedLeave();
    if (disposed || !seat.recoveryToken || options.memberId() !== seat.memberId) return;
    const title = destination === 'title';
    pendingLeave = {seat, title, deadline: later(cancelDisconnectedLeave, 8000)};
    // Ordinary Leave already returns to the directory. The TH09 title keeps
    // its solo game open, so use one query without starting directory retries.
    if (!title) return;
    try {
      const query = options.createSocket(buildMultiplayerDirectoryRelayUrl(seat.relayUrl, seat.memberId));
      pendingLeave.source = query;
      const stop = () => {if (pendingLeave?.source === query) cancelDisconnectedLeave();};
      query.addEventListener('message', event => checkDisconnectedLeave(query, seat.memberId, readDirectory(event.data)));
      query.addEventListener('close', stop);
      query.addEventListener('error', stop);
    } catch {
      cancelDisconnectedLeave();
    }
  }
  function connect() {
    disconnect();
    if (!relay || disposed || snapshot.leaving) return;
    loadedProduct = null;
    requestedProduct = '';
    localFiltering = options.clientSideFiltering === true;
    publish({ connection: 'loading', roomCounts: new Map() });
    let next: DirectorySocket, memberId: string;
    try {
      memberId = options.memberId();
      next = options.createSocket(buildMultiplayerDirectoryRelayUrl(relay, memberId));
      if (pendingLeave) pendingLeave.source = next;
    } catch {
      cancelDisconnectedLeave();
      publish({connection: 'offline', connectionDetail: relayFailureDetail(options.translate)});
      scheduleReconnect();
      return;
    }
    socket = next;
    let received = false;
    handshakeTimer = later(() => {
      if (socket !== next || received) return;
      publish({connection: 'offline', connectionDetail: options.translate('network.relayNoReply')});
      disconnect();
      scheduleReconnect();
    }, 20000);
    next.addEventListener('message', (event) => {
      if (disposed || socket !== next) return;
      const reply = readDirectory(event.data);
      if (!reply) {
        checkDisconnectedLeave(next, memberId, null);
        return;
      }
      const {message, mine} = reply;
      const first = !received;
      received = true;
      retryCount = 0;
      clear(handshakeTimer);
      handshakeTimer = null;
      clear(directoryReplyTimer);
      directoryReplyTimer = null;
      let recovering = snapshot.recovering,
        noticeText = snapshot.notice;
      if (recovering && mine?.recoveryToken !== recovering.recoveryToken) {
        clear(recoveryTimer);
        recoveryTimer = null;
        if (!mine) options.sessions.clear(recovering.product);
        recovering = null;
        noticeText = options.translate(mine ? 'lobby.releaseChanged' : 'lobby.released');
      }
      const page = reply.rooms.slice(0, 200);
      const candidates = page
        .map(parseRoom)
        .filter((room): room is DirectoryRoom => room !== null);
      // Older relays may retain empty rows while a previous Runtime socket
      // remains open. Keep rows and their total consistent across versions.
      const rooms = candidates.filter(room => room.players > 0 || room.spectators > 0);
      loadedProduct =
        typeof message.product === 'string' ? message.product : first ? '' : requestedProduct;
      // A capped all-games response cannot answer every per-game filter.
      const reportedTotal = bounded(message.total, 100000);
      const total = rooms.length + Math.max(0, reportedTotal - page.length);
      const truncatedDirectory = loadedProduct === '' && reportedTotal > page.length;
      const switchToServerFiltering = localFiltering && truncatedDirectory;
      if (switchToServerFiltering) localFiltering = false;
      // Product selection must not turn other games' counts into zero.
      const roomCounts = new Map(loadedProduct ? snapshot.roomCounts : []);
      if (loadedProduct) roomCounts.set(loadedProduct, total);
      else if (!truncatedDirectory) {
        for (const product of snapshot.products) roomCounts.set(product, 0);
        for (const {product} of rooms) roomCounts.set(product, (roomCounts.get(product) ?? 0) + 1);
      }
      if (loadedProduct === requestedFilter()) {
        clear(listTimer);
        listTimer = null;
      }
      publish({
        mine,
        recovering,
        notice: noticeText,
        supportsRecovery: message.membershipRecovery === true,
        globalRoomCodes: message.globalRoomCodes === true,
        roomNames: message.roomNames === true,
        rooms: Object.freeze(rooms),
        roomCounts,
        total,
        connection: 'live',
      });
      checkDisconnectedLeave(next, memberId, reply);
      if ((first || switchToServerFiltering) && requestedFilter()) refresh();
    });
    next.addEventListener('close', (event) => {
      if (disposed || socket !== next) return;
      if (pendingLeave?.source === next) cancelDisconnectedLeave();
      socket = null;
      const hadRecovery = snapshot.recovering !== null;
      clear(recoveryTimer);
      recoveryTimer = null;
      clear(handshakeTimer);
      handshakeTimer = null;
      const unsupported = !received && event.code === 1008;
      publish({
        recovering: null,
        connectionInterrupted: true,
        connectionDetail: received ? options.translate('network.relayClosed', {code: event.code})
          : relayFailureDetail(options.translate, next.failedAttempts, event.code),
        ...(hadRecovery ? { notice: options.translate('lobby.releaseFailed') } : {}),
        connection: unsupported ? 'unsupported' : received ? 'loading' : 'offline',
      });
      if (!unsupported) scheduleReconnect();
    });
    next.addEventListener('error', () => {
      if (disposed || socket !== next) return;
      publish({connection: 'offline', connectionDetail: relayFailureDetail(options.translate, next.failedAttempts)});
      disconnect();
      scheduleReconnect();
    });
  }
  function retry() {
    if (disposed || snapshot.leaving) return;
    retryCount = 0;
    clear(reconnectTimer);
    reconnectTimer = null;
    if (relay) connect();
    else void initialize();
  }
  function formDefaults(product: MultiplayerProductId | '') {
    const policy = product ? multiplayerConfigForProduct(product) : null;
    return { product, capacity: policy?.playerCounts[0] ?? 2,
      difficulty: product === 'th03mp' ? 3 : Math.min(1, (policy?.difficulties.length ?? 2) - 1) } as const;
  }
  async function initialize() {
    if (bootRunning || disposed || snapshot.leaving) return;
    bootRunning = true;
    const generation = ++bootGeneration;
    const controller = new AbortController();
    bootController = controller;
    publish({ connection: 'loading' });
    if (!snapshot.initialized) returnMessage();
    let deadline: Timer = null;
    let abortLoad: (() => void) | null = null;
    try {
      const manifest = validateSiteManifest(
        await Promise.race([
          options.loadSiteManifest(controller.signal),
          new Promise<never>((_, reject) => {
            abortLoad = () => reject(new Error('directory manifest aborted'));
            controller.signal.addEventListener('abort', abortLoad, { once: true });
          }),
          new Promise<never>((_, reject) => {
            deadline = later(() => {
              controller.abort();
              reject(new Error('directory manifest timeout'));
            }, 10000);
          }),
        ]),
      );
      if (disposed || generation !== bootGeneration || snapshot.leaving) return;
      const products = PRODUCT_IDS.filter(
        (product): product is MultiplayerProductId =>
          isMultiplayerProductId(product) &&
          (product !== 'th128mp' || th128RoomAvailable(manifest, options.launcherUrl())) &&
          productEnabledForBuild(product, options.testBuild === true || manifest.shared.testBuild === true) &&
          !!manifest.games[gameIdForProduct(product)]?.multiplayerRuntime,
      );
      const selectedProduct = !snapshot.selectedProduct ? '' : products.includes(snapshot.selectedProduct as MultiplayerProductId)
        ? snapshot.selectedProduct
        : products[0] || '';
      relay = manifest.shared.netplayRelay || '';
      publish({
        products: Object.freeze(products),
        selectedProduct,
        siteManifest: manifest,
        form: Object.freeze({ ...snapshot.form, ...formDefaults(products[0] || '') }),
      });
      if (selectedProduct) options.onSelectedProductNormalized?.(selectedProduct);
      if (!relay) publish({ connection: 'missing' });
      else connect();
    } catch {
      if (!disposed && generation === bootGeneration && !snapshot.leaving) {
        publish({connection: 'offline', connectionDetail: options.translate('network.manifestUnavailable')});
        scheduleReconnect();
      }
    } finally {
      clear(deadline);
      if (abortLoad) controller.signal.removeEventListener('abort', abortLoad);
      if (generation === bootGeneration) {
        bootRunning = false;
        bootController = null;
        if (!disposed) publish({ initialized: true });
      }
    }
  }
  function selectProduct(product: string) {
    if (
      (product !== '' && !isMultiplayerProductId(product)) ||
      snapshot.selectedProduct === product ||
      (product !== '' && (snapshot.initialized || snapshot.products.length > 0) &&
        !snapshot.products.includes(product as MultiplayerProductId))
    )
      return;
    // A room return can supply its filter before this view's first manifest.
    // Keep that request for initialize() to validate against the loaded catalog.
    if (!localFiltering) loadedProduct = null;
    publish({ selectedProduct: product as MultiplayerProductId | '' });
    clear(filterTimer);
    if (localFiltering) return;
    filterTimer = later(() => {
      filterTimer = null;
      refresh();
    }, 180);
  }
  function prepareForm(mode: DirectoryFormMode): boolean {
    if (snapshot.connection !== 'live' || snapshot.leaving || !snapshot.products.length)
      return false;
    if (snapshot.mine) {
      notice('lobby.conflict');
      return false;
    }
    pendingEntry = null;
    const product = snapshot.selectedProduct || snapshot.form.product || snapshot.products[0];
    publish({
      form: Object.freeze({
        ...snapshot.form,
        ...formDefaults(product),
        mode,
        roomName: '',
        validationMessage: '',
      }),
    });
    return true;
  }
  function restoreFormMode(mode: DirectoryFormMode) {
    if (snapshot.form.mode !== mode)
      publish({ form: Object.freeze({ ...snapshot.form, mode, validationMessage: '' }) });
  }
  function updateForm(
    patch: Partial<
      Pick<
        DirectoryForm,
        'product' | 'capacity' | 'difficulty' | 'code' | 'visibility' | 'disableCheatMovement' | 'unrated' | 'roomName'
      >
    >,
  ) {
    const next = { ...snapshot.form };
    if (
      patch.product !== undefined &&
      isMultiplayerProductId(patch.product) &&
      snapshot.products.includes(patch.product)
    )
      Object.assign(next, formDefaults(patch.product));
    const policy = next.product ? multiplayerConfigForProduct(next.product) : null;
    if (patch.capacity !== undefined && policy?.playerCounts.includes(patch.capacity))
      next.capacity = patch.capacity;
    if (
      patch.difficulty !== undefined &&
      Number.isInteger(patch.difficulty) &&
      patch.difficulty >= 0 &&
      patch.difficulty < (policy?.difficulties.length ?? 0)
    )
      next.difficulty = patch.difficulty;
    if (patch.code !== undefined) {
      next.code = patch.code;
      next.validationMessage = '';
    }
    if (patch.visibility === 'public' || patch.visibility === 'private') {
      next.visibility = patch.visibility;
      next.validationMessage = '';
    }
    if (patch.disableCheatMovement !== undefined)
      next.disableCheatMovement = patch.disableCheatMovement;
    if (patch.unrated !== undefined) next.unrated = patch.unrated;
    if (patch.roomName !== undefined) next.roomName = patch.roomName;
    publish({ form: Object.freeze(next) });
  }
  function enterRoom(
    product: MultiplayerProductId,
    code: string,
    created: boolean,
    playerCount?: 2 | 3,
    difficulty = 1,
    visibility: 'public' | 'private' = 'public',
    disableCheatMovement = false,
    spectator = false,
    unrated = false,
    initialRoomName?: string,
  ) {
    if (disposed || snapshot.leaving || snapshot.connection !== 'live') return;
    if (snapshot.mine) {
      notice('lobby.conflict');
      return;
    }
    const policy = multiplayerConfigForProduct(product)!;
    options.identity.lobbyClientId(product);
    if (created)
      options.sessions.save(product, {
        ...(initialRoomName ? {initialRoomName} : {}),
        room: {
          code,
          playerCount: playerCount || policy.playerCounts[0],
          difficulty,
          created: true,
          visibility,
          disableCheatMovement,
          ...(product === 'th09mp' ? {disableLocalChargePriority: true} : {}),
          ...(product === 'th09mp' && unrated ? {unrated: true} : {}),
        },
        seat: 0,
        spectatorRequested: false,
        roomSettingsOpen: false,
      });
    const url = new URL(options.launcherUrl());
    url.searchParams.set(
      ROOM_INVITE_KEY,
      encodeRoomInvite({
        g: product,
        r: code,
        f: true,
        a: created ? 'create' : 'join',
        s: spectator,
        ...(created
          ? {
              p: playerCount || policy.playerCounts[0],
              d: difficulty,
              v: visibility,
              c: disableCheatMovement,
              u: unrated,
            }
          : {}),
      }),
    );
    publish({ leaving: true });
    disconnect();
    options.navigateToRoom(url.href);
  }
  function submitForm(owner?: object): 'close' | 'invalid-code' | 'unavailable' {
    const form = snapshot.form;
    if (
      !isMultiplayerProductId(form.product) ||
      !snapshot.products.includes(form.product) ||
      snapshot.mine ||
      snapshot.connection !== 'live' ||
      snapshot.leaving
    )
      return 'unavailable';
    let code = form.code.trim();
    if (form.mode === 'join' && !/^\d{4,8}$/.test(code)) {
      publish({
        form: Object.freeze({ ...form, validationMessage: options.translate('lobby.invalidCode') }),
      });
      return 'invalid-code';
    }
    const created = form.mode === 'create';
    const requestedName = created ? form.roomName?.trim() : undefined;
    const initialRoomName = normalizeRoomName(form.roomName);
    if (requestedName && (!snapshot.roomNames || !initialRoomName)) return 'unavailable';
    if (created) {
      code = generateMultiplayerRoomCode(options.randomWord);
      while (snapshot.rooms.some((room) => (snapshot.globalRoomCodes || room.product === form.product) && room.code === code))
        code = String(1000 + ((Number(code) - 999) % 9000));
    }
    const product = !created && snapshot.globalRoomCodes
      ? snapshot.rooms.find(room => room.code === code)?.product ?? form.product
      : form.product;
    pendingEntry = {
      owner,
      run: () =>
        enterRoom(
          product,
          code,
          created,
          form.capacity,
          form.difficulty,
          form.visibility,
          form.disableCheatMovement,
          false,
          form.unrated,
          requestedName ? initialRoomName ?? undefined : undefined,
        ),
    };
    return 'close';
  }
  function formDidClose(owner?: object, commit = true) {
    // A retired dialog may clean up after another form submitted. Only its
    // own receipt can consume or discard the single pending entry.
    if (pendingEntry?.owner !== owner) return;
    const action = pendingEntry;
    pendingEntry = null;
    if (commit) action?.run();
  }
  function joinRoom(product: MultiplayerProductId, code: string) {
    const current = snapshot.rooms.find((room) => room.product === product && room.code === code);
    if (!current || !directoryRoomCanEnter(current)) return;
    enterRoom(
      product,
      code,
      false,
      undefined,
      1,
      'public',
      false,
      directoryRoomSpectatorEntry(current),
    );
  }
  function releaseMembership() {
    if (
      !snapshot.supportsRecovery ||
      !snapshot.mine?.recoveryToken ||
      snapshot.recovering ||
      socket?.readyState !== 1
    )
      return;
    const recovering = { ...snapshot.mine };
    publish({ recovering });
    sendRelease(socket, recovering.recoveryToken);
    recoveryTimer = later(() => {
      recoveryTimer = null;
      publish({ recovering: null });
      notice('lobby.releaseFailed');
    }, 8000);
  }
  function refreshRooms() {
    if (snapshot.connection === 'live') {
      loadedProduct = null;
      publish();
      refresh();
    } else retry();
  }
  function pageHide() {
    cancelDisconnectedLeave();
    publish({ leaving: true });
    clear(filterTimer);
    filterTimer = null;
    disconnect();
    bootGeneration++;
    bootController?.abort();
    bootController = null;
    bootRunning = false;
    pendingEntry = null;
  }
  function resumeView() {
    if (disposed) return;
    if (snapshot.leaving) {
      publish({ leaving: false });
      returnMessage();
      retry();
    } else if (!snapshot.initialized) void initialize();
  }
  function pageShow(persisted: boolean) {
    if (persisted) {
      publish({ leaving: false });
      returnMessage();
      retry();
    }
  }
  function offline() {
    if (!snapshot.leaving) {
      if (socket?.readyState === 1) refresh();
      else retry();
    }
  }
  function visibilityChanged(visible: boolean) {
    if (!visible || snapshot.leaving) return;
    if (socket?.readyState === 1) refresh();
    else if (snapshot.connection !== 'unsupported') retry();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    initialize,
    selectProduct,
    prepareForm,
    restoreFormMode,
    updateForm,
    submitForm,
    formDidClose,
    joinRoom,
    releaseMembership,
    releaseDisconnectedSeat,
    cancelDisconnectedLeave,
    refreshRooms,
    retry,
    resumeView,
    pageHide,
    pageShow,
    offline,
    visibilityChanged,
    online: retry,
    networkChanged: retry,
    dispose() {
      if (disposed) return;
      pageHide();
      disposed = true;
      listeners.clear();
    },
  };
}
export type LobbyDirectoryService = ReturnType<typeof createLobbyDirectory>;
