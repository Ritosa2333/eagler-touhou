/**
 * BRO Web 联机传输层（阶段 3C 骨架，锁步方案第一步）
 *
 * 职责边界：只做「把每个玩家每帧的 1 字节输入可靠、有序地送到对端」。
 * 不碰游戏逻辑、不做状态快照/回滚（那是 PROBE_3B 的硬骨头，后续阶段）。
 *
 * 设计来源：
 *  - eagler-touhou 的 ConfirmedInputClock / inputTiming 契约（帧号驱动的输入）
 *  - BRO replay 的 KEY_BIT 编码（game/THlib/plus/Replay.lua: KeyState2Byte）
 *  - WebRTC perfect negotiation pattern（MDN，双方都可 offer，避免 glare）
 *
 * 传输：WebRTC RTCDataChannel（可靠 + 有序，ordered:true）。选它而非 WebSocket
 * 直连的原因：点对点、NAT 穿透后延迟低；WebSocket 只做信令（SDP/ICE 交换）。
 *
 * 帧协议（二进制，DataChannel send(ArrayBuffer)）：
 *   [0] type   : 1=INPUT 2=HELLO 3=SEED 4=PING 5=LOADOUT 6=READY
 *                7=PONG 8=ACK 9=TIMING 10=POS 11=DIGEST 12=GATE（均复用 7 字节头）
 *   POS（阶段 3G，共 15 字节）：7B 头 + [7..10] x:float32 LE + [11..14] y:float32 LE
 *   DIGEST（阶段 3I，共 15 字节）：7B 头 + hash:u32 LE + objCount:u32 LE
 *   GATE（阶段 3J，7B 头）：frame = 共同起跑墙钟帧号；keys bit0=host 权威
 *   [2..5] frame 仍是逻辑帧号，x/y 是本端 player 世界坐标，供对端实体位置同步。
 *   [1] player : 本端玩家号（0/1）
 *   [2..5] frame: uint32 little-endian —— INPUT/ACK 是逻辑帧号；
 *                 PING/PONG 是本端 performance.now() 的低 32 位毫秒时间戳；
 *                 TIMING 是建议输入延迟帧数
 *   [6] keys   : INPUT 的 KEY_BIT 字节；PING/PONG 装序号；ACK 装确认的玩家号；
 *                 TIMING 装标志位（bit0 = host 权威）
 *
 * 时序辅助（阶段 3E）：PING→PONG 测 RTT（无需两端时钟同步，回传发送端时间戳），
 * ACK 告诉发送端「对端已收到第 N 帧」，TIMING 由 host 下发统一的输入延迟帧数。
 * 这些只提供数据，真正的缓冲/预测在 input_buffer.mjs。
 *
 * 用法：
 *   const net = new NetPeer({ role:'host', room:'bro-001', player:0,
 *     signal: { send(msg), onMessage(cb) } });
 *   net.onInput((frame, player, keys) => { ... });   // 收到对端每帧输入
 *   await net.start();
 *   net.sendInput(frame, keys);                       // 每逻辑帧调一次
 */

export const MSG = {
  INPUT: 1, HELLO: 2, SEED: 3, PING: 4, LOADOUT: 5, READY: 6,
  PONG: 7, ACK: 8, TIMING: 9, POS: 10, DIGEST: 11, GATE: 12,
  ROUTE: 13, // 3Q：换路交接 switch/accept/commit（走 packText 的 JSON）
  INPUT_BATCH: 14, // 确认前沿 + 冗余尾（eagler InputPacket 风格）：一包带多帧输入
  // 对齐 eagler SessionGate / net-pause：会话握手与暂停广播（走 packText 的 JSON）
  // 与直接 packInput 的轻量控制帧。这几类是「可靠有序 DC」上的控制面消息。
  SESSION: 15,  // Hello/Ready 两阶段会话契约（packText JSON）
  PAUSE: 16,    // 本机进入暂停（packInput，frame=本地逻辑帧）
  RESUME: 17,   // 本机解除暂停（packInput，frame=本地逻辑帧）
  PACING: 18,   // AdonisPhase 16 帧窗口样本（走 packText 的 28B ADP 编码，base64 JSON）
};
import { RouteMonitor } from './route_monitor.mjs';
import { RouteHandoff } from './route_handoff.mjs';

export const KEY_BIT = { up: 128, down: 64, left: 32, right: 16, slow: 8, shoot: 4, spell: 2, special: 1 };
const KEY_ORDER = ['up', 'down', 'left', 'right', 'slow', 'shoot', 'spell', 'special'];

/** 单调毫秒时钟（Node / 浏览器通用）；RTT 只在同一端做差，不需要两端时钟同步。 */
export function nowMs() {
  return (typeof performance !== 'undefined' && performance && performance.now)
    ? performance.now() : Date.now();
}

/** 把 KeyState 表编成 1 字节（与 Replay.lua KeyState2Byte 完全一致） */
export function keyStateToByte(state) {
  let b = 0;
  for (let i = 0; i < KEY_ORDER.length; i++) {
    if (state && state[KEY_ORDER[i]]) b |= KEY_BIT[KEY_ORDER[i]];
  }
  return b & 0xff;
}

/** 把 1 字节解成 KeyState 表（与 Replay.lua Byte2KeyState 完全一致） */
export function byteToKeyState(b) {
  const out = {};
  for (let i = 0; i < KEY_ORDER.length; i++) {
    out[KEY_ORDER[i]] = (b & KEY_BIT[KEY_ORDER[i]]) !== 0;
  }
  return out;
}

/** 打包一帧输入为 7 字节 ArrayBuffer */
export function packInput(type, player, frame, keys) {
  const buf = new ArrayBuffer(7);
  const v = new DataView(buf);
  v.setUint8(0, type & 0xff);
  v.setUint8(1, player & 0xff);
  v.setUint32(2, frame >>> 0, true);
  v.setUint8(6, keys & 0xff);
  return buf;
}

/** 解包一帧输入；返回 {type, player, frame, keys} 或 null（长度非法） */
export function unpackInput(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  if (!bytes || bytes.length < 7) return null;
  const v = bytes instanceof DataView ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    type: v.getUint8(0),
    player: v.getUint8(1),
    frame: v.getUint32(2, true),
    keys: v.getUint8(6),
  };
}

/**
 * 输入批次帧（eagler InputPacket 风格）：一包携带对端未确认的多帧输入 + 确认前沿。
 * 布局（全 little-endian）：
 *   [0]    type = MSG.INPUT_BATCH
 *   [1]    player
 *   [2]    count (u8, 1..MAX_BATCH=32)
 *   [3..4] frameAdvantage (i16 LE) —— senderFrame - peerFrame（本端时钟领先对端的帧数，可负）
 *   [5..8] ackSequence (u32) —— 已确认收到的对端最大帧号
 *   [9..]  count × [baseFrame:u32 LE + keys:u8] = 5 字节/帧
 * 冗余尾：发送方把「对端 ack 之后的所有本地帧」都带上，某帧丢包时下一包补上，
 * 不需要可靠重传通道；确认前沿让接收方知道哪些帧已被对方采信。
 * frameAdvantage 对齐 eagler NetplayProtocol.hpp：int16 时钟优势，仅喂墙钟 pacing/
 * 诊断，绝不参与确定性逻辑（不是「未确认积压量」那种被误用的语义）。
 */
export const MAX_INPUT_BATCH = 32;
/**
 * DataChannel 发送背压上限（对齐 eagler NativePeerTransport.cpp:20-34 BufferLimit=2MB）。
 * reliable+ordered DC 在对端停滞（切后台/网络黑洞）时 bufferedAmount 会无界排队，
 * 输入帧堆积只会过期；超过此上限时丢弃新输入帧（由 ACK+repair 冗余尾补发），
 * 控制帧不检查此上限，避免 SESSION/GATE/ACK 等关键帧被饿死。
 */
export const DC_BUFFER_LIMIT = 2 * 1024 * 1024;
/**
 * 帧号合法性上界（audit-malformed G1）：异常巨大帧号会让 InputBuffer 的
 * cutoff=f-keep 删光全部历史帧、确认前沿悬空（DoS）。本地帧从 1 起、60fps，
 * 正常对局最后一帧远小于此；相对窗口 1024 帧（≈17s，已超看门狗 15s）。
 */
export const MAX_FRAME_AHEAD = 1024;
export const MAX_ABS_FRAME = 1 << 26;          // ≈12.9 天 @60fps
export const MAX_PENDING_CANDIDATES = 512;     // 对齐 eagler NativePeerTransport.cpp Signals cap
export function packInputBatch(player, ackSequence, frameAdvantage, frames) {
  const list = (frames && frames.length ? frames : []).slice(-MAX_INPUT_BATCH);
  const buf = new ArrayBuffer(9 + 5 * list.length);
  const v = new DataView(buf);
  v.setUint8(0, MSG.INPUT_BATCH);
  v.setUint8(1, player & 0xff);
  v.setUint8(2, list.length & 0xff);
  v.setInt16(3, Math.max(-32768, Math.min(32767, frameAdvantage | 0)), true);
  v.setUint32(5, ackSequence >>> 0, true);
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const off = 9 + 5 * i;
    v.setUint32(off, (row.frame >>> 0), true);
    v.setUint8(off + 4, row.keys & 0xff);
  }
  return buf;
}

/**
 * 解包输入批次；长度/类型/帧区间/席位非法返回 null。
 * 返回 {player,count,frameAdvantage,ackSequence,frames:[{frame,keys}]}
 *
 * eagler 对齐（NetplayProtocol.cpp:131-184 EncodeInputPacket /
 * NetplayCore.cpp:738+ ApplyInputPacket）：输入批次必须满足
 *   - 帧区间连续：firstInputFrame + inputCount - 1 === latestFrame
 *   - 席位在房间人数范围内（senderPlayer < playerCount）
 * BRO 自己的 _sendInputBatch 遇洞即停，生产的批次天然连续，故严格校验不会
 * 误伤自家包；畸形包直接丢弃比让它污染 InputBuffer 的确认前沿更安全。
 * opts.maxPlayers 缺省时不校验席位范围（兼容未传房间人数的旧调用方/单测）。
 */
export function unpackInputBatch(buf, opts = {}) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  if (!bytes || bytes.byteLength < 9) return null;
  const v = bytes instanceof DataView ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== MSG.INPUT_BATCH) return null;
  const count = v.getUint8(2);
  if (count < 1 || count > MAX_INPUT_BATCH) return null;
  if (bytes.byteLength !== 9 + 5 * count) return null;
  const player = v.getUint8(1);
  const maxPlayers = Number(opts && opts.maxPlayers) | 0;
  if (maxPlayers > 0 && (player < 0 || player >= maxPlayers)) return null;
  // 帧序列连续性：首尾必须正好相差 count-1 帧（降序/跳号/重复尾都拒绝）。
  const firstFrame = v.getUint32(9, true);
  const lastFrame = v.getUint32(9 + 5 * (count - 1), true);
  if (lastFrame < firstFrame || lastFrame - firstFrame + 1 !== count) return null;
  // G1：绝对上界挡住畸形巨大帧号（否则 InputBuffer cutoff=f-keep 会删光历史、
  // 确认前沿悬空）。maxFrame 由接收方按本端进度给相对窗口，缺省只做绝对上界。
  const maxFrame = Number(opts && opts.maxFrame);
  const ceiling = Number.isFinite(maxFrame)
    ? Math.min(MAX_ABS_FRAME, maxFrame) : MAX_ABS_FRAME;
  const frames = [];
  for (let i = 0; i < count; i++) {
    const off = 9 + 5 * i;
    const frame = v.getUint32(off, true);
    // G2：仅验首尾不足——[5,5,7] 首尾连续但中间重复，会触发假 InputConflict。
    // 逐帧校验严格连续（升序 +1），非法批次直接丢弃。
    if (frame !== firstFrame + i) return null;
    if (frame > ceiling) return null;
    frames.push({ frame, keys: v.getUint8(off + 4) });
  }
  return {
    type: MSG.INPUT_BATCH,
    player,
    count,
    frameAdvantage: v.getInt16(3, true),
    ackSequence: v.getUint32(5, true),
    frames,
  };
}

/**
 * 变长文本消息（LOADOUT / READY）：复用 7 字节头，frame 字段装 payload 长度。
 * 选择/房间信息用 JSON，浏览器与 Node18+ 都有 TextEncoder/TextDecoder。
 */
export function packText(type, player, text) {
  const payload = new TextEncoder().encode(String(text == null ? '' : text).slice(0, 4096));
  const buf = new ArrayBuffer(7 + payload.length);
  const v = new DataView(buf);
  v.setUint8(0, type & 0xff);
  v.setUint8(1, player & 0xff);
  v.setUint32(2, payload.length, true);
  v.setUint8(6, 0);
  new Uint8Array(buf, 7).set(payload);
  return buf;
}

