import {competitionForProduct} from '../../../common/contracts/competition.mjs';
import {TH19_VERSUS_RULES,validTh19VersusRules} from '../../../common/contracts/th19-versus-rules.mjs';
import {initialStockSettings,validInitialStock} from '../../../common/contracts/initial-stock.mjs';
const TH075_SPECTATOR_CONTROL = Buffer.from([69, 80, 84, 83, 1]);
import {Th19SpectatorHistory} from './th19-spectator.mjs';
import {createRemoteNicknameService} from './account-nickname-source.mjs';
import {createNicknameService} from './nickname-service.mjs';
import {normalizeRoomName} from '../../../common/contracts/room-name.mjs';
import {roomAccount} from '../../../common/contracts/account-nickname-ticket.mjs';
import {createAccountChatSource} from './account-chat-source.mjs';
import {createCompetitionOutbox} from './competition-outbox.mjs';
import {createNicknameRequestGuard,nicknameAddressScope} from './nickname-request-guard.mjs';
import {normalizePublicNickname} from '../../../common/contracts/public-nickname.mjs';
import {
  validTh15ChapterThreshold,
  defaultTh15ChapterThreshold,
} from "../../../common/contracts/th15-chapter-reward.mjs";
import { quickChatPhrase } from '../../../common/contracts/multiplayer-quick-chat.mjs';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {createServer} from 'node:http';
import {createNetEasePlaylistHandler} from './netease-playlist.mjs';
import { createTurnConfigReader } from './turn-config.mjs';
import {createNativeUdpRendezvous} from './native-udp-rendezvous.mjs';
import { createNat4CandidateExchange, readNat4PortSteps } from './nat4-candidates.mjs';
import { allocateSwarmPort, createSwarmWorkers } from './swarm-workers.mjs';
import { WebSocket, WebSocketServer } from 'ws';
import { roomProbeEnvelope } from './room-probe-policy.mjs';
import { createSwarmStandbyPlanner, rankSwarmCandidates, readRouteProbeQuality, selectSwarmRoute } from './swarm-route-quality.mjs';
import { createRtcStartup } from './rtc-startup.mjs';
import { createRoomDirectory, publicControlMode } from './room-directory.mjs';
import { createRoomBroadcaster } from './room-broadcast.mjs';
import { startRoomStatus } from './public-status.mjs';
import {
  createRelayAbuseGuard,
  relayAbuseConfig,
  relayClientAddress,
} from './relay-abuse-guard.mjs';
import {
  RELAY_LIMITS,
  TH09_SPECTATOR_HISTORY_LIMITS,
  closeTh09HistoryAdmission,
  createRelayMessageGate,
  acceptRelayMessage,
  createBoundedRelaySender,
  relayGameplayPayload,
  normalizeRelaySignal,
  restrictInitialIce,
  clearSpectatorHistory,
  stopSpectatorStream,
  hasPendingSpectators,
  appendSpectatorHistory,
  validRelayControlMessage,
} from './relay-flow-control.mjs';

import {
  isMultiplayerProductId,
  multiplayerConfigForProduct,
  multiplayerInputTimingPolicy,
} from '../../../common/contracts/product-catalog.mjs';
import { isSpectatorFrameForRoom } from './spectator-frame.mjs';
import { COOPERATIVE_SPECTATOR_MARKERS, SpectatorStageRelay } from './spectator-stages.mjs';
import {isPc98SpectatorRoom,Pc98SpectatorRelay} from './pc98-spectator.mjs';
import {SPECTATOR_REPLAY_LIMITS, SpectatorReplayTransfer} from './spectator-replay.mjs';
import { playerStats, acceptMatchStats, acceptTh03MatchStats, bindDuel, reconcileDuel } from './competition-room-stats.mjs';
import { acceptTh19MatchStats } from './th19-room-stats.mjs';
import {
  parseMeasuredNetplayTiming,
  resolveAdonisPredictionReserve,
} from '../../../common/contracts/netplay-timing.mjs';

const nicknameService = process.env.NICKNAME_BRIDGE_SECRET
  ? createRemoteNicknameService()
  : await createNicknameService();
const ticketKey = process.env.ACCOUNT_RELAY_SECRET;
if (ticketKey && ticketKey.length < 32) throw Error('Invalid ACCOUNT_RELAY_SECRET');
const nicknameProfiles = new Map(), nicknameRequests = new Map();
const allowNicknameRequest = createNicknameRequestGuard();
function nicknameProfile(member) {
  return nicknameProfiles.get(member) || {name:'',status:'idle',nextChangeAt:0,retryAt:0,attemptsLeft:null};
}
function publishNickname(member, profile) {
  if (nicknameProfiles.size >= 10000 && !nicknameProfiles.has(member)) nicknameProfiles.delete(nicknameProfiles.keys().next().value);
  nicknameProfiles.set(member, profile);
  const entry = roomDirectory.memberLocation(member), room = rooms.get(entry?.roomId);
  if (!room || entry.socket.accountNickname) return;
  const {clientId:client, socket} = entry;
  let changed = false;
  const seat = lobbySeatOf(room, client);
  if (seat >= 0 && room.lobby.seats[seat].name !== profile.name) {room.lobby.seats[seat].name=profile.name;changed=true;}
  if (room.lobby.spectators.has(client) && room.lobby.spectators.get(client) !== profile.name) {room.lobby.spectators.set(client,profile.name);changed=true;}
  sendLobby(socket,{type:'nickname-status',...profile});
  if (changed) broadcastLobby(room);
}
nicknameService?.onUpdate(publishNickname);
function reviewNickname(socket, member, proposed) {
  const old=nicknameProfile(member);
  if (old.status === 'queued' || (old.name && normalizePublicNickname(proposed) === old.name)) {
    sendLobby(socket,{type:'nickname-status',...old});return;
  }
  const retryAt = allowNicknameRequest(socket.relayAddress);
  if (retryAt) {sendLobby(socket,{type:'nickname-status',...old,status:'rate-limited',retryAt});return;}
  if (nicknameRequests.has(member)) {sendLobby(socket,{type:'nickname-status',...old,status:'reviewing'});return;}
  sendLobby(socket,{type:'nickname-status',...old,status:'reviewing'});
  const task=nicknameService.submit(member,socket.relayAddress,proposed)
    .then(profile=>publishNickname(member,profile))
    .catch(()=>publishNickname(member,{...old,status:'unavailable',retryAt:Date.now()+10000}))
    .finally(()=>nicknameRequests.delete(member));
  nicknameRequests.set(member,task);
}
function seatNickname(socket, member, proposed) {
  if (socket.accountNickname) return socket.accountNickname;
  if (!nicknameService) return normalizeDisplayName(proposed);
  // A role message may still contain the legacy initial. Only set-name reviews
  // a complete candidate, after the client receives nickname-status.
  return nicknameProfile(member).name;
}

function multiplayerPolicyForRoomId(roomId) {
  const separator = roomId.indexOf('-');
  if (separator <= 0) return null;
  return multiplayerConfigForProduct(roomId.slice(0, separator));
}

const LEGACY_MULTIPLAYER_PLAYER_COUNTS = Object.freeze([2, 3]);
function multiplayerPlayerCounts(policy) {
  return Array.isArray(policy?.playerCounts) && policy.playerCounts.length
    ? policy.playerCounts
    : LEGACY_MULTIPLAYER_PLAYER_COUNTS;
}
function validPlayerCount(policy, value) {
  return Number.isInteger(value) && multiplayerPlayerCounts(policy).includes(value);
}
function defaultPlayerCount(policy) {
  return multiplayerPlayerCounts(policy)[0] ?? 2;
}

function envValue(primary, legacyNames, fallback = '') {
  const names = [primary, ...legacyNames];
  const configured = names
    .filter((name) => process.env[name] != null)
    .map((name) => [name, String(process.env[name])]);
  if (configured.length > 1 && new Set(configured.map(([, value]) => value)).size > 1) {
    throw new Error(
      `conflicting environment variables: ${configured.map(([name]) => name).join(', ')}`,
    );
  }
  return configured[0]?.[1] ?? fallback;
}

// EAGLER_NETPLAY_* is the canonical service configuration. TH07_* names are
// read-only compatibility aliases for deployments created before Multiplayer
// became a shared product profile.
const host = envValue('EAGLER_NETPLAY_RELAY_HOST', ['TH07_RELAY_HOST'], '0.0.0.0');
const port = Number.parseInt(
  envValue('EAGLER_NETPLAY_RELAY_PORT', ['TH07_RELAY_PORT'], '18142'),
  10,
);
const delayMs = Math.max(
  0,
  Number.parseInt(envValue('EAGLER_NETPLAY_RELAY_DELAY_MS', ['TH07_RELAY_DELAY_MS'], '0'), 10) || 0,
);
const jitterMs = Math.max(
  0,
  Number.parseInt(envValue('EAGLER_NETPLAY_RELAY_JITTER_MS', ['TH07_RELAY_JITTER_MS'], '0'), 10) ||
    0,
);
const dropEvery = Math.max(
  0,
  Number.parseInt(
    envValue('EAGLER_NETPLAY_RELAY_DROP_EVERY', ['TH07_RELAY_DROP_EVERY'], '0'),
    10,
  ) || 0,
);
const dropFirstInputPerEdge =
  envValue('EAGLER_NETPLAY_RELAY_DROP_FIRST_INPUT_PER_EDGE', [
    'TH07_RELAY_DROP_FIRST_INPUT_PER_EDGE',
  ]) === '1';
