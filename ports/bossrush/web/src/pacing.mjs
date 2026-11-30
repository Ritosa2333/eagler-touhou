/*
 * pacing.mjs — 运行期墙钟自适应（对齐 eagler AdonisTiming.hpp）
 *
 * 这是 eagler `common/include/eagler/netplay/AdonisTiming.hpp` 的逐语义 JS port。
 * 作用：在联机进行中，根据两端「逻辑帧到期时刻 vs 对端输入到达时刻」的 16 帧
 * 窗口统计，算出一个应从「累计墙钟时间」里扣除的毫秒数（TakeDelayMs）。
 * 关键约束（来自原注释 :130-133）：
 *   - 只从累计 WALL 时间扣，不改固定 1/60 仿真步长；
 *   - 不要再叠加旧的按比例 pacer；
 *   - 8ms 单次上限是有界策略，与启动期 D（input delay）解耦。
 *
 * 「到达/到期」时钟是网络状态，绝不是世界存档状态：重传帧与回滚重放都不得
 * 覆盖任一时间戳（ObserveArrival/ObserveDue 的 first-write-wins 语义）。
 */

export const MAX_PLAYERS = 3;
export const INVALID_FRAME = 0xffffffff;
const HISTORY = 256;
const WINDOWS = 8;
const MAX_SHIFT_US = 8000;
const CAP_PER_FRAME_US = 250000;
const DEADBAND_US = 4000;

/** 对齐 eagler AdonisMode（Rollback=0 不参与 ABI 混淆） */
export const AdonisMode = { Rollback: 0, Delay: 1, Hybrid: 2 };

/** mode 合法（Rollback/Delay/Hybrid） */
export function validAdonisMode(mode) {
  return (mode >>> 0) <= AdonisMode.Hybrid;
}

/**
 * ABI 盐：Apply AFTER the adapter's existing delay/gameplay ABI（原 :15-20）。
 * Rollback 模式返回 base；否则 base XOR 一个含 mode/delay 的标签，防止基线端
 * 与新策略端静默混跑（即使两端 D 相同）。
 */
export function adonisGameplayAbi(base, mode, delay) {
  base = base >>> 0;
  if (mode === AdonisMode.Rollback) return base;
  return (base ^ (0x41440000 | ((mode & 0xff) << 8) | ((delay & 0xff) << 4))) >>> 0;
}

/**
 * 启动期 RTT→建议 delay（原 :22-36）：只取有限正数，排序取 p95，偶数样本
 * 与下一个取均值；clamp(ceil(tail*60/2000), 1, 9)。仅建议，不运行时改 delay。
 */
export function recommendAdonisDelay(rttMs) {
  const samples = (Array.isArray(rttMs) ? rttMs : [])
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (!samples.length) return 1;
  const at = Math.floor((samples.length - 1) * 95 / 100);
  let tail = samples[at];
  if (samples.length % 2 === 0 && at + 1 < samples.length) {
    tail = (tail + samples[at + 1]) / 2;
  }
  return Math.max(1, Math.min(9, Math.ceil(tail * 60 / 2000)));
}

/** 判断一个 16 帧窗口样本是否合法（原 :44-50） */
export function validAdonisPhaseSample(s) {
  if (!s || !Number.isFinite(s.sessionId) || s.sessionId === 0) return false;
  if (!Number.isFinite(s.frame) || s.frame === INVALID_FRAME || s.frame % 16 !== 0) return false;
  if (s.senderPlayer >= MAX_PLAYERS || s.targetPlayer >= MAX_PLAYERS) return false;
  if (s.senderPlayer === s.targetPlayer) return false;
  if ((s.waitCount | 0) + (s.leadCount | 0) !== 16) return false;
  if (s.waitUs > (s.waitCount | 0) * CAP_PER_FRAME_US) return false;
  if (s.leadUs > (s.leadCount | 0) * CAP_PER_FRAME_US) return false;
  return true;
}

/**
 * 编码样本为 28 字节（原 :51-61）：
 *   [0..3] 'A''D''P' 1 / [4..11] u64 sessionId / [12..15] u32 frame /
 *   [16] sender / [17] target / [18] waitCount / [19] leadCount /
 *   [20..23] u32 waitUs / [24..27] u32 leadUs（全小端）
 */
