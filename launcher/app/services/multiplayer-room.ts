import {replayMatchKey} from '../../../common/browser/competition-replay-upload.mjs';
import {competitionForProduct,normalizeMatch} from '../../../common/contracts/competition.mjs';
import {validInitialStock,initialStockSettings} from '../../src/contracts/initial-stock.mts';
import {validTh128FreezeMotivationMultiplier} from '../../src/launcher/th128-freeze-motivation.mts';
import {relayFailureDetail} from './network-failure';
import {AccountRequestError, accountRequest} from './account-client';
import {TH19_VERSUS_RULES,validTh19VersusRules} from '../../src/launcher/th19-versus-rules.mts';
import {normalizePublicNickname, parsePublicNicknameState, type PublicNicknameState} from '../../src/contracts/public-nickname.mts';
import {
  validTh15ChapterThreshold,
  defaultTh15ChapterThreshold,
} from "../../src/launcher/th15-chapter-reward.mts";
import {
  gameIdForProduct,
  isMultiplayerProductId,
  multiplayerConfigForProduct,
  multiplayerInputTimingPolicy,
  type MultiplayerProductId,
} from '../../src/contracts/product-catalog.mts';
import {multiplayerDisplayInitial, type MultiplayerIdentityStore} from '../../src/launcher/multiplayer-identity.mts';
import {
  normalizeMultiplayerLobbySnapshot,
  type NormalizedMultiplayerLobbySnapshot,
  type MultiplayerResourceProgress,
  type StartupRoute,
} from '../../src/launcher/multiplayer-lobby-snapshot.mts';
import {
  normalizePreferredLoadout,
  type MultiplayerPreferenceStore,
} from '../../src/launcher/multiplayer-preferences.mts';
import {validRoomInstance, type MultiplayerRoomSessionSnapshot, type MultiplayerRoomSessionStore} from '../../src/launcher/multiplayer-room-session.mts';
import {normalizeRoomName} from '../../../common/contracts/room-name.mjs';
import {
  buildMultiplayerLobbyRelayUrl,
  buildMultiplayerGameplayRelayUrl,
  multiplayerTransportRoomId,
  multiplayerGameplayPlayer,
} from '../../src/launcher/multiplayer-relay-url.mts';
import {
  buildMultiplayerRuntimeOptions,
  type MultiplayerRuntimeOptions,
} from '../../src/launcher/multiplayer-runtime-options.mts';
import { recommendMultiplayerInputTiming } from '../../src/launcher/multiplayer-input-timing.mts';
import {th09CharacterLoadout} from '../../src/launcher/th09-room-stats.mjs';
import {ratingSettled,ratingGameForProduct} from '../models/competitive-games';
import {
  parseMeasuredNetplayTiming,
  resolveAdonisPredictionReserve,
} from '../../src/contracts/netplay-timing.mts';
import { resolveRoomInvite, normalizeRoomCode } from '../../src/launcher/route-state.mts';
import type { MultiplayerRoomState } from '../../src/launcher/app-types.mts';
import type { UiMessageKey, UiMessageParams } from '../../src/launcher/i18n.mts';
import type { DecisionStore } from '../models/decisions';
import type { DirectorySocket, DisconnectedSeat } from './lobby-directory';
import { errorText } from './error-text';
import {isAbortError} from './abort-signals';
import type {RoomActionSound} from './room-action-audio';
import type {RuntimeRoomReturnContext, RuntimeService} from './runtime';
import {createRoomInputWait, type RoomInputWaitState} from './room-input-wait';
import {roomHandoffSocket} from './room-handoff-socket';

export type RoomSocket = DirectorySocket & {
  addEventListener(type: 'open', listener: () => void): void;
};
export interface RoomSettingsInput {
  replayAutoSave?: boolean;
  touchMovementMode: string;
  touchEnabled: boolean;
  mobileDevice: boolean;
  iceServers: unknown;
}
export interface RoomPreparationProgress extends MultiplayerResourceProgress {
  error: string;
  loaded?: number;
  total?: number;
  title?: string;
}
export interface RoomOwnerSnapshot {
  inputWait?: RoomInputWaitState;
  roomNames?: boolean;
  roomNameStatus?: RoomNameStatus | null;
  product: MultiplayerProductId | null;
  resolvingProduct: boolean;
  room: Readonly<MultiplayerRoomState> | null;
  epoch: number;
  fromDirectory: boolean;
  connected: boolean;
  connectionDetail?: string;
  directorySupported: boolean;
  controlModesSupported: boolean;
  globalRoomCodes?: boolean;
  listenTogetherSupported?: boolean;
  seat: number | null;
  ready: boolean;
  spectatorRequested: boolean;
  preferredLoadout: number;
  loadoutPending: boolean;
  displayName: string;
  nickname?: Readonly<PublicNicknameState> | null;
  roomSettingsOpen: boolean;
  startSerial: number;
  preparation: Readonly<RoomPreparationProgress> | null;
  launchBusy: boolean;
  checkBusy: boolean;
  timingChoice: 'auto' | number;
  rollbackEnabled: boolean;
  preferTurn: boolean;
  canStart: boolean;
  canNudge?: boolean;
  localClientId: string;
}
type RoomNameStatus = 'reviewing' | 'saved' | 'approved' | 'rejected' | 'invalid' | 'unavailable' | 'rate-limited';
export interface RoomOperationContext {
  /** Only a confirmed run can select a previously published program. */
  agreedGeneration?: string;
  /** Recheck only. The current run must stay playable if consent fails. */
  checkingRestart?: boolean;
  product: MultiplayerProductId;
  roomCode: string;
  epoch: number;
  signal: AbortSignal;
  isCurrent(): boolean;
}
export type RoomPreparationReport = (progress: RoomPreparationProgress, action?: 'reload') => void;
export interface RoomLaunchContext extends RoomOperationContext {
  /** A title handoff or a cold restart can replace the prepared document before launch ACK. */
  onRuntimeStarted?(epoch: number): void;
  waitOnInputLoss?: boolean;
  runtimeOptions: MultiplayerRuntimeOptions;
  snapshot: RoomOwnerSnapshot;
  restarting?: boolean;
}
export interface MultiplayerRoomPorts {
  identity: MultiplayerIdentityStore;
  sessions: MultiplayerRoomSessionStore;
  preferences: MultiplayerPreferenceStore;
  memberId(): string;
  /** No account data is sent to the frame. Null while resolving an identity change. */
  competitionAccountRevision?(): number | null;
  createSocket(url: string): RoomSocket;
  relayUrl(product: MultiplayerProductId): string;
  /** Local TH128 room availability must come from this document's validated Host. */
  th128LocalRoomAvailable?(): boolean;
  settings(): RoomSettingsInput;
  setMovementMode(mode: 'touch' | 'joystick'): void;
  decisions: DecisionStore;
  translate(key: UiMessageKey, params?: UiMessageParams): string;
  notify(message: string, duration?: number): void;
  onActionSound?(sound: RoomActionSound): void;
  /** Main's real install-only/worker-aware preparation. Never reports synthetic ready. */
  prepareResources(
    context: RoomOperationContext,
    report: RoomPreparationReport,
  ): Promise<{runtimeGeneration: string} | void>;
  preparationFailed(error: unknown, context: RoomOperationContext): void;
  beginManualImport(context: RoomOperationContext): void;
  /** Main app6830 clears manual install-only recovery before an accepted retry. */
  beforePreparationRetry?(): void;
  releasePreparedResources?(): void;
  beforeRoleChange?(context: RoomOperationContext): Promise<boolean>;
  /** Own input warnings, TH09 title handoff, fullscreen, first-frame/path gate and error continuation. */
  launch(context: RoomLaunchContext): Promise<void>;
  onTeamExit?(run: RuntimeRoomReturnContext): void;
  /** Real multiplayer Runtime, omitNetplay, first frame, then return to room without save RPC. */
  checkGame(context: RoomOperationContext): Promise<void>;
  operationFailed(
    error: unknown,
    kind: 'launch' | 'check',
    context: RoomOperationContext,
  ): void | Promise<void>;
  isLaunched(): boolean;
  canReuseRuntime?(): boolean;
  runtime?(): RuntimeService | null;
  routes: {
    restore(input: { product: MultiplayerProductId; code: string; fromDirectory: boolean }): void;
    enter(input: { product: MultiplayerProductId; code: string; created: boolean }): void;
    settleInvite(): void;
    switchProduct?(input: {product: MultiplayerProductId; code: string; fromDirectory: boolean; spectator: boolean}): void;
    leave(input: { product: MultiplayerProductId; fromDirectory: boolean; message?: string; removed?: boolean }): void;
  };
  network: {
    reset(reconnecting?: boolean): void;
    receive(message: Record<string, unknown>): unknown;
    minimumRtt(clientIds: string[]): number | null;
    suspend?(): void;
  };
  quickChat?: { receive(message: Record<string, unknown>): void };
  music?: {receive(message: Record<string, unknown>): void};
  online?(): boolean;
  visible?(): boolean;
  now?(): number;
  random?(): number;
  setTimeout?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
}
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const roomIdentityRetryDelays = [350, 1100];
const validDuelId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);

function isTemporaryRoomIdentityFailure(error: unknown) {
  return isAbortError(error) || (error instanceof AccountRequestError && (
    error.code === 'ACCOUNT_API_UNAVAILABLE' ||
    (error.code === 'ACCOUNT_REQUEST_FAILED' && error.status === undefined)
  ));
}

/** Extracted business ownership from main app.mts440–780,974–1091,6796–6849,
 * 7552–7940. Native/Router ports retain their original owners; no DOM/history. */