const dropInputLatestFrom = Math.max(
  -1,
  Number.parseInt(
    envValue(
      'EAGLER_NETPLAY_RELAY_DROP_INPUT_LATEST_FROM',
      ['TH07_RELAY_DROP_INPUT_LATEST_FROM'],
      '-1',
    ),
    10,
  ) || -1,
);
const dropInputLatestTo = Math.max(
  -1,
  Number.parseInt(
    envValue(
      'EAGLER_NETPLAY_RELAY_DROP_INPUT_LATEST_TO',
      ['TH07_RELAY_DROP_INPUT_LATEST_TO'],
      '-1',
    ),
    10,
  ) || -1,
);
const routeSkewPlayer = Number.parseInt(
  envValue('EAGLER_NETPLAY_TEST_ROUTE_SKEW_PLAYER', ['TH07_TEST_ROUTE_SKEW_PLAYER'], '-1'),
  10,
);
const routeSkewMs = Math.max(
  0,
  Number.parseInt(
    envValue('EAGLER_NETPLAY_TEST_ROUTE_SKEW_MS', ['TH07_TEST_ROUTE_SKEW_MS'], '0'),
    10,
  ) || 0,
);
// Lobby state snapshots are idempotent full-room views, so bursts of changes
// coalesce into one broadcast per tick. Without this, K connections each
// mutating state at a legal rate multiply their fan-out by every member.
const lobbyStateCoalesceMs = Math.max(
  0,
  Number.parseInt(
    envValue('EAGLER_NETPLAY_LOBBY_STATE_COALESCE_MS', ['TH07_LOBBY_STATE_COALESCE_MS'], '100'),
    10,
  ) || 100,
);
const rtcTimeoutMs = Math.max(
  1000,
  Number.parseInt(
    envValue(
      'EAGLER_NETPLAY_RTC_TIMEOUT_MS',
      ['TH07_RTC_TIMEOUT_MS', 'TH07_DIRECT_TIMEOUT_MS'],
      '4500',
    ),
    10,
  ) || 4500,
);
const allowGameplayRelayFallback = process.env.EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK === '1';
const stunUrls = envValue(
  'EAGLER_NETPLAY_STUN_URLS',
  ['TH07_STUN_URLS'],
  'stun:stun.cloudflare.com:3478',
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const turnUrls = envValue('EAGLER_NETPLAY_TURN_URLS', ['TH07_TURN_URLS'])
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const turnSharedSecret = envValue('EAGLER_NETPLAY_TURN_SHARED_SECRET', ['TH07_TURN_SHARED_SECRET']);
const turnUsername = envValue('EAGLER_NETPLAY_TURN_USERNAME', ['TH07_TURN_USERNAME']);
const turnCredential = envValue('EAGLER_NETPLAY_TURN_CREDENTIAL', ['TH07_TURN_CREDENTIAL']);
const swarmTurnUrls = envValue('EAGLER_NETPLAY_SWARM_TURN_URLS', [])
  .split(',').map(value => value.trim()).filter(Boolean);
const swarmTurnSecret = envValue('EAGLER_NETPLAY_SWARM_TURN_SHARED_SECRET', []);
const swarmAvailable = swarmTurnSecret.length >= 24 && swarmTurnUrls.length > 0
  && swarmTurnUrls.every(url => /^turns?:[^\s]+$/i.test(url));
const swarmControlUrl = envValue('EAGLER_NETPLAY_SWARM_CONTROL_URL', [], 'ws://124.223.180.38:50429/core');
const swarmAccessToken = envValue('SWARM_ACCESS_TOKEN', []);
const swarmWorkers = createSwarmWorkers(swarmAvailable ? swarmControlUrl : '');
if (swarmAvailable) {
  const refreshSwarmWorkers = async () => {
    const previous = swarmWorkers.current();
    await swarmWorkers.refresh();
    const current = swarmWorkers.current();
    if (JSON.stringify(previous) !== JSON.stringify(current)) {
      for (const room of rooms.values()) if (room.lobbyClients.size) broadcastLobby(room);
    }
  };
  setInterval(() => void refreshSwarmWorkers().catch(() => {}), 30_000).unref();
}
const nativeUdpRendezvous = createNativeUdpRendezvous(
  envValue('EAGLER_NETPLAY_NATIVE_UDP_ADDRESS', []),
  envValue('EAGLER_NETPLAY_NATIVE_UDP_BIND', [], '0.0.0.0'),
  envValue('EAGLER_NETPLAY_NATIVE_UDP_BIND_PORT', []));
const nat4PortSteps = readNat4PortSteps(envValue('EAGLER_NETPLAY_NAT4_PORT_STEPS', []));
const nat4Observers = [...new Set(envValue('EAGLER_NETPLAY_NAT4_OBSERVERS', []).split(',')
  .map(url => url.trim()).filter(Boolean))];
if (nat4Observers.length && (nat4Observers.length !== 3 || !nat4Observers.every(url => /^stun:[^\s]+$/i.test(url))))
  throw new Error('EAGLER_NETPLAY_NAT4_OBSERVERS requires three distinct STUN URLs');

function nat4ExchangeFor(run, addresses, send) {
  if (addresses[0] === addresses[1] || addresses.some(address => !address)) return;
  const configured = addresses.filter(address => nat4PortSteps.has(address)).length;
  if (configured === 2 || (run.rtcReplacementAllowed && nat4Observers.length))
    return createNat4CandidateExchange(addresses, nat4PortSteps, send, nat4Observers);
}
const readTurnConfig = createTurnConfigReader(envValue('EAGLER_NETPLAY_TURN_CONFIG_FILE', []), {
  urls: turnUrls, sharedSecret: turnSharedSecret,
});
const turnTtlSeconds = Math.max(
  60,
  Number.parseInt(
    envValue('EAGLER_NETPLAY_TURN_TTL_SECONDS', ['TH07_TURN_TTL_SECONDS'], '3600'),
    10,
  ) || 3600,
);
const lobbyReconnectGraceMs = Math.max(
  100,
  Number.parseInt(
    envValue('EAGLER_NETPLAY_LOBBY_RECONNECT_GRACE_MS', ['TH07_LOBBY_RECONNECT_GRACE_MS'], '12000'),
    10,
  ) || 12000,
);
const spectatorConnectGraceMs = Math.max(
  100,
  Number.parseInt(
    envValue(
      'EAGLER_NETPLAY_SPECTATOR_CONNECT_GRACE_MS',
      ['TH07_SPECTATOR_CONNECT_GRACE_MS'],
      '60000',
    ),
    10,
  ) || 60000,
);
const spectatorMaxBufferedBytes = Math.max(
  64 * 1024,
  Number.parseInt(
    envValue(
      'EAGLER_NETPLAY_SPECTATOR_MAX_BUFFERED_BYTES',
      ['TH07_SPECTATOR_MAX_BUFFERED_BYTES'],
      String(1024 * 1024),
    ),
    10,
  ) || 1024 * 1024,
);

for (const url of stunUrls) {
  if (!/^stuns?:/i.test(url)) throw new Error(`invalid EAGLER_NETPLAY_STUN_URLS entry: ${url}`);
}
for (const url of turnUrls) {
  if (!/^turns?:/i.test(url)) throw new Error(`invalid EAGLER_NETPLAY_TURN_URLS entry: ${url}`);
}
if (turnUrls.length && !turnSharedSecret && !(turnUsername && turnCredential)) {
  throw new Error(
    'EAGLER_NETPLAY_TURN_URLS requires EAGLER_NETPLAY_TURN_SHARED_SECRET or both static TURN credentials',
  );
}
if ((turnUsername && !turnCredential) || (!turnUsername && turnCredential)) {
  throw new Error(
    'EAGLER_NETPLAY_TURN_USERNAME and EAGLER_NETPLAY_TURN_CREDENTIAL must be configured together',
  );
}
const rooms = new Map();
// User-facing numbers are global. Runtime and signaling URLs still carry the product.
const roomCodes = new Map();
function numericRoomCode(id) {
  const code = id.slice(id.indexOf('-') + 1);
  return /^[0-9]{4,8}$/.test(code) && multiplayerPolicyForRoomId(id) ? code : '';
}
const accountChat=ticketKey ? createAccountChatSource({onRetract:event=>{
  for(const room of rooms.values()) {
    broadcastLobby(room,event);
    for(const socket of room.lobbyClients.values())if(socket.accountIdentity?.userId===event.authorId)
      sendLobby(socket,{type:'chat-status',registered:true,authorId:event.authorId,bannedUntil:event.bannedUntil});
  }
}}) : null;
accountChat?.start();
const competitionOutboxPath = (process.env.EAGLER_NETPLAY_COMPETITION_OUTBOX||process.env.EAGLER_NETPLAY_TH09_OUTBOX);
const competitionRounds = competitionOutboxPath && accountChat ? createCompetitionOutbox({
  file: competitionOutboxPath,
  send: round => round.replay ? accountChat.recordReplay(round) :
    accountChat.recordRound({...round, requestReplayUpload: !!round.characters && round.players.some(Boolean)}),
  onStored({game='th09',players, room: scope, duelId, roundId}, {players: summaries, settlement, replayUpload}) {
    if (!Array.isArray(summaries)) return;
    for (const room of rooms.values()) {
      if(competitionForProduct(room.id)!==game)continue;
      if (room.chatScope === scope) {
        if (settlement) broadcastLobby(room, {type:game==='th09'?'th09-rating':'competition-rating', room:room.id,settlement:{...settlement,game}});
        if (replayUpload) {
          const grant={...replayUpload,game};
          const [serial, start] = roundId.split(':');
          const run = room.runs.get(serial);
          if (run?.competitionDuel?.id === duelId) {
            if (settlement) {
              run.competitionSettlements ??= new Map();
              run.competitionSettlements.set(roundId, settlement);
              if (run.competitionSettlements.size > 64) run.competitionSettlements.delete(run.competitionSettlements.keys().next().value);
            }
            const message = JSON.stringify({type:'th09-replay-upload', start:Number(start), ...grant, notify:true});
            for (const [clientId, socket] of room.lobbyClients) {
              if (competitionSeat(room, run, clientId, socket))
                sendLobby(socket, {...grant, type:'competition-replay-upload', duelId,
                  serial:Number(serial), session:room.id+'/'+serial, start:Number(start)});
            }
            if(game==='th09')for (const socket of [...run.signalClients.values(), ...run.clients.values()])
              if (socket.readyState === WebSocket.OPEN) sendBounded(socket, message);
          }
        }
      }
      let changed = false;
      for (const socket of room.lobbyClients.values()) {
        const account = socket.accountIdentity;
        const side = account?.userId ? players.indexOf(account.userId) : -1;
        if (side < 0 || !account.profile) continue;
        const summary = summaries[side];
        const previous = account.profile.competitions?.[game]??(game==='th09'?account.profile.th09:undefined);
        if (summary?.games === previous?.games && summary?.wins === previous?.wins) continue;
        account.profile.competitions??={};
        if(summary)account.profile.competitions[game]=summary;else delete account.profile.competitions[game];
        if(game==='th09'){if(summary)account.profile.th09=summary;else delete account.profile.th09;}
        changed = true;
      }
      if (changed) broadcastLobby(room);
    }
  },
}) : null;
const replayFileAdmission = {
  maxBytes: SPECTATOR_REPLAY_LIMITS.header + SPECTATOR_REPLAY_LIMITS.chunk,
  messagesPerSecond: 120,
  bytesPerSecond: 4 * 1024 * 1024,
};
// A reconnected public client ID can belong to a different member or
// account. Grants and receipts follow the two seats frozen at start.
function competitionSeat(room, run, clientId, socket) {
  const duel = run?.competitionDuel;
  const side = duel?.clientIds.indexOf(clientId) ?? -1;
  return side >= 0 && run.memberIds?.get(clientId) === roomDirectory.memberIdFor(room.id, clientId) &&
    duel.players?.[side] === (socket.accountIdentity?.userId ?? null);
}
function announceReplay(room, run, message) {
  const receipt = accountChat?.replayReceipt(message.receipt,competitionForProduct(room.id));
  if (!receipt || receipt.duelId !== run.competitionDuel?.id) return;
  const settlement = run.competitionSettlements?.get(receipt.roundId);
  if (!settlement || settlement.replayUploadedAt) return;
  const completed = {...settlement, replayUploadedAt:receipt.uploadedAt};
  run.competitionSettlements.set(receipt.roundId, completed);
  broadcastLobby(room, {type:competitionForProduct(room.id)==='th09'?'th09-rating':'competition-rating',room:room.id,settlement:{...completed,game:competitionForProduct(room.id)}});
}
function roundRecorder(room, run) {
  return competitionRounds && (round => {
    const report = {...round,game:competitionForProduct(room.id), finishedAt: Date.now(), room: room.chatScope, rated: run.competitionRated !== false};
    competitionRounds.enqueue(report);
  });
}
process.once('exit', () => {
  competitionRounds?.close();
  accountChat?.close();
});
const roomStatusServer = process.env.EAGLER_NETPLAY_STATUS_PORT
  ? startRoomStatus(rooms, Number(process.env.EAGLER_NETPLAY_STATUS_PORT)) : null;
roomStatusServer?.on('error', error => {
  console.error('Room status failed:', error.code);
  process.exit(1);
});
const abuseConfig = relayAbuseConfig();
const abuseGuard = createRelayAbuseGuard(abuseConfig);
const targetedEnvelopeMarker = 0xe7;
const sendBounded = createBoundedRelaySender();
const listenTogether = process.env.EAGLER_NETPLAY_LISTEN_TOGETHER === '1'
  ? (await import('./listen-together.mjs')).createListenTogether({
      onPublicTrackChange: () => roomDirectory.changed(),
      send(socket, message) {
        if (socket?.readyState === WebSocket.OPEN)
          sendBounded(socket, message);
      },
    })
  : null;
const lobbyBroadcaster = createRoomBroadcaster({
  snapshot: room => ({ type: 'state', room: lobbySnapshot(room) }),
  send: sendRoomMessage,
  changed: () => roomDirectory.changed(),
  coalesceMs: lobbyStateCoalesceMs,
});

function iceServersFor(roomId, runId, player, swarm = false, swarmWorker, stun = stunUrls, includeBackups = true) {
  const servers = [];
  if (stun.length) servers.push({ urls: stun });
  const expires = Math.floor(Date.now() / 1000) + turnTtlSeconds;
  const identity = `${roomId}-${runId}-p${player}`;
  const username = `${expires}:${swarm && swarmWorker != null ? `swarm-${swarmWorker}/` : ''}${identity}`;
  if (swarm) {
    const credential = createHmac('sha1', swarmTurnSecret).update(username).digest('base64');
    return [...servers, {urls: swarmTurnUrls, username, credential}];
  }
  const activeTurn = readTurnConfig();
  for (const node of [activeTurn, ...(includeBackups ? activeTurn.backups ?? [] : [])]) {
    if (!node.urls.length) continue;
    if (node.sharedSecret) {
      const credential = createHmac('sha1', node.sharedSecret).update(username).digest('base64');
      servers.push({urls: node.urls, username, credential});
    } else if (turnUsername && turnCredential) {
      servers.push({urls: node.urls, username: turnUsername, credential: turnCredential});
    }
  }
  return servers;
}

function handleDiagnosticConnection(socket) {
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  let pingCount = 0;
  const idleTimer = setTimeout(() => socket.close(1000, 'diagnostic timeout'), 12000);
  sendBounded(
    socket,
    JSON.stringify({
      type: 'diagnostic-ready',
      protocol: 1,
      iceServers: iceServersFor('network-check', runId, 0),
    }),
  );
  socket.on('message', (data, isBinary) => {
    if (isBinary || data.length > 512) {
      socket.close(1003, 'diagnostic messages must be short text');
      return;
    }
    let message;
    try {
      message = JSON.parse(String(data));
    } catch {
      socket.close(1007, 'invalid diagnostic message');
      return;
    }
    if (
      message?.type !== 'diagnostic-ping' ||
      typeof message.nonce !== 'string' ||
      message.nonce.length > 96 ||
      ++pingCount > 3
    ) {
      socket.close(1008, 'invalid diagnostic message');
      return;
    }
    sendBounded(socket, JSON.stringify({ type: 'diagnostic-pong', nonce: message.nonce }));
  });
  socket.on('close', () => clearTimeout(idleTimer));
  socket.on('error', () => {});
}

function rejectRoomCreation(socket) {
  sendLobby(socket, {
    type: 'error',
    code: 'rate-limited',
    error: '已达到同时保留的房间数量限制，请关闭原房间后重试。',
  });
  socket.close(4008, 'room creation limit');
}

function newRoom(id, previous) {
  const multiplayer = multiplayerPolicyForRoomId(id);
  return {
    id,
    // Public room codes can be reused. A title switch keeps the same room.
    roomInstance: previous?.roomInstance ?? randomUUID(),
    chatScope: previous?.chatScope ?? 'room-' + randomUUID(),
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
    multiplayer,
    clients: new Map(),
    lobbyClients: new Map(),
    lobbyDisconnectTimers: new Map(),
    runs: new Map(),
    lobby: {
      playerCount: defaultPlayerCount(multiplayer),
      difficulty: id.startsWith('th03mp-') ? 3 : 1,
      ...(id.startsWith('th03mp-') ? {disableFocus:true,showHitboxes:false} : id.startsWith('th02mp-') ? {disableFocus:false,rapidFire:true} : {}),
      ...(id.startsWith('th01mp-') ? {ballCount:2} : {}),
      ...initialStockSettings(multiplayer?.initialStock),
      ...(multiplayer?.versusRules?{th19Rules:[...TH19_VERSUS_RULES]}:{}),
      visibility: 'public',
      disableCheatMovement: false,
      unrated: false,
      ...(id.startsWith('th09mp-') ? {disableLocalChargePriority:true,reworkPoFV:false} : {}),
      ...(multiplayer?.chapterReward
        ? {
            chapterThreshold: defaultTh15ChapterThreshold(
              defaultPlayerCount(multiplayer),
            ),
          }
        : {}),
      ...(multiplayer?.randomPalette?{randomCirnoPalette:false}:{}),
      ...(multiplayer?.freezeMotivation?{freezeMotivationMultiplier:1}:{}),
      challengeMode: false,
      challengeKeepBullets: false,
      prankMode: false,
      inputDelay: 0,
      timingChoice: 'auto',
      startedAt: 0,
      adonisMode: multiplayerInputTimingPolicy(multiplayer).rollback ? 0 : 1,
      inputDelayAuto: false,
      predictionReserve: 2,
      timing: null,
      predictionLimit: multiplayerInputTimingPolicy(multiplayer).predictionLimit,
      // A player can reconnect after the host switched away and back.
      // Ready clicks are scoped to the room, not just the current title.
      settingsVersion: (previous?.lobby.settingsVersion ?? 0) + 1,
      phase: 'lobby',
      seats: [null, null, null],
      spectators: new Map(),
      startSerial: 0,
    },
  };
}

function getRoom(id, socket) {
  const existing = rooms.get(id);
  if (existing) return existing;
  if (!abuseGuard.createRoom(id, socket.relayAddress)) {
    rejectRoomCreation(socket);
    return null;
  }
  const room = newRoom(id);
  rooms.set(id, room);
  return room;
}

function getRun(room, runId) {
  let run = room.runs.get(runId);
  if (!run) {
    run = {
      clients: new Map(),
      signalClients: new Map(),
      rtcReady: new Set(),
      rtcReplacementClients: new Set(),
      rtcWaitClients: new Set(),
      rtcGeneration: 0,
      rtcReplacement: null,
      rtcReplacementRequested: false,
      signalReconnectTimer: null,
      rtcFailed: false,
      playerCount: 0,
      route: null,
      ended: false,
      returnedLobbyClients: new Set(),
      routeTimer: null,
      admittedSpectators: new Set(),
      claimedSpectators: new Set(),
      spectatorClients: new Map(),
      spectatorHistory: [],
      spectatorHistoryBytes: 0,
      spectatorGraceTimer: null,
      spectatorAdmissionOpen: false,
      spectatorStopped: false,
      forwardCounters: new Map(),
      firstInputDropped: new Set(),
      inputLatestDropped: new Set(),
    };
    room.runs.set(runId, run);
  }
  return run;
}

function lobbyOwnsStart(room, runId, run) {
  return !run.route && !run.ended && room.lobby.phase === 'starting' &&
    String(room.lobby.startSerial) === String(runId) &&
    run.lobbyClientIds?.every((id, player) => room.lobby.seats[player]?.clientId === id &&
      (room.lobbyClients.has(id) || room.lobbyDisconnectTimers.has(id))) &&
    !run.lobbyClientIds.every(id => run.returnedLobbyClients.has(id));
}

function maybeDeleteRun(room, runId, run) {
  if (run.rtcReplacement?.waitingForSignal) {
    if (ownsWaitingMesh(room, runId, run)) return;
    failRtcReplacement(run, 'room membership ended');
  }
  if (run.signalReconnectTimer && !run.ended && !run.releasedPlayers?.size) return;
  if (
    run.spectatorTimeline &&
    run.route &&
    run.clients.size === 0 &&
    run.signalClients.size === 0 &&
    String(room.lobby.startSerial) === String(runId)
  ) {
    run.ended = true;
    resetLobbyAfterRun(room);
  }
  if (run.clients.size !== 0 || run.signalClients.size !== 0 || run.spectatorClients.size !== 0) {
    publishExpiredLobbySeats(room);
    return;
  }
  // The Launcher still owns a run while its players load their runtimes.
  // Expiring spectator admission must not retire that pending start.
  if (lobbyOwnsStart(room, runId, run)) return;
  if (run.routeTimer) clearTimeout(run.routeTimer);
  clearTimeout(run.restartVote?.timer);
  if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
  run.swarmSurvey?.close();
  clearTimeout(run.rtcReplacement?.timer);
  clearTimeout(run.signalReconnectTimer);
  run.rtcReplacement?.nat4?.close();
  run.rtcReplacement = null;
  if (run.competitionFinals) {
    // The lobby and gameplay sockets close independently. Keep only the
    // settlement evidence needed to complete a report already in flight.
    const {competitionDuel, competitionFinals, lobbyClientIds, memberIds} = run;
    room.retiredTh09Reports = {serial: String(runId), expiresAt: Date.now() + 5000,
      run: {ended: true, competitionDuel, competitionFinals, lobbyClientIds, memberIds}};
  }
  room.runs.delete(runId);
  if (String(room.lobby.startSerial) === String(runId)) resetLobbyAfterRun(room);
}

// This wire format predates the catalog. Deployments still use the original
// flag to roll it out to matching publishers and spectators together.
function publishesConfirmedInputs(room) {
  return room.multiplayer?.spectatorTimeline === 'confirmed-inputs' &&
    process.env.EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE === '1';
}

function startSpectatorGrace(roomId, room, runId, run) {
  if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
  run.spectatorTimeline =
    room.multiplayer?.spectatorTimeline === true || publishesConfirmedInputs(room);
  run.spectatorAdmissionOpen = true;
  run.onSpectatorAvailabilityChange = run.spectatorTimeline ? () => roomDirectory.changed() : null;
  clearSpectatorHistory(run);
  if (run.spectatorTimeline) return;
  run.spectatorGraceTimer = setTimeout(() => {
    run.spectatorGraceTimer = null;
    if (room.runs.get(runId) !== run) return;
    run.spectatorAdmissionOpen = false;
    let expired = 0;
    for (const spectatorId of [...run.admittedSpectators]) {
      if (run.claimedSpectators.has(spectatorId)) continue;
      run.admittedSpectators.delete(spectatorId);
      expired++;
    }
    clearSpectatorHistory(run);
    console.log(`SPECTATOR WINDOW CLOSE room=${roomId} run=${runId} expired=${expired}`);
    maybeDeleteRun(room, runId, run);
    maybeDeleteRoom(roomId, room);
  }, spectatorConnectGraceMs);
}

// TH075 publishers opt in before sending timing or frame zero. Older
// runtimes keep the existing pre-start admission behavior.
function acceptTh075SpectatorPayload(roomId, runId, room, run, payload) {
  if (!roomId.startsWith('th075mp-') || run.playerCount !== 2) return false;
  const control = payload.length === 6 && payload.subarray(0, 5).equals(TH075_SPECTATOR_CONTROL);
  const marker = payload.length === 12 && payload.subarray(0, 5).equals(TH075_SPECTATOR_CONTROL) && payload[5] === 3;
  if (control && payload[5] === 1) {
    if (!run.th075Spectator && !run.ended && run.memberIds && String(room.lobby.startSerial) === runId) {
      clearTimeout(run.spectatorGraceTimer);
      run.spectatorGraceTimer = null;
      run.th075Spectator = {timing: null, nextFrame: 0, abi: null};
      run.spectatorAdmissionOpen = true;
      run.onSpectatorAvailabilityChange = () => {
        if (String(room.lobby.startSerial) === runId) broadcastLobby(room);
      };
    }
    return true;
  }
  const stream = run.th075Spectator;
  if (!stream) return false;
  if (run.spectatorComplete || run.ended) return true;
  if (control && payload[5] === 2) {
    if (!stream.nextFrame) return true;
    run.spectatorComplete = true;
    run.spectatorAdmissionOpen = false;
  } else if (marker) {
    const frame = payload.readUInt32LE(6), round = payload.readUInt16LE(10);
    if (!stream.timing || !stream.nextFrame || frame !== stream.nextFrame || round > 255 || frame === stream.lastMarker ||
        (round && (stream.lastRound === undefined || round !== stream.lastRound + 1))) return true;
    stream.lastMarker = frame;
    stream.lastRound = round;
  } else if (!isSpectatorFrameForRoom(roomId, payload, run.playerCount)) {
    return true;
  } else if (payload.length === 40) {
    if (stream.timing) return true;
    stream.timing = payload.readBigUInt64LE(16);
  } else {
    const frame = payload.readUInt32LE(16), abi = payload.readUInt32LE(20);
    if (!stream.timing || payload.readBigUInt64LE(8) !== stream.timing ||
        frame !== stream.nextFrame || !abi || (stream.abi !== null && abi !== stream.abi)) {
      stopSpectatorStream(run);
      return true;
    }
    stream.abi = abi;
    ++stream.nextFrame;
  }

  if (!run.spectatorHistoryUnavailable) {
    appendSpectatorHistory(run, payload, TH075_SPECTATOR_HISTORY_LIMITS, closeTh09HistoryAdmission);
  }
  for (const [id, socket] of run.spectatorClients) {
    if (!socket.spectatorReplaying) sendSpectatorPayload(socket, payload, roomId, runId, id);
  }
  if (!control && stream.nextFrame === 1 && !run.spectatorTimeline) {
    run.spectatorTimeline = true;
    broadcastLobby(room);
    for (const [id, socket] of room.lobbyClients) {
      if (!room.lobby.spectators.has(id) || run.claimedSpectators.has(id)) continue;
      run.admittedSpectators.add(id);
      run.memberIds.set(id, roomDirectory.memberIdFor(roomId, id));
      sendLobby(socket, {type: 'spectator-start', serial: room.lobby.startSerial, room: lobbySnapshot(room)});
    }
  } else if (control) {
    run.onSpectatorAvailabilityChange?.();
  }
  return true;
}

const TH075_SPECTATOR_HISTORY_LIMITS = {
  historyFrames: 108514, // Timing, 30 minutes at 60 Hz, and timeline markers.
  historyBytes: 6 * 1024 * 1024,
};

function acceptTh19SpectatorPayload(roomId,runId,room,run,payload){
 if(!roomId.startsWith('th19mp-'))return false;
 if(run.spectatorHistoryUnavailable)return true;
 try{
  const tape=run.th19Spectator??=new Th19SpectatorHistory();
  const row=tape.accept(payload);if(!row)return true;
  if(row.kind==='begin'&&!validTh19VersusRules(row.config.rules))throw Error('invalid TH19 spectator rules');
  run.spectatorTimeline=true;run.spectatorHistory=tape.history;run.spectatorHistoryBytes=tape.bytes;
  run.spectatorComplete=tape.ended;run.spectatorAdmissionOpen=!tape.ended;
  for(const [id,target] of run.spectatorClients)if(!target.spectatorReplaying)sendSpectatorPayload(target,payload,roomId,runId,id);
  if(row.kind==='begin'){
   roomDirectory.changed();
   for(const id of room.lobby.spectators.keys()){const lobby=room.lobbyClients.get(id);if(lobby)sendLobby(lobby,{type:'spectator-start',serial:room.lobby.startSerial,room:lobbySnapshot(room)});}
  }
 }catch(error){
  run.spectatorAdmissionOpen=false;run.spectatorHistoryUnavailable=true;
  for(const socket of run.spectatorClients.values())socket.close(1008,'invalid TH19 spectator stream');
  console.log(`TH19 SPECTATOR STOP room=${roomId} run=${runId} ${error.message}`);
 }
 return true;
}

function sendSpectatorPayload(socket, payload, roomId, runId, spectatorId) {
  if (socket.readyState !== WebSocket.OPEN) return false;
  if (
    !sendBounded(socket, payload, { binary: true, maxBufferedBytes: spectatorMaxBufferedBytes })
  ) {
    console.log(
      `SPECTATOR SLOW room=${roomId} run=${runId} client=${spectatorId} buffered=${socket.bufferedAmount}`,
    );
    return false;
  }
  return true;
}

function stopHostSpectatorStream(roomId, runId, run, source) {
  if (run.spectatorStopped || run.spectatorHostStopped) return;
  run.spectatorHostStopped = true;
  console.log(`SPECTATOR STOP room=${roomId} run=${runId} source=${source} ended=${run.spectatorComplete === true} viewers=${run.spectatorClients.size}`);
  // A validated cooperative End already closes admission. Existing viewers
  // still own the continuous replay prefix and may be paused far behind it.
  if (run.spectatorStages?.ended || run.spectatorPc98?.ended || (run.th075Spectator && run.spectatorComplete)) return;
  stopSpectatorStream(run);
}

function sendSpectatorReplayFile(socket,run){
  const replay=run.spectatorNativeReplay;if(!replay?.complete)return;
  const packets=replay.chunks(),deadline=Date.now()+15000;
  const flush=()=>{
    if(socket.readyState!==WebSocket.OPEN||run.spectatorNativeReplay!==replay||Date.now()>deadline)return;
    if(socket.bufferedAmount>65536){setTimeout(flush,10);return;}
    const packet=packets.next();if(packet.done)return;
    socket.send(packet.value,{binary:true});setTimeout(flush,0);
  };flush();
}

function beginCooperativeSpectatorSession(roomId, runId, room, run, message) {
  const match=roomId.startsWith('th03mp-')&&message.match===true;
  if ((!match&&!Object.hasOwn(COOPERATIVE_SPECTATOR_MARKERS, roomId.split('-')[0])) ||
      typeof message.session !== 'string' || !/^[a-f0-9]{16}$/.test(message.session) || /^0+$/.test(message.session) ||
      !Number.isInteger(message.seed) || message.seed < 0 || message.seed > 65535 ||
      !Number.isSafeInteger(message.generation) || message.generation < 0) return false;
  const previous = run.spectatorSession;
  if (previous && message.generation === previous.generation)
    return message.session === previous.session && message.seed === previous.seed;
  if (message.generation !== (previous ? previous.generation + 1 : 0) || previous?.session === message.session) return false;
  run.spectatorSession = {type: 'spectator-session', session: message.session, seed: message.seed, generation: message.generation,...(match?{match:true}:{})};
  if(match)run.spectatorPc98=null;
  run.spectatorNativeReplay = new SpectatorReplayTransfer(message.session);
  run.spectatorStages = null; run.spectatorStageTiming = null;
  run.spectatorHistory = []; run.spectatorHistoryBytes = 0;
  run.spectatorComplete = run.spectatorStopped = run.spectatorHostStopped = run.spectatorHistoryUnavailable = false;
  run.spectatorTimeline = true; run.spectatorAdmissionOpen = false;
  if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
  run.spectatorGraceTimer = null;
  for (const socket of run.spectatorClients.values()) {
    if(match&&socket.spectatorReplaying&&!socket.spectatorSnapshotPending){
      (socket.spectatorQueuedPc98??=[]).push({metadata:run.spectatorSession});
      continue;
    }
    if (socket.spectatorReplayTimer) clearTimeout(socket.spectatorReplayTimer);
    socket.spectatorReplayEpoch = (socket.spectatorReplayEpoch || 0) + 1;
    socket.spectatorReplayTimer = null; socket.spectatorReplaying = false; socket.spectatorQueuedStages = [];
    sendSignal(socket, run.spectatorSession);
  }
  broadcastLobby(room); roomDirectory.changed();
  console.log(`SPECTATOR SESSION room=${roomId} run=${runId} generation=${message.generation}`);
  return true;
}

function acceptCooperativeSpectatorPayload(roomId, runId, room, run, payload) {
  const marker = COOPERATIVE_SPECTATOR_MARKERS[roomId.split('-')[0]];
  if (marker === undefined) return false;
  const extension = payload[0] === 69 && payload[1] === marker && payload[2] === 83 && payload[3] === 86;
  if (!run.spectatorStages && !extension) {
    if (payload.length === 40 && isSpectatorFrameForRoom(roomId, payload, run.playerCount))
      run.spectatorStageTiming = Buffer.from(payload);
    return false;
  }
  try {
    if (payload.length === 40 && payload[2] === 84 && payload[3] === 77 &&
        !isSpectatorFrameForRoom(roomId, payload, run.playerCount)) throw Error('invalid spectator timing');
    const first = !run.spectatorStages;
    const stream = run.spectatorStages || new SpectatorStageRelay(marker, run.playerCount);
    if (first && run.spectatorStageTiming) stream.accept(run.spectatorStageTiming);
    const kind = stream.accept(payload);
    if (run.spectatorSession && stream.session.toString(16).padStart(16, '0') !== run.spectatorSession.session)
      throw Error('spectator session metadata mismatch');
    if (kind === 'duplicate-timing') return true;
    run.spectatorStages = stream;
    run.spectatorTimeline = true;
    run.spectatorAdmissionOpen = !stream.ended && !stream.waiting;
    run.spectatorComplete = stream.ended;
    run.spectatorHistory = stream.history;
    run.spectatorHistoryBytes = stream.bytes;
    if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
    run.spectatorGraceTimer = null;
    run.onSpectatorAvailabilityChange = () => roomDirectory.changed();
    for (const [id, target] of run.spectatorClients)
      if (!target.spectatorReplaying) {
        if (sendSpectatorPayload(target, payload, roomId, runId, id) && first)
          sendSpectatorPayload(target, stream.bootstrap(), roomId, runId, id);
      }
      else if (kind === 'checkpoint') {
        // Retain every intervening stage for a viewer still downloading its
        // first prefix. Jumping to the newest array would leave an input gap.
        const queue = target.spectatorQueuedStages ||= [];
        queue.push(stream.history);
        if (queue.length > 32 || queue.reduce((sum, rows) => sum + rows.reduce((n, row) => n + row.length, 0), 0) > 16 * 1024 * 1024)
          target.close(1013, 'spectator stage history too slow');
      }
    if (first || stream.ended || kind === 'segment-end' || kind === 'checkpoint') { broadcastLobby(room); roomDirectory.changed(); }
    if (kind === 'checkpoint' && run.spectatorAdmissionOpen && !run.ended &&
        room.lobby.phase !== 'lobby' && String(room.lobby.startSerial) === runId)
      for (const id of room.lobby.spectators.keys()) {
        const lobby = room.lobbyClients.get(id);
        if (!lobby || run.spectatorClients.has(id) || run.lobbyClientIds?.includes(id)) continue;
        const memberId = roomDirectory.memberIdFor(roomId, id);
        if (!memberId) continue;
        run.admittedSpectators.add(id);
        run.memberIds?.set(id, memberId);
        sendLobby(lobby, {type: 'spectator-start', serial: room.lobby.startSerial, room: lobbySnapshot(room)});
      }
  } catch (error) {
    console.log(`SPECTATOR STAGE STOP room=${roomId} run=${runId} ${error.message}`);
    stopSpectatorStream(run);
  }
  return true;
}

function maybeDeleteRoom(roomId, room) {
  for (const [runId, run] of room.runs) maybeDeleteRun(room, runId, run);
  if (
    room.clients.size === 0 &&
    room.lobbyClients.size === 0 &&
    room.lobbyDisconnectTimers.size === 0 &&
    rooms.get(roomId) === room
  ) {
    if (room.runs.size) return;
    lobbyBroadcaster.clear(room);
    listenTogether?.close(room);
    cancelProgramCheck(room);
    rooms.delete(roomId);
    const code = numericRoomCode(roomId);
    if (roomCodes.get(code) === roomId) roomCodes.delete(code);
    abuseGuard.releaseRoom(roomId);
  }
}

function removeClient(roomId, runId, player, socket) {
  const room = rooms.get(roomId);
  if (!room) return;
  const run = room.runs.get(runId);
  if (!run) return;
  if (run.clients.get(player) === socket) {
    run.clients.delete(player);
    if (!restartSeats(room, run)) finishRestartVote(room, run, 'cancelled');
    if (run.route === 'relay' && !run.ended) {
      // Retire this non-resumable gameplay stream while the Launcher keeps
      // ownership of the lobby. RTC closes unused relay sockets normally.
      run.ended = true;
      if (run.routeTimer) clearTimeout(run.routeTimer);
      if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
      run.routeTimer = run.spectatorGraceTimer = null;
      clearSpectatorHistory(run);
      const closePeer = peer => {
        if (peer.readyState === WebSocket.OPEN)
          peer.close(1001, `player ${player + 1} left the run`);
      };
      const playerSockets = [...run.clients.values(), ...run.signalClients.values()];
      const reports = run.competitionFinals;
      const latest = reports?.[player]?.last;
      // A report already on the wire from the other seat can finish this result.
      if (roomId.startsWith('th09mp-') && latest >= 0 &&
          reports[player].results.has(latest) && !reports[1 - player].results.has(latest))
        setTimeout(() => playerSockets.forEach(closePeer), 1000).unref();
      else playerSockets.forEach(closePeer);
      if (!run.spectatorTimeline || !run.spectatorComplete)
        for (const peer of run.spectatorClients.values()) closePeer(peer);
    }
  }
  maybeDeleteRun(room, runId, run);
  maybeDeleteRoom(roomId, room);
}

function sendSignal(socket, payload) {
  sendBounded(socket, JSON.stringify(payload));
}

function broadcastSignal(run, payload) {
  const message = JSON.stringify(payload);
  for (const socket of run.signalClients.values()) sendBounded(socket, message);
}

function broadcastRoute(run, payload) {
  const message = JSON.stringify(payload);
  const send = (player, socket) => {
    sendBounded(socket, message, { delayMs: player === routeSkewPlayer ? routeSkewMs : 0 });
  };
  for (const [player, socket] of run.signalClients) send(player, socket);
  for (const [player, socket] of run.clients) send(player, socket);
}

function chooseRoute(roomId, runId, room, run, route) {
  if (run.route) return;
  run.route = route;
  if (run.routeTimer) {
    clearTimeout(run.routeTimer);
    run.routeTimer = null;
  }
  if (String(room.lobby.startSerial) === String(runId) && room.lobby.phase === 'starting') {
    room.lobby.phase = 'running';
    if (roomId.startsWith('th19mp-') && run.lobbyClientIds?.length === 2) {
      // Lobby reports can arrive after the gameplay sockets have closed.
      room.th19StatsRun = {serial:room.lobby.startSerial,clientIds:[...run.lobbyClientIds],reports:[null,null]};
    }
    broadcastLobby(room);
  }
  const swarmPath = run.swarmDirectPlayer == null ? '' : ` desktopSwarm=${run.swarmDirectSelected ? 'selected' : 'not-selected'}`;
  console.log(`ROUTE room=${roomId} run=${runId} mode=${route}${swarmPath}`);
  // Signaling is preferred, but a browser/network can leave one signaling
  // WebSocket stuck in CONNECTING while both gameplay relay sockets are live.
  // Deliver the barrier on both channels so fallback never depends on the
  // unhealthy signaling path it is meant to recover from.
  broadcastRoute(run, { type: 'route', mode: route });
}

function failRoute(roomId, runId, run, reason) {
  if (run.route || run.ended) return;
  run.route = 'failed';
  run.ended = true;
  run.rtcStartup?.close();
  run.rtcStartup = null;
  run.nativeUdp?.close();
  if (run.routeTimer) clearTimeout(run.routeTimer);
  if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
  run.routeTimer = null;
  run.spectatorGraceTimer = null;
  clearSpectatorHistory(run);
  const swarm = run.swarmDirectPlayer != null
    ? (run.swarmGrantIssued ? 'desktop-with-turn-backup' : 'turn-backup')
    : run.swarm ? 'turn' : 'off';
  console.log(`ROUTE room=${roomId} run=${runId} mode=failed reason=${reason} ready=${run.rtcReady.size}/${run.playerCount} signaling=${run.signalClients.size}/${run.playerCount} swarm=${swarm}`);
  const message = JSON.stringify({type: 'route', mode: 'failed', reason});
  for (const socket of [...run.signalClients.values(), ...run.clients.values()]) {
    sendBounded(socket, message);
    if (socket.readyState === WebSocket.OPEN) socket.close(1013, reason);
  }
  for (const socket of run.spectatorClients.values()) {
    if (socket.readyState === WebSocket.OPEN) socket.close(1013, reason);
  }
}

function maybeStartRouteTimer(roomId, runId, room, run) {
  const allSignalsPresent = run.signalClients.size >= run.playerCount;
  const allRelaysPresent = run.clients.size >= run.playerCount;
  const waitingForSignaling = Boolean(run.lobbyClientIds && !allSignalsPresent);
  if (run.route || run.playerCount < 2 || (!allSignalsPresent && !allRelaysPresent && !waitingForSignaling)) return;
  if (run.routeTimer && run.routeTimerWaitingForSignaling === waitingForSignaling) return;
  clearTimeout(run.routeTimer);
  run.routeTimerWaitingForSignaling = waitingForSignaling;
  const timeout = waitingForSignaling ? Math.max(15000, rtcTimeoutMs) :
    run.swarmDirectPlayer != null ? Math.max(12000, rtcTimeoutMs) :
    run.nat4 ? Math.max(7500, rtcTimeoutMs) : rtcTimeoutMs;
  run.routeTimer = setTimeout(() => {
    run.routeTimer = null;
    // A seated player still loading the runtime has opened neither channel.
    // Once all gameplay sockets exist a missing signal must still fall back.
    if (waitingForSignaling && lobbyOwnsStart(room, runId, run) &&
        !run.returnedLobbyClients.size && !run.releasedPlayers?.size && !run.disconnectedPlayers?.size &&
        run.lobbyClientIds.some((id, player) => !run.clients.has(player) && !run.signalClients.has(player) &&
          run.memberIds.get(id) === roomDirectory.memberIdFor(roomId, id))) {
      maybeStartRouteTimer(roomId, runId, room, run);
      return;
    }
    run.rtcFailed = true;
    run.rtcFailureReason = waitingForSignaling ? 'A player did not join WebRTC signaling' : 'WebRTC connection timed out';
    maybeResolveRoute(roomId, runId, room, run);
  }, timeout);
}

function isNativeUdpRoom(roomId, run) {
  const product = roomId.split('-', 1)[0];
  return run.nativeUdpSeats === true && run.playerCount === 2 && isMultiplayerProductId(product) &&
    multiplayerPolicyForRoomId(roomId)?.nativeUdp === true;
}

function maybeResolveRoute(roomId, runId, room, run) {
  if (run.route || run.rtcStartup || isNativeUdpRoom(roomId, run) || run.playerCount < 2) return;
  if (run.rtcFailed) {
    if (run.initialIceRoute || !allowGameplayRelayFallback && !room.multiplayer?.allowRelayFallback) {
      failRoute(roomId, runId, run, run.rtcFailureReason ?? 'WebRTC connection unavailable');
      return;
    }
    // Relay release is a barrier too: do not let the first endpoint begin
    // frame-zero traffic until every expected relay socket and signaling
    // client is already present. Route delivery itself is asynchronous, so
    // clients also buffer relay packets during that tiny propagation window.
    if (run.clients.size === run.playerCount) chooseRoute(roomId, runId, room, run, 'relay');
    return;
  }
  if (run.signalClients.size === run.playerCount && run.rtcReady.size === run.playerCount) {
    chooseRoute(roomId, runId, room, run, 'rtc');
    return;
  }
  maybeStartRouteTimer(roomId, runId, room, run);
}

function startRtcRouteSelection(roomId, runId, room, run) {
  if (run.route || run.rtcStartup || run.initialIceRoute ||
      (!run.onDemandTurn && !run.swarm && !run.rtcReplacementAllowed) || run.signalClients.size !== 2 ||
      run.playerCount !== 2 || [...run.signalClients.values()].some(peer => !peer.rtcStartup)) return;
  if (!run.onDemandTurn && !iceServersFor(roomId, runId + '-startup', 0, false, undefined, []).length) return;
  clearTimeout(run.routeTimer);
  run.routeTimer = null;
  const timeout = run.swarmDirectPlayer != null ? Math.max(12000, rtcTimeoutMs)
    : Math.max(run.nat4 ? 7500 : 6000, rtcTimeoutMs);
  run.rtcStartup = createRtcStartup({
    timeout,
    primaryMayUseSwarm:run.swarm,
    openTurn() {
      for (const [player, peer] of run.signalClients)
        sendSignal(peer, {type:'rtc-standby', serial:1, phase:'measure', route:'turn', generation:0,
          iceServers:iceServersFor(roomId, runId + '-startup', player, false, undefined, [])});
    },
    select(serial) {
      const keepPrimary = serial === 1 &&
        [...run.signalClients.values()].every(peer => peer.rtcKeepPrimary);
      if (serial === 1) {
        run.startupPrimaryRetired = !keepPrimary;
        run.keepStartupPrimary = keepPrimary;
        if (!keepPrimary) {
          run.nat4?.close();
          run.nat4 = null;
        }
      }
      broadcastSignal(run, {type:'rtc-startup-select', serial, ...(keepPrimary && {keepPrimary})});
    },
    complete(serial) {
      run.rtcStartup = null;
      if (serial === 1) {
        run.swarm = false;
        run.turnMode = 'first-party';
        run.swarmDirectPlayer = undefined;
        run.surveyInitialSwarm = false;
      }
      console.log(`RTC STARTUP room=${roomId} run=${runId} choice=${serial ? 'first-party-turn' : 'primary'}`);
      chooseRoute(roomId, runId, room, run, 'rtc');
    },
    fail() {
      run.rtcStartup = null;
      run.rtcFailed = true;
      run.rtcFailureReason = 'Automatic WebRTC paths did not become ready';
      maybeResolveRoute(roomId, runId, room, run);
    },
  });
  run.startupSurveySerial = 1;
  broadcastSignal(run, {type:'rtc-startup'});
  run.rtcStartup.start();
}

function configureInitialIceChoice(run, choice) {
  run.initialIceRoute = choice;
  run.swarm = choice === 'swarm' && swarmAvailable;
  run.turnMode = choice === 'turn' ? 'first-party' : choice;
  const workers = swarmWorkers.current();
  if (run.swarm) run.swarmWorkers ??= Array(run.playerCount).fill(workers[0]?.id);
  if (!run.swarm) run.swarmDirectPlayer = undefined;
  if (swarmAvailable && workers.length) run.adaptiveSwarmWorkers ??= workers.map(node => node.id);
  run.surveyInitialSwarm = false;
}

function applyInitialIceChoice(run) {
  if (run.initialIceRoute || run.route || run.signalClients.size !== run.playerCount ||
      [...run.signalClients.values()].some(peer => !peer.hasInitialIceChoice || peer.peersAnnounced)) return;
  for (let seat = 0; seat < run.playerCount; seat++) {
    const choice = run.signalClients.get(seat).initialIceChoice;
    if (choice === 'auto') continue;
    configureInitialIceChoice(run, choice);
    break;
  }
}

function acceptTh09PlayerReport(room, run, runId, player, message) {
  const clientId = run.lobbyClientIds?.[player];
  if (message.winner !== undefined && message.characters !== undefined &&
      run.memberIds?.has(clientId) && !run.releasedPlayers?.has(player) &&
      acceptMatchStats(room, run, clientId, {...message, serial:Number(runId)}, roundRecorder(room, run)))
    broadcastLobby(room);
}

function recordRtcReplacementSupport(run, player, message) {
  if (!run.rtcReplacementAllowed || message.rtcReplace !== true || run.route) return;
  // Mesh replacement retires all three links at once. Only opt in
  // when every seat can wait through the loss of another link.
  if (run.playerCount === 3 && message.rtcWait !== true) return;
  run.rtcReplacementClients.add(player);
  if (message.rtcWait === true) run.rtcWaitClients.add(player);
  if (run.playerCount === 3 && message.rtcWaitReconnect === true)
    (run.rtcReconnectClients ??= new Set()).add(player);
}

function ownsWaitingMesh(room, runId, run) {
  return !run.ended && !run.disconnectedPlayers?.size && !run.releasedPlayers?.size &&
    !run.returnedLobbyClients.size && room.lobby.phase === 'running' &&
    String(room.lobby.startSerial) === runId && run.lobbyClientIds.every((id, player) =>
      room.lobby.seats[player]?.clientId === id && roomDirectory.memberIdFor(room.id, id) === run.memberIds.get(id) &&
      (room.lobbyClients.has(id) || room.lobbyDisconnectTimers.has(id) ||
       run.signalClients.has(player) || run.clients.has(player)));
}

function waitForRtcSignal(replacement) {
  // The original room seats hold the game while signaling is absent.
  clearTimeout(replacement.timer);
  replacement.waitingForSignal = replacement.retrying = true;
  replacement.started = false;
  replacement.ready.clear();
}

function failRtcReplacement(run, reason) {
  const replacement = run.rtcReplacement;
  if (!replacement) return;
  clearTimeout(replacement.timer);
  replacement.nat4?.close();
  run.rtcReplacement = null;
  run.ended = true;
  console.log(`RTC REPLACE FAILED generation=${run.rtcGeneration} reason=${reason}`);
  broadcastSignal(run, {type:'rtc-replace-failed', generation:run.rtcGeneration});
  for (const socket of run.signalClients.values()) socket.close(1013, 'RTC replacement failed');
}

// Retry the data path only with unanimous consent. A separate opt-in lets
// the original three seats wait for signaling while this generation is retired.
function retryRtcReplacement(roomId, runId, run, reason) {
  const replacement = run.rtcReplacement;
  if (!replacement || replacement.retrying) return;
  if (!replacement.wait || run.ended || run.disconnectedPlayers?.size || run.releasedPlayers?.size)
    return failRtcReplacement(run, reason);
  clearTimeout(replacement.timer);
  replacement.nat4?.close();
  replacement.nat4 = null;
  replacement.retrying = true;
  replacement.started = false;
  const delay = run.rtcRetryDelay = Math.min((run.rtcRetryDelay || 500) * 2, 8000);
  console.log(`RTC REPLACE RETRY generation=${run.rtcGeneration} reason=${reason} delay=${delay}`);
  replacement.timer = setTimeout(() => {
    if (run.rtcReplacement !== replacement) return;
    run.rtcReplacement = null;
    run.rtcReplacementRequested = true;
    maybeReplaceRtcTransport(roomId, runId, run);
  }, delay);
  replacement.timer.unref();
}

async function replaceRtcTransport(roomId, runId, run) {
  const generation = ++run.rtcGeneration;
  const wait = run.rtcWaitClients.size === run.playerCount;
  const notice = {type:'rtc-replacing', generation, ...(wait && {rtcWait:true}),
    ...(wait && run.rtcReconnectClients?.size === run.playerCount && {rtcWaitReconnect:true})};
  const replacement = {ready:new Set(), started:false, nat4:null, timer:null, wait, retrying:false, notice};
  run.rtcReplacement = replacement;
  replacement.timer = setTimeout(() => {
    if (run.rtcReplacement === replacement) retryRtcReplacement(roomId, runId, run, 'timeout');
  }, 15000);
  replacement.timer.unref();
  broadcastSignal(run, notice);
  let grant;
  if (run.swarmDirectPlayer != null) {
    run.swarmGrant = allocateDesktopSwarm(run);
    grant = await run.swarmGrant;
  }
  if (run.rtcReplacement !== replacement || replacement.retrying || run.ended) return;
  if (run.playerCount === 2) {
    const addresses = [0, 1].map(seat => run.signalClients.get(seat)?.relayAddress);
    replacement.nat4 = nat4ExchangeFor(run, addresses, (from, signal) => {
      if (run.rtcReplacement !== replacement || replacement.retrying) return;
      const target = run.signalClients.get(1 - from);
      if (target) sendSignal(target, {type:'signal', from, generation, ...signal});
    });
  }
  replacement.started = true;
  for (const [seat, socket] of run.signalClients) {
    const seatGrant = seat === run.swarmDirectPlayer ? grant : undefined;
    sendSignal(socket, {type:'rtc-replace', generation,
      ...(wait && {rtcWait:true, ...peerIceSettings(roomId, runId, run, seat, socket, seatGrant)}),
      ...(seatGrant && {swarmGrant:seatGrant})});
  }
}

function maybeReplaceRtcTransport(roomId, runId, run) {
  if (!run.rtcReplacementRequested || run.signalClients.size !== run.playerCount) return;
  run.rtcReplacementRequested = false;
  if (run.ended || run.rtcReplacement || run.disconnectedPlayers?.size || run.releasedPlayers?.size) return;
  if ([...run.signalClients.values()].some(socket => socket.readyState !== WebSocket.OPEN)) {
    run.rtcReplacementRequested = true;
    return;
  }
  run.swarmSurvey?.close();
  run.swarmSurvey = null;
  console.log(`RTC REPLACE room=${roomId} run=${runId} generation=${run.rtcGeneration + 1}`);
  const attempt = replaceRtcTransport(roomId, runId, run);
  const replacement = run.rtcReplacement;
  void attempt.catch(() => {
    if (run.rtcReplacement === replacement) failRtcReplacement(run, 'setup');
  });
}

function allocateDesktopSwarm(run) {
  return allocateSwarmPort(swarmControlUrl, swarmAccessToken, run.swarmWorkers[run.swarmDirectPlayer] ?? 0)
    .catch(() => undefined);
}

function handleSwarmSurvey(roomId, runId, run, player, socket, message) {
  if (run.route !== 'rtc' || run.ended || run.rtcReplacement || run.signalClients.size !== 2 ||
      run.signalClients.get(player) !== socket || run.rtcSurveyClients?.size !== 2 ||
      (message.generation ?? 0) !== run.rtcGeneration || !canSurveyRoutes(run))
    return;
  if (message.type === 'rtc-standby-signal') {
    if (!Number.isSafeInteger(message.serial) || !run.swarmSurvey?.acceptsSignal(message.serial)) return;
    const signal = normalizeRelaySignal(message);
    if (!signal || (signal.description && signal.description.type !== (player === 0 ? 'offer' : 'answer'))) return;
    sendSignal(run.signalClients.get(1 - player),
      {type:'rtc-standby-signal', serial:message.serial, generation:run.rtcGeneration, ...signal});
    return;
  }
  const unavailable = message.type === 'rtc-route-unavailable';
  if (unavailable && !run.onDemandTurn) return;
  const quality = unavailable ? {sent:1, received:0, p95:null} : readRouteProbeQuality(message.quality, Date.now());
  if (message.type === 'rtc-route-report') {
    if (quality || message.quality === null) run.swarmSurvey?.report(player, message.serial, quality);
    return;
  }
  if (!quality || typeof message.route !== 'string') return;
  run.swarmSurvey ??= createSwarmStandbyPlanner({
    workers:run.adaptiveSwarmWorkers ?? [],
    ordinaryTurn:iceServersFor(roomId, runId + '-standby', player, false, undefined, []).length > 0,
    initialSerial:run.startupSurveySerial,
    dispatch(update) {
      const worker = update.route?.startsWith('swarm-') ? Number(update.route.slice(6)) : undefined;
      const tag = runId + '-standby-' + update.serial;
      for (const [seat, peer] of run.signalClients) {
        const iceServers = update.route === 'direct' ? [{urls:stunUrls}] : update.route
          ? iceServersFor(roomId, tag, seat, worker != null, worker, []) : undefined;
        sendSignal(peer, {type:'rtc-standby', generation:run.rtcGeneration, ...update, ...(iceServers && {iceServers})});
      }
    },
  });
  if (run.swarmSurvey.consider(message.route, quality, run.surveyInitialSwarm))
    run.surveyInitialSwarm = false;
}

function canSurveyRoutes(run) {
  return run.adaptiveTurn || run.adaptiveSwarmWorkers?.length > 0;
}

// A manual choice belongs to one pair of current gameplay sockets. A failed
// attempt must never run the room-start failure handler or retire the match.
function nativeRouteSelection(run, sockets, current, state) {
  let attempt;
  let serial = 0;
  let nextRequest = 0;
  const available = () => current() && run.route === 'native-udp' &&
    !run.disconnectedPlayers?.size && !run.releasedPlayers?.size;
  const notify = payload => sockets.forEach(socket => sendSignal(socket, payload));
  function close() {
    if (!attempt) return;
    clearTimeout(attempt.timer);
    attempt.registration?.close();
    attempt = null;
  }
  function finish(commit) {
    const {id, worker} = attempt;
    close();
    if (!available()) return;
    if (commit) state.worker = worker;
    notify({type:commit ? 'udp-switch-commit' : 'udp-switch-abort', id});
  }
  function list() {
    const workers = swarmAccessToken ? swarmWorkers.current().map(node => node.id) : [];
    return {type:'udp-routes', workers, direct:!!nativeUdpRendezvous, worker:state.worker};
  }
  async function start(player, worker) {
    const id = ++serial;
    const roomKey = randomBytes(16).toString('base64url');
    const ticket = attempt = {id, worker, ready:new Set()};
    ticket.timer = setTimeout(() => finish(false), 9500);
    ticket.timer.unref();
    nextRequest = Date.now() + 3000;
    notify({type:'udp-switch-start', id, player, worker});
    const setup = {type:'udp-switch-prepare', id, roomKey, runNumber:state.runNumber};
    if (worker === null) {
      ticket.registration = nativeUdpRendezvous.start(mappings => {
        if (attempt !== ticket || !available()) return;
        sockets.forEach((socket, seat) =>
          sendSignal(socket, {type:'udp-switch-peer', id, endpoint:mappings[1-seat]}));
      });
      if (!ticket.registration) return finish(false);
      const {endpoint, tokens} = ticket.registration;
      sockets.forEach((socket, seat) =>
        sendSignal(socket, {...setup, rendezvous:endpoint, registration:tokens[seat]}));
      return;
    }
    const grants = await allocateNativePair(worker);
    if (attempt !== ticket || !available()) return;
    if (!grants) return finish(false);
    sockets.forEach((socket, seat) => sendSignal(socket, {...setup, ...grants[seat]}));
  }
  function receive(player, message) {
    if (!available()) return;
    if (message.type === 'udp-routes') {
      if (Date.now() < (sockets[player].nextRouteList ?? 0)) return;
      sockets[player].nextRouteList = Date.now() + 1000;
      sendSignal(sockets[player], list());
    } else if (message.type === 'udp-switch') {
      const {worker} = message;
      const routes = list();
      if (attempt || Date.now() < nextRequest || worker === state.worker ||
          !(worker === null ? routes.direct : routes.workers.includes(worker))) {
        sendSignal(sockets[player], {type:'udp-switch-rejected'});
        return;
      }
      void start(player, worker);
    } else if (attempt && message.id === attempt.id) {
      if (message.type === 'udp-switch-failed') finish(false);
      if (message.type === 'udp-switch-ready') {
        attempt.ready.add(player);
        if (attempt.ready.size === 2) {
          nextRequest = Date.now() + 5500;
          finish(true);
        }
      }
    }
  }
  return {close, receive, announce:() => notify(list())};
}

async function allocateNativePair(worker) {
  if (!swarmAccessToken) return;
  const grants = await Promise.all([0,1].map(() =>
    allocateSwarmPort(swarmControlUrl, swarmAccessToken, worker).catch(() => undefined)));
  if (!grants[0] || !grants[1] || grants[0].address === grants[1].address) return;
  return grants.map(({address,code}, seat) => ({address,code,peer:grants[1-seat].address}));
}

function startNativeUdp(roomId, runId, room, run) {
  clearTimeout(run.routeTimer);
  run.routeTimer = null;
  const sockets = [run.signalClients.get(0), run.signalClients.get(1)];
  const state = {
    phase: 'direct', worker:null, ready: new Set(), roomKey: randomBytes(16).toString('base64url'),
    runNumber: randomBytes(4).readUInt32LE() || 1,
    close() { clearTimeout(this.timer); this.registration?.close(); },
  };
  run.nativeUdp = state;
  const matchServices = roomId.startsWith('th09mp-')
    ? {th09MatchReport:!!run.memberIds, th09ReplayUpload:!!run.memberIds && !!competitionRounds}
    : {};
  const current = () => !run.ended && rooms.get(roomId) === room && room.runs.get(runId) === run &&
    sockets.every((socket, seat) => run.signalClients.get(seat) === socket && socket.readyState === WebSocket.OPEN);
  if (sockets.every(socket => socket.udpSwitch)) state.selection = nativeRouteSelection(run, sockets, current, state);
  state.fallback = async () => {
    if (state.phase !== 'direct' || run.route || !current()) return;
    state.close();
    state.phase = 'allocating';
    state.ready.clear();
    const workers = await swarmWorkers.refresh().catch(() => []);
    if (!current()) return;
    const worker = run.swarmWorkers?.[0] ?? workers[0]?.id ?? 0;
    const grants = await allocateNativePair(worker);
    if (!current()) return;
    if (!grants) {
      failRoute(roomId, runId, run, 'Native Swarm UDP allocations unavailable');
      return;
    }
    state.phase = 'swarm';
    state.worker = worker;
    for (const [seat, socket] of sockets.entries()) {
      sendSignal(socket, {type:'native-udp-swarm', ...grants[seat],
        roomKey:state.roomKey, runNumber:state.runNumber, ...matchServices});
    }
    state.timer = setTimeout(() => failRoute(roomId, runId, run, 'Native Swarm UDP connection timed out'), 14000);
    state.timer.unref();
  };
  state.registration = nativeUdpRendezvous?.start(mappings => {
    if (!current() || state.phase !== 'direct') return;
    sockets.forEach((socket, seat) => sendSignal(socket, {type:'native-udp-peer', endpoint:mappings[1-seat]}));
  });
  if (!state.registration) {
    void state.fallback();
    return;
  }
  sockets.forEach((socket, seat) => sendSignal(socket, {type:'native-udp-start',
    rendezvous:state.registration.endpoint, registration:state.registration.tokens[seat],
    roomKey:state.roomKey, runNumber:state.runNumber, ...matchServices}));
  state.timer = setTimeout(() => void state.fallback(), 5500);
  state.timer.unref();
}

function peerIceSettings(roomId, runId, run, seat, target, grant) {
  const relayOnly = run.initialIceRoute === 'swarm' || run.initialIceRoute === 'turn';
  const observeStun = !relayOnly && run.playerCount === 2 && run.rtcReplacementAllowed &&
    nat4Observers.length > 0 && !nat4PortSteps.has(target.relayAddress);
  const stun = relayOnly ? [] : observeStun ? nat4Observers : stunUrls;
  const unavailableSwarm = run.initialIceRoute === 'swarm' && !swarmAvailable;
  const directPrimary = run.onDemandTurn && !run.turnMode;
  const iceServers = grant || directPrimary || run.initialIceRoute === 'direct' || unavailableSwarm
    ? (stun.length ? [{urls:stun}] : [])
    : iceServersFor(roomId, runId, seat, run.swarm, run.swarmWorkers?.[seat], stun);
  return {
    iceServers,
    ...(directPrimary ? {turnMode:'direct'} : run.turnMode ? {turnMode:run.turnMode} : {}),
    ...(run.onDemandTurn ? {onDemandTurn:true} : {}),
    ...(relayOnly ? {initialIceRelayOnly:true} : {}),
    ...(run.initialIceRoute || run.swarm ? {fallbackIceServers:iceServersFor(roomId, runId + '-backup', seat)} : {}),
    ...(observeStun ? {nat4Observers} : {}),
  };
}

async function handleSignalConnection(socket, roomId, runId, player, playerCount) {
  const room = getRoom(roomId, socket);
  if (!room) return;
  const run = getRun(room, runId);
  if (run.ended) {
    socket.close(1008, 'run already ended');
    return;
  }
  if (run.releasedPlayers?.has(player)) {
    socket.close(4008, 'membership released');
    return;
  }
  if (run.playerCount && run.playerCount !== playerCount) {
    socket.close(1008, 'player count mismatch');
    return;
  }
  if (run.nativeUdp) {
    socket.close(1008, 'native UDP run already paired');
    return;
  }
  run.playerCount = playerCount;
  const previous = run.signalClients.get(player);
  if (previous && previous !== socket && previous.readyState === WebSocket.OPEN) {
    if (run.rtcReplacement?.notice.rtcWaitReconnect) waitForRtcSignal(run.rtcReplacement);
    previous.close(1000, 'signaling reconnected');
  }
  run.signalClients.set(player, socket);
  const eligibleNativeRoom = isNativeUdpRoom(roomId, run);
  if (!eligibleNativeRoom && run.lobbyClientIds) applyInitialIceChoice(run);
  if (!eligibleNativeRoom && run.lobbyClientIds && !run.route && !run.initialIceRoute &&
      run.adaptiveTurn && run.signalClients.size === 2 &&
      [...run.signalClients.values()].every(peer => peer.onDemandTurn && !peer.peersAnnounced)) {
    run.onDemandTurn = true;
    run.turnMode = undefined;
    run.swarm = false;
    run.swarmDirectPlayer = undefined;
    run.surveyInitialSwarm = false;
  }
  clearTimeout(run.signalReconnectTimer);
  run.signalReconnectTimer = null;
  function forwardSignal(from, signal) {
    const target = run.signalClients.get(1 - from);
    if (target) sendSignal(target, {type: 'signal', from, ...signal});
  }
  const nat4Allowed = !run.initialIceRoute || run.initialIceRoute === 'direct';
  if (!eligibleNativeRoom && nat4Allowed && !run.nat4 && !run.route && playerCount === 2 && run.signalClients.size === 2) {
    const addresses = [0, 1].map(seat => run.signalClients.get(seat).relayAddress);
    run.nat4 = nat4ExchangeFor(run, addresses, forwardSignal);
    if (run.nat4) {
      if (run.routeTimer) {
        clearTimeout(run.routeTimer);
        run.routeTimer = null;
      }
    }
  }
  const waitForOtherChoice = run.lobbyClientIds && !run.initialIceRoute && !run.route &&
      run.signalClients.size < playerCount &&
      [...run.signalClients.values()].every(peer => (peer.hasInitialIceChoice || peer.onDemandTurn) && !peer.peersAnnounced);
  const acceptSignal = createRelayMessageGate({
    maxBytes: RELAY_LIMITS.controlBytes,
    messagesPerSecond: 120,
    bytesPerSecond: 256 * 1024,
  });
  socket.on('message', (data, isBinary) => {
    if (!acceptRelayMessage(socket, data, acceptSignal)) return;
    if (isBinary) {
      socket.close(1003, 'signaling expects text');
      return;
    }
    let message;
    try {
      message = JSON.parse(String(data));
    } catch {
      sendSignal(socket, { type: 'error', error: 'invalid signaling message' });
      return;
    }
    if (!validRelayControlMessage(message)) {
      socket.close(1008, 'invalid signaling message');
      return;
    }
    if (run.rtcStartup && run.signalClients.get(player) === socket) {
      if (message.type === 'rtc-startup-quality') {
        const quality = readRouteProbeQuality(message.quality, Date.now());
        if (message.quality === null || quality)
          run.rtcStartup.report(player, message.serial, quality && {...quality, direct: message.serial === 0 && message.direct === true});
        return;
      }
      if (message.type === 'rtc-startup-selected') {
        recordRtcReplacementSupport(run, player, message);
        if (message.rtcRouteSurvey === true && canSurveyRoutes(run)) {
          run.rtcSurveyClients ??= new Set();
          run.rtcSurveyClients.add(player);
        }
        run.rtcStartup.acknowledge(player, message.serial);
        if (run.route === 'rtc' && run.rtcReplacementClients.size === run.playerCount)
          broadcastSignal(run, {type:'rtc-replace-capable'});
        return;
      }
      if (message.type === 'rtc-standby-signal') {
        const signal = message.serial === 1 && run.rtcStartup.acceptsTurnSignal() && normalizeRelaySignal(message);
        if (signal && (!signal.description || signal.description.type === (player === 0 ? 'offer' : 'answer')))
          sendSignal(run.signalClients.get(1 - player), {type:'rtc-standby-signal', serial:1, generation:0, ...signal});
        return;
      }
    }
    if (roomId.startsWith('th09mp-') && message.type === 'th09-match') {
      if (run.signalClients.get(player) === socket) acceptTh09PlayerReport(room, run, runId, player, message);
      return;
    }
    if (message.type === 'restart-request') {
      if (run.signalClients.get(player) === socket)
        handleRestartVote(room, run.lobbyClientIds?.[player], player, {type: 'restart-request', serial: Number(runId)});
      return;
    }
    if (competitionForProduct(roomId) && (message.type === 'th09-replay-saved'||message.type==='competition-replay-saved')) {
      if (run.signalClients.get(player) === socket) announceReplay(room, run, message);
      return;
    }
    if (message.type === 'spectator-stop') {
      if (player === 0 && run.signalClients.get(player) === socket &&
          (!run.spectatorSession || message.generation === run.spectatorSession.generation)) {
        stopHostSpectatorStream(roomId, runId, run, 'host-signal');
      }
      return;
    }
    // Closing a native client can echo peer-disconnected on this socket.
    if (run.abandonedBy !== undefined) return;
    if (run.nativeUdp && run.signalClients.get(player) === socket) {
      const state = run.nativeUdp;
      if (!run.route && message.type === 'native-udp-ready' && (state.phase === 'direct' || state.phase === 'swarm') &&
          message.path === state.phase) {
        state.ready.add(player);
        if (state.ready.size === playerCount) {
          state.close();
          chooseRoute(roomId, runId, room, run, 'native-udp');
          state.selection?.announce();
        }
      } else if (!run.route && message.type === 'native-udp-failed') {
        if (state.phase === 'direct') void state.fallback();
        else if (state.phase === 'swarm') failRoute(roomId, runId, run, 'A player could not connect through Swarm UDP');
      } else if (run.route === 'native-udp' && message.type === 'peer-disconnected') {
        state.selection?.close();
        run.disconnectedPlayers ??= new Set();
        if (!run.disconnectedPlayers.has(player)) {
          run.disconnectedPlayers.add(player);
          finishRestartVote(room, run, 'cancelled');
          broadcastSignal(run, {type:'peer-disconnected', from:player});
          publishExpiredLobbySeats(room);
        }
      } else state.selection?.receive(player, message);
      return;
    }
    if (eligibleNativeRoom) return;
    if (message.type === 'signal') {
      const to = Number(message.to);
      if (!Number.isInteger(to) || to < 0 || to >= playerCount || to === player) return;
      const target = run.signalClients.get(to);
      if (!target || run.signalClients.get(player) !== socket) return;
      let signal = normalizeRelaySignal(message);
      if (!signal) {
        socket.close(1008, 'invalid signaling payload');
        return;
      }
      if (run.initialIceRoute && !run.route) {
        signal = restrictInitialIce(signal, run.initialIceRoute);
        if (!signal.description && !signal.candidate) return;
      }
      const observation = {...signal, observer: message.observer};
      if (message.observer != null && (!signal.candidate || signal.description || !nat4Observers.includes(message.observer)))
        return;
      if (run.rtcGeneration) {
        if (run.ended || run.rtcReplacement?.retrying || message.generation !== run.rtcGeneration) return;
        const exchange = run.rtcReplacement?.nat4;
        if (exchange) exchange.send(player, observation);
        else if (message.observer == null) sendSignal(target, {type:'signal', from:player, generation:run.rtcGeneration, ...signal});
      } else if (message.generation != null || run.startupPrimaryRetired) return;
      else if (run.nat4 && (!run.route || run.keepStartupPrimary)) run.nat4.send(player, observation);
      else if (message.observer == null) sendSignal(target, {
        type: 'signal',
        from: player,
        ...signal,
      });
      return;
    }
    if (['rtc-route-slow','rtc-route-unavailable','rtc-route-report','rtc-standby-signal'].includes(message.type)) {
      handleSwarmSurvey(roomId, runId, run, player, socket, message);
      return;
    }
    if (message.type === 'rtc-ready') {
      if (run.signalClients.get(player) !== socket) return;
      if (run.rtcGeneration) {
        const replacement = run.rtcReplacement;
        if (!replacement || message.generation !== run.rtcGeneration || !replacement.started) return;
        replacement.ready.add(player);
        if (replacement.ready.size === playerCount) {
          clearTimeout(replacement.timer);
          replacement.nat4?.close();
          run.rtcReplacement = null;
          run.rtcRetryDelay = 0;
          broadcastSignal(run, {type:'rtc-replaced', generation:run.rtcGeneration});
        }
        return;
      }
      recordRtcReplacementSupport(run, player, message);
      if (message.rtcRouteSurvey === true && canSurveyRoutes(run)) {
        run.rtcSurveyClients ??= new Set();
        run.rtcSurveyClients.add(player);
      }
      if (run.rtcReplacementClients.size === run.playerCount && !run.route)
        broadcastSignal(run, {type:'rtc-replace-capable'});
      if (player === run.swarmDirectPlayer) run.swarmDirectSelected = message.swarmDirect === true;
      run.rtcReady.add(player);
      maybeResolveRoute(roomId, runId, room, run);
      return;
    }
    if (message.type === 'rtc-replace-request' && run.route === 'rtc' && run.signalClients.get(player) === socket &&
        !run.ended && run.rtcReplacementClients.size === run.playerCount && !run.rtcReplacement &&
        message.generation === run.rtcGeneration && !run.disconnectedPlayers?.size && !run.releasedPlayers?.size) {
      run.rtcReplacementRequested = true;
      maybeReplaceRtcTransport(roomId, runId, run);
      return;
    }
    if (message.type === 'rtc-replace-failed' && run.signalClients.get(player) === socket &&
        message.generation === run.rtcGeneration) {
      retryRtcReplacement(roomId, runId, run, `player-${player}`);
      return;
    }
    if (message.type === 'ice-restart-request' && run.route === 'rtc') {
      const to = Number(message.to);
      if (!Number.isInteger(to) || to < 0 || to >= playerCount || to === player) return;
      const target = run.signalClients.get(to);
      if (target) sendSignal(target, { type: 'ice-restart-request', from: player });
      return;
    }
    if (
      message.type === 'peer-disconnected' &&
      run.route === 'rtc' &&
      run.signalClients.get(player) === socket
    ) {
      run.disconnectedPlayers ??= new Set();
      if (!run.disconnectedPlayers.has(player)) {
        run.disconnectedPlayers.add(player);
        finishRestartVote(room, run, 'cancelled');
        broadcastSignal(run, { type: 'peer-disconnected', from: player });
        publishExpiredLobbySeats(room);
      }
      return;
    }
    if (message.type === 'rtc-failed') {
      if (run.signalClients.get(player) !== socket) return;
      if (run.rtcStartup) {
        run.rtcStartup.report(player, 0, null);
        return;
      }
      run.rtcFailed = true;
      run.rtcFailureReason = 'A player reported a WebRTC connection failure';
      maybeResolveRoute(roomId, runId, room, run);
      return;
    }
  });

  socket.on('close', code => {
    if (run.signalClients.get(player) === socket) {
      const replacement = run.rtcReplacement;
      if (code === 1006 && replacement?.notice.rtcWaitReconnect) waitForRtcSignal(replacement);
      else if (replacement) failRtcReplacement(run, 'signaling closed');
      run.nat4?.close();
      run.nativeUdp?.selection?.close();
      run.signalClients.delete(player);
      run.swarmSurvey?.close();
      run.swarmSurvey = null;
      run.rtcReady.delete(player);
      if (code === 1006 && !replacement && run.route === 'rtc' && run.rtcReplacementClients.size === run.playerCount &&
          !run.ended && !run.signalClients.size && !run.releasedPlayers?.size && !run.disconnectedPlayers?.size) {
        run.signalReconnectTimer = setTimeout(() => {
          run.signalReconnectTimer = null;
          maybeDeleteRun(room, runId, run);
          maybeDeleteRoom(roomId, room);
        }, lobbyReconnectGraceMs);
        run.signalReconnectTimer.unref();
      }
      if (!run.route && eligibleNativeRoom) {
        failRoute(roomId, runId, run, 'A player left native UDP signaling');
      } else if (!run.route) {
        run.rtcStartup?.close();
        run.rtcStartup = null;
        run.rtcFailed = true;
        run.rtcFailureReason = 'A player left WebRTC signaling';
        maybeResolveRoute(roomId, runId, room, run);
      }
    }
    console.log(`SIGNAL LEAVE room=${roomId} run=${runId} player=${player}`);
    maybeDeleteRun(room, runId, run);
    maybeDeleteRoom(roomId, room);
  });
  // Install signaling teardown before a legacy Swarm grant can delay admission.
  if (run.rtcReplacement?.waitingForSignal) {
    if (!ownsWaitingMesh(room, runId, run)) return failRtcReplacement(run, 'room membership ended');
    // Catch up a seat which missed the generation change. Never issue a
    // stale peer list or reuse its partial ready barrier.
    socket.peersAnnounced = true;
    sendSignal(socket, run.rtcReplacement.notice);
    if (run.signalClients.size === playerCount &&
        [...run.signalClients.values()].every(peer => peer.readyState === WebSocket.OPEN)) {
      run.rtcReplacement = null;
      run.rtcReplacementRequested = true;
      maybeReplaceRtcTransport(roomId, runId, run);
    }
    return;
  }
  if (eligibleNativeRoom) {
    if (run.signalClients.size === playerCount && !run.nativeUdp && !run.route) {
      if ([...run.signalClients.values()].every(peer => peer.nativeUdp))
        startNativeUdp(roomId, runId, room, run);
      else
        failRoute(roomId, runId, run, 'Both native players must support the native UDP transport');
    }
  } else if (!waitForOtherChoice) {
    const grantPlayer = run.swarmDirectPlayer;
    const grantPeer = run.signalClients.get(grantPlayer);
    if (grantPeer && !grantPeer.peersAnnounced && run.swarm) {
      const grant = await (run.swarmGrant ??= allocateDesktopSwarm(run));
      if (socket.readyState !== WebSocket.OPEN || rooms.get(roomId) !== room || room.runs.get(runId) !== run ||
          run.ended || run.releasedPlayers?.has(player) || run.signalClients.get(player) !== socket) return;
      if (run.swarm && grantPlayer === run.swarmDirectPlayer && run.signalClients.get(grantPlayer) === grantPeer) {
        grantPeer.initialSwarmGrant = grant;
        run.swarmGrantIssued = Boolean(grant);
      }
    }
    const announced = [];
    for (const [seat, target] of run.signalClients) {
      if (target.peersAnnounced) {
        if (seat !== player) announced.push(target);
        continue;
      }
      const grant = run.swarm ? target.initialSwarmGrant : undefined;
      target.peersAnnounced = true;
      sendSignal(target, {
        type: 'peers',
        peers: [...run.signalClients.keys()].filter(peer => peer !== seat),
        route: run.route,
        ...peerIceSettings(roomId, runId, run, seat, target, grant),
        ...(canSurveyRoutes(run) ? {adaptiveSwarm:true, initialSwarmWorker:run.swarmWorkers?.[seat],
          ...(run.surveyInitialSwarm && {surveyInitialSwarm:true})} : {}),
        ...(grant ? {swarmGrant:grant} : {}),
        ...(run.rtcReplacementClients.size === run.playerCount ? {rtcReplace:true} : {}),
        ...(roomId.startsWith('th09mp-') && run.memberIds ? {th09MatchReport:true, th09ReplayUpload:!!competitionRounds} : {}),
      });
    }
    for (const target of announced) sendSignal(target, {type:'peer-join', player});
  }
  console.log(
    `SIGNAL JOIN room=${roomId} run=${runId} player=${player} peers=${run.signalClients.size}`,
  );
  if (!eligibleNativeRoom) {
    startRtcRouteSelection(roomId, runId, room, run);
    maybeResolveRoute(roomId, runId, room, run);
    maybeReplaceRtcTransport(roomId, runId, run);
  }
}

function prefersSwarm(seat, index) {
  return seat?.swarmOverride ?? (seat?.preferSwarm === true || index === 0 && seat?.nativeRuntime === true);
}

function publicRoomProfile(room, clientId) {
  return room.lobbyClients.get(clientId)?.accountIdentity?.profile;
}

function startupRoutes() {
  const turn = readTurnConfig();
  const ordinaryTurn = [turn, ...(turn.backups ?? [])].some(node =>
    node.urls.length && (node.sharedSecret || turnUsername && turnCredential));
  return ['auto', 'direct', ...(ordinaryTurn ? ['turn'] : []), ...(swarmAvailable ? ['swarm'] : [])];
}

function swarmProbeWorkers(room) {
  return room.lobby.playerCount === 2 && swarmAvailable ? swarmWorkers.current().slice(0, 24) : [];
}

// A site's current publication may change after both players clicked Ready.
// Keep the run unallocated until each capable player can still open the
// agreed program. A check belongs to one set of seats and connections.
function cancelProgramCheck(room) {
  if (!room.programCheck) return;
  clearTimeout(room.programCheck.timer);
  delete room.programCheck;
}

function checkLobbyProgram(room, seats, runtimeGeneration, start) {
  if (room.programCheck) return;
  const pending = new Set(seats.filter(seat => seat.programCheck).map(seat => seat.clientId));
  if (!runtimeGeneration || !pending.size) return start();
  const sockets = seats.map(seat => room.lobbyClients.get(seat.clientId));
  const {settingsVersion, startSerial} = room.lobby;
  const id = randomUUID();
  const current = () => rooms.get(room.id) === room && room.lobby.phase === 'lobby' &&
    room.lobby.settingsVersion === settingsVersion && room.lobby.startSerial === startSerial &&
    room.lobby.playerCount === seats.length && seats.every((seat, i) =>
      room.lobby.seats[i] === seat && seat.ready && seat.readyVersion === settingsVersion &&
      seat.runtimeGeneration === runtimeGeneration && (!seat.resource || seat.resource.status === 'ready') &&
      room.lobbyClients.get(seat.clientId) === sockets[i] && sockets[i].readyState === WebSocket.OPEN);
  function finish(ok) {
    if (room.programCheck?.id !== id) return;
    cancelProgramCheck(room);
    if (!current()) return;
    if (ok) return start();
    invalidateLobbyReady(room);
    broadcastLobby(room);
    for (const socket of sockets) sendLobby(socket, {type:'error', code:'runtime-version',
      error:'无法核实本局已确认的游戏运行包，请重新准备。'});
  }
  const timer = setTimeout(() => finish(false), 60000);
  timer.unref();
  room.programCheck = {
    timer, id, current,
    respond(clientId, message) {
      if (message.id !== id || !pending.delete(clientId)) return;
      if (message.ok !== true || !pending.size) finish(message.ok === true);
    },
  };
  for (const clientId of pending) sendLobby(room.lobbyClients.get(clientId), {
    type:'verify-program', id, roomInstance:room.roomInstance,
    settingsVersion, serial:startSerial + 1, runtimeGeneration,
  });
}

function startLobbyRun(room, activeSeats, runtimeGeneration, restartFrom) {
  const roomId = room.id;
  room.lobby.phase = 'starting';
  room.lobby.startedAt = Date.now();
  room.lobby.startSerial++;
  delete room.abandonment;
  const run = getRun(room, String(room.lobby.startSerial));
  run.initialInputDelay = room.lobby.inputDelay;
  run.restartFrom = restartFrom;
  run.lobbyClientIds = activeSeats.map((entry) => entry.clientId);
  const seatedClients = new Set(activeSeats.map((entry) => entry.clientId));
  run.playerCount = room.lobby.playerCount;
  run.nativeUdpSeats = activeSeats.length === 2 && activeSeats.every(seat => seat.nativeRuntime);
  const nativeUdp = isNativeUdpRoom(roomId, run);
  run.rtcReplacementAllowed = !nativeUdp && (
    (activeSeats.length === 2 && activeSeats.some(seat => seat.nativeRuntime)) ||
    (activeSeats.length === 3 && activeSeats.every(seat => seat.nativeRuntime)));
  run.adaptiveTurn = !nativeUdp && run.playerCount === 2 && iceServersFor(roomId, String(room.lobby.startSerial), 0, false, undefined, []).length > 0;
  run.runtimeGeneration = runtimeGeneration;
  const routes = startupRoutes();
  const fixedRoute = activeSeats.map(entry => entry.startupRoute).find(route => route !== 'auto' && routes.includes(route));
  run.swarm = swarmAvailable && activeSeats.some(prefersSwarm);
  const available = run.swarm ? swarmProbeWorkers(room) : [];
  let preferredPath, estimatedWorker;
  if (available.length && activeSeats.length === 2 && !activeSeats.some(seat => seat.swarmWorkerManual)) {
    const left = room.lobbyClients.get(activeSeats[0].clientId);
    const right = room.lobbyClients.get(activeSeats[1].clientId);
    const reports = (socket, peer) => new Map([...socket?.routeProbes ?? []].filter(([, report]) => report.peer === peer));
    const leftReports = reports(left,right), rightReports = reports(right,left);
    const now = Date.now();
    const ranked = rankSwarmCandidates(available, leftReports, rightReports, now, [left?.swarmPings, right?.swarmPings]);
    run.adaptiveSwarmWorkers = ranked.map(candidate => candidate.worker);
    const ordinaryTurnAvailable = iceServersFor(roomId, String(room.lobby.startSerial), 0, false, undefined, []).length > 0;
    preferredPath = selectSwarmRoute(ranked, ordinaryTurnAvailable);
    run.surveyInitialSwarm = preferredPath == null;
    if (ranked[0]?.measuredEndpoints) estimatedWorker = ranked[0].worker;
    if (preferredPath?.mode === 'turn') run.swarm = false;
  }
  run.turnMode = run.swarm ? 'swarm' : preferredPath?.mode === 'turn' ? 'first-party' : undefined;
  if (run.swarm) {
    const workerFor = (entry, seat) => prefersSwarm(entry, seat) && available.some(node => node.id === entry.swarmWorker)
      ? entry.swarmWorker : undefined;
    const preferred = activeSeats.map(workerFor);
    const defaultWorker = preferredPath?.worker ?? estimatedWorker ?? preferred.find(worker => worker != null) ?? available[0]?.id;
    run.swarmWorkers = run.adaptiveSwarmWorkers?.length ? activeSeats.map(() => defaultWorker)
      : preferred.map(worker => worker ?? defaultWorker);
    if (!nativeUdp && (!fixedRoute || fixedRoute === 'swarm') && swarmAccessToken && activeSeats.length === 2) {
      const native = activeSeats.findIndex(seat => seat.nativeRuntime && seat.swarmDirect);
      if (native !== -1) {
        run.swarmDirectPlayer = native;
        run.swarmGrant = allocateDesktopSwarm(run);
      }
    }
  }
  if (!nativeUdp && fixedRoute) configureInitialIceChoice(run, fixedRoute);
  run.admittedSpectators = new Set(
    [...room.lobby.spectators.keys()].filter(
      (id) => room.lobbyClients.has(id) && !seatedClients.has(id),
    ),
  );
  // Bind this run to the admitted members, not reusable public client IDs.
  run.memberIds = new Map(
    [...seatedClients, ...run.admittedSpectators].map((id) => [
      id,
      roomDirectory.memberIdFor(roomId, id),
    ]),
  );
  if (competitionForProduct(roomId)) {
    run.competitionRated = !room.lobby.unrated;
    const players = run.lobbyClientIds.map((id) => room.lobbyClients.get(id)?.accountIdentity?.userId ?? null);
    bindDuel(room, run, players);
  }
  clearSpectatorHistory(run);
  startSpectatorGrace(roomId, room, String(room.lobby.startSerial), run);
  const snapshot = lobbySnapshot(room);
  snapshot.spectatorCount = run.admittedSpectators.size;
  broadcastLobby(room, { type: 'start', serial: room.lobby.startSerial, room: snapshot });
}

function handleRunAbandon(room, socket, clientId, memberId, seat, message) {
  const {id, roomInstance, serial} = message;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      roomInstance !== room.roomInstance || serial !== room.lobby.startSerial ||
      seat < 0 || (message.seat !== undefined && message.seat !== seat) ||
      roomDirectory.memberIdFor(room.id, clientId) !== memberId) return;
  const run = room.runs.get(String(serial));
  const roster = room.abandonment ?? run;
  if (roster?.lobbyClientIds?.[seat] !== clientId || roster.memberIds?.get(clientId) !== memberId ||
      run?.releasedPlayers?.has(seat)) return;
  const confirm = seat => sendLobby(socket, {type:'run-abandon-result', id, roomInstance, serial, ok:true, seat});
  if (room.abandonment) return confirm(room.abandonment.abandonedBy);
  if (room.lobby.phase !== 'running' || !run || run.ended || run.returnedLobbyClients.has(clientId)) return;

  // Keep just the receipt and original identities until the next start.
  // The last transport can disappear before a lost receipt is retried.
  const {lobbyClientIds, runtimeGeneration} = run;
  const memberIds = new Map(lobbyClientIds.map(id => [id, run.memberIds.get(id)]));
  room.abandonment = {abandonedBy:seat, lobbyClientIds, memberIds, runtimeGeneration};
  run.abandonedBy = seat;
  run.ended = true;
  confirm(seat);
  finishRestartVote(room, run, 'cancelled');
  clearTimeout(run.rtcReplacement?.timer);
  run.rtcReplacement?.nat4?.close();
  run.rtcReplacement = null;
  run.nativeUdp?.selection?.close();
  for (const [peer, signal] of run.signalClients)
    if (peer !== seat) sendSignal(signal, {type:'peer-disconnected', from:seat});
  if (run.route === 'relay')
    for (const [peer, game] of run.clients)
      if (peer !== seat) game.close(1001, 'run abandoned');
  if (!run.spectatorComplete) stopHostSpectatorStream(room.id, String(serial), run, 'run-abandon');
  broadcastLobby(room);
}

