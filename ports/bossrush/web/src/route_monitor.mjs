/**
 * BRO 对局期持续质量监控（阶段 3Q，对齐 eagler-touhou netplay-routing.md）
 *
 * 3P 做的是「开局一次性选路 + 开闸后锁定」。本模块补上真正的"持续"：
 * 对局中周期性把心跳 PONG 的 RTT / 超时丢包喂进来，滚动评分；质量持续劣化
 * 且过了保护期，就建议换路（direct↔turn）。避免偶发抖动误切：
 *   - 滑动时间窗（默认 8s）内的样本算 p50/p95/loss/jitter/score；
 *   - 保护期（默认 60s）：换路/开局后这段时间内不触发，避免刚连上就切；
 *   - 连续劣化计数（默认连续 3 个评估周期都差）才建议切换；
 *   - 迟滞（score 阈值 1±hysteresis）复用 3P 的思路。
 *
 * 输出是"建议"，真正的 switch→accept→commit 交接在 NetPeer/门面做。
 * 纯逻辑、零依赖，Node 单测与浏览器同源。
 */
import { RouteSelector } from './route_selector.mjs';

export class RouteMonitor {
  constructor(opts = {}) {
    this.windowMs = Math.max(1000, Number(opts.windowMs) || 8000);
    this.evaluateEveryMs = Math.max(200, Number(opts.evaluateEveryMs) || 2000);
    this.protectionMs = Math.max(0, Number(opts.protectionMs) != null ? Number(opts.protectionMs) : 60000);
    this.degradeStreakNeed = Math.max(1, Number(opts.degradeStreak) || 3);
    this.hysteresis = Number.isFinite(opts.hysteresis) ? opts.hysteresis : 0.35;
    this.rttP95Threshold = Number.isFinite(opts.rttP95Threshold) ? opts.rttP95Threshold : 120;
    this.lossThreshold = Number.isFinite(opts.lossThreshold) ? opts.lossThreshold : 0.15;
    this.jitterThreshold = Number.isFinite(opts.jitterThreshold) ? opts.jitterThreshold : 40;
    this.minSamples = Math.max(2, Number(opts.minSamples) || 6);
    this.path = opts.path === 'turn' ? 'turn' : 'direct';  // 当前路径（外部可更新）
    this.enabled = false;
    this.reset();
  }

  reset(path) {
    if (path) this.path = path === 'turn' ? 'turn' : 'direct';
    this.samples = [];        // { rtt, at }
    // 窗口化丢包计数：每次发/丢都打时间戳，evaluate/snapshot 只取窗口内的。
    // 旧实现用累计 sent/lost 灌入每周期的全新 RouteSelector，导致历史丢包
    // 长期污染当前窗口评分，turn 下回切直连被永久推迟（状态泄漏）。
    this.sentEvents = [];     // [at, ...]
    this.lostEvents = [];     // [at, ...]
    // sent/lost 保留为累计总量（HUD/诊断用），评分只用窗口内的事件。
    this.sent = 0;
    this.lost = 0;
    this.enabled = false;
    this.startedAt = null;    // 监控启用 / 上次换路时刻（保护期起点）
    this.lastEvalAt = null;
    this.degradeStreak = 0;   // 连续劣化评估次数
    this.recoverStreak = 0;   // 连续优良评估次数（切回直连用）
    this.suggestion = null;   // 最近一次建议
    this.evaluations = 0;
    this.history = [];        // 评估历史（给 HUD 曲线），有界
  }

  /** 启用监控（可在开跑时调用）。重置保护期起点。 */
  arm(path, now) {
    this.enabled = true;
    this.startedAt = now == null ? Date.now() : now;
    if (path) this.path = path === 'turn' ? 'turn' : 'direct';
    this.degradeStreak = 0;
    this.recoverStreak = 0;
    return this.snapshot();
  }

  disarm() { this.enabled = false; return this.snapshot(); }

  /** 一次成功往返。 */
  noteRtt(rtt, now) {
    const ms = Number(rtt);
    if (!Number.isFinite(ms) || ms < 0) return false;
    const at = now == null ? Date.now() : now;
    this.samples.push({ rtt: ms, at });
    return true;
  }

  /** 记一次发出 / 一次超时丢包（带时间戳，供窗口化评分）。 */
  noteSent(now) {
    const at = now == null ? Date.now() : now;
    this.sent++;
    this.sentEvents.push(at);
  }
  noteLost(now) {
    const at = now == null ? Date.now() : now;
    this.lost++;
    this.lostEvents.push(at);
  }

  /** 淘汰时间窗外的样本，返回窗口内快照。 */
  _window(now) {
    const cutoff = now - this.windowMs;
    while (this.samples.length && this.samples[0].at < cutoff) this.samples.shift();
    return this.samples;
  }

  /** 淘汰窗口外的发/丢事件，返回 {sent, lost} 窗口内计数。 */
  _lossWindow(now) {
    const cutoff = now - this.windowMs;
    while (this.sentEvents.length && this.sentEvents[0] < cutoff) this.sentEvents.shift();
    while (this.lostEvents.length && this.lostEvents[0] < cutoff) this.lostEvents.shift();
    return { sent: this.sentEvents.length, lost: this.lostEvents.length };
  }