export function encodeAdonisPhaseSample(s) {
  if (!validAdonisPhaseSample(s)) return null;
  const b = new Uint8Array(28);
  b[0] = 0x41; b[1] = 0x44; b[2] = 0x50; b[3] = 1;
  const put = (at, n, count) => {
    let v = n >>> 0;
    for (let i = 0; i < count; i++) { b[at + i] = v & 0xff; v = Math.floor(v / 256); }
  };
  // sessionId 是 u64：JS 用两个 u32 分解，避免位运算 32 位截断。
  const sid = s.sessionId;
  put(4, sid % 4294967296, 4);
  put(8, Math.floor(sid / 4294967296), 4);
  put(12, s.frame, 4);
  b[16] = s.senderPlayer | 0; b[17] = s.targetPlayer | 0;
  b[18] = s.waitCount | 0; b[19] = s.leadCount | 0;
  put(20, s.waitUs, 4); put(24, s.leadUs, 4);
  return b;
}

/** 解码 28 字节样本（原 :62-73）；非法返回 null */
export function decodeAdonisPhaseSample(bytes) {
  if (!bytes || bytes.byteLength !== 28) return null;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0x41 || b[1] !== 0x44 || b[2] !== 0x50 || b[3] !== 1) return null;
  const get = (at, count) => {
    let x = 0;
    for (let i = 0; i < count; i++) x += b[at + i] * Math.pow(256, i);
    return x;
  };
  const s = {
    sessionId: get(4, 4) + get(8, 4) * 4294967296,
    frame: get(12, 4),
    senderPlayer: b[16], targetPlayer: b[17],
    waitCount: b[18], leadCount: b[19],
    waitUs: get(20, 4), leadUs: get(24, 4),
  };
  return validAdonisPhaseSample(s) ? s : null;
}

const newStamp = () => ({ frame: INVALID_FRAME, us: 0 });

/**
 * 运行期相位统计器（原 AdonisPhase class :79-170）。
 * 用法：每帧 ObserveDue(frame, nowUs)，收到对端该帧输入时 ObserveArrival(peer,frame,nowUs)，
 * 每帧 PollLocalSample()（若有样本经网络发给对端）+ ReceiveSample(远端样本)，
 * 外层调度器每帧 TakeDelayMs() 从累计墙钟扣（一次性消费）。
 */
export class AdonisPhase {
  constructor() { this.reset(0, 0, 0, 0); }

  reset(id, local, count, predictionFrames = 0) {
    // *this = AdonisPhase{}（原 :82）：无论校验是否通过都先清空。
    this.id_ = 0; this.local_ = 0; this.count_ = 0;
    this.predictionAllowanceUs_ = 0;
    this.lastDue_ = INVALID_FRAME; this.lastAdjustment_ = INVALID_FRAME;
    this.pendingUs_ = 0; this.adjustments_ = 0; this.totalDelayUs_ = 0;
    this.due_ = Array.from({ length: HISTORY }, newStamp);
    this.arrivals_ = Array.from({ length: MAX_PLAYERS }, () => Array.from({ length: HISTORY }, newStamp));
    this.nextWindow_ = new Array(MAX_PLAYERS).fill(16);
    this.localSamples_ = Array.from({ length: MAX_PLAYERS }, () => new Array(WINDOWS).fill(null));
    this.remoteSamples_ = Array.from({ length: MAX_PLAYERS }, () => new Array(WINDOWS).fill(null));
    if (!id || count < 2 || count > MAX_PLAYERS || local >= count || predictionFrames > 2) return false;
    this.id_ = id >>> 0; this.local_ = local | 0; this.count_ = count | 0;
    this.predictionAllowanceUs_ = Math.floor((predictionFrames * 1000000 + 59) / 60);
    return true;
  }

  observeArrival(peer, frame, nowUs) {
    if (!this.id_ || peer >= this.count_ || peer === this.local_ || frame === INVALID_FRAME) return;
    const next = this.lastDue_ === INVALID_FRAME ? 0 : this.lastDue_ + 1;
    if (frame + HISTORY <= next || frame >= next + HISTORY) return;
    const a = this.arrivals_[peer][frame % HISTORY];
    if (a.frame !== frame) { a.frame = frame; a.us = nowUs; }
  }

