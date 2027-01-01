import {validTh128FreezeMotivationMultiplier,type Th128FreezeMotivationMultiplier} from './th128-freeze-motivation.mjs';
import {PC98_INITIAL_STOCK,defaultPc98Bombs,isPc98StockProduct,validPc98InitialSpares,validPc98InitialBombs} from './pc98-initial-stock.mjs';
import {TH19_VERSUS_RULES,validTh19VersusRules} from './th19-versus-rules.mjs';
import {TH05_INITIAL_STOCK,validTh05InitialSpares,validTh05InitialBombs} from './th05-initial-stock.mjs';
import {
  validTh15ChapterThreshold,
  defaultTh15ChapterThreshold,
} from "./th15-chapter-reward.mjs";
import {
  multiplayerConfigForProduct,
  multiplayerInputTimingPolicy,
  type MultiplayerInputTimingConfig,
} from '../contracts/product-catalog.mjs';

export interface MultiplayerRuntimeLoadout {
  character: number;
  shot: number;
}

export interface MultiplayerRuntimeOptionConstraints {
  playerCounts: readonly (2 | 3)[];
  difficulties: readonly string[];
  loadouts: readonly MultiplayerRuntimeLoadout[];
  inputTiming?: Readonly<MultiplayerInputTimingConfig>;
  inGameSelection?: boolean;
  challengeKeepBullets?: boolean;
}

export interface MultiplayerRuntimeOptionInput {
  th19Rules?: number[];
  initialSpares?: number;
  initialBombs?: number;
  url: string;
  player: number | null;
  playerCount: number;
  seed: number;
  difficulty: number;
  inputDelay?: number;
  inputDelayAuto?: boolean;
  predictionReserve?: number;
  adonisMode?: number;
  predictionLimit?: number;
  spectator: boolean;
  spectatorId: string;
  spectatorCount: number;
  spectatorTimeline?: boolean;
  replayAutoSave?: boolean;
  replayNames?: string[];
  challengeMode?: boolean;
  privateSeasonItems?: boolean;
  randomCirnoPalette?: boolean;
  freezeMotivationMultiplier?: Th128FreezeMotivationMultiplier;
  challengeKeepBullets?: boolean;
  disableLocalChargePriority?: boolean;
  reworkPoFV?: boolean;
  disableFocus?: boolean;
  rapidFire?: boolean;
  disableCheatMovement?: boolean;
  showHitboxes?: boolean;
  ballCount?: number;
  chapterThreshold?: number;
  iceServers: unknown;
  preferTurn?: boolean;
  allowWebsocketFallback?: boolean;
  loadouts: MultiplayerRuntimeLoadout[];
}

export interface MultiplayerRuntimeOptions {
  netplayTh19Rules?: number[];
  netplayInitialSpares?: number;
  netplayInitialBombs?: number;
  netplayMode: 'lan';
  netplayUrl: string;
  netplayPlayer: number | null;
  netplayPlayerCount: number;
  netplaySeed: number;
  netplayDifficulty: number;
  netplayInputDelay?: number;
  netplayInputDelayAuto?: boolean;
  netplayPredictionReserve?: number;
  netplayAdonisMode?: number;
  netplayPredictionLimit?: number;
  netplayInGameSelection?: boolean;
  netplaySpectator: boolean;
  netplaySpectatorId: string;
  netplaySpectatorCount: number;
  netplaySpectatorTimeline?: boolean;
  netplayReplayAutoSave?: boolean;
  netplayReplayNames?: string[];
  netplayChallengeMode?: boolean;
  netplayPrivateSeasonItems?: boolean;
  netplayRandomCirnoPalette?: boolean;
  netplayFreezeMotivationMultiplier?: Th128FreezeMotivationMultiplier;
  netplayChallengeKeepBullets?: boolean;
  netplayDisableLocalChargePriority?: boolean;
  netplayReworkPoFV?: boolean;
  netplayDisableFocus?: boolean;
  netplayRapidFire?: boolean;
  netplayDisableCheatMovement?: boolean;
  netplayShowHitboxes?: boolean;
  netplayBallCount?: number;
  netplayChapterThreshold?: number;
  netplayIceServers: unknown[];
  netplayPreferTurn?: boolean;
  netplayAllowWebsocketFallback?: boolean;
  netplayLoadouts: MultiplayerRuntimeLoadout[];
}