export function createMultiplayerRoom(ports: MultiplayerRoomPorts) {
  const listeners = new Set<() => void>();
  const later = ports.setTimeout ?? ((callback, delay) => setTimeout(callback, delay));
  const cancel = ports.clearTimeout ?? ((timer) => clearTimeout(timer));
  let room: MultiplayerRoomState | null = null;
  let product: MultiplayerProductId | null = null;
  let redirectProduct: MultiplayerProductId | null = null;
  let socket: RoomSocket | null = null,
    socketRoom = '',
    clientId = '';
  let membership: DisconnectedSeat | null = null;
  let registeredName = false;
  type RoomIdentityRequest = {
    challenge: string;
    controller: AbortController;
    retry?: ReturnType<typeof setTimeout>;
  };
  let identityRequest: RoomIdentityRequest | undefined;
  function cancelRoomIdentity() {
    const request = identityRequest;
    if (!request) return;
    identityRequest = undefined;
    request.controller.abort();
    if (request.retry !== undefined) cancel(request.retry);
  }
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null,
    reconnectAttempt = 0;
  let stopped = false,
    disposed = false,
    epoch = 0,
    intent: 'create' | 'join' = 'join',
    autoSeat = false;
  let ownerController = new AbortController();
  let launchedSpectatorSerial = 0,
    spectatorResumeSerial = 0;
  let leftSpectator = false;
  let resourceRetrySpectatorSerial = 0;
  let appliedStartSerial = 0;
  let unloadedStart: MultiplayerRoomSessionSnapshot['unloadedStart'];
  let interruptedStart: {clientId: string; serial: number; seat: number; roomInstance: string} | undefined;
  let reportedFinal: {serial: number; start: number} | null = null;
  const announcedReplays = new Set<string>();
  let duelId: string | undefined;
  // A duel spans runs. The public session and frame distinguish rounds within
  // it. The local room epoch also isolates legacy relays without a duel ID.
  function replayScope(duel = duelId) {
    const account = ports.competitionAccountRevision?.();
    return account === null ? undefined : [epoch, account ?? 0, duel ?? ''].join('.');
  }
  let launching: {controller: AbortController; current: () => boolean} | null = null;
  let queuedLaunch: {current: () => boolean; start?: number; restarting: boolean} | null = null;
  let retryAfterResult: {id: string; serial: number; seat: number; socket: RoomSocket | null} | null = null;
  let spectatorRetryTimer: ReturnType<typeof setTimeout> | null = null;
  function cancelSpectatorRetry() {
    if (spectatorRetryTimer !== null) cancel(spectatorRetryTimer);
    spectatorRetryTimer = null;
  }
  function spectatorFollowsRestart() {
    return launchedSpectatorSerial > 0 && room?.restartFrom === launchedSpectatorSerial;
  }
  function retrySpectatorAdmission() {
    if (spectatorRetryTimer !== null || ports.isLaunched() && !spectatorFollowsRestart()) return;
    const ownedEpoch = epoch;
    spectatorRetryTimer = later(() => {
      spectatorRetryTimer = null;
      if (!current(ownedEpoch) || !state.connected || !state.spectatorRequested || room?.phase === 'lobby') return;
      spectatorResumeSerial = 0;
      resumeSpectator();
    }, 1000);
  }
  let preparation: {
    epoch: number;
    controller: AbortController;
    task: Promise<void>;
    rechecking: boolean;
  } | null = null;
  type RoomDecision = {
    controller: AbortController;
    valid(): boolean;
    movement?: Promise<boolean>;
  };
  let roomDecision: RoomDecision | undefined;
  type SeatChoice = {index: number; confirmed?: number; task?: Promise<void>};
  type RoleChange = RoomOperationContext & {choice?: SeatChoice};
  let roleChange: RoleChange | undefined;
  // A seat can recur before the first reply. Count moves per seat and
  // consume one only on an actual change, since Relay repeats rosters.
  const sentSeats = new Map<number, number>();
  let lastSentSeat: number | undefined;
  type ReadyCheck = {phase: 'movement' | 'resources'};
  let readyCheck: ReadyCheck | null = null;
  let readyCancelled = false, resetReadyOnAdmission = false;
  let preparedRuntimeGeneration: string | undefined;
  let runtimeVersionsSupported = false;
  let programCheckSupported = false;
  let programCheck: {id: string; controller: AbortController; current(): boolean} | null = null;
  let runReturnSupported = false;
  let runAbandonSupported = false;
  let inputWait: ReturnType<typeof createRoomInputWait> | undefined;
  function clearInputWait() {
    inputWait?.close();
    inputWait = undefined;
  }
  let handoff: ReturnType<typeof roomHandoffSocket> | null = null;
  let gameOwner: {serial: number; open: (url: string) => RoomSocket} | null = null;
  let restartVoteSupported = false;
  let unsubscribeRoomReturn: (() => void) | null = null;
  let returnedRun: {epoch: number; serial: number; clientId: string; player: number; returned: boolean; launchFailed?: boolean; sentSocket: RoomSocket | null} | null = null;
  function clearRoomReturn() {
    clearInputWait();
    unsubscribeRoomReturn?.();
    unsubscribeRoomReturn = null;
    returnedRun = null;
  }
  function reportRoomReturn() {
    const run = returnedRun;
    if (!run?.returned || !room || !current(run.epoch) || !runReturnSupported || !state.connected ||
        !socket || socket.readyState !== 1 || run.sentSocket === socket ||
        state.startSerial !== run.serial || room?.phase === 'lobby' ||
        clientId !== run.clientId || room.seats?.[run.player]?.clientId !== run.clientId) return;
    socket.send(JSON.stringify({type: 'run-returned', serial: run.serial,
      ...(run.launchFailed && programCheckSupported ? {launchFailed:true} : {})}));
    run.sentSocket = socket;
  }
  let hostEdits: Partial<Pick<MultiplayerRoomState, 'playerCount' | 'difficulty' | 'th19Rules'>> = {};
  let pendingLoadout: { socket: RoomSocket | null; seat: number; index: number } | null = null;
  let reportedSocket: RoomSocket | null = null,
    reportedResourceKey = '',
    lastActivity = 0;
  const state = {
    roomNames: false,
    roomNameStatus: null as RoomNameStatus | null,
    fromDirectory: false,
    connected: false,
    connectionDetail: undefined as string | undefined,
    directorySupported: false,
    controlModesSupported: false,
    globalRoomCodes: false,
    listenTogetherSupported: false,
    roomActionsSupported: false,
    seat: null as number | null,
    ready: false,
    spectatorRequested: false,
    preferredLoadout: 0,
    displayName: '',
    nickname: null as PublicNicknameState | null,
    roomSettingsOpen: false,
    startSerial: 0,
    preparation: null as RoomPreparationProgress | null,
    launchBusy: false,
    checkBusy: false,
    timingChoice: 'auto' as 'auto' | number,
    rollbackEnabled: false,
    preferTurn: ports.preferences.preferTurn(),
  };
  let snapshot: RoomOwnerSnapshot;
  let initialRoomName: string | undefined;
  const policy = () => (product ? multiplayerConfigForProduct(product) : null);
  const productAuthorized = (value: MultiplayerProductId) => value !== 'th128mp' || ports.th128LocalRoomAvailable?.() === true;
  const resolvingProduct = () => room?.seats === null && intent !== 'create';
  const ownerLocal = () => room?.synced === true && state.seat === 0;
  const current = (value: number) => !disposed && epoch === value && room !== null;
  function persist() {
    if (!product || !room) return;
    ports.sessions.save(product, {
      unloadedStart,
      ...(initialRoomName ? {initialRoomName} : {}),
      room: {
        code: room.code,
        roomInstance: room.roomInstance,
        playerCount: room.playerCount,
        difficulty: room.difficulty,
        created: room.created,
        ...(policy()?.versusRules?{th19Rules:[...(room.th19Rules??TH19_VERSUS_RULES)]}:{}),
        ...initialStockSettings(policy()?.initialStock, room),
        visibility: room.visibility,
        disableCheatMovement: room.disableCheatMovement,
        unrated: room.unrated,
        disableLocalChargePriority: room.disableLocalChargePriority,
        reworkPoFV: room.reworkPoFV,
        disableFocus: room.disableFocus,
        rapidFire: room.rapidFire,
        showHitboxes: room.showHitboxes,
        ballCount: room.ballCount,
        chapterThreshold: room.chapterThreshold,
        challengeMode: room.challengeMode,
        challengeKeepBullets: room.challengeKeepBullets,
        prankMode: false,
      },
      seat: state.seat,
      spectatorRequested: state.spectatorRequested,
      roomSettingsOpen: state.roomSettingsOpen,
    });
  }
  function publish() {
    if (programCheck && !programCheck.current()) cancelProgramCheck();
    if (!state.connected || state.seat == null) resetReadyIntent();
    if (!state.connected || !ownerLocal() || room?.phase !== 'lobby') hostEdits = {};
    const view = room ? { ...room, ...hostEdits } : null;
    if (readyCancelled && state.seat != null && view?.seats?.[state.seat]?.ready)
      view.seats = view.seats.map((seat, index) => index === state.seat && seat ? {...seat, ready: false} : seat);
    const canStart =
      !programCheck && !pendingLoadout &&
      ownerLocal() &&
      state.connected &&
      state.ready &&
      state.preparation?.status === 'ready' &&
      (!preparedRuntimeGeneration || (runtimeVersionsSupported &&
        room?.seats?.slice(0, room.playerCount).every(seat => seat?.runtimeGeneration === preparedRuntimeGeneration))) &&
      room?.phase === 'lobby' &&
      view?.playerCount === room.playerCount &&
      view.difficulty === room.difficulty &&
      !hostEdits.th19Rules?.some((value, index) => value !== room?.th19Rules?.[index]) &&
      Array.isArray(room.seats) &&
      room.seats.slice(0, room.playerCount).every((seat) => seat && !seat.offline && seat.ready);
    snapshot = Object.freeze({
      ...state,
      ...(inputWait?.state ? {inputWait:inputWait.state} : {}),
      loadoutPending: !!pendingLoadout,
      product,
      resolvingProduct: resolvingProduct(),
      epoch,
      localClientId: clientId,
      room: view && Object.freeze(view),
      canStart: !!canStart,
      canNudge: !!(state.roomActionsSupported && state.connected && state.ready && room?.synced && room.phase === 'lobby' &&
        state.seat != null && state.seat > 0 && room.seats?.some(seat => seat && seat.clientId !== clientId && !seat.offline)),
      preparation: state.preparation ? Object.freeze({ ...state.preparation }) : null,
    });
    retireInvalidDecision();
    if (!disposed) {
      persist();
      for (const listener of listeners) listener();
    }
  }
  publish();
  function send(message: Record<string, unknown>): boolean {
    if (!state.connected || !socket || handoff?.socket !== socket) return false;
    // Full spelling is submitted only after the server advertises moderation.
    const payload =
      typeof message.name === 'string'
        ? { ...message, name: state.nickname ? normalizePublicNickname(message.name) : multiplayerDisplayInitial(message.name, '') }
        : message;
    return handoff.sendControl(payload);
  }
  function input() {
    const settings = ports.settings();
    return {
      movementMode: settings.touchMovementMode,
      touchEnabled: settings.touchEnabled,
      mobileDevice: settings.mobileDevice || settings.touchEnabled,
    };
  }
  function context(signal = ownerController.signal, applies?: () => boolean): RoomOperationContext {
    if (!room || !product) throw new Error(ports.translate('multiplayer.roomStateInvalid'));
    const ownedEpoch = epoch;
    return {
      product,
      roomCode: room.code,
      epoch: ownedEpoch,
      signal,
      isCurrent: () => current(ownedEpoch) && !signal.aborted && (!applies || applies()),
    };
  }
  function reportProgress(progress: RoomPreparationProgress) {
    progress = {...progress,
      basePercent: progress.status === 'ready' || progress.stage === 'runtime' ? 100 : progress.total ? Math.min(100, (progress.loaded ?? 0) / progress.total * 100) : progress.percent,
      runtimePercent: progress.status === 'ready' ? 100 : progress.stage === 'runtime' ? progress.percent : 0};
    state.preparation = { ...progress };
    const localCheck = preparation?.rechecking && progress.status === 'preparing';
    if (!localCheck && state.seat != null && state.connected) {
      const percent =
        progress.status === 'ready'
          ? 100
          : progress.status === 'preparing' && progress.stage === 'package' && progress.total
            ? Math.min(100, Math.floor(((progress.loaded || 0) / progress.total) * 20) * 5)
            : null;
      const bucket = (value: number | null | undefined) => value == null ? null : Math.floor(value / 5) * 5;
      const wire = { status: progress.status, stage: progress.stage, percent, basePercent: bucket(progress.basePercent), runtimePercent: bucket(progress.runtimePercent) };
      const key = JSON.stringify(wire);
      if (
        (socket !== reportedSocket || key !== reportedResourceKey) &&
        send({ type: 'resource-progress', ...wire })
      ) {
        reportedSocket = socket;
        reportedResourceKey = key;
      }
    }
    publish();
  }
  function cancelProgramCheck() {
    const previous = programCheck;
    programCheck = null;
    previous?.controller.abort();
  }
  async function checkAgreedProgram(message: Record<string, unknown>) {
    const {id, roomInstance, settingsVersion, serial, runtimeGeneration} = message;
    if (!programCheckSupported || typeof id !== 'string' || !id || programCheck?.id === id ||
        !roomInstance || !room || !preparedRuntimeGeneration || runtimeGeneration !== preparedRuntimeGeneration) return;
    const connection = socket, seat = state.seat;
    const current = () => state.connected && socket === connection && state.seat === seat && seat != null &&
      state.ready && room?.phase === 'lobby' && room.roomInstance === roomInstance &&
      room.settingsVersion === settingsVersion && state.startSerial + 1 === serial &&
      preparedRuntimeGeneration === runtimeGeneration;
    if (!current()) return;
    cancelProgramCheck();
    const controller = new AbortController();
    programCheck = {id, controller, current};
    const owned = {...context(controller.signal, current), agreedGeneration: runtimeGeneration};
    publish();
    // This is a local read of the program already agreed by the room. Never
    // report its progress as a new installation or revoke another ready vote.
    let ok = false;
    try {
      const result = await ports.prepareResources(owned, () => {});
      ok = result?.runtimeGeneration === runtimeGeneration;
    } catch (error) {
      if (owned.isCurrent() && !isAbortError(error)) ports.preparationFailed(error, owned);
    } finally {
      if (owned.isCurrent()) send({type: 'program-checked', id, ok});
      if (programCheck?.controller === controller) {
        programCheck = null;
        publish();
      }
    }
  }
  let settingsReloadPending = false;
  function prepareResources(refresh = false): Promise<void> {
    if (!room || !product || disposed || stopped || settingsReloadPending) return Promise.resolve();
    if (resolvingProduct()) return Promise.resolve();
    const rechecking = refresh && state.preparation?.status === 'ready';
    if (preparation?.epoch === epoch && !rechecking) return preparation.task;
    const controller = new AbortController();
    const taskOwner = {epoch, controller, task: Promise.resolve(), rechecking};
    preparation = taskOwner;
    const owned = {...context(controller.signal, () => preparation === taskOwner),
      ...(room.runtimeGeneration ? {agreedGeneration: room.runtimeGeneration} : {})};
    if (!rechecking) {
      preparedRuntimeGeneration = undefined;
      reportedResourceKey = '';
      reportProgress({ status: 'preparing', stage: 'package', percent: null, error: '' });
    }
    taskOwner.task = Promise.resolve()
      .then(() =>
        ports.prepareResources(owned, (progress, action) => {
          if (!owned.isCurrent()) return;
          // After a rejected start the first Ready click can load the new
          // publication. Its progress must not cancel that same click. Once
          // the version is known, revoke only votes for a different program.
          if (action === 'reload' && !(programCheckSupported && preparedRuntimeGeneration))
            taskOwner.rechecking = false;
          reportProgress(progress);
        }),
      )
      .then((result) => {
        if (owned.isCurrent()) {
          if (result && !/^[a-f0-9]{64}$/.test(result.runtimeGeneration)) throw new Error(ports.translate('multiplayer.runtimeCheckFailed'));
          if (taskOwner.rechecking && !owned.agreedGeneration && preparedRuntimeGeneration !== result?.runtimeGeneration &&
              state.seat != null && (!programCheckSupported || room?.seats?.some(seat =>
                seat?.ready && seat.runtimeGeneration !== result?.runtimeGeneration))) {
            reportedResourceKey = '';
            send({type: 'resources-changed'});
          }
          preparedRuntimeGeneration = result?.runtimeGeneration;
          reportProgress({ status: 'ready', stage: 'runtime', percent: 100, error: '' });
        }
      })
      .catch((error) => {
        if (!owned.isCurrent()) return;
        const cancelled = isAbortError(error);
        reportProgress({
          status: cancelled ? 'cancelled' : 'failed',
          stage: state.preparation?.stage || 'package',
          percent: null,
          error: cancelled ? '' : errorText(error),
        });
        if (!cancelled) ports.preparationFailed(error, owned);
      });
    return taskOwner.task;
  }
  function disconnect(reason: 'leave room' | 'page hidden') {
    membership = null;
    cancelProgramCheck();
    resetReadyIntent();
    state.ready = false;
    resetReadyOnAdmission = reason === 'page hidden' && state.seat != null;
    cancelSpectatorRetry();
    pendingLoadout = null;
    ports.network.reset();
    if (reconnectTimer !== null) cancel(reconnectTimer);
    reconnectTimer = null;
    reconnectAttempt = 0;
    const previous = socket;
    cancelRoomIdentity();
    socket = null;
    handoff = null;
    gameOwner = null;
    socketRoom = '';
    state.connected = false;
    retireInvalidDecision();
    state.listenTogetherSupported = false;
    state.roomActionsSupported = false;
    if (previous && previous.readyState < 2) {
      try {
        previous.close(1000, reason);
      } catch {}
    }
  }
  function scheduleReconnect(code: string) {
    if (
      reconnectTimer !== null ||
      !room ||
      room.code !== code ||
      stopped ||
      disposed ||
      ports.online?.() === false
    )
      return;
    const attempt = reconnectAttempt++;
    reconnectTimer = later(
      () => {
        reconnectTimer = null;
        if (room?.code === code && !state.connected) connect(true);
      },
      Math.min(5000, 650 * 2 ** Math.min(attempt, 3)) +
        Math.floor((ports.random?.() ?? Math.random()) * 250),
    );
  }
  function returnInterruptedStart() {
    // The first validated roster consumes the record, including when a run has
    // already advanced. A normal reconnect or copied tab has no unload record.
    const previous = interruptedStart;
    interruptedStart = undefined;
    if (!previous || !runReturnSupported || !programCheckSupported || room?.phase !== 'starting' ||
        room.roomInstance !== previous.roomInstance || state.startSerial !== previous.serial ||
        state.seat !== previous.seat || clientId !== previous.clientId || room.seats?.[state.seat]?.clientId !== clientId ||
        membership?.clientId !== clientId || membership.memberId !== ports.memberId()) return;
    appliedStartSerial = previous.serial;
    send({type: 'run-returned', serial: previous.serial, launchFailed: true});
  }
  function applySnapshot(value: unknown, start?: number, onState?: (roster: NormalizedMultiplayerLobbySnapshot) => void): boolean {
    const config = policy(), source = record(value);
    if (!room || !config || !source) return false;
    const {roomInstance, phase} = source;
    if (roomInstance !== undefined && !validRoomInstance(roomInstance) ||
        room.roomInstance && roomInstance !== room.roomInstance) return false;
    // Relay keeps the finished serial in the lobby. The next run always
    // advances it, even after a reconnect or handoff between sockets.
    const identified = roomInstance !== undefined;
    const serial = source.startSerial === undefined && !identified ? start ?? 0 : source.startSerial;
    if (typeof serial !== 'number' || !Number.isSafeInteger(serial) || serial < state.startSerial) return false;
    if (start !== undefined && (serial !== start || serial < 1 || phase === 'lobby')) return false;
    const active = phase === 'starting' || phase === 'running';
    if (identified && phase !== 'lobby' && (!active || !serial)) return false;
    if (serial > 0 && serial === state.startSerial) {
      if (room.phase === 'lobby' && active) return false;
      if (room.phase === 'running' && phase === 'starting') return false;
    }
    const normalized = normalizeMultiplayerLobbySnapshot(value, {
      localClientId: clientId,
      playerCounts: config.playerCounts,
      difficulties: config.difficulties,
      loadouts: config.loadouts,
      inputTiming: config.inputTiming,
      initialStock: config.initialStock,
    });
    if (!normalized || !config.versusRules&&normalized.th19Rules!==undefined || !config.randomPalette&&normalized.randomCirnoPalette!==undefined || !config.freezeMotivation&&normalized.freezeMotivationMultiplier!==undefined) return false;
    if (source.settingsVersion !== undefined && (typeof source.settingsVersion !== 'number' ||
        !Number.isSafeInteger(source.settingsVersion) || source.settingsVersion < 1)) return false;
    if (room.settingsVersion !== undefined && normalized.settingsVersion < room.settingsVersion) return false;
    if (config.gameplay !== 'cooperative') {
      normalized.restartAvailable = false;
      normalized.restartVote = null;
    }
    if (competitionForProduct(product)) {
      const id = record(value)?.competitionDuelId;
      if (id !== undefined && !validDuelId(id)) return false;
      duelId = id;
    }
    if (roomInstance) room.roomInstance = roomInstance;
    onState?.(normalized);
    if (serial > state.startSerial) clearInputWait();
    state.startSerial = serial;
    if (state.seat !== normalized.localSeat || normalized.phase !== 'lobby' ||
        room.settingsVersion !== normalized.settingsVersion) resetReadyIntent();
    const movementChanged = !room.disableCheatMovement && normalized.disableCheatMovement;
    if (normalized.timingChoice !== undefined) {
      state.timingChoice = normalized.timingChoice;
      state.rollbackEnabled = multiplayerInputTimingPolicy(config).rollback && normalized.adonisMode !== 1;
    }
    Object.assign(room, normalized, {
      roomName: normalizeRoomName(record(value)?.roomName),
      restartVoteDeadline: normalized.restartVote ? Date.now() + normalized.restartVote.remainingMs : undefined,
      synced: true,
      connection: 'connected',
      challengeMode: normalized.challengeMode ?? false,
      ...(config.randomPalette ? {randomCirnoPalette:normalized.randomCirnoPalette} : {}),
      ...(config.freezeMotivation ? {freezeMotivationMultiplier:normalized.freezeMotivationMultiplier} : {}),
      challengeKeepBullets: normalized.challengeKeepBullets,
      ...(policy()?.versusRules?{th19Rules:[...(normalized.th19Rules??TH19_VERSUS_RULES)]}:{}),
      ...initialStockSettings(policy()?.initialStock, normalized),
      ...(product === 'th09mp' ? {disableLocalChargePriority:normalized.disableLocalChargePriority ?? true, reworkPoFV:normalized.reworkPoFV === true} : {}),
      ...(product === 'th03mp' ? {disableFocus:normalized.disableFocus !== false,showHitboxes:normalized.showHitboxes===true} : product === 'th02mp' ? {disableFocus:normalized.disableFocus === true,rapidFire:normalized.rapidFire !== false} : {}),
      ...(product === 'th01mp' ? {ballCount:normalized.ballCount ?? 2} : {}),
      prankMode: false,
      inputDelayAuto: normalized.inputDelayAuto ?? false,
      predictionReserve: normalized.predictionReserve ?? 2,
      timing: normalized.timing ?? null,
      runtimeGeneration: normalized.runtimeGeneration,
      swarmSelected: normalized.swarmSelected,
      startupRoutes: normalized.startupRoutes,
      adonisMode: normalized.adonisMode ?? 0,
    });
    const previousSeat = state.seat;
    state.seat = normalized.localSeat;
    if (state.seat != null && state.seat !== previousSeat) {
      const pending = sentSeats.get(state.seat);
      if (pending) {
        if (roleChange?.choice) roleChange.choice.confirmed = state.seat;
        if (pending === 1) sentSeats.delete(state.seat);
        else sentSeats.set(state.seat, pending - 1);
      }
    }
    if (state.seat != null) {
      const seat = normalized.seats[state.seat];
      if (!seat) return false;
      if (
        pendingLoadout &&
        (pendingLoadout.socket !== socket ||
          pendingLoadout.seat !== state.seat ||
          pendingLoadout.index === seat.loadout)
      )
        pendingLoadout = null;
      leftSpectator = false;
      state.spectatorRequested = false;
      if (!pendingLoadout) state.preferredLoadout = seat.loadout;
      // Older servers may still echo a saved ready flag. Never display it
      // or treat it as consent while restoring the document.
      if (resetReadyOnAdmission && normalized.phase === 'lobby' && seat.ready) cancelReady();
      state.ready = !pendingLoadout && !readyCancelled && seat.ready;
    } else {
      pendingLoadout = null;
      // A roster sent before leave-spectator may arrive after the local departure.
      if (normalized.localSpectator && !leftSpectator) state.spectatorRequested = true;
      state.ready = false;
      reportedResourceKey = '';
    }
    resetReadyOnAdmission = false;
    if (launching && !launching.current()) launching.controller.abort();
    if (queuedLaunch && !queuedLaunch.current()) queuedLaunch = null;
    if (previousSeat !== state.seat) {
      if (returnedRun?.launchFailed) clearRoomReturn();
      else clearInputWait();
    }
    // Relay retains the deciding seat after the last gameplay socket closes.
    // Notify late viewers, but let the original requester retry a lost receipt.
    const awaitingReceipt = runAbandonSupported && (phase === 'running' || phase === 'lobby') &&
      inputWait?.roster(source.abandonedBy);
    if (phase === 'lobby' && !awaitingReceipt) clearInputWait();
    publish();
    if (state.preparation) reportProgress(state.preparation);
    else void prepareResources();
    // Older Relays keep a terminal result for five seconds and discard requests during that interval.
    const retry = retryAfterResult;
    if (retry) {
      const sameSeat = socket === retry.socket && state.startSerial === retry.serial && state.seat === retry.seat;
      if (!sameSeat || !room.restartAvailable || normalized.restartVote?.id !== retry.id) {
        retryAfterResult = null;
        if (sameSeat && !normalized.restartVote) requestRestart(undefined, retry.serial);
      }
    }
    if (movementChanged && state.seat != null) void ensureMovementAllowed();
    return true;
  }
  function connect(reconnecting = false) {
    if (!room || !product || !productAuthorized(product) || stopped || disposed) return;
    const ownedRoom = room,
      ownedProduct = product,
      ownedEpoch = epoch;
    clientId = ports.identity.lobbyClientId(product);
    let relay: ReturnType<typeof buildMultiplayerLobbyRelayUrl>;
    let memberId: string, relayUrl: string;
    try {
      memberId = ports.memberId();
      relayUrl = ports.relayUrl(product);
      relay = buildMultiplayerLobbyRelayUrl(relayUrl, {
        product,
        roomCode: room.code,
        roomInstance: room.roomInstance,
        clientId,
        memberId,
        intent,
        resetReady: resetReadyOnAdmission,
        visibility: room.visibility,
        disableCheatMovement: room.disableCheatMovement,
        unrated: room.unrated,
        disableLocalChargePriority: room.disableLocalChargePriority,
        reworkPoFV: room.reworkPoFV,
        disableFocus: room.disableFocus,
        rapidFire: room.rapidFire,
        showHitboxes: room.showHitboxes,
        ballCount: room.ballCount,
        ...initialStockSettings(policy()?.initialStock, room),
        chapterThreshold: room.chapterThreshold,
        ...(policy()?.versusRules?{th19Rules:room.th19Rules}:{}),
        challengeMode: room.challengeMode,
        challengeKeepBullets: room.challengeKeepBullets,
        prankMode: false,
        playerCount: room.playerCount,
        difficulty: room.difficulty,
      });
    } catch {
      return;
    }
    if (socket && socketRoom === relay.roomId && socket.readyState <= 1) return;
    if (reconnectTimer !== null) cancel(reconnectTimer);
    reconnectTimer = null;
    if (!reconnecting) reconnectAttempt = 0;
    const previous = socket;
    cancelRoomIdentity();
    socket = null;
    state.connected = false;
    state.listenTogetherSupported = false;
    state.roomActionsSupported = false;
    if (previous && previous.readyState < 2) {
      try {
        previous.close(1000, 'replace lobby socket');
      } catch {}
    }
    handoff = roomHandoffSocket(ports.createSocket(relay.url), relay.url, ports.createSocket,
      () => ownedRoom.roomInstance, clientId);
    let awaitingRoom = !!ownedRoom.roomInstance;
    const next = handoff.socket;
    // Reclaim only a previously accepted run, once per replacement socket.
    const resumeOwner = reconnecting ? gameOwner : null;
    let resumed = false;
    state.directorySupported = false;
    state.controlModesSupported = false;
    state.globalRoomCodes = false;
    runtimeVersionsSupported = false;
    programCheckSupported = false;
    runReturnSupported = false;
    runAbandonSupported = false;
    ports.network.reset(reconnecting);
    registeredName = false;
    socket = next;
    socketRoom = relay.roomId;
    room.connection = reconnecting ? 'reconnecting' : 'connecting';
    publish();
    next.addEventListener('open', () => {
      if (socket !== next || !current(ownedEpoch)) return;
      state.connectionDetail = undefined;
      membership = null;
      ownedRoom.synced = false;
      ownedRoom.connection = 'syncing';
      if (!awaitingRoom) resumeRole();
      publish();
    });
    function resumeRole(roster?: NormalizedMultiplayerLobbySnapshot) {
      awaitingRoom = false;
      state.connected = true;
      reconnectAttempt = 0;
      // A move may have reached Relay just before the socket closed. Only
      // reclaim the seat and loadout Relay still holds for this client.
      const reserved = reconnecting || resetReadyOnAdmission ? roster : undefined;
      const seat = reserved ? reserved.localSeat : state.seat;
      if (seat != null) {
        send({
          type: 'take-seat',
          seat,
          loadout: reserved?.seats[seat]?.loadout ?? state.preferredLoadout,
          ready: state.seat === seat && state.ready,
          name: state.displayName,
          ...input(),
        });
      } else if (state.spectatorRequested) send({ type: 'spectate', name: state.displayName });
    }
    function requestAccountIdentity(challenge: string) {
      // The outer room socket survives handoff. Each new owner's private
      // state has its own challenge. Relay carries over confirmed names.
      if (identityRequest?.challenge === challenge) return;
      cancelRoomIdentity();
      if (registeredName) return;
      const request: RoomIdentityRequest = {challenge, controller: new AbortController()};
      identityRequest = request;
      const ownsRequest = () => identityRequest === request && socket === next &&
        next.readyState === 1 && current(ownedEpoch);
      function attempt(index: number) {
        if (!ownsRequest()) return;
        void accountRequest<{ticket?: string}>('v1/me/room-nickname', {challenge}, {signal: request.controller.signal}).then(result => {
          if (result?.ticket && ownsRequest()) next.send(JSON.stringify({type:'account-nickname',ticket:result.ticket}));
        }).catch(error => {
          const delay = roomIdentityRetryDelays[index];
          if (delay === undefined || !ownsRequest() || !isTemporaryRoomIdentityFailure(error)) return;
          request.retry = later(() => {
            request.retry = undefined;
            attempt(index + 1);
          }, delay);
        });
      }
      attempt(0);
    }
    next.addEventListener('message', (event) => {
      if (socket !== next || !current(ownedEpoch)) return;
      let message: Record<string, unknown> | null;
      try {
        message = record(JSON.parse(String(event.data)));
      } catch {
        return;
      }
      if (!message) return;
      // A previously identified room must not silently downgrade on reconnect.
      // Don't issue seat or spectator commands until the new socket agrees.
      if (message.type === 'room-product' || message.type === 'state' && awaitingRoom) {
        const instance = message.type === 'room-product' ? message.roomInstance : record(message.room)?.roomInstance;
        if ((instance !== undefined && !validRoomInstance(instance)) ||
            (ownedRoom.roomInstance && instance !== ownedRoom.roomInstance)) {
          next.close(4007, 'room unavailable');
          return;
        }
        if (message.type === 'room-product' && instance) ownedRoom.roomInstance = instance;
      }
      if (awaitingRoom && ['start', 'spectator-start', 'spectator-waiting'].includes(String(message.type))) return;
      if (message.type === 'nickname-status') {
        const profile = parsePublicNicknameState(message);
        if (!profile) return;
        registeredName = message.registered === true;
        const migrateDraft = !state.nickname && profile.status === 'idle' && !!state.displayName;
        state.nickname = Object.freeze(profile);
        if (profile.name) {
          state.displayName = profile.name;
          if (!registeredName) ports.identity.updateDisplayName(profile.name, profile.name);
        }
        publish();
        if (migrateDraft) setDisplayName(state.displayName);
        return;
      }
      if (message.type === 'room-probe-config' || message.type === 'room-probe') {
        void ports.network.receive(message);
        return;
      }
      if (message.type === 'listen-together') {
        ports.music?.receive(message);
        return;
      }
      if (message.type === 'room-action') {
        if (!state.roomActionsSupported || room?.phase !== 'lobby') return;
        if (message.action === 'seat' || message.action === 'ready') ports.onActionSound?.(message.action);
        else if (message.action === 'nudge-limited') ports.notify(ports.translate('room.nudgeCooldown'));
        else if (message.action === 'nudge' && typeof message.fromSeat === 'number' &&
          Number.isInteger(message.fromSeat) && message.fromSeat > 0 && message.fromSeat < room.playerCount) {
          ports.onActionSound?.('nudge');
          ports.notify(message.outgoing === true
            ? ports.translate('room.nudgeSent')
            : ports.translate('room.nudgeReceived', {seat: message.fromSeat + 1}));
        }
        return;
      }
      if (message.type === 'competition-replay-upload') {
        const {serial, game, session, start, duelId: issuedFor} = message;
        if (typeof serial !== 'number' || !Number.isSafeInteger(serial) || serial < 1 || serial > state.startSerial ||
            typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0 ||
            session !== `${relay.roomId}/${serial}` || game !== competitionForProduct(product) ||
            (issuedFor !== undefined && !validDuelId(issuedFor)) ||
            (issuedFor === undefined) !== (duelId === undefined) || serial === state.startSerial && issuedFor !== duelId) return;
        // Late grants can still upload the original recording. Relay interprets
        // the saved notice against the room's current run, even after reconnect.
        const scope = replayScope(issuedFor);
        if (!scope || !room?.synced) return;
        const key = replayMatchKey(session, start, scope);
        if (announcedReplays.has(key)) return;
        void ports.runtime?.()?.requestReplayUpload({...message, replayScope:scope}).then(receipt => {
          if (!receipt || !current(ownedEpoch) || !state.connected || !room?.synced ||
              replayScope() !== scope || state.startSerial !== serial ||
              announcedReplays.has(key)) return;
          if (send({type: 'competition-replay-saved', game, receipt})) {
            announcedReplays.add(key);
            // Relay retains only the last 64 pending settlements for a run.
            if (announcedReplays.size > 64) announcedReplays.delete(announcedReplays.values().next().value!);
          }
        }).catch(() => {});
        return;
      }
      if (['quick-chat','free-chat','chat-history','chat-retract','chat-status','chat-result','th09-rating','competition-rating'].includes(String(message.type))) {
        ports.quickChat?.receive(message);
        if ((message.type === 'th09-rating'||message.type==='competition-rating') && typeof window !== 'undefined') {
          const game=ratingGameForProduct(product);if(game)window.dispatchEvent(new Event(ratingSettled(game)));
        }
        return;
      }
      if (message.type === 'room-product' && ports.routes.switchProduct && room &&
          message.code === room.code && typeof message.product === 'string' &&
          isMultiplayerProductId(message.product) && productAuthorized(message.product) && message.product !== product) {
        redirectProduct = message.product;
        ports.identity.retainLobbyClientId(message.product, clientId);
        preparation?.controller.abort();
        ports.releasePreparedResources?.();
        cancelRoomIdentity();
        socket = null;
        stopped = true;
        state.connected = false;
        publish();
        ports.routes.switchProduct({product: message.product, code: room.code, fromDirectory: state.fromDirectory, spectator: message.spectator === true});
        return;
      }
      if (message.type === 'state') {
        if (!applySnapshot(message.room, undefined, roster => {
          if (typeof message.roomNames === 'boolean') state.roomNames = message.roomNames;
          if (typeof message.accountChallenge === 'string') requestAccountIdentity(message.accountChallenge);
          if (message.listenTogether === 2) state.listenTogetherSupported = true;
          if (message.roomActions === 1) state.roomActionsSupported = true;
          const directory = record(message.roomDirectory);
          if (directory?.version === 1) state.directorySupported = true;
          // Only the private admission message has a binding. Later shared
          // snapshots may confirm our seat without repeating this field.
          if (message.roomDirectory !== undefined) {
            const recoveryToken = directory?.version === 1 && directory.recoveryToken;
            membership = ownedRoom.roomInstance && typeof recoveryToken === 'string' && recoveryToken
              ? {product: ownedProduct, code: ownedRoom.code, clientId, memberId, recoveryToken, relayUrl}
              : null;
          }
          if (directory?.globalRoomCodes === true) state.globalRoomCodes = true;
          if (directory?.controlModes === true)
            state.controlModesSupported = true;
          if (directory?.runtimeVersions === true) runtimeVersionsSupported = true;
          if (directory?.programCheck === true) programCheckSupported = true;
          if (directory?.runReturn === true) runReturnSupported = true;
          if (directory) runAbandonSupported = directory.runAbandon === true;
          if (directory?.restartVote === true) restartVoteSupported = true;
          if (awaitingRoom) resumeRole(roster);
        })) return;
        intent = 'join';
        returnInterruptedStart();
        ports.routes.settleInvite();
        const probe = record(message.roomProbe);
        if (probe)
          void ports.network.receive({ type: 'room-probe-config', iceServers: probe.iceServers });
        if (resumeOwner && !resumed && gameOwner === resumeOwner && message.roomHandoff === 1 &&
            state.seat != null && room && room.phase !== 'lobby' &&
            record(message.room)?.startSerial === resumeOwner.serial && socket === next) {
          resumed = true;
          void handoff?.toGame(resumeOwner.serial, resumeOwner.open);
        }
        if (initialRoomName && ownerLocal() && room?.phase === 'lobby' && state.roomNames) {
          const name = initialRoomName;
          initialRoomName = undefined;
          persist();
          setRoomName(name);
        }
        reportRoomReturn();
        if (reconnecting && state.seat == null && state.spectatorRequested &&
            (spectatorFollowsRestart() || product === 'th075mp' &&
             !room?.spectators?.some(spectator => spectator.clientId === clientId))) {
          send({type:'spectate',name:state.displayName});
        }
        // Reconnecting players may have missed the one-shot start message.
        // A spectator still needs explicit admission before loading its stream.
        if (state.seat != null && room?.restartFrom && room.restartFrom === appliedStartSerial)
          queueRestart(state.startSerial);
        else if (room?.phase === 'starting' && state.seat != null) void launch(state.startSerial);
        if (autoSeat) {
          autoSeat = false;
          const empty = room?.seats?.slice(0, room.playerCount).findIndex((seat) => !seat) ?? -1;
          if (state.seat == null && empty >= 0 && room?.phase === 'lobby') void takeSeat(empty);
          // TH09's ordinary title-entry flow keeps its explicit role choice;
          // directory spectator rows already carry the observer intent.
          else if (state.seat == null && room && product !== 'th09mp') spectate();
        }
      } else if (message.type === 'run-abandon-result') {
        if (!awaitingRoom && runAbandonSupported && state.connected) inputWait?.receive(message);
      } else if (message.type === 'room-name-status') {
        const status = message.status as RoomNameStatus;
        if (!['reviewing','saved','approved','rejected','invalid','unavailable','rate-limited'].includes(status)) return;
        state.roomNameStatus = status;
        publish();
      } else if (message.type === 'verify-program') {
        if (!awaitingRoom) void checkAgreedProgram(message);
      } else if (message.type === 'start') {
        const serial = message.serial;
        if (typeof serial !== 'number' || !applySnapshot(message.room, serial)) return;
        // Start is broadcast to everyone, including viewers whose request is
        // still in flight. Late viewers wait for spectator-start, as do TH075
        // observers until the confirmed input stream opens after calibration.
        const legacyStart = !room?.roomInstance && record(message.room)?.spectators === undefined;
        // A viewer can exit playback and keep the spectator seat. Neither a
        // late start nor renewed admission on reconnect should reopen that run.
        const admittedViewer = state.spectatorRequested && serial !== launchedSpectatorSerial && product !== 'th075mp' &&
          (legacyStart || room?.spectators?.some(viewer => viewer.clientId === clientId));
        if (state.seat != null || admittedViewer) {
          if (room?.restartFrom) queueRestart(serial);
          else void launch(serial);
        }
      } else if (message.type === 'spectator-start' || message.type === 'spectator-waiting') {
        const serial = message.serial;
        if (!state.spectatorRequested || typeof serial !== 'number' || !Number.isSafeInteger(serial) ||
            serial < 1 || serial < state.startSerial || serial !== record(message.room)?.startSerial ||
            !applySnapshot(message.room, serial) || !state.spectatorRequested) return;
        if (message.type === 'spectator-waiting') {
          if (room?.spectatorTimeline) retrySpectatorAdmission();
          return;
        }
        cancelSpectatorRetry();
        // A restart is applied once. Leaving the spectator seat permits a fresh
        // admission to that same run without replaying its original start.
        if (room?.restartFrom && serial > appliedStartSerial) queueRestart(serial);
        else if (serial !== launchedSpectatorSerial && !ports.isLaunched()) void launch();
      } else if (message.type === 'error' && message.error) {
        if (room?.spectatorTimeline && state.spectatorRequested &&
            message.error === '本局已经开始；已保留旁观席，将在下一局生效') {
          // Older relay admission can race the player's stream startup. TH09
          // supports late join, so retain the seat and retry this same run.
          retrySpectatorAdmission();
        } else if (message.code === 'movement-policy') {
          const seat = Number(message.seat);
          sentSeats.delete(seat);
          if (room) room.disableCheatMovement = true;
          publish();
          void ensureMovementAllowed(state.seat == null ? seat : undefined).then((ok) => {
            if (ok && current(ownedEpoch) && state.seat == null && Number.isInteger(seat))
              void takeSeat(seat);
          });
        } else if (message.code === 'room-unavailable') {
          // The terminal close supplies the localized destination notice.
        } else if (message.code === 'rate-limited' &&
            message.error === '已达到同时保留的房间数量限制，请关闭原房间后重试。') {
          // The terminal close owns this rejection and its destination notice.
        } else ports.notify(String(message.error));
      }
    });
    next.addEventListener('close', (event) => {
      if (socket !== next || !current(ownedEpoch)) return;
      cancelRoomIdentity();
      const wasConnected = state.connected;
      ports.network.reset(true);
      socket = null;
      handoff = null;
      state.connected = false;
      state.listenTogetherSupported = false;
      if ([4004, 4007, 4008, 4009, 4010].includes(event.code)) {
        stopped = true;
        const message = ports.translate(
          event.code === 4004
            ? 'lobby.expired'
            : event.code === 4008
              ? event.reason === 'room creation limit'
                ? 'lobby.roomLimit'
                : event.reason === 'connection limit'
                  ? 'lobby.connectionLimit'
                  : 'lobby.replaced'
              : event.code === 4009
                ? 'lobby.conflict'
                : event.code === 4010
                  ? 'lobby.removed'
                  : 'lobby.gone',
        );
        // Main750–769: departure owns destination feedback; a live Runtime
        // retains the room and gets its explanation here instead.
        if (!ports.isLaunched()) {
          leave(message, event.code === 4010);
          return;
        }
        publish();
        if (event.code === 4010) void ports.decisions.askDecision({
          title: message, confirmText: ports.translate('action.confirm'), tone: 'danger', hideCancel: true,
        }, ownerController.signal);
        else ports.notify(message);
        return;
      }
      if (room?.code === ownedRoom.code) {
        room.connection = 'reconnecting';
        state.connectionDetail = wasConnected ? ports.translate('network.relayClosed', {code: event.code})
          : relayFailureDetail(ports.translate, next.failedAttempts, event.code);
        scheduleReconnect(ownedRoom.code);
      }
      publish();
    });
    // Main's room owner retains usable state on error; close/reconnect owns recovery.
    next.addEventListener('error', () => {});
  }
  function resetRoom() {
    redirectProduct = null;
    initialRoomName = undefined;
    state.roomNames = false;
    state.roomNameStatus = null;
    clearRoomReturn();
    state.connectionDetail = undefined;
    settingsReloadPending = false;
    ownerController.abort();
    ownerController = new AbortController();
    preparation?.controller.abort();
    preparation = null;
    preparedRuntimeGeneration = undefined;
    ports.releasePreparedResources?.();
    state.preparation = null;
    reportedSocket = null;
    reportedResourceKey = '';
    disconnect('leave room');
    if (product) ports.sessions.clear(product);
    epoch++;
    room = null;
    state.seat = null;
    state.ready = false;
    state.spectatorRequested = false;
    state.roomSettingsOpen = false;
    state.startSerial = 0;
    launching = queuedLaunch = null;
    retryAfterResult = null;
    restartVoteSupported = false;
    appliedStartSerial = 0;
    unloadedStart = interruptedStart = undefined;
    reportedFinal = null;
    announcedReplays.clear();
    duelId = undefined;
    leftSpectator = false;
    launchedSpectatorSerial = spectatorResumeSerial = resourceRetrySpectatorSerial = 0;
    state.launchBusy = false;
    state.checkBusy = false;
  }
  function hydrateProduct(next: MultiplayerProductId) {
    product = next;
    const preferred = ports.preferences.load({
      product: next,
      multiplayer: true,
      maxLoadout: policy()!.loadouts.length,
    });
    state.preferredLoadout = preferred.preferredLoadout ?? 0;
    state.displayName = ports.identity.loadDisplayName();
    state.nickname = null;
  }
  function restoreInvite(source: string | URL, selectedProduct?: MultiplayerProductId): boolean {
    const invite = resolveRoomInvite(source);
    const code = normalizeRoomCode(invite?.r);
    if (!invite || !code || (!selectedProduct && !isMultiplayerProductId(invite.g))) return false;
    const restoredProduct = selectedProduct ?? invite.g;
    if (!isMultiplayerProductId(restoredProduct) || !productAuthorized(restoredProduct)) return false;
    if (room && product === restoredProduct && room.code === code) return true;
    const config = multiplayerConfigForProduct(restoredProduct)!;
    const following = redirectProduct === restoredProduct && room?.code === code;
    const redirectedInstance = following ? room?.roomInstance : undefined;
    // Relay drops disconnected observers. Resume their last role against the
    // new roster, unless the invitation still carries an explicit choice.
    const reconnectingViewer = following && !invite.a && !invite.s && state.spectatorRequested;
    const saved = following || invite.a === 'join' ? null : ports.sessions.load({
      product: restoredProduct,
      roomCode: code,
      playerCounts: config.playerCounts,
      difficulties: config.difficulties,
    });
    resetRoom();
    hydrateProduct(restoredProduct);
    stopped = false;
    // A saved seat only resumes an existing room. Relay owns the current
    // visibility and settings, even when the last change missed local storage.
    intent = invite.a ?? 'join';
    state.fromDirectory = invite.f === true;
    const spectatorEntry = invite.s === true || reconnectingViewer;
    autoSeat = state.fromDirectory && invite.a === 'join' && !spectatorEntry;
    const created = state.fromDirectory && invite.a === 'create';
    initialRoomName = created ? saved?.initialRoomName : undefined;
    const requestedCount = invite.p;
    room = {
      code,
      roomInstance: redirectedInstance ?? saved?.room.roomInstance,
      playerCount:
        saved?.room.playerCount ??
        (created && config.playerCounts.includes(requestedCount as 2 | 3)
          ? (requestedCount as 2 | 3)
          : config.playerCounts[0]),
      difficulty:
        saved?.room.difficulty ??
        (created
          ? Math.max(0, Math.min(config.difficulties.length - 1, Math.trunc(invite.d ?? (product === 'th03mp' ? 3 : 0))))
          : product === 'th03mp' ? 3 : Math.min(1, config.difficulties.length - 1)),
      created: created || !!saved?.room.created,
      visibility: saved?.room.visibility ?? (invite.v === 'private' ? 'private' : 'public'),
      disableCheatMovement: saved?.room.disableCheatMovement ?? invite.c === true,
      ...(product === 'th09mp' && (saved?.room.unrated ?? invite.u) ? {unrated: true} : {}),
      ...(product === 'th09mp' ? {disableLocalChargePriority:saved?.room.disableLocalChargePriority ?? true, reworkPoFV:saved?.room.reworkPoFV === true} : {}),
      ...(product === 'th03mp' ? {disableFocus:saved?.room.disableFocus ?? true,showHitboxes:saved?.room.showHitboxes===true} : product === 'th02mp' ? {disableFocus:saved?.room.disableFocus === true,rapidFire:saved?.room.rapidFire !== false} : {}),
      ...(product === 'th01mp' ? {ballCount:saved?.room.ballCount ?? 2} : {}),
      chapterThreshold: saved?.room.chapterThreshold,
      ...(policy()?.versusRules?{th19Rules:[...(saved?.room.th19Rules??TH19_VERSUS_RULES)]}:{}),
      ...initialStockSettings(policy()?.initialStock, saved?.room),
      challengeMode: saved?.room.challengeMode ?? false,
      challengeKeepBullets: saved?.room.challengeKeepBullets,
      prankMode: false,
      seats: null,
      synced: false,
      connection: 'connecting',
    };
    state.seat = spectatorEntry ? null : (saved?.seat ?? (created ? 0 : null));
    state.ready = false;
    resetReadyOnAdmission = saved?.seat != null && !spectatorEntry;
    if (saved?.unloadedStart && saved.room.roomInstance && saved.seat != null && !spectatorEntry)
      interruptedStart = {...saved.unloadedStart, seat: saved.seat, roomInstance: saved.room.roomInstance};
    state.spectatorRequested = spectatorEntry || !!saved?.spectatorRequested;
    state.roomSettingsOpen = !!saved?.roomSettingsOpen;
    state.timingChoice = 'auto';
    state.rollbackEnabled = multiplayerInputTimingPolicy(config).rollback && config.inputTiming?.rollbackDefault !== false;
    ports.routes.restore({ product: restoredProduct, code, fromDirectory: state.fromDirectory });
    publish();
    connect(reconnectingViewer);
    void prepareResources();
    return true;
  }
  function enterRoom(nextProduct: MultiplayerProductId, codeInput: string, created: boolean) {
    const code = normalizeRoomCode(codeInput);
    if (!code || !isMultiplayerProductId(nextProduct) || !productAuthorized(nextProduct)) return;
    resetRoom();
    hydrateProduct(nextProduct);
    stopped = false;
    intent = created ? 'create' : 'join';
    autoSeat = false;
    state.fromDirectory = false;
    state.timingChoice = 'auto';
    state.rollbackEnabled = multiplayerInputTimingPolicy(policy()).rollback && policy()?.inputTiming?.rollbackDefault !== false;
    room = {
      code,
      playerCount: policy()!.playerCounts[0],
      difficulty: nextProduct === 'th03mp' ? 3 : Math.min(1, policy()!.difficulties.length - 1),
      ...(nextProduct === 'th03mp' ? {disableFocus:true,showHitboxes:false} : nextProduct === 'th02mp' ? {disableFocus:false,rapidFire:true} : {}),
      ...initialStockSettings(policy()?.initialStock),
      created,
      ...(created && nextProduct === 'th09mp' ? {disableLocalChargePriority: true} : {}),
      seats: null,
      synced: false,
      connection: 'connecting',
    };
    state.seat = created ? 0 : null;
    ports.routes.enter({ product: nextProduct, code, created });
    publish();
    connect();
    void prepareResources();
  }
  function onDisconnectedLeave(release: (seat: DisconnectedSeat) => void) {
    const seat = state.seat == null ? null : room?.seats?.[state.seat];
    if (!membership || stopped || disposed || state.connected || !room?.synced ||
        room.connection !== 'reconnecting' || room.phase !== 'lobby' ||
        seat?.clientId !== membership.clientId || seat.offline ||
        membership.product !== product || membership.code !== room.code || membership.clientId !== clientId ||
        membership.memberId !== ports.memberId()) return;
    const binding = membership;
    membership = null;
    release(binding);
  }
  function leave(message?: string, removed = false) {
    if (!room || !product) return;
    const destination = {
      product,
      fromDirectory: state.fromDirectory,
      ...(message ? { message } : {}),
      ...(removed ? {removed:true} : {}),
    };
    resetRoom();
    publish();
    ports.routes.leave(destination);
  }
  function onCurrentConnection(applies: () => boolean) {
    const source = socket;
    return () => state.connected && socket === source && applies();
  }
  function beginRoomDecision(applies: () => boolean) {
    const valid = onCurrentConnection(applies);
    if (roomDecision || !valid()) return;
    const request: RoomDecision = {controller: new AbortController(), valid};
    roomDecision = request;
    return request;
  }
  function retireInvalidDecision() {
    if (!canChangeSeats()) sentSeats.clear();
    for (const seat of sentSeats.keys())
      if (seat !== state.seat && !seatAvailable(seat)) sentSeats.delete(seat);
    // No intervening move remains if the only target is already ours.
    if (sentSeats.size === 1 && state.seat != null) sentSeats.delete(state.seat);
    if (roleChange && !roleChange.isCurrent()) roleChange = undefined;
    const request = roomDecision;
    if (request && !request.valid()) {
      roomDecision = undefined;
      request.controller.abort();
    }
  }
  function finishRoomDecision(request: RoomDecision) {
    if (roomDecision !== request) return false;
    roomDecision = undefined;
    return request.valid();
  }
  const activeRun = () => room?.phase === 'starting' || room?.phase === 'running' ? state.startSerial : null;
  function captureRole() {
    const seat = state.seat, spectator = state.spectatorRequested, run = activeRun();
    return () => state.seat === seat && state.spectatorRequested === spectator && activeRun() === run;
  }
  function seatAvailable(index: number) {
    return !!room && Number.isInteger(index) && index >= 0 && index < (hostEdits.playerCount ?? room.playerCount) &&
      index !== state.seat && !room.seats?.[index];
  }
  function canChangeSeats() {
    return state.connected && !!room?.synced && room.phase === 'lobby';
  }
  function canTakeSeat(index: number) {
    return canChangeSeats() && seatAvailable(index);
  }
  const movementRequired = () => room?.disableCheatMovement === true && ports.settings().touchMovementMode === 'touch-unlimited';
  function ensureMovementAllowed(target?: number): Promise<boolean> {
    if (!movementRequired()) return Promise.resolve(true);
    if (roomDecision?.movement) return roomDecision.movement;
    const sameRole = captureRole();
    const request = beginRoomDecision(() => movementRequired() && sameRole() && (target === undefined || seatAvailable(target)));
    if (!request) return Promise.resolve(false);
    request.movement = ports.decisions
      .askDecision({
        title: ports.translate('room.movementRequired'),
        message: ports.translate('room.movementRequiredHint'),
        confirmText: ports.translate('room.useTouch'),
        secondaryText: ports.translate('room.useJoystick'),
        cancelText: ports.translate('action.cancel'),
      }, request.controller.signal)
      .then((choice) => {
        if (!finishRoomDecision(request) || choice === 'cancel') return false;
        ports.setMovementMode(choice === 'secondary' ? 'joystick' : 'touch');
        return true;
      });
    return request.movement;
  }
  async function changeRole(commit: () => void, choice?: SeatChoice) {
    if (roleChange) return;
    const sameRole = captureRole();
    const valid = onCurrentConnection(() => {
      if (!choice) return sameRole();
      const confirmed = state.seat === choice.confirmed;
      // In P2 → P3 → P2, the first P2 snapshot need not settle the last
      // click. P3 can still take effect before Relay reads the final request.
      return (sameRole() || confirmed) && (canTakeSeat(choice.index) ||
        confirmed && state.seat === choice.index && sentSeats.size > 0);
    });
    const owned: RoleChange = {...context(ownerController.signal, () => roleChange === owned && valid()), choice};
    roleChange = owned;
    try {
      if (choice && (!(await ensureMovementAllowed(choice.index)) || !owned.isCurrent())) return;
      launching?.controller.abort();
      launching = queuedLaunch = null;
      state.launchBusy = false;
      if (ports.beforeRoleChange && !await ports.beforeRoleChange(owned)) return;
      // The movement policy may have changed during asynchronous preparation.
      if (choice && movementRequired() && (!owned.isCurrent() || !(await roomDecision?.movement))) return;
      if (owned.isCurrent()) commit();
    } finally {
      if (roleChange === owned) roleChange = undefined;
    }
  }
  async function takeSeat(index: number) {
    if (roomDecision || !canTakeSeat(index)) return;
    // Preparing the current role for departure is independent of the destination.
    const pending = roleChange?.choice;
    if (pending) {
      pending.index = index;
      return pending.task;
    }
    const choice: SeatChoice = {index};
    choice.task = changeRole(() => {
      if (send({
        type: 'take-seat',
        seat: choice.index,
        loadout: state.preferredLoadout,
        ready: state.ready,
        name: state.displayName,
        ...input(),
      })) {
        if (lastSentSeat !== choice.index || !sentSeats.has(choice.index))
          sentSeats.set(choice.index, (sentSeats.get(choice.index) ?? 0) + 1);
        lastSentSeat = choice.index;
        readyCheck = null;
      }
    }, choice);
    return choice.task;
  }
  async function standUp() {
    if (!room?.synced || !state.connected || state.seat == null)
      return;
    return changeRole(() => {
      if (!send({type:'stand-up'})) return;
      state.seat = null;
      state.ready = false;
      state.spectatorRequested = false;
      publish();
    });
  }
  async function spectate() {
    if (
      !room?.synced ||
      !state.connected ||
      (state.seat != null && room.phase !== 'lobby') ||
      state.spectatorRequested
    )
      return;
    return changeRole(() => {
      if (!send({type:'spectate',name:state.displayName})) return;
      state.seat = null;
      state.ready = false;
      leftSpectator = false;
      state.spectatorRequested = true;
      publish();
    });
  }
  async function leaveSpectator() {
    if (
      !room?.synced ||
      !state.connected ||
      !state.spectatorRequested
    )
      return;
    return changeRole(() => {
      if (!send({type:'leave-spectator'})) return;
      cancelSpectatorRetry();
      launchedSpectatorSerial = spectatorResumeSerial = resourceRetrySpectatorSerial = 0;
      leftSpectator = true;
      state.spectatorRequested = false;
      publish();
    });
  }
  function setDisplayName(value: string) {
    if (registeredName) return state.displayName;
    if (state.nickname) {
      const name = normalizePublicNickname(value);
      if (!name || !state.connected || ['reviewing','queued'].includes(state.nickname.status)) return state.nickname.pendingName || state.displayName;
      if (name === state.nickname.name) return name;
      if (send({type:'set-name',name})) {
        state.nickname = Object.freeze({...state.nickname,status:'reviewing'});
        publish();
        return name;
      }
      return state.displayName;
    }
    const previous = state.displayName,
      result = ports.identity.updateDisplayName(value, previous);
    if (result.updated) state.displayName = result.name;
    if (
      result.updated &&
      result.name !== previous &&
      state.connected &&
      room?.synced &&
      (state.seat != null || state.spectatorRequested)
    )
      send({ type: 'set-name', name: result.name });
    publish();
    return result.name;
  }
  function changeLoadout(delta: number) {
    if (state.seat != null && room?.phase !== 'lobby') return;
    const count = policy()?.loadouts.length || 0;
    if (!count || !product) throw new Error(ports.translate('multiplayer.loadoutEmpty'));
    state.preferredLoadout =
      (normalizePreferredLoadout(state.preferredLoadout, count) + delta + count) % count;
    ports.preferences.persistPreferredLoadout(product, state.preferredLoadout);
    if (state.seat != null && send({ type: 'set-loadout', loadout: state.preferredLoadout })) {
      readyCheck = null;
      pendingLoadout = { socket, seat: state.seat, index: state.preferredLoadout };
      state.ready = false;
    }
    publish();
  }
  function resetReadyIntent() {
    readyCheck = null;
    readyCancelled = false;
  }
  function cancelReady() {
    readyCheck = null;
    readyCancelled = true;
    state.ready = false;
    if (state.seat != null) send({type: 'set-ready', ready: false, ...input()});
  }
  async function toggleReady() {
    if (state.seat == null || !state.connected || !room?.synced || room.phase !== 'lobby' || pendingLoadout) return;
    if (state.ready) {
      cancelReady();
      publish();
      return;
    }
    if (readyCheck || roleChange || settingsReloadPending) return;
    // Keep the version observed at the click, even across resource checks.
    // A rule changed and then restored is still a new decision.
    const settingsVersion = room.settingsVersion;
    const request: ReadyCheck = {phase: 'movement'};
    readyCheck = request;
    try {
      if (!(await ensureMovementAllowed()) || readyCheck !== request) return;
      request.phase = 'resources';
      const check = prepareResources(true);
      await check;
      if (readyCheck !== request || roleChange || preparation?.task !== check || state.preparation?.status !== 'ready') return;
      if (preparedRuntimeGeneration && !runtimeVersionsSupported) {
        ports.notify(ports.translate('multiplayer.runtimeRelayUpgrade'));
        return;
      }
      if (send({type: 'set-ready', ready: true, settingsVersion, ...input(),
          ...(preparedRuntimeGeneration ? {runtimeGeneration: preparedRuntimeGeneration} : {}),
          ...(programCheckSupported ? {programCheck: true} : {})})) {
        readyCancelled = false;
        state.ready = true;
        publish();
      }
    } finally {
      if (readyCheck === request) readyCheck = null;
    }
  }
  function setRoomName(name: string | null) {
    if (!ownerLocal() || room?.phase !== 'lobby' || !state.roomNames) return;
    const normalized = normalizeRoomName(name);
    if (name !== null && !normalized) return;
    send({type:'set-room-name', roomName:normalized});
  }
  const lobbySettingKeys = [
    'visibility', 'disableCheatMovement', 'challengeMode', 'challengeKeepBullets',
    'disableLocalChargePriority', 'reworkPoFV', 'unrated', 'disableFocus', 'rapidFire',
    'showHitboxes', 'ballCount', 'randomCirnoPalette', 'freezeMotivationMultiplier',
    'chapterThreshold', 'initialSpares', 'initialBombs', 'th19Rules',
  ] as const;
  function setRoomSettings(
    patch: Partial<Pick<MultiplayerRoomState, 'playerCount' | 'difficulty' | (typeof lobbySettingKeys)[number]>>,
  ) {
    if (!room || !ownerLocal() || !state.connected || room.phase !== 'lobby') return;
    const changes: Record<string, unknown> = {};
    for (const key of lobbySettingKeys) {
      if (patch[key] === undefined) continue;
      changes[key] = patch[key];
    }
    if((patch.disableLocalChargePriority !== undefined || patch.reworkPoFV !== undefined) && product !== 'th09mp')return;
    if(patch.randomCirnoPalette!==undefined&&(!policy()?.randomPalette||typeof room.randomCirnoPalette!=='boolean'||typeof patch.randomCirnoPalette!=='boolean'))return;
    if(patch.freezeMotivationMultiplier!==undefined&&(!policy()?.freezeMotivation||room.freezeMotivationMultiplier===undefined||!validTh128FreezeMotivationMultiplier(patch.freezeMotivationMultiplier)))return;
    if(patch.ballCount !== undefined && (product !== 'th01mp' || ![1,2,3,4,6,8,9].includes(patch.ballCount)))return;
    if(patch.disableFocus !== undefined && ((product !== 'th02mp' && product !== 'th03mp')||typeof patch.disableFocus!=='boolean'))return;
    if(patch.rapidFire !== undefined && (product !== 'th02mp'||typeof patch.rapidFire!=='boolean'))return;
    if(patch.showHitboxes !== undefined && (product !== 'th03mp'||typeof patch.showHitboxes!=='boolean'))return;
    if (patch.unrated !== undefined && (product !== 'th09mp' || room.unrated === undefined)) return;
    const config = policy()!;
    if (patch.th19Rules !== undefined && (!config.versusRules || !validTh19VersusRules(patch.th19Rules))) return;
    if (!validInitialStock(config.initialStock, patch)) return;
    if (patch.chapterThreshold !== undefined &&
        (!config.chapterReward || !validTh15ChapterThreshold(patch.chapterThreshold))) return;
    if(patch.challengeMode === true && config.challengeMode === false)return;
    if (patch.challengeKeepBullets !== undefined &&
        (!config.challengeKeepBullets || room.challengeKeepBullets === undefined || !(patch.challengeMode ?? room.challengeMode))) return;
    const playerCount =
      patch.playerCount && config.playerCounts.includes(patch.playerCount)
        ? patch.playerCount
        : (hostEdits.playerCount ?? room.playerCount);
    const difficulty =
      patch.difficulty === undefined
        ? (hostEdits.difficulty ?? room.difficulty)
        : Math.max(
            0,
            Math.min(config.difficulties.length - 1, Math.trunc(Number(patch.difficulty) || 0)),
          );
    if (!send({ type: 'settings', playerCount, difficulty, ...changes, prankMode: false })) return;
    if (patch.playerCount !== undefined) hostEdits.playerCount = playerCount;
    if (patch.difficulty !== undefined) hostEdits.difficulty = difficulty;
    if (patch.th19Rules !== undefined) hostEdits.th19Rules = [...patch.th19Rules];
    publish();
  }
  function timingRecommendation() {
    const config = policy();
    if (config?.inputTiming?.measuredStartup)
      return {
        inputDelay: 0,
        targetRollbackFrames:
          multiplayerInputTimingPolicy(config).rollback && state.rollbackEnabled
            ? config.inputTiming.rollbackLimit
            : 0,
        networkFrames: 0,
        mobileSeats: 0,
      };
    const seats = room?.seats?.slice(0, room.playerCount) || [];
    const settings = ports.settings();
    const phones = seats.reduce(
      (count, seat, index) =>
        count +
        (seat &&
        (seat.mobileDevice ||
          (index === state.seat && (settings.mobileDevice || settings.touchEnabled)))
          ? 1
          : 0),
      0,
    );
    const peers = seats.flatMap((seat) =>
      seat && seat.clientId !== clientId && !seat.offline ? [seat.clientId] : [],
    );
    return recommendMultiplayerInputTiming(
      phones,
      ports.network.minimumRtt(peers),
      0,
      config?.inputTiming?.rollbackLimit ?? 8,
    );
  }
  function setTimingChoice(value: 'auto' | number) {
    if (!ownerLocal() || room?.phase !== 'lobby') return;
    const max = policy()?.inputTiming?.manualDelayLimit ?? 8;
    if (value !== 'auto' && (!Number.isInteger(value) || value < 0 || value > max)) return;
    state.timingChoice = value;
    sendTimingSettings();
    publish();
  }
  function setRollbackEnabled(enabled: boolean) {
    if (
      !ownerLocal() ||
      room?.phase !== 'lobby' ||
      !policy()?.inputTiming ||
      !multiplayerInputTimingPolicy(policy()).rollback
    )
      return;
    state.rollbackEnabled = enabled;
    sendTimingSettings();
    publish();
  }
  function sendTimingSettings() {
    send({type: 'timing-settings', rollbackEnabled: state.rollbackEnabled, timingChoice: state.timingChoice});
  }
  function start() {
    if (!snapshot.canStart) return;
    const timing = policy()?.inputTiming;
    if (!timing) {
      send({ type: 'start' });
      return;
    }
    const timingPolicy = multiplayerInputTimingPolicy(policy());
    const rollback = timingPolicy.rollback && state.rollbackEnabled;
    const measured = timingPolicy.measuredStartup,
      adonisMode = rollback ? 0 : 1;
    const automatic = !rollback && measured && state.timingChoice === 'auto';
    const selected = Number(state.timingChoice);
    const inputDelay =
      rollback || automatic
        ? 0
        : Number.isInteger(selected) &&
            selected >= 0 &&
            selected <= (adonisMode ? timingPolicy.manualDelayLimit : 8)
          ? selected
          : timingRecommendation().inputDelay;
    send({
      type: 'start',
      inputDelay: timing.runtimeTiming ? 0 : inputDelay,
      adonisMode,
      ...(measured ? { inputDelayAuto: automatic, predictionReserve: 2 } : {}),
      ...(!timingPolicy.rollback || timing.sendPredictionLimit != null
        ? { predictionLimit: timingPolicy.predictionLimit }
        : {}),
    });
  }
  function runtimeOptions(): MultiplayerRuntimeOptions {
    if (!room || !product || pendingLoadout)
      throw new Error(ports.translate('multiplayer.roomStateInvalid'));
    if (preparedRuntimeGeneration && (!runtimeVersionsSupported || !room.runtimeGeneration))
      throw new Error(ports.translate('multiplayer.runtimeCheckFailed'));
    if (preparedRuntimeGeneration && preparedRuntimeGeneration !== room.runtimeGeneration)
      throw new Error(ports.translate('multiplayer.runtimeVersionMismatch'));
    const config = policy()!,
      spectator = state.seat == null && state.spectatorRequested;
    if (!spectator && (state.seat == null || state.seat < 0 || state.seat >= room.playerCount))
      throw new Error(ports.translate('multiplayer.roomStateInvalid'));
    const players = room.seats?.slice(0, room.playerCount) ?? [];
    const pc98Native = /^th0[1-3]mp$/.test(product) && players.some(seat => seat?.nativeRuntime);
    // A late spectator needs the same transport as the active seats. An
    // incomplete or stale roster cannot authorize a change of protocol.
    if (pc98Native && (!preparedRuntimeGeneration || players.length !== room.playerCount ||
        players.some(seat => seat?.runtimeGeneration !== preparedRuntimeGeneration)))
      throw new Error(ports.translate('multiplayer.runtimeVersionMismatch'));
    const url = buildMultiplayerGameplayRelayUrl(ports.relayUrl(product), {
      product,
      roomCode: room.code,
      roomInstance: room.roomInstance,
      runId: state.startSerial,
      replayScope: !spectator && competitionForProduct(product) ? replayScope() : undefined,
      role: spectator ? { spectator: clientId } : { player: state.seat! },
      memberId: ports.memberId(),
      runtimeGeneration: room.runtimeGeneration,
      pc98Native,
      restartVote: config.gameplay === 'cooperative' && restartVoteSupported,
    });
    const seen = new Set<number>();
    const primary = config.loadouts.flatMap((loadout, index) => {
      if (seen.has(loadout.character)) return [];
      seen.add(loadout.character);
      return [index];
    });
    const defaults = primary.length ? primary : [0];
    const loadouts = Array.from({ length: 3 }, (_, index) => {
      const choice = room!.seats?.[index]?.loadout ?? defaults[index % defaults.length] ?? 0;
      const loadout =
        config.loadouts[normalizePreferredLoadout(choice, config.loadouts.length)] ??
        config.loadouts[0];
      if (!loadout) throw new Error(ports.translate('multiplayer.loadoutEmpty'));
      return { character: loadout.character, shot: loadout.shot };
    });
    return buildMultiplayerRuntimeOptions(
      {
        url,
        player: spectator ? 0 : state.seat,
        playerCount: room.playerCount,
        seed: Number.parseInt(room.code, 10) & 0xffff,
        difficulty: Math.max(0, Math.min(config.difficulties.length - 1, room.difficulty)),
        ...(policy()?.versusRules?{th19Rules:[...(room.th19Rules??TH19_VERSUS_RULES)]}:{}),
        ...initialStockSettings(policy()?.initialStock, room),
        ...(config.inputTiming ? { inputDelay: Number(room.inputDelay) || 0, adonisMode: Number(room.adonisMode) || 0 } : {}),
        ...(config.inputTiming?.measuredStartup
          ? {
              inputDelayAuto: room.inputDelayAuto ?? false,
              predictionReserve: room.predictionReserve ?? 2,
            }
          : {}),
        ...(!multiplayerInputTimingPolicy(config).rollback ||
        config.inputTiming?.sendPredictionLimit != null
          ? {
              predictionLimit:
                room.predictionLimit ?? multiplayerInputTimingPolicy(config).predictionLimit,
            }
          : {}),
        spectator,
        spectatorId: spectator ? clientId : '',
        spectatorCount: Math.max(0, Number(room.spectatorCount) || 0),
        spectatorTimeline: room.spectatorTimeline === true,
        ...(product === 'th03mp' ? {disableFocus:room.disableFocus!==false,showHitboxes:room.showHitboxes===true} : product === 'th02mp' ? {disableFocus:room.disableFocus===true,rapidFire:room.rapidFire !== false} : {}),
        ...(product === 'th02mp' && room.disableCheatMovement ? {disableCheatMovement:true} : {}),
        ...(product === 'th01mp' ? {ballCount:room.ballCount ?? 2} : {}),
        ...(product === 'th09mp' ? {
          disableLocalChargePriority:room.disableLocalChargePriority !== false,
          reworkPoFV:room.reworkPoFV === true,
        } : {}),
        ...(['th09mp','th19mp'].includes(product!) ? {
          replayAutoSave: ports.settings().replayAutoSave ?? ports.preferences.replayAutoSave(product),
          replayNames: [0, 1].map(side => room!.seats?.[side]?.name || `P${side + 1}`),
        } : {}),
        ...(policy()?.chapterReward ? {
          chapterThreshold: room.chapterThreshold ?? defaultTh15ChapterThreshold(room.playerCount),
        } : {}),
        ...(config.randomPalette&&room.randomCirnoPalette!==undefined?{randomCirnoPalette:room.randomCirnoPalette}:{}),
        ...(config.freezeMotivation&&room.freezeMotivationMultiplier!==undefined?{freezeMotivationMultiplier:room.freezeMotivationMultiplier}:{}),
        ...(config.gameplay === 'cooperative' && config.challengeMode !== false
          ? { challengeMode: room.challengeMode === true }
          : {}),
        ...(config.challengeKeepBullets && room.challengeMode && room.challengeKeepBullets
          ? { challengeKeepBullets: true }
          : {}),
        iceServers: ports.settings().iceServers,
        preferTurn: !room.startupRoutes?.length && state.preferTurn,
        loadouts,
        // Relay-decided runs may only fall back to the WebSocket gameplay
        // relay when this deployment advertised the capability in its lobby
        // snapshot; the transport rejects a relay route otherwise.
        allowWebsocketFallback: room.gameplayRelayFallback === true,
      },
      config,
    );
  }
  function queueRestart(serial: number) {
    if (room?.restartFrom !== serial - 1 || serial <= appliedStartSerial ||
        state.seat == null && !state.spectatorRequested) return;
    if (state.spectatorRequested && launchedSpectatorSerial === serial) return;
    void launch(serial, true);
  }
  function drainQueuedLaunch() {
    const next = queuedLaunch;
    queuedLaunch = null;
    if (next?.current()) void launch(next.start, next.restarting);
  }
  async function confirmRestart(id: string, serial: number, seat: number) {
    const answer = (accept: boolean) => send({type: 'restart-vote', serial, id, accept});
    const generation = room?.runtimeGeneration;
    const runtime = ports.runtime?.(), loaded = runtime?.getSnapshot(), runtimeEpoch = loaded?.epoch;
    const ownsGame = (active: typeof loaded) => {
      // A room adapter without runtime details can only check an unversioned reload.
      if (!ports.runtime) return !generation && ports.isLaunched();
      return !!product && runtimeEpoch != null && active?.epoch === runtimeEpoch && active.launched && !active.spectator &&
        active.game === gameIdForProduct(product) && active.runtimeVariant === 'multiplayer' &&
        active.codeGeneration === (generation ?? null);
    };
    if (!product || generation !== preparedRuntimeGeneration || !ownsGame(loaded)) {
      if (answer(false)) ports.notify(ports.translate('multiplayer.runtimeVersionMismatch'));
      return;
    }
    // A retained game can run its loaded program even if the site no longer
    // offers it. Older programs need to prove they can reload it before voting.
    if (loaded?.roomReturnSupported) return answer(ports.canReuseRuntime?.() !== false);
    const connection = socket, instance = room?.roomInstance, member = ports.memberId();
    const current = () => {
      const active = runtime?.getSnapshot(), vote = room?.restartVote;
      return socket === connection && state.connected && room?.synced === true && room.roomInstance === instance &&
        state.seat === seat && ports.memberId() === member && room.seats?.[seat]?.clientId === clientId &&
        activeRun() === serial && room.restartAvailable === true && vote?.id === id &&
        vote.status === 'voting' && !vote.accepted.includes(seat) && (room.restartVoteDeadline ?? 0) > Date.now() &&
        room.runtimeGeneration === generation && preparedRuntimeGeneration === generation &&
        ports.runtime?.() === runtime && ownsGame(active);
    };
    if (!current() || programCheck?.id === id && programCheck.current()) return;
    cancelProgramCheck();
    const controller = new AbortController();
    programCheck = {id, controller, current};
    const owned = {...context(controller.signal, current), agreedGeneration: generation, checkingRestart: true};
    try {
      const verified = await ports.prepareResources(owned, () => {});
      if (!owned.isCurrent()) return;
      if (verified?.runtimeGeneration === generation) answer(true);
      else if (answer(false)) ports.notify(ports.translate('multiplayer.runtimeVersionMismatch'));
    } catch {
      if (owned.isCurrent() && answer(false)) ports.notify(ports.translate('multiplayer.runtimeCheckFailed'));
    } finally {
      if (programCheck?.controller === controller) programCheck = null;
    }
  }
  function requestRestart(accept?: boolean, runtimeSerial = state.startSerial, voteId?: string) {
    if (policy()?.gameplay !== 'cooperative' || !room?.restartAvailable || !state.connected || state.seat == null ||
        state.spectatorRequested || state.launchBusy || !ports.isLaunched() || runtimeSerial !== state.startSerial) return;
    const serial = state.startSerial, vote = room.restartVote;
    if (accept === undefined) {
      if (vote?.status === 'voting' || vote?.status === 'countdown') return;
      if (vote && retryAfterResult?.id === vote.id && retryAfterResult.socket === socket) return;
      if (send({type: 'restart-request', serial}) && vote) retryAfterResult = {id: vote.id, serial, seat: state.seat, socket};
    } else if (typeof accept === 'boolean' && vote?.status === 'voting' && (voteId === undefined || voteId === vote.id) && !vote.accepted.includes(state.seat)) {
      if (accept) void confirmRestart(vote.id, serial, state.seat);
      else {
        if (programCheck?.id === vote.id) cancelProgramCheck();
        send({type: 'restart-vote', serial, id: vote.id, accept});
      }
    }
  }
  function bindInputWait(options: MultiplayerRuntimeOptions) {
    const instance = room?.roomInstance, serial = state.startSerial, seat = state.seat;
    const waiting = policy()?.launcherInputWait;
    if (!room || !instance || !serial || !runAbandonSupported || !waiting) return;
    const spectator = state.spectatorRequested, local = clientId;
    const binding = createRoomInputWait({
      roomInstance: instance, serial, seat, players:room.playerCount, changed:publish,
      live(terminalRoster) {
        if (inputWait !== binding || room?.roomInstance !== instance ||
            !(room.phase === 'running' || terminalRoster && room.phase === 'lobby') ||
            state.seat !== seat || state.spectatorRequested !== spectator || state.startSerial !== serial || local !== clientId ||
            (seat === null
              ? !spectator || room.phase !== 'lobby' && !room.spectators?.some(s => s.clientId === local)
              : room.seats?.[seat]?.clientId !== local)) return null;
        const run = ports.runtime?.()?.getCurrentRoomRun();
        return run?.netplayUrl === options.netplayUrl && run.spectator === (seat === null) &&
          (seat === null || run.player === seat) ? run : null;
      },
      send: message => runAbandonSupported && room?.synced === true && send(message),
    }, ports);
    inputWait = binding;
    return waiting === 'launch';
  }
  async function launch(startSerial?: number, restarting = false) {
    if (!room || !product || roleChange ||
        startSerial !== undefined && (startSerial <= appliedStartSerial || startSerial !== state.startSerial)) return;
    const serial = state.startSerial, sameRole = captureRole();
    const valid = () => state.startSerial === serial && sameRole() && (!restarting || room?.restartFrom === serial - 1);
    if (state.launchBusy) {
      // A slow preload or runtime handoff can outlive a run. Never launch
      // twice into the same iframe or drop the next one-shot start.
      if (!launching?.current()) queuedLaunch = {current: valid, start: startSerial, restarting};
      return;
    }
    if (!restarting && ports.isLaunched() && !ports.canReuseRuntime?.()) return;
    const previousStart = appliedStartSerial;
    if (startSerial !== undefined) appliedStartSerial = startSerial;
    const controller = new AbortController(), roomSignal = ownerController.signal;
    const cancel = () => controller.abort();
    roomSignal.addEventListener('abort',cancel,{once:true});
    const owned = {...context(controller.signal, valid),
      ...(room.runtimeGeneration ? {agreedGeneration: room.runtimeGeneration} : {})};
    launching = {controller, current: owned.isCurrent};
    function releaseFailedStart() {
      if (!owned.isCurrent() || room?.phase !== 'starting' || state.seat == null ||
          state.spectatorRequested || !serial || returnedRun?.serial === serial && returnedRun.returned) return;
      clearRoomReturn();
      returnedRun = {epoch, serial, clientId, player: state.seat, returned: true, launchFailed: true, sentSocket: null};
      reportRoomReturn();
      return returnedRun;
    }
    state.launchBusy = true;
    publish();
    try {
      await prepareResources();
      if (!owned.isCurrent()) return;
      if (state.preparation?.status !== 'ready') {
        // Remember only a real launch that was stopped by missing resources.
        // Room state alone does not authorize starting a spectator Runtime.
        if (state.spectatorRequested && state.seat == null)
          resourceRetrySpectatorSerial = state.startSerial;
        else releaseFailedStart();
        return;
      }
      resourceRetrySpectatorSerial = 0;
      const movementSocket = socket;
      if (state.seat != null && !(await ensureMovementAllowed())) {
        if (startSerial !== undefined && owned.isCurrent() && (!state.connected || socket !== movementSocket))
          appliedStartSerial = previousStart;
        else releaseFailedStart();
        return;
      }
      if (!owned.isCurrent()) return;
      const options = runtimeOptions();
      clearRoomReturn();
      const waitOnInputLoss = bindInputWait(options);
      const runtime = ports.runtime?.();
      let runtimeEpoch = runtime?.getSnapshot().epoch;
      if (runtime && runtimeEpoch != null && state.seat != null && !state.spectatorRequested) {
        const run = {epoch, serial: state.startSerial, clientId, player: state.seat, returned: false, sentSocket: null as RoomSocket | null};
        returnedRun = run;
        unsubscribeRoomReturn = runtime.subscribeRoomReturns(returned => {
          if (returnedRun !== run || !owned.isCurrent() || returned.epoch !== runtimeEpoch ||
              returned.netplayUrl !== options.netplayUrl || returned.player !== run.player || returned.spectator) return;
          run.returned = true;
          clearInputWait();
          reportRoomReturn();
          if (snapshot.inputWait) publish();
        });
      }
      await ports.launch({ ...owned, runtimeOptions: options, snapshot, ...(waitOnInputLoss ? {waitOnInputLoss} : {}),
        onRuntimeStarted(nextEpoch) {runtimeEpoch = nextEpoch;},
        ...(restarting ? {restarting} : {}) });
      if (owned.isCurrent() && state.spectatorRequested)
        launchedSpectatorSerial =
          Number(new URL(options.netplayUrl, 'http://localhost').searchParams.get('run')) ||
          state.startSerial;
    } catch (error) {
      const failed = releaseFailedStart();
      if (!owned.isCurrent()) return;
      let recovery: RoomOperationContext = owned;
      if (restarting && failed && !ports.isLaunched() && state.preparation?.status === 'ready') {
        // Reload failed after retiring the old game. The relay returns this
        // serial to the lobby, where the same player can finish repairing it.
        const previous = preparation;
        recovery = context(ownerController.signal, () => preparation === previous && returnedRun === failed &&
          state.startSerial === serial && state.seat === failed.player && clientId === failed.clientId);
        reportProgress({status: isAbortError(error) ? 'cancelled' : 'failed', stage: 'runtime', percent: null, error: errorText(error)});
      }
      await ports.operationFailed(error, 'launch', recovery);
    } finally {
      roomSignal.removeEventListener('abort',cancel);
      if (launching?.controller === controller) {
        launching = null;
        state.launchBusy = false;
        publish();
        drainQueuedLaunch();
      }
    }
  }
  async function checkGame() {
    if (
      !room ||
      (room.phase && room.phase !== 'lobby') ||
      state.seat == null ||
      state.ready ||
      state.checkBusy ||
      state.launchBusy ||
      ports.isLaunched()
    )
      return;
    const owned = context();
    state.checkBusy = true;
    state.launchBusy = true;
    publish();
    try {
      await prepareResources();
      if (
        !owned.isCurrent() ||
        state.preparation?.status !== 'ready'
      )
        return;
      await ports.checkGame(owned);
      if (owned.isCurrent()) ports.notify(ports.translate('multiplayer.checkGamePassed'));
    } catch (error) {
      if (owned.isCurrent()) {
        await ports.operationFailed(error, 'check', owned);
        if (owned.isCurrent())
          ports.notify(
            ports.translate('multiplayer.checkGameFailed', { reason: errorText(error) }),
            4000,
          );
      }
    } finally {
      if (owned.isCurrent()) {
        state.checkBusy = false;
        state.launchBusy = false;
        publish();
        drainQueuedLaunch();
      }
    }
  }
  function cancelPreparation() {
    if (
      !preparation ||
      preparation.epoch !== epoch ||
      state.preparation?.status !== 'preparing' ||
      state.preparation.stage !== 'package'
    )
      return;
    readyCheck = null;
    preparation.controller.abort();
    reportProgress({ ...state.preparation, status: 'cancelled' });
    if (state.ready) {
      cancelReady();
      publish();
    }
    ports.beginManualImport(context());
  }
  function retryPreparation() {
    if (!room || !['cancelled', 'failed'].includes(state.preparation?.status || '')) return;
    const owned = context(), spectatorSerial = resourceRetrySpectatorSerial;
    ports.beforePreparationRetry?.();
    preparation = null;
    void prepareResources().then(() => {
      if (!owned.isCurrent() || !spectatorSerial || resourceRetrySpectatorSerial !== spectatorSerial ||
          state.startSerial !== spectatorSerial || !state.spectatorRequested || state.seat != null ||
          room?.phase === 'lobby' || state.preparation?.status !== 'ready' || state.launchBusy || ports.isLaunched()) return;
      resourceRetrySpectatorSerial = 0;
      void launch();
    });
  }
  function resourcesChanged() {
    if (!room || ports.isLaunched() || settingsReloadPending) return;
    preparation?.controller.abort();
    preparation = null;
    ports.releasePreparedResources?.();
    send({type: 'resources-changed'});
    cancelReady();
    void prepareResources();
  }
  /** Replay/file ownership may temporarily use the sole iframe without leaving
   * membership. This pause is not a download failure or a manual-import intent. */
  function suspendPreparation(retainPrepared = false) {
    if (!room || ports.isLaunched()) return false;
    preparation?.controller.abort(); preparation = null;
    if (!retainPrepared) ports.releasePreparedResources?.();
    send({type: 'resources-changed'});
    cancelReady();
    reportProgress({status: 'cancelled', stage: 'runtime', percent: null, error: ''});
    return true;
  }
  function cancelImport() {
    // Main app9720–9723: failed import returns this existing preparation to
    // cancelled. It neither opens another dialog nor sends a new ready intent.
    if (!room || state.preparation?.status !== 'importing') return;
    reportProgress({ ...state.preparation, status: 'cancelled' });
  }
  function setImporting(importing: boolean) {
    if (!room || !state.preparation) return;
    if (importing) reportProgress({ ...state.preparation, status: 'importing' });
    else {
      preparation = null;
      void prepareResources();
    }
  }
  function movePlayerToSpectator(index: number, targetClientId: string) {
    const target = room?.seats?.[index];
    if (!Number.isInteger(index) || index <= 0 || !target || target.offline ||
        target.clientId !== targetClientId || !ownerLocal() || !state.connected ||
        room?.phase !== 'lobby') return;
    send({ type: 'move-player-to-spectator', seat: index, clientId: targetClientId });
  }
  async function removeMember(target:
    | {type: 'remove-player'; seat: number; clientId: string}
    | {type: 'remove-spectator'; clientId: string}
  ) {
    const request = beginRoomDecision(() => ownerLocal() && room?.phase === 'lobby' &&
      (target.type === 'remove-player'
        ? room.seats?.[target.seat]?.clientId === target.clientId
        : target.clientId !== clientId && !!room.spectators?.some(entry => entry.clientId === target.clientId)));
    if (!request) return;
    const confirmed = await ports.decisions.askConfirmation(target.type === 'remove-player' ? {
      message: ports.translate('room.removePlayerConfirm', {seat: target.seat + 1}),
      confirmText: ports.translate('room.removePlayer', {seat: target.seat + 1}),
      tone: 'danger',
    } : {
      message: ports.translate('room.removeSpectatorConfirm'),
      confirmText: ports.translate('room.removeSpectator'),
      tone: 'danger',
    }, request.controller.signal);
    if (finishRoomDecision(request) && confirmed) send(target);
  }
  function acceptMeasuredTiming(value: unknown) {
    const timing = parseMeasuredNetplayTiming(value);
    if (
      !timing ||
      !room ||
      !policy()?.inputTiming?.measuredStartup ||
      timing.adonisMode !== room.adonisMode ||
      timing.automatic !== (room.inputDelayAuto ?? false) ||
      timing.predictionReserve !==
        (timing.adonisMode === 2
          ? resolveAdonisPredictionReserve(
              timing.fullDelay,
              room.predictionReserve ?? 2,
              timing.automatic,
            )
          : 0) ||
      (!timing.automatic && timing.inputDelay !== room.inputDelay)
    )
      return;
    if (
      room.timing &&
      (
        [
          'inputDelay',
          'fullDelay',
          'predictionReserve',
          'rttP95Us',
          'samples',
          'lost',
          'adonisMode',
          'automatic',
        ] as const
      ).some((key) => room!.timing![key] !== timing[key])
    )
      return;
    room.inputDelay = timing.inputDelay;
    room.timing = timing;
    if (ownerLocal() && !state.spectatorRequested)
      send({ type: 'timing-result', serial: state.startSerial, timing });
    publish();
  }
  function movementChanged() {
    retireInvalidDecision();
    if (
      (state.controlModesSupported || room?.disableCheatMovement) &&
      room?.phase === 'lobby' &&
      state.seat != null
    ) {
      if (readyCheck?.phase === 'resources') readyCheck = null;
      send({ type: 'movement', ...input() });
      void ensureMovementAllowed();
    }
  }
  function reconnect() {
    if (!room || state.connected || stopped || disposed) return;
    if (reconnectTimer !== null) cancel(reconnectTimer);
    reconnectTimer = null;
    connect(true);
  }
  function resumeSpectator() {
    if (
      roleChange ||
      !room?.spectatorTimeline ||
      !state.spectatorRequested ||
      !state.connected ||
      room.phase === 'lobby' ||
      ports.isLaunched() && !spectatorFollowsRestart() ||
      state.launchBusy ||
      state.startSerial <= launchedSpectatorSerial ||
      state.startSerial <= spectatorResumeSerial
    )
      return;
    if (send({ type: 'spectate', name: state.displayName }))
      spectatorResumeSerial = state.startSerial;
  }
  function noteActivity(trusted: boolean) {
    const now = ports.now?.() ?? Date.now();
    if (
      !trusted ||
      !state.directorySupported ||
      ports.visible?.() === false ||
      !room ||
      now - lastActivity < 15000
    )
      return;
    lastActivity = now;
    send({ type: 'activity' });
  }
  return {
    async transferRoomToGame(serial: number, createSocket: (url: string) => RoomSocket) {
      const connection = handoff;
      if (!connection || !await connection.toGame(serial, createSocket) || connection !== handoff) return false;
      gameOwner = {serial, open:createSocket};
      return true;
    },
    async restoreRoomOwner(serial: number, graceful: boolean) {
      gameOwner = null;
      const connection = handoff;
      const run = returnedRun;
      if (connection && (!graceful || !await connection.toLobby(serial))) connection.releaseGame();
      if (run && returnedRun === run && run.serial === serial) {
        run.returned = true;
        reportRoomReturn();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    restoreInvite,
    enterRoom,
    onDisconnectedLeave,
    leave,
    connect,
    reconnect,
    sendControl: send,
    receiveInputWait: (serial: unknown, waiting: unknown) => inputWait?.observe(serial, waiting),
    confirmInputWaitExit: () => inputWait?.request(),
    resetRoomWithoutNavigation() {
      resetRoom();
      publish();
    },
    takeSeat,
    standUp,
    spectate,
    resumeSpectator,
    leaveSpectator,
    setDisplayName,
    changeLoadout,
    toggleReady,
    nudge() {
      if (snapshot.canNudge) send({type: 'room-nudge'});
    },
    switchProduct(nextProduct: MultiplayerProductId) {
      if (state.globalRoomCodes && state.seat === 0 && room?.synced && room.phase === 'lobby' &&
          !state.launchBusy && !state.checkBusy && nextProduct !== product && isMultiplayerProductId(nextProduct) && productAuthorized(nextProduct))
        send({type: 'switch-product', product: nextProduct});
    },
    setRoomSettings,
    setRoomName,
    setStartupRoute(route: StartupRoute) {
      if (!room?.synced || !state.connected || room.phase !== 'lobby' || state.seat == null ||
          state.spectatorRequested || state.launchBusy || state.checkBusy || !room.startupRoutes?.includes(route)) return;
      send({type:'startup-route', route});
    },
    setPreferTurn(enabled: boolean) {
      if (!room?.synced || !state.connected || room.phase !== 'lobby' || state.seat == null ||
          state.spectatorRequested || state.launchBusy || state.checkBusy) return;
      state.preferTurn = enabled === true;
      ports.preferences.persistPreferTurn(state.preferTurn);
      publish();
    },
    movePlayerToSpectator,
    async removePlayer(index: number) {
      const target = room?.seats?.[index];
      if (target && index > 0) await removeMember({type: 'remove-player', seat: index, clientId: target.clientId});
    },
    removeSpectator(clientId: string) {
      return removeMember({type: 'remove-spectator', clientId});
    },
    start,
    requestRestart,
    runtimeOptions,
    launch,
    checkGame,
    prepareResources,
    resourcesChanged,
    suspendPreparation,
    suspendForSettingsReload() {
      if (!room || ports.isLaunched() || settingsReloadPending) return;
      settingsReloadPending = true;
      // Fence Ready/Start immediately, but keep the native title visible
      // until the user explicitly commits the resource reload.
      suspendPreparation(true);
    },
    resumeAfterSettingsReload(reusePrepared = false) {
      if (!settingsReloadPending) return;
      settingsReloadPending = false;
      if (reusePrepared) void prepareResources();
      else resourcesChanged();
    },
    cancelPreparation,
    retryPreparation,
    setImporting,
    cancelImport,
    ensureMovementAllowed,
    movementChanged,
    setTimingChoice,
    setRollbackEnabled,
    timingRecommendation,
    acceptMeasuredTiming,
    acceptMatch(value: unknown) {
      if (
        !['th03mp', 'th075mp', 'th09mp', 'th19mp'].includes(product!) ||
        (state.seat !== 0 && state.seat !== 1) ||
        state.spectatorRequested ||
        !state.connected ||
        !ports.isLaunched() ||
        !value ||
        typeof value !== 'object'
      )
        return;
      const game = competitionForProduct(product), raw = value as Record<string, unknown>, serial = state.startSerial;
      if (!room || !product || !serial) return;
      // The lobby can already show the next run while the old player is
      // finishing. Never label that result with the new lobby serial.
      const controls = ports.runtime?.()?.getLauncherControlContext();
      if (controls?.game !== (game ?? 'th19') || controls.runtimeVariant !== 'multiplayer' || controls.options.netplaySpectator) return;
      const owner = multiplayerGameplayPlayer(controls.options.netplayUrl);
      if (owner?.session !== `${multiplayerTransportRoomId(product, room.code)}/${serial}` || owner.player !== state.seat) return;
      if (game) {
        const scope = replayScope();
        if (!scope || owner.replayScope !== scope) return;
        const match = normalizeMatch(game, raw);
        if (!match || (reportedFinal?.serial === serial && match.start <= reportedFinal.start)) return;
        if (send({type:'competition-match', serial, ...match}) && match.winner !== undefined)
          reportedFinal = {serial, start: match.start};
        return;
      }
      // TH19's unrated panel settles only after both players confirm the
      // same frame and winner. A rematch can reuse both the iframe and URL base.
      const {start, frames, winner} = raw;
      if (product !== 'th19mp' || raw.session !== owner.session || raw.player !== owner.player ||
          controls.options.netplayPlayer !== owner.player || reportedFinal?.serial === serial ||
          start !== 0 || typeof frames !== 'number' || !Number.isInteger(frames) || frames < 1 || frames > 60*60*60 ||
          (winner !== undefined && winner !== 0 && winner !== 1)) return;
      if (send({type:'th09-match', serial, start, frames, ...(winner === undefined ? {} : {winner})}) && winner !== undefined)
        reportedFinal = {serial, start};
    },
    noteActivity,
    setRoomSettingsOpen(open: boolean) {
      state.roomSettingsOpen = open;
      publish();
    },
    pageHide(persisted = true) {
      if (!persisted && room?.phase === 'starting' && room.roomInstance && state.connected && state.seat != null &&
          state.startSerial > 0 && state.startSerial === appliedStartSerial && membership?.clientId === clientId &&
          room.seats?.[state.seat]?.clientId === clientId)
        unloadedStart = {clientId, serial: state.startSerial};
      ports.network.suspend?.();
      disconnect('page hidden');
      publish();
    },
    pageShow(persisted: boolean) {
      unloadedStart = undefined;
      if (persisted) {
        reconnect();
        publish();
      }
    },
    refreshAccount() {
      if (!room || stopped || disposed) return;
      ports.quickChat?.receive({type:'chat-status',registered:false});
      // Replace only the lobby identity connection, using its existing seat recovery.
      socketRoom = '';
      connect(true);
    },
    dispose() {
      if (disposed) return;
      clearRoomReturn();
      // Document teardown must retain the room session for reload, like main's
      // pagehide disconnect. Explicit leave/reset owns session deletion.
      ownerController.abort();
      preparation?.controller.abort();
      disconnect('page hidden');
      disposed = true;
      listeners.clear();
    },
  };
}
export type MultiplayerRoomService = ReturnType<typeof createMultiplayerRoom>;
