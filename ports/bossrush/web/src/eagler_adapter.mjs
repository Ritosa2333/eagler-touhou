/**
 * eagler_adapter.mjs — eagler-touhou Launcher ↔ BRO Runtime 协议适配层
 *
 * 阶段 3V。清酒：实际联机测试要等接入 eagler 网站，所以游戏内接口必须先对齐网站契约。
 *
 * 权威契约来源（2026-11-20 拉取 main 分支原文）：
 *  - launcher/src/contracts/runtime-protocol.mts  （消息信封/命令/事件/选项）
 *  - common/contracts/product-catalog.mjs        （HOST_PROTOCOL / multiplayer 声明）
 *  - common/contracts/netplay-timing.mjs         （parseMeasuredNetplayTiming 严格规则）
 *
 * 设计原则：**纯 JS 适配层，游戏本体零改动**。把 eagler 的 postMessage 信封翻译成
 * BROMultiplayer / input / storage 的既有方法调用，把 BRO 状态翻译成 eagler 事件。
 * 保留 BRO 原有直调门面（lobby.html 等），适配层是叠加的一层，不替换。
 *
 * 对齐点（已逐字段核对权威源码）：
 *  - HOST_PROTOCOL = "eagler-touhou/1"
 *  - epoch 由 URL 查询参数 runtimeEpoch 提供，必须是 safe integer 且 > 0
 *  - 出站事件: {protocol, game, epoch, event, ...payload}
 *  - 命令响应: {protocol, game, epoch, request, ok, ...}
 *  - 入站命令: {protocol, game, epoch, command, request?, ...payload}
 *  - 13 必需命令 + 8 必需事件（见下方常量，逐字抄自 RUNTIME_PROTOCOL_*）
 *  - netplay 时序对象必须过 parseMeasuredNetplayTiming（本文件 isValidNetplayTiming 复刻其规则）
 */

// ---------------------------------------------------------------------------
// 权威常量（逐字对齐 runtime-protocol.mts / product-catalog.mjs）
// ---------------------------------------------------------------------------

export const HOST_PROTOCOL = 'eagler-touhou/1';
export const RUNTIME_EPOCH_QUERY_PARAMETER = 'runtimeEpoch';

/** 观战 Lua 值序列化（与 multiplayer.mjs 的 luaValue 同构，独立定义避免循环依赖）。 */
function spectatorLuaValue(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') {
    return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      .replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';
  }
  if (Array.isArray(v)) return '{' + v.map(spectatorLuaValue).join(',') + '}';
  return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/** 关卡号 → 关卡名（对齐 game/stage_queue.lua 的 STAGE_SUFFIX）。 */
function stageQueueName(level) {
  const SUFFIX = { 1: '06', 2: '07', 3: '08', 4: '09', 5: '095', 6: '10', 7: '11', 8: '12',
    9: '125', 10: '128', 11: '13', 12: '14', 13: '143', 14: '15', 15: '16', 16: '165',
    17: '17', 18: '18', 19: '185' };
  const s = SUFFIX[Number(level) | 0];
  return s ? 'TH' + s + '@BossRush' : 'TH06@BossRush';
}

/** 13 个必需命令（response=required 的都在此；顺序与官方 Object.freeze 数组一致）。 */
export const RUNTIME_PROTOCOL_COMMANDS = Object.freeze([
  'configure', 'resources', 'keyboard', 'keyboard-clear', 'touch-controls',
  'touch-cancel', 'direct-touch', 'launch', 'list', 'read', 'write', 'remove', 'sync',
]);

import {
  SpectatorUploader, SpectatorClient,
  spectatorRelayUrl, publisherRelayUrl,
} from './spectator_runtime.mjs';
import { packSpecInput } from './spectator_wire.mjs';

export const RUNTIME_PROTOCOL_OPTIONAL_COMMANDS = Object.freeze([
  'prepare-room', 'return-room', 'playback', 'retry-music', 'thprac-mouse',
  'network-cancel', 'spectator-room-state', 'spectator-playback',
]);

/** 8 个必需事件（requirement=required）。 */
export const RUNTIME_PROTOCOL_EVENTS = Object.freeze([
  'ready', 'transfer', 'first-frame', 'runtime-info', 'frame-health',
  'audio-health', 'exit', 'error',
]);

export const RUNTIME_PROTOCOL_OPTIONAL_EVENTS = Object.freeze([
  'midi-fallback', 'music-complete', 'music-error', 'music-incomplete', 'notice',
  'player-debug', 'network-request', 'room-menu',
]);

/**
 * boss 击破跨端收敛的 Lua 探针（bro_eval 调用，纯读，返回 JSON）。
 * boss_group 是连续数组（boss_system.lua:284 用 #boss_group/table.remove 维护），
 * 只认 IsBoss + is_combat 的真 boss，避免把清理弹幕/UI 误判成 boss。
 * hp<=0 或 killed 视为已结算；stage 名提供身份/日志上下文。
 */
const EAGLER_BOSS_PROBE_CODE = [
  'return cjson.encode((function()',
  '  local bosses = {}',
  '  for _, b in ipairs(boss_group or {}) do',
  '    if b and b.IsBoss then',
  '      bosses[#bosses + 1] = {',
  '        name = tostring(b.name or b.title or ""),',
  '        hp = tonumber(b.hp) or 0,',
  '        combat = b.is_combat == true,',
  '        killed = b.killed == true,',
  '      }',
  '    end',
  '  end',
  '  local stageName = ""',
  '  if stage and stage.current_stage then',
  '    stageName = tostring(stage.current_stage.stage_name or "")',
  '  end',
  '  return { bosses = bosses, stage = stageName }',
  'end)())',
].join('\n');

/**
 * 强制结算本端存活 boss。__WANT_ID__ 由 _applyBossClearNow 注入（Lua 字符串字面量）。
 * 关键：直接 object.Kill(b) 而非裸置 hp=0 —— 走的是正常击破同一条链
 * （object.Kill → C 侧 class[6] → boss:kill → _bosssys:kill → 完整结算），
 * 且不受 is_combat 门槛限制（checkHP 只在 is_combat 时跑，开场/阶段间置 hp 无效）。
 * 按 id 精确匹配，避免多 boss 同屏（如 TH11 10a7+10b7）误杀无关 boss；
 * 精确不到才退回原行为（杀所有存活 combat boss），保证状态差异大时仍能解开卡死。
 * cannot_kill 的剧情护盾 boss 跳过（本就不该被强杀，结算链也走 else Preserve）。
 */
const EAGLER_BOSS_KILL_CODE = [
  'return (function()',
  '  local wantId = __WANT_ID__',
  '  local candidates = {}',
  '  for _, b in ipairs(boss_group or {}) do',
  '    if b and b.IsBoss and not b.killed and (b.hp == nil or b.hp > 0) and not b.cannot_kill then',
  '      candidates[#candidates + 1] = b',
  '    end',
  '  end',
  '  local n = 0',
  '  for _, b in ipairs(candidates) do',
  '    if wantId ~= "" and tostring(b.name or b.title or "") == wantId then',
  '      object.Kill(b); n = n + 1',
  '    end',
  '  end',
  '  if n == 0 then',
  '    for _, b in ipairs(candidates) do',
  '      if b.is_combat then object.Kill(b); n = n + 1 end',
  '    end',
  '  end',
  '  return tostring(n)',
  'end)()',
].join('\n');

/** 命令阶段（官方 RuntimeCommandPhase），用于门禁：configure/list/read/write 在 live 前。 */
export const COMMAND_PHASE = Object.freeze({
  'configure': 'prelaunch', 'resources': 'ready', 'keyboard': 'live',
  'keyboard-clear': 'live', 'touch-controls': 'live', 'touch-cancel': 'live',
  'direct-touch': 'live', 'launch': 'prelaunch', 'list': 'ready', 'read': 'ready',
  'write': 'ready', 'remove': 'ready', 'sync': 'ready',
});

// ---------------------------------------------------------------------------
// 信封工具：严格复刻 parseRuntimeInboundMessage 的校验语义
// ---------------------------------------------------------------------------

/** epoch 必须是 safe integer 且 > 0（官方 isRuntimeProtocolEpoch）。 */
export function isRuntimeProtocolEpoch(v) {
  return Number.isSafeInteger(v) && Number(v) > 0;
}

/** 从 URL 查询串读 runtimeEpoch；无则返回 null（由调用方决定默认策略）。 */
export function readRuntimeEpoch(search = (typeof location !== 'undefined' ? location.search : '')) {
  try {
    const q = new URLSearchParams(search);
    const raw = q.get(RUNTIME_EPOCH_QUERY_PARAMETER);
    if (raw === null) return null;
    const n = Number(raw);
    return isRuntimeProtocolEpoch(n) ? n : null;
  } catch { return null; }
}

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const COMMAND_SET = new Set([...RUNTIME_PROTOCOL_COMMANDS, ...RUNTIME_PROTOCOL_OPTIONAL_COMMANDS]);

/**
 * 校验入站消息信封。返回 { command, request, payload } 或 null（丢弃）。
 * 严格按官方 parseRuntimeInboundMessage：protocol/game/epoch 三元组 + epoch 匹配。
 */
export function parseRuntimeCommand(value, expectedGame, expectedEpoch) {
  if (!isRecord(value)) return null;
  if (value.protocol !== HOST_PROTOCOL) return null;
  if (typeof value.game !== 'string' || value.game !== expectedGame) return null;
  if (!isRuntimeProtocolEpoch(value.epoch)) return null;
  if (expectedEpoch !== undefined && expectedEpoch !== null && value.epoch !== expectedEpoch) return null;
  if (typeof value.command !== 'string' || !COMMAND_SET.has(value.command)) return null;
  return { command: value.command, request: typeof value.request === 'string' ? value.request : undefined };
}

/** 构造出站事件信封（Runtime → Host）。 */
export function makeRuntimeEvent(game, epoch, event, payload = {}) {
  return { protocol: HOST_PROTOCOL, game, epoch, event, ...(payload || {}) };
}

/** 构造命令响应信封（Runtime → Host，带 request + ok）。 */
export function makeRuntimeResponse(game, epoch, request, ok, extra = {}) {
  return { protocol: HOST_PROTOCOL, game, epoch, request, ok: !!ok, ...(extra || {}) };
}

/** 校验出站响应能被官方 isRuntimeResponseMessage 识别（自测用）。 */
export function isRuntimeResponseMessage(v) {
  return isRecord(v) && typeof v.request === 'string' && typeof v.ok === 'boolean';
}

// ---------------------------------------------------------------------------
// netplay 时序对象：逐字复刻 parseMeasuredNetplayTiming 的严格校验
// ---------------------------------------------------------------------------

/**
 * 官方规则（netplay-timing.mjs）：
 *   phase==="ready", automatic bool, adonisMode 1|2,
 *   inputDelay 0..9, fullDelay 1..31, predictionReserve 0..2,
 *   rttP95Us 1..1e6(整数,微秒), samples 96..120, lost 0..72,
 *   route ∈ {rtc,relay,spectator},
 *   fullDelay === max(1, ceil(floor(rttP95Us/2)*60/1e6)),
 *   predictionReserve <= fullDelay - (automatic?1:0),
 *   adonisMode===1 → predictionReserve===0;
 *     否则 reserveBudget===0 ? predictionReserve!==0 : predictionReserve>=1,
 *   automatic → inputDelay === max(0, fullDelay - predictionReserve).
 */
export function isValidNetplayTiming(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const int = (k, min, max) => Number.isInteger(v[k]) && v[k] >= min && v[k] <= max;
  if (v.phase !== 'ready' || typeof v.automatic !== 'boolean') return false;
  if (v.adonisMode !== 1 && v.adonisMode !== 2) return false;
  if (!int('inputDelay', 0, 9) || !int('fullDelay', 1, 31) || !int('predictionReserve', 0, 2)) return false;
  if (!int('rttP95Us', 1, 1_000_000) || !int('samples', 96, 120) || !int('lost', 0, 72)) return false;
  if (!['rtc', 'relay', 'spectator'].includes(String(v.route))) return false;
  const fd = v.fullDelay, pr = v.predictionReserve;
  const budget = fd - (v.automatic ? 1 : 0);
  if (fd !== Math.max(1, Math.ceil(Math.floor(v.rttP95Us / 2) * 60 / 1_000_000))) return false;
  if (pr > budget) return false;
  if (v.adonisMode === 1) { if (pr !== 0) return false; }
  else if (budget === 0) { if (pr === 0) return false; }
  else if (pr < 1) return false;
  if (v.automatic && v.inputDelay !== Math.max(0, fd - pr)) return false;
  return true;
}

const clampInt = (n, lo, hi, fallback) => {
  if (!Number.isFinite(Number(n))) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(Number(n))));
};

/**
 * 把网页 configure 的 BRO 专属设置映射成 Lua 表构造表达式（纯函数，便于单测）。
 * 只输出实际下发的字段；缺省项交给游戏侧 web_settings.lua 的 normalize 回落。
 * 这些字段由 launcher 在 game==='bro' 时填入 configure.options，其他作品不会带上。
 */
export function broWebSettingsExpression(options) {
  const o = options && typeof options === 'object' ? options : {};
  const numeric = (v, min, max) => typeof v === 'number' && Number.isFinite(v)
    ? String(Math.max(min, Math.min(max, Math.round(v)))) : null;
  const flag = (v) => typeof v === 'boolean' ? (v ? 'true' : 'false') : null;
  // 3AO：弹型贴图风格，白名单枚举，输出带引号的 Lua 字符串。
  const texture = (v) => (v === 'legacy' || v === 'original') ? "'legacy'"
    : (v === 'new' || v === 'beauty') ? "'new'" : null;
  // 网页键盘改键：launcher 的 code 别名 → VK 数字，按 BRO 游戏的字段名下发。
  // 只输出白名单字段；游戏侧只改 setting.keys[name]，不替换整表。
  const keyGroups = {
    keys: ['up', 'down', 'left', 'right', 'slow', 'shoot', 'spell', 'special'],
    keysys: ['repfast', 'repslow', 'menu', 'snapshot', 'retry'],
  };
  const keys = (v) => {
    if (!v || typeof v !== 'object') return null;
    const groups = [];
    for (const group of Object.keys(keyGroups)) {
      const sub = v[group];
      if (!sub || typeof sub !== 'object') continue;
      const items = [];
      for (const name of keyGroups[group]) {
        if (!Object.prototype.hasOwnProperty.call(sub, name)) continue;
        const vk = numeric(sub[name], 1, 255);
        if (vk != null) items.push(`${name}=${vk}`);
      }
      if (items.length) groups.push(`${group}={${items.join(',')}}`);
    }
    return groups.length ? '{' + groups.join(',') + '}' : null;
  };
  const map = [
    ['broResolution', 'resolution', (v) => numeric(v, 360, 1440)],
    ['broBgmVolume', 'bgmVolume', (v) => numeric(v, 0, 100)],
    ['broSfxVolume', 'sfxVolume', (v) => numeric(v, 0, 100)],
    ['broLock60', 'lock60', flag],
    ['broDisplayBG', 'displayBG', flag],
    ['broAuraDistortion', 'auraDistortion', flag],
    ['broEasyRender', 'easyRender', flag],
    ['broDisplayKey', 'displayKey', flag],
    ['broFrameskip', 'frameskip', flag],
    ['broBulletTexture', 'bulletTexture', texture],
    ['broKeys', 'keys', keys],
  ];
  const parts = [];
  for (const [src, dst, conv] of map) {
    if (!Object.prototype.hasOwnProperty.call(o, src)) continue;
    const val = conv(o[src]);
    if (val != null) parts.push(`${dst}=${val}`);
  }
  return '{' + parts.join(',') + '}';
}

