import {multiplayerConfigForProduct} from '../contracts/product-catalog.mjs';
import {validInitialStock} from '../contracts/initial-stock.mjs';
import {validMultiplayerClientId} from './multiplayer-identity.mjs';
import {normalizeRoomName} from './room-name.mjs';
import {validTh19VersusRules} from './th19-versus-rules.mjs';
import {validTh15ChapterThreshold} from "./th15-chapter-reward.mjs";
export const multiplayerRoomSessionStorageKey = (product: string): string =>
  `eagler-touhou-${product}-room-v1`;

export interface MultiplayerRoomSessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const validRoomInstance = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);

export interface MultiplayerRoomSessionSnapshot {
  /** Only written by the departing document when a start was still pending. */
  unloadedStart?: {clientId: string; serial: number};
  initialRoomName?: string;
  room: {
    visibility?: "public" | "private";
    disableCheatMovement?: boolean;
    unrated?: boolean;
    disableLocalChargePriority?: boolean;
    reworkPoFV?: boolean;
    disableFocus?: boolean;
    rapidFire?: boolean;
    showHitboxes?: boolean;
  ballCount?: number;
    challengeMode?:boolean;
    challengeKeepBullets?:boolean;
  chapterThreshold?: number;
    th19Rules?: number[];
  initialSpares?: number;
    initialBombs?: number;
    prankMode?:boolean;
    code: string;
    roomInstance?: string;
    playerCount: 2 | 3;
    difficulty: number;
    created: boolean;
  };
  seat: number | null;
  spectatorRequested: boolean;
  roomSettingsOpen: boolean;
}

export interface RestoredMultiplayerRoomSession extends MultiplayerRoomSessionSnapshot {
  product: string;
}

export interface MultiplayerRoomSessionStore {
  save(product: string, snapshot: MultiplayerRoomSessionSnapshot): void;
  load(input: { product: string; roomCode: string; playerCounts: readonly (2 | 3)[]; difficulties: readonly unknown[] }): RestoredMultiplayerRoomSession | null;
  clear(product: string): void;
}

function browserSessionStorage(): MultiplayerRoomSessionStorage | null {
  try { return globalThis.sessionStorage as MultiplayerRoomSessionStorage; }
  catch { return null; }
}