const restartVoteMs = 20_000;
const restartCountdownMs = 3_000;
const restartResultMs = 5_000;

function restartSeats(room, run) {
  if (!room.multiplayer || room.lobby.phase !== 'running' || !run || run.ended ||
      run.returnedLobbyClients.size || run.releasedPlayers?.size || run.disconnectedPlayers?.size) return null;
  const seats = room.lobby.seats.slice(0, room.lobby.playerCount);
  if (seats.length !== run.lobbyClientIds?.length || seats.some((seat, player) =>
    !seat || seat.clientId !== run.lobbyClientIds[player] ||
    room.lobbyClients.get(seat.clientId)?.readyState !== WebSocket.OPEN ||
    run.memberIds.get(seat.clientId) !== roomDirectory.memberIdFor(room.id, seat.clientId) ||
    (run.clients.get(player)?.readyState !== WebSocket.OPEN &&
     run.signalClients.get(player)?.readyState !== WebSocket.OPEN))) return null;
  return seats;
}

function finishRestartVote(room, run, status) {
  const vote = run?.restartVote;
  if (!vote || !['voting', 'countdown'].includes(vote.status)) return;
  clearTimeout(vote.timer);
  vote.status = status;
  vote.deadline = Date.now() + restartResultMs;
  vote.timer = setTimeout(() => {
    if (run.restartVote !== vote) return;
    delete run.restartVote;
    if (room.runs.get(String(room.lobby.startSerial)) === run) broadcastLobby(room);
  }, restartResultMs).unref();
  broadcastLobby(room);
}