/** 解包文本消息；长度非法或 UTF-8 解码失败返回 null */
export function unpackText(buf) {
  const p = unpackInput(buf);
  if (!p) return null;
  // ArrayBuffer 没有 byteOffset，不能直接用 buf.byteOffset（会得到 NaN）。
  const bytes = buf instanceof DataView
    ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    : (buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf);
  const off = 7;
  if (bytes.byteLength < off + p.frame) return null;
  try {
    return { type: p.type, player: p.player,
      text: new TextDecoder().decode(bytes.subarray(off, off + p.frame)) };
  } catch { return null; }
}

/**
 * 位置帧（阶段 3G）：15 字节 = 7B 头 + x:float32 + y:float32。
 * head 的 keys[6] 复用为标志位（bit0 = 有效）。x/y 用 float32 足够覆盖
 * 游戏世界坐标（±384），且比 JSON 文本帧省一个数量级的带宽。
 */
export function packPos(player, frame, x, y) {
  const buf = new ArrayBuffer(15);
  const v = new DataView(buf);
  v.setUint8(0, MSG.POS);
  v.setUint8(1, player & 0xff);
  v.setUint32(2, frame >>> 0, true);
  v.setUint8(6, 1); // flags: valid
  v.setFloat32(7, Number(x) || 0, true);
  v.setFloat32(11, Number(y) || 0, true);
  return buf;
}

/** 解包位置帧；长度非法返回 null。 */
export function unpackPos(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  if (!bytes || bytes.byteLength < 15) return null;
  const v = bytes instanceof DataView
    ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== MSG.POS) return null;
  return {
    type: MSG.POS,
    player: v.getUint8(1),
    frame: v.getUint32(2, true),
    flags: v.getUint8(6),
    x: v.getFloat32(7, true),
    y: v.getFloat32(11, true),
  };
}

/**
 * 状态摘要帧（阶段 3I）：15 字节，与 POS 同构。
 * 头 frame = 逻辑帧号；[6] flags；[7..10] hash:uint32 LE；[11..14] 对象数/保留。
 * hash 由 WASM 侧对「对象坐标/速度 + lstg.var 关键字段」做 FNV-1a 得到，
 * 两端在同一逻辑帧若状态一致则 hash 必须相等——这是分叉检测/回滚基线的前提。
 */
export function packDigest(player, frame, hash, objCount) {
  const buf = new ArrayBuffer(15);
  const v = new DataView(buf);
  v.setUint8(0, MSG.DIGEST);
  v.setUint8(1, player & 0xff);
  v.setUint32(2, frame >>> 0, true);
  v.setUint8(6, 1); // flags: valid
  v.setUint32(7, hash >>> 0, true);
  v.setUint32(11, objCount >>> 0, true);
  return buf;
}

/** 解包状态摘要帧；长度/类型非法返回 null。 */
export function unpackDigest(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  if (!bytes || bytes.byteLength < 15) return null;
  const v = bytes instanceof DataView ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== MSG.DIGEST) return null;
  return {
    type: MSG.DIGEST,
    player: v.getUint8(1),
    frame: v.getUint32(2, true),
    flags: v.getUint8(6),
    hash: v.getUint32(7, true),
    objCount: v.getUint32(11, true),
  };
}

/**
 * NetPeer —— 一个 WebRTC 点对点端点。
 * signal 接口：{ send(msgObj), onMessage(cb) }，由调用方接到 WebSocket/信令通道。
 */
export class NetPeer {
  constructor(opts) {
    this.role = opts.role || 'host';           // host | client（仅影响游戏权威：种子/TIMING/GATE）
    this.room = opts.room || 'bro-default';
    this.player = opts.player | 0;
    // 房间席位总数（0=未配置，跳过席位范围校验；由 multiplayer 下发）。
    this.maxPlayers = Number(opts.maxPlayers) | 0;
    // 3T：对端席位 + offer 主导权。1v1 未传 remotePlayer 时保持旧语义
    // （to = 1-player、host 发 offer）；mesh 模式显式传 remotePlayer，
    // 每对连接由 player 号小的一方发 offer —— 确定性，避免双方 glare。
    this.remotePlayer = Number.isFinite(opts.remotePlayer)
      ? (opts.remotePlayer | 0) : (1 - this.player);
    this.initiator = opts.initiator !== undefined
      ? !!opts.initiator
      : (opts.remotePlayer !== undefined
        ? this.player < this.remotePlayer
        : this.role === 'host');
    this.signal = opts.signal;
    this.iceServers = opts.iceServers || [
      { urls: 'stun:stun.l.google.com:19302' },
    ];
    // 3O：eagler 契约——优先 WebRTC 直连，连不上才自动走 TURN 中继。
    // preferTurn=true 时直接使用 iceTransportPolicy:'relay'（大厅「优先使用 TURN」）。
    this.preferTurn = opts.preferTurn === true;
    this.turnServers = (this.iceServers || []).filter((s) =>
      String(s && s.urls || '').toLowerCase().includes('turn:'));
    this.connectTimeoutMs = Number.isFinite(opts.connectTimeoutMs)
      ? Math.max(500, opts.connectTimeoutMs | 0) : 8000;
    this.route = {
      path: 'unknown', candidateType: null, remoteCandidateType: null,
      rtt: null, mode: this.preferTurn ? 'turn' : 'auto',
      fallback: null, reason: null, at: 0,
    };
    this._fallbackTried = false;
    this._connectTimer = null;
    this._routeTimer = null;
    this._routeCbs = [];
    this._signalBound = false;
    this._signalDown = false;
    this.routeLocked = false;        // 3P：开闸进入对局后锁定路径，不再因测量重建
    this.pc = null;
    this.dc = null;
    this.ready = false;
    this.polite = this.role === 'client';      // perfect negotiation：client 礼貌侧
    this._makingOffer = false;
    this._ignoreOffer = false;
    this._setRemotePending = false;
    this._inputCbs = [];
    this._openCbs = [];
    this._loadoutCbs = [];
    this._readyCbs = [];
    this._ackCbs = [];
    this._timingCbs = [];
    this._posCbs = [];
    this._digestCbs = [];
    this._gateCbs = [];
    this._sessionCbs = [];           // SessionGate 握手（Hello/Ready/propose/accept/commit）
    this._pauseCbs = [];             // 对端进入/解除暂停
    this._pacingCbs = [];            // AdonisPhase 16 帧窗口样本（对端 → 本端）
    this._session = null;            // 最近一次会话控制消息 {phase, contract}
    // candidate 早到缓存（对齐 eagler NativePeerTransport.cpp:161-188）：
    // remoteDescription 未就绪时 addIceCandidate 会抛 InvalidState，直接丢弃
    // 会偶发建连失败。缓存到 setRemoteDescription 之后统一 flush；上限 512
    // 防恶意/异常洪泛（超限丢最旧）。
    this._pendingCandidates = [];
    // ---- G2/G3：ICE restart + 静默停滞恢复（对齐 eagler BrowserPeerTransport.cpp:1155-1240） ----
    // 用 Date.now() 墙钟（与 onmessage 打点同源）。低席位（player<remotePlayer，
    // 即 initiator）真正出 offer；高席位发 ice-restart-request 请求低席位重启。
    this._lastReceivedAt = Date.now();   // 最近一次收到 DC 消息的墙钟
    this._lastInputSentAt = 0;           // 最近一次发送游戏输入的墙钟（0=还没进局）
    this._inputStallResumeAt = 0;        // 宽限期截止（调试/场景注入用，生产恒 0）
    this._restartObservedAt = 0;         // 发起重启时刻的对端收包水位
    this._restartInFlight = false;
    this._restartAttempts = 0;           // 每端最多 2 次；收到真实包后归零
    this._recoveryPending = false;
    this._recoveryTimer = null;
    this._restartWatchdog = null;
    // ---- G1：RTC 替换（对齐 eagler BrowserPeerTransport.cpp:868-915） ----
    // ICE restart 用尽（2 次）后的最终升级：relay 协调两端同时重建 PC。
    // generation 不由本端自增，只接受 relay 下发的 rtc-replacing.generation（old+1）。
    this._rtcReplaceCapable = false;
    this._rtcGeneration = 0;
    this._rtcReplacing = false;
    this._rtcReplaceRequested = false;
    this._rtcReplaceTimer = null;
    // 对齐 eagler BrowserPeerTransport fail()：链路判负终态（每条 NetPeer 独立）。
    this.failed = false;
    this.paused = false;             // 对端是否已暂停（本地据此停帧步进）
    this.lastPos = null;             // 最近收到的对端位置 {frame, player, x, y}
    this.lastGate = null;            // 阶段 3J：host 下发的共同起跑帧号
    this.remoteSeed = null;
    this.stats = { sent: 0, recv: 0, dropped: 0, lastFrame: -1 };

    // ---- 时序状态（阶段 3E） ----
    this.rtt = null;                 // 中位数 RTT（ms），null = 尚未测到
    this._rttSamples = [];           // 最近 16 个样本
    this._pingSeq = 0;
    this._pendingPing = new Map();   // seq -> 发送时刻
    this.remoteAck = -1;             // 对端确认收到的最大 INPUT 帧号
    // Round29 eagler 对齐：本端确认收到的最大对端 INPUT 帧号（= eagler
    // confirmedThrough_[peer]）。INPUT_BATCH/repair 线上 ACK 必须填这个方向，
    // 不能回显 remoteAck（那是相反方向，拥塞+非对称前沿下会永久跳过对端帧）。
    this._peerConfirmed = -1;
    this._lastSentFrame = -1;        // 本端已发出的最大帧号（用于校验对端 ACK 越界/伪造）
    this.frameAdvantage = 0;         // 本端领先对端的帧数（来自对端 INPUT_BATCH）
    this._outInputs = [];            // 未确认的本地输入 [{frame,keys}]，冗余尾重传用
    // 审计#6：重发节奏按【墙钟】而非帧计数——停帧/低帧率时仍按 32ms 补发冗余尾。
    this._inputResendMs = 32;        // eagler inputResendMs=32
    this._lastBatchSendMs = 0;
    this._batchInterval = 2;         // 兼容旧字段（不再用于节奏，仅保留接口）
    this._sendTick = 0;
    // ---- repair lane 雏形（对齐 eagler SessionChannel.cpp:125-216）----
    // 常规输入走 32ms 冗余尾；若停滞 >=250ms 且仍有未确认尾、或对端在重发
    // （peerNeedsAck），则用同一条可靠 DC 发一个带 ack 的 repair 批次，
    // 让孤立丢帧/纯 ACK 丢包在双方都无法推进时仍可恢复。
    this._repairIntervalMs = 250;
    this._lastRepairMs = 0;
    this._repairFrontier = -1;       // 上次 repair 时的确认前沿
    this._peerNeedsAck = false;      // 对端正在重发输入 → 我方需主动回 ACK
    this.stats.repairs = 0;
    this.delayFrames = 2;            // host 下发的统一输入延迟；开局后应锁定
    this._heartbeat = null;

    // ---- 开局选路测量（阶段 3P） ----
    // 密集 PING 收集 RTT/丢包，交给 RouteSelector 评分。与心跳/常规 RTT 采样
    // 隔离：survey 用自己的序号集合与定时器，不污染 this.rtt 的中位数。
    this._survey = null;             // 活动中的 survey 状态（见 runRouteSurvey）

    // ---- 持续质量监控 / 换路交接（阶段 3Q） ----
    this.routeMonitor = null;        // RouteMonitor 实例（armRouteMonitor 后启用）
    this.handoff = null;             // RouteHandoff 实例（换路时建立）
    this._evalTimer = null;          // 周期评估定时器
    this._routeCbs2 = [];            // onquality / onhandoff 之外的路径事件（保留扩展）
    this._qualityCbs = [];
    this._handoffCbs = [];
    this._controlFrameSeq = 0;       // 交接期控制帧缓冲序号
    this._lastControlSnapshot = {};  // 最近一次关键控制帧（换路后重放）
  }

  async start() {
    if (!this.signal || typeof this.signal.send !== 'function')
      throw new Error('NetPeer: signal.send required');
    this._openPc({ forceTurn: this.preferTurn });
    this._bindSignal();

    // initiator 主动创建 DataChannel 并发 offer（mesh 下每对由小号 player 发起）
    if (this.initiator) {
      // 可靠 + 有序：不设 maxRetransmits / maxPacketLifeTime（两者互斥，缺省即可靠）
      const ch = this.pc.createDataChannel('bro-input', { ordered: true });
      this._attachChannel(ch);
      await this._negotiate();
    }
    this._watchConnect();
    this.startRouteProbe();
    return this;
  }