function normalizeMaxDifficulty(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function createMultiplayerRoomSessionStore({
  storage = browserSessionStorage(),
}: { storage?: MultiplayerRoomSessionStorage | null } = {}): MultiplayerRoomSessionStore {
  const save = (product: string, snapshot: MultiplayerRoomSessionSnapshot): void => {
    try {
      storage?.setItem(multiplayerRoomSessionStorageKey(product), JSON.stringify({
        product,
        initialRoomName: snapshot.initialRoomName,
        unloadedStart: snapshot.unloadedStart,
        room: {
          code: snapshot.room.code,
          roomInstance: snapshot.room.roomInstance,
          visibility: snapshot.room.visibility,
          disableCheatMovement: snapshot.room.disableCheatMovement,
          unrated: snapshot.room.unrated,
          disableLocalChargePriority: snapshot.room.disableLocalChargePriority,
          reworkPoFV: snapshot.room.reworkPoFV,
          disableFocus: snapshot.room.disableFocus,
          rapidFire: snapshot.room.rapidFire,
          showHitboxes: snapshot.room.showHitboxes,
          ballCount: snapshot.room.ballCount,
          chapterThreshold:snapshot.room.chapterThreshold,challengeMode:snapshot.room.challengeMode,challengeKeepBullets:snapshot.room.challengeKeepBullets,prankMode:snapshot.room.prankMode,
          th19Rules:multiplayerConfigForProduct(product)?.versusRules?snapshot.room.th19Rules:undefined,
          initialSpares:snapshot.room.initialSpares,initialBombs:snapshot.room.initialBombs,
          playerCount: snapshot.room.playerCount,
          difficulty: snapshot.room.difficulty,
          created: !!snapshot.room.created,
        },
        seat: snapshot.seat,
        spectatorRequested: !!snapshot.spectatorRequested,
        roomSettingsOpen: !!snapshot.roomSettingsOpen,
      }));
    } catch {}
  };

  const load = ({ product, roomCode, playerCounts, difficulties }: {
    product: string;
    roomCode: string;
    playerCounts: readonly (2 | 3)[];
    difficulties: readonly unknown[];
  }): RestoredMultiplayerRoomSession | null => {
    let parsed: unknown = null;
    try { parsed = JSON.parse(storage?.getItem(multiplayerRoomSessionStorageKey(product)) || "null"); }
    catch { return null; }
    const saved = record(parsed);
    const room = record(saved?.room);
    if (!saved || !room || saved.product !== product || room.code !== roomCode) return null;

    if (room.roomInstance !== undefined && !validRoomInstance(room.roomInstance)) return null;
    const policy=multiplayerConfigForProduct(product);
    const stock=policy?.initialStock;
    const requestedPlayerCount = Number(room.playerCount);
    const playerCount = playerCounts.includes(requestedPlayerCount as 2 | 3)
      ? requestedPlayerCount as 2 | 3
      : (playerCounts[0] ?? 2);
    const difficulty = Math.max(
      0,
      Math.min(normalizeMaxDifficulty(difficulties.length - 1), Number(room.difficulty) || 0),
    );
    const savedSeat = saved.seat;
    const seat = typeof savedSeat === "number" && Number.isInteger(savedSeat) &&
      savedSeat >= 0 && savedSeat < playerCount
      ? savedSeat
      : null;
    const initialRoomName = normalizeRoomName(saved.initialRoomName);
    const start = record(saved.unloadedStart);
    const unloadedStart = seat != null && room.roomInstance && start && validMultiplayerClientId(start.clientId) &&
      typeof start.serial === "number" && Number.isSafeInteger(start.serial) && start.serial > 0
      ? {clientId: start.clientId, serial: start.serial} : undefined;
    return {
      product,
      ...(initialRoomName ? {initialRoomName} : {}),
      ...(unloadedStart ? {unloadedStart} : {}),
      room: {
        code: roomCode,
        ...(room.roomInstance ? {roomInstance: room.roomInstance} : {}),
        visibility: room.visibility === "private" ? "private" : "public",
        disableCheatMovement: room.disableCheatMovement === true,
        ...(product === 'th09mp' && typeof room.unrated === 'boolean' ? {unrated: room.unrated} : {}),
        ...(product === 'th09mp' ? {disableLocalChargePriority: room.disableLocalChargePriority !== false, reworkPoFV: room.reworkPoFV === true} : {}),
        ...(product === 'th01mp' ? {ballCount:[1,2,3,4,6,8,9].includes(room.ballCount as number) ? room.ballCount as number : 2} : {}),
        ...(product === 'th03mp' ? {disableFocus:room.disableFocus!==false,showHitboxes:room.showHitboxes===true} : product === 'th02mp' ? {disableFocus:room.disableFocus===true,rapidFire:room.rapidFire!==false} : {}),
        ...(policy?.chapterReward&&validTh15ChapterThreshold(room.chapterThreshold)?{chapterThreshold:room.chapterThreshold}:{}),
        ...(policy?.versusRules&&validTh19VersusRules(room.th19Rules)?{th19Rules:[...room.th19Rules]}:{}),
        ...(stock&&room.initialSpares!==undefined&&validInitialStock(stock,{initialSpares:room.initialSpares})?{initialSpares:room.initialSpares as number}:{}),
        ...(stock&&room.initialBombs!==undefined&&validInitialStock(stock,{initialBombs:room.initialBombs})?{initialBombs:room.initialBombs as number}:{}),
        ...(room.challengeMode!==undefined?{challengeMode:room.challengeMode===true}:{}),
        ...(typeof room.challengeKeepBullets==="boolean"?{challengeKeepBullets:room.challengeMode===true&&room.challengeKeepBullets}:{}),
        ...(room.prankMode!==undefined?{prankMode:room.prankMode===true}:{}),
        playerCount,
        difficulty,
        created: !!room.created,
      },
      seat,
      spectatorRequested: seat == null && !!saved.spectatorRequested,
      roomSettingsOpen: !!saved.roomSettingsOpen,
    };
  };

  const clear = (product: string): void => {
    try { storage?.removeItem(multiplayerRoomSessionStorageKey(product)); } catch {}
  };

  return Object.freeze({ save, load, clear });
}