function handleRestartVote(room, clientId, seat, message) {
  if (!clientId) return;
  const serial = room.lobby.startSerial;
  if (message.serial !== serial) return;
  const run = room.runs.get(String(serial));
  const seats = restartSeats(room, run);
  if (seats?.[seat]?.clientId !== clientId) return;

  if (message.type === 'restart-request') {
    const previous = run.restartVote;
    if (previous?.status === 'voting' || previous?.status === 'countdown') return;
    if (previous) clearTimeout(previous.timer);
    const vote = {
      id: randomUUID(),
      status: 'voting',
      deadline: Date.now() + restartVoteMs,
      accepted: [],
      timer: setTimeout(() => finishRestartVote(room, run, 'expired'), restartVoteMs).unref(),
    };
    run.restartVote = vote;
    broadcastLobby(room);
    return;
  }

  const vote = run.restartVote;
  if (!vote || vote.id !== message.id || vote.status !== 'voting' ||
      typeof message.accept !== 'boolean' || vote.accepted.includes(seat)) return;
  if (Date.now() >= vote.deadline) {
    finishRestartVote(room, run, 'expired');
    return;
  }
  if (!message.accept) {
    finishRestartVote(room, run, 'rejected');
    return;
  }
  vote.accepted.push(seat);
  if (vote.accepted.length === seats.length) {
    clearTimeout(vote.timer);
    vote.status = 'countdown';
    vote.deadline = Date.now() + restartCountdownMs;
    vote.timer = setTimeout(() => {
      if (room.lobby.startSerial !== serial || run.restartVote !== vote || vote.status !== 'countdown') return;
      const activeSeats = restartSeats(room, run);
      if (!activeSeats) {
        finishRestartVote(room, run, 'cancelled');
        return;
      }
      delete run.restartVote;
      // Players and spectators release the previous run as they switch to the
      // new serial. A relay socket closing during that handoff is expected.
      run.ended = true;
      room.lobby.inputDelay = run.initialInputDelay;
      room.lobby.timing = null;
      startLobbyRun(room, activeSeats, run.runtimeGeneration, serial);
    }, restartCountdownMs).unref();
  }
  broadcastLobby(room);
}