  /** 建连超时 / ICE failed 时，改用强制 relay 重建一条候选连接。 */
  _openPc({ forceTurn = false } = {}) {
    if (this.pc) { try { this.pc.close(); } catch (_) { /* noop */ } }
    // 重建 PC 后旧 PC 的早到候选作废（新协商会重新收集）。
    this._pendingCandidates.length = 0;
    const useRelay = forceTurn || this.preferTurn;
    const config = { iceServers: this.iceServers };
    if (useRelay) config.iceTransportPolicy = 'relay';
    this.pc = new RTCPeerConnection(config);
    this.route.mode = useRelay ? 'turn' : 'auto';
    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate) this._sig({ kind: 'ice', room: this.room, from: this.player, candidate });
    };
    this.pc.onconnectionstatechange = () => {
      const st = this.pc && this.pc.connectionState;
      if (typeof this.onstate === 'function') this.onstate(st);
      // eagler：直连失败先试 TURN，没有 TURN 才退回 ICE restart。
      if (st === 'failed' && !this._fallbackTurn('ice-failed')) {
        // G2：直连失败先转 TURN；无可回退时走带 offer/watchdog 的 ICE restart，
        // 而不是裸 restartIce()（后者不发 offer、无状态机，常常修不好）。
        this._restartAttempts = 0;
        this._requestPeerIceRestart();
      }
    };
    this.pc.oniceconnectionstatechange = () => {
      if (typeof this.onice === 'function') this.onice(this.pc.iceConnectionState);
    };
    // 被动接受对端创建的 DataChannel
    this.pc.ondatachannel = ({ channel }) => this._attachChannel(channel);
  }

  /** 信令回调只绑一次；重建 PC 不会重复注册导致 SDP/ICE 被处理两次。 */
  _bindSignal() {
    if (this._signalBound) return;
    this._signalBound = true;
    this.signal.onMessage((msg) => this._onSignal(msg).catch((e) => {
      console.error('[net] signal error', e);
    }));
    // eagler：信令 WebSocket 断开不结束已经建立的 RTC 对局，只标记状态。
    if (typeof this.signal.onClose === 'function') {
      this.signal.onClose(() => {
        this._signalDown = true;
        if (typeof this.onstate === 'function') this.onstate('signaling-down');
      });
    }
    if (typeof this.signal.onOpen === 'function') {
      this.signal.onOpen(() => {
        this._signalDown = false;
        if (typeof this.onstate === 'function') this.onstate('signaling-up');
      });
    }
  }

  /** 直连失败 → TURN 回退（只试一次，避免反复重建）。返回是否真的回退。 */
  _fallbackTurn(reason) {
    if (this.ready || this._fallbackTried || this.preferTurn || !this.turnServers.length) return false;
    this._fallbackTried = true;
    this.ready = false;
    this.dc = null;
    this.route.fallback = reason;
    this._openPc({ forceTurn: true });
    if (this.initiator) {
      const ch = this.pc.createDataChannel('bro-input', { ordered: true });
      this._attachChannel(ch);
      this._negotiate().catch((e) => console.error('[net] turn renegotiate', e));
    } else {
      // client 请 host 重新 offer（礼貌侧不主动 glare）。
      this._sig({ kind: 'renegotiate', room: this.room, from: this.player, reason });
    }
    if (typeof this.onroute === 'function') this.onroute(this.getRouteSnapshot());
    return true;
  }

  /**
   * 3P：开局质量选路专用入口。与 3O 的「建连失败回退」不同——测量时 DC
   * 已经 OPEN（ready=true），但游戏尚未开跑，此刻允许按测量结果重建为 relay。
   * 只在未锁定对局（routeLocked=false）时生效：一旦 host 开闸进入对局就不再
   * 重建，避免游戏中途断线（那是 3O/持续选路的另一个话题）。
   * 返回是否真的切换。
   */
  applySurveyRoute(path, opts = {}) {
    const wantTurn = path === 'turn';
    const isTurn = this.route.path === 'turn' ||
      (this.pc && this.pc.config && this.pc.config.iceTransportPolicy === 'relay');
    // 3Q：换路交接显式 override 解锁（对局中持续选路要能切）；3P 手动路径仍受锁。
    if (this.routeLocked && opts.override !== true) return false;
    if (wantTurn === isTurn) return false;
    // 复用回退逻辑但临时解除 ready 门禁（测量期/交接期允许重建）。
    if (wantTurn && !this.preferTurn && this.turnServers.length) {
      const wasReady = this.ready, wasTried = this._fallbackTried;
      this.ready = false;
      this._fallbackTried = false;   // 3Q：持续选路每次交接允许重新尝试 relay
      const ok = this._fallbackTurn(opts.override ? 'handoff-quality' : 'survey-quality');
      if (!ok) { this.ready = wasReady; this._fallbackTried = wasTried; }
      return ok;
    }
    // 想回直连：3O 一次性回退不自动回切，测量期可主动重建为非 relay PC。
    if (!wantTurn && isTurn && !this.preferTurn) {
      this._fallbackTried = false;
      this.ready = false;
      this.dc = null;
      this._openPc({ forceTurn: false });
      if (this.initiator) {
        const ch = this.pc.createDataChannel('bro-input', { ordered: true });
        this._attachChannel(ch);
        this._negotiate().catch((e) => console.error('[net] survey renegotiate', e));
      } else {
        this._sig({ kind: 'renegotiate-direct', room: this.room, from: this.player });
      }
      this.route.fallback = null;
      if (typeof this.onroute === 'function') this.onroute(this.getRouteSnapshot());
      return true;
    }
    return false;
  }

  /** 建连看门狗：超时未 OPEN 自动转 TURN；再超时则明确报 connect-timeout。 */
  _watchConnect() {
    if (this._connectTimer) clearInterval(this._connectTimer);
    const t0 = nowMs();
    this._connectTimer = setInterval(() => {
      if (this.ready) {
        clearInterval(this._connectTimer); this._connectTimer = null; return;
      }
      const elapsed = nowMs() - t0;
      if (elapsed >= this.connectTimeoutMs && !this._fallbackTried) {
        this._fallbackTurn('connect-timeout');
      }
      if (elapsed >= this.connectTimeoutMs * 2) {
        clearInterval(this._connectTimer); this._connectTimer = null;
        this.route.reason = 'connect-timeout';
        if (typeof this.onstate === 'function') this.onstate('connect-timeout');
      }
    }, 250);
  }

  // ===== G2/G3：ICE restart + 静默停滞恢复（对齐 eagler BrowserPeerTransport.cpp:1155-1240） =====
  // 每 1s 巡检：连接 failed/disconnected 立即升级 ICE restart；仍在 OPEN 但游戏已
  // 发输入且 ≥3s 未收到对端 DC 包则视为「静默停滞」，再观察 2.5s 无进展才升级。
  // 低席位（initiator）真正出 offer；高席位发 ice-restart-request 让低席位重启。
  // 每端最多 2 次；收到真实包且链路 connected 后计数归零。

  _armRecoveryMonitor() {
    if (this._healthTimer) return;
    if (!this._lastReceivedAt) this._lastReceivedAt = Date.now();
    this._healthTimer = setInterval(() => this._checkRecovery(), 1000);
  }

  _stopRecoveryMonitor() {
    if (this._healthTimer) { clearInterval(this._healthTimer); this._healthTimer = null; }
    if (this._recoveryTimer) { clearTimeout(this._recoveryTimer); this._recoveryTimer = null; }
    if (this._restartWatchdog) { clearTimeout(this._restartWatchdog); this._restartWatchdog = null; }
    this._recoveryPending = false;
    this._restartInFlight = false;
  }

  /**
   * Round26 对齐 eagler BrowserPeerTransport::Recovering()/SessionChannel.cpp:469：
   * 链路处于恢复窗口（ICE restart / RTC 替换 / 恢复挂起）时为真。
   * 供上层确认看门狗在恢复期 Disarm，避免把「恢复中前沿停滞」误判为对端掉线。
   * 各标志均有界：_restartInFlight 由 7s _restartWatchdog 兜底清除，
   * _rtcReplacing 由替换定时器清除，不会永久挂起。
   */
  isRecovering() {
    return this._restartInFlight === true || this._rtcReplacing === true
      || this._rtcReplaceRequested === true || this._recoveryPending === true;
  }

  _inputStalled() {
    if (!this._lastInputSentAt) return false;             // 还没进局，不算停滞
    if (Date.now() < this._inputStallResumeAt) return false; // 宽限期
    return Date.now() - this._lastReceivedAt >= 3000;
  }

  /** 收到任意 DC 包：刷新收包水位，若在重启观察期且链路健康则判定恢复成功。 */
  _notePeerPacket() {
    this._lastReceivedAt = Date.now();
    if (this._restartInFlight && this._lastReceivedAt > this._restartObservedAt) {
      const st = this.pc && (this.pc.connectionState || this.pc.iceConnectionState);
      if (st === 'connected' || st === 'completed') {
        this._clearRestartWatchdog();
        this._restartInFlight = false;
        this._restartAttempts = 0;
        this._stallObservedAt = 0;
        this._stallAttemptAt = 0;
      }
    }
  }

  _clearRestartWatchdog() {
    if (this._restartWatchdog) clearTimeout(this._restartWatchdog);
    this._restartWatchdog = null;
  }

  /**
   * 链路判负终态（对齐 eagler BrowserPeerTransport.cpp:850-864 fail()）。
   * ICE restart 用尽（2 次）、G1 替换失败/超时都收敛到这里：置终态、停掉所有
   * 恢复定时器（避免判负后还继续重试），通知对端/relay 本端已掉线，并上报
   * peer-failed。mesh 下每条 NetPeer 独立判负，由 NetMesh 透传 remote 席位。
   */
  _failPeer(reason) {
    if (this.failed) return;
    this.failed = true;
    this.ready = false;
    this._stopRecoveryMonitor();
    this._clearRestartWatchdog();
    this._clearRtcReplaceTimer();
    this._rtcReplacing = false;
    this._rtcReplaceRequested = false;
    // 幂等：onclose 也可能发过，relay/自有信令都按席位去重处理。
    if (this.signal && typeof this.signal.send === 'function') {
      try { this.signal.send({ type: 'peer-disconnected', room: this.room, from: this.player }); } catch (_) { /* noop */ }
    }
    // 第二参数=对端席位（NetMesh setter 会自行补 remotePlayer，1v1 这里显式带）。
    // reason 走附加字段，供上层 HUD 诊断但非必需。
    if (typeof this.onstate === 'function') this.onstate('peer-failed', this.remotePlayer, reason);
  }

  _checkRecovery() {
    if (!this.pc) return;
    if (this._restartInFlight || this._recoveryPending) return;
    const st = this.pc.connectionState || this.pc.iceConnectionState;
    const failed = st === 'failed' || st === 'disconnected';
    if (!failed && (!this.dc || this.dc.readyState !== 'open')) return;
    if (failed) {
      // 对齐 eagler schedulePeerRecovery（BrowserPeerTransport.cpp:1166）：失败先切
      // 备用路径（BRO 等价=_fallbackTurn 强制 TURN 重建），无可回退才 ICE restart。
      // 与 onconnectionstatechange 入口行为一致——避免两个 failed 入口分叉。
      if (this._fallbackTurn('recovery-failed')) return;
      return void this._requestPeerIceRestart();
    }
    if (!this._inputStalled()) { this._stallObservedAt = 0; return; }
    const now = Date.now();
    if (!this._stallObservedAt || this._lastReceivedAt > this._stallObservedAt) {
      this._stallObservedAt = this._lastReceivedAt;
      this._stallAttemptAt = now;
      return;
    }
    if (now - (this._stallAttemptAt || 0) < 2500) return;
    this._stallAttemptAt = now;
    this._requestPeerIceRestart();
  }

  /** 高席位发请求让低席位出 offer；低席位直接重启。 */
  _requestPeerIceRestart() {
    if (this._restartInFlight || this._restartAttempts >= 2 || !this.pc) return false;
    if (this.initiator) return this._restartPeerIce();
    this._restartAttempts++;
    this._restartObservedAt = this._lastReceivedAt;
    this._restartInFlight = true;
    this._armRestartWatchdog();
    this._sig({ type: 'ice-restart-request', room: this.room, from: this.player });
    return true;
  }

  async _restartPeerIce() {
    if (this._restartInFlight || this._restartAttempts >= 2 || !this.pc) return false;
    this._restartAttempts++;
    this._restartObservedAt = this._lastReceivedAt;
    this._restartInFlight = true;
    this._armRestartWatchdog();
    try {
      if (typeof this.pc.restartIce === 'function') this.pc.restartIce();
      const offer = await this.pc.createOffer({ iceRestart: true });
      await this.pc.setLocalDescription(offer);
      this._sig({ kind: 'description', room: this.room, from: this.player, description: this.pc.localDescription });
    } catch (_) {
      this._clearRestartWatchdog();
      this._restartInFlight = false;
      this._restartAttempts = 2;                 // 建 offer 失败：不再重试
      // 对齐 eagler：建 offer 失败即判负该 peer，不静默挂死（G1 能力强则给一次替换机会）。
      if (this._rtcReplaceCapable && this.maxPlayers <= 2) this.requestRtcReplacement();
      else this._failPeer('ice-restart-offer-failed');
    }
    return true;
  }

  _armRestartWatchdog() {
    this._clearRestartWatchdog();
    this._restartWatchdog = setTimeout(() => {
      this._restartWatchdog = null;
      this._restartInFlight = false;
      const st = this.pc && (this.pc.connectionState || this.pc.iceConnectionState);
      const healthy = st === 'connected' || st === 'completed';
      if (healthy && this._lastReceivedAt > this._restartObservedAt) {
        this._restartAttempts = 0;
        this._stallObservedAt = 0;
        return;
      }
      if (this._restartAttempts >= 2) {
        // G1：ICE restart 用尽后升级到 relay 协调的 RTC 替换（仅 2 人房，eagler 同款）。
        // 3 人房 relay 无 rtc-replace 能力，直接判负该 peer 并上报，避免静默挂死。
        if (this._rtcReplaceCapable && this.maxPlayers <= 2) this.requestRtcReplacement();
        else this._failPeer('ice-restart-exhausted');
        return;
      }
      this._requestPeerIceRestart();             // 第二次（也是最后一次）尝试
    }, 7000);
  }

  // ===== G1：relay 协调的 RTC 替换（对齐 eagler BrowserPeerTransport.cpp:868-915） =====
  // 流程：本端请求 → relay ++generation 广播 rtc-replacing → 两端各自重建 PC/DC
  // 并用带 generation 的信令完成 NAT4 交换 → 两端 DC open 后发 rtc-ready{generation}
  // → relay 收齐广播 rtc-replaced{generation} → 两端退出替换态。
  requestRtcReplacement() {
    if (!this._rtcReplaceCapable || this._rtcReplacing || this._rtcReplaceRequested) return false;
    this._rtcReplaceRequested = true;
    this._sig({ type: 'rtc-replace-request', room: this.room, generation: this._rtcGeneration });
    this._armRtcReplaceTimer();
    return true;
  }

  _armRtcReplaceTimer() {
    this._clearRtcReplaceTimer();
    this._rtcReplaceTimer = setTimeout(() => {
      this._rtcReplaceTimer = null;
      if (this._rtcReplacing || this._rtcReplaceRequested) {
        // 对齐 eagler requestRtcReplacement 的 17s 定时：请求 unanswered 或
        // replacing 阶段收不到 rtc-replaced 都判负该 peer（原 replacing 超时静默）。
        this._failPeer('rtc-replace-timeout');
      }
    }, 17000);
  }

  _clearRtcReplaceTimer() {
    if (this._rtcReplaceTimer) clearTimeout(this._rtcReplaceTimer);
    this._rtcReplaceTimer = null;
  }

  /** 收到 relay 下发的 rtc-replacing / rtc-replace / rtc-replaced / rtc-replace-failed。 */
  _onRtcReplaceSignal(msg) {
    const generation = Number(msg.generation) | 0;
    if (msg.type === 'rtc-replacing') {
      if (generation !== this._rtcGeneration + 1) return;   // 只接受严格递增
      this._clearRtcReplaceTimer();
      this._rtcReplacing = true;
      this._rtcReplaceRequested = false;
      this._rtcGeneration = generation;
      // 两端同时重建：清掉旧 DC/PC（onclose 里的 dc!==ch 判据挡住误报 peer-disconnected）。
      this.ready = false;
      this.dc = null;
      this._stopRecoveryMonitor();
      if (this.pc) { try { this.pc.close(); } catch (_) { /* noop */ } }
      this._armRtcReplaceTimer();
      if (typeof this.onstate === 'function') this.onstate('rtc-replacing');
      return;
    }
    if (!this._rtcReplacing || generation !== this._rtcGeneration) return;
    if (msg.type === 'rtc-replace') {
      // 新 PC 由 _openPc 重建，低席位（initiator）出 offer；SDP/ICE 带 generation。
      this._openPc({ forceTurn: false });
      if (this.initiator) {
        const ch = this.pc.createDataChannel('bro-input', { ordered: true });
        this._attachChannel(ch);
        this._negotiate().catch((e) => console.error('[net] rtc-replace renegotiate', e));
      }
    } else if (msg.type === 'rtc-replaced') {
      this._clearRtcReplaceTimer();
      this._rtcReplacing = false;
      if (typeof this.onstate === 'function') this.onstate('rtc-replaced');
    } else if (msg.type === 'rtc-replace-failed') {
      this._clearRtcReplaceTimer();
      this._rtcReplacing = false;
      // 对齐 eagler failRtcReplacement：替换失败即判负该 peer。
      this._failPeer('rtc-replace-failed');
    }
  }

  /** DC open 后回报 relay；替换期带 generation（relay 据此收齐 rtc-replaced）。
   *  非替换期显式声明 rtcReplace:true，让 relay 把本端加入 rtcReplacementClients，
   *  两席齐后广播 rtc-replace-capable（G1 能力开关，对齐 eagler maybeReportRtcReady）。 */
  _signalRtcReady() {
    if (!this.signal || typeof this.signal.send !== 'function') return;
    const out = { type: 'rtc-ready', rtcReplace: true };
    if (this._rtcGeneration > 0) out.generation = this._rtcGeneration;
    this.signal.send(out);
  }

  async _negotiate() {
    this._makingOffer = true;
    try { await this.pc.setLocalDescription(); }
    finally { this._makingOffer = false; }
    this._sig({ kind: 'description', room: this.room, from: this.player,
      description: this.pc.localDescription,
      ...(this._rtcGeneration > 0 ? { generation: this._rtcGeneration } : {}) });
  }

  async _onSignal(msg) {
    // G1：relay 广播的 rtc-replace-capable 是上行能力通告（facade 已补 room），
    // 只置 capability 标志，不走点对点 from/room 过滤。
    if (msg && msg.type === 'rtc-replace-capable' && msg.room === this.room) {
      // eagler 的 rtc-replace 是纯双人机制（maybeReportRtcReady: rtcReplace=playerCount===2）。
      // 3 人房 relay 不广播 capable，这里再加显式守卫，杜绝误升级到不存在的替换链路。
      if (this.maxPlayers <= 0 || this.maxPlayers === 2) this._rtcReplaceCapable = true;
      return;
    }
    if (!msg || msg.room !== this.room) return;
    // G1：rtc-replacing 由 relay 广播（无 from）；facade 已补 room/from=对端席位。
    // 在严格 from 过滤前先放行给 G1 状态机（它自己做 generation 校验）。
    if (msg.type === 'rtc-replacing' || msg.type === 'rtc-replace' ||
        msg.type === 'rtc-replaced' || msg.type === 'rtc-replace-failed') {
      this._onRtcReplaceSignal(msg);
      return;
    }
    if (msg.from === this.player) return;
    // 3T：多条 NetPeer 共享一条信令 WebSocket，必须按 to+from 双过滤，
    // 否则 p0↔p1 的 SDP 会被 p0↔p2 的 NetPeer 误吃（offer 串线）。
    if (msg.from !== this.remotePlayer) return;
    if (msg.to !== undefined && msg.to !== this.player) return;
    // G2：高席位请求低席位 ICE restart（type 与 BRO 的 kind 消息区分）。
    if (msg.type === 'ice-restart-request') {
      if (this.initiator) this._restartPeerIce();
      return;
    }
    const description = msg.description, candidate = msg.candidate;
    // 3O：对端已切到 TURN，要求本端（host）重新发 offer。
    if (msg.kind === 'renegotiate' || msg.kind === 'renegotiate-direct') {
      // 两端都切到目标路径（relay 或直连）；host 另建 DC 并重发 offer，client 等新 offer。
      const forceTurn = msg.kind === 'renegotiate';
      this._openPc({ forceTurn });
      if (this.initiator) {
        const ch = this.pc.createDataChannel('bro-input', { ordered: true });
        this._attachChannel(ch);
        await this._negotiate();
      }
      return;
    }
    if (description) {
      // perfect negotiation 的 glare 处理
      const offerCollision = description.type === 'offer' &&
        (this._makingOffer || this.pc.signalingState !== 'stable');
      this._ignoreOffer = !this.polite && offerCollision;
      if (this._ignoreOffer) return;
      if (offerCollision) await Promise.all([
        this.pc.setLocalDescription({ type: 'rollback' }),
        this.pc.setRemoteDescription(description),
      ]);
      else await this.pc.setRemoteDescription(description);
      // remoteDescription 就绪后统一 flush 早到候选（对齐 eagler flushPendingCandidates）。
      await this._flushPendingCandidates();
      if (description.type === 'offer') await this._negotiate();
    } else if (candidate) {
      // eagler 对齐：remoteDescription 未就绪时 addIceCandidate 会抛 InvalidState，
      // 缓存到 setRemoteDescription 后再 flush，避免偶发建连失败。
      if (!this.pc.remoteDescription) {
        if (this._pendingCandidates.length >= MAX_PENDING_CANDIDATES)
          this._pendingCandidates.shift();   // 上限防洪泛，丢最旧
        this._pendingCandidates.push(candidate);
        return;
      }
      try { await this.pc.addIceCandidate(candidate); }
      catch (e) { if (!this._ignoreOffer) throw e; }
    }
  }

  /** 把 setRemoteDescription 之前收到的 ICE 候选统一投递（对齐 eagler）。 */
  async _flushPendingCandidates() {
    if (!this.pc || !this.pc.remoteDescription || !this._pendingCandidates.length) return;
    const pending = this._pendingCandidates;
    this._pendingCandidates = [];
    for (const candidate of pending) {
      try { await this.pc.addIceCandidate(candidate); }
      catch (e) { /* 过期/无效候选（如对端已换路）忽略，不阻断后续候选 */ }
    }
  }

  /** 3T：发往指定对端（不再是写死的 1-player）；mesh 共享信令靠 to/from 精确投递。 */
  _sig(msg) { this.signal.send({ ...msg, to: this.remotePlayer }); }

  _attachChannel(ch) {
    if (this.dc === ch) return;
    this.dc = ch;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => {
      this.ready = true;
      this._armRecoveryMonitor();
      this._openCbs.forEach((cb) => cb());
      // 握手：交换玩家号
      ch.send(packInput(MSG.HELLO, this.player, 0, 0));
    };
    ch.onmessage = (ev) => {
      // G2/G3：收到任意 DC 包即刷新对端收包水位（ICE restart 的成功判据）。
      this._notePeerPacket();
      // 输入批次（eagler 风格）：先按 7B 头嗅探 type，命中 INPUT_BATCH 就走
      // 专用解包，把一包里的多帧输入逐帧回吐给上层（确认前沿也一并更新）。
      let headType = -1;
      try {
        const h = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data, 0, 1)
          : new Uint8Array(ev.data.buffer, ev.data.byteOffset, 1);
        headType = h[0];
      } catch { /* ignore */ }
      if (headType === MSG.INPUT_BATCH) {
        // G1：相对窗口按本端已发帧给上界（对端最多领先 MAX_FRAME_AHEAD 帧），
        // 防止畸形巨大帧号清空 InputBuffer 历史/悬空确认前沿。
        const frameCeiling = Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD;
        const batch = unpackInputBatch(ev.data, { maxPlayers: this.maxPlayers, maxFrame: frameCeiling });
        if (!batch) { this.stats.dropped++; return; }
        // 席位校验：正常链路上输入必来自对端席位。放宽到「非本端」是为了兼容
        // 旧版对端发来 player!==remotePlayer 的容错语义，同时挡住明显的
        // 本端回环串包与超范围席位（unpackInputBatch 已按 maxPlayers 校验范围）。
        if (batch.player === this.player) { this.stats.dropped++; return; }
        // 审计#5：确认前沿必须【单调且不超过本端已发帧】，防止伪造/越界 ACK
        // 把未确认帧误删、造成重发缺口。对端最多只能确认到我们发过的帧。
        const ackCeiling = this._lastSentFrame >= 0 ? this._lastSentFrame : -1;
        const safeAck = Math.min(batch.ackSequence >>> 0, ackCeiling);
        if (safeAck > this.remoteAck) this.remoteAck = safeAck;
        this._ackCbs.forEach((cb) => cb(this.remoteAck, 0));
        // repair lane：对端在重发输入说明我方的 ACK 可能丢了，标记需要主动回 ACK
        // （对齐 eagler peerNeedsAck，防纯 ACK 丢包导致的退休死锁）。
        if (batch.frames && batch.frames.length) this._peerNeedsAck = true;
        // 帧优势（eagler 语义）：发送方填 senderFrame - 其视角的对端帧；
        // 接收方取负得到「本端 - 对端」。仅用于墙钟诊断/pacing，绝不进确定性逻辑。
        this.frameAdvantage = -batch.frameAdvantage;
        // 冗余尾逐帧回吐：重复帧无害（buffer.push 幂等覆盖同一 frame）。
        let maxRecvFrame = -1;
        for (const row of batch.frames) {
          this.stats.recv++;
          if (row.frame > this.stats.lastFrame) this.stats.lastFrame = row.frame;
          if (row.frame > maxRecvFrame) maxRecvFrame = row.frame;
          this._inputCbs.forEach((cb) => cb(row.frame, batch.player, row.keys));
        }
        // 批里的输入也要逐批 ACK：否则对端收不到确认会一直重发整条尾
        // （对齐 eagler SendInputs 收到 inputCount>0 必须回 ACK）。
        if (maxRecvFrame >= 0) {
          // Round29：记录本端确认的对端前沿（批次 ack 字段的正确方向）。
          if (maxRecvFrame > this._peerConfirmed) this._peerConfirmed = maxRecvFrame;
          this.sendAck(maxRecvFrame);
        }
        return;
      }
      const p = unpackInput(ev.data);
      if (!p) { this.stats.dropped++; return; }
      if (p.type === MSG.INPUT) {
        // Round8：host 恒为席位 0（multiplayer.mjs / eagler_adapter.mjs /
        // netmesh.mjs 三处 role 绑定均为 player===0→host），TIMING/GATE 只由
        // host 的 sendTiming/sendGate 发出。p.player 是 relay 原样透传的可信席位
        // （INPUT/POS/DIGEST 守卫已依赖它），故追加 p.player!==0 拦截自封权威的
        // client 包，避免改 delay/起跑帧污染 _rememberControl 换路快照。
        // 审计#15：席位归属校验。单帧 INPUT 之前只验帧号、不验 player，
        // 与 INPUT_BATCH(:949-952) 不一致。伪造 player 会污染 InputBuffer
        // 的其它席位 history → digest 分叉；在 1v1 还会推远 stats.lastFrame /
        // 开局栅栏（openGate startFrame）。放宽到「非本端且在合法范围内」，
        // 与 batch 的容错语义一致；mesh 下 remotePlayer 精确，改用严格校验。
        if (p.player === this.player || p.player < 0 ||
            (this.maxPlayers > 0 && p.player >= this.maxPlayers)) {
          this.stats.dropped++; return;
        }
        // G1：单帧输入同样要做未来帧上界，挡住畸形帧号清空 InputBuffer。
        if (p.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            p.frame > MAX_ABS_FRAME) { this.stats.dropped++; return; }
        this.stats.recv++;
        this.stats.lastFrame = p.frame;
        // 可靠有序通道：收到第 N 帧即可确认到 N（缓冲层的空洞由应用侧判断）。
        // Round29：同步记录本端确认的对端前沿（批次/repair ACK 的正确方向）。
        if (p.frame > this._peerConfirmed) this._peerConfirmed = p.frame;
        this.sendAck(p.frame);
        this._inputCbs.forEach((cb) => cb(p.frame, p.player, p.keys));
      } else if (p.type === MSG.ACK) {
        // 审计#5：同样钳制到本端已发帧，避免越界 ACK 误删未确认帧。
        const ackCeiling = this._lastSentFrame >= 0 ? this._lastSentFrame : -1;
        const safeAck = Math.min(p.frame >>> 0, ackCeiling);
        if (safeAck > this.remoteAck) this.remoteAck = safeAck;
        this._ackCbs.forEach((cb) => cb(this.remoteAck, p.keys));
      } else if (p.type === MSG.PING) {
        // 回传对方的时间戳（p.frame），不改写成自己的时钟。
        this.dc.send(packInput(MSG.PONG, this.player, p.frame, p.keys));
      } else if (p.type === MSG.PONG) {
        const sent = this._pendingPing.get(p.keys);
        if (sent !== undefined) {
          this._pendingPing.delete(p.keys);
          const rtt = nowMs() - sent;
          this._addRttSample(rtt);
          // 3Q：持续监控吃心跳往返（survey 期间的 PONG 不算，避免双重计样本）。
          if (this.routeMonitor && this.routeMonitor.enabled && !(this._survey && this._survey.seqs.size)) {
            this.routeMonitor.noteRtt(rtt);
            if (this._monitorPending) this._monitorPending.delete(p.keys);
          }
          // 3P：survey 窗口内的 PONG 单独记账（含序号，便于丢包判定）。
          if (this._survey && this._survey.seqs.has(p.keys)) {
            const e = this._survey.seqs.get(p.keys);
            if (e && e.timer) clearTimeout(e.timer);
            this._survey.seqs.delete(p.keys);
            this._survey.selector.addSample(rtt, p.keys, nowMs());
            this._survey.done++;
            if (typeof this._survey.onSample === 'function') {
              try { this._survey.onSample(this._survey.done, this._survey.total, this._survey.selector.metrics(), rtt); } catch (_) { /* noop */ }
            }
            if (typeof this._survey.onReturn === 'function') this._survey.onReturn();
          }
        }
      } else if (p.type === MSG.TIMING) {
        // Round3 发现2：TIMING/GATE 此前无入口校验，与 POS/DIGEST(:1040+) 不对称。
        // keys bit0=权威标记；非权威/回环/越席/未来帧包不得改本端 delayFrames，
        // 否则 _rememberControl 会把假值写进换路重放快照(:1293-1299/:1448-1457)。
        // Round35：p.player 是包内自报，mesh 的 client↔client 链路上任一 peer
        // 可自封 host(0) 绕过「p.player!==0」。必须同时等于链路对端席位
        // remotePlayer（本地按 roster 配置，包改不了）——1v1 下 remotePlayer=1-player，
        // 收端正是 client，恰好等于 0；mesh 下只有 seat0 的链路才配放行。
        if (!(p.keys & 1) || p.player !== 0 || p.player !== this.remotePlayer ||
            p.player === this.player || p.player < 0 ||
            (this.maxPlayers > 0 && p.player >= this.maxPlayers) ||
            p.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            p.frame > MAX_ABS_FRAME) {
          this.stats.dropped++; return;
        }
        this.delayFrames = p.frame | 0;
        this._rememberControl('timing', { delay: this.delayFrames, authoritative: true });
        this._timingCbs.forEach((cb) => cb(this.delayFrames, p.keys));
      } else if (p.type === MSG.GATE) {
        // 阶段 3J：host 下发共同起跑墙钟帧号（frame 字段），keys bit0=权威。
        // 同上补齐校验：伪造 GATE 会让本端在错误帧起跑，摘要/回滚全错位。
        // Round35：同 TIMING——p.player 必须同时等于链路对端 remotePlayer，
        // 防止 client↔client 链路自封 host(0) 注入起跑帧。
        if (!(p.keys & 1) || p.player !== 0 || p.player !== this.remotePlayer ||
            p.player === this.player || p.player < 0 ||
            (this.maxPlayers > 0 && p.player >= this.maxPlayers) ||
            p.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            p.frame > MAX_ABS_FRAME) {
          this.stats.dropped++; return;
        }
        this.lastGate = p.frame >>> 0;
        this._rememberControl('gate', { startFrame: this.lastGate, authoritative: true });
        this._gateCbs.forEach((cb) => cb(this.lastGate, p.player, p.keys));
      } else if (p.type === MSG.POS) {
        const pos = unpackPos(ev.data);
        // 审计#15 续：与单帧 INPUT(:986-992) 对称的入口校验。POS 直接写远端代理
        // 坐标，回环/越席/未来帧包会污染对端实体位置与统计水位；flags bit0 是
        // packPos 恒置的 valid 位，无效包不该被采信。
        // Round32：x/y 必须是有限数。unpackPos 直接读 float32，NaN/±Inf 能通过
        // 上面所有守卫；setPlayerTarget 的 Number(x)||0 对 ±Inf 原样放行，Lua 侧
        // inf-inf 会让显示代理坐标永久变 NaN，非有限值还会进 _rememberControl 换路
        // 缓冲跨路径污染。对齐 eagler GetFloat/valid_sample 的 std::isfinite 校验。
        if (!pos || pos.player === this.player || pos.player < 0 ||
            (this.maxPlayers > 0 && pos.player >= this.maxPlayers) ||
            !(pos.flags & 1) ||
            !Number.isFinite(pos.x) || !Number.isFinite(pos.y) ||
            pos.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            pos.frame > MAX_ABS_FRAME) {
          this.stats.dropped++; return;
        }
        this.lastPos = pos;
        this._rememberControl('pos', { frame: pos.frame, x: pos.x, y: pos.y });
        this._posCbs.forEach((cb) => cb(pos.frame, pos.player, pos.x, pos.y));
      } else if (p.type === MSG.DIGEST) {
        const dg = unpackDigest(ev.data);
        // 同上：DIGEST  feeds _remoteDigests/分叉诊断，回环/越席/未来帧/无效 flags
        // 会让对账表里出现本端或伪造帧的假摘要。
        if (!dg || dg.player === this.player || dg.player < 0 ||
            (this.maxPlayers > 0 && dg.player >= this.maxPlayers) ||
            !(dg.flags & 1) ||
            dg.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            dg.frame > MAX_ABS_FRAME) {
          this.stats.dropped++; return;
        }
        this._rememberControl('digest', { frame: dg.frame, hash: dg.hash, objCount: dg.objCount });
        this._digestCbs.forEach((cb) => cb(dg.frame, dg.player, dg.hash, dg.objCount));
      } else if (p.type === MSG.SEED && this.role === 'client') {
        // G3：短包在 getUint32(6) 会抛 RangeError；读前校验精确长度（sendSeed 产 10B）。
        const bytes = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : ev.data;
        if (!bytes || bytes.byteLength < 10) { this.stats.dropped++; return; }
        const v = bytes instanceof DataView ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        this.remoteSeed = v.getUint32(6, true);
      } else if (p.type === MSG.LOADOUT || p.type === MSG.READY) {
        const t = unpackText(ev.data);
        // Round3 发现4：LOADOUT 里的 seed 会写 lstg.var.ran_seed(multiplayer.mjs:1854)，
        // 3~4 人下任一 peer 都能注入分叉 RNG。入口只认合法对端席位。
        if (!t || t.player === this.player || t.player < 0 ||
            (this.maxPlayers > 0 && t.player >= this.maxPlayers)) {
          this.stats.dropped++; return;
        }
        if (p.type === MSG.LOADOUT) this._rememberControl('loadout', { player: t.player, text: t.text });
        const cbs = p.type === MSG.LOADOUT ? this._loadoutCbs : this._readyCbs;
        cbs.forEach((cb) => cb(t.player, t.text));
      } else if (p.type === MSG.ROUTE) {
        // 3Q：换路交接控制帧（switch/accept/commit）。
        const t = unpackText(ev.data);
        if (!t) { this.stats.dropped++; return; }
        this._onRouteControl(t.text).catch((e) => console.error('[net] route control', e));
      } else if (p.type === MSG.SESSION) {
        // 对齐 eagler SessionGate：Hello/Ready/propose/accept/commit 走 JSON。
        // Round5：这条通道还承载 boss-clear（强制对端 boss 结算），
        // 与 INPUT/DIGEST 一样必须校验归属——本端回环/越席/非对象负载都丢，
        // 否则异常 peer 发一条伪造 boss-clear 就能秒杀对端 boss。
        const t = unpackText(ev.data);
        const seat = t ? t.player : p.player;
        if (!t || p.frame > 4096 || seat === this.player || seat < 0 ||
            (this.maxPlayers > 0 && seat >= this.maxPlayers)) {
          this.stats.dropped++; return;
        }
        let msg = null;
        try { msg = JSON.parse(t.text); } catch { this.stats.dropped++; return; }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg)) { this.stats.dropped++; return; }
        this._session = msg;
        this._rememberControl('session', msg);
        this._sessionCbs.forEach((cb) => cb(msg, seat));
      } else if (p.type === MSG.PAUSE || p.type === MSG.RESUME) {
        // 对齐 eagler net-pause：对端暂停/恢复是本端停帧步进的唯一依据。
        // Round5：此前零校验，伪造/回环 PAUSE 能停对端帧、未来帧毒化暂停快照。
        // 与单帧 INPUT 用同一套「非本端 + 合法席位 + 帧上界」。
        if (p.player === this.player || p.player < 0 ||
            (this.maxPlayers > 0 && p.player >= this.maxPlayers) ||
            p.frame > Math.max(0, this._lastSentFrame) + MAX_FRAME_AHEAD ||
            p.frame > MAX_ABS_FRAME) {
          this.stats.dropped++; return;
        }
        this.paused = p.type === MSG.PAUSE;
        this._rememberControl('pause', { paused: this.paused, frame: p.frame });
        this._pauseCbs.forEach((cb) => cb(this.paused, p.frame, p.player));
      } else if (p.type === MSG.PACING) {
        // 对齐 eagler AdonisPhase：对端 16 帧窗口样本（28B ADP 编码）走 JSON base64。
        // Round5：会话归属校验（帧号字段装的是 payload 长度，故不查帧上界）。
        const t = unpackText(ev.data);
        const seat = t ? t.player : p.player;
        if (!t || p.frame > 4096 || seat === this.player || seat < 0 ||
            (this.maxPlayers > 0 && seat >= this.maxPlayers)) {
          this.stats.dropped++; return;
        }
        let sample = null;
        try { sample = JSON.parse(t.text); } catch { this.stats.dropped++; return; }
        if (!sample || typeof sample !== 'object' || Array.isArray(sample)) { this.stats.dropped++; return; }
        this._pacingCbs.forEach((cb) => cb(sample, seat));
      }
    };
    ch.onclose = () => {
      // 对齐 eagler BrowserPeerTransport fail() 的 peer-disconnected 信号。
      // 换路/主动关闭会先把 this.dc 置空，陈旧 DC 的 onclose 不应误判为对端掉线。
      if (this.dc !== ch) return;
      this.ready = false;
      // 通知对端/relay「我已掉线」，让房间不残留幽灵席位（relay 只在 route==='rtc'
      // 时处理，BRO 自有信令服走通用转发，均无副作用）。
      if (this.signal && typeof this.signal.send === 'function') {
        try { this.signal.send({ type: 'peer-disconnected', room: this.room, from: this.player }); } catch (_) { /* noop */ }
      }
      if (typeof this.onstate === 'function') this.onstate('peer-disconnected');
    };
  }

  onOpen(cb) { this._openCbs.push(cb); return this; }
  onInput(cb) { this._inputCbs.push(cb); return this; }
  onLoadout(cb) { this._loadoutCbs.push(cb); return this; }
  onReady(cb) { this._readyCbs.push(cb); return this; }
  onAck(cb) { this._ackCbs.push(cb); return this; }
  onTiming(cb) { this._timingCbs.push(cb); return this; }
  onPos(cb) { this._posCbs.push(cb); return this; }
  onDigest(cb) { this._digestCbs.push(cb); return this; }
  onGate(cb) { this._gateCbs.push(cb); return this; }
  onSession(cb) { this._sessionCbs.push(cb); return this; }
  onPause(cb) { this._pauseCbs.push(cb); return this; }
  onPacing(cb) { this._pacingCbs.push(cb); return this; }

  // ---- 时序（阶段 3E） --------------------------------------------------
  _addRttSample(ms) {
    if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return;
    this._rttSamples.push(ms);
    if (this._rttSamples.length > 16) this._rttSamples.shift();
    const sorted = this._rttSamples.slice().sort((a, b) => a - b);
    this.rtt = sorted[Math.floor(sorted.length / 2)]; // 中位数抗偶发抖动
  }

  /** 发一次 PING；序号放 keys 字段，回包时凭它取回发送时刻。 */
  ping() {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const seq = (this._pingSeq = (this._pingSeq + 1) & 0xff) || 1; // 0 保留
    const t = nowMs();
    this._pendingPing.set(seq, t);
    if (this.routeMonitor && this.routeMonitor.enabled && this._monitorPending) {
      this._monitorPending.set(seq, t);
      this.routeMonitor.noteSent();
    }
    this.dc.send(packInput(MSG.PING, this.player, t >>> 0, seq));
    return true;
  }

  /**
   * 阶段 3P：开局「加载期选路测量」。在 count 个间隔里密集 PING，
   * 每个 PING 用序号记账：超时未回记丢包，回来的记 RTT。窗口结束后给出
   * { rtt50, rtt95, loss, jitter, samples, path, decision, score, reason, metrics }。
   *
   * 这是「联机开始后卡在加载界面一会做延迟判定」的实质：调用方（门面/网页）
   * 在测量期间不推进游戏，测完再按 decision 选路/开跑。与心跳采样隔离。
   *
   * opts:
   *   count        PING 次数（默认 12）
   *   intervalMs   发送间隔（默认 120ms）
   *   timeoutMs    单个 PING 超时（默认 900ms），超时记丢包
   *   selectorOpts 传给 RouteSelector 的阈值（minSamples/rttP95Threshold/lossThreshold…）
   *   onProgress   (done, total, metrics) => void 每次往返/超时回调（网页进度条）
   * 返回 Promise<report>；测量未开始（DC 未 open）时返回 null。
   */
  async runRouteSurvey(opts = {}) {
    // 动态 import 保持 netcode.mjs 独立可被引擎侧复用时无额外依赖（同为本地 ESM）。
    const { RouteSelector } = await import('./route_selector.mjs');
    const count = Math.max(2, Number(opts.count) || 12);
    const intervalMs = Math.max(20, Number(opts.intervalMs) || 120);
    const timeoutMs = Math.max(100, Number(opts.timeoutMs) || 900);
    if (!this.dc || this.dc.readyState !== 'open') return null;

    // 复用已有 selector（若门面预置），否则新建。
    const selector = opts.selector instanceof RouteSelector
      ? opts.selector : new RouteSelector(opts.selectorOpts || {});
    selector.reset();

    // 若上一次 survey 未收尾，先强制结束避免串扰。
    if (this._survey) this._finishSurvey('superseded');

    const state = {
      selector,
      seqs: new Map(),       // seq -> { timer, sentAt }
      total: count,
      done: 0,
      resolve: null,
      onSample: opts.onProgress,
      timeoutMs,
      finished: false,
      reason: null,
    };
    this._survey = state;

    const report = await new Promise((resolve) => {
      state.resolve = resolve;
      let fired = 0;
      const fire = () => {
        if (state.finished || fired >= count) return;
        const seq = (this._pingSeq = (this._pingSeq + 1) & 0xff) || 1; // 0 保留
        const t = nowMs();
        selector.noteSent();
        state.seqs.set(seq, { sentAt: t });
        this._pendingPing.set(seq, t);
        this.dc.send(packInput(MSG.PING, this.player, t >>> 0, seq));
        // 超时未回 → 记丢包并推进进度
        const timer = setTimeout(() => {
          const e = state.seqs.get(seq);
          if (!e) return;                    // 已收到 PONG，正常回收
          state.seqs.delete(seq);
          this._pendingPing.delete(seq);
          selector.noteLost(seq);
          state.done++;
          if (typeof state.onSample === 'function') {
            try { state.onSample(state.done, state.total, selector.metrics(), null); } catch (_) { /* noop */ }
          }
          maybeFinish();
        }, timeoutMs);
        state.seqs.get(seq).timer = timer;
        fired++;
      };
      const maybeFinish = () => {
        if (state.finished || state.done < count) return;
        this._finishSurvey(null);
      };
      state.onReturn = maybeFinish;

      // 定时发出 count 个 PING
      fire();
      const ticker = setInterval(() => {
        if (state.finished) { clearInterval(ticker); return; }
        fire();
        if (fired >= count) clearInterval(ticker);
      }, intervalMs);
      state.ticker = ticker;
    });

    return report;
  }

  /** 收尾 survey：清定时器、算报告、resolve。内部方法。 */
  _finishSurvey(reason) {
    const s = this._survey;
    if (!s || s.finished) return;
    s.finished = true;
    s.reason = reason;
    if (s.ticker) { clearInterval(s.ticker); s.ticker = null; }
    for (const [, e] of s.seqs) { if (e.timer) clearTimeout(e.timer); }
    s.seqs.clear();

    // 未完成的 PING 视为丢弃（被 supersede / 尚未超时）
    if (reason === 'superseded') {
      const resolve = s.resolve;
      this._survey = null;
      if (resolve) resolve(null);
      return;
    }

    const decision = s.selector.decide();
    const m = s.selector.metrics();
    const path = decision ? decision.path : (this.route.path || 'unknown');
    const report = {
      rtt50: m.p50, rtt95: m.p95, mean: m.mean, jitter: m.jitter,
      loss: m.loss, sent: m.sent, lost: m.lost, samples: m.n,
      path, decision: decision ? decision.path : null,
      score: decision ? decision.score : null,
      reason: decision ? decision.reason : 'insufficient-samples',
      metrics: m,
      selector: s.selector.snapshot(),
      at: Date.now(),
    };
    this.route.rtt = m.p50 != null ? Math.round(m.p50) : this.route.rtt;
    this.route.lastSurvey = report;
    const resolve = s.resolve;
    this._survey = null;
    if (typeof this.onroute === 'function') this.onroute(this.getRouteSnapshot());
    if (resolve) resolve(report);
  }

  /** 供外部在 close() 时安全中止 survey。 */
  cancelRouteSurvey() { this._finishSurvey('superseded'); }

  // ---- 持续质量监控 / 换路交接（阶段 3Q） --------------------------------
  /** 记住最近一次关键控制帧，供换路后重放（新路径上重建对端关键状态）。 */
  _rememberControl(kind, payload) {
    this._lastControlSnapshot[kind] = payload;
    // 交接进行中：额外缓冲带序号的帧，commit 后按序重放。
    // Round10: 重放期间各 send* 会再次走到这里；跳过缓冲，避免把刚重放的帧
    // 重新写进仍在 active 的 handoff（否则每重放一轮缓冲翻倍）。
    if (this.handoff && this.handoff.active && !this._replayingControl) {
      this.handoff.bufferFrame(this._controlFrameSeq++, kind, payload);
    }
  }

  onQuality(cb) { this._qualityCbs.push(cb); return this; }
  onHandoff(cb) { this._handoffCbs.push(cb); return this; }

  /**
   * 启用对局期持续质量监控。心跳 PONG 喂 RTT、超时喂丢包；每 evaluateEveryMs
   * 评估一次，质量持续劣化过保护期 → emit onquality({action:'switch-turn'|...})。
   * 默认不自动换路（调用方决定是否执行），避免测试页/未接好的 UI 被切。
   */
  armRouteMonitor(opts = {}) {
    this.stopRouteMonitor();
    this.routeMonitor = new RouteMonitor({
      windowMs: opts.windowMs, evaluateEveryMs: opts.evaluateEveryMs,
      protectionMs: opts.protectionMs, degradeStreak: opts.degradeStreak,
      rttP95Threshold: opts.rttP95Threshold, lossThreshold: opts.lossThreshold,
      jitterThreshold: opts.jitterThreshold, hysteresis: opts.hysteresis,
      path: this.route.path,
    });
    this.handoff = new RouteHandoff({ role: this.role });
    this._monitorPending = new Map();     // seq -> sentAt（监控心跳超时检测）
    this._monitorTimeoutMs = Math.max(300, Number(opts.pingTimeoutMs) || 1500);
    this._autoSwitch = opts.autoSwitch === true;
    this.routeMonitor.arm(this.route.path);
    const period = this.routeMonitor.evaluateEveryMs;
    this._evalTimer = setInterval(() => this._evaluateQuality(), period);
    return this.routeMonitor.snapshot();
  }

  stopRouteMonitor() {
    if (this._evalTimer) { clearInterval(this._evalTimer); this._evalTimer = null; }
    if (this._monitorSweep) { clearInterval(this._monitorSweep); this._monitorSweep = null; }
    if (this.routeMonitor) this.routeMonitor.disarm();
  }

  /** 评估一次质量；必要时发建议。autoSwitch 时 host 自动发起换路交接。 */
  _evaluateQuality() {
    // 换路交接超时守护（对齐 eagler 7s commit 确认期限）：对端丢 accept/commit
    // 时 phase 会永久停在 switch/accept，卡死后续所有换路提议。超时则复位并上报。
    if (this.handoff && this.handoff.active && this.handoff.tick(nowMs(), 7000)) {
      // Round3 发现5：同文件其余 onstate 调用(:479/:506/:512/:595/:667/:796/:811/:1118)
      // 都有 typeof 守卫，这里漏了 —— 宿主未设 onstate 时超时会抛 TypeError。
      if (typeof this.onstate === 'function') this.onstate('route-handoff-timeout');
      this.emitHandoff(this.handoff.snapshot());
    }
    const m = this.routeMonitor;
    if (!m || !m.enabled) return null;
    // 先扫超时心跳：超过 pingTimeoutMs 未回 PONG → 记一次丢包。
    if (this._monitorPending) {
      const cutoff = nowMs() - this._monitorTimeoutMs;
      for (const [seq, sentAt] of this._monitorPending) {
        if (sentAt < cutoff) {
          this._monitorPending.delete(seq);
          this._pendingPing.delete(seq);
          m.noteLost();
        }
      }
    }
    const ev = m.evaluate();
    if (!ev) return null;
    this.emitQuality(ev);
    if (ev.action === 'switch-turn' || ev.action === 'switch-direct') {
      if (this.handoff && this.handoff.active) return ev; // 已有交接在进行，不并发
      if (this._autoSwitch && this.role === 'host') {
        const targetPath = ev.action === 'switch-turn' ? 'turn' : 'direct';
        this.proposeRouteSwitch(targetPath);
      }
    }
    return ev;
  }

  emitQuality(ev) {
    for (const cb of this._qualityCbs) { try { cb(ev); } catch (_) { /* noop */ } }
  }

  emitHandoff(snap) {
    for (const cb of this._handoffCbs) { try { cb(snap); } catch (_) { /* noop */ } }
  }

  /**
   * host 发起换路交接：提议 targetPath，switchFrame 给两端留出缓冲时间。
   * 发 ROUTE switch 帧；两端缓冲控制帧；client 回 accept → host commit →
   * 到 switchFrame 两端重建路径 + 重放缓冲帧。
   */
  proposeRouteSwitch(targetPath, switchFrame) {
    if (!this.handoff || this.handoff.active) return null;
    // switchFrame 默认给当前 rtt 折算 + 一拍缓冲；测试可显式传。
    const lead = this.rtt == null ? 24 : Math.max(12, Math.ceil(this.rtt / (1000 / 60)) + 12);
    const sf = Number.isFinite(switchFrame) ? (switchFrame | 0) : lead;
    const msg = this.handoff.propose(targetPath, sf);
    if (!msg) return null;
    this._sendRouteControl(msg);
    this.emitHandoff(this.handoff.snapshot());
    return msg;
  }

  /** 处理 ROUTE 文本帧：交给 handoff 状态机，必要时回帧 / 执行换路。 */
  async _onRouteControl(text) {
    if (!this.handoff) return;
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.phase === 'switch') {
      // client 收到提议 → 回 accept。
      const reply = this.handoff.onMessage(msg);
      if (reply) { this._sendRouteControl(reply); this.emitHandoff(this.handoff.snapshot()); }
      return;
    }
    if (msg.phase === 'accept') {
      // host 收到 accept → 先在旧 DC 上发 commit 帧，再自己 commit + 重建。
      const reply = this.handoff.onMessage(msg);
      if (!reply) return;
      this._sendRouteControl(reply);
      const hostResult = this.handoff.commit();
      await this._performSwitch(hostResult);
      this.emitHandoff(this.handoff.snapshot());
      return;
    }
    if (msg.phase === 'commit') {
      // client 收到 commit → 执行换路（onMessage 内部完成 _commit 并返回重放帧）。
      const result = this.handoff.onMessage(msg);
      if (result) await this._performSwitch(result);
      this.emitHandoff(this.handoff.snapshot());
      return;
    }
  }

  _sendRouteControl(obj) { this.sendText(MSG.ROUTE, JSON.stringify(obj)); }

  /** 真正切路径（复用 3P 的重建），随后把交接期缓冲的控制帧按序重放。 */
  async _performSwitch(result) {
    if (!result) return;
    const { targetPath, replay } = result;
    const switched = this.applySurveyRoute(targetPath, { override: true });
    // 换路后 route 状态随之更新，监控切到新路径并重置保护期。
    if (this.routeMonitor) this.routeMonitor.onSwitched(targetPath);
    // DC 可能因重建而变化：等新 DC open 后再重放（短延迟轮询，最多 ~2s）。
    const waitOpen = async () => {
      for (let i = 0; i < 40; i++) {
        if (this.dc && this.dc.readyState === 'open') return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      return false;
    };
    const opened = await waitOpen();
    if (opened && Array.isArray(replay)) this._replayControlFrames(replay);
    this._lastSwitch = { targetPath, switched, replayed: opened ? replay.length : 0, at: Date.now() };
    this.emitHandoff(this.handoff ? this.handoff.snapshot() : null);
    if (this.handoff) this.handoff.finish();
  }

  /** 在新 DC 上按序重放关键控制帧（恢复对端延迟/起跑帧/位置/选择）。 */
  _replayControlFrames(frames) {
    // 重放期间 sendSession/sendTiming 等会再次走到 _rememberControl；置守卫避免
    // 把刚重放的帧重新写进仍在 active 的 handoff 缓冲（否则越重放越多）。
    this._replayingControl = true;
    try {
      for (const f of frames) {
        if (!this.dc || this.dc.readyState !== 'open') break;
        if (f.kind === 'timing') this.sendTiming(f.payload.delay);
        else if (f.kind === 'gate') this.sendGate(f.payload.startFrame);
        else if (f.kind === 'pos') this.sendPos(f.payload.frame, f.payload.x, f.payload.y);
        else if (f.kind === 'loadout') this.sendText(MSG.LOADOUT, f.payload.text);
        else if (f.kind === 'digest' && f.payload) this.sendDigest(f.payload.frame, f.payload.hash, f.payload.objCount);
        // Round10: boss-clear 走 SESSION 可靠通道；换路窗口内旧 DC 丢帧时，
        // 接收侧账本没有它、无从 echo，只能在发送侧缓冲并在新 DC 重发，
        // 否则对端永远收不到强制结算信号，卡在 `while IsValid(b)`。
        else if (f.kind === 'session-out') this.sendSession(f.payload);
        // Round16: PAUSE/RESUME 是对端停帧步进的唯一依据。换路窗口内本地发出的
        // 单个 PAUSE 若被旧 DC 丢掉，对端永远不知道暂停 → 锁步分歧。只重放
        // 发送侧缓冲（pause-out），绝不重放接收侧 echo —— 否则会把发起方
        // 自己反过来错误暂停（Round10 已记载此危害）。
        else if (f.kind === 'pause-out' && f.payload) this.sendPause(f.payload.paused, f.payload.frame);
      }
    } finally {
      this._replayingControl = false;
    }
  }

  getRouteMonitor() {
    return {
      monitor: this.routeMonitor ? this.routeMonitor.snapshot() : null,
      handoff: this.handoff ? this.handoff.snapshot() : null,
      lastSwitch: this._lastSwitch || null,
      autoSwitch: this._autoSwitch === true,
    };
  }

  sendAck(frame) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(packInput(MSG.ACK, this.player, frame, this.player));
    return true;
  }

  /** host 下发统一延迟；bit0 置 1 表示权威值，client 应当采纳。 */
  sendTiming(delayFrames) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    // host 自己也遵守下发值，避免 getTiming() 出现 net/clock 两个不同的 delay。
    this.delayFrames = Math.max(0, delayFrames | 0);
    this.dc.send(packInput(MSG.TIMING, this.player, this.delayFrames, 1));
    return true;
  }

  /**
   * 阶段 3J：host 下发共同起跑墙钟帧号。两端在 wallFrame >= startFrame 前
   * 只喂输入不推进游戏，从同一帧号起跑，摘要/回滚帧号才真正对齐。
   * keys bit0=权威（client 必须采纳）。
   */
  sendGate(startFrame) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(packInput(MSG.GATE, this.player, startFrame, 1));
    return true;
  }

  /**
   * 对齐 eagler SessionGate：会话握手控制帧（Hello/Ready/propose/accept/commit）。
   * 复用 packText 的 7B 头 + JSON payload，可靠有序 DC 上投递。
   */
  sendSession(msg) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(packText(MSG.SESSION, this.player, JSON.stringify(msg)));
    // Round10: boss-clear 是终态信号（对端靠它跳出 `while IsValid(b)`）。
    // 交接窗口内若旧 DC 上这帧丢了，接收侧账本里没有、无法 echo 恢复，
    // 故在发送侧也缓冲一份，commit 后由 _replayControlFrames 在新 DC 重发。
    // 只缓冲 boss-clear 这类终态；握手帧(hello/commit/propose/accept)刻意不缓冲，
    // 否则换路后会把整局握手重复提交，破坏 SessionGate 状态机。
    if (msg && msg.kind === 'boss-clear' && this.handoff && this.handoff.active && !this._replayingControl) {
      this.handoff.bufferFrame(this._controlFrameSeq++, 'session-out', msg);
    }
    return true;
  }

  /** 对齐 eagler net-pause：广播本机暂停/恢复，frame=本地逻辑帧号。 */
  sendPause(paused, frame = 0) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    this.dc.send(packInput(paused ? MSG.PAUSE : MSG.RESUME, this.player, frame, paused ? 1 : 0));
    // Round16: 与 sendSession 的 boss-clear 对称 —— 换路窗口内旧 DC 丢帧时，
    // 接收侧账本没有这帧、无从 echo，只能发送侧缓冲并在新 DC 重发。
    // 只缓冲本机发出的暂停（此处），接收侧 PAUSE 的 _rememberControl 仍只更新
    // 快照而不进 handoff buffer，避免重放时把发起方自己错误暂停。
    if (this.handoff && this.handoff.active && !this._replayingControl) {
      this.handoff.bufferFrame(this._controlFrameSeq++, 'pause-out', { paused: !!paused, frame: frame | 0 });
    }
    return true;
  }

  /**
   * 对齐 eagler AdonisPhase：发一个 16 帧窗口样本（28B ADP 编码 → base64 → JSON）。
   * packText 的 payload 上限 4096，28B base64 远小于此。字段名 s=样本字节的 base64。
   */
  sendPacing(sampleBytes) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    let b64;
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      b64 = Buffer.from(sampleBytes).toString('base64');
    } else {
      let bin = '';
      const bytes = new Uint8Array(sampleBytes.buffer || sampleBytes, sampleBytes.byteOffset || 0, sampleBytes.byteLength);
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      b64 = btoa(bin);
    }
    return this.sendText(MSG.PACING, JSON.stringify({ s: b64 }));
  }

  /** 定时 ping（毫秒）；返回停止函数。心跳只是采样，不影响游戏帧。 */
  startHeartbeat(intervalMs = 1000) {
    this.stopHeartbeat();
    this.ping();
    this._heartbeat = setInterval(() => this.ping(), Math.max(100, intervalMs | 0));
    // 审计#6：独立的墙钟冗余尾重发泵——即使游戏停帧（栅栏/暂停/后台节流），
    // 未确认输入仍按 32ms 补发，避免孤立丢帧让两端都无法推进（对齐 eagler
    // SessionChannel::SendInputs 的 inputResendMs，不依赖帧率）。
    this._resendPump = setInterval(() => {
      if (!this.dc || this.dc.readyState !== 'open') return;
      if (this._outInputs.length) this._sendInputBatch();
      this._maybeRepair();
    }, this._inputResendMs);
    return () => this.stopHeartbeat();
  }
  stopHeartbeat() {
    if (this._heartbeat) { clearInterval(this._heartbeat); this._heartbeat = null; }
    if (this._resendPump) { clearInterval(this._resendPump); this._resendPump = null; }
  }

  /** 3O：一次性的路径采样（async），结果同时缓存在 this.route 供 UI 同步读取。 */
  async getRoute() {
    const pc = this.pc;
    if (!pc || typeof pc.getStats !== 'function') return this.getRouteSnapshot();
    try {
      const stats = await pc.getStats();
      let pair = null;
      if (stats && typeof stats.forEach === 'function') {
        stats.forEach((r) => {
          if (!r || r.type !== 'candidate-pair') return;
          if (!(r.state === 'succeeded' || r.nominated)) return;
          if (!pair || (r.priority || 0) > (pair.priority || 0)) pair = r;
        });
      }
      if (pair) {
        const local = stats.get ? stats.get(pair.localCandidateId) : null;
        const remote = stats.get ? stats.get(pair.remoteCandidateId) : null;
        const a = String((local && local.candidateType) || '');
        const b = String((remote && remote.candidateType) || '');
        const path = (a === 'relay' || b === 'relay') ? 'turn'
          : (a || b ? 'direct' : 'unknown');
        const rtt = pair.currentRoundTripTime != null
          ? Math.round(pair.currentRoundTripTime * 1000) : this.rtt;
        this.route = {
          ...this.route, path, candidateType: a || null, remoteCandidateType: b || null,
          rtt: Number.isFinite(rtt) ? rtt : null, reason: null, at: Date.now(),
        };
      }
    } catch (_) {
      this.route.reason = 'stats-unavailable';
    }
    this._routeCbs.forEach((cb) => cb(this.getRouteSnapshot()));
    return this.getRouteSnapshot();
  }

  getRouteSnapshot() { return { ...this.route, signalDown: this._signalDown }; }

  onRoute(cb) { this._routeCbs.push(cb); return this; }

  /** 周期性刷新路径（eagler 每秒 getStats；这里 5s 足够 HUD 用）。 */
  startRouteProbe(intervalMs = 5000) {
    this.stopRouteProbe();
    void this.getRoute();
    this._routeTimer = setInterval(() => void this.getRoute(), Math.max(500, intervalMs | 0));
    return () => this.stopRouteProbe();
  }

  stopRouteProbe() {
    if (this._routeTimer) { clearInterval(this._routeTimer); this._routeTimer = null; }
  }

  /** 给网页 UI 的时序快照 */
  getTiming() {
    return {
      rtt: this.rtt,
      samples: this._rttSamples.length,
      remoteAck: this.remoteAck,
      // eagler 语义：本端 - 对端的帧时钟优势（i16），仅供墙钟 pacing/诊断；
      // 绝不参与确定性输入延迟计算（那由 D/P SessionGate 决定）。
      frameAdvantage: this.frameAdvantage,
      delayFrames: this.delayFrames,
      suggestedDelay: this.rtt == null ? 2 : Math.max(2, Math.ceil((this.rtt / 2) / (1000 / 60)) + 1),
      route: this.getRouteSnapshot(),
    };
  }

  /**
   * 对齐 eagler docs/architecture/netplay.md:78-115 的 RTT 实测 → D/P 公式。
   * 输入 survey 报告（runRouteSurvey）：rtt95 毫秒、sent/lost、samples。
   *   B = max(1, ceil(floor(worst_p95_us/2) * 60 / 1e6))
   *   full-delay: P=0, D=B；hybrid: P=min(reserve,D-1), D=B-P。
   * 返回 {rttP95Us, totalDelay, D, P, samples, lost, valid}，供 SessionGate commit 采纳。
   * rttP95Us 用整数微秒（与 adapter 的 toNetplayTiming 契约一致）。
   */
  static computeDelayProbe(report, opts = {}) {
    const r = report || {};
    const rtt95Ms = Number.isFinite(r.rtt95) ? r.rtt95
      : Number.isFinite(r.metrics && r.metrics.p95) ? r.metrics.p95
      : Number.isFinite(r.rtt50) ? r.rtt50 : null;
    if (rtt95Ms == null) return null;
    const rttP95Us = Math.max(1, Math.round(rtt95Ms * 1000));
    const B = Math.max(1, Math.ceil(Math.floor(rttP95Us / 2) * 60 / 1_000_000));
    const reserve = Math.min(2, Math.max(0, opts.reserve == null ? 1 : (opts.reserve | 0)));
    const hybrid = opts.hybrid !== false && B >= 2;
    const P = hybrid ? Math.min(reserve, B - 1) : 0;
    const D = Math.max(0, B - P);
    const samples = Number.isFinite(r.samples) ? r.samples
      : (Number.isFinite(r.sent) ? r.sent : 0);
    const lost = Number.isFinite(r.lost) ? r.lost : 0;
    return {
      rttP95Us, totalDelay: B, D, P, samples, lost,
      valid: samples > 0 && (samples - lost) > 0,
    };
  }

  sendText(type, text) {
    if (!this.dc || this.dc.readyState !== 'open') { this.stats.dropped++; return false; }
    this.dc.send(packText(type, this.player, text));
    return true;
  }

  /** 发送本端选择（自机/系统/P1P2 的 JSON），对端 UI 可直接渲染 roster */
  sendLoadout(obj) { return this.sendText(MSG.LOADOUT, JSON.stringify(obj)); }
  sendReady(ready) { return this.sendText(MSG.READY, JSON.stringify({ ready: !!ready })); }

  sendInput(frame, keysByte) {
    if (!this.dc || this.dc.readyState !== 'open') { this.stats.dropped++; return false; }
    // G3：标记本端已进入对局（发输入），静默停滞巡检从此开始生效。
    this._lastInputSentAt = Date.now();
    const f = frame >>> 0;
    // 背压：对端停滞时 DC 缓冲无界增长没有意义（输入会过期）。单帧 INPUT 是
    // 兼容旧链路的快路径，拥塞时跳过；但仍写入 _outInputs 让 ACK+repair 冗余尾
    // 在缓冲消化后补发，避免该帧永久丢失造成对端卡死。
    const congested = this._dcCongested();
    if (!congested) {
      this.dc.send(packInput(MSG.INPUT, this.player, frame, keysByte));
      this.stats.sent++;
    } else {
      this.stats.dropped++;
    }
    if (f > this._lastSentFrame) this._lastSentFrame = f;
    // 记录未确认输入尾，periodic 发 INPUT_BATCH 冗余重传（eagler 风格）。
    this._outInputs.push({ frame: f, keys: keysByte & 0xff });
    // 审计#4：不再 eager 删除 <=remoteAck 的帧——保留到批次构造时按
    // 「对端确认前沿 +1 的连续段」选取（ACK 丢包时可重发，避免退休死锁）。
    // 仅做硬上限裁剪（保留最近 MAX_INPUT_BATCH*2 帧）。
    if (this._outInputs.length > MAX_INPUT_BATCH * 2) {
      this._outInputs.splice(0, this._outInputs.length - MAX_INPUT_BATCH * 2);
    }
    this._sendTick++;
    // 审计#6：墙钟 32ms 定时重发，停帧/低帧率时仍补冗余尾。
    // 拥塞时不再尝试批次（_sendInputBatch 同样受背压拦，调用只会重复计 dropped）。
    const now = Date.now();
    if (!congested && now - this._lastBatchSendMs >= this._inputResendMs) {
      this._sendInputBatch();
    }
    return true;
  }

  /**
   * eagler 风格冗余尾：从【对端确认前沿+1】起的连续本地帧段（上限 32），
   * 不是简单 slice(-32)。对端 ack 之后若我方出现空洞，遇洞即停（对齐
   * NetplayCore.cpp BuildInputPacket :713-730），附确认前沿与帧优势。
   * 审计#6：墙钟节流（32ms）由 sendInput/心跳调用方控制，本方法只管构造。
   */
  _sendInputBatch() {
    if (!this.dc || this.dc.readyState !== 'open' || !this._outInputs.length) return false;
    // 背压：缓冲超过上限时本轮不追加冗余尾（等 drain 后由 32ms 重发泵补发），
    // 否则队头阻塞下只会越堆越多。_outInputs 保留，故不丢帧。
    if (this._dcCongested()) { this.stats.dropped++; return false; }
    const startAck = this.remoteAck >= 0 ? this.remoteAck : -1;
    const sorted = this._outInputs.slice().sort((a, b) => a.frame - b.frame);
    const maxSent = sorted.length ? sorted[sorted.length - 1].frame : -1;
    let first = startAck >= 0 ? startAck + 1 : -1;
    // 对齐 eagler BuildInputPacket :714-715：对端还没确认过（peerAck 无效）时，
    // 从【本端持有的最旧帧】起发（BRO 帧号从 1 起，first=0 会因 0 号空洞永远
    // 遇洞即停）；若持有帧数超过冗余窗口，退化为最近 32 帧。
    if (startAck < 0) {
      first = sorted.length ? sorted[0].frame : 0;
      if (maxSent - first + 1 > MAX_INPUT_BATCH) first = maxSent + 1 - MAX_INPUT_BATCH;
    }
    // 从第 first 帧起按帧号升序遍历 _outInputs，遇空洞即停，最多 32 帧。
    const tail = [];
    let expect = first;
    for (const row of sorted) {
      if (tail.length >= MAX_INPUT_BATCH) break;
      if (row.frame < first) continue;             // 已确认帧跳过，但仍保留在 _outInputs 供 ACK 丢失重发
      if (row.frame > expect) break;               // 空洞：对端还缺更早的帧，先不跳过去发
      tail.push(row);
      expect = row.frame + 1;
    }
    if (!tail.length) return false;
    // 帧优势（eagler senderFrame-peerFrame 语义）：本端下一帧 - 对端已确认前沿。
    // clamp 到 i16，仅喂墙钟 pacing/诊断；不再用「未确认积压」这种无消费者的语义。
    const senderFrame = maxSent + 1;
    const peerFrame = this.remoteAck >= 0 ? this.remoteAck : senderFrame;
    const adv = Math.max(-32768, Math.min(32767, senderFrame - peerFrame));
    // Round29 eagler 对齐：ACK 字段 = 本端确认收到的对端前沿（_peerConfirmed），
    // 不回显 remoteAck（那是相反方向：对端确认本端的帧）。对齐 NetplayCore.cpp:710
    // `packet.ackFrame = confirmedThrough_[peer]`。
    const ack = this._peerConfirmed >= 0 ? this._peerConfirmed : 0;
    this.dc.send(packInputBatch(this.player, ack, adv, tail));
    this.stats.sent++;
    this._lastBatchSendMs = Date.now();
    return true;
  }

  /**
   * repair lane 雏形（对齐 eagler SessionChannel.cpp:125-216 / :199-210）：
   * 当「仍有未确认输入尾」或「对端在重发（peerNeedsAck）」且距上次 repair >=250ms，
   * 主动发一个带有 ACK 的 repair 批次。当前 BRO 整条 DC 已是 reliable+ordered，
   * 这里复用同一条 DC（不做物理 lane 分离，避免队头阻塞加重），目的只是给停滞的
   * 未确认尾一次有界可靠副本，并让纯 ACK 丢包能被对端感知。
   * 注意：repair 不以帧计数触发，完全按墙钟（停帧/后台节流时也跑）。
   */
  _maybeRepair() {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const now = Date.now();
    const frontier = this.remoteAck;
    // 前沿推进 = 链路有进展：重置 repair 计时锚点，避免把「ACK 刚推进但还没到
    // 250ms」误判成停滞而多发一次冗余副本（对齐 eagler
    // SessionChannel::lastRepairFrontier_ 的前沿变化重置语义）。
    if (frontier > this._repairFrontier) {
      this._repairFrontier = frontier;
      this._lastRepairMs = now;
      return false;
    }
    // 反时钟保护：系统时钟回拨/沙箱时间跳变时不允许负间隔绕过节奏节流。
    const elapsed = now >= this._lastRepairMs ? now - this._lastRepairMs : 0;
    if (elapsed < this._repairIntervalMs) return false;
    const hasUnackedTail = this._outInputs.length > 0 && this._lastSentFrame > frontier;
    const frontierStalled = frontier === this._repairFrontier;
    if (!hasUnackedTail && !(this._peerNeedsAck && frontierStalled)) return false;
    // 发一个带 ACK 的 repair 批次（复用冗余尾构造；_sendInputBatch 内部会设 _lastBatchSendMs）。
    const sent = this._sendInputBatch();
    if (!sent && this._peerNeedsAck) {
      // 没有输入尾也要回纯 ACK：Round29 用 _peerConfirmed（本端确认的对端前沿），
      // 而非 frontier=remoteAck（相反方向）。对齐 eagler 单向 ACK 语义。
      const peerConfirmed = this._peerConfirmed >= 0 ? this._peerConfirmed : 0;
      this.dc.send(packInput(MSG.ACK, this.player, peerConfirmed, 0));
      this.stats.sent++;
    }
    this._lastRepairMs = now;
    this._repairFrontier = frontier;
    this._peerNeedsAck = false;
    this.stats.repairs++;
    return true;
  }

  /** 阶段 3G：每帧把本端 player 世界坐标发给对端，供其实体位置同步。 */
  sendPos(frame, x, y) {
    if (!this.dc || this.dc.readyState !== 'open' || this._dcCongested()) return false;
    this.dc.send(packPos(this.player, frame, x, y));
    return true;
  }

  /** 阶段 3I：每帧把本端状态摘要发给对端，供分叉检测/回滚基线比对。 */
  sendDigest(frame, hash, objCount) {
    if (!this.dc || this.dc.readyState !== 'open' || this._dcCongested()) return false;
    this.dc.send(packDigest(this.player, frame, hash, objCount));
    return true;
  }

  sendSeed(seed) {
    if (!this.dc || this.dc.readyState !== 'open') return false;
    const buf = new ArrayBuffer(10);
    const v = new DataView(buf);
    v.setUint8(0, MSG.SEED); v.setUint8(1, this.player);
    v.setUint32(6, seed >>> 0, true);
    this.dc.send(buf);
    return true;
  }

  /**
   * 会话级重置（rematch 复用同一条 DC 时调用，对齐 eagler SessionChannel::Reset）。
   *
   * BRO_net_reset 把对局帧号重置回 1，但 rematch 不重建 RTCPeerConnection/DC
   * （startRematch 特意复用链路，避免重新协商），因此 NetPeer 内所有「帧号水位」
   * 状态必须显式清零，否则上一局的大帧号会永久污染新局：
   *   - remoteAck 残留 → _sendInputBatch 的 first=remoteAck+1 跳过新局所有帧；
   *   - _lastSentFrame 残留 → 对端新局的小帧号 ACK 被当成「越界」钳制掉；
   *   - _outInputs 残留 → 混入上一局的 keys 进冗余尾；
   *   - repair 锚点残留 → 新局首帧被误判成「停滞」多发冗余副本。
   * 不碰链路本身（dc/pc/route/signal/回调），故对端无需重新协商。
   */
  resetSession() {
    this.remoteAck = -1;
    this._peerConfirmed = -1;
    this._lastSentFrame = -1;
    this._outInputs.length = 0;
    this.frameAdvantage = 0;
    this._lastBatchSendMs = 0;
    this._sendTick = 0;
    this._repairFrontier = -1;
    this._lastRepairMs = 0;
    this._peerNeedsAck = false;
    this._repairIntervalMs = 250;
    this._inputResendMs = 32;
    if (this.stats) {
      this.stats.sent = 0;
      this.stats.recv = 0;
      this.stats.dropped = 0;
      this.stats.lastFrame = -1;
      this.stats.repairs = 0;
    }
    this.lastPos = null;
    this.lastGate = null;
    this.remoteSeed = null;
    this._session = null;
    this.paused = false;
    // G2/G3：重开一局时清恢复状态，避免上一局的重启计数/收包水位污染新局。
    this._stopRecoveryMonitor();
    this._lastReceivedAt = Date.now();
    this._lastInputSentAt = 0;
    this._restartAttempts = 0;
    this._stallObservedAt = 0;
    this._stallAttemptAt = 0;
    this._clearRestartWatchdog();
    // 终态与 G1 标志：重开一局必须清，否则上一局判负的 peer 会永远拒绝发包/重连。
    this.failed = false;
    this._rtcReplaceCapable = false;
    this._rtcReplacing = false;
    this._rtcReplaceRequested = false;
    this._clearRtcReplaceTimer();
  }

  /**
   * DataChannel 背压检查（eagler BufferLimit 对齐）。仅用于高频输入/位置/摘要帧；
   * 控制帧（SESSION/GATE/ACK/TIMING/PAUSE）不走这里，避免关键帧被饿死。
   */
  _dcCongested() {
    if (!this.dc || this.dc.readyState !== 'open') return true;
    const buffered = Number(this.dc.bufferedAmount);
    return Number.isFinite(buffered) && buffered > DC_BUFFER_LIMIT;
  }

  close() {
    this.cancelRouteSurvey();
    this.stopRouteMonitor();
    this.stopHeartbeat();
    this.stopRouteProbe();
    if (this._connectTimer) { clearInterval(this._connectTimer); this._connectTimer = null; }
    if (this.dc && typeof this.dc.close === 'function') this.dc.close();
    this.dc = null;
    if (this.pc) this.pc.close();
    this.ready = false;
    this._stopRecoveryMonitor();
    // R33-3：G1 的 17s rtc-replace watchdog 不在 _stopRecoveryMonitor 管辖内，
    // 退出房间时若不清，会在链路关闭后触发 _failPeer('rtc-replace-timeout')，
    // 对新会话误报 peer-failed 并向 relay 发 peer-disconnected。close 必须一并清除。
    this._clearRtcReplaceTimer();
  }
}
