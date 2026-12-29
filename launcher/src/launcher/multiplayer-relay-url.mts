const relayRoleParams = Object.freeze([
  "room",
  "run",
  "roomInstance",
  "replayScope",
  "lobby",
  "player",
  "players",
  "signal",
  "spectator",
  "diagnostic",
  "directory",
  "member",
  "intent",
  "resetReady",
  "visibility",
  "disableCheatMovement",
  "unrated",
  "disableLocalChargePriority",
  "reworkPoFV",
  "disableFocus",
  "rapidFire",
  "showHitboxes",
  "ballCount",
  "initialSpares", "initialBombs",
  "challengeMode",
  "challengeKeepBullets",
  "chapterThreshold",
  "th19Rules",
  "prankMode",
  "difficulty",
  "runtimeGeneration",
  "pc98Native",
  "restartVote",
]);

export interface MultiplayerLobbyRelayUrl {
  roomId: string;
  url: string;
}

export function buildMultiplayerDiagnosticRelayUrl(baseUrl: string): string {
  const url = relayUrl(baseUrl);
  clearRelayRole(url);
  url.searchParams.set("diagnostic", "1");
  return url.href;
}

export type MultiplayerGameplayRelayRole =
  | { player: number }
  | { spectator: string };

function relayUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new TypeError("invalid multiplayer relay URL"); }
  if (url.protocol !== "ws:" && url.protocol !== "wss:") {
    throw new TypeError("multiplayer relay URL must use ws or wss");
  }
  return url;
}

function clearRelayRole(url: URL): void {
  for (const key of relayRoleParams) url.searchParams.delete(key);
}

export function multiplayerTransportRoomId(product: string, roomCode: string): string {
  return `${product}-${roomCode}`;
}

export function buildMultiplayerLobbyRelayUrl(
  baseUrl: string,
  { product, roomCode, roomInstance, clientId, memberId, intent, resetReady, visibility, disableCheatMovement, unrated, disableLocalChargePriority, reworkPoFV, disableFocus, rapidFire, showHitboxes, ballCount, initialSpares, initialBombs, challengeMode, challengeKeepBullets, chapterThreshold, th19Rules, prankMode, playerCount, difficulty }: { product: string; roomCode: string; roomInstance?: string; clientId: string; memberId?: string; intent?: string; resetReady?: boolean; visibility?: "public" | "private"; disableCheatMovement?: boolean; unrated?: boolean; disableLocalChargePriority?: boolean; reworkPoFV?: boolean; disableFocus?:boolean; rapidFire?:boolean; showHitboxes?:boolean; ballCount?:number; initialSpares?:number; initialBombs?:number; challengeMode?:boolean; challengeKeepBullets?:boolean; chapterThreshold?:number; th19Rules?:number[]; prankMode?:boolean; playerCount?: number; difficulty?: number },
): MultiplayerLobbyRelayUrl {
  const url = relayUrl(baseUrl);
  clearRelayRole(url);
  const roomId = multiplayerTransportRoomId(product, roomCode);
  url.searchParams.set("room", roomId);
  if (roomInstance) url.searchParams.set("roomInstance", roomInstance);
  url.searchParams.set("lobby", clientId);
  if (memberId) url.searchParams.set("member", memberId);
  if (intent === "join" || intent === "create") url.searchParams.set("intent", intent);
  if (resetReady) url.searchParams.set("resetReady", "1");
  if (intent === "create") {
    url.searchParams.set("visibility", visibility === "private" ? "private" : "public");
    url.searchParams.set("disableCheatMovement", disableCheatMovement ? "1" : "0");
    if (product === 'th09mp' && unrated) url.searchParams.set('unrated', '1');
    if(product === 'th09mp' && reworkPoFV === true)url.searchParams.set('reworkPoFV','1');
    if(product === 'th09mp')url.searchParams.set('disableLocalChargePriority',disableLocalChargePriority!==false?'1':'0');
    if(product === 'th01mp')url.searchParams.set('ballCount',String(ballCount ?? 2));
    if(initialSpares!==undefined)url.searchParams.set('initialSpares',String(initialSpares));
    if(initialBombs!==undefined)url.searchParams.set('initialBombs',String(initialBombs));
    if(product === 'th02mp'||product === 'th03mp')url.searchParams.set('disableFocus',product === 'th03mp' ? (disableFocus!==false?'1':'0') : (disableFocus===true?'1':'0'));
    if(product === 'th02mp' && rapidFire === false)url.searchParams.set('rapidFire','0');
    if(product === 'th03mp')url.searchParams.set('showHitboxes',showHitboxes===true?'1':'0');
    if(challengeMode!==undefined)url.searchParams.set("challengeMode",challengeMode?"1":"0");
    if(challengeMode&&challengeKeepBullets)url.searchParams.set("challengeKeepBullets","1");
    if(product === "th15mp" && chapterThreshold !== undefined)url.searchParams.set("chapterThreshold",String(chapterThreshold));
    if(product === 'th19mp' && th19Rules !== undefined)url.searchParams.set('th19Rules',JSON.stringify(th19Rules));
    if(prankMode!==undefined)url.searchParams.set("prankMode","0");
    if (playerCount != null) url.searchParams.set("players", String(playerCount));
    if (difficulty != null) url.searchParams.set("difficulty", String(difficulty));
  }
  return { roomId, url: url.href };
}