function lobbySnapshot(room) {
  const current = room.runs.get(String(room.lobby.startSerial));
  const run = room.lobby.phase === 'lobby' ? null : current;
  const vote = run?.restartVote;
  const restartAvailable = !!restartSeats(room, run);
  const spectators = [...room.lobby.spectators.entries()]
    .filter(([clientId]) => room.lobbyClients.has(clientId))
    .map(([clientId, name]) => ({ clientId, name, profile: publicRoomProfile(room, clientId) }));
  return {
    roomInstance: room.roomInstance,
    roomName: room.lobby.roomName ?? null,
    playerCount: room.lobby.playerCount,
    difficulty: room.lobby.difficulty,
    visibility: room.lobby.visibility,
    disableCheatMovement: room.lobby.disableCheatMovement,
    ...initialStockSettings(room.multiplayer?.initialStock, room.lobby),
    ...(room.id.startsWith('th03mp-') ? {disableFocus:room.lobby.disableFocus,showHitboxes:room.lobby.showHitboxes===true} : {}),
    ...(room.id.startsWith('th09mp-') ? {unrated: room.lobby.unrated} : {}),
    ...(room.id.startsWith('th09mp-') ? {disableLocalChargePriority:room.lobby.disableLocalChargePriority,reworkPoFV:room.lobby.reworkPoFV} : {}),
    ...(room.id.startsWith('th02mp-') ? {disableFocus:room.lobby.disableFocus,rapidFire:room.lobby.rapidFire} : {}),
    ...(room.id.startsWith('th01mp-') ? {ballCount:room.lobby.ballCount} : {}),
    ...(room.multiplayer?.versusRules?{th19Rules:[...room.lobby.th19Rules]}:{}),
    ...(room.multiplayer?.chapterReward ? { chapterThreshold: room.lobby.chapterThreshold } : {}),
    ...(room.multiplayer?.randomPalette?{randomCirnoPalette:room.lobby.randomCirnoPalette}:{}),
    ...(room.multiplayer?.freezeMotivation?{freezeMotivationMultiplier:room.lobby.freezeMotivationMultiplier}:{}),
    challengeMode: room.lobby.challengeMode,
    ...(room.multiplayer?.challengeKeepBullets ? {challengeKeepBullets: room.lobby.challengeKeepBullets} : {}),
    prankMode: room.lobby.prankMode,
    inputDelay: room.lobby.inputDelay,
    timingChoice: room.lobby.timingChoice,
    startedAt: room.lobby.startedAt,
    adonisMode: room.lobby.adonisMode,
    inputDelayAuto: room.lobby.inputDelayAuto,
    predictionReserve: room.lobby.predictionReserve,
    timing: room.lobby.timing,
    predictionLimit: room.lobby.predictionLimit,
    settingsVersion: room.lobby.settingsVersion,
    // Server truth for the optional runtime capability "netplayAllowWebsocketFallback":
    // a relay route can only be selected when this deployment actually enables the
    // gameplay relay fallback. Clients mirror it so the launcher can opt the run in.
    gameplayRelayFallback: allowGameplayRelayFallback,
    phase: room.lobby.phase,
    startupRoutes: startupRoutes(),
    ...(swarmAvailable ? {swarmAvailable: true} : {}),
    ...(swarmAvailable ? {swarmWorkers: swarmWorkers.current()} : {}),
    ...(room.lobby.phase !== 'lobby' && room.runs.get(String(room.lobby.startSerial))?.swarm
      ? {swarmSelected: true} : {}),
    ...(room.lobby.phase !== 'lobby' && room.runs.get(String(room.lobby.startSerial))?.runtimeGeneration
      ? {runtimeGeneration: room.runs.get(String(room.lobby.startSerial)).runtimeGeneration} : {}),
    startSerial: room.lobby.startSerial,
    abandonedBy: room.abandonment?.abandonedBy,
    ...(current?.competitionDuel ? {competitionDuelId: current.competitionDuel.id} : {}),
    restartAvailable,
    ...(run?.restartFrom ? {restartFrom: run.restartFrom} : {}),
    ...(vote ? {restartVote: {
      id: vote.id, status: vote.status, accepted: vote.accepted,
      remainingMs: Math.max(0, vote.deadline - Date.now()),
    }} : {}),
    spectators,
    spectatorCount: spectators.length,
    ...(publishesConfirmedInputs(room) || current?.spectatorStages || current?.spectatorPc98 ||
        (current?.th075Spectator && current.spectatorTimeline)
      ? { spectatorTimeline: true }
      : {}),
    seats: room.lobby.seats.map((seat, index) =>
      seat
        ? {
            clientId: seat.clientId,
            name: seat.name || '',
            profile: publicRoomProfile(room, seat.clientId),
            ...(/^th(?:03|075|09|19)mp-/.test(room.id)
              ? { stats: playerStats(room, seat.clientId) }
              : {}),
            loadout: seat.loadout,
            controlMode: publicControlMode(seat),
            ...(typeof seat.touchEnabled === 'boolean' ? { touchEnabled: seat.touchEnabled } : {}),
            mobileDevice: seat.mobileDevice === true,
            ...(seat.nativeRuntime ? {nativeRuntime: true} : {}),
            ...(swarmAvailable && prefersSwarm(seat, index) ? {preferSwarm: true} : {}),
            ...(seat.startupRoute ? {startupRoute: seat.startupRoute} : {}),
            resource: seat.resource || null,
            ready: !!seat.ready && seat.readyVersion === room.lobby.settingsVersion,
            ...(seat.runtimeGeneration ? {runtimeGeneration: seat.runtimeGeneration} : {}),
            readyVersion: Number(seat.readyVersion) || 0,
            offline: !room.lobbyClients.has(seat.clientId),
          }
        : null,
    ),
  };
}

function sendLobby(socket, payload) {
  sendBounded(socket, JSON.stringify(payload));
}

function sendRoomMessage(room, message) {
  for (const socket of room.lobbyClients.values()) sendBounded(socket, message);
}

function broadcastLobby(room, payload = null) {
  if (room.programCheck && !room.programCheck.current()) cancelProgramCheck(room);
  reconcileDuel(room);
  lobbyBroadcaster.publish(room, payload);
}

function clearLobbySeat(room, clientId) {
  let changed = false;
  for (let index = 0; index < room.lobby.seats.length; index++) {
    if (room.lobby.seats[index]?.clientId !== clientId) continue;
    room.lobby.seats[index] = null;
    changed = true;
  }
  return changed;
}

function lobbySeatOf(room, clientId) {
  return room.lobby.seats.findIndex((seat) => seat?.clientId === clientId);
}

function validLoadout(room, value) {
  const loadoutCount = room.multiplayer?.loadouts?.length ?? 6;
  return Number.isInteger(value) && value >= 0 && value < loadoutCount;
}