/** 从 netplay URL 里取房间号（?room= / ?run=），取不到返回空串。 */
function netplayRoomFromUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  try {
    const u = new URL(url, 'http://localhost');
    return u.searchParams.get('room') || u.searchParams.get('run') || '';
  } catch { return ''; }
}

/**
 * netplay URL → eagler relay 信令 WebSocket 地址。
 *
 * 以前这里只返回 ws(s)://host:port（剥掉所有 query），那是 BRO 自有信令服
 * （web/tools/signaling.mjs）的语义。正式房间走的是 eagler netplay relay
 * （services/relay/src/netplay-relay.mjs），它的 signal=1 通道**完全靠 URL query**
 * 决定连接归属：room/run/member/player/players 缺一就会 close(1008)。
 * 所以这里必须保留 launcher 下发的 query，并补上 signal=1 与 players。
 */
export function netplaySignalUrl(url, playerCount) {
  if (typeof url !== 'string' || !url) return '';
  if (!/^wss?:\/\//i.test(url)) return '';
  try {
    const u = new URL(url);
    // eagler relay 的 signal=1 通道完全靠 URL query 判定连接归属。只有
    // launcher 的 gameplay relay URL（带 room/run/member）才需要补 signal=1；
    // BRO 自有信令服（web/tools/signaling.mjs，?room=session_x）不能加，
    // 否则 _createMulti 的 isRelay 判定会把直连流程误判成 relay。
    const isEaglerRelay = u.searchParams.has('run') || u.searchParams.has('member');
    if (isEaglerRelay) {
      u.searchParams.set('signal', '1');
      if (Number.isInteger(playerCount) && playerCount >= 2 && !u.searchParams.has('players')) {
        u.searchParams.set('players', String(playerCount));
      }
    }
    return u.toString();
  } catch { return ''; }
}

/**
 * eagler netplay relay 信令门面（BRO kind 协议 ↔ relay type 协议双向翻译）。
 *
 * BRO netcode/multiplayer 说的是自有信令协议：
 *   {kind:'description'|'ice'|'renegotiate', room, from, to, description|candidate}
 * eagler relay 的 signal=1 通道只认：
 *   {type:'signal', to, description|candidate} / {type:'rtc-ready'} / {type:'peers',...}
 * 连接归属由 URL query 决定（不再是 kind:'join' 握手）。
 *
 * 本门面实现 NetPeer 需要的 signal 接口：send/onMessage/onOpen/onClose/close +
 * ws/url/ready getter。入站把 relay signal 注入 room/to 后交给 netcode 的
 * onMessage 监听器（否则 netcode.mjs:445 的 room 校验会把消息丢弃）；
 * peers/peer-join/route/error 原样回给 adapter 的 _onSignalMessage。
 * DC open 后由 adapter 调 notifyRtcReady() 回报 relay（route=rtc 的开赛栅栏）。
 */
export function createRelaySignalFacade({
  url, room, player, WebSocketCtor, onMessage,
  // 可注入时钟/退避参数：生产用默认，单测用小值+假定时器做确定性验证。
  retryBaseMs = 500, retryCapMs = 5000, connectTimeoutMs = 5000, outQueueCap = 64,
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms), clearTimeoutFn = (t) => clearTimeout(t),
}) {
  const Ws = WebSocketCtor || (typeof WebSocket !== 'undefined' ? WebSocket : null);
  if (!Ws) throw new Error('createRelaySignalFacade: WebSocket unavailable');
  const msgListeners = [], closeListeners = [], openListeners = [];
  let ws = null, retryTimer = null, connectTimer = null, manualClose = false, settled = false, rtcReadySent = false;
  let retryDelayMs = Math.max(1, retryBaseMs | 0);
  // relay 可能先于 netcode 绑定 onMessage 就转发 SDP/ICE（这里由 peers/peer-join
  // 触发 startNet，时序与 relay 的广播不完全确定）。缓存 signal 消息直到 NetPeer
  // 注册 onMessage，再按序放行，避免 offer 在绑定前被丢。
  let pendingSignals = [];
  // 出站队列：WS 闪断/重连期间的 SDP/ICE/peer-disconnected 不能丢（对齐 eagler
  // BrowserPeerTransport sendSignal 的 route==='rtc' 队列，上限 64）。open 时按序 flush。
  let outQueue = [];

  function deliver(m) {
    if (typeof onMessage === 'function') onMessage(m);
    for (const cb of msgListeners) cb(m);
  }

  function deliverSignal(m) {
    if (!msgListeners.length) { pendingSignals.push(m); return; }
    deliver(m);
  }

  function sendRaw(out) {
    if (!out) return true;                       // 未知 BRO 消息：调用方已决定静默丢弃
    if (ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(out)); return true; } catch (_) { /* 落到队列 */ }
    }
    // WS 非 OPEN：入队，open 时按序补发。满则丢最旧（保留最新协商状态）。
    if (outQueue.length >= outQueueCap) outQueue.shift();
    outQueue.push(out);
    return true;
  }

  function flushQueue() {
    if (!ws || ws.readyState !== 1) return;
    const q = outQueue; outQueue = [];
    for (const out of q) {
      try { ws.send(JSON.stringify(out)); } catch (_) { break; } // 刚断链：剩余丢弃
    }
  }

  function scheduleRetry() {
    if (manualClose || retryTimer) return;
    retryTimer = setTimeoutFn(() => { retryTimer = null; connect(); }, retryDelayMs);
    retryDelayMs = Math.min(retryCapMs, retryDelayMs * 2);
  }

  function connect() {
    settled = false;
    clearTimeoutFn(connectTimer);
    try { ws = new Ws(url); } catch (_) { scheduleRetry(); return; }
    const current = ws;
    // 连接超时：socket 既不 open 也不 error 时主动重建，避免永久悬挂。
    connectTimer = setTimeoutFn(() => {
      connectTimer = null;
      if (settled || manualClose) return;
      settled = true;
      try { current.close(); } catch (_) { /* close 事件会触发 scheduleRetry */ }
      if (!retryTimer && !manualClose) scheduleRetry();
    }, connectTimeoutMs);
    current.addEventListener('open', () => {
      if (settled) return;
      settled = true;
      clearTimeoutFn(connectTimer); connectTimer = null;
      retryDelayMs = Math.max(1, retryBaseMs | 0);          // 成功连接：退避复位
      flushQueue();
      openListeners.forEach((cb) => cb({ url }));
    });
    current.addEventListener('message', (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (!m || typeof m !== 'object') { deliver(m); return; }
      if (m.type === 'signal') {
        const from = Number(m.from);
        if (m.description) deliverSignal({ kind: 'description', room, from, to: player, description: m.description });
        else if (m.candidate) deliverSignal({ kind: 'ice', room, from, to: player, candidate: m.candidate });
        return;
      }
      // G2：高席位请求本端（低席位）做 ICE restart。relay 转发只带 {type,from}，
      // 这里补齐 room/to 让 NetPeer._onSignal 的四重过滤放行。
      if (m.type === 'ice-restart-request') {
        deliverSignal({ type: 'ice-restart-request', room, from: Number(m.from), to: player });
        return;
      }
      // G1：relay 广播的 rtc-replace*（无 from/room）转给 NetPeer 的 G1 状态机。
      // 这些是【全房间广播】，不是点对点信令——relay 不带 from，netcode 的 G1
      // 分支也在点对点 from/to 过滤之前处理它们，所以【绝不能伪造 from】：
      // 旧代码写 from:1-player 在 2 人房恰好等于对端，但 3~4 人房里 player=2
      // 会得到 from:-1，player=0 会把所有广播误标成席位 1。2~4 人统一不注入
      // from（relay 若将来带真实 from，会经 ...m 原样透传）。to 同样不参与过滤。
      if (m.type === 'rtc-replacing' || m.type === 'rtc-replace' ||
          m.type === 'rtc-replaced' || m.type === 'rtc-replace-failed' ||
          m.type === 'rtc-replace-capable') {
        deliverSignal({ ...m, room });
        return;
      }
      // peers / peer-join / route / error 等控制面消息交给 adapter 处理。
      deliver(m);
    });
    current.addEventListener('close', () => {
      clearTimeoutFn(connectTimer); connectTimer = null;
      closeListeners.forEach((cb) => cb({ url, manual: manualClose }));
      if (!manualClose) scheduleRetry();
    });
    current.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      clearTimeoutFn(connectTimer); connectTimer = null;
      try { current.close(); } catch (_) { /* noop */ }
      scheduleRetry();
    });
  }

  const facade = {
    get ws() { return ws; },
    get url() { return url; },
    get ready() { return !!ws && ws.readyState === 1; },
    get queued() { return outQueue.length; },            // 单测/诊断：当前出站队列长度
    send(msg) {
      if (!msg || typeof msg !== 'object') return false;
      let out = null;
      if (msg.kind === 'description' && msg.description) {
        // G1：替换期 SDP 必须带 generation，relay 在 rtcGeneration>0 时强校验。
        out = { type: 'signal', to: msg.to, description: msg.description,
          ...(msg.generation > 0 ? { generation: msg.generation | 0 } : {}) };
      } else if (msg.kind === 'ice' && msg.candidate) {
        out = { type: 'signal', to: msg.to, candidate: msg.candidate,
          ...(msg.generation > 0 ? { generation: msg.generation | 0 } : {}) };
      } else if (msg.kind === 'join') {
        // 连接归属已由 URL query 完成；relay 无 join 语义（且缺 type 会被 1008 拒绝）。
        return true;
      } else if (msg.kind === 'renegotiate' || msg.kind === 'renegotiate-direct') {
        // relay 常规信令路径无 seat 绑定、也不过滤 SDP 的 offer/answer 角色，
        // 不改变 initiator 的 renegotiate 无需转发；需要重建 PC 的一端自己会重发 offer。
        return true;
      } else if (msg.type === 'rtc-ready') {
        out = msg.generation > 0
          ? { type: 'rtc-ready', generation: msg.generation | 0 }
          : (msg.rtcReplace === true ? { type: 'rtc-ready', rtcReplace: true } : { type: 'rtc-ready' });
      } else if (msg.type === 'rtc-replace-request') {
        // G1：ICE restart 用尽后请求 relay 协调替换；generation 由 relay 校验。
        out = { type: 'rtc-replace-request', generation: msg.generation | 0 };
      } else if (msg.type === 'peer-disconnected') {
        // 对齐 eagler：DC 掉线广播，relay 在 route==='rtc' 时转发并对端据此判失败。
        out = { type: 'peer-disconnected' };
      } else if (msg.type === 'ice-restart-request') {
        // G2：高席位请求低席位重启 ICE。relay 只接受 {type,to}（from 由 relay 填）。
        out = { type: 'ice-restart-request', to: msg.to };
      }
      if (!out) return true;              // 未知 BRO 消息：静默丢弃，不喂给 relay
      return sendRaw(out);
    },
    notifyRtcReady(opts) {
      // G1：替换期每次 DC open 都要重新报 generation（facade 层的 rtcReadySent
      // 幂等只适用于初始建连；替换由 NetPeer._signalRtcReady 直发，不走此路）。
      if (rtcReadySent && !(opts && opts.generation > 0)) return false;
      rtcReadySent = true;
      if (opts && opts.generation > 0) return sendRaw({ type: 'rtc-ready', generation: opts.generation | 0 });
      return sendRaw({ type: 'rtc-ready' });
    },
    onMessage(cb) {
      msgListeners.push(cb);
      if (pendingSignals.length) {
        const queued = pendingSignals;
        pendingSignals = [];
        for (const m of queued) deliver(m);
      }
      return this;
    },
    onOpen(cb) { openListeners.push(cb); return this; },
    onClose(cb) { closeListeners.push(cb); return this; },
    close() {
      manualClose = true;
      clearTimeoutFn(retryTimer);
      clearTimeoutFn(connectTimer);
      retryTimer = connectTimer = null;
      outQueue.length = 0;
      if (ws) { try { ws.close(); } catch (_) { /* noop */ } }
      return true;
    },
  };
  connect();
  return facade;
}

/** Lua 字符串字面量（只用于自机类名/系统 csv，内容受限）。 */
function luaStr(v) {
  if (v === null || v === undefined) return 'nil';
  return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ') + '"';
}

/**
 * 规整 launcher 下发的 netplayLoadouts。
 * 支持 ['reimu_player', ...] 与 [{char|character, systems|broSystems, index}]，
 * 也容忍按槽位索引的对象。character 也接受 launcher 下发的数字索引
 * （0=reimu,1=marisa,2=chiruno,3=aya，见 product-catalog BRO_MULTIPLAYER_LOADOUTS）。
 * 缺项留空（Lua 侧保持默认自机）。
 */
const BRO_CHAR_CLASSES = ['reimu_player', 'marisa_player', 'chiruno_player', 'aya_player'];
function normalizeNetplayLoadouts(loadouts, count) {
  const out = [];
  const push = (slot, raw) => {
    const p = Number(slot);
    if (!Number.isInteger(p) || p < 0 || p >= count) return;
    if (out.some((x) => x.slot === p)) return;
    let char = null, systems = '', index = 1;
    if (typeof raw === 'string') char = raw;
    else if (raw && typeof raw === 'object') {
      char = typeof raw.char === 'string' ? raw.char
        : (typeof raw.character === 'string' ? raw.character
          : (Number.isInteger(raw.character) && raw.character >= 0 && raw.character < BRO_CHAR_CLASSES.length
            ? BRO_CHAR_CLASSES[raw.character] : null));
      const sys = raw.systems || raw.broSystems;
      if (Array.isArray(sys)) systems = sys.filter((n) => Number.isInteger(n) && n >= 1 && n <= 255).join(',');
      else if (typeof sys === 'string') systems = sys;
      const idx = Number(raw.index);
      if (Number.isInteger(idx) && idx >= 1 && idx <= 4) index = idx;
    }
    if (!char && !systems) return;
    out.push({ slot: p, char: char || 'reimu_player', systems, index });
  };
  if (Array.isArray(loadouts)) {
    loadouts.forEach((raw, i) => push(i, raw));
  } else if (loadouts && typeof loadouts === 'object') {
    for (const [k, raw] of Object.entries(loadouts)) push(k, raw);
  }
  return out.sort((a, b) => a.slot - b.slot);
}

/**
 * 把房间选项（房主选定的全队系统 + 章节游玩队列）映射成 Lua 表构造表达式。
 * 纯函数便于单测；只输出合法整数组，缺省交给 Lua 侧回落。
 * 这些字段由 launcher 经 configure.options 下发（netplayBro*），其他作品不会带上。
 */