export function buildMultiplayerRuntimeOptions(
  input: MultiplayerRuntimeOptionInput,
  constraints: MultiplayerRuntimeOptionConstraints,
): MultiplayerRuntimeOptions {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new Error('Relay WebSocket URL 无效');
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error('Relay URL 必须使用 ws:// 或 wss://');
  }

  const roomProduct = (url.searchParams.get('room') || '').split('-')[0];
  if(input.th19Rules!==undefined&&(roomProduct!=='th19mp'||!validTh19VersusRules(input.th19Rules)))throw new Error('TH19 versus rules are invalid');
  if(input.initialSpares!==undefined&&(isPc98StockProduct(roomProduct)?!validPc98InitialSpares(input.initialSpares):(roomProduct!=='th05mp'||!validTh05InitialSpares(input.initialSpares)))||input.initialBombs!==undefined&&(isPc98StockProduct(roomProduct)?!validPc98InitialBombs(input.initialBombs):(roomProduct!=='th05mp'||!validTh05InitialBombs(input.initialBombs))))throw new Error('TH05 initial stocks are invalid');
  if (input.allowWebsocketFallback !== undefined && typeof input.allowWebsocketFallback !== 'boolean')
    throw new Error('WebSocket 回退开关必须为布尔值');
  if (input.preferTurn !== undefined && typeof input.preferTurn !== 'boolean')
    throw new Error('TURN 偏好必须为布尔值');
  const product = multiplayerConfigForProduct(roomProduct) ?? constraints;
  if (input.challengeKeepBullets !== undefined &&
      (typeof input.challengeKeepBullets !== "boolean" ||
        (input.challengeKeepBullets && (input.challengeMode !== true || product.challengeKeepBullets !== true))))
    throw new TypeError("Invalid challenge bullet clearing setting");
  if (input.privateSeasonItems !== undefined && (roomProduct !== 'th16mp' || typeof input.privateSeasonItems !== 'boolean'))
    throw new TypeError('Invalid season item room option');
  if(input.randomCirnoPalette!==undefined&&(roomProduct!=='th128mp'||typeof input.randomCirnoPalette!=='boolean'))throw new Error('Invalid Cirno palette room option');
  if(input.freezeMotivationMultiplier!==undefined&&(roomProduct!=='th128mp'||!validTh128FreezeMotivationMultiplier(input.freezeMotivationMultiplier)))throw new Error('Invalid TH128 freeze motivation multiplier');
  if (input.challengeMode !== undefined && typeof input.challengeMode !== 'boolean')
    throw new Error('挑战模式参数无效');
  if(input.reworkPoFV !== undefined && (roomProduct !== 'th09mp' || typeof input.reworkPoFV !== 'boolean'))
    throw new Error('花映塚平衡补丁参数无效');
  if(input.disableLocalChargePriority !== undefined && (roomProduct !== 'th09mp' || typeof input.disableLocalChargePriority !== 'boolean'))
    throw new Error('蓄力进度参数无效');
  if(input.ballCount!==undefined && (roomProduct!=='th01mp'||![1,2,3,4,6,8,9].includes(input.ballCount)))throw new Error('TH01 ball count is invalid');
  if(input.disableFocus!==undefined&&((roomProduct!=='th02mp'&&roomProduct!=='th03mp')||typeof input.disableFocus!=='boolean'))throw new Error('低速规则参数无效');
  if(input.rapidFire!==undefined&&(roomProduct!=='th02mp'||typeof input.rapidFire!=='boolean'))throw new Error('连射规则参数无效');
  if(input.showHitboxes!==undefined&&(roomProduct!=='th03mp'||typeof input.showHitboxes!=='boolean'))throw new Error('判定点规则参数无效');
  if (
    input.chapterThreshold !== undefined &&
    (roomProduct !== "th15mp" ||
      !validTh15ChapterThreshold(input.chapterThreshold))
  )
    throw new Error("奖残所需得分无效");
  const { player, playerCount, seed } = input;
  const spectator = input.spectator === true;
  if (
    !constraints.playerCounts.includes(playerCount as 2 | 3) ||
    (!spectator &&
      (typeof player !== 'number' ||
        !Number.isInteger(player) ||
        player < 0 ||
        player >= playerCount))
  ) {
    throw new Error('LAN 玩家槽位无效');
  }
  if (spectator && !/^[A-Za-z0-9_-]{8,64}$/.test(String(input.spectatorId || ''))) {
    throw new Error('旁观者资格无效');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 65535) {
    throw new Error('LAN 同步种子必须在 0–65535 之间');
  }

  const difficultyMax = Math.max(0, constraints.difficulties.length - 1);
  const difficulty = Number(input.difficulty);
  if (!Number.isInteger(difficulty) || difficulty < 0 || difficulty > difficultyMax) {
    throw new Error(`LAN 难度必须在 0–${difficultyMax} 之间`);
  }

  const allowedLoadouts = new Set(
    constraints.loadouts.map(({ character, shot }) => `${character}:${shot}`),
  );
  if (!allowedLoadouts.size) throw new Error('LAN 机体配置表为空');
  const loadouts = input.loadouts.slice(0, playerCount).map(({ character, shot }, index) => {
    if (
      !Number.isInteger(character) ||
      character < 0 ||
      !Number.isInteger(shot) ||
      shot < 0 ||
      !allowedLoadouts.has(`${character}:${shot}`)
    ) {
      throw new Error(`P${index + 1} 机体配置无效`);
    }
    return { character, shot };
  });
  if (loadouts.length !== playerCount) throw new Error('LAN 机体配置数量不足');

  const fixedRollbackTitle = product === multiplayerConfigForProduct('th11mp') ||
    product === multiplayerConfigForProduct('th12mp') || ['th14mp', 'th16mp', 'th17mp'].includes(roomProduct);
  const th075 = roomProduct === 'th075mp';
  const th15 = roomProduct === 'th15mp';
  const requestedMode = input.adonisMode ?? (roomProduct === 'th11mp' || product.inputTiming?.rollbackDefault === false ? 1 : 0);
  const timingPolicy = multiplayerInputTimingPolicy(product);
  const rollback = timingPolicy.rollback && [0, 2].includes(requestedMode);
  const adonisMode = rollback ? 0 : requestedMode;
  const measuredTitle = timingPolicy.measuredStartup;
  if (
    (fixedRollbackTitle || roomProduct === "th15mp") &&
    input.predictionLimit !== undefined &&
    input.predictionLimit !== timingPolicy.predictionLimit &&
    !(adonisMode === 1 && input.predictionLimit === 0)
  )
    throw new Error(`${roomProduct} 直接回滚固定使用 12 帧预测上限`);
  if (
    (input.inputDelayAuto !== undefined && typeof input.inputDelayAuto !== 'boolean') ||
    (input.inputDelayAuto && (!measuredTitle || !requestedMode)) ||
    (input.predictionReserve !== undefined &&
      (!measuredTitle ||
        !Number.isInteger(input.predictionReserve) ||
        input.predictionReserve < 1 ||
        input.predictionReserve > 2))
  )
    throw new Error('实测输入时序参数无效');
  if (
    !Number.isInteger(requestedMode) ||
    requestedMode < 0 ||
    requestedMode > 2 ||
    (requestedMode === 1 && !product.inputTiming) ||
    (requestedMode === 2 && !measuredTitle)
  )
    throw new Error('该多人 Runtime 不支持 Adonis 时序');
  if (
    !timingPolicy.rollback &&
    (adonisMode !== 1 || (input.predictionLimit !== undefined && input.predictionLimit !== 0))
  )
    throw new Error('该多人 Runtime 仅支持纯延迟时序，不能启用预测或回滚');
  if (
    (requestedMode || input.inputDelay !== undefined) &&
    (!Number.isInteger(input.inputDelay) ||
      input.inputDelay! < 0 ||
      input.inputDelay! > timingPolicy.manualDelayLimit)
  )
    throw new Error(`Adonis 输入延迟必须为 0–${timingPolicy.manualDelayLimit} 帧`);
  return {
    netplayMode: 'lan',
    ...(roomProduct==='th19mp'?{netplayTh19Rules:[...(input.th19Rules??TH19_VERSUS_RULES)]}:{}),
    ...((roomProduct==='th05mp'||isPc98StockProduct(roomProduct))?{
      netplayInitialSpares:input.initialSpares??(roomProduct==='th05mp'?TH05_INITIAL_STOCK:PC98_INITIAL_STOCK).spares,
      netplayInitialBombs:input.initialBombs??(roomProduct==='th05mp'?TH05_INITIAL_STOCK.bombs:defaultPc98Bombs(roomProduct,difficulty)),
    }:{}),
    ...(product.inGameSelection || roomProduct === 'th075mp' ? { netplayInGameSelection: true } : {}),
    ...(roomProduct === "th15mp"
      ? {
          netplayChapterThreshold:
            input.chapterThreshold ?? defaultTh15ChapterThreshold(playerCount),
        } : {}),
    ...(input.challengeMode !== undefined ? { netplayChallengeMode: input.challengeMode } : {}),
    ...(roomProduct === 'th16mp' ? {netplayPrivateSeasonItems: input.privateSeasonItems ?? true} : {}),
    ...(input.randomCirnoPalette!==undefined ? {netplayRandomCirnoPalette:input.randomCirnoPalette} : {}),
    ...(input.freezeMotivationMultiplier!==undefined ? {netplayFreezeMotivationMultiplier:input.freezeMotivationMultiplier} : {}),
    ...(input.challengeKeepBullets ? { netplayChallengeKeepBullets: true } : {}),
    ...(roomProduct === 'th09mp' && input.reworkPoFV === true ? {netplayReworkPoFV:true} : {}),
    ...(roomProduct === 'th09mp' ? {netplayDisableLocalChargePriority:input.disableLocalChargePriority!==false} : {}),
    ...(roomProduct === 'th01mp' ? {netplayBallCount:input.ballCount ?? 2} : {}),
    ...(roomProduct === 'th03mp' ? {netplayDisableFocus:input.disableFocus!==false,netplayShowHitboxes:input.showHitboxes===true} : roomProduct === 'th02mp' ? {netplayDisableFocus:input.disableFocus===true,netplayRapidFire:input.rapidFire!==false} : {}),
    ...(isPc98StockProduct(roomProduct) && input.disableCheatMovement ? {netplayDisableCheatMovement:true} : {}),
    netplayUrl: url.href,
    netplayPlayer: player,
    netplayPlayerCount: playerCount,
    netplaySeed: seed,
    netplayDifficulty: difficulty,
    ...(rollback || input.inputDelay !== undefined
      ? {
          netplayInputDelay:
            rollback || input.inputDelayAuto
              ? 0
              : typeof input.inputDelay === 'number' &&
                  Number.isInteger(input.inputDelay) &&
                  input.inputDelay >= 0 &&
                  input.inputDelay <= (adonisMode ? timingPolicy.manualDelayLimit : 8)
                ? input.inputDelay
                : 0,
        }
      : {}),
    ...(input.adonisMode !== undefined || fixedRollbackTitle || th075 || th15 ? { netplayAdonisMode: adonisMode } : {}),
    ...(((fixedRollbackTitle || th15) && rollback) || th075 ? { netplayInputDelayAuto: false } : {}),
    ...(measuredTitle && adonisMode
      ? {
          netplayInputDelayAuto: input.inputDelayAuto ?? false,
          netplayPredictionReserve: input.predictionReserve ?? 2,
        }
      : {}),
    ...(!timingPolicy.rollback || input.predictionLimit !== undefined || fixedRollbackTitle || th075 || th15
      ? {
          netplayPredictionLimit:
            !timingPolicy.rollback || ((fixedRollbackTitle || th075 || th15) && adonisMode === 1)
              ? 0
              : typeof input.predictionLimit === 'number' &&
                  Number.isInteger(input.predictionLimit) &&
                  input.predictionLimit >= 1 &&
                  input.predictionLimit <= timingPolicy.predictionLimit
                ? input.predictionLimit
                : timingPolicy.predictionLimit,
        }
      : {}),
    netplaySpectator: spectator,
    netplaySpectatorId: spectator ? input.spectatorId : '',
    netplaySpectatorCount: Math.max(0, Number(input.spectatorCount) || 0),
    ...(input.spectatorTimeline === true ? { netplaySpectatorTimeline: true } : {}),
    ...(['th09mp','th19mp'].includes(roomProduct) && !spectator ? {
      netplayReplayAutoSave: input.replayAutoSave !== false,
      netplayReplayNames: [0, 1].map(side => String(input.replayNames?.[side] || `P${side + 1}`).slice(0, 64)),
    } : {}),
    netplayIceServers: Array.isArray(input.iceServers) ? input.iceServers : [],
    ...(input.preferTurn === true ? { netplayPreferTurn: true } : {}),
    ...(input.allowWebsocketFallback === true ? {netplayAllowWebsocketFallback: true} : {}),
    netplayLoadouts: loadouts,
  };
}