function normalizeDisplayName(value) {
  // Strip all Unicode Bidi_Control characters and the existing invisible
  // controls before trimming/counting, so avatar initials stay visible too.
  return [
    ...String(value || '')
      .replace(
        /[\u0000-\u001f\u007f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g,
        '',
      )
      .trim(),
  ]
    .slice(0, 12)
    .join('');
}

// Returning to a seat from another document requires a fresh ready click.
// Keep the other seats and the current settings version intact.
function resetParticipantReady(room, clientId) {
  if (room.lobby.phase !== 'lobby') return false;
  const seat = room.lobby.seats[lobbySeatOf(room, clientId)];
  if (!seat) return false;
  seat.ready = false;
  seat.readyVersion = 0;
  // The previous document's resources are no longer mounted. Its successor
  // must recheck them without invalidating the other players' ready votes.
  seat.resource = null;
  seat.runtimeGeneration = undefined;
  return true;
}

function invalidateLobbyReady(room) {
  room.lobby.settingsVersion++;
  for (const seat of room.lobby.seats) {
    if (!seat) continue;
    seat.ready = false;
    seat.readyVersion = 0;
  }
}

function resetLobbyAfterRun(room) {
  if (room.lobby.phase === 'lobby') return;
  const run = room.runs.get(String(room.lobby.startSerial));
  clearTimeout(run?.restartVote?.timer);
  if (run) delete run.restartVote;
  room.lobby.phase = 'lobby';
  clearExpiredLobbySeats(room);
  roomDirectory.activity(room);
  invalidateLobbyReady(room);
  broadcastLobby(room);
}

function sendRoomProduct(socket, roomId, code, spectator = false) {
  sendLobby(socket, {type: 'room-product', product: roomId.split('-')[0], code, spectator,
    roomInstance: rooms.get(roomId).roomInstance});
  socket.close(4007, 'room product changed');
}

function clearExpiredLobbySeats(room) {
  const run = room.lobby.phase === 'lobby' ? undefined : room.runs.get(String(room.lobby.startSerial));
  let changed = false;
  for (const [player, seat] of room.lobby.seats.entries()) {
    if (!seat || room.lobbyClients.has(seat.clientId) || room.lobbyDisconnectTimers.has(seat.clientId)) continue;
    // Losing the lobby socket does not end the independently connected run.
    if (run && !run.ended && run.lobbyClientIds?.[player] === seat.clientId &&
        !run.releasedPlayers?.has(player) && !run.disconnectedPlayers?.has(player) &&
        !run.returnedLobbyClients.has(seat.clientId) &&
        (run.clients.get(player)?.readyState === WebSocket.OPEN ||
         run.signalClients.get(player)?.readyState === WebSocket.OPEN)) continue;
    room.lobby.seats[player] = null;
    changed = true;
  }
  return changed;
}

function publishExpiredLobbySeats(room) {
  if (!clearExpiredLobbySeats(room)) return;
  invalidateLobbyReady(room);
  broadcastLobby(room);
}

function reserveRoomRole(room, clientId) {
  const timer = setTimeout(() => {
    if (room.lobbyDisconnectTimers.get(clientId) !== timer) return;
    room.lobbyDisconnectTimers.delete(clientId);
    const seatChanged = clearExpiredLobbySeats(room);
    const spectatorChanged = !room.lobbyClients.has(clientId) && room.lobby.spectators.delete(clientId);
    if (seatChanged) invalidateLobbyReady(room);
    if (seatChanged || spectatorChanged) broadcastLobby(room);
    maybeDeleteRoom(room.id, room);
  }, lobbyReconnectGraceMs);
  room.lobbyDisconnectTimers.set(clientId, timer);
}

function switchLobbyProduct(room, product) {
  const code = numericRoomCode(room.id);
  if (!code || typeof product !== 'string' || !multiplayerConfigForProduct(product)) return false;
  const targetId = `${product}-${code}`;
  if (rooms.has(targetId) || !abuseGuard.moveRoom(room.id, targetId)) return false;
  cancelProgramCheck(room);
  const next = newRoom(targetId, room);
  const previous = room.lobby;
  next.lobby.visibility = previous.visibility;
  next.lobby.roomName = previous.roomName;
  next.lobby.disableCheatMovement = previous.disableCheatMovement;
  next.lobby.unrated = previous.unrated;
  next.lobby.challengeMode = previous.challengeMode && next.multiplayer.gameplay === 'cooperative' && next.multiplayer.challengeMode !== false;
  next.lobby.challengeKeepBullets = next.lobby.challengeMode && next.multiplayer.challengeKeepBullets === true && previous.challengeKeepBullets;
  next.lobby.startSerial = previous.startSerial;
  if (validPlayerCount(next.multiplayer, previous.playerCount)) next.lobby.playerCount = previous.playerCount;
  if (next.multiplayer?.chapterReward) next.lobby.chapterThreshold = defaultTh15ChapterThreshold(next.lobby.playerCount);
  next.lobby.difficulty = Math.min(previous.difficulty, Math.max(0, next.multiplayer.difficulties.length - 1));
  next.removedMembers = room.removedMembers;
  next.removedClients = room.removedClients;
  next.lobby.spectators = new Map(previous.spectators);
  previous.seats.forEach((seat, index) => {
    if (!seat) return;
    if (index >= next.lobby.playerCount) next.lobby.spectators.set(seat.clientId, seat.name);
    else next.lobby.seats[index] = {...seat, loadout: 0, ready: false, readyVersion: 0, resource: null, runtimeGeneration: undefined};
  });

  const peers = [...room.lobbyClients];
  const clientIds = new Set([...room.lobbyClients.keys(), ...room.lobbyDisconnectTimers.keys()]);
  // Publish the new route and reserve each role before closing the old sockets.
  rooms.set(targetId, next);
  roomCodes.set(code, targetId);
  roomDirectory.moveMembers(room.id, targetId, clientIds);
  for (const id of clientIds) reserveRoomRole(next, id);
  for (const timer of room.lobbyDisconnectTimers.values()) clearTimeout(timer);
  room.lobbyDisconnectTimers.clear();
  room.lobbyClients.clear();
  previous.seats.fill(null);
  previous.spectators.clear();
  for (const [id, peer] of peers) sendRoomProduct(peer, targetId, code, next.lobby.spectators.has(id));
  for (const run of room.runs.values()) {
    if (run.routeTimer) clearTimeout(run.routeTimer);
    if (run.spectatorGraceTimer) clearTimeout(run.spectatorGraceTimer);
    clearSpectatorHistory(run);
    for (const peers of [run.clients, run.signalClients, run.spectatorClients])
      for (const peer of peers.values()) peer.close(1001, 'room product changed');
  }
  room.runs.clear();
  maybeDeleteRoom(room.id, room);
  return true;
}

function roomHandoffRole(room, clientId) {
  const seat = lobbySeatOf(room, clientId);
  return seat >= 0 ? seat : room.lobby.spectators.has(clientId) ? 'spectator' : null;
}

function rejectRoomHandoff(socket, code = 'unavailable') {
  sendLobby(socket, {type:'room-handoff-result',ok:false,code});
  socket.close(1008, 'room handoff unavailable');
}

function acceptRoomHandoff(socket, roomId, clientId, memberId) {
  const timeout = setTimeout(() => rejectRoomHandoff(socket), 5000);
  timeout.unref();
  socket.once('close', () => clearTimeout(timeout));
  socket.once('message', (data, binary) => {
    clearTimeout(timeout);
    let message;
    if (binary || data.length > 256) { rejectRoomHandoff(socket); return; }
    try { message = JSON.parse(String(data)); }
    catch { rejectRoomHandoff(socket); return; }
    const room = rooms.get(roomId);
    const previous = room?.lobbyClients.get(clientId);
    const offer = previous?.roomHandoffOffer;
    if (message?.type !== 'complete-room-handoff' || typeof message.ticket !== 'string' ||
        !offer || message.ticket !== offer.ticket || offer.expiresAt <= Date.now() ||
        offer.serial !== room.lobby.startSerial || offer.role !== roomHandoffRole(room,clientId) ||
        (offer.owner === 'game' && room.lobby.phase === 'lobby') ||
        roomDirectory.memberIdFor(roomId,clientId) !== memberId) {
      rejectRoomHandoff(socket);
      return;
    }
    if (previous.pendingChatSend || previous.pendingChatReport) {
      rejectRoomHandoff(socket,'busy');
      return;
    }
    handleLobbyConnection(socket,roomId,clientId,memberId,'join',null,{previous,offer});
  });
}

function publishRoomChatStatus(socket, room, clientId) {
  const account = socket.accountIdentity;
  if (!accountChat || !account?.userId || !account.sessionId) return;
  const publish = status => {
    if (room.lobbyClients.get(clientId) === socket) sendLobby(socket,{type:'chat-status',...status});
  };
  void accountChat.status(account)
    .then(status => publish({registered:true,authorId:account.userId,...status}))
    .catch(() => publish({registered:false}));
}

function rejectUnavailableRoom(socket, intent) {
  // The launcher localizes the terminal close. Older clients still use the text.
  sendLobby(socket, {
    type: 'error',
    code: 'room-unavailable',
    error: intent === 'create' ? '房间号已被使用，请重新创建。' : '房间已关闭，请返回大厅刷新。',
  });
  socket.close(4007, 'room unavailable');
}

function handleLobbyConnection(socket, roomId, clientId, memberId, intent, initialPolicy, handoff = null) {
  if (swarmAvailable) void swarmWorkers.refresh().then(() => {
    const room = rooms.get(roomId);
    if (room?.lobbyClients.get(clientId) === socket) broadcastLobby(room);
  }).catch(() => {});
  const code = numericRoomCode(roomId);
  const current = roomCodes.get(code);
  if (current && current !== roomId) {
    if (intent === 'create') {
      rejectUnavailableRoom(socket, intent);
    } else {
      const spectator = roomDirectory.memberIdFor(current, clientId) === memberId &&
        rooms.get(current)?.lobby.spectators.has(clientId);
      sendRoomProduct(socket, current, code, spectator);
    }
    return;
  }
  const policy = multiplayerPolicyForRoomId(roomId);
  if (initialPolicy && !validInitialStock(policy?.initialStock,initialPolicy)) {
    sendLobby(socket,{type:'error',error:'invalid initial stock'});
    socket.close(4007,'invalid settings');
    return;
  }
  if (
    initialPolicy?.chapterThreshold !== undefined &&
    (!policy?.chapterReward ||
      !validTh15ChapterThreshold(initialPolicy.chapterThreshold))
  ) {
    sendLobby(socket, {
      type: "error",
      error: "invalid chapter reward threshold",
    });
    socket.close(4007, "invalid settings");
    return;
  }
  if(initialPolicy?.th19Rules!==undefined&&(!policy?.versusRules||!validTh19VersusRules(initialPolicy.th19Rules))){sendLobby(socket,{type:'error',error:'invalid TH19 versus rules'});socket.close(4007,'invalid settings');return;}
  const existing = rooms.get(roomId);
  if (!existing && intent !== 'join' && !abuseGuard.canCreateRoom(socket.relayAddress)) {
    rejectRoomCreation(socket);
    return;
  }
  if (
    (intent === 'join' && !existing) ||
    (intent === 'create' &&
      existing &&
      !existing.lobbyClients.has(clientId) &&
      lobbySeatOf(existing, clientId) < 0)
  ) {
    rejectUnavailableRoom(socket, intent);
    return;
  }
  if (handoff) {
    const {previous,offer} = handoff;
    if (!roomDirectory.transfer(socket,roomId,clientId,memberId,previous)) {
      rejectRoomHandoff(socket);
      return;
    }
    previous.roomHandoffOffer = null;
    socket.roomHandoffOwner = offer.owner;
    socket.accountIdentity = previous.accountIdentity;
    socket.accountNickname = previous.accountNickname;
    socket.lastQuickChatAt = previous.lastQuickChatAt;
  } else {
    const currentOwner = existing?.lobbyClients.get(clientId);
    if (currentOwner?.roomHandoffOwner && currentOwner.readyState === WebSocket.OPEN) {
      rejectRoomHandoff(socket);
      return;
    }
    if (!roomDirectory.admit(socket, roomId, clientId, memberId)) return;
  }
  if (ticketKey) socket.accountChallenge = randomUUID();
  if (nicknameService) void nicknameService.current(memberId).then(profile=>publishNickname(memberId,nicknameRequests.has(memberId) ? {...profile,status:'reviewing'} : profile)).catch(()=>sendLobby(socket,{type:'nickname-status',...nicknameProfile(memberId),status:'unavailable'}));
  const room = getRoom(roomId, socket);
  if (!room) return;
  if (code) roomCodes.set(code, roomId);
  if (!existing && intent === 'create') {
    if(room.multiplayer?.versusRules)room.lobby.th19Rules=[...(initialPolicy?.th19Rules??TH19_VERSUS_RULES)];
    room.lobby.visibility = initialPolicy?.visibility === 'private' ? 'private' : 'public';
    room.lobby.disableCheatMovement = initialPolicy?.disableCheatMovement === true;
    room.lobby.unrated = room.id.startsWith('th09mp-') && initialPolicy?.unrated === true;
    if(room.id.startsWith('th09mp-'))room.lobby.disableLocalChargePriority=initialPolicy?.disableLocalChargePriority!==false;
    if(room.id.startsWith('th09mp-'))room.lobby.reworkPoFV=initialPolicy?.reworkPoFV===true;
    if(room.id.startsWith('th03mp-')){room.lobby.disableFocus=initialPolicy?.disableFocus!==false;room.lobby.showHitboxes=initialPolicy?.showHitboxes===true;}
    if(room.id.startsWith('th02mp-')){
      room.lobby.disableFocus=initialPolicy?.disableFocus===true;
      room.lobby.rapidFire=initialPolicy?.rapidFire!==false;
    }
    if(room.id.startsWith('th01mp-') && [1,2,3,4,6,8,9].includes(initialPolicy?.ballCount))room.lobby.ballCount=initialPolicy.ballCount;
    Object.assign(room.lobby,initialStockSettings(room.multiplayer?.initialStock,initialPolicy??{}));
    const modesSupported = room.multiplayer?.gameplay === 'cooperative' && room.multiplayer.challengeMode !== false;
    room.lobby.challengeMode = modesSupported && initialPolicy?.challengeMode === true;
    room.lobby.challengeKeepBullets = room.lobby.challengeMode && room.multiplayer.challengeKeepBullets === true && initialPolicy?.challengeKeepBullets === true;
    room.lobby.prankMode = false;
    if (validPlayerCount(room.multiplayer, initialPolicy?.playerCount))
      room.lobby.playerCount = initialPolicy.playerCount;
    if (room.multiplayer?.chapterReward)
      room.lobby.chapterThreshold =
        initialPolicy?.chapterThreshold ??
        defaultTh15ChapterThreshold(room.lobby.playerCount);
    const difficultyMax = Math.max(0, (room.multiplayer?.difficulties?.length ?? 6) - 1);
    if (Number.isInteger(initialPolicy?.difficulty))
      room.lobby.difficulty = Math.max(0, Math.min(difficultyMax, initialPolicy.difficulty));
  }
  const pendingDisconnect = room.lobbyDisconnectTimers.get(clientId);
  if (pendingDisconnect) {
    clearTimeout(pendingDisconnect);
    room.lobbyDisconnectTimers.delete(clientId);
  }
  const previous = room.lobbyClients.get(clientId);
  const resumingSeat = !previous && lobbySeatOf(room, clientId) >= 0;
  // A replacement connection can arrive before the previous document closes.
  // Invalidate before the first snapshot or a queued start can see the old vote.
  const resetReady = !handoff && initialPolicy?.resetReady && resetParticipantReady(room, clientId);
  if (!handoff && previous && previous !== socket && previous.readyState === WebSocket.OPEN)
    previous.close(1000, 'lobby reconnected');
  room.lobbyClients.set(clientId, socket);
  console.log(`LOBBY JOIN room=${roomId} client=${clientId} peers=${room.lobbyClients.size}`);
  // Keep the current run's network measurements when both views are on the same network.
  const oldConnection = handoff?.previous;
  const sameAddress = oldConnection?.relayAddress === socket.relayAddress;
  const routeProbes = (sameAddress && oldConnection?.routeProbes) || new Map();
  if (sameAddress && oldConnection?.swarmPings) socket.swarmPings = oldConnection.swarmPings;
  socket.routeProbes = routeProbes;
  // The directory closes while a web player is in the room. Give only
  // this connection the binding it can still identify after a disconnect.
  const binding = roomDirectory.memberLocation(memberId);
  sendLobby(socket, {
    type: 'state',
    room: lobbySnapshot(room),
    roomDirectory: {
      version: 1, controlModes: true, runtimeVersions: true, programCheck: true,
      runReturn: true, runAbandon: true, restartVote: true, globalRoomCodes: !!code,
      recoveryToken: binding?.socket === socket && binding.roomId === roomId &&
        binding.clientId === clientId ? binding.recoveryToken : undefined,
    },
    roomActions: 1,
    roomHandoff: 1,
    roomNames: !!nicknameService,
    accountChallenge: socket.accountChallenge,
    ...(listenTogether ? { listenTogether: 2 } : {}),
    roomProbe: {
      swarmPings: swarmAvailable,
      iceServers: iceServersFor(roomId, 'lobby-probe', 0, false, undefined, stunUrls, false),
      swarm: swarmProbeWorkers(room).map(node => ({
        id: node.id,
        iceServers: iceServersFor(roomId, 'lobby-swarm', 0, true, node.id, []),
      })),
    },
  });
  if (handoff) {
    const {previous,offer} = handoff;
    const result = {type:'room-handoff-result',ok:true,owner:offer.owner,serial:offer.serial};
    sendLobby(socket,result);
    sendLobby(previous,result);
    previous.close(4008,'room handed off');
    publishRoomChatStatus(socket,room,clientId);
  }
  void accountChat?.history(room.chatScope).then(history=>{
    if (room.lobbyClients.get(clientId)!==socket) return;
    const entries = history.entries.map(message=>({...message,room:room.id}));
    sendLobby(socket,{type:'chat-history',...history,room:room.id,entries});
  }).catch(()=>{});
  listenTogether?.sync(room, clientId);
  if (pendingDisconnect || resumingSeat || resetReady) broadcastLobby(room);
  let probeBudget = 0,
    probeWindow = Date.now();
  const acceptLobby = createRelayMessageGate({
    maxBytes: RELAY_LIMITS.controlBytes,
    messagesPerSecond: 60,
    bytesPerSecond: 256 * 1024,
  });

  socket.on('message', (data, isBinary) => {
    if (room.lobbyClients.get(clientId) !== socket) return;
    if (!acceptRelayMessage(socket, data, acceptLobby)) return;
    if (isBinary) {
      socket.close(1003, 'lobby expects text frames');
      return;
    }
    let message;
    try {
      message = JSON.parse(String(data));
    } catch {
      sendLobby(socket, { type: 'error', error: 'invalid lobby message' });
      return;
    }
    if (!validRelayControlMessage(message)) {
      socket.close(1008, 'invalid lobby message');
      return;
    }
    if (message.type === 'prepare-room-handoff') {
      const owner = message.owner;
      const role = roomHandoffRole(room,clientId);
      const canSwitch = owner === 'game' ? room.lobby.phase !== 'lobby' && socket.roomHandoffOwner !== 'game' :
        owner === 'lobby' && socket.roomHandoffOwner === 'game';
      if (!canSwitch || role === null || message.serial !== room.lobby.startSerial) {
        sendLobby(socket,{type:'room-handoff-result',ok:false,code:'unavailable'});
        return;
      }
      const ticket = randomBytes(32).toString('base64url'), expiresAt = Date.now() + 20_000;
      socket.roomHandoffOffer = {ticket,expiresAt,owner,role,serial:message.serial};
      sendLobby(socket,{type:'room-handoff-ready',ticket,expiresAt,owner,serial:message.serial});
      return;
    }
    if (message.type === 'set-room-name') {
      if (lobbySeatOf(room, clientId) !== 0 || room.lobby.phase !== 'lobby') return;
      const name = normalizeRoomName(message.roomName);
      const status = value => sendLobby(socket, {type:'room-name-status', status:value});
      if (message.roomName !== null && !name) { status('invalid'); return; }
      if (name === null) {
        room.lobby.roomNameReview = null;
        room.lobby.roomName = null;
        broadcastLobby(room);
        status('saved');
        return;
      }
      if (!nicknameService) { status('unavailable'); return; }
      if (room.lobby.roomNameReview?.clientId === clientId) { status('reviewing'); return; }
      const review = {clientId};
      room.lobby.roomNameReview = review;
      status('reviewing');
      const finish = result => {
        if (rooms.get(roomId) !== room || room.lobby.roomNameReview !== review) return;
        room.lobby.roomNameReview = null;
        if (lobbySeatOf(room, clientId) !== 0 || roomDirectory.memberIdFor(roomId, clientId) !== memberId) return;
        if (result === 'approved') {
          room.lobby.roomName = name;
          broadcastLobby(room);
        }
        const currentSocket = room.lobbyClients.get(clientId);
        if (currentSocket) sendLobby(currentSocket, {type:'room-name-status', status:result});
      };
      void nicknameService.reviewRoomName(socket.relayAddress, name).then(finish, () => finish('unavailable'));
      return;
    }
    if (listenTogether && message.type === 'listen-together') {
      listenTogether.handle(room, clientId, socket, message);
      return;
    }
    if (message.type === 'activity') {
      if (lobbySeatOf(room, clientId) >= 0 || room.lobby.spectators.has(clientId))
        roomDirectory.activity(room);
      return;
    }
    if (
      [
        'take-seat',
        'stand-up',
        'spectate',
        'leave-spectator',
        'set-name',
        'set-loadout',
        'set-ready',
        'settings',
        'start',
        'remove-player',
        'move-player-to-spectator',
        'remove-spectator',
      ].includes(message.type)
    )
      roomDirectory.activity(room);

    if (message.type === 'swarm-pings') {
      if (room.lobby.phase !== 'lobby' || room.lobbyClients.get(clientId) !== socket || lobbySeatOf(room, clientId) < 0 ||
          !Array.isArray(message.samples) || message.samples.length > 24) return;
      const workers = new Map(swarmProbeWorkers(room).map(worker => [worker.id, worker.ip]));
      const samples = new Map();
      for (const sample of message.samples) {
        if (!sample || !workers.has(sample.id) || workers.get(sample.id) !== sample.ip ||
            !Number.isFinite(sample.rtt) || sample.rtt < 0 || sample.rtt > 1500) continue;
        samples.set(sample.id, {ip:sample.ip, rtt:Math.round(sample.rtt)});
      }
      socket.swarmPings = {at:Date.now(), samples};
      return;
    }
    if (message?.type === 'room-probe' || message?.type === 'room-probe-report') {
      if (
        room.lobby.phase !== 'lobby' ||
        room.lobbyClients.get(clientId) !== socket ||
        lobbySeatOf(room, clientId) < 0
      )
        return;
      if (Date.now() - probeWindow > 10000) {
        probeWindow = Date.now();
        probeBudget = 0;
      }
      if (++probeBudget > 180) return;
      const onlinePeers = new Set(
        room.lobby.seats
          .slice(0, room.lobby.playerCount)
          .filter((seat) => seat && room.lobbyClients.has(seat.clientId))
          .map((seat) => seat.clientId),
      );
      const workers = new Set(swarmProbeWorkers(room).map(node => 'swarm-' + node.id));
      if (message.type === 'room-probe-report') {
        if (message.to === clientId || !onlinePeers.has(message.to) || !(message.lane === 'turn' || workers.has(message.lane)))
          return;
        const quality = readRouteProbeQuality(message.quality, Date.now());
        if (quality) {
          const peer = room.lobbyClients.get(message.to);
          routeProbes.set(message.lane, {...quality, peer});
          if (typeof message.token === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(message.token))
            sendLobby(peer, {type:'room-probe-report', from:clientId, lane:message.lane, token:message.token,
              quality:{p95:quality.p95, sent:quality.sent, received:quality.received}});
        }
        return;
      }
      const envelope = roomProbeEnvelope(message, clientId, onlinePeers, workers);
      if (envelope) sendLobby(room.lobbyClients.get(message.to), envelope);
      return;
    }

    if (message.type === 'take-seat') {
      if (room.lobby.phase !== 'lobby') {
        sendLobby(socket, { type: 'state', room: lobbySnapshot(room) });
        return;
      }
      const seat = Number(message.seat);
      if (
        !Number.isInteger(seat) ||
        seat < 0 ||
        seat >= room.lobby.playerCount ||
        !validLoadout(room, Number(message.loadout))
      ) {
        sendLobby(socket, { type: 'error', error: 'invalid seat or loadout' });
        return;
      }
      const occupant = room.lobby.seats[seat];
      if (
        room.lobby.disableCheatMovement &&
        !['touch', 'joystick', 'joystick-free'].includes(message.movementMode)
      ) {
        sendLobby(socket, {
          type: 'error',
          code: 'movement-policy',
          seat,
          error: '必须调整你的不限速移动方式',
        });
        return;
      }
      if (occupant && occupant.clientId !== clientId) {
        sendLobby(socket, { type: 'error', error: `P${seat + 1} 已被占用` });
        sendLobby(socket, { type: 'state', room: lobbySnapshot(room) });
        return;
      }
      const previousSeat = lobbySeatOf(room, clientId);
      const previousEntry = previousSeat >= 0 ? room.lobby.seats[previousSeat] : null;
      const previousLoadout = previousEntry?.loadout ?? null;
      const changesMatchConfig =
        previousSeat !== seat || previousLoadout !== Number(message.loadout);
      const preserveReady =
        !changesMatchConfig &&
        previousEntry?.ready === true &&
        previousEntry.readyVersion === room.lobby.settingsVersion;
      if (changesMatchConfig) invalidateLobbyReady(room);
      clearLobbySeat(room, clientId);
      room.lobby.spectators.delete(clientId);
      const currentRun = room.runs.get(String(room.lobby.startSerial));
      if (currentRun && !currentRun.claimedSpectators.has(clientId))
        currentRun.admittedSpectators.delete(clientId);
      // A reconnect repeats take-seat. Keep the program agreement attached to
      // the ready vote, including a check already started on this connection.
      const entry = preserveReady ? previousEntry : {
        clientId,
        loadout: Number(message.loadout),
        swarmOverride: previousEntry?.swarmOverride,
        swarmWorker: previousEntry?.swarmWorker,
        swarmWorkerManual: previousEntry?.swarmWorkerManual,
        ready: false,
        runtimeGeneration: previousEntry?.runtimeGeneration,
        readyVersion: 0,
        resource: previousEntry?.resource || null,
      };
      room.lobby.seats[seat] = Object.assign(entry, {
        name: seatNickname(socket, memberId, message.name),
        movementMode: message.movementMode,
        touchEnabled: typeof message.touchEnabled === 'boolean' ? message.touchEnabled : undefined,
        mobileDevice: message.mobileDevice === true,
        nativeRuntime: message.nativeRuntime === true,
        preferSwarm: swarmAvailable && message.preferSwarm === true,
      });
      broadcastLobby(room);
      if (previousSeat !== seat) sendRoomMessage(room, JSON.stringify({type: 'room-action', action: 'seat'}));
      return;
    }

    if (message.type === 'stand-up') {
      if (room.lobby.phase !== 'lobby') {
        sendLobby(socket, { type: 'error', error: '本局已经开始' });
        return;
      }
      if (clearLobbySeat(room, clientId)) {
        invalidateLobbyReady(room);
        broadcastLobby(room);
      }
      return;
    }

    if (message.type === 'spectate') {
      if (room.lobby.phase !== 'lobby' && lobbySeatOf(room, clientId) >= 0) {
        sendLobby(socket, { type: 'error', error: '对局中的玩家不能切换为观众' });
        return;
      }
      const seatChanged = clearLobbySeat(room, clientId);
      const spectatorChanged = !room.lobby.spectators.has(clientId);
      room.lobby.spectators.set(clientId, seatNickname(socket, memberId, message.name));
      if (seatChanged) invalidateLobbyReady(room);
      if (seatChanged || spectatorChanged) broadcastLobby(room);
      if (room.lobby.phase !== 'lobby') {
        const run = room.runs.get(String(room.lobby.startSerial));
        if (run?.spectatorTimeline && (!(run.spectatorStages||run.spectatorPc98||run.th075Spectator) || run.spectatorAdmissionOpen) && !run.ended && !run.spectatorStopped) {
          run.admittedSpectators.add(clientId);
          run.memberIds.set(clientId, roomDirectory.memberIdFor(roomId, clientId));
          sendLobby(socket, {
            type: 'spectator-start',
            serial: room.lobby.startSerial,
            room: lobbySnapshot(room),
          });
          return;
        }
        sendLobby(socket, {type: 'spectator-waiting', serial: room.lobby.startSerial, room: lobbySnapshot(room)});
      }
      return;
    }

    if (message.type === 'leave-spectator') {
      const changed = room.lobby.spectators.delete(clientId);
      for (const run of room.runs.values()) {
        // Retire this membership's receiver before a new admission can claim
        // it. The old socket's delayed close must not release its successor.
        run.admittedSpectators.delete(clientId);
        run.claimedSpectators.delete(clientId);
        const receiver = run.spectatorClients.get(clientId);
        run.spectatorClients.delete(clientId);
        receiver?.close(1000, 'spectator left');
      }
      if (changed) broadcastLobby(room);
      return;
    }

    if (message.type === 'account-nickname' && accountChat) {
      const account = roomAccount(ticketKey,socket.accountChallenge,message.ticket);
      if (!account) return;
      const {name} = account;
      socket.accountChallenge = null;
      socket.accountNickname = name;
      socket.accountIdentity=account;
      const seat = lobbySeatOf(room,clientId);
      if (seat >= 0) room.lobby.seats[seat].name = name;
      if (room.lobby.spectators.has(clientId)) room.lobby.spectators.set(clientId,name);
      sendLobby(socket,{type:'nickname-status',name,status:'approved',registered:true});
      publishRoomChatStatus(socket,room,clientId);
      broadcastLobby(room);
      return;
    }
    if (message.type === 'set-name') {
      if (socket.accountNickname) {sendLobby(socket,{type:'nickname-status',name:socket.accountNickname,status:'approved',registered:true});return;}
      if (nicknameService) {reviewNickname(socket,memberId,message.name);return;}
      const name = normalizeDisplayName(message.name);
      const playerSeat = lobbySeatOf(room, clientId);
      if (playerSeat >= 0) room.lobby.seats[playerSeat].name = name;
      else if (room.lobby.spectators.has(clientId)) room.lobby.spectators.set(clientId, name);
      else {
        sendLobby(socket, { type: 'error', error: '请先加入玩家席或旁观' });
        return;
      }
      broadcastLobby(room);
      return;
    }

    const seat = lobbySeatOf(room, clientId);
    if (message.type === 'restart-request' || message.type === 'restart-vote') {
      handleRestartVote(room, clientId, seat, message);
      return;
    }
    if (message.type === 'run-abandon') {
      handleRunAbandon(room, socket, clientId, memberId, seat, message);
      return;
    }
    if (message.type === 'run-returned') {
      const run = room.runs.get(String(message.serial));
      if (!Number.isSafeInteger(message.serial) || message.serial <= 0 ||
          message.serial !== room.lobby.startSerial || room.lobby.phase === 'lobby' ||
          !run?.lobbyClientIds || run.lobbyClientIds[seat] !== clientId ||
          run.memberIds?.get(clientId) !== memberId || roomDirectory.memberIdFor(roomId, clientId) !== memberId) return;
      run.returnedLobbyClients.add(clientId);
      finishRestartVote(room, run, 'cancelled');
      // Startup can fail before the first gameplay connection, even for
      // an unversioned room. There may be no route timer at all.
      if (message.launchFailed === true && room.lobby.seats[seat]?.programCheck &&
          room.lobby.phase === 'starting' && !run.route && !run.ended) {
        failRoute(roomId, String(message.serial), run, 'A player could not start the game');
        resetLobbyAfterRun(room);
        maybeDeleteRun(room, String(message.serial), run);
        return;
      }
      // Logical return is independent of the transports that still echo the
      // final input ACK and serve completed history to slower spectators.
      if (run.lobbyClientIds.every(id => run.returnedLobbyClients.has(id))) {
        resetLobbyAfterRun(room);
        maybeDeleteRun(room, String(message.serial), run);
      }
      return;
    }
    if (message.type === 'switch-product') {
      if (seat !== 0 || room.lobby.phase !== 'lobby') return;
      if (!switchLobbyProduct(room, message.product))
        sendLobby(socket, {type: 'error', error: '暂时无法更换作品，请稍后再试。'});
      return;
    }
    if (message.type === 'room-nudge') {
      if (seat <= 0 || room.lobby.phase !== 'lobby' || !room.lobby.seats[seat]?.ready) return;
      const peers = room.lobby.seats
        .filter(entry => entry && entry.clientId !== clientId)
        .map(entry => room.lobbyClients.get(entry.clientId))
        .filter(peer => peer?.readyState === WebSocket.OPEN);
      if (!peers.length) return;
      const now = Date.now();
      if (now < (room.lobby.nextNudgeAt ?? 0)) {
        sendLobby(socket, {type: 'room-action', action: 'nudge-limited'});
        return;
      }
      room.lobby.nextNudgeAt = now + 5000;
      sendLobby(socket, {type: 'room-action', action: 'nudge', fromSeat: seat, outgoing: true});
      for (const peer of peers) sendLobby(peer, {type: 'room-action', action: 'nudge', fromSeat: seat});
      return;
    }
    if (accountChat && (message.type === 'free-chat' || message.type === 'chat-report')) {
      const spectator=seat<0 && room.lobby.spectators.has(clientId),account=socket.accountIdentity;
      // Untracked HUD sends can share the socket with the launcher. Older Relays omit this field.
      const request = {chatRequest:typeof message.chatRequest === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(message.chatRequest)
        ? message.chatRequest : null};
      const receipt = {type:'chat-result',action:message.type,...request};
      const fail=(code,retryAt=0)=>sendLobby(socket,{...receipt,ok:false,code,retryAt});
      if(seat<0 && !spectator){fail('not-in-room');return;}
      const reporting=message.type==='chat-report';
      const accountIdentity=account?.userId && account.sessionId ? {userId:account.userId,sessionId:account.sessionId} : null;
      if(!reporting && !accountIdentity){fail('sign-in-required');return;}
      if(reporting ? !Number.isSafeInteger(message.messageId) || message.messageId<1 || (message.reason !== undefined && (typeof message.reason !== 'string' || !message.reason.trim() || message.reason.trim().length>500))
        :typeof message.text!=='string' || message.text.length>500 || message.serial!==room.lobby.startSerial){fail('invalid-message');return;}
      const pending=reporting?'pendingChatReport':'pendingChatSend';
      if(socket[pending]){fail(reporting?'report-in-progress':'send-rate-limited');return;}
      socket[pending]=true;
      const reporter=accountIdentity || {
        guestKey:'guest:'+createHmac('sha256',ticketKey).update('chat-report-ip:').update(nicknameAddressScope(socket.relayAddress)).digest('hex'),
        clientId,
      };
      const task=reporting?accountChat.report({...reporter,room:room.chatScope,messageId:message.messageId,...(message.reason !== undefined ? {reason:message.reason.trim()} : {})})
        :accountChat.send({...accountIdentity,room:room.chatScope,clientId,serial:room.lobby.startSerial,seat,spectator,text:message.text});
      void task.then(result=>{
        if(!reporting && result && rooms.get(room.id)===room)broadcastLobby(room,{...result,room:room.id,...request});
        if(room.lobbyClients.get(clientId)===socket)sendLobby(socket,{...receipt,ok:true});
      }).catch(error=>{
        if(room.lobbyClients.get(clientId)===socket)fail(error.code || 'service-unavailable',error.retryAt);
      }).finally(()=>{socket[pending]=false;});
      return;
    }
    if (message.type === 'quick-chat') {
      const spectator = seat < 0 && room.lobby.spectators.has(clientId);
      if (
        (seat < 0 && !spectator) ||
        message.serial !== room.lobby.startSerial ||
        !quickChatPhrase(message.phrase)
      )
        return;
      const now = Date.now();
      if (now - (socket.lastQuickChatAt ?? 0) < 500) return;
      socket.lastQuickChatAt = now;
      broadcastLobby(room, {
        type: 'quick-chat',
        room: roomId,
        serial: room.lobby.startSerial,
        seat,
        ...(spectator ? { spectator: true } : {}),
        clientId,
        phrase: message.phrase,
      });
      return;
    }
    if (message.type === 'program-checked') {
      room.programCheck?.respond(clientId, message);
      return;
    }
    if (message.type === 'resources-changed' && (seat >= 0 || room.lobby.spectators.has(clientId))) {
      if (room.lobby.phase === 'lobby') {
        invalidateLobbyReady(room);
        if (seat >= 0) room.lobby.seats[seat].resource = {status: 'preparing', stage: 'package', percent: null};
        broadcastLobby(room);
      }
      return;
    }
    if (seat < 0) {
      sendLobby(socket, { type: 'error', error: '请先选择 P 位' });
      return;
    }
    const occupant = room.lobby.seats[seat];
    if (message.type === 'startup-route') {
      if (room.lobby.phase !== 'lobby' || !startupRoutes().includes(message.route)) return;
      if (occupant.startupRoute !== message.route) {
        occupant.startupRoute = message.route;
        broadcastLobby(room);
      }
      return;
    }
    if (message.type === 'relay-preference') {
      if (!swarmAvailable || room.lobby.phase !== 'lobby' || typeof message.swarm !== 'boolean') return;
      const automatic = message.automatic === true;
      if (automatic && (!message.swarm || !prefersSwarm(occupant, seat) ||
          (occupant.swarmWorkerManual && swarmWorkers.current().some(node => node.id === occupant.swarmWorker)))) return;
      const worker = message.swarm && swarmWorkers.current().some(node => node.id === message.worker)
        ? message.worker : undefined;
      const override = automatic ? occupant.swarmOverride : message.swarm;
      const manual = !automatic && worker != null;
      if (occupant.swarmOverride !== override || occupant.swarmWorker !== worker || occupant.swarmWorkerManual !== manual) {
        occupant.swarmOverride = override;
        occupant.swarmWorker = worker;
        occupant.swarmWorkerManual = manual;
        broadcastLobby(room);
      }
      return;
    }
    if (message.type === 'timing-settings') {
      const timing = multiplayerInputTimingPolicy(room.multiplayer), choice = message.timingChoice;
      if (seat !== 0 || room.lobby.phase !== 'lobby' || !room.multiplayer?.inputTiming ||
          typeof message.rollbackEnabled !== 'boolean' || (message.rollbackEnabled && !timing.rollback) ||
          !(choice === 'auto' || (Number.isInteger(choice) && choice >= 0 && choice <= timing.manualDelayLimit))) {
        sendLobby(socket, {type: 'error', error: 'invalid timing settings'}); return;
      }
      const mode = message.rollbackEnabled ? 0 : 1;
      if (room.lobby.adonisMode !== mode || room.lobby.timingChoice !== choice) {
        invalidateLobbyReady(room);
        room.lobby.adonisMode = mode;
        room.lobby.timingChoice = choice;
        room.lobby.inputDelay = choice === 'auto' || message.rollbackEnabled ? 0 : choice;
        room.lobby.inputDelayAuto = !message.rollbackEnabled && timing.measuredStartup && choice === 'auto';
        room.lobby.timing = null;
        broadcastLobby(room);
      }
      return;
    }
    if (message.type === 'competition-replay-saved') {
      const run = room.runs.get(String(room.lobby.startSerial));
      if (message.game === competitionForProduct(room.id) && competitionSeat(room, run, clientId, socket))
        announceReplay(room, run, message);
      return;
    }
    if (message.type === 'th09-match'||message.type==='competition-match') {
      if(message.game!==undefined&&message.game!==competitionForProduct(room.id))return;
      if (room.id.startsWith('th03mp-')&&!room.runs.get(String(message.serial))?.competitionDuel) {if (room.lobby.phase === 'running' && acceptTh03MatchStats(room, room.runs.get(String(message.serial)), clientId, message)) broadcastLobby(room);return;}
      if (room.id.startsWith('th19mp-')) {
        if (acceptTh19MatchStats(room, clientId, message)) broadcastLobby(room);
        return;
      }
      const retired = room.retiredTh09Reports;
      const serial = String(message.serial);
      const run = room.runs.get(serial) ??
        (retired?.serial === serial && retired.expiresAt > Date.now() ? retired.run : undefined);
      if (
        (room.lobby.phase === 'running' || run?.competitionDuel) &&
        (!accountChat || competitionSeat(room, run, clientId, socket)) &&
        acceptMatchStats(room, run, clientId, message, competitionForProduct(room.id) ? roundRecorder(room, run) : undefined)
      )
        broadcastLobby(room);
      return;
    }

    if (message.type === 'resource-progress') {
      if (
        !['preparing', 'ready', 'failed', 'cancelled', 'importing'].includes(message.status) ||
        !['package', 'runtime'].includes(message.stage)
      )
        return;
      const rawPercent = message.percent === null ? null : Number(message.percent);
      if (
        rawPercent !== null &&
        (!Number.isFinite(rawPercent) || rawPercent < 0 || rawPercent > 100)
      )
        return;
      const resource = {
        ...Object.fromEntries(['basePercent', 'runtimePercent'].filter(key => key in message).map(key => [key,
          typeof message[key] === 'number' && Number.isFinite(message[key]) && message[key] >= 0 && message[key] <= 100 ? Math.round(message[key]) : null])),
        status: message.status,
        stage: message.stage,
        percent:
          message.status === 'ready' ? 100 : rawPercent === null ? null : Math.round(rawPercent),
      };
      const nativeRuntime = typeof message.nativeRuntime === 'boolean' ? message.nativeRuntime : occupant.nativeRuntime;
      if (occupant.nativeRuntime !== nativeRuntime || JSON.stringify(occupant.resource) !== JSON.stringify(resource)) {
        if (room.lobby.phase === 'lobby' && resource.status !== 'ready' &&
            (occupant.resource?.status === 'ready' || occupant.ready)) invalidateLobbyReady(room);
        occupant.resource = resource;
        occupant.nativeRuntime = nativeRuntime;
        broadcastLobby(room);
      }
      return;
    }

    if (message.type === 'move-player-to-spectator') {
      const targetSeat = Number(message.seat);
      const target = room.lobby.seats[targetSeat];
      if (
        seat !== 0 || room.lobby.phase !== 'lobby' ||
        !Number.isInteger(targetSeat) || targetSeat < 1 ||
        targetSeat >= room.lobby.playerCount || !target ||
        target.clientId !== message.clientId ||
        room.lobbyClients.get(target.clientId)?.readyState !== WebSocket.OPEN
      ) {
        sendLobby(socket, { type: 'error', error: '无法将该玩家移到观众席，请刷新房间状态后重试。' });
        return;
      }
      clearLobbySeat(room, target.clientId);
      room.lobby.spectators.set(target.clientId, target.name || '');
      invalidateLobbyReady(room);
      broadcastLobby(room);
      return;
    }
    if (message.type === 'remove-player') {
      const targetSeat = Number(message.seat);
      const target = room.lobby.seats[targetSeat];
      if (
        seat !== 0 ||
        room.lobby.phase !== 'lobby' ||
        !Number.isInteger(targetSeat) ||
        targetSeat < 1 ||
        targetSeat >= room.lobby.playerCount ||
        !target ||
        target.clientId !== message.clientId ||
        !roomDirectory.evict(roomId, target.clientId)
      ) {
        sendLobby(socket, { type: 'error', error: '无法移除该玩家，请刷新房间状态后重试。' });
      }
      return;
    }
    if (message.type === 'remove-spectator') {
      if (
        seat !== 0 ||
        room.lobby.phase !== 'lobby' ||
        typeof message.clientId !== 'string' ||
        !room.lobby.spectators.has(message.clientId) ||
        !roomDirectory.evict(roomId, message.clientId)
      ) {
        sendLobby(socket, { type: 'error', error: '无法移除该旁观者，请刷新房间状态后重试。' });
      }
      return;
    }

    if (
      room.lobby.phase !== 'lobby' &&
      ['set-loadout', 'set-ready', 'settings', 'movement'].includes(message.type)
    ) {
      sendLobby(socket, { type: 'error', error: '本局已经开始' });
      return;
    }

    if (message.type === 'set-loadout') {
      const loadout = Number(message.loadout);
      if (!validLoadout(room, loadout)) {
        sendLobby(socket, { type: 'error', error: 'invalid loadout' });
        return;
      }
      if (occupant.loadout !== loadout) {
        invalidateLobbyReady(room);
        occupant.loadout = loadout;
      }
      broadcastLobby(room);
      return;
    }
    if (message.type === 'movement') {
      if (
        occupant.movementMode !== message.movementMode ||
        occupant.touchEnabled !== message.touchEnabled ||
        occupant.mobileDevice !== (message.mobileDevice === true)
      ) {
        occupant.movementMode = message.movementMode;
        occupant.touchEnabled =
          typeof message.touchEnabled === 'boolean' ? message.touchEnabled : undefined;
        occupant.mobileDevice = message.mobileDevice === true;
        occupant.ready = false;
        occupant.readyVersion = 0;
        broadcastLobby(room);
      }
      return;
    }
    if (message.type === 'set-ready') {
      // Acknowledge the current state without applying an older click, even
      // when the owner restored the previous rules. Older clients omit it.
      if (message.ready && message.settingsVersion !== undefined &&
          message.settingsVersion !== room.lobby.settingsVersion) {
        sendLobby(socket, {type: 'state', room: lobbySnapshot(room)});
        return;
      }
      // runtimeGeneration identifies gameplay compatibility across verified builds.
      // Once declared, every ready player must supply the same protocol identity.
      const generation = message.runtimeGeneration;
      const versioned = generation !== undefined || room.lobby.seats.some(entry => entry?.runtimeGeneration);
      if (message.ready && versioned &&
          (typeof generation !== 'string' || !/^[a-f0-9]{64}$/.test(generation) ||
           room.lobby.seats.some(entry => entry && entry !== occupant && entry.ready && entry.runtimeGeneration !== generation))) {
        occupant.ready = false;
        occupant.readyVersion = 0;
        sendLobby(socket, {type:'error', code:'runtime-version', error:'无法确认联机行为协议一致，请各方检查游戏运行包后重新准备。'});
        sendLobby(socket, {type:'state', room:lobbySnapshot(room)});
        broadcastLobby(room);
        return;
      }
      if (message.ready && occupant.resource && occupant.resource.status !== 'ready') {
        sendLobby(socket, {type: 'state', room: lobbySnapshot(room)});
        return;
      }
      if (
        room.lobby.disableCheatMovement &&
        message.ready &&
        !['touch', 'joystick', 'joystick-free'].includes(message.movementMode)
      ) {
        sendLobby(socket, {
          type: 'error',
          code: 'movement-policy',
          seat,
          error: '必须调整你的不限速移动方式',
        });
        return;
      }
      occupant.movementMode = message.movementMode;
      occupant.touchEnabled =
        typeof message.touchEnabled === 'boolean' ? message.touchEnabled : undefined;
      occupant.mobileDevice = message.mobileDevice === true;
      occupant.nativeRuntime = message.nativeRuntime === true;
      occupant.swarmDirect = occupant.nativeRuntime && message.swarmDirect === true;
      if (typeof message.preferSwarm === 'boolean')
        occupant.preferSwarm = swarmAvailable && message.preferSwarm;
      const wasReady = occupant.ready && occupant.readyVersion === room.lobby.settingsVersion;
      occupant.ready = !!message.ready;
      // This capability also covers a failed launch. checkLobbyProgram
      // still requires an actual generation before sending verify-program.
      occupant.programCheck = occupant.ready && message.programCheck === true;
      if (message.ready) occupant.runtimeGeneration = generation;
      occupant.readyVersion = occupant.ready ? room.lobby.settingsVersion : 0;
      broadcastLobby(room);
      if (occupant.ready && !wasReady) sendRoomMessage(room, JSON.stringify({type: 'room-action', action: 'ready'}));
      return;
    }
    if (message.type === 'settings') {
      if (seat !== 0) {
        sendLobby(socket, { type: 'error', error: '只有 P1 可以修改房间设置' });
        return;
      }
      if (room.lobby.phase !== 'lobby') {
        sendLobby(socket, { type: 'state', room: lobbySnapshot(room) });
        return;
      }
      if(message.th19Rules!==undefined&&(!room.multiplayer?.versusRules||!validTh19VersusRules(message.th19Rules))){sendLobby(socket,{type:'error',error:'invalid TH19 versus rules'});return;}
      const th19Rules=message.th19Rules??room.lobby.th19Rules;
      const playerCount = Number(message.playerCount);
      if (!validPlayerCount(room.multiplayer, playerCount)) {
        sendLobby(socket, { type: 'error', error: 'invalid player count' });
        return;
      }
      const difficultyMax = Math.max(0, (room.multiplayer?.difficulties?.length ?? 6) - 1);
      const difficulty = Math.max(0, Math.min(difficultyMax, Number(message.difficulty) || 0));
      if(!validInitialStock(room.multiplayer?.initialStock,message)){
        sendLobby(socket,{type:'error',error:'invalid initial stock'});return;
      }
      const initialSpares=message.initialSpares??room.lobby.initialSpares,initialBombs=message.initialBombs??room.lobby.initialBombs;
      if (
        message.chapterThreshold !== undefined &&
        (!room.multiplayer?.chapterReward || !validTh15ChapterThreshold(message.chapterThreshold))
      ) {
        sendLobby(socket, {
          type: "error",
          error: "invalid chapter reward threshold",
        });
        return;
      }
      const chapterThreshold = room.multiplayer?.chapterReward
        ? (message.chapterThreshold ??
          (playerCount !== room.lobby.playerCount
            ? defaultTh15ChapterThreshold(playerCount)
            : room.lobby.chapterThreshold))
        : undefined;
      const visibility =
        message.visibility === 'private' || message.visibility === 'public'
          ? message.visibility
          : room.lobby.visibility;
      const disableCheatMovement =
        typeof message.disableCheatMovement === 'boolean'
          ? message.disableCheatMovement
          : room.lobby.disableCheatMovement;
      if(message.reworkPoFV !== undefined && (!room.id.startsWith('th09mp-') || typeof message.reworkPoFV !== 'boolean')){
        sendLobby(socket,{type:'error',error:'invalid ReworkPoFV setting'});return;
      }
      const reworkPoFV=message.reworkPoFV ?? room.lobby.reworkPoFV;
      if(message.disableLocalChargePriority !== undefined &&
         (!room.id.startsWith('th09mp-') || typeof message.disableLocalChargePriority !== 'boolean')){
        sendLobby(socket,{type:'error',error:'invalid local charge priority setting'});return;
      }
      const disableLocalChargePriority=message.disableLocalChargePriority ?? room.lobby.disableLocalChargePriority;
      if(message.disableFocus!==undefined&&(!(room.id.startsWith('th02mp-')||room.id.startsWith('th03mp-'))||typeof message.disableFocus!=='boolean')){sendLobby(socket,{type:'error',error:'invalid focus rule'});return;}
      const disableFocus=message.disableFocus??room.lobby.disableFocus;
      if(message.rapidFire!==undefined&&(!room.id.startsWith('th02mp-')||typeof message.rapidFire!=='boolean')){sendLobby(socket,{type:'error',error:'invalid rapid fire rule'});return;}
      const rapidFire=message.rapidFire??room.lobby.rapidFire;
      if(message.showHitboxes!==undefined&&(!room.id.startsWith('th03mp-')||typeof message.showHitboxes!=='boolean')){sendLobby(socket,{type:'error',error:'invalid hitbox rule'});return;}
      const showHitboxes=message.showHitboxes??room.lobby.showHitboxes;
      if(message.ballCount!==undefined && (!room.id.startsWith('th01mp-') || ![1,2,3,4,6,8,9].includes(message.ballCount))){sendLobby(socket,{type:'error',error:'invalid ball count'});return;}
      const ballCount=message.ballCount??room.lobby.ballCount;
      if (message.unrated !== undefined && (!room.id.startsWith('th09mp-') || typeof message.unrated !== 'boolean')) {sendLobby(socket,{type:'error',error:'invalid rating setting'});return;}
      const unrated = message.unrated ?? room.lobby.unrated;
      if(message.randomCirnoPalette!==undefined&&(typeof room.lobby.randomCirnoPalette!=='boolean'||typeof message.randomCirnoPalette!=='boolean')){
        sendLobby(socket,{type:'error',error:'invalid Cirno palette setting'});return;
      }
      if(message.freezeMotivationMultiplier!==undefined&&(room.lobby.freezeMotivationMultiplier===undefined||![2.5,2,1,0.75,0.5].includes(message.freezeMotivationMultiplier))){
        sendLobby(socket,{type:'error',error:'invalid TH128 freeze motivation multiplier'});return;
      }
      const randomCirnoPalette=message.randomCirnoPalette??room.lobby.randomCirnoPalette;
      const freezeMotivationMultiplier=message.freezeMotivationMultiplier??room.lobby.freezeMotivationMultiplier;
      const modesSupported = room.multiplayer?.gameplay === 'cooperative' && room.multiplayer.challengeMode !== false;
      const challengeMode =
        modesSupported &&
        (typeof message.challengeMode === 'boolean'
          ? message.challengeMode
          : room.lobby.challengeMode);
      if (message.challengeKeepBullets !== undefined &&
          (typeof message.challengeKeepBullets !== 'boolean' || room.multiplayer?.challengeKeepBullets !== true)) {
        sendLobby(socket, {type:'error', error:'invalid challenge bullet clearing setting'});
        return;
      }
      const challengeKeepBullets = challengeMode && (message.challengeKeepBullets ?? room.lobby.challengeKeepBullets);
      // Prank mode is temporarily unavailable for every product.
      const prankMode = false;
      room.lobby.visibility = visibility;
      if (
        (room.multiplayer?.versusRules&&JSON.stringify(room.lobby.th19Rules)!==JSON.stringify(th19Rules)) ||
        room.lobby.playerCount !== playerCount ||
        room.lobby.difficulty !== difficulty ||
        room.lobby.disableCheatMovement !== disableCheatMovement ||
        room.lobby.unrated !== unrated ||
        room.lobby.reworkPoFV !== reworkPoFV ||
        room.lobby.disableLocalChargePriority !== disableLocalChargePriority ||
        room.lobby.disableFocus !== disableFocus ||
        room.lobby.rapidFire !== rapidFire ||
        room.lobby.showHitboxes !== showHitboxes ||
        room.lobby.ballCount !== ballCount ||
        room.lobby.randomCirnoPalette !== randomCirnoPalette ||
        room.lobby.freezeMotivationMultiplier !== freezeMotivationMultiplier ||
        room.lobby.challengeMode !== challengeMode ||
        room.lobby.challengeKeepBullets !== challengeKeepBullets ||
        room.lobby.prankMode !== prankMode ||
        room.lobby.initialSpares !== initialSpares || room.lobby.initialBombs !== initialBombs ||
        (room.multiplayer?.chapterReward && room.lobby.chapterThreshold !== chapterThreshold)
      ) {
        invalidateLobbyReady(room);
        if(room.multiplayer?.versusRules)room.lobby.th19Rules=[...th19Rules];
        room.lobby.disableCheatMovement = disableCheatMovement;
        if(room.id.startsWith('th03mp-')){room.lobby.disableFocus=disableFocus;room.lobby.showHitboxes=showHitboxes;}
        room.lobby.unrated = unrated;
        if(room.id.startsWith('th09mp-'))room.lobby.disableLocalChargePriority=disableLocalChargePriority;
        if(room.id.startsWith('th09mp-'))room.lobby.reworkPoFV=reworkPoFV;
        if(room.id.startsWith('th02mp-')){room.lobby.disableFocus=disableFocus;room.lobby.rapidFire=rapidFire;}
        if(room.id.startsWith('th01mp-'))room.lobby.ballCount=ballCount;
        if(randomCirnoPalette!==undefined)room.lobby.randomCirnoPalette=randomCirnoPalette;
        if(freezeMotivationMultiplier!==undefined)room.lobby.freezeMotivationMultiplier=freezeMotivationMultiplier;
        room.lobby.challengeMode = challengeMode;
        room.lobby.challengeKeepBullets = challengeKeepBullets;
        room.lobby.prankMode = prankMode;
        if(room.multiplayer?.initialStock){room.lobby.initialSpares=initialSpares;room.lobby.initialBombs=initialBombs;}
        if (room.multiplayer?.chapterReward) room.lobby.chapterThreshold = chapterThreshold;
        room.lobby.playerCount = playerCount;
        room.lobby.difficulty = difficulty;
        for (let index = playerCount; index < room.lobby.seats.length; index++)
          room.lobby.seats[index] = null;
      }
      broadcastLobby(room);
      return;
    }
    if (message.type === 'timing-result') {
      const timing = parseMeasuredNetplayTiming(message.timing);
      const timingPolicy = multiplayerInputTimingPolicy(room.multiplayer);
      if (
        seat !== 0 ||
        !timingPolicy.measuredStartup ||
        (!timingPolicy.rollback && timing?.adonisMode !== 1) ||
        room.lobby.phase === 'lobby' ||
        message.serial !== room.lobby.startSerial ||
        !timing ||
        timing.route === 'spectator' ||
        timing.adonisMode !== room.lobby.adonisMode ||
        timing.automatic !== room.lobby.inputDelayAuto ||
        timing.predictionReserve !==
          (timing.adonisMode === 2
            ? resolveAdonisPredictionReserve(
                timing.fullDelay,
                room.lobby.predictionReserve,
                timing.automatic,
              )
            : 0) ||
        (!timing.automatic && timing.inputDelay !== room.lobby.inputDelay)
      ) {
        sendLobby(socket, { type: 'error', error: 'invalid measured timing result' });
        return;
      }
      if (room.lobby.timing && JSON.stringify(room.lobby.timing) !== JSON.stringify(timing)) {
        sendLobby(socket, { type: 'error', error: 'measured timing is immutable for this run' });
        return;
      }
      // Display only: native peers have already committed this choice. This
      // message neither configures their cores nor changes a live D queue.
      room.lobby.timing = timing;
      room.lobby.inputDelay = timing.inputDelay;
      broadcastLobby(room);
      return;
    }
    if (message.type === 'start') {
      if (seat !== 0) {
        sendLobby(socket, { type: 'error', error: '只有 P1 可以开始游戏' });
        return;
      }
      if (room.lobby.phase !== 'lobby') {
        sendLobby(socket, { type: 'state', room: lobbySnapshot(room) });
        return;
      }
      const activeSeats = room.lobby.seats.slice(0, room.lobby.playerCount);
      const runtimeGeneration = activeSeats.find(entry => entry?.runtimeGeneration)?.runtimeGeneration;
      if (runtimeGeneration && activeSeats.some(entry => entry?.runtimeGeneration !== runtimeGeneration)) {
        sendLobby(socket, {type:'error', code:'runtime-version', error:'无法确认联机行为协议一致，请各方检查游戏运行包后重新准备。'});
        return;
      }
      if (
        room.lobby.disableCheatMovement &&
        activeSeats.some(
          (entry) => entry && !['touch', 'joystick', 'joystick-free'].includes(entry.movementMode),
        )
      ) {
        sendLobby(socket, { type: 'error', error: '仍有玩家需要调整不限速移动方式' });
        return;
      }
      if (
        activeSeats.some(
          (entry) =>
            !entry ||
            !room.lobbyClients.has(entry.clientId) ||
            !entry.ready ||
            (entry.resource && entry.resource.status !== 'ready') ||
            entry.readyVersion !== room.lobby.settingsVersion,
        )
      ) {
        sendLobby(socket, { type: 'error', error: '仍有玩家未在线、未入座或未对当前设置准备' });
        return;
      }
      const inputDelay = message.inputDelay === undefined ? 0 : Number(message.inputDelay);
      const adonisMode = message.adonisMode === undefined ? 0 : Number(message.adonisMode);
      const inputDelayAuto = message.inputDelayAuto ?? false;
      const predictionReserve = message.predictionReserve ?? 2;
      const timingPolicy = multiplayerInputTimingPolicy(room.multiplayer);
      const adonisSupported = timingPolicy.measuredStartup;
      const configurablePredictionLimit = room.multiplayer?.inputTiming?.sendPredictionLimit;
      const predictionLimit =
        configurablePredictionLimit != null
          ? message.predictionLimit === undefined
            ? configurablePredictionLimit
            : Number(message.predictionLimit)
          : room.lobby.predictionLimit;
      if (
        !Number.isInteger(adonisMode) ||
        adonisMode < 0 ||
        adonisMode > 2 ||
        typeof inputDelayAuto !== 'boolean' ||
        (inputDelayAuto && (!adonisSupported || !adonisMode || inputDelay !== 0)) ||
        !Number.isInteger(predictionReserve) ||
        predictionReserve < 1 ||
        predictionReserve > 2 ||
        (message.predictionReserve !== undefined && !adonisSupported) ||
        (adonisMode === 1 && !room.multiplayer?.inputTiming) ||
        (adonisMode === 2 && !adonisSupported) ||
        (room.multiplayer?.inputTiming?.runtimeTiming && inputDelay !== 0) ||
        (!timingPolicy.rollback &&
          (adonisMode !== 1 ||
            (message.predictionLimit !== undefined && message.predictionLimit !== 0))) ||
        !Number.isInteger(inputDelay) ||
        inputDelay < 0 ||
        inputDelay > timingPolicy.manualDelayLimit ||
        (configurablePredictionLimit != null &&
          (!Number.isInteger(predictionLimit) ||
            predictionLimit < (timingPolicy.rollback ? 1 : 0) ||
            predictionLimit > configurablePredictionLimit))
      ) {
        sendLobby(socket, { type: 'error', error: 'invalid input timing' });
        return;
      }
      checkLobbyProgram(room, activeSeats, runtimeGeneration, () => {
        const rollback = !!room.multiplayer && timingPolicy.rollback && adonisMode !== 1;
        room.lobby.inputDelay = rollback ? 0 : inputDelay;
        room.lobby.adonisMode = rollback ? 0 : adonisMode;
        room.lobby.inputDelayAuto = rollback ? false : inputDelayAuto;
        room.lobby.predictionReserve = predictionReserve;
        room.lobby.timing = null;
        if (room.multiplayer?.inputTiming?.fixedStartPrediction) room.lobby.predictionLimit = rollback ? timingPolicy.predictionLimit : 0;
        else if (configurablePredictionLimit != null) room.lobby.predictionLimit = predictionLimit;
        startLobbyRun(room, activeSeats, runtimeGeneration);
      });
      return;
    }
    sendLobby(socket, { type: 'error', error: 'unknown lobby message' });
  });

  socket.on('close', (code, reason) => {
    if (room.lobbyClients.get(clientId) === socket) {
      room.lobbyClients.delete(clientId);
      if (lobbySeatOf(room, clientId) >= 0) cancelProgramCheck(room);
      if (lobbySeatOf(room, clientId) >= 0)
        finishRestartVote(room, room.runs.get(String(room.lobby.startSerial)), 'cancelled');
      listenTogether?.disconnect(room, clientId);
      const spectatorChanged = room.lobby.spectators.delete(clientId);
      const deliberateLeave = code === 1000 && String(reason || '') === 'leave room';
      if (deliberateLeave) {
        roomDirectory.depart(clientId, socket);
        const seatChanged = clearLobbySeat(room, clientId);
        if (seatChanged) invalidateLobbyReady(room);
        if (seatChanged || spectatorChanged) broadcastLobby(room);
      } else if (lobbySeatOf(room, clientId) >= 0) {
        if (code === 1000 && String(reason) === 'page hidden') resetParticipantReady(room, clientId);
        reserveRoomRole(room, clientId);
        // Keep the seat visible during a short network transition. Clients can
        // show it as reconnecting instead of presenting an empty room.
        broadcastLobby(room);
      } else if (spectatorChanged) {
        broadcastLobby(room);
      }
    }
    console.log(`LOBBY LEAVE room=${roomId} client=${clientId}`);
    maybeDeleteRoom(roomId, room);
  });
  socket.on('error', (error) => {
    console.error(`LOBBY SOCKET room=${roomId} client=${clientId} ${error.message}`);
  });
}

function handleSpectatorConnection(socket, roomId, runId, spectatorId, playerCount) {
  const room = rooms.get(roomId);
  const run = room?.runs.get(runId);
  if (
    !room ||
    !run ||
    run.spectatorHistoryUnavailable ||
    run.playerCount !== playerCount ||
    !run.admittedSpectators.has(spectatorId)
  ) {
    console.log(`SPECTATOR DENY room=${roomId} run=${runId} historyUnavailable=${!!run?.spectatorHistoryUnavailable} admitted=${!!run?.admittedSpectators.has(spectatorId)} stream=${!!run?.spectatorPc98} admissionOpen=${!!run?.spectatorAdmissionOpen} ended=${!!run?.spectatorPc98?.ended} pending=${run?.spectatorPc98?.pendingMatch} stopped=${!!run?.spectatorStopped}`);
    socket.close(1008, 'spectator was not admitted within the join window');
    return;
  }
  if (run.claimedSpectators.has(spectatorId)) {
    socket.close(1008, 'spectators cannot reconnect midgame');
    return;
  }
  run.claimedSpectators.add(spectatorId);
  run.spectatorClients.set(spectatorId, socket);
  if (run.spectatorSession) sendSignal(socket, run.spectatorSession);
  sendSpectatorReplayFile(socket,run);
  if (run.spectatorTimeline) {
    // Ordered bounded replay, then live delivery. Live packets remain in the
    // same retained tape until the replay cursor catches its append frontier.
    socket.spectatorReplaying = true;
    const pc98Replay=!!run.spectatorPc98;
    const replayEpoch = socket.spectatorReplayEpoch || 0;
    if(run.spectatorPc98){socket.spectatorQueuedPc98=[];socket.spectatorQueuedPc98Bytes=0;}
    let index = 0,
      blockedAt = 0,
      history = run.spectatorPc98?.pendingMatch ? null : run.spectatorPc98 ? [...run.spectatorHistory] : run.spectatorHistory,
      pc98Bootstrap = history !== null ? run.spectatorPc98?.bootstrap() : null;
    socket.spectatorSnapshotPending=history===null;
    const replay = () => {
      if (
        socket.readyState !== WebSocket.OPEN ||
        (socket.spectatorReplayEpoch || 0) !== replayEpoch ||
        run.spectatorStopped ||
        run.spectatorClients.get(spectatorId) !== socket
      )
        return;
      if(history===null){
        if(run.spectatorPc98?.pendingMatch){socket.spectatorReplayTimer=setTimeout(replay,50);return;}
        history=[...run.spectatorHistory];pc98Bootstrap=run.spectatorPc98?.bootstrap();socket.spectatorSnapshotPending=false;
      }
      if (socket.bufferedAmount > 64 * 1024) {
        blockedAt ||= Date.now();
        if (Date.now() - blockedAt > 15000) {
          socket.close(1008, 'spectator history too slow');
          return;
        }
        socket.spectatorReplayTimer = setTimeout(replay, 10);
        return;
      }
      blockedAt = 0;
      // Mark the end of the fixed snapshot before draining the live queue.
      // The viewer can now start even while the host keeps appending packets.
      if (index >= history.length && pc98Bootstrap) {
        if (!sendSpectatorPayload(socket, pc98Bootstrap, roomId, runId, spectatorId)) return;
        pc98Bootstrap = null;
      }
      if (index >= history.length && pc98Replay && socket.spectatorQueuedPc98?.length){
        history=socket.spectatorQueuedPc98.splice(0);socket.spectatorQueuedPc98Bytes=0;index=0;
      } else if (index >= history.length && history !== run.spectatorHistory && !pc98Replay) {
        history = run.spectatorStages ? socket.spectatorQueuedStages?.shift() : run.spectatorHistory;
        if (!history) {socket.close(1011, 'spectator stage history gap'); return;}
        index = 0;
      }
      const first = history[index];
      if (!first) {
        if (run.spectatorStages && !sendSpectatorPayload(socket, run.spectatorStages.bootstrap(), roomId, runId, spectatorId)) return;
        socket.spectatorReplaying = false;
        return;
      }
      if (run.spectatorStages || pc98Replay || run.th075Spectator) {
        // Keep packets individually decodable and yield after a bounded burst,
        // rather than waiting for a timer between every checkpoint chunk.
        for (let sent = 0; sent < 64 && history[index] && socket.bufferedAmount <= 64 * 1024; ++sent)
          if(history[index].metadata){sendSignal(socket,history[index++].metadata);}
          else if (!sendSpectatorPayload(socket, history[index++], roomId, runId, spectatorId)) return;
        socket.spectatorReplayTimer = setTimeout(replay, 0);
        return;
      }
      const batch = [first];
      index++;
      if (!run.spectatorPc98 && (first.length === 46 || first.length === 126))
        while (batch.length < 64 && history[index]?.length === first.length) batch.push(history[index++]);
      if (!sendSpectatorPayload(socket, Buffer.concat(batch), roomId, runId, spectatorId)) return;
      socket.spectatorReplayTimer = setTimeout(replay, 0);
    };
    replay();
  } else
    for (const payload of run.spectatorHistory) {
      if (!sendSpectatorPayload(socket, payload, roomId, runId, spectatorId)) break;
    }
  if (!hasPendingSpectators(run)) clearSpectatorHistory(run);
  console.log(`SPECTATOR JOIN room=${roomId} run=${runId} client=${spectatorId}`);
  socket.on('message', () => socket.close(1008, 'spectators are receive-only'));
  socket.on('close', () => {
    if (socket.spectatorReplayTimer) clearTimeout(socket.spectatorReplayTimer);
    if (run.spectatorTimeline && run.spectatorClients.get(spectatorId) === socket)
      run.claimedSpectators.delete(spectatorId);
    if (run.spectatorClients.get(spectatorId) === socket) run.spectatorClients.delete(spectatorId);
    console.log(`SPECTATOR LEAVE room=${roomId} run=${runId} client=${spectatorId}`);
    maybeDeleteRun(room, runId, run);
    maybeDeleteRoom(roomId, room);
  });
  socket.on('error', (error) => {
    console.error(
      `SPECTATOR SOCKET room=${roomId} run=${runId} client=${spectatorId} ${error.message}`,
    );
  });
}

function releaseMemberTransports(roomId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const run of room.runs.values()) {
    const player = run.lobbyClientIds?.indexOf(clientId) ?? -1;
    if (player >= 0) {
      (run.releasedPlayers ??= new Set()).add(player);
      finishRestartVote(room, run, 'cancelled');
      run.clients.get(player)?.close(4008, 'membership released');
      run.signalClients.get(player)?.close(4008, 'membership released');
    }
    run.admittedSpectators.delete(clientId);
    run.spectatorClients.get(clientId)?.close(4008, 'membership released');
  }
}