export function broRoomOptionsExpression(options) {
  const o = options && typeof options === 'object' ? options : {};
  const arr = (v, max, dedupe) => {
    if (!Array.isArray(v)) return null;
    const seen = new Set(), out = [];
    for (const n of v) {
      if (!Number.isInteger(n) || n < 1 || n > max) continue;
      if (dedupe && seen.has(n)) continue;
      seen.add(n);
      out.push(String(n));
    }
    return '{' + out.join(',') + '}';
  };
  const systems = arr(o.netplayBroSystems, 11, true);
  const queue = arr(o.netplayBroStageQueue, 19, false);
  const parts = [];
  if (systems !== null) parts.push('systems=' + systems);
  if (queue !== null) parts.push('queue=' + queue);
  // 3AR：房间难度 0=Vanilla(当前弹幕) / 1=Legacy(legacy 4.0 弹幕)。
  // 只接受 0/1；缺省（单人/未指定）不写该字段 → Lua 侧保持默认 Hard。
  if (o.netplayDifficulty === 0 || o.netplayDifficulty === 1) {
    parts.push('legacy=' + (o.netplayDifficulty === 1 ? 'true' : 'false'));
  }
  // 3AV：难度 2/3 是独立章节入口（非 19 关队列）。legacy 保持 Hard(缺省)，
  // 额外下发 chapter 让 Lua 把首关指向独立 stage group；静态 label 映射，
  // 不信任外部字符串，零新协议字段（仍走 configure.options.netplayDifficulty）。
  if (o.netplayDifficulty === 2) parts.push("chapter='aex'");
  if (o.netplayDifficulty === 3) parts.push("chapter='badapple'");
  return '{' + parts.join(',') + '}';
}

/**
 * 把 BRO 的 survey 报告（rtt50 毫秒、route direct/turn）转成 eagler 严格时序对象。
 *
 * 对齐要点：
 *  - BRO 用毫秒浮点、direct|turn；eagler 要微秒整数、rtc|relay|spectator。
 *  - rttP95Us → fullDelay 由官方公式反推（fullDelay 是派生量，不能自由填）。
 *  - samples 官方要求 96..120；BRO 单次 survey 只有 count 发（默认 8），
 *    **这里用声明窗口 96 并保留 measuredLost 的实测比例**（诚实标注：这是声明采样窗，
 *    不是伪造 96 个实测样本）。接入 eagler 时按其 sampling 窗口重载即可。
 *
 * @param {object} m  BRO survey 报告或单链路报告：{rtt50|rttMs|rttP95Us, route|path, lost?, sent?, samples?}
 * @param {object} opts {automatic?, adonisMode?, samples?, spectator?}
 * @returns {object|null} 过 isValidNetplayTiming 的对象；无法构造时返回 null
 */
export function toNetplayTiming(m, opts = {}) {
  if (!m || typeof m !== 'object') return null;
  const spectator = opts.spectator === true || m.route === 'spectator' || m.path === 'spectator';
  if (spectator) {
    // spectator 路线仍需满足数值约束；给最小合法 RTT，由公式定 fullDelay。
    m = { ...m, rttP95Us: 1000, route: 'spectator' };
  }
  let rttP95Us;
  if (Number.isFinite(m.rttP95Us)) rttP95Us = clampInt(m.rttP95Us, 1, 1_000_000, 1000);
  else {
    // BRO 现有报告是 rtt50（毫秒，浮点）。P95 用 ms * 1000 * 1.5 作保守估计。
    const ms = Number.isFinite(m.rttP95Ms) ? m.rttP95Ms
      : Number.isFinite(m.rtt50) ? m.rtt50
      : Number.isFinite(m.rttMs) ? m.rttMs : 0.7;
    rttP95Us = clampInt(ms * 1000 * 1.5, 1, 1_000_000, 1000);
  }
  // fullDelay 由官方公式派生，不可自由指定。
  const fullDelay = Math.max(1, Math.ceil(Math.floor(rttP95Us / 2) * 60 / 1_000_000));
  // automatic 模式下 inputDelay = fullDelay - predictionReserve，且必须 <= 9。
  // 高 RTT（fullDelay 太大）会让 automatic 落入契约无解区（fullDelay>11），
  // 此时降级为 manual（automatic=false），inputDelay 可独立取 0..9。
  let automatic = opts.automatic !== false;
  const manualInputDelay = clampInt(opts.inputDelay, 0, 9,
    Math.min(9, Math.max(0, fullDelay - 2)));
  if (automatic) {
    const probeReserve = Math.min(2, Math.max(0, fullDelay - 1));
    if (Math.max(0, fullDelay - probeReserve) > 9) automatic = false;
  }
  let adonisMode = opts.adonisMode === 1 ? 1 : 2;
  const reserveBudget = fullDelay - (automatic ? 1 : 0);
  // adonisMode 2 要求预算 0 时 reserve!=0（不可能，因为 reserve<=budget=0）→ 该组合无解；
  // 此时退回 adonisMode 1（reserve=0 合法）。这是契约本身的边界，不是我们的自由裁量。
  if (adonisMode === 2 && reserveBudget === 0) adonisMode = 1;
  const mode = adonisMode;
  const predictionReserve = mode === 1 ? 0 : Math.min(2, reserveBudget);
  const inputDelay = automatic ? Math.max(0, fullDelay - predictionReserve) : manualInputDelay;
  const sent = Number.isFinite(m.sent) ? m.sent : 0;
  const lost = Number.isFinite(m.lost) ? m.lost : 0;
  const samples = clampInt(opts.samples ?? m.samples ?? 96, 96, 120, 96);
  const rawRoute = String(m.route || m.path || 'direct').toLowerCase();
  const route = spectator ? 'spectator' : (rawRoute === 'turn' || rawRoute === 'relay' ? 'relay' : 'rtc');
  const out = {
    phase: 'ready', automatic, adonisMode: mode,
    inputDelay, fullDelay, predictionReserve,
    rttP95Us, samples,
    lost: clampInt(lost / Math.max(1, sent) * samples, 0, 72, 0),
    route,
  };
  return isValidNetplayTiming(out) ? out : null;
}

// ---------------------------------------------------------------------------
// KeyboardEvent.code → VK（BRO input.mjs 注入用数值 vk）
// ---------------------------------------------------------------------------

const CODE_VK = Object.freeze({
  KeyZ: 90, KeyX: 88, KeyC: 67, KeyV: 86,
  ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39,
  ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, ControlRight: 17,
  Space: 32, Enter: 13, Escape: 27, KeyA: 65, KeyB: 66, KeyD: 68,
  KeyS: 83, KeyW: 87, KeyQ: 81, KeyE: 69, KeyR: 82, KeyF: 70,
  Digit1: 49, Digit2: 50, Digit3: 51, Digit4: 52, Digit5: 53,
});
export function codeToVk(code) { return CODE_VK[String(code)] ?? null; }

// ---------------------------------------------------------------------------
// 主适配器：EaglerRuntimeAdapter
// ---------------------------------------------------------------------------

/**
 * @typedef {object} AdapterOptions
 * @property {string}   game          eagler GameId（BRO 尚未注册进 product-catalog，默认 'bro'；
 *                                    接入时由网站决定正式 id，构造参数可覆盖）
 * @property {number}   epoch         runtimeEpoch；缺省时从 URL 读，再缺省用 Date.now()
 * @property {function} post          出站消息函数 (msg) => void；默认 parent.postMessage(msg,'*')
 * @property {object}   multi         BROMultiplayer 实例（可选；configure 时也可注入工厂）
 * @property {object}   input         attachInput() 返回值（可选）
 * @property {object}   storage       createStorage() 返回值（可选，供 list/read/write/sync）
 * @property {object}   resourceCache createResourceCache() 返回值（可选，resources 命令按 hash 缓存导入包）
 * @property {function} launchHook    launch 前 await 的启动函数（可选，runtime 入口用）
 * @property {object}   messageTarget 仅接受来自该 window 的消息（可选，协议壳用）
 * @property {string}   allowedOrigin 仅接受该 origin 的消息（可选，协议壳用）
 * @property {function} getFrameHealth   () => {fps,maxGapMs,frameMs}（可选）
 * @property {function} getAudioHealth   () => {queuedMs,backend,underruns}（可选）
 * @property {object}   transport     peerTransportGlobal 桥接对象（可选，见下）
 */

export class EaglerRuntimeAdapter {
  constructor(opts = {}) {
    this.game = String(opts.game || 'bro');
    // eagler 的 ready.saveRoot 必须与 product-catalog 的 storage.saveRoot 对齐。
    // BRO 目录声明 '/bro'（见 product-catalog.mjs）；用构造参数可覆盖。
    this.saveRoot = String(opts.saveRoot || '/bro');
    this.epoch = isRuntimeProtocolEpoch(opts.epoch) ? opts.epoch
      : (readRuntimeEpoch() ?? (typeof Date !== 'undefined' ? Date.now() : 1));
    // Date.now() 是毫秒正整数，天然 > 0 且 safe integer；极端fallback保底 1。
    if (!isRuntimeProtocolEpoch(this.epoch)) this.epoch = 1;
    this.post = typeof opts.post === 'function' ? opts.post
      : ((m) => { if (typeof parent !== 'undefined' && parent.postMessage) parent.postMessage(m, '*'); });
    this.multi = opts.multi || null;
    this.input = opts.input || null;
    this.storage = opts.storage || null;
    this.resourceCache = opts.resourceCache || null;
    this.launchHook = typeof opts.launchHook === 'function' ? opts.launchHook : null;
    this.messageTarget = opts.messageTarget || (typeof parent !== 'undefined' ? parent : null);
    this.allowedOrigin = String(opts.allowedOrigin || (typeof location !== 'undefined' ? location.origin : '*'));
    this.addEventListenerImpl = typeof opts.addEventListener === 'function' ? opts.addEventListener
      : ((type, fn) => { if (typeof addEventListener === 'function') addEventListener(type, fn); });
    this.removeEventListenerImpl = typeof opts.removeEventListener === 'function' ? opts.removeEventListener
      : ((type, fn) => { if (typeof removeEventListener === 'function') removeEventListener(type, fn); });
    this.getFrameHealth = typeof opts.getFrameHealth === 'function' ? opts.getFrameHealth : null;
    this.getAudioHealth = typeof opts.getAudioHealth === 'function' ? opts.getAudioHealth : null;
    this.ccall = typeof opts.ccall === 'function' ? opts.ccall
      : (this.multi && this.multi.ccall) || null;
    this.multiFactory = typeof opts.multiFactory === 'function' ? opts.multiFactory : null;
    // 阶段 3AZ：联机主循环接线状态（诊断用，随 runtime-info 上报）。
    this.multiStarted = false;
    this.multiModule = null;
    this.netplayWiring = null;
    this.netplayConnectError = null;
    this.netplayFrameError = null;
    this.netplayLoadoutsApplied = 0;
    // fs 后端（可选注入）：{list(), read(path), write(path,bytes), remove(path)}。
    // 未注入时退回 storage.inspect + ccall BRO_fs_*（接入 eagler 时按其 FS 桥接）。
    this.fs = opts.fs || null;

    this.phase = 'ready';                 // ready → prelaunch → live
    this.config = { music: 'ogg', options: {} };
    this.launchSerial = 0;
    this.firstFrameSent = false;
    // 共有问题 #37：房间预览 / 再开一局。
    //  - roomPreviewed：prepare-room 已经把 WASM boot 到原生主菜单（房间阶段可见画面）。
    //  - previewMode ：预览阶段（未 launch）拒绝键盘，避免在房间里按出单机对局。
    //  - matchArmed  ：本局对局确实离开过主菜单后才允许判「玩家退回了主菜单」。
    //  - launchCount ：本页第几次 launch，>0 表示需要在 boot 之后重下发 match。
    this.roomPreviewed = false;
    this.previewMode = false;
    this.matchArmed = false;
    this.launchCount = 0;
    this.reportedMenuReturn = false;
    this._resetBossClearState();
    this.firstFrameSerial = null;
    this.bootPromise = null;
    this.frameTimer = null;
    this.eventBus = new Set();
    this._onMessage = null;
    this._periodicMs = Number.isFinite(opts.periodicMs) ? Math.max(100, opts.periodicMs) : 1000;

    /** peerTransportGlobal：BRO 侧传输桥（命名按 eagler __<game>PeerTransport 约定）。
     *  eagler 官方公开文档未给出其逐方法签名（见 PROBE_3V 边界），因此这里做成
     *  「注入优先 + 默认桥」：宿主注入同名对象则透明转发；否则用 BRO 自带 NetMesh
     *  的最小适配面。接入网站时按实际端口核对方法名即可，改这里一处。 */
    this.transportName = opts.transportName || `__${this.game}PeerTransport`;
    this.transport = opts.transport || null;

    /** 观战阶段 A：发布端（player-0 上传 0xe8 帧）/ 观战端（收帧确定性重演）。
     *  两者都只在 netplay* 配置带 spectator 标志时按需构造，普通对局零影响。 */
    this.spectatorClient = null;
    this.spectatorUploader = null;
    this.spectatorPlayback = null;
    this.spectatorFrame = 0; // 发布端对局内帧号（0 起，观战端从 0 连续取）
    this.WebSocketCtor = opts.WebSocketCtor || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    this.netFactory = opts.netFactory || null; // 注入 Lua 门面：{call,jsonCall,ccall}
  }

  // ---- 生命周期 -----------------------------------------------------------

  /** 开始收 postMessage；立即上报 ready 事件。 */
  attach() {
    if (!this._onMessage) {
      this._onMessage = (event) => {
        if (event && this.messageTarget && event.source && event.source !== this.messageTarget) return;
        if (event && this.allowedOrigin !== '*' && event.origin && event.origin !== this.allowedOrigin) return;
        return this._handleMessage(event && event.data);
      };
      this.addEventListenerImpl('message', this._onMessage);
    }
    this._emit('ready', { saveRoot: this.saveRoot });
    if (typeof setInterval === 'function' && !this.frameTimer) {
      this.frameTimer = setInterval(() => this._emitPeriodic(), this._periodicMs);
    }
    this._installTransportGlobal();
    return this;
  }

  detach() {
    if (this._onMessage) this.removeEventListenerImpl('message', this._onMessage);
    this._onMessage = null;
    if (this.frameTimer && typeof clearInterval === 'function') clearInterval(this.frameTimer);
    this.frameTimer = null;
    return this;
  }

  /** 订阅本地事件（便于宿主转成 DOM/日志；不影响 postMessage 上报）。 */
  on(fn) { this.eventBus.add(fn); return () => this.eventBus.delete(fn); }

  _emit(event, payload) {
    const msg = makeRuntimeEvent(this.game, this.epoch, event, payload);
    try { this.post(msg); } catch { /* 宿主可能已关闭 */ }
    for (const fn of this.eventBus) { try { fn(event, payload, msg); } catch { /* 订阅者异常不影响协议 */ } }
    if (event === 'first-frame') this.firstFrameSent = true;
    return msg;
  }

  _emitPeriodic() {
    if (this.phase !== 'live') return;
    if (this.getFrameHealth) {
      const h = this.getFrameHealth() || {};
      this._emit('frame-health', {
        fps: Number.isFinite(h.fps) ? h.fps : 60,
        maxGapMs: Number.isFinite(h.maxGapMs) ? h.maxGapMs : 0,
        frameMs: Number.isFinite(h.frameMs) ? h.frameMs : 16.7,
      });
    }
    if (this.getAudioHealth) {
      const a = this.getAudioHealth() || {};
      this._emit('audio-health', {
        queuedMs: Number.isFinite(a.queuedMs) ? a.queuedMs : 0,
        minQueuedMs: Number.isFinite(a.minQueuedMs) ? a.minQueuedMs : 0,
        backend: String(a.backend || 'webaudio'),
        underruns: Number.isFinite(a.underruns) ? a.underruns : 0,
        robust: a.robust !== false,
      });
    }
  }