  /**
   * 到评估周期则算一次分并更新建议。返回本次评估对象，或 null（未到期/样本不足/未启用）。
   * now 由调用方注入，便于单测精确控制保护期与周期。
   */
  evaluate(now) {
    if (!this.enabled) return null;
    const t = now == null ? Date.now() : now;
    if (this.lastEvalAt != null && t - this.lastEvalAt < this.evaluateEveryMs) return null;
    this.lastEvalAt = t;

    const samples = this._window(t);
    const sel = new RouteSelector({
      minSamples: this.minSamples,
      rttP95Threshold: this.rttP95Threshold,
      lossThreshold: this.lossThreshold,
      jitterThreshold: this.jitterThreshold,
      hysteresis: this.hysteresis,
    });
    // 用窗口样本重建评分（RouteSelector 是单次窗口语义，这里每周期重算）。
    for (const s of samples) { sel.noteSent(); sel.addSample(s.rtt, null, s.at); }
    // 只用当前时间窗内的发/丢计数（对齐 eagler 6s 滑窗），历史丢包不再污染评分。
    const loss = this._lossWindow(t);
    const missingSent = Math.max(0, loss.sent - sel.sent);
    for (let i = 0; i < missingSent; i++) sel.noteSent();
    for (let i = 0; i < loss.lost; i++) sel.noteLost();

    const metrics = sel.metrics();
    const score = sel.score();
    const inProtection = this.startedAt != null && (t - this.startedAt) < this.protectionMs;
    const enough = score != null;
    const poor = enough && score > 1 + this.hysteresis;
    const good = enough && score < 1 - this.hysteresis;

    const prevSuggestion = this.suggestion;
    let action = 'hold';
    let reason = enough ? (poor ? 'quality-poor' : good ? 'quality-good' : 'band') : 'insufficient-samples';

    if (poor) { this.degradeStreak++; this.recoverStreak = 0; }
    else if (good) { this.recoverStreak++; this.degradeStreak = 0; }
    else { this.degradeStreak = 0; this.recoverStreak = 0; }

    if (!inProtection && this.path === 'direct' && this.degradeStreak >= this.degradeStreakNeed) {
      action = 'switch-turn';
      reason = 'degraded-streak';
    } else if (!inProtection && this.path === 'turn' && this.recoverStreak >= this.degradeStreakNeed) {
      // 切回直连要求连续优良更久（默认同 streak，可用更大 degradeStreak 收紧），带迟滞已防抖。
      action = 'switch-direct';
      reason = 'recovered-streak';
    } else if (inProtection && (poor || good)) {
      reason = 'protection';
    }

    const ev = {
      at: t, path: this.path, score, metrics, inProtection,
      degradeStreak: this.degradeStreak, recoverStreak: this.recoverStreak,
      action, reason,
      changed: action !== prevSuggestion,
    };
    if (action !== 'hold') this.suggestion = action;
    else if (!poor && !good) this.suggestion = null;
    this.evaluations++;
    this.history.push({ at: t, score, p95: metrics.p95, loss: metrics.loss, path: this.path, action });
    if (this.history.length > 40) this.history.shift();
    return ev;
  }

  /** 换路完成后调用：切路径、清窗口、重置保护期与计数。 */
  onSwitched(path, now) {
    this.path = path === 'turn' ? 'turn' : 'direct';
    this.samples.length = 0;
    this.sentEvents.length = 0;
    this.lostEvents.length = 0;
    this.sent = 0;
    this.lost = 0;
    this.startedAt = now == null ? Date.now() : now;
    this.lastEvalAt = null;
    this.degradeStreak = 0;
    this.recoverStreak = 0;
    this.suggestion = null;
  }

  snapshot(now) {
    const t = now == null ? Date.now() : now;
    const samples = this._window(t);
    const sel = new RouteSelector({ minSamples: this.minSamples });
    for (const s of samples) { sel.noteSent(); sel.addSample(s.rtt, null, s.at); }
    const loss = this._lossWindow(t);
    const missingSent = Math.max(0, loss.sent - sel.sent);
    for (let i = 0; i < missingSent; i++) sel.noteSent();
    for (let i = 0; i < loss.lost; i++) sel.noteLost();
    return {
      enabled: this.enabled,
      path: this.path,
      windowMs: this.windowMs,
      protectionMs: this.protectionMs,
      protectionLeftMs: this.startedAt != null
        ? Math.max(0, this.protectionMs - (t - this.startedAt)) : 0,
      inProtection: this.startedAt != null && (t - this.startedAt) < this.protectionMs,
      windowSamples: samples.length,
      sent: this.sent,
      lost: this.lost,
      metrics: sel.metrics(),
      score: sel.score(),
      degradeStreak: this.degradeStreak,
      recoverStreak: this.recoverStreak,
      suggestion: this.suggestion,
      evaluations: this.evaluations,
      history: this.history.slice(),
    };
  }
}

export default RouteMonitor;