  observeDue(frame, nowUs) {
    if (!this.id_ || frame === INVALID_FRAME || (this.lastDue_ !== INVALID_FRAME && frame <= this.lastDue_)) return;
    this.due_[frame % HISTORY] = { frame, us: nowUs };
    this.lastDue_ = frame;
  }

  pollLocalSample() {
    if (this.lastDue_ === INVALID_FRAME) return null;
    for (let peer = 0; peer < this.count_; peer++) {
      if (peer === this.local_) continue;
      let end = this.nextWindow_[peer];
      if (end + HISTORY <= this.lastDue_ + 1) end = Math.floor((this.lastDue_ + 1) / 16) * 16;
      if (end > this.lastDue_ + 1) continue;
      const s = {
        sessionId: this.id_, frame: end >>> 0,
        senderPlayer: this.local_, targetPlayer: peer,
        waitCount: 0, leadCount: 0, waitUs: 0, leadUs: 0,
      };
      let complete = true;
      for (let f = end - 16; f < end; f++) {
        const d = this.due_[f % HISTORY];
        const a = this.arrivals_[peer][f % HISTORY];
        if (d.frame !== f || a.frame !== f) { complete = false; break; }
        if (a.us > d.us) {
          s.waitCount++; s.waitUs += Math.min(a.us - d.us, CAP_PER_FRAME_US);
        } else {
          s.leadCount++; s.leadUs += Math.min(d.us - a.us, CAP_PER_FRAME_US);
        }
      }
      if (!complete) continue;
      end += 16; this.nextWindow_[peer] = end;
      const wi = Math.floor(s.frame / 16) % WINDOWS;
      this.localSamples_[peer][wi] = s;
      this.tryAdjust(s, this.remoteSamples_[peer][wi]);
      return s;
    }
    return null;
  }

  receiveSample(s) {
    if (!validAdonisPhaseSample(s) || s.sessionId !== this.id_ ||
        s.senderPlayer >= this.count_ || s.senderPlayer === this.local_ ||
        s.targetPlayer !== this.local_) return false;
    const now = this.lastDue_ === INVALID_FRAME ? 0 : this.lastDue_ + 1;
    if (s.frame + 32 < now || s.frame > now + 32) return true;
    const wi = Math.floor(s.frame / 16) % WINDOWS;
    const remote = this.remoteSamples_[s.senderPlayer][wi];
    if (remote && remote.frame === s.frame) return true;
    this.remoteSamples_[s.senderPlayer][wi] = s;
    this.tryAdjust(this.localSamples_[s.senderPlayer][wi], s);
    return true;
  }

  takeDelayMs() {
    const n = this.pendingUs_;
    this.pendingUs_ = 0;
    return n / 1000.0;
  }

  adjustments() { return this.adjustments_; }
  totalDelayUs() { return this.totalDelayUs_; }
  predictionAllowanceUs() { return this.predictionAllowanceUs_; }

  tryAdjust(local, remote) {
    if (this.lastDue_ === INVALID_FRAME || !local || local.sessionId !== this.id_ || !local.frame) return;
    const now = this.lastDue_ + 1;
    if (now < 60 || local.frame > now || now - local.frame > 32 ||
        (this.lastAdjustment_ !== INVALID_FRAME && now - this.lastAdjustment_ < 60)) return;
    let shift = 0;
    if (local.waitCount) {
      const wait = Math.floor(local.waitUs / local.waitCount);
      if (wait > this.predictionAllowanceUs_) shift = wait - this.predictionAllowanceUs_;
    } else if (remote && remote.sessionId === this.id_ && remote.frame === local.frame &&
               !remote.waitCount && local.leadCount && remote.leadCount) {
      const here = Math.floor(local.leadUs / local.leadCount);
      const there = Math.floor(remote.leadUs / remote.leadCount);
      if (there > here && there - here > DEADBAND_US) shift = Math.floor((there - here) / 2);
    }
    shift = Math.min(shift, MAX_SHIFT_US);
    if (!shift) return;
    this.pendingUs_ = Math.max(this.pendingUs_, shift);
    this.lastAdjustment_ = now;
    this.adjustments_++;
    this.totalDelayUs_ += shift;
  }
}