  /** 由渲染循环在首帧呈现后调用一次（每个 launchSerial 一次）。幂等。 */
  notifyFirstFrame(launchSerial) {
    // 共有问题 #37：以前这里是「整页只发一次」的布尔量。房间现在会复用同一个
    // WASM 实例连开第二局（预览 → 开始游戏 → 退回主菜单 → 再开始游戏），
    // 而 eagler 的 launch() 只在 roomReturnSupported 时按 launchSerial 等
    // 对应的 first-frame（runtime.ts:590 过滤掉旧 serial），一次性布尔会让
    // 第二次 launch 一直等到 122s 超时才收尾。改成按 serial 判重。
    const serial = launchSerial === undefined || launchSerial === null ? this.launchSerial : launchSerial;
    // 房间预览 boot 出的主菜单不是「本局首帧」：此时还没有 launch，eagler 侧
    // launchRequested=false，报上去只会被启动器当成提前呈现（browser-session
    // 会顺手 launchAcknowledged）。等真正的 launch 到了再按 serial 上报。
    if (this.previewMode && this.launchCount === 0) { this.phase = 'live'; return false; }
    if (this.firstFrameSent && this.firstFrameSerial === serial) return false;
    this.firstFrameSerial = serial;
    this.phase = 'live';
    this._emit('first-frame', { launchSerial: serial });
    return true;
  }

  /** 上报 netplay 时序；自动转成 eagler 严格形状。 */
  reportNetplayTiming(report, opts = {}) {
    const timing = toNetplayTiming(report, opts);
    if (!timing) {
      const routeLabel = report ? String(report.path || report.route || '') : '';
      this._emit('error', { message: 'invalid-netplay-timing', error: routeLabel });
      return null;
    }
    // eagler 的时序上报走 network-request 事件（可选事件白名单），宿主据此读取。
    this._emit('network-request', { type: 'timing', timing });
    return timing;
  }

  // ---- 命令分发 -----------------------------------------------------------

  _handleMessage(data) {
    const parsed = parseRuntimeCommand(data, this.game, this.epoch);
    if (!parsed) return null;             // 信封不符：静默丢弃（与官方一致）
    const { command, request } = parsed;
    const payload = data || {};
    try {
      const result = this._dispatch(command, payload);
      // 异步命令（当前仅 sync）：flush 落盘完成后才回包，使 launcher 的
      // `await sync()` 真正等到数据落 IndexedDB，而不是拿到 ok 就走。
      if (result && result.deferred && typeof result.deferred.then === 'function') {
        result.deferred.then(
          (value) => {
            if (request === undefined) return;
            const extra = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
            this._reply(request, true, { ...(result.response || {}), ...extra });
          },
          (e) => { if (request !== undefined) this._reply(request, false, { error: String(e && e.message || e) }); },
        );
        return result;
      }
      if (request !== undefined) {
        this._reply(request, true, result && result.response);
      }
      return result;
    } catch (e) {
      if (request !== undefined) this._reply(request, false, { error: String(e && e.message || e) });
      this._emit('error', { message: `command:${command}`, error: String(e && e.message || e) });
      return null;
    }
  }

  _reply(request, ok, extra) {
    this.post(makeRuntimeResponse(this.game, this.epoch, request, ok, extra || {}));
  }

  /** 把 configure.options 里的 BRO 专属设置下发到游戏本体。
   *  configure（prelaunch）与 launch 各调一次：前者覆盖「先配置后进关」，
   *  后者兜底「setting 表在 boot 之后才就绪」。expr 为 '{}' 时无专属项，跳过。
   *  bro_eval 失败（WASM 尚未 boot）不打断协议，complete_load 会再 flush。 */
  applyWebSettings() {
    if (!this.ccall || typeof this.ccall !== 'function') return false;
    const options = (this.config && this.config.options) || {};
    const expr = broWebSettingsExpression(options);
    if (expr === '{}') return false;
    try {
      this.ccall('bro_eval', 'string', ['string'],
        [`return tostring(BRO_web_apply_settings(${expr}))`]);
      return true;
    } catch { return false; }
  }

  /** 把房主选定的系统/章节队列下发到游戏本体（configure 与 launch 各调一次，
   *  与 applyWebSettings 同样的双调用兜底）。房间选项只在联机 configure 里出现；
   *  WASM 尚未 boot 时 bro_eval 失败不致命，launch 时会重放。 */
  applyRoomOptions() {
    if (!this.ccall || typeof this.ccall !== 'function') return false;
    const options = (this.config && this.config.options) || {};
    const expr = broRoomOptionsExpression(options);
    if (expr === '{}') return false;
    try {
      this.ccall('bro_eval', 'string', ['string'],
        [`return tostring(BRO_room_setup(${expr}))`]);
      return true;
    } catch { return false; }
  }

  /** Lua VM 建立后的唯一真正下发点。
   *  configure/launch 里的两次 apply 都早于 bro_boot：那时 ccall 尚未注入、
   *  Lua 状态 L 也不存在，调用只会静默返回 false。runtime_entry 在 bro_boot
   *  成功之后、进关之前调用本方法，网页设置与房间选项才真正落到游戏里。 */
  applyAfterBoot() {
    const webSettingsApplied = this.applyWebSettings();
    const roomOptionsApplied = this.applyRoomOptions();
    this._emit('runtime-info', {
      renderer: 'webgl2', architecture: 'wasm32-lua515',
      version: 'bro-5.1.2+3v', epoch: this.epoch, phase: 'boot',
      webSettingsApplied, roomOptionsApplied,
    });
    return { webSettingsApplied, roomOptionsApplied };
  }

  _dispatch(command, p) {
    switch (command) {
      case 'configure':    return this._cmdConfigure(p);
      case 'resources':    return this._cmdResources(p);
      case 'keyboard':     return this._cmdKeyboard(p);
      case 'keyboard-clear': return this._cmdKeyboardClear();
      case 'touch-controls': return { ok: true };
      case 'touch-cancel': return { ok: true };
      case 'direct-touch': return { ok: true };
      case 'launch':       return this._cmdLaunch(p);
      // 共有问题 #37：房间预览 / 交回界面。以前这两条落到 default
      // `{ok:true, ignored:true}`，启动器拿不到 presented=true，房间阶段
      // （RoomWorkspace 的就绪遮罩）就一直盖在没 boot 的 iframe 上。
      case 'prepare-room': return this._cmdPrepareRoom(p);
      case 'return-room':  return this._cmdReturnRoom(p);
      case 'list':         return this._cmdList();
      case 'read':         return this._cmdRead(p);
      case 'write':        return this._cmdWrite(p);
      case 'remove':       return this._cmdRemove(p);
      case 'sync':         return this._cmdSync();
      case 'playback':     return this._cmdPlayback(p);
      case 'spectator-playback': return this._cmdSpectatorPlayback(p);
      default:             return { ok: true, ignored: true };  // 可选命令未实现：ok，不破坏宿主流程
    }
  }

  // ---- 共有问题 #37：房间预览 / 主菜单生命周期 ---------------------------

  /**
   * prepare-room（eagler 房间契约，见 launcher/tests/browser/test-room-native-preview.mjs）：
   * 把 runtime boot 到原生主菜单并**停在**主菜单，让房间阶段就能看到真正的游戏
   * 画面；随后的 launch 复用同一个 WASM 实例开联机局。
   *
   * 为什么必须先有它：以前本命令落进 _dispatch 的 default（`ignored:true`），
   * 启动器的 prepareRoomPreview 要求回包 presented===true（runtime.ts:1081），
   * 于是 roomPreviewSupported/roomPreview 永远为 false，RoomWorkspace 的
   * 「游戏已加载，等待准备」遮罩不会撤（browser-session.ts 的 presentPreview
   * 注释就写着 "Runtime title previews are optional"）。
   */
  _cmdPrepareRoom() {
    this.previewMode = true;
    if (this.roomPreviewed) return { response: { ok: true, presented: true } };
    const boot = this.prepareRoomHook || this.launchHook;
    if (typeof boot !== 'function') return { response: { ok: true, presented: false, reason: 'no-boot' } };
    const deferred = this._bootOnce(boot)
      .then(async () => {
        // 预览只允许停在主菜单：若 startBRO 收尾时（它 boot 完会自己调一次
        // startNetplayIfConfigured）已经按 netplay 配置起了对局，必须收回，
        // 否则房间还在「游戏已加载」时游戏已经进关了。
        if (this.multiStarted) {
          this.multi?.reset?.();
          this.multiStarted = false;
          this.matchArmed = false;
          this.netplayWiring = null;
          this._resetBossClearState();
          this._forceMenu();
        }
        // 最佳努力等原生主菜单：等不到也回 presented=true —— 这时玩家看到的是
        // BRO 自己的加载/菜单画面（不是启动器的 overlay），不该算准备失败。
        const menu = await this._waitForStage('menu', 20000);
        this.roomPreviewed = true;
        this.matchArmed = false;
        return { ok: true, presented: true, menu };
      });
    return { deferred, response: { ok: true } };
  }

  /** return-room：对局结束后把画面交回原生主菜单（BRO 没有单独的标题界面，
   *  主菜单就是 stage menu，见 game/THlib/UI/title.lua:3）。 */
  _cmdReturnRoom() {
    // Round12：对齐 eagler 端口 f7814a8d2——managed Relay 每次批准的重启都发
    // 新 signaling ticket；return-room 不清退上一局 run，旧 multi / _relaySignal
    // 会继续消费已退役 run 的信令（正常「结算→返回房间→再开一局」流程即可触发）。
    // 注意：游戏内回主菜单走 observeStage→noteReturnedToMenu（另一条路径），
    // 那里刻意保留 multi 供 rematch 复用，本清理只作用于显式 return-room 命令。
    if (this._relaySignal && this.multi) {
      const previous = this.multi;
      this.multi = null;
      this.multiStarted = false;
      this.matchArmed = false;
      // Round35：Round12 的 return-room 退役只 null 掉引用 + disconnect multi，
      // 但 multi.disconnect→net.close() 不碰信令 WS。facade.close()（唯一置
      // manualClose 并 ws.close() 的入口）全仓无调用点 → 旧 run 的 signalClients
      // 恒 >0，relay maybeDeleteRun 永不回收；旧 facade 的监听仍活、迟到信令
      // 会经 multi.on('error') 误发新会话。关闭前先关 socket。
      if (this._relaySignal && typeof this._relaySignal.close === 'function') {
        try { this._relaySignal.close(); } catch (_) { /* 门面已失效不影响清理 */ }
      }
      this._relaySignal = null;
      this._netStartRequested = false;
      this._rtcReadyWired = false;
      this._watchdogWired = false;
      this._gateOpenWired = false;
      this._delayProbeArmed = false;
      this.netplayRoute = null;
      this.netplayDelayProbe = null;
      this.netplayConnectError = null;
      globalThis.__eaglerNetplayLanActive = false;
      globalThis.__eaglerNetplayTransport = 'connecting';
      previous.disconnect();
    }
    const hook = this.returnRoomHook;
    const deferred = Promise.resolve()
      .then(() => (typeof hook === 'function' ? hook() : this._forceMenu()))
      .then(async () => {
        const menu = await this._waitForStage('menu', 15000);
        this.previewMode = true;
        this.roomPreviewed = true;
        this.matchArmed = false;
        return { ok: true, presented: true, menu };
      });
    return { deferred, response: { ok: true } };
  }

  /** 只 boot 一次：prepare-room 与随后的 launch 共享同一个 boot promise。 */
  _bootOnce(hook) {
    if (!this.bootPromise) {
      this.bootPromise = Promise.resolve()
        .then(() => hook())
        .catch((error) => { this.bootPromise = null; throw error; });
    }
    return this.bootPromise;
  }

  /** 让 Lua 回原生主菜单（stage.Set 见 game/THlib/ext/ext_replay.lua:113）。 */
  _forceMenu() {
    if (typeof this.ccall !== 'function') return false;
    try {
      this.ccall('bro_eval', 'string', ['string'], ["stage.Set('none','menu') return 'true'"]);
      return true;
    } catch { return false; }
  }

  /** 读 Lua 当前场景名（'menu' 即原生主菜单）。 */
  _stageName() {
    if (typeof this.ccall !== 'function') return '';
    try {
      const name = this.ccall('bro_eval', 'string', ['string'],
        ['return tostring(stage.current_stage and stage.current_stage.stage_name or "")']);
      return typeof name === 'string' ? name : '';
    } catch { return ''; }
  }