export function buildMultiplayerDirectoryRelayUrl(baseUrl: string, memberId: string): string {
  const url = relayUrl(baseUrl);
  clearRelayRole(url);
  url.searchParams.set("directory", "1");
  url.searchParams.set("member", memberId);
  return url.href;
}

export function buildMultiplayerGameplayRelayUrl(
  baseUrl: string,
  {
    product,
    roomCode,
    roomInstance,
    runId,
    replayScope,
    role,
    memberId,
    runtimeGeneration,
    pc98Native,
    restartVote,
  }: {
    product: string;
    roomCode: string;
    roomInstance?: string;
    runId: number;
    replayScope?: string;
    role: MultiplayerGameplayRelayRole;
    memberId?: string;
    runtimeGeneration?: string;
    pc98Native?: boolean;
    restartVote?: boolean;
  },
): string {
  const url = relayUrl(baseUrl);
  clearRelayRole(url);
  url.searchParams.set("room", multiplayerTransportRoomId(product, roomCode));
  if (roomInstance) url.searchParams.set("roomInstance", roomInstance);
  url.searchParams.set("run", String(Math.max(0, Math.trunc(Number(runId) || 0))));
  if (memberId) url.searchParams.set("member", memberId);
  if (replayScope) url.searchParams.set("replayScope", replayScope);
  if (restartVote) url.searchParams.set("restartVote", "1");
  if (runtimeGeneration) {
    if (!/^[a-f0-9]{64}$/.test(runtimeGeneration)) throw new TypeError('invalid Runtime generation');
    url.searchParams.set('runtimeGeneration', runtimeGeneration);
    if (pc98Native) url.searchParams.set('pc98Native', '1');
  }
  if ("spectator" in role) url.searchParams.set("spectator", role.spectator);
  else url.searchParams.set("player", String(role.player));
  return url.href;
}

// A room preview, lobby or spectator must never report a player's result.
export function multiplayerGameplayPlayer(url: string | undefined): {session: string; player: number; replayScope?: string} | null {
  if (!url) return null;
  let query: URLSearchParams;
  try { query = relayUrl(url).searchParams; }
  catch { return null; }
  const room = query.get("room"), run = query.get("run"), player = query.get("player");
  if (!room || !run || !/^[1-9]\d*$/.test(run) || (player !== "0" && player !== "1") ||
      query.has("spectator") || query.has("lobby")) return null;
  const replayScope = query.get("replayScope");
  return {session: room + "/" + run, player: Number(player), ...(replayScope ? {replayScope} : {})};
}