const servePlaylist = listenTogether ? createNetEasePlaylistHandler() : null;
const httpServer = createServer((request, response) => {
  if (servePlaylist && request.url?.startsWith('/_eagler/netease-playlist?')) {
    void servePlaylist(request, response);
    return;
  }
  response.writeHead(426, {'content-type': 'text/plain'});
  response.end('Upgrade Required');
});
const server = new WebSocketServer({
  server: httpServer,
  perMessageDeflate: false,
  maxPayload: RELAY_LIMITS.messageBytes,
  verifyClient(info, done) {
    const allowed = abuseGuard.allowHandshake(
      relayClientAddress(info.req, abuseConfig.trustedProxies),
    );
    done(allowed, allowed ? undefined : 429, allowed ? undefined : 'Too Many Requests');
  },
});
const abuseMaintenance = setInterval(() => abuseGuard.sweep(), 60_000);
abuseMaintenance.unref();
const roomDirectory = createRoomDirectory({
  roomNames: !!nicknameService,
  publicNames: !!nicknameService,
  publicTrack: listenTogether?.publicTrack,
  publicProfile: publicRoomProfile,
  rooms,
  clearSeat: clearLobbySeat,
  invalidateReady: invalidateLobbyReady,
  broadcast: broadcastLobby,
  maybeDelete: maybeDeleteRoom,
  releaseTransports: releaseMemberTransports,
});
server.on('close', () => {
  void nicknameService?.close();
  roomDirectory.close();
  clearInterval(abuseMaintenance);
  for (const room of rooms.values()) {
    lobbyBroadcaster.clear(room);
    listenTogether?.close(room);
  }
});