  async _waitForStage(name, timeoutMs) {
    const deadline = Date.now() + (Number.isFinite(timeoutMs) ? timeoutMs : 20000);
    while (Date.now() < deadline) {
      if (this._stageName() === name) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  }

  /**
   * 帧循环每 ~500ms 调一次。只有「本局确实离开过主菜单」之后又看到 menu，
   * 才认定玩家中途退回了主菜单：startMatch 下发到 Lua 真正切场景之间会短暂
   * 仍停在 menu，不能一看到 menu 就报退出。
   */
  observeStage(stageName) {
    const name = stageName === undefined || stageName === null ? '' : String(stageName);
    if (!name) return false;
    if (!this.multiStarted) { this.matchArmed = false; return false; }
    if (name !== 'menu') { this.matchArmed = true; return false; }
    if (!this.matchArmed) return false;
    return this.noteReturnedToMenu();
  }

  /**
   * 玩家在本机回到了原生主菜单：房间必须收到信号，否则启动器一直以为
   * runtime 还在对局里（launched=true + 座位仍占用），下一次「开始游戏」在
   * launchRoom 的 `phase !== 'prepared'` 断言处抛 room.resourcesUnavailable
   * （browser-session.ts:904-960）。这里复用「游戏内退出」的 exit 事件，
   * launcher 的 leaveRoom 判定（returnToMenu && 联机产品）会释放座位、
   * 回房间待准备态，从而允许重新开局。
   */
  noteReturnedToMenu() {
    if (this.reportedMenuReturn) return false;
    this.reportedMenuReturn = true;
    this.multiStarted = false;
    this.matchArmed = false;
    this.previewMode = false;
    this.roomPreviewed = true;
    this.netplayWiring = null;
    this._resetBossClearState();
    try { this.multi?.reset?.(); } catch { /* 门面已失效不影响上报 */ }
    this._emit('exit', { status: 'success', code: 0, returnToMenu: true });
    return true;
  }

  /**
   * 复用已建链路再开一局：BRO_net_reset 重置对局状态（保留 playerCount），
   * 再 BRO_net_start_match 重入关卡。**不能**重走 connect/startNet ——
   * netcode.mjs:288 的 start() 会关掉并重建 RTCPeerConnection，等于重新协商。
   * 返回 null 表示还没有链路，调用方应走首局路径。
   */
  startRematch() {
    const multi = this.multi;
    if (!multi || !multi.net) return null;
    const np = this.netplay || {};
    try {
      if (typeof multi.reset === 'function') multi.reset();
      // Round35：reset() 无条件 _stopWatchdogPump()，而 pump 的唯一武装点在
      // startNet()（首局路径），startRematch 走独立路径不复走它。不补武装则
      // 再战后确认输入看门狗的 1s 墙钟泵永久消失——后台标签页 rAF 停摆时
      // stepGame 不再 _observeWatchdog，远端掉线将永不判负、玩家卡死。
      // 幂等：_armWatchdogPump 内部先 _stopWatchdogPump 再挂定时器。
      if (typeof multi._armWatchdogPump === 'function') multi._armWatchdogPump();
      this.multiStarted = false;
      this.matchArmed = false;
      this._resetBossClearState();
      // Round18：multi.reset()（Lua BRO_net_reset）会把 S.stage 强制重置为
      // 'TH06@BossRush'，并且不触碰 BRO_STAGE_QUEUE 的 M.enabled/M.index。
      // 首局的 applyRoomOptions 发生在 _cmdLaunch（reset 之前），重开时若不
      // 重放，startMatch(undefined) 回退到 getState().stage 已是 TH06 —— 房主
      // 选的独立章节（AEX/BadApple）或队列首关全丢，且队列状态与实际关卡错配。
      // BRO_room_setup 幂等（stage_queue.lua:70-140），reset 后重放一次即可让
      // S.stage / systems / queue / legacy 重新指向房主所选入口。
      this.applyRoomOptions();
      this.applyNetplaySlots();
      // 重开一局同样要重新走会话握手：multi.reset() 刻意不清 sessionGate
      // （首局停在 committed），若不重发 hello，契约校验与 D/P commit 都不再发生。
      if (typeof multi.startSessionGate === 'function') {
        multi.startSessionGate({
          sessionId: np.room || 'bro-default',
          seed: np.seed == null ? null : (np.seed | 0),
          gameplayAbi: 'bro-lua515-lockstep-1',
          gameId: 'thouhou-bossrush',
          playerCount: clampInt(np.playerCount, 1, 4, 2),
        });
      }
      // 重开一局同样要重新对齐起跑帧（reset 会关掉上一局的栅栏）。
      // _gateOpenWired 只在首局绑定一次，input 监听在整个 multi 生命周期有效。
      this._gateOpened = false;
      this._armStartGate(multi);
      // 实测 RTT 探测是一次性的（_delayProbeArmed），重开必须复位后重跑，
      // 否则 host 会用上一局的 D 且不再 commit（client 永远等不到新会话 D/P）。
      this._delayProbeArmed = false;
      this._armDelayProbe(multi);
      if (typeof multi.startMatch === 'function') multi.startMatch(undefined, np.seed ?? undefined);
      if (typeof multi.sendReady === 'function') multi.sendReady(true);
      this.multiStarted = true;
      this.netplayWiring = { attempted: true, ok: true, reason: 'rematch', connectError: this.netplayConnectError || null };
      this._emit('runtime-info', { netplay: this._netplaySummary() });
      return this._netplaySummary();
    } catch (error) {
      this.netplayWiring = { attempted: true, ok: false, reason: 'rematch-error', error: String(error && error.message || error) };
      this._emit('runtime-info', { netplay: this._netplaySummary() });
      return null;
    }
  }

  /** 阶段 3AZ：房间参数 → BROMultiplayer 构造参数（纯函数式，便于单测断言）。 */
  _multiOptions(np) {
    const n = np || {};
    return {
      ccall: this.ccall,
      input: this.input,
      room: n.room || 'bro-default',
      player: Number.isInteger(n.player) ? n.player : 0,
      maxPlayers: clampInt(n.playerCount, 1, 4, 2),
      iceServers: Array.isArray(n.iceServers) ? n.iceServers : [],
      preferTurn: n.preferTurn === true,
      // 3BF：正式房间默认 arm 轻量回滚。
      // 本地手感优先（对齐 eagler NetplayCore:101-113/561-562）：联机一致性靠
      // 输入确认前沿，远端位置由本端用远端输入确定性模拟得出。
      // POS 只纠正远端槽位（setPlayerTarget 真身早退，绝不写真身权威坐标），
      // 是抑制远端玩家漂移的兜底。两个入口默认值必须一致：_cmdConfigure 默认
      // 开启，这里也必须默认开启，否则多工厂/无 configure 路径漏掉纠正而漂移。
      posSync: n.posSync !== false,         // 默认开启；显式 false 关闭（与 _configure 一致）
      rollback: n.rollback !== false,
      // 架构级根治（对齐 eagler）：eagler 没有全状态 DIGEST 比对，回滚只由
      // **远端输入预测失配** 触发（StoreRemoteInput:241-250）。BRO 的 DIGEST 覆盖
      // 所有非 GHOST 对象 x/y/vx/vy，任一端差 1 就报分叉→整槽回滚（只恢复标量、
      // 不重建对象图、不重跑引擎帧），是「高频回滚 + 本人被拽回 + 主机更严重」的
      // 架构根因，性能只是放大器。核心 multiplayer.mjs:313 默认响应分叉，此处
      // 显式关掉，DIGEST 降级为纯诊断；仅显式 true 才恢复（调试用）。
      reactToDivergence: n.reactToDivergence === true,
      // 实机严重 bug 根治：fullReplayRollback 内部会调 BRO_enter_stage 重新进关
      // （multiplayer.lua:1625 → boot.lua:583 BRO_complete_load + stage.next_stage），
      // 每 ~90 帧一次「重进关卡」= 加载过场 + CPU 卡顿，且重进关卡会重置实体/帧
      // 基准使分叉永远追不平 → 「无限过场 + 卡顿 + 移动不同步」三症状。
      // eagler 严格 lockstep + journal 快照从不需要「重进关卡」恢复；对齐 eagler
      // 必须关掉这条自动升级路径。核心 multiplayer.mjs:322 本就把 autoFullReplay
      // 设为 opt-in（默认关），此处对齐该默认，仅显式 true 才开启。分叉仍由轻量
      // 回滚（rollback）+ DIGEST 检测处理，posSync 做位置纠偏。
      autoFullReplay: n.autoFullReplay === true,
      // 对齐 eagler：SessionGate 会话契约握手 + 实测 RTT D/P 栅栏 + 暂停同步。
      sessionGate: n.sessionGate !== false,   // 默认开（显式 false 才关）
      pauseSync: n.pauseSync !== false,       // 默认开
      // 预测前沿 STALL 门控：对齐 eagler maxRollbackFrames 硬窗口，默认开；
      // 可通过 netplayMaxPredictFrames 调阈值（帧），显式 false 关闭。
      stallGate: n.stallGate !== false,
      ...(Number.isFinite(n.maxPredictFrames) ? { maxPredictFrames: n.maxPredictFrames | 0 } : {}),
      ...(Number.isFinite(n.rollbackKeep) ? { rollbackKeep: n.rollbackKeep | 0 } : {}),
    };
  }

  /**
   * 阶段 3AZ：把正式房间流程接进联机主循环。
   *
   * 为什么以前是断的：`_cmdConfigure` 只在宿主注入 multiFactory 时才有门面，
   * 而 launcher 从来只发 netplay* 选项、不注入工厂 → this.multi 恒为 null，
   * runtime 主循环也只有单机分支（syncHeld + bro_frame）。结果是房间里既没有
   * 输入交换、也没有远端真身，远端只剩 POS 代理。
   *
   * 现在：netplayMode === 'lan' 且带信令地址时，本函数在进关之后（Lua 表就绪）
   * 动态加载 multiplayer.mjs、建链、下发房间人数/各槽自机、发起 match。
   * 返回 null 表示「本局不是联机」，调用方按单机路径推进。
   */
  async startNetplayIfConfigured() {
    const np = this.netplay || {};
    if (this.multiStarted) return this._netplaySummary();
    // 3BG 观战+联机同开：launcher 给纯观战端同时下发 netplayMode:'lan' 与
    // netplaySpectator:true。观战端的状态由 SpectatorClient.pump() 按 relay 帧
    // 确定性驱动，绝不能再建联机门面、调 BRO_net_start_match/sendReady 去重置
    // 关卡与 RNG —— 那会直接把重演打乱。runtime_entry 的帧循环已用 !spectator
    // 做门控，但本函数在那之前就跑，必须自己挡住。
    if (np.spectator === true) {
      this.netplayWiring = { attempted: true, ok: false, reason: 'spectator-client' };
      return null;
    }
    if (np.mode !== 'lan' || !np.url) {
      this.netplayWiring = { attempted: true, ok: false, reason: 'no-netplay' };
      return null;
    }
    if (typeof this.ccall !== 'function') {
      this.netplayWiring = { attempted: true, ok: false, reason: 'no-ccall' };
      return null;
    }
    try {
      if (!this.multi) {
        const mod = await this._loadMultiplayerModule();
        if (!mod) throw new Error('multiplayer module unavailable');
        this.multi = this._createMulti(mod, np);
      }
      const multi = this.multi;
      // 对齐 eagler 端口 f7814a8d2（launcher 的 native-snapshot 以
      // Module.eaglerOptions.netplayMode === 'lan' 作为联机诊断/开局路径判定的
      // 前提，缺它 waitForGameplayPath 永远认为路径未连通并超时）。
      if (this._relaySignal && this.Module) {
        globalThis.Module = this.Module;
        this.Module.eaglerOptions = this.config.options;
        this._installTransportGlobal();
      }
      // eagler relay：DC open 后必须回报 rtc-ready，否则 route 选路超时会关掉
      // 所有信令 socket（netplay-relay.mjs:1369-1394 / :1021-1025）。
      if (this._relaySignal && typeof multi.on === 'function' && !this._rtcReadyWired) {
        this._rtcReadyWired = true;
        multi.on('open', () => {
          // G1：替换期 rtc-ready 必须带 NetPeer 的 generation，否则 relay 不收齐。
          // 非替换期 net=null/generation=0 时退回 facade 的幂等 rtc-ready。
          const np = multi.net;
          if (np && typeof np._signalRtcReady === 'function') np._signalRtcReady();
          else this._relaySignal.notifyRtcReady();
        });
      }
      // 1) 先把「我是哪个槽 / 房间几个人 / 每人用谁」下发到 Lua，
      //    远端真身生成时要用到 loadouts（BRO_net_autospawn_remotes）。
      this.applyNetplaySlots();
      // 2) 建链（信令 + WebRTC）。失败不阻塞开局：单人也能先跑，链路起来后补齐。
      if (typeof multi.connect === 'function') {
        try { await multi.connect(); } catch (error) {
          // 单机也能先跑：链路失败只记录，链路起来后 startNet 会补齐。
          this.netplayConnectError = String(error && error.message || error);
        }
      }
      // 2b) 启动 WebRTC 协商。relay 模式下等对端入房（peers/peer-join）再由
      //     _onSignalMessage 触发，否则 host 的 offer 会被 relay 因目标未注册而丢弃。
      //     BRO 自有信令服（直连）没有 peers/peer-join 语义，仍需这里直接启动。
      if (!this._relaySignal) this._requestNetStart();
      // 2b2) SessionGate 会话握手（对齐 eagler Hello/Ready + 契约校验）。
      //      宿主未注入这些方法时（老单测/旧页面）自动跳过，保持零行为变化。
      // 2b1) 确认输入看门狗：远端长时间不推进确认前沿（切后台/WiFi 黑洞但 DC 未关）
      //      由 multiplayer 逐帧观测并 emit('error',{message:'confirmed-timeout'})，
      //      这里转接到网页 runtime，避免房间永远卡在「等输入」态。
      //      同时转接 input-conflict：已确认输入被改写（对齐 eagler
      //      SessionChannel Fail(InputConflict)），上层可据此判负/断开/重开。
      if (typeof multi.on === 'function' && !this._watchdogWired) {
        this._watchdogWired = true;
        multi.on('error', (e) => {
          if (!e) return;
          if (e.message === 'confirmed-timeout' || e.error === 'confirmed-timeout') {
            this._emit('error', { message: 'confirmed-timeout', error: e.error || e.message });
          } else if (e.message === 'input-conflict' || e.error === 'input-conflict') {
            this._emit('error', {
              message: 'input-conflict',
              error: e.error || e.message,
              player: e.player, frame: e.frame, from: e.from, to: e.to,
            });
          } else if (e.message === 'route-handoff-timeout' || e.error === 'route-handoff-timeout') {
            // 换路交接 7s 未收到对端 commit（对齐 eagler BrowserPeerTransport 的
            // committed 超时失败）：route_handoff 已复位并允许后续重试，转接网页层
            // 让 HUD 提示链路不稳，而不是静默丢弃这个状态。
            this._emit('error', {
              message: 'route-handoff-timeout',
              error: e.error || e.message,
            });
          } else if (e.message === 'peer-failed' || e.error === 'peer-failed') {
            // 对齐 eagler fail()：本端判定 peer 不可恢复（ICE restart 用尽 / G1
            // 失败或超时）。mesh 下 e.player 标识具体链路对端，供 HUD 精确定位。
            this._emit('error', {
              message: 'peer-failed',
              error: e.reason || e.error || e.message,
              player: e.player,
            });
          }
        });
      }
      // boss 击破跨端收敛：任一端 boss 已结算（hp<=0 / killed）即向对端广播，
      // 对端若还有同场存活 boss，就直接 object.Kill 它，走正常击破同一条结算链，
      // 解开 main_stage 的 while IsValid(b)。
      // 这是逻辑事件而非输入，走 Session 可靠有序通道，且不受 SessionGate 握手影响。
      this._resetBossClearState();
      if (typeof multi.on === 'function' && !this._bossClearListener) {
        this._bossClearListener = (info) => this._onBossClear(info);
        multi.on('boss-clear', this._bossClearListener);
      }
      if (typeof multi.startSessionGate === 'function') {
        const npC = this.netplay || {};
        multi.startSessionGate({
          sessionId: np.room || 'bro-default',
          seed: np.seed == null ? null : (np.seed | 0),
          gameplayAbi: 'bro-lua515-lockstep-1',
          gameId: 'thouhou-bossrush',
          playerCount: clampInt(np.playerCount, 1, 4, 2),
        });
      }
      // 2c) 开局栅栏：两端各自从本地帧 1 起跑会帧号错位（先入关端已跑几十帧，
      //     后进关端才刚开始），输入/摘要/回滚全对不上。armGate 让开闸前只喂
      //     输入不推进引擎；host 收到对端首帧输入后 openGate 广播共同起跑帧号。
      this._armStartGate(multi);
      // 2c2) 实测 RTT → D/P 输入延迟 + SessionGate commit（对齐 eagler）。
      //      探测异步完成，不阻塞开局；完成后 host 用实测值替换固定延迟并提交。
      this._armDelayProbe(multi);
      // 3) 发起 match：BRO_net_start_match 会设种子/关卡并 BRO_enter_stage。
      if (typeof multi.startMatch === 'function') multi.startMatch(undefined, np.seed ?? undefined);
      if (typeof multi.sendReady === 'function') multi.sendReady(true);
      this.multiStarted = true;
      this.netplayWiring = { attempted: true, ok: true, reason: 'started', connectError: this.netplayConnectError || null };
      this._emit('runtime-info', { netplay: this._netplaySummary() });
      return this._netplaySummary();
    } catch (error) {
      this.netplayWiring = { attempted: true, ok: false, reason: 'error', error: String(error && error.message || error) };
      this._emit('runtime-info', { netplay: this._netplaySummary() });
      throw error;
    }
  }

  /** 动态加载门面模块（源码树 ../src 与产物目录同层都兼容）。 */
  async _loadMultiplayerModule() {
    if (this.multiModule) return this.multiModule;
    const candidates = ['./multiplayer.mjs', '../src/multiplayer.mjs'];
    for (const spec of candidates) {
      try {
        const mod = await import(/* @vite-ignore */ spec);
        if (mod && (mod.BROMultiplayer || mod.default)) { this.multiModule = mod; return mod; }
      } catch { /* 试下一个候选路径 */ }
    }
    return null;
  }

  /** 用真实门面建链（宿主注入工厂时优先工厂，便于测试/自定义传输）。 */
  _createMulti(mod, np) {
    const options = this._multiOptions(np);
    if (this.multiFactory) return this.multiFactory(options);
    const opts = options;
    const Ctor = mod && (mod.BROMultiplayer || mod.default);
    if (typeof Ctor !== 'function') throw new Error('BROMultiplayer class missing');
    let signal = null;
    const url = np.signalUrl || netplaySignalUrl(np.url, opts.maxPlayers);
    if (url) {
      let isRelay = false;
      try { isRelay = new URL(url).searchParams.get('signal') === '1'; } catch { /* noop */ }
      if (isRelay) {
        // 正式房间：eagler netplay relay 的 signal=1 通道。BRO kind 协议与 relay
        // type 协议不通用，用门面做双向翻译（连接归属由 URL query 完成）。
        signal = createRelaySignalFacade({
          url,
          room: opts.room,
          player: opts.player,
          WebSocketCtor: this.WebSocketCtor,
          onMessage: (m) => this._onSignalMessage(m),
        });
      } else if (typeof mod.createWebSocketSignal === 'function') {
        // BRO 自有信令服（web/test/browser/lobby.html 直连流程）：client 收到
        // joined、host 看到房间里第二个人时，才真正开始 WebRTC 协商。
        signal = mod.createWebSocketSignal({
          url,
          room: opts.room,
          player: opts.player,
          onMessage: (m) => this._onSignalMessage(m),
        });
      }
    }
    const multi = new Ctor({
      ...opts,
      signal,
      role: opts.player === 0 ? 'host' : 'client',
      delay: Number.isFinite(np.inputDelay) ? np.inputDelay : undefined,
    });
    this._relaySignal = signal && typeof signal.notifyRtcReady === 'function' ? signal : null;
    return multi;
  }

  _onSignalMessage(message) {
    const multi = this.multi;
    if (!multi || !message || typeof multi.startNet !== 'function') return;
    const kind = message.kind;
    // BRO 自有信令服语义（保留直连流程）。
    if (kind === 'joined' && Number(multi.player) !== 0) return this._requestNetStart();
    if (kind === 'peer' && Number(message.count) >= 2 && Number(multi.player) === 0) {
      return this._requestNetStart();
    }
    // eagler relay 语义：relay 从不发 kind:'joined'/'peer'，而是 peers / peer-join。
    // relay 只把 signal 转发给已注册的 signalClients，所以必须等对端入房
    // （peers 非空 / peer-join）再 startNet，否则 host 的 offer 会因目标不存在被丢弃。
    const type = message.type;
    if (type === 'peers' && Array.isArray(message.peers) && message.peers.length > 0) {
      return this._requestNetStart();
    }
    if (type === 'peer-join' && Number(message.player) !== Number(multi.player)) {
      return this._requestNetStart();
    }
    if (type === 'peer-disconnected') {
      // 对端 DC 已断（eagler：route==='rtc' 时 relay 转发）。转给网页层，
      // 让房间快速判负/退回，而不是干等 confirmed-timeout 看门狗。
      this._emit('error', { message: 'peer-disconnected', from: message.from });
      return;
    }
    if (type === 'route') {
      const prevRoute = this.netplayRoute;
      this.netplayRoute = message.mode === 'rtc' ? 'rtc' : (message.mode || null);
      globalThis.__eaglerNetplayTransport = this.netplayRoute || 'connecting';
      globalThis.__eaglerNetplayPath = globalThis.__eaglerNetplayTransport;
      if (message.mode === 'failed') {
        this.netplayWiring = { ...(this.netplayWiring || {}), routeFailed: true, reason: message.reason || 'route-failed' };
        // 之前只写状态字段、无行为（routeFailed 全仓仅测试读取）：relay 判路失败时
        // 转真实 error，让网页层快速判负/退回，而不是静默继续用可能已失效的链路。
        this._emit('error', { message: 'route-failed', reason: message.reason || 'route-failed' });
      } else if (prevRoute === 'rtc' && message.mode && message.mode !== 'rtc') {
        // 对齐 eagler「The room no longer owns this WebRTC connection」：房间把
        // 路权从 rtc 收回（切到 relay/direct）时，本地不能再继续用旧 RTC 发输入。
        this._emit('error', { message: 'route-revoked', from: message.mode });
      }
    }
  }

  /** startNet 非幂等（会重开 PC），信令可能多次触发，这里统一去重。 */
  _requestNetStart() {
    if (this._netStartRequested || !this.multi) return;
    this._netStartRequested = true;
    void this.multi.startNet().catch(() => {});
  }

  /**
   * 开局栅栏接入（阶段 3J）：两端各自从本地帧 1 起跑会帧号错位——先入关端
   * 已推进几十帧并发了这些帧的输入/摘要，后进关端才从 1 起跑，playFrame
   * 基准错位 → 输入写回、摘要对账、回滚全对不上（真机两端进关时刻不同）。
   * armGate 让开闸前只喂输入不推进引擎；host 收到对端首帧输入（说明对端
   * 已进入帧循环，gated 期 tick 仍 sendInput）后 openGate，用
   * max(本端墙钟, 对端帧号)+margin 广播共同起跑帧；client 经 net.onGate
   * 采纳同一帧号（multiplayer.mjs:1399-1409），两端从同一帧起跑。
   */
  _armStartGate(multi) {
    if (!multi || typeof multi.armGate !== 'function') return;
    multi.armGate();
    // reset() 只清 stats.frames、不清 lastRemoteFrame（multiplayer.mjs:502），
    // rematch 时残留上一局的大帧号会让 openGate 算出过大的 startFrame 使 client
    // 永远追不上。开闸判定只看本局对端首帧，这里显式清空。
    if (multi.role === 'host' && multi.stats) multi.stats.lastRemoteFrame = -1;
    this._gateArmed = true;
    this._gateOpened = false;
    if (this._relaySignal) {
      multi.on('gate-open', () => {
        if (this.multi === multi) globalThis.__eaglerNetplayLanActive = true;
      });
    }
    if (multi.role !== 'host' || typeof multi.on !== 'function' || this._gateOpenWired) return;
    this._gateOpenWired = true;
    multi.on('input', () => {
      if (this._gateOpened || !this.multi || typeof this.multi.openGate !== 'function') return;
      if (this.multi.stats && this.multi.stats.lastRemoteFrame >= 0) {
        this._gateOpened = true;
        this.multi.openGate();
        this._emit('runtime-info', { netplay: this._netplaySummary() });
      }
    });
  }

  /**
   * 实测 RTT → D/P 输入延迟 + SessionGate commit（对齐 eagler docs/netplay.md:78-115）。
   * 复用门面已有的 beginRouteSurvey（NetPeer.runRouteSurvey 密集 PING），把报告
   * 交给 NetPeer.computeDelayProbe 算总延迟 B / 预测 P / 确定延迟 D，host 应用
   * 到 clock 并 commit 给 client。探测异步、非致命：失败退回现成 margin 栅栏。
   */
  async _armDelayProbe(multi) {
    if (!multi || this._delayProbeArmed) return;
    this._delayProbeArmed = true;
    if (multi.role !== 'host' || typeof multi.beginRouteSurvey !== 'function') return;
    try {
      const report = await multi.beginRouteSurvey({ applyDelay: false });
      // 探测在途期间 this.multi 可能已被换掉（重开/换房/重新 configure）；旧的
      // multi A 若继续 setDelay + hostCommitSession，会带上 A 的 session 契约
      // 污染新会话。对齐 eagler 端口：await 后必须确认仍是同一个 multi。
      if (this.multi !== multi) return;
      const dp = typeof multi.computeDelayProbe === 'function'
        ? multi.computeDelayProbe(report) : null;
      if (!dp || !dp.valid) return;
      this.netplayDelayProbe = dp;
      // host 按实测 D 设置输入延迟（替换固定 margin），并持久化到 clock。
      if (typeof multi.setDelay === 'function') multi.setDelay(dp.D);
      if (typeof multi.hostCommitSession === 'function') multi.hostCommitSession(dp);
      this._emit('runtime-info', { netplay: this._netplaySummary() });
    } catch (error) {
      // 探测失败不影响开局：现成 openGate margin 栅栏继续有效。
      this.netplayDelayProbeError = String(error && error.message || error);
    }
  }

  /** 把房间人数 / 本地槽 / 各槽自机下发给 Lua（远端真身生成依赖它）。 */
  applyNetplaySlots() {
    const np = this.netplay || {};
    if (typeof this.ccall !== 'function') return false;
    const count = clampInt(np.playerCount, 1, 4, 1);
    const slot = Number.isInteger(np.player) ? np.player : 0;
    try {
      this.ccall('bro_eval', 'string', ['string'],
        [`return tostring(BRO_net_set_player_count(${count}))`]);
      this.ccall('bro_eval', 'string', ['string'],
        [`return tostring(BRO_net_set_slot(${slot}))`]);
      const list = normalizeNetplayLoadouts(np.loadouts, count);
      for (const item of list) {
        const expr = `return tostring(BRO_net_set_loadout(${item.slot}, ${luaStr(item.char)}, ${luaStr(item.systems)}, ${item.index}))`;
        this.ccall('bro_eval', 'string', ['string'], [expr]);
      }
      this.netplayLoadoutsApplied = list.length;
      return true;
    } catch (error) {
      this.netplayWiring = { attempted: true, ok: false, reason: 'slots', error: String(error && error.message || error) };
      return false;
    }
  }

  /** 单帧联机推进：由 runtime 主循环调用（锁步语义全在门面里）。 */
  stepNetplayFrame(frame) {
    const multi = this.multi;
    if (!multi || typeof multi.stepGame !== 'function') return { advanced: false, reason: 'no-multi' };
    // 对齐 eagler 端口：输入通道打开前保持墙钟帧号不前进，避免连上之前就
    // 把接收前沿推到对端尚未发送的帧号上。
    if (multi.gate?.gated && !multi.gate.opened && multi.net && !multi.net.ready) {
      return { advanced: false, reason: 'waiting-for-input-channel' };
    }
    // 暂停同步：每帧探测本机 Lua pause_menu 状态变化，广播 PAUSE/RESUME 给对端
    // （ESC 是纯 Lua 本地行为、不进 KEY_BIT，必须从 Lua 侧读状态再走网络）。
    this._bossClearFrame = frame | 0;
    this._pollLocalPause(multi, frame);
    // boss 击破跨端收敛：本端击破→广播；收到对端击破→本端强制结算。
    this._pollBossClear(multi, frame);
    let advanced = false;
    const advance = () => {
      advanced = true;
      this.ccall('bro_frame', 'number', [], []);
    };
    try {
      const out = multi.stepGame(frame, advance);
      // out === null 表示开局栅栏未开（只喂输入不推进），此时不能扣时间步长。
      return { advanced, gated: out === null, frame };
    } catch (error) {
      this.netplayFrameError = String(error && error.message || error);
      return { advanced, frame, error: this.netplayFrameError };
    }
  }

  /**
   * 探测本机 pause_menu 开关并广播（对齐 eagler net-pause）。
   * 节流：每 6 帧查一次 Lua（bro_eval 有跨 WASM 开销），状态变化才发包。
   */
  _pollLocalPause(multi, frame) {
    if (!multi || typeof multi.setLocalPaused !== 'function') return;
    if (typeof this.ccall !== 'function') return;
    if ((frame | 0) % 6 !== 0) return;
    let paused = false;
    try {
      const raw = this.ccall('bro_eval', 'string', ['string'],
        ["return tostring((function() if ext and ext.pause_menu then return not ext.pause_menu:IsKilled() end return false end)())"]);
      paused = String(raw) === 'true';
    } catch { return; }
    multi.setLocalPaused(paused, frame | 0);
  }

  /** 重开一局/返回菜单时复用：清空 boss-clear 收敛状态。 */
  _resetBossClearState() {
    this._bossClearState = {
      sent: false, received: false, stage: '', id: '', at: 0,
      lastBosses: [], pending: null,
    };
    this._bossClearFrame = 0;
  }

  /**
   * boss 击破跨端收敛（本地侧）：探测 boss_group 里是否出现已结算的 boss，
   * 一旦本端击破就广播给对端。用「上一轮仍存活的 boss 本轮消失」兜住
   * object.Kill → system:del 把 boss 从 boss_group 移除导致的探测竞态。
   *
   * 关键修正：live/dead 不再限定 is_combat —— boss 生成后到符卡开始有一段
   * is_combat=false 的窗口（boss_system.lua:87/954），BossRush 关卡 task.Wait
   * 可达数百帧，若此时收到对端 clear 必须用「存活但非战斗」的 boss 也能结算。
   * 只发一次/每场 boss；新 boss 出现后自动复位，允许下一场再发。
   */
  _pollBossClear(multi, frame) {
    if (!multi || typeof multi.sendBossClear !== 'function') return;
    if (typeof this.ccall !== 'function') return;
    if ((frame | 0) % 6 !== 0) return;
    const st = this._bossClearState;
    if (!st) return;
    let raw;
    try {
      raw = this.ccall('bro_eval', 'string', ['string'], [EAGLER_BOSS_PROBE_CODE]);
      if (!raw) return;
      const data = JSON.parse(String(raw));
      const bosses = Array.isArray(data.bosses) ? data.bosses : [];
      const stageName = String(data.stage || '');
      // 不再限定 combat：boss 生成后到符卡开始 is_combat=false，仍属存活待结算。
      const live = bosses.filter((b) => b && !b.killed && Number(b.hp) > 0);
      const dead = bosses.filter((b) => b && (b.killed || Number(b.hp) <= 0));
      const liveNames = live.map((b) => String(b.name || ''));

      // 收到对端击破但当时本端 boss 还没生成：等它出现立即强制结算。
      // 超时放宽到 600 帧（>10 秒，覆盖 main_stage 数百帧的 task.Wait 开场窗口），
      // 且超时同时清 sent，避免残留标记让本场后续真正的击破无法广播。
      if (st.pending) {
        if (liveNames.length) {
          this._applyBossClearNow(st.pending);
          st.pending = null;
          st.sent = true; // 已结算，防止本端探测到死亡后回环广播
          this._emit('runtime-info', { netplay: this._netplaySummary() });
        } else if ((frame | 0) - (st.pending.frame | 0) > 600) {
          st.pending = null;
          st.sent = false;
        }
      }

      // 新一场战斗（出现存活 boss 且场上无待结算 boss）→ 复位发送标记。
      // 不按名字判断：BossRush 里同一个 boss 可能连续出现两次。
      if (st.sent && !st.pending && liveNames.length && !dead.length) {
        st.sent = false;
        st.lastBosses = [];
      }

      if (!st.sent && (dead.length || (st.lastBosses.length && !liveNames.length))) {
        const target = dead[0];
        const id = target ? String(target.name || '') : String(st.lastBosses[0] || '');
        multi.sendBossClear(stageName || st.stage, id);
        st.sent = true;
        st.stage = stageName || st.stage;
        st.id = id;
        st.at = Date.now();
        this._emit('runtime-info', { netplay: this._netplaySummary() });
      }
      st.lastBosses = liveNames;
      st.stage = stageName || st.stage;
    } catch { /* 探测失败不致命，下一轮再试 */ }
  }

  /**
   * 收到对端 boss-clear：按 id 精确强制结算本端对应 boss。
   * 注入 __WANT_ID__ 为 Lua 字符串字面量（拒绝含引号/控制字符的异常 id）。
   */
  _applyBossClearNow(info) {
    if (typeof this.ccall !== 'function') return 0;
    let n = 0;
    try {
      const wantId = String(info && info.id || '');
      const safe = /^[A-Za-z0-9_.\-]*$/.test(wantId) ? wantId : '';
      const code = EAGLER_BOSS_KILL_CODE.replace('__WANT_ID__', JSON.stringify(safe));
      const raw = this.ccall('bro_eval', 'string', ['string'], [code]);
      n = Number(raw) || 0;
    } catch { n = 0; }
    return n;
  }

  /** Session 层 boss-clear 事件回调。 */
  _onBossClear(info) {
    const st = this._bossClearState;
    if (!st) return;
    const stageName = String(info && info.stage || '');
    const id = String(info && info.id || '');
    st.received = true;
    st.stage = stageName || st.stage;
    st.id = id || st.id;
    st.at = Date.now();
    // 标记已处理：应用强制结算后本端也会探测到 boss 死亡，标记 sent 防止回环广播。
    st.sent = true;
    st.pending = { stage: stageName, id, frame: this._bossClearFrame || 0 };
    this._applyBossClearNow(st.pending);
    this._emit('runtime-info', { netplay: this._netplaySummary() });
  }

  _netplaySummary() {
    const multi = this.multi;
    const np = this.netplay || {};
    return {
      wired: !!this.multiStarted,
      room: np.room || null,
      player: Number.isInteger(np.player) ? np.player : 0,
      playerCount: clampInt(np.playerCount, 1, 4, 1),
      slots: this.netplayLoadoutsApplied || 0,
      frames: multi && multi.stats ? multi.stats.frames : 0,
      netReady: !!(multi && multi.net && multi.net.ready),
      gate: multi && typeof multi.getGate === 'function' ? multi.getGate() : null,
      session: multi && typeof multi.getSessionGate === 'function' ? multi.getSessionGate() : null,
      pause: multi && multi.pauseSync ? {
        local: !!multi.pauseSync.localPaused,
        remote: !!multi.pauseSync.remotePaused,
        frozenFrames: multi.pauseSync.frozenFrames | 0,
      } : null,
      stall: multi && multi.stallGate ? {
        enabled: multi.stallGate.enabled,
        maxFrames: multi.stallGate.maxFrames,
        stalled: !!multi.stallGate.stalled,
        stallFrames: multi.stallGate.stallFrames | 0,
        totalStalls: multi.stallGate.totalStalls | 0,
      } : null,
      delayProbe: this.netplayDelayProbe || null,
      bossClear: this._bossClearState ? {
        sent: !!this._bossClearState.sent,
        received: !!this._bossClearState.received,
        stage: this._bossClearState.stage || '',
        id: this._bossClearState.id || '',
      } : null,
      wiring: this.netplayWiring || null,
      connectError: this.netplayConnectError || null,
      error: this.netplayFrameError || null,
    };
  }

  _cmdConfigure(p) {
    this.config = {
      music: String(p.music || 'ogg'),
      language: p.language,
      options: (p.options && typeof p.options === 'object') ? { ...p.options } : {},
    };
    this.phase = 'prelaunch';
    // 线上增量资源：宿主可经 configure.options.resourceManifestUrl 下发清单地址。
    // 只登记地址（同步、零网络）；真正的 refresh+prefetch 在 launch 前由 shell 执行。
    const manifestUrl = this.config.options.resourceManifestUrl || p.resourceManifestUrl;
    if (typeof manifestUrl === 'string' && manifestUrl && this.resourceCache?.setManifestUrl) {
      try { this.resourceCache.setManifestUrl(manifestUrl); } catch { /* 非致命 */ }
    }
    // netplay* → BRO 门面参数：只记录，建链由 startNet 时按此配置。
    const o = this.config.options;
    this.netplay = {
      mode: o.netplayMode === 'lan' ? 'lan' : null,
      url: typeof o.netplayUrl === 'string' ? o.netplayUrl : null,
      player: Number.isInteger(o.netplayPlayer) ? o.netplayPlayer : null,
      playerCount: clampInt(o.netplayPlayerCount, 1, 4, 2),
      seed: Number.isFinite(o.netplaySeed) ? o.netplaySeed : null,
      difficulty: o.netplayDifficulty,
      loadouts: Array.isArray(o.netplayLoadouts) ? o.netplayLoadouts : [],
      systems: Array.isArray(o.netplayBroSystems) ? o.netplayBroSystems : [],
      stageQueue: Array.isArray(o.netplayBroStageQueue) ? o.netplayBroStageQueue : [],
      iceServers: Array.isArray(o.netplayIceServers) ? o.netplayIceServers : [],
      preferTurn: o.netplayPreferTurn === true,
      spectator: o.netplaySpectator === true,
      spectatorId: typeof o.netplaySpectatorId === 'string' ? o.netplaySpectatorId : '',
      inputDelay: Number.isFinite(o.netplayInputDelay) ? o.netplayInputDelay : null,
      inputDelayAuto: o.netplayInputDelayAuto === true,
      predictionReserve: Number.isFinite(o.netplayPredictionReserve) ? o.netplayPredictionReserve : null,
      adonisMode: o.netplayAdonisMode === 1 ? 1 : 2,
      predictionLimit: Number.isFinite(o.netplayPredictionLimit) ? o.netplayPredictionLimit : null,
      // 3BF：把回滚开关接进正式房间。此前门面从不 arm，预测纠错与 DIGEST 分叉
      // 事件只入队不消费 —— 多人一旦出现预测推翻就永久分叉、无人修正。
      // 轻量回滚只保留「远端输入预测纠错」这一必要用途（对齐 eagler StoreRemoteInput）。
      // DIGEST 分叉驱动回滚在本架构下是高频回滚根因，默认关闭，仅显式 true 恢复。
      rollback: o.netplayRollback !== false,
      reactToDivergence: o.netplayReactToDivergence === true,
      // 实机严重 bug 根治：fullReplay 恢复要 BRO_enter_stage 重进关卡，自动触发
      // 会造成无限加载过场 + 卡顿 + 移动分叉永不收敛（详见 _multiOptions 注释）。
      // 对齐 eagler 严格 lockstep：默认关闭，仅显式 true 开启。
      autoFullReplay: o.netplayAutoFullReplay === true,
      // 移动同步兜底：开启 POS 位置广播，让本端用对端实测坐标纠正远端真身，
      // 避免纯输入预测在真机抖动/丢包下累积成可见的不同步。
      posSync: o.netplayPosSync !== false,   // 默认开启；显式 false 关闭
      // 对齐 eagler：SessionGate 握手 + 实测 D/P 栅栏 + 暂停同步，正式房间默认全开。
      sessionGate: o.netplaySessionGate !== false,
      pauseSync: o.netplayPauseSync !== false,
      stallGate: o.netplayStallGate !== false,   // 预测前沿 STALL 门控默认开
      maxPredictFrames: Number.isFinite(o.netplayMaxPredictFrames) ? (o.netplayMaxPredictFrames | 0) : undefined,
      rollbackKeep: Number.isFinite(o.netplayRollbackKeep) ? (o.netplayRollbackKeep | 0) : undefined,
    };
    // 阶段 3AZ：房间号/信令地址解析（netplay URL 形如 ws://host:port?room=xxx）。
    this.netplay.room = (typeof o.netplayRoom === 'string' && o.netplayRoom)
      || netplayRoomFromUrl(this.netplay.url) || 'bro-default';
    this.netplay.signalUrl = netplaySignalUrl(this.netplay.url, this.netplay.playerCount);
    // 若宿主提供工厂，按 eagler netplay 参数构造门面（对齐 URL/player/人数）。
    if (this.multiFactory && typeof this.ccall === 'function') {
      this.multi = this.multiFactory(this._multiOptions(this.netplay));
    }
    // 网站设置对齐：把网页设置为权威下发到游戏本体（音量/分辨率/3D背景/锁帧等）。
    const webSettingsApplied = this.applyWebSettings();
    const roomOptionsApplied = this.applyRoomOptions();
    this._emit('runtime-info', {
      renderer: 'webgl2', architecture: 'wasm32-lua515',
      version: 'bro-5.1.2+3v', epoch: this.epoch,
      webSettingsApplied, roomOptionsApplied,
      resourceManifestUrl: this.resourceCache?.status?.().manifestUrl || null,
    });
    return { response: { ok: true, netplay: this.netplay, webSettingsApplied, roomOptionsApplied } };
  }

  _cmdResources(p) {
    const items = Array.isArray(p.resources) ? p.resources : [];
    if (!this.resourceCache || !items.length) {
      // 老版本地页没有资源缓存：保留原 hosted 语义，不阻塞启动。
      return { response: { ok: true, mode: 'hosted', loaded: 0, total: items.length } };
    }
    const total = items.length;
    const deferred = Promise.resolve(this.resourceCache.installResources(items)).then((stats) => {
      this._emit('transfer', { phase: 'resources', ...stats, total });
      return { ok: !stats.errors.length, mode: 'cache', ...stats, total };
    });
    // 宿主 installResource() 会对每条命令等回复；必须等 blob 真的落缓存，
    // 否则 launcher revoke objectURL 后资源就再也取不到。
    return { deferred, response: { ok: true, mode: 'cache', loaded: 0, total } };
  }

  _cmdKeyboard(p) {
    // #37：房间预览阶段（prepare-room 之后、launch 之前）不接受按键，与其它
    // 游戏的「原生标题界面」契约一致：否则玩家在房间里点一下就可能开出单机局。
    if (this.previewMode) return { response: { ok: true, ignored: 'preview' } };
    const down = p.down === true || p.down === 1;
    const vk = codeToVk(p.code);
    if (vk === null) return { response: { ok: false, reason: 'unknown-code' } };
    if (this.input && typeof this.input.injectKey === 'function') this.input.injectKey(vk, down);
    else if (this.ccall) this.ccall('rgl_key', null, ['number', 'number'], [vk, down ? 1 : 0]);
    return { response: { ok: true } };
  }

  _cmdKeyboardClear() {
    if (this.input && typeof this.input.clearAll === 'function') this.input.clearAll();
    else if (this.ccall) this.ccall('rgl_input_reset', null, [], []);
    return { response: { ok: true } };
  }

  /**
   * 观战阶段 A：根据 netplay 配置装配发布端 / 观战端。
   *  - 发布端（host，player=0，非 spectator）：开一条 player-0 data socket，
   *    每帧由 runtime_entry 调 publishSpectatorFrame() 推 0xe8+packSpecInput。
   *  - 观战端（spectator=true）：开 ?spectator=<id> socket，收帧后由
   *    runtime_entry 调 pumpSpectatorFrame() 驱动确定性对局。
   * 两者互斥；普通单机 / 普通联机（无 spectator 标志）完全不触发。
   */
  setupSpectator() {
    const np = this.netplay || {};
    // 关闭上一局残留
    this.closeSpectator();
    if (!np.url || !np.spectator) return null; // 阶段 A 只给观战端开；发布端由 hostNet 标志触发
    if (!this.WebSocketCtor) return null;
    const cfg = {
      playerCount: np.playerCount || 2,
      localSlot: np.player ?? 0,
      seed: np.seed,
      stage: this._spectatorStage(),
      systems: np.systems || [],
      loadouts: np.loadouts || [],
    };
    const client = new SpectatorClient({
      ccall: this.ccall,
      call: (name, ...args) => this._luaCall(name, ...args),
      jsonCall: (name, ...args) => this._luaJsonCall(name, ...args),
      WebSocketCtor: this.WebSocketCtor,
      config: cfg,
      run: String(np.spectatorId || 'bro-spect'),
      onPlayback: (snap) => { this.spectatorPlayback = snap; this._emitSpectatorPlayback(snap); },
      log: (m) => this._emit('error', { message: 'spectator', error: String(m) }),
    });
    let url;
    try { url = spectatorRelayUrl(np.url, np.spectatorId || 'bro-spectator', cfg.playerCount); }
    catch { return null; }
    this.spectatorClient = client;
    client.connect(url);
    return client;
  }

  /** 发布端：用 player-0 的 data socket 把每帧输入推给 relay。 */
  setupSpectatorPublisher() {
    const np = this.netplay || {};
    // 不在此处 closeSpectator()：runtime_entry 先调 setupSpectator() 再调本方法，
    // 观战端已建好 client，若在这里关会把它误关掉。两者靠 np.spectator 互斥。
    if (!np.url || np.spectator || (np.player ?? 0) !== 0 || !this.WebSocketCtor) return null;
    let url;
    try { url = publisherRelayUrl(np.url); } catch { return null; }
    const up = new SpectatorUploader({
      url, WebSocketCtor: this.WebSocketCtor,
      onState: (s) => this._emit('error', { message: 'spectator-upload', error: String(s) }),
    });
    up.connect();
    this.spectatorUploader = up;
    return up;
  }

  /** 每帧由 runtime_entry 调；观战端消费下一帧并推进 bro_frame。 */
  pumpSpectatorFrame() {
    if (!this.spectatorClient) return null;
    if (!this.spectatorClient.started) this.spectatorClient.start();
    return this.spectatorClient.pump();
  }

  /**
   * 阶段 B：launcher 时间轴命令（pause | play | seek | live）。
   * 契约见 launcher/src/contracts/runtime-protocol.mts：
   *   {command:'spectator-playback', run, action, frame?}
   * run 必须与当前观战对局一致，避免旧面板的命令打到新一局。
   */
  _cmdSpectatorPlayback(p) {
    const client = this.spectatorClient;
    if (!client) return { response: { ok: false, reason: 'no-spectator' } };
    const payload = (p && typeof p === 'object') ? p : {};
    const run = String(payload.run || '');
    if (run && run !== client.run) return { response: { ok: false, reason: 'run-mismatch' } };
    const result = client.control(payload.action, payload.frame);
    return { response: { ...result, run: client.run, playback: client.playback.snapshot() } };
  }

  /** 每帧由 runtime_entry 调；发布端把本机/全玩家输入打包上传。
   *  frameNo 必须是对局内从 0 开始的逻辑帧号（观战端 SpectatorFrameBuffer
   *  从 0 连续取帧），不能用 runtime.frames（页面帧计数，开局已很大）。
   *  这里在 launch 时归零，每次成功上传后自增；调用方传的 frame 仅用于诊断。
   */
  publishSpectatorFrame(frame, epoch, rows) {
    if (!this.spectatorUploader) return false;
    const frameNo = this.spectatorFrame || 0;
    const ok = this.spectatorUploader.sendBytes(packSpecInput(frameNo, epoch, this.netplay?.playerCount || 2, rows));
    if (ok) this.spectatorFrame = frameNo + 1;
    return ok;
  }

  closeSpectator() {
    if (this.spectatorClient) { try { this.spectatorClient.close(); } catch { /* 忽略 */ } this.spectatorClient = null; }
    if (this.spectatorUploader) { try { this.spectatorUploader.close(); } catch { /* 忽略 */ } this.spectatorUploader = null; }
  }

  /** Lua 门面调用（与 multiplayer.mjs 的 call/jsonCall 同构）。 */
  _luaCall(name, ...args) {
    const f = this.netFactory;
    if (f && typeof f.call === 'function') return f.call(name, ...args);
    if (!this.ccall) return '';
    const code = 'return tostring(' + name + '(' + args.map(spectatorLuaValue).join(',') + '))';
    return this.ccall('bro_eval', 'string', ['string'], [code]);
  }

  _luaJsonCall(name, ...args) {
    const f = this.netFactory;
    if (f && typeof f.jsonCall === 'function') return f.jsonCall(name, ...args);
    const s = this._luaCall(name, ...args);
    try { return JSON.parse(s); } catch { return {}; }
  }

  _spectatorStage() {
    const q = this.netplay?.stageQueue;
    if (Array.isArray(q) && q.length) return stageQueueName(q[0]);
    return 'TH06@BossRush';
  }

  /** 上报 runtime-info.spectatorPlayback（launcher 据此驱动实时观战条）。 */
  _emitSpectatorPlayback(snap) {
    this._emit('runtime-info', {
      renderer: 'webgl2', architecture: 'wasm32-lua515',
      version: 'bro-5.1.2+3v', epoch: this.epoch,
      spectatorPlayback: snap,
    });
  }

  _cmdLaunch(p) {
    this.launchSerial = Number.isFinite(p.launchSerial) ? p.launchSerial | 0 : (this.launchSerial + 1);
    this.firstFrameSent = false;
    this.spectatorFrame = 0; // 观战帧号从本局起点 0 重新计
    this.phase = 'prelaunch';
    /* 新一局开始：整表清空按键（noAdopt）。宿主重开时上一局残留的 held
       会跨场景存活（X 按一次后卡死的现象），这里是最干净的释放边界。 */
    if (this.input && typeof this.input.clearAll === 'function') {
      try { this.input.clearAll('launch', true); } catch { /* 忽略 */ }
    }
    // 兜底：若 configure 时 WASM 尚未 boot，这里 setting 表应已就绪，重放网页设置与房间选项。
    this.applyWebSettings();
    this.applyRoomOptions();
    // 阶段 3AZ：联机 match 不再在这里发起——此时 WASM 还没 boot，
    // BRO_net_start_match 无处可落。真正的建链+开局在 runtime_entry 进关之后
    // 调 startNetplayIfConfigured()（Lua 表与 init_player_data 都已就绪）。
    // #37：预览过 / 本页第 2+ 次 launch 时，boot 已经在 prepare-room 或上一局
    // 完成，launchHook 立刻返回、startBRO 也不会再跑一次 startNetplayIfConfigured
    // （它由 runtime_entry 只在 boot 后调一次），所以必须在这里补一次开局：
    // 有链路就 startRematch()（重置对局、复用链路），没有链路才走首局路径。
    const serial = this.launchSerial;
    const needsMatch = this.roomPreviewed || this.launchCount > 0;
    this.launchCount++;
    this.reportedMenuReturn = false;
    if (this.launchHook) {
      // runtime 入口在这里才真正 boot/接主循环；必须等启动完再回 launch 响应。
      const deferred = Promise.resolve()
        .then(() => this._bootOnce(this.launchHook))
        .then(async () => {
          this.previewMode = false;
          if (needsMatch) await this._wireMatchForLaunch();
          return { ok: true, launchSerial: serial };
        });
      return { deferred, response: { ok: true, launchSerial: serial } };
    }
    if (needsMatch) void this._wireMatchForLaunch();
    return { response: { ok: true, launchSerial: serial } };
  }

  /**
   * launch 之后的联机接线（#37）：
   *  - 联机房间：有链路就 startRematch()（复用链路、只重置对局），没有链路走首局建链；
   *  - 非联机（含房间的「检查游戏」预检）：必须清掉上一局的 multiStarted，
   *    否则帧循环会继续走联机分支，而这一局其实没有 netplay 配置。
   */
  async _wireMatchForLaunch() {
    const np = this.netplay || {};
    // 阶段 C：纯观战端的 boot 只在首局跑（_bootOnce 缓存），runtime_entry 的
    // setupSpectator() 也只在 startBRO 里调一次。第 2+ 次 launch 走这里时若
    // 不重建 SpectatorClient，旧 buffer.lastFrame 停在上局末帧，新局 frame0
    // 会被 spectator_wire.mjs:163 判重复丢弃 → 观战画面卡死在上局末帧。
    // setupSpectator() 自带 closeSpectator() + fresh buffer/playback/history，
    // 正好把观战状态复位到「首局」语义；非观战端完全不触发。
    if (np.spectator === true && typeof this.setupSpectator === 'function') {
      try { this.setupSpectator(); } catch { /* 复位失败不阻断 launch */ }
    }
    if (np.mode !== 'lan' || !np.url) {
      this.multiStarted = false;
      this.matchArmed = false;
      return this.startNetplayIfConfigured();   // 记录 no-netplay 诊断，不再误走联机分支
    }
    if (this.startRematch()) return this._netplaySummary();
    return this.startNetplayIfConfigured();
  }

  /** eagler 的 listing()（files.ts）要求 files 为 {path,size} 对象数组；
   *  fs.list()/storage.inspect() 可能给字符串或带 size/sig 的对象，统一归一化。 */
  _cmdList() {
    const norm = (entries) => (Array.isArray(entries) ? entries : []).map((e) => {
      if (typeof e === 'string') return { path: e, size: 0 };
      const path = e && typeof e.path === 'string' ? e.path : null;
      if (!path) return null;
      const size = e && Number.isFinite(Number(e.size)) ? Math.max(0, Math.round(Number(e.size))) : 0;
      return { path, size };
    }).filter(Boolean);
    if (this.fs && typeof this.fs.list === 'function') {
      const r = this.fs.list();
      if (r && typeof r.then === 'function') {
        return { deferred: r.then((files) => ({ ok: true, files: norm(files) })), response: { ok: true, files: [] } };
      }
      return { response: { ok: true, files: norm(r) } };
    }
    if (this.storage && typeof this.storage.inspect === 'function') {
      return { response: { ok: true, files: norm(this.storage.inspect()) } };
    }
    return { response: { ok: false, reason: 'no-storage' } };
  }

  _cmdRead(p) {
    const path = String(p.path || '');
    try {
      if (this.fs && typeof this.fs.read === 'function') {
        const r = this.fs.read(path);
        if (r && typeof r.then === 'function') {
          return { deferred: r.then((bytes) => ({ ok: true, bytes })), response: { ok: true, bytes: [] } };
        }
        return { response: { ok: true, bytes: r } };
      }
      if (this.ccall) {
        const s = this.ccall('bro_eval', 'string', ['string'],
          [`return tostring(BRO_fs_read(${JSON.stringify(path)}))`]);
        if (typeof s === 'string' && s.startsWith('ERR ')) throw new Error(s);
        const bytes = JSON.parse(s);
        return { response: { ok: true, bytes: Array.isArray(bytes) ? bytes : [] } };
      }
      return { response: { ok: false, reason: 'no-fs' } };
    } catch (e) { return { response: { ok: false, error: String(e && e.message || e) } }; }
  }

  _cmdWrite(p) {
    const path = String(p.path || '');
    const bytes = Array.isArray(p.bytes) ? p.bytes : [];
    try {
      if (this.fs && typeof this.fs.write === 'function') {
        const r = this.fs.write(path, bytes);
        if (r && typeof r.then === 'function') {
          return { deferred: r.then(() => ({ ok: true })), response: { ok: true } };
        }
        return { response: { ok: true } };
      }
      if (this.ccall) {
        const s = this.ccall('bro_eval', 'string', ['string'],
          [`return tostring(BRO_fs_write(${JSON.stringify(path)},${JSON.stringify(bytes)}))`]);
        return { response: { ok: !String(s).startsWith('ERR ') } };
      }
      return { response: { ok: false, reason: 'no-fs' } };
    } catch (e) { return { response: { ok: false, error: String(e && e.message || e) } }; }
  }

  _cmdRemove(p) {
    const path = String(p.path || '');
    try {
      if (this.fs && typeof this.fs.remove === 'function') {
        const r = this.fs.remove(path);
        if (r && typeof r.then === 'function') {
          return { deferred: r.then(() => ({ ok: true })), response: { ok: true } };
        }
        return { response: { ok: true } };
      }
      if (this.ccall) {
        this.ccall('bro_eval', 'string', ['string'],
          [`return tostring(BRO_fs_remove(${JSON.stringify(path)}))`]);
        return { response: { ok: true } };
      }
      return { response: { ok: false, reason: 'no-fs' } };
    } catch (e) { return { response: { ok: false, error: String(e && e.message || e) } }; }
  }

  _cmdSync() {
    if (this.storage && typeof this.storage.flush === 'function') {
      const r = this.storage.flush();
      // 用 deferred 让 _handleMessage 等落盘完成再回包；不再把不可序列化的
      // Promise 塞进 response 字段（launcher 的 listing/bytes 都不认它）。
      if (r && typeof r.then === 'function') return { deferred: r, response: { ok: true } };
    }
    return { response: { ok: true } };
  }

  /** 调用 Lua 侧回放桥，返回已解析的对象（Lua Serialize JSON）。 */
  _replayCall(fn, args = []) {
    if (!this.ccall || typeof this.ccall !== 'function') {
      throw new Error('replay bridge unavailable before boot');
    }
    const expr = `return tostring(${fn}(${args.map((a) => JSON.stringify(a)).join(',')}))`;
    const raw = this.ccall('bro_eval', 'string', ['string'], [expr]);
    if (typeof raw !== 'string') return null;
    try { return JSON.parse(raw); } catch { return raw; }
  }

  /** 上报 runtime-info.playback；Eagler ReplayWorkspace 据此驱动控制条。 */
  _emitPlaybackInfo(extra = {}) {
    let playback = {};
    try { playback = this._replayCall('BRO_replay_status') || {}; } catch { /* 未 boot 时留空 */ }
    if (!playback || typeof playback !== 'object' || Array.isArray(playback)) playback = {};
    // 错误对象（Lua Serialize({error=...})）不上报成播放状态。
    if (typeof playback.error === 'string') playback = {};
    this._emit('runtime-info', {
      renderer: 'webgl2', architecture: 'wasm32-lua515',
      version: 'bro-5.1.2+3v', epoch: this.epoch,
      playback: { ...playback, ...extra },
    });
  }

  /** eagler playback 条件命令：inspect / open / pause / play / seek / rate / relocate。
   *  inspect 需要 Lua 已 boot（ReadReplayInfo 真身）；file session 发生在 launch
   *  前，Module 此时可能尚未建。用 fs 后端触发 createEnvironment 兜底。 */
  _cmdPlayback(p) {
    const action = String(p.action || '');
    const path = String(p.path || '');
    const boot = async () => {
      if (!this.ccall && this.fs && typeof this.fs.environment === 'function') {
        // saveFS.environment() 返回 {Module,ccall,ev,storage}；launch 前已就绪但
        // adapter.ccall 要等 startBRO 才挂上，这里主动取一次。
        try {
          const env = await this.fs.environment();
          if (env && env.ccall) {
            this.ccall = env.ccall;
            this.Module = env.Module;
            if (!this.storage && env.storage) this.storage = env.storage;
          }
        } catch { /* 交由下面兜底 */ }
      }
      return !!this.ccall;
    };
    const run = async () => {
      const ready = await boot();
      if (!ready) return { ok: false, error: 'replay bridge unavailable' };
      if (action === 'inspect') {
        const desc = this._replayCall('BRO_replay_inspect', [path]);
        if (!desc || typeof desc !== 'object' || Array.isArray(desc) || typeof desc.error === 'string') {
          return { ok: false, error: (desc && desc.error) || 'invalid replay' };
        }
        return { ok: true, description: desc };
      }
      if (action === 'open') {
        const stageName = p.stage === undefined ? null : String(p.stage);
        const result = this._replayCall('BRO_replay_open', [path, stageName]);
        // Lua 回 JSON：{ok:false,error} / {ok:true,path,stage}。
        if (result && typeof result === 'object' && result.ok === false) {
          return { ok: false, error: result.error || 'replay open failed' };
        }
        if (result === false) return { ok: false, error: 'replay open failed' };
        this.playbackPath = path;
        this._emitPlaybackInfo({ path, stage: stageName || '', playing: true });
        return { ok: true };
      }
      if (action === 'relocate') {
        // 宿主在文件会话里已 write 目标路径，这里只切换当前播放引用。
        const target = String(p.target || p.path || '');
        this.playbackPath = target;
        this._emitPlaybackInfo({ path: target });
        return { ok: true };
      }
      if (action === 'pause' || action === 'play' || action === 'seek' || action === 'rate') {
        const value = Number.isFinite(Number(p.value)) ? Number(p.value) : 0;
        const result = this._replayCall('BRO_replay_control', [action, value]);
        const failed = result === false || (result && typeof result === 'object' && (result.ok === false || result.error));
        if (failed) {
          // seek 在 STGR 上明确不支持：ok:false 让 UI 显示 unsupported，不静默成功。
          return { ok: false, reason: 'unsupported', action };
        }
        this._emitPlaybackInfo({ playing: action !== 'pause' });
        return { ok: true, action };
      }
      return { ok: false, reason: 'unknown-action', action };
    };
    const deferred = Promise.resolve().then(run);
    return { deferred, response: { ok: true } };
  }

  // ---- peerTransportGlobal 桥 ---------------------------------------------

  _installTransportGlobal() {
    if (typeof globalThis === 'undefined') return;
    if (globalThis[this.transportName]) {
      // 宿主（eagler launcher）已注入同名对象：优先用宿主传输。
      this.transport = globalThis[this.transportName];
      return;
    }
    if (this.transport) { globalThis[this.transportName] = this.transport; return; }
    // 默认桥：把 BRO 门面的输入收发暴露成最小 transport 面（方法名接入时核对）。
    const self = this;
    const bridge = {
      // Round12：对齐 eagler 端口（提交 f7814a8d2）——launcher 连接 HUD
      // （runtime-diagnostics-model.mts:238）强依赖 peers Map 的 inputOpen/
      // controlOpen 判定 allReady。BRO 旧桥缺 peers、且 ready 用 !!net 过弱，
      // 走默认桥时 HUD 永久停在「等待连接」并误判正常对端断线。
      get ready() { return self.multi?.net?.ready === true; },
      get peers() {
        const multi = self.multi;
        const net = multi?.net;
        if (!net) return new Map();
        const connections = multi.mesh ? multi.mesh.peers : [[1 - multi.player, net]];
        const result = new Map();
        for (const [player, connection] of connections) {
          // BRO uses one reliable data channel for control and inputs.
          const open = connection.ready && multi.gate.opened;
          result.set(player, { pc: connection.pc, inputOpen: open, controlOpen: open });
        }
        return result;
      },
      get player() { return self.netplay ? self.netplay.player : (self.multi ? self.multi.player : 0); },
      get playerCount() { return self.netplay ? self.netplay.playerCount : (self.multi ? self.multi.maxPlayers : 2); },
      send(frame, keys) {
        if (self.multi && typeof self.multi.sendInput === 'function') {
          self.multi.sendInput(frame, keys);
          return true;
        }
        return false;
      },
      onInput(fn) {
        if (self.multi && typeof self.multi.on === 'function') self.multi.on('input', fn);
        return () => {
          if (self.multi && typeof self.multi.off === 'function') self.multi.off('input', fn);
        };
      },
      close() { if (self.multi && typeof self.multi.disconnect === 'function') self.multi.disconnect(); },
      /** 上报测量：宿主读它生成 netplay timing 对象。 */
      measuredTiming() {
        const rep = self.multi && typeof self.multi.getRouteSurvey === 'function'
          ? self.multi.getRouteSurvey() : null;
        return rep ? toNetplayTiming(rep.lastReport || rep, { spectator: self.netplay?.spectator }) : null;
      },
    };
    this.transport = bridge;
    try { globalThis[this.transportName] = bridge; } catch { /* 只读全局环境 */ }
  }
}

/**
 * 便捷入口：创建并 attach。
 * @param {AdapterOptions} opts
 */
export function createEaglerRuntimeAdapter(opts = {}) {
  return new EaglerRuntimeAdapter(opts).attach();
}