server.on('connection', (socket, request) => {
  socket.relayAddress = relayClientAddress(request, abuseConfig.trustedProxies);
  if (!abuseGuard.trackSocket(socket.relayAddress, socket)) {
    socket.close(4008, 'connection limit');
    return;
  }
  roomDirectory.track(socket);
  const url = new URL(request.url || '/', `ws://${request.headers.host || 'localhost'}`);
  const memberId = url.searchParams.get('member') || '';
  if (url.searchParams.get('directory') === '1') {
    roomDirectory.connect(socket, /^[A-Za-z0-9_-]{8,64}$/.test(memberId) ? memberId : '');
    return;
  }
  if (url.searchParams.get('diagnostic') === '1') {
    handleDiagnosticConnection(socket);
    return;
  }
  const roomId = url.searchParams.get('room') || '';
  const roomCode = numericRoomCode(roomId);
  if (/^[A-Za-z0-9_-]{1,64}$/.test(roomId) &&
      !abuseGuard.allowRoomLookup(socket.relayAddress, roomCode || roomId)) {
    sendLobby(socket, { type: 'error', code: 'rate-limited', error: '房间查询过于频繁，请稍后再试。' });
    socket.close(1008, 'room lookup rate exceeded');
    return;
  }
  const runId = url.searchParams.get('run') || '0';
  const lobbyClient = url.searchParams.get('lobby') || '';
  const meshSignal = !lobbyClient && !url.searchParams.get('spectator') &&
    url.searchParams.get('signal') === '1' && url.searchParams.get('players') === '3' &&
    url.searchParams.get('rtcWaitReconnect') === '1';
  // A reconnecting native transport can read the message but not the
  // WebSocket close code. Never reveal the outcome to a rejected member.
  function rejectRun(reason) {
    if (meshSignal) sendSignal(socket, {type:'route-error', error:'Room session unavailable'});
    socket.close(1008, reason);
  }
  // Check before redirects, handoffs, seat recovery or implicit creation.
  // Fresh invitations resolve by code. Recovery is bound to one room lifetime.
  const expectedRoom = url.searchParams.get('roomInstance');
  if (expectedRoom !== null && rooms.get(roomCodes.get(roomCode) ?? roomId)?.roomInstance !== expectedRoom) {
    if (lobbyClient) rejectUnavailableRoom(socket, 'join');
    else rejectRun('room unavailable');
    return;
  }
  if (/^[A-Za-z0-9_-]{1,64}$/.test(roomId) && /^[A-Za-z0-9_-]{8,64}$/.test(lobbyClient)) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(memberId) || memberId === lobbyClient) {
      socket.close(1008, 'private member identity required');
      return;
    }
    if (url.searchParams.get('intent') === 'handoff') {
      acceptRoomHandoff(socket,roomId,lobbyClient,memberId);
      return;
    }
    handleLobbyConnection(socket, roomId, lobbyClient, memberId, url.searchParams.get('intent'), {
      resetReady: url.searchParams.get('resetReady') === '1',
      visibility: url.searchParams.get('visibility'),
      disableCheatMovement: url.searchParams.get('disableCheatMovement') === '1',
      unrated: url.searchParams.get('unrated') === '1',
      disableLocalChargePriority: url.searchParams.get('disableLocalChargePriority') !== '0',
      reworkPoFV: url.searchParams.get('reworkPoFV') === '1',
      disableFocus: url.searchParams.has('disableFocus') ? url.searchParams.get('disableFocus') === '1' : undefined,
      rapidFire: url.searchParams.get('rapidFire') !== '0',
      showHitboxes: url.searchParams.get('showHitboxes') === '1',
      ballCount: url.searchParams.has('ballCount') ? Number(url.searchParams.get('ballCount')) : undefined,
      initialSpares: url.searchParams.has('initialSpares') ? Number(url.searchParams.get('initialSpares')) : undefined,
      initialBombs: url.searchParams.has('initialBombs') ? Number(url.searchParams.get('initialBombs')) : undefined,
      th19Rules: url.searchParams.has('th19Rules') ? (()=>{try{return JSON.parse(url.searchParams.get('th19Rules'));}catch{return null;}})() : undefined,
      chapterThreshold: url.searchParams.has('chapterThreshold')
        ? Number(url.searchParams.get('chapterThreshold'))
        : undefined,
      challengeMode: url.searchParams.get('challengeMode') === '1',
      challengeKeepBullets: url.searchParams.get('challengeKeepBullets') === '1',
      prankMode: url.searchParams.get('prankMode') === '1',
      playerCount: Number(url.searchParams.get('players')),
      difficulty: url.searchParams.has('difficulty')
        ? Number(url.searchParams.get('difficulty'))
        : undefined,
    });
    return;
  }
  if (roomCodes.has(roomCode) && roomCodes.get(roomCode) !== roomId) {
    rejectRun('room product changed');
    return;
  }
  const existingRoom = rooms.get(roomId);
  const existingRun = existingRoom?.runs.get(runId) ??
    (existingRoom && String(existingRoom.lobby.startSerial) === runId ? existingRoom.abandonment : null);
  if (meshSignal && (!existingRun?.memberIds || String(existingRoom.lobby.startSerial) !== runId ||
      (existingRun.abandonedBy === undefined && (existingRun.ended || existingRoom.lobby.phase === 'lobby'))))
    return rejectRun('run unavailable');
  if (existingRun?.runtimeGeneration && url.searchParams.get('runtimeGeneration') !== existingRun.runtimeGeneration) {
    rejectRun('runtime version mismatch');
    return;
  }
  // A spectator who stayed in the lobby can join after the initial grace
  // window once the confirmed PC-98 stream is available.
  const lateSpectator=url.searchParams.get('spectator');
  if(lateSpectator&&existingRun?.spectatorPc98&&existingRun.spectatorAdmissionOpen&&
    existingRoom.lobby.spectators.has(lateSpectator)&&existingRoom.lobbyClients.has(lateSpectator)&&
    memberId&&roomDirectory.memberIdFor(roomId,lateSpectator)===memberId){
    existingRun.admittedSpectators.add(lateSpectator);existingRun.memberIds.set(lateSpectator,memberId);
  }
  if (
    existingRun?.memberIds ||
    existingRoom?.lobbyClients.size ||
    existingRoom?.lobby.seats.some(Boolean)
  ) {
    const clientId =
      url.searchParams.get('spectator') ||
      existingRun?.lobbyClientIds?.[Number(url.searchParams.get('player'))];
    if (
      !memberId ||
      !clientId ||
      existingRun?.memberIds?.get(clientId) !== memberId ||
      roomDirectory.memberIdFor(roomId, clientId) !== memberId ||
      (meshSignal && (existingRoom.lobby.seats[Number(url.searchParams.get('player'))]?.clientId !== clientId ||
        existingRun.returnedLobbyClients?.has(clientId)))
    ) {
      rejectRun('run membership required');
      return;
    }
  }
  const spectator = url.searchParams.get('spectator') || '';
  const multiplayer = multiplayerPolicyForRoomId(roomId);
  const defaultCount = defaultPlayerCount(multiplayer);
  const spectatorPlayerCount = Number.parseInt(
    url.searchParams.get('players') || String(defaultCount),
    10,
  );
  if (spectator) {
    if (
      !/^[A-Za-z0-9_-]{1,64}$/.test(roomId) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(runId) ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(spectator) ||
      !validPlayerCount(multiplayer, spectatorPlayerCount)
    ) {
      socket.close(1008, 'invalid spectator');
      return;
    }
    handleSpectatorConnection(socket, roomId, runId, spectator, spectatorPlayerCount);
    return;
  }
  const player = Number.parseInt(url.searchParams.get('player') || '-1', 10);
  const playerCount = Number.parseInt(url.searchParams.get('players') || String(defaultCount), 10);
  const signaling = url.searchParams.get('signal') === '1';
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(roomId) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(runId) ||
    !Number.isInteger(player) ||
    player < 0 ||
    player >= playerCount ||
    !validPlayerCount(multiplayer, playerCount)
  ) {
    socket.close(1008, 'invalid room or player');
    return;
  }

  // A missing peer can reconnect even after the final transport was retired.
  // Repeat the terminal signal without reopening the route or gameplay.
  if (existingRun?.abandonedBy !== undefined) {
    if (signaling && player !== existingRun.abandonedBy && !existingRun.releasedPlayers?.has(player) &&
        playerCount === existingRun.lobbyClientIds.length)
      sendSignal(socket, {type:'peer-disconnected', from:existingRun.abandonedBy});
    socket.close(1008, 'run already ended');
    return;
  }
  if (signaling) {
    socket.nativeUdp = url.searchParams.get('nativeUdp') === '1';
    socket.udpSwitch = url.searchParams.get('udpSwitch') === '1';
    socket.rtcStartup = url.searchParams.get('rtcStartup') === '1';
    socket.rtcKeepPrimary = socket.rtcStartup && url.searchParams.get('rtcKeepPrimary') === '1';
    const iceChoice = url.searchParams.get('rtcRoute');
    socket.hasInitialIceChoice = ['auto','direct','swarm','turn'].includes(iceChoice);
    socket.initialIceChoice = socket.hasInitialIceChoice ? iceChoice : 'auto';
    socket.onDemandTurn = socket.rtcStartup && socket.initialIceChoice === 'auto' && url.searchParams.get('rtcTurnOnDemand') === '1';
    void handleSignalConnection(socket, roomId, runId, player, playerCount).catch(() => socket.close(1011, 'signaling unavailable'));
    return;
  }

  const room = getRoom(roomId, socket);
  if (!room) return;
  const run = getRun(room, runId);
  if (run.ended) {
    socket.close(1008, 'run already ended');
    return;
  }
  if (run.clients.has(player)) {
    socket.close(1008, 'player slot already occupied');
    return;
  }
  if (run.releasedPlayers?.has(player)) {
    socket.close(4008, 'membership released');
    return;
  }
  if (run.playerCount && run.playerCount !== playerCount) {
    socket.close(1008, 'player count mismatch');
    return;
  }
  // Relay fallback must establish its own stream size without signaling.
  run.playerCount = playerCount;
  run.clients.set(player, socket);
  if (roomId.startsWith('th09mp-') && run.memberIds && url.searchParams.get('th09MatchReport') === '1')
    sendSignal(socket, {type:'th09-match-report'});
  console.log(`JOIN room=${roomId} run=${runId} player=${player} peers=${run.clients.size}`);
  maybeResolveRoute(roomId, runId, room, run);

  const acceptGameplay = createRelayMessageGate({
    maxBytes: RELAY_LIMITS.gameplayBytes,
    messagesPerSecond: 600,
    bytesPerSecond: 512 * 1024,
  });
  // Sparse cooperative stage owners can exceed the ordinary 16 KiB input
  // packet cap. Their optional lane has its own bounded byte/message budget.
  const acceptStageInitializer = createRelayMessageGate({
    maxBytes: RELAY_LIMITS.messageBytes,
    messagesPerSecond: 10,
    bytesPerSecond: 256 * 1024,
  });
  const acceptReplayFile=createRelayMessageGate(replayFileAdmission);
  const acceptPc98Spectator=createRelayMessageGate({maxBytes:RELAY_LIMITS.gameplayBytes,messagesPerSecond:120,bytesPerSecond:512*1024});
  socket.on('message', (data, isBinary) => {
    if(isBinary&&data[0]===0xe9){
      if(player!==0||run.clients.get(player)!==socket||!run.spectatorNativeReplay)return;
      if(acceptReplayFile(data.byteLength))return;
      const replay=run.spectatorNativeReplay;
      if(replay.accept(data)&&replay.complete){
        for(const viewer of run.spectatorClients.values())sendSpectatorReplayFile(viewer,run);
      }
      return;
    }
    const marker = COOPERATIVE_SPECTATOR_MARKERS[roomId.split('-')[0]];
    const stageInitializer = isBinary && player === 0 && marker !== undefined &&
      data.length >= 9 && data[0] === 0xe8 && data[1] === 69 && data[2] === marker &&
      data[3] === 83 && data[4] === 86 && data[5] === 1 && data[6] === 1;
    const pc98Lane=isBinary&&player===0&&run.clients.get(player)===socket&&isPc98SpectatorRoom(roomId)&&data.length>=5&&data[0]===0xe8&&data[1]===0x50&&data[2]===0x39&&data[3]===0x38&&data[4]===0x53;
    if(pc98Lane){if(acceptPc98Spectator(data.byteLength)){stopSpectatorStream(run);delete run.spectatorPc98;return;}}
    else if (!acceptRelayMessage(socket, data, stageInitializer ? acceptStageInitializer : acceptGameplay)) return;
    if (!isBinary) {
      let message; try { message = JSON.parse(String(data)); } catch {}
      if (message?.type === 'restart-request') {
        if (run.clients.get(player) === socket)
          handleRestartVote(room, run.lobbyClientIds?.[player], player, {type: 'restart-request', serial: Number(runId)});
        return;
      }
      if (roomId.startsWith('th09mp-') && message?.type === 'th09-match') {
        if (run.clients.get(player) === socket) acceptTh09PlayerReport(room, run, runId, player, message);
        return;
      }
      if (competitionForProduct(roomId) && (message?.type === 'th09-replay-saved'||message?.type==='competition-replay-saved')) {
        if (run.clients.get(player) === socket) announceReplay(room, run, message);
        return;
      }
      if (player === 0 && run.clients.get(player) === socket && message?.type === 'spectator-session' &&
          beginCooperativeSpectatorSession(roomId, runId, room, run, message)) return;
      socket.close(1003, 'binary frames only');
      return;
    }
    if (run.abandonedBy !== undefined) return;
    const incoming = data;
    if (incoming.length >= 2 && incoming[0] === 0xe8) {
      if (
        player === 0 &&
        run.clients.get(player) === socket &&
        incoming.equals(Buffer.from([0xe8, 0x53, 0x54, 0x4f, 0x50, 1]))
      ) {
        stopHostSpectatorStream(roomId, runId, run, 'host-upload');
        return;
      }
      if (run.spectatorStopped) return;
      if (player !== 0 || run.clients.get(player) !== socket) return;
      const payload = incoming.subarray(1);
      if (acceptCooperativeSpectatorPayload(roomId, runId, room, run, payload)) return;
      if (acceptTh075SpectatorPayload(roomId, runId, room, run, payload)) return;
      if(pc98Lane&&payload.length>=4&&payload[0]===0x50&&payload[1]===0x39&&payload[2]===0x38&&payload[3]===0x53){
        try{
          if(payload[5]===1&&run.spectatorSession?.match){
            const header=JSON.parse(Buffer.from(payload.subarray(16)).toString('utf8'));
            if(header.game!=='03'||header.nativeMatch!==true||header.match!==run.spectatorSession.session||typeof header.initial!=='string'||header.initial.length>16000)
              throw Error('invalid PC98 match initializer');
          }
          const first=!run.spectatorPc98,stream=run.spectatorPc98||new Pc98SpectatorRelay(run.playerCount,{matchInitializers:/^th0[234]mp-/.test(roomId)}),kind=stream.accept(payload);
          if(run.spectatorGraceTimer){clearTimeout(run.spectatorGraceTimer);run.spectatorGraceTimer=null;}
          run.spectatorPc98=stream;run.spectatorTimeline=true;run.spectatorAdmissionOpen=!stream.ended&&!stream.pendingMatch;run.spectatorComplete=stream.ended;
          run.spectatorHistory=stream.history;run.spectatorHistoryBytes=stream.bytes;run.onSpectatorAvailabilityChange=()=>roomDirectory.changed();
          for(const [id,target] of run.spectatorClients){
            if(target.spectatorReplaying){
              if(target.spectatorSnapshotPending)continue;
              target.spectatorQueuedPc98Bytes=(target.spectatorQueuedPc98Bytes||0)+payload.length;
              if(target.spectatorQueuedPc98Bytes>128*1024*1024){target.close(1008,'spectator history too slow');continue;}
              (target.spectatorQueuedPc98??=[]).push(Buffer.from(payload));
              if(first)target.spectatorQueuedPc98.push(stream.bootstrap());
              continue;
            }
            if(sendSpectatorPayload(target,payload,roomId,runId,id)&&first)sendSpectatorPayload(target,stream.bootstrap(),roomId,runId,id);
          }
          if(first||kind===3||kind===6||kind===7){broadcastLobby(room);roomDirectory.changed();}
          if((first||kind===6)&&run.spectatorAdmissionOpen&&room.lobby.phase!=='lobby'&&String(room.lobby.startSerial)===runId)for(const id of room.lobby.spectators.keys()){
            const lobby=room.lobbyClients.get(id);if(!lobby||run.spectatorClients.has(id))continue;
            if(!first&&run.admittedSpectators.has(id))continue;
            run.admittedSpectators.add(id);run.memberIds.set(id,roomDirectory.memberIdFor(roomId,id));
            sendLobby(lobby,{type:'spectator-start',serial:room.lobby.startSerial,room:lobbySnapshot(room)});
          }
        }catch(error){console.log(`PC98 SPECTATOR STOP room=${roomId} run=${runId} ${error.message}`);stopSpectatorStream(run);delete run.spectatorPc98;}
        return;
      }
      if(acceptTh19SpectatorPayload(roomId,runId,room,run,payload))return;
      if (!run.spectatorAdmissionOpen && run.spectatorClients.size === 0 && !run.spectatorHistoryUnavailable) return;
      const th09Stream = roomId.startsWith('th09mp-') && run.playerCount === 2;
      const ending =
        th09Stream &&
        payload.length === 24 &&
        [84, 57, 83, 69, 1, 0, 2, 0].every((v, i) => payload[i] === v);
      const beginning =
        th09Stream &&
        ((payload.length === 74 && payload[4] === 1) || (payload.length === 102 && payload[4] === 2)) &&
        [84, 57, 66, 71].every((v, i) => payload[i] === v) &&
        payload[5] === 0 && payload[6] === 2 && payload[7] === 0;
      const roundStart =
        th09Stream &&
        payload.length === 28 &&
        [84, 57, 82, 68, 1, 0, 2, 0].every((v, i) => payload[i] === v);
      if (
        !ending &&
        !beginning &&
        !roundStart &&
        !isSpectatorFrameForRoom(roomId, payload, run.playerCount)
      )
        return;
      if (run.spectatorTimeline && payload.length === 40)
        run.spectatorTiming = Buffer.from(payload);
      if (beginning) {
        const frame = payload.readUInt32LE(8),
          build = payload.subarray(12, 24);
        if (
          frame < (run.spectatorNextFrame || 0) ||
          (run.spectatorBuild && !run.spectatorComplete && frame !== (run.spectatorNextFrame || 0)) ||
          (run.spectatorBuild && !run.spectatorBuild.equals(build))
        ) {
          stopSpectatorStream(run);
          return;
        }
        run.spectatorBuild ||= Buffer.from(build);
        run.spectatorNextFrame = frame;
        run.spectatorRound = 0;
        run.spectatorComplete = false;
        // A complete initializer permits bounded per-match history even when
        // the same player connections keep running through native Retry.
        run.spectatorHistory = run.spectatorTiming ? [run.spectatorTiming] : [];
        run.spectatorHistoryBytes = run.spectatorTiming?.length || 0;
        if (run.spectatorHistoryUnavailable) {
          run.spectatorHistoryUnavailable = false;
          run.spectatorAdmissionOpen = true;
          run.onSpectatorAvailabilityChange?.();
        }
      }
      if (th09Stream && (payload.length === 46 || payload.length === 126 || ending || roundStart)) {
        const frame = payload.readUInt32LE(8),
          build = payload.subarray(12, 24);
        if (
          frame !== (run.spectatorNextFrame || 0) ||
          (run.spectatorBuild && !run.spectatorBuild.equals(build))
        ) {
          stopSpectatorStream(run);
          return;
        }
        run.spectatorBuild ||= Buffer.from(build);
        if (roundStart) {
          const round = payload.readUInt32LE(24);
          if (run.spectatorComplete || round <= (run.spectatorRound || 0) || round > 1024) {
            stopSpectatorStream(run);
            return;
          }
          run.spectatorRound = round;
        } else if (ending) run.spectatorComplete = true;
        else {
          if (run.spectatorComplete) return;
          run.spectatorNextFrame = frame + 1;
        }
      }
      if (
        run.spectatorAdmissionOpen &&
        (run.spectatorTimeline || hasPendingSpectators(run)) &&
        !appendSpectatorHistory(
          run,
          payload,
          run.spectatorTimeline
            ? TH09_SPECTATOR_HISTORY_LIMITS
            : RELAY_LIMITS,
          th09Stream && run.spectatorTimeline ? closeTh09HistoryAdmission : stopSpectatorStream,
        )
      ) {
        if (run.spectatorStopped) return;
      }
      for (const [spectatorId, target] of run.spectatorClients)
        if (!target.spectatorReplaying)
          sendSpectatorPayload(target, payload, roomId, runId, spectatorId);
      if (beginning)
        for (const id of room.lobby.spectators.keys()) {
          const lobby = room.lobbyClients.get(id);
          if (lobby)
            sendLobby(lobby, {
              type: 'spectator-start',
              serial: room.lobby.startSerial,
              room: lobbySnapshot(room),
            });
        }
      return;
    }
    if (!allowGameplayRelayFallback && !room.multiplayer?.allowRelayFallback) return;
    let requestedPeer = null;
    let forwardedPayload = incoming;
    if (incoming.length >= 2 && incoming[0] === targetedEnvelopeMarker) {
      requestedPeer = incoming[1];
      forwardedPayload = incoming.subarray(2);
      if (
        !Number.isInteger(requestedPeer) ||
        requestedPeer < 0 ||
        requestedPeer >= playerCount ||
        requestedPeer === player
      ) {
        socket.close(1008, 'invalid relay target');
        return;
      }
    }
    for (const [peer, target] of run.clients) {
      if (peer === player || target.readyState !== WebSocket.OPEN) continue;
      if (requestedPeer != null && peer !== requestedPeer) continue;
      const key = `${roomId}:${runId}:${player}->${peer}`;
      const sequence = (run.forwardCounters.get(key) || 0) + 1;
      run.forwardCounters.set(key, sequence);
      const looksLikeNetplayInput =
        forwardedPayload.length >= 6 &&
        forwardedPayload[0] === 0x45 &&
        forwardedPayload[2] === 0x4e &&
        forwardedPayload[3] === 0x50 &&
        forwardedPayload[5] === 1;
      if (dropFirstInputPerEdge && looksLikeNetplayInput && !run.firstInputDropped.has(key)) {
        run.firstInputDropped.add(key);
        continue;
      }
      if (
        looksLikeNetplayInput &&
        dropInputLatestFrom >= 0 &&
        dropInputLatestTo >= dropInputLatestFrom &&
        forwardedPayload.length >= 28
      ) {
        const latestFrame = forwardedPayload.readUInt32LE(24);
        if (latestFrame >= dropInputLatestFrom && latestFrame <= dropInputLatestTo) {
          const frameDropKey = `${key}:${latestFrame}`;
          if (!run.inputLatestDropped.has(frameDropKey)) {
            run.inputLatestDropped.add(frameDropKey);
            continue;
          }
        }
      }
      if (dropEvery > 0 && sequence % dropEvery === 0) continue;
      const spread = jitterMs > 0 ? ((sequence * 17) % (jitterMs * 2 + 1)) - jitterMs : 0;
      const wait = Math.max(0, delayMs + spread);
      // Native TH03 sends targeted JSON and requires a trusted sender seat.
      // Legacy untargeted DOSBox packets retain their existing framing.
      const outgoing = roomId.startsWith('th03mp-') && requestedPeer !== null && forwardedPayload[0] === 0x7b
        ? Buffer.concat([Buffer.from([0xe6, player]), forwardedPayload])
        : relayGameplayPayload(multiplayer,player,forwardedPayload);
      sendBounded(target, outgoing, { binary: true, delayMs: wait });
    }
  });

  socket.on('close', () => {
    removeClient(roomId, runId, player, socket);
    console.log(`LEAVE room=${roomId} run=${runId} player=${player}`);
  });
  socket.on('error', (error) => {
    console.error(`SOCKET room=${roomId} player=${player} ${error.message}`);
  });
});

server.on('listening', () => {
  const dropRange =
    dropInputLatestFrom >= 0 && dropInputLatestTo >= dropInputLatestFrom
      ? `${dropInputLatestFrom}-${dropInputLatestTo}`
      : 'off';
  console.log(
    `Eagler Touhou netplay relay listening ws://${host}:${server.address().port} delay=${delayMs} jitter=${jitterMs} dropEvery=${dropEvery} dropFirstInput=${dropFirstInputPerEdge ? 1 : 0} dropInputLatest=${dropRange}`,
  );
});

server.on('error', (error) => {
  console.error((error && error.stack) || error);
  process.exitCode = 1;
});
httpServer.listen(port, host);
