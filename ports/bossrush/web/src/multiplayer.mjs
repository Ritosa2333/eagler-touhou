/**
 * BRO 联机高层接口（阶段 3D）——给网页 UI 用的「输出 / 输入」门面。
 *
 * 分层：
 *   netcode.mjs      纯传输（WebRTC DataChannel + 7B 输入帧 + LOADOUT/READY 文本帧）
 *   multiplayer.lua  纯 Lua 状态（自机/系统/P1P2/种子/输入的真值源）
 *   ↓ 本文件把两者接起来，并给 DOM UI 一组稳定 API：
 *
 * 读（WASM → 网页）：
 *   getCatalog()   可选自机/系统、解锁状态、按键名
 *   getState()     seed/stage/localSlot/双端选择/每端输入字节
 *   on(event, cb)  open / roster / input / ready / error / state
 *
 * 写（网页 → WASM → 对端）：
 *   setSlot(p) / setCharacter(id) / setSystems([1,2]) / setSeed(n)
 *   setLoadout({...}) / startMatch(stage, seed)
 *   tick(frame)    每逻辑帧：采集本地按键 → 发包 → 远端输入写回 Lua 缓冲
 *   setActiveInput(p|null)  调试/观战：让全局 KeyState 吃指定玩家的输入
 *
 * 用法（浏览器）：
 *   const multi = new BROMultiplayer({ ccall, input, room, player, signal });
 *   const catalog = multi.getCatalog();          // 渲染自机/系统选择 UI
 *   multi.setCharacter('reimu_player');
 *   multi.setSystems([1, 10]);
 *   await multi.connect();                       // 交换 LOADOUT + seed
 *   multi.startMatch('TH06@BossRush', 12345);
 *   // 主循环里：multi.tick(frame);
 */

import { NetPeer, MSG, KEY_BIT, keyStateToByte, byteToKeyState } from './netcode.mjs';
import { NetMesh } from './netmesh.mjs';
import { InputBuffer, InputClock, makeAdaptivePredict } from './input_buffer.mjs';
import { ReplayArchive } from './replay_archive.mjs';
import { RollbackJournal } from './rollback.mjs';
import { OutputQueue } from './output_queue.mjs';
import { AdonisPhase, encodeAdonisPhaseSample, decodeAdonisPhaseSample } from './pacing.mjs';

const KEY_NAMES = Object.keys(KEY_BIT);

// 与 multiplayer.lua 的 DIGEST_KEEP（multiplayer.lua:1125）保持一致的摘要保留窗口。
// Lua 对端摘要表按此值环形裁剪；JS 镜像也必须同界，否则整局线性增长。
const DIGEST_KEEP = 320;

/** 把 JS 值安全写成 Lua 字面量（只支持简单类型，避免把任意 JSON 拼进源码） */
function luaValue(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') {
    return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      .replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"';
  }
  if (Array.isArray(v)) return '{' + v.map(luaValue).join(',') + '}';
  return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/**
 * 浏览器信令门面：WebSocket 握手 + join + 把 SDP/ICE 转给 NetPeer。
 * 单独导出，方便网页 UI 自己管连接/重连。
 */
export function createWebSocketSignal({
  url, urls, room, player, onMessage,
  connectTimeoutMs = 2000, retryDelayMs = 1000,
}) {
  const source = (Array.isArray(urls) && urls.length) ? urls : [url];
  const candidates = source.filter(Boolean);
  if (!candidates.length) throw new Error('createWebSocketSignal: url or urls required');
  const msgListeners = [], closeListeners = [], openListeners = [];
  let ws = null, idx = 0, timer = null, retryTimer = null;
  let manualClose = false, chosen = null;

  function scheduleRetry() {
    // 还有未尝试的候选时，由 connectOne 顺序继续；只有全试完才整轮重试。
    if (manualClose || retryTimer || idx < candidates.length) return;
    // 已成功过的入口优先复用（eagler：同一页面生命周期内锁定入口）。
    if (chosen) candidates.unshift(candidates.splice(candidates.indexOf(chosen), 1)[0]);
    idx = 0;
    retryTimer = setTimeout(() => { retryTimer = null; connectOne(); }, retryDelayMs);
  }

  function connectOne() {
    if (idx >= candidates.length) { scheduleRetry(); return; }
    const u = candidates[idx++];
    chosen = u;
    let settled = false;
    try { ws = new WebSocket(u); } catch (_) { connectOne(); return; }
    const current = ws;
    timer = setTimeout(() => {
      if (settled || current.readyState === 1) return;
      settled = true;
      try { current.close(); } catch (_) { /* noop */ }
      connectOne();                       // 2s 预算：无响应入口直接跳过
    }, Math.max(200, connectTimeoutMs | 0));

    current.addEventListener('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(retryTimer); retryTimer = null;  // 旧入口关闭排的重连要取消
      idx = candidates.length;                      // 成功后锁定该入口，后续断线重连复用它
      signal.send({ kind: 'join', room, player });
      openListeners.forEach((cb) => cb({ url: u }));
    });
    current.addEventListener('message', (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (typeof onMessage === 'function') onMessage(m);
      for (const cb of msgListeners) cb(m);
    });
    current.addEventListener('close', () => {
      clearTimeout(timer);
      closeListeners.forEach((cb) => cb({ url: u, manual: manualClose }));
      if (!manualClose && settled) scheduleRetry();
    });
    current.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { current.close(); } catch (_) { /* noop */ }
      connectOne();
    });
  }

  const signal = {
    get ws() { return ws; },
    get url() { return chosen; },
    get ready() { return !!ws && ws.readyState === 1; },
    send(msg) {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    onMessage(cb) { msgListeners.push(cb); return this; },
    onOpen(cb) { openListeners.push(cb); return this; },
    onClose(cb) { closeListeners.push(cb); return this; },
    close() {
      manualClose = true;
      clearTimeout(timer); clearTimeout(retryTimer);
      if (ws) { try { ws.close(); } catch (_) { /* noop */ } }
      return true;
    },
  };
  connectOne();
  return signal;
}

export class BROMultiplayer {
  constructor(opts = {}) {
    this.ccall = opts.ccall;
    if (typeof this.ccall !== 'function') throw new Error('BROMultiplayer: ccall required');
    this.input = opts.input || null;               // attachInput() 的返回值，可选
    this.getKeys = opts.getKeys || null;           // Node/自定义输入源：() => KeyState 表
    this.room = opts.room || 'bro-default';
    this.player = Number(opts.player) | 0;
    this.role = opts.role || (this.player === 0 ? 'host' : 'client');
    this.signal = opts.signal || null;
    this.iceServers = opts.iceServers || [];       // 同机测试用空表；公网部署填 STUN/TURN
    // 3O：默认直连优先；大厅可勾选「优先使用 TURN」（强制 relay）。
    this.preferTurn = opts.preferTurn === true;
    this.turnServers = opts.turnServers || [];
    this.netFactory = opts.netFactory || null;     // 单测注入假 NetPeer
    this.optsAutoStart = opts.autoStart !== false; // 保留给接入方决定是否自动协商
    // 3R：多人共斗上限（默认 2 保持 1v1 全部既有语义；lobby/4 人模式显式传 maxPlayers:4）。
    // InputBuffer/InputClock 按此容量分配；Lua 侧 _G.BRO_MAX_PLAYERS 恒为 4（本体上限）。
    this.maxPlayers = Number(opts.maxPlayers) > 0 ? (Number(opts.maxPlayers) | 0) : 2;
    this.net = null;
    // Round33：RTT survey 的 generation 令牌。reset()/新 survey 会 +1，
    // 让在途 survey 的晚到报告（旧 session 契约）无法回写新会话。
    this._surveyGen = 0;
    // 3T：>2 人时 this.net 指向 NetMesh（接口与 NetPeer 同形），1v1 不动。
    this.mesh = null;
    this.meshFactory = opts.meshFactory || null;     // 单测注入假 mesh
    this._meshStarted = false;
    this._meshStartRequested = false;
    this._rosterWired = false;
    this.catalogCache = null;
    this._listeners = new Map();
    this._settingKeys = null;
    this.roster = {};                              // slot -> loadout（P1~P4 动态）
    for (let p = 0; p < this.maxPlayers; p++) this.roster[p] = null;
    this.remoteReady = {};
    for (let p = 0; p < this.maxPlayers; p++) this.remoteReady[p] = false;
    this.stats = { frames: 0, sent: 0, recv: 0, lastRemoteFrame: -1 };

    // ---- 时序层（阶段 3E） ----
    // 3W：自适应预测默认开启（符卡/特技短按松开帧少猜错一次；不改确定性）。
    // 注入自定义 buffer 的测试/接入方自行决定 predict；opts.adaptivePredict=false 可关。
    this.adaptivePredict = opts.adaptivePredict !== false;
    this.buffer = opts.buffer || new InputBuffer({
      keep: 180, startFrame: 1, players: this.maxPlayers,
      predict: this.adaptivePredict ? makeAdaptivePredict() : null,
    });
    // 3X：关卡级重放的输入流长归档（与短窗口 InputBuffer 分离）。
    // 真值输入每帧记入，fullReplayRollback 从这里取 1..target，解掉 180 帧窗口。
    this.archive = opts.archive || new ReplayArchive({
      players: this.maxPlayers,
      keep: Number.isFinite(opts.archiveKeep) ? Math.max(180, opts.archiveKeep | 0) : 3600,
      anchorEvery: Number.isFinite(opts.archiveAnchorEvery) ? Math.max(1, opts.archiveAnchorEvery | 0) : 300,
      onAnchor: (f) => {
        const v = Number(this.call('BRO_net_frame_digest', f)) >>> 0;
        return v;
      },
    });
    this.clock = opts.clock || new InputClock({
      buffer: this.buffer, localPlayer: this.player, players: this.maxPlayers,
      delay: Number(opts.delay) || 2,
    });
    this.lastCollect = null;
    this._timingDirty = false;

    // ---- 位置帧同步（阶段 3G） ----
    // 每帧把本地 player 坐标经 POS 帧发给对端；收到对端 POS 写入远端代理并插值。
    // 未进关（local_pos.ready=false）时不发，避免用 (0,0) 覆盖对端位置。
    this.posSync = opts.posSync !== false;
    this.posAlpha = Number.isFinite(opts.posAlpha) ? opts.posAlpha : 0.25;
    this.localPos = null;
    this._remotePosCount = 0;

    // ---- 帧级状态摘要 / 分叉检测（阶段 3I） ----
    // 每个逻辑帧（playFrame 编号）采样一次本地状态 hash，经 DIGEST 帧发对端；
    // 对端 hash 写入 Lua 后与本地同帧比对，分歧即 emit('divergence')。
    // 这是回滚/快照的前置：先能发现分叉，才谈得上修正。
    this.digestSync = opts.digestSync !== false;
    this._lastDigest = { frame: -1, hash: 0 };
    this._divergenceSeen = false;

    // ---- 开局栅栏 / 统一起跑帧号（阶段 3J） ----
    // 3I 摘要靠「两端都从墙钟帧 1 开始 ++」的脆弱假设对齐：一端先加载好先跑，
    // 另一端后到，游戏世界从不同帧起演化、摘要必然分叉。栅栏让两端都 armed 后，
    // 由 host 选一个共同起跑墙钟帧号（max(双方已到帧)+margin）广播；开闸前只喂
    // 输入缓冲（让对端能推进/收到输入），不推进游戏帧/实体/摘要。
    // **默认 enabled=false**：不开栅栏时 tick/stepGame 行为与 3I 完全一致（兼容
    // 既有单测/e2e）；只有网页显式 armGate() 才启用。opt-in，逐步接入。
    this.gate = {
      enabled: false,
      opened: false,
      gated: false,
      startFrame: null,        // 共同起跑墙钟帧号（host 下发 / client 收到）
      lastWallFrame: 0,        // 本端到达过的最大墙钟帧（openGate 计算用）
      margin: Number.isFinite(opts.gateMargin) ? (opts.gateMargin | 0) : 30,
      blockedFrames: 0,        // 开闸前被拦下的帧数（UI 显示/诊断）
    };

    // ---- SessionGate 会话握手（对齐 eagler Hello/Ready + D/P commit 栅栏） ----
    // 契约五字段全等才允许开帧；Hello→Ready 两阶段；D/P 由 RTT survey 实测。
    this.sessionGate = {
      enabled: opts.sessionGate === true,
      contract: null,          // {sessionId, seed, gameplayAbi, gameId, playerCount}
      phase: 'init',           // init → hello → ready → committed
      peersReady: new Set(),
      dp: null,                // {rttP95Us, D, P, totalDelay, samples, lost}
      localReady: false,
    };

    // ---- 暂停同步（对齐 eagler net-pause） ----
    // 暂停状态由网络 PAUSE/RESUME 消息在两端同步；默认只广播/记录，不冻结引擎帧。
    // freezeEngine 默认关：BRO 的暂停菜单需引擎帧跑 FlyIn/FlyOut 协程并处理 ESC，
    // 且 ext.lua:301 已在菜单打开时跳过 DoFrameEx（游戏逻辑由引擎层冻结）。
    this.pauseSync = {
      enabled: opts.pauseSync !== false, // 默认开：联机暂停状态必须同步
      freezeEngine: opts.pauseFreezeEngine === true, // 默认关：避免冻结菜单动画/ESC 恢复
      localPaused: false,
      remotePaused: false,
      lastLocalFrame: 0,
      frozenFrames: 0,
    };

    // ---- 预测前沿 STALL 门控（对齐 eagler maxRollbackFrames=8 硬阈值） ----
    // eagler 的 PrepareFrame 在远端距离确认前沿 > 8 帧时直接停帧（STALL），
    // 绝不在过深的预测上继续模拟；BRO 此前预测前沿可涨到 180 帧（InputBuffer.keep），
    // 事后 DIGEST 才回滚，高延迟下必然 miss。这里在 stepGame 推进前卡一道：
    // 只有当「存在真实远端且它确实发过输入」时才启用，避免单机/无网单测被冻住。
    this.stallGate = {
      enabled: opts.stallGate !== false,
      maxFrames: Number.isFinite(opts.maxPredictFrames) ? Math.max(1, opts.maxPredictFrames | 0) : 8,
      stalled: false,
      stallFrames: 0,       // 本轮连续停帧数
      totalStalls: 0,       // 累计进入停帧次数
    };

    // ---- 确认输入看门狗（对齐 eagler ConfirmedInputWatchdog.hpp） ----
    // 对端切后台（rAF 降到 1Hz）/锁屏/WiFi 黑洞但 DC 未 close 时，BRO 此前只有
    // stallGate 做帧级背压（停帧），房间会永远挂着不报错。这里按【墙钟】观察
    // "所有远端连续确认前沿"，超过 15s 未推进就 emit('error') 让上层提示/退房，
    // 而不是无止境地停帧等待。对齐 eagler SessionChannel::Tick 每帧
    // watchdog_[peer].Observe(core.ConfirmedThrough(peer), nowMs) 的语义。
    this.watchdog = {
      enabled: opts.watchdog !== false,
      timeoutMs: Number.isFinite(opts.watchdogTimeoutMs) ? Math.max(1000, opts.watchdogTimeoutMs | 0) : 15000,
      armed: false,
      lastConfirmedFrame: -1,
      lastAdvanceMs: 0,
      timedOut: false,
    };

    // ---- 运行期墙钟自适应（对齐 eagler AdonisPhase） ----
    // post-D/P：按「到期 vs 到达」的 16 帧窗口统计，产出 TakeDelayMs 从累计墙钟
    // 扣除（不改 1/60 步长）。pacing 是网络状态，与 sessionId 绑定；未在
    // SessionGate commit 前不启用（协议 ABI 未对齐不该互相校正）。
    this.pacing = {
      enabled: opts.pacing !== false,
      phase: new AdonisPhase(),
      sessionId: 0,
      predictionFrames: 0, // 由 D/P commit 的 P 注入
      started: false,
      samplesSent: 0, samplesRecv: 0, adjustments: 0,
    };

    // ---- 轻量快照 / 回滚（阶段 3K，opt-in） ----
    // 默认关闭：老 e2e/单测与只跑 UI 的 lobby 不会触发任何新的 Lua 调用。
    this.rollback = new RollbackJournal({
      keep: opts.rollbackKeep,
      call: (...a) => this.call(...a),
      callBool: (...a) => this.callBool(...a),
      jsonCall: (...a) => this.jsonCall(...a),
      emit: (ev, data) => this.emit(ev, data),
    });
    this.rollbackReplayFrames = opts.rollbackReplayFrames === true;
    // 本地手感优先（对齐 eagler 输入确认前沿）：DIGEST 分叉默认**不**触发本地回滚。
    // DIGEST 只做远端状态检测/诊断；回滚只保留「远端输入预测失配」这一必要用途。
    // 显式 reactToDivergence:true 才恢复分叉驱动回滚（调试/对照用）。
    this.reactToDivergence = opts.reactToDivergence === true;
    this.rollbackMinGap = Number.isFinite(opts.rollbackMinGap) ? Math.max(1, opts.rollbackMinGap | 0) : 8;
    this._remoteDigests = new Map();       // frame -> 对端 hash（JS 侧缓存，避免 Lua 全表扫描）
    this._divergenceEvents = [];           // 待回滚消费的分叉帧
    this._divergenceAttempted = new Set(); // 已尝试过的帧，防止「追不平 → 每帧回滚」死循环
    this._lastRollbackWall = -Infinity;
    this._divergenceRecovery = { seen: 0, converged: 0, unresolved: 0, lastFrame: -1 };
    // 3N：不可逆输出按帧暂存，只在确认水位后提交（回滚时丢弃未提交部分）。
    this.output = new OutputQueue();
    this._autoFullReplay = opts.autoFullReplay === true;  // 分级选路：轻量失败后是否自动全量恢复
    // fullReplayMaxFrames 已剔除：fullReplayRollback 从 1..replayTo 全量重演，
    // 「关卡级最多回溯 N 帧」与其语义冲突，从未被读取，属死配置。
    this._fullReplayMinGap = Number.isFinite(opts.fullReplayMinGap)
      ? Math.max(1, opts.fullReplayMinGap | 0) : 90;
    this._lastAutoFullReplayWall = -Infinity;
    this._autoRoutes = { attempted: 0, converged: 0, unresolved: 0, skipped: 0, lastFrame: -1, lastReason: null };
    // 3M：关卡级重放回滚（默认不在 stepGame 中触发）
    this._fullReplay = { runs: 0, frames: 0, lastFrame: -1, lastConverged: null, lastMs: 0 };
    this._startVars = null;
    // 3P：开局选路测量状态（门面缓存，避免 UI 直接摸 net）。
    this.routeSurvey = { active: false, startedAt: null, finishedAt: null, progress: null, lastReport: null };
    this._routeMonitorArmed = false;
    if (opts.rollback === true) this.rollback.arm();
  }

  // ---- 事件 -------------------------------------------------------------
  on(event, cb) {
    if (!this._listeners.has(event)) this._listeners.set(event, []);
    this._listeners.get(event).push(cb);
    return () => {
      const a = this._listeners.get(event) || [];
      const i = a.indexOf(cb);
      if (i >= 0) a.splice(i, 1);
    };
  }

  emit(event, data) {
    for (const cb of (this._listeners.get(event) || [])) {
      try { cb(data); } catch (e) { console.error('[multi] listener ' + event, e); }
    }
  }

  // ---- Lua 桥 ------------------------------------------------------------
  evalLua(code) {
    const out = this.ccall('bro_eval', 'string', ['string'], [code]);
    if (typeof out === 'string' && out.slice(0, 4) === 'ERR ') {
      this.emit('error', out);
      throw new Error(out);
    }
    return out;
  }

  call(name, ...args) {
    // bro_eval 用 lua_tostring 取返回值，布尔/nil 会变成空串；统一 tostring 包一层。
    return this.evalLua('return tostring(' + name + '(' + args.map(luaValue).join(',') + '))');
  }

  callBool(name, ...args) {
    const s = this.call(name, ...args);
    return s === 'true' || s === '1';
  }

  jsonCall(name, ...args) {
    const s = this.call(name, ...args);
    return JSON.parse(s);
  }

  // ---- 读：WASM → 网页 -----------------------------------------------------
  getCatalog(force = false) {
    if (this.catalogCache && !force) return this.catalogCache;
    this.catalogCache = this.jsonCall('BRO_net_catalog');
    return this.catalogCache;
  }

  getState() { return this.jsonCall('BRO_net_state'); }

  /** 3R：按槽的个人战绩 { '0':{score,graze,dead,getsc}, '1':... }（团队分数仍在 lstg.var）。 */
  getStats() { return this.jsonCall('BRO_net_stats'); }

  /**
   * 3S：多人 HUD 数据。团队共享区（擦弹/分数/蓄力=lstg.var，全体可见）+ 个人区
   * （players[]：label=P1..P4、miss、hp/hpRatio 血条、graze、score，来自 3R 个人账）。
   * 画面内 P1~P4 面板由 Web 补丁层 hook drawScore 绘制；这里给网页 DOM 也留一份。
   */
  getHud() { return this.jsonCall('BRO_hud_data'); }
  setHudEnabled(on) { return this.callBool('BRO_hud_set_enabled', !!on); }
  setHudForceSingle(on) { return this.callBool('BRO_hud_set_force_single', !!on); }

  /** 3R：本 Web 构建支持的最大同屏人数（Lua 与 JS 门面一致）。 */
  getMaxPlayers() {
    const cat = this.getCatalog();
    return (cat && Number(cat.maxPlayers) > 0) ? Number(cat.maxPlayers) : this.maxPlayers;
  }

  /**
   * 阶段 3G：本地 player 世界坐标 {x,y,frame,ready}。
   * tick 用它发 POS 帧；网页 HUD 也可读来显示自身/对手小地图。
   */
  getLocalPos() {
    const p = this.jsonCall('BRO_net_local_pos');
    this.localPos = p;
    return p;
  }

  /**
   * 阶段 3F/3G：多 player 实体表（槽位 → {x,y,frame,samples,kind}）。
   * 网页可用它显示实体位置；Dist/Angle 的就近解析就基于这张表。
   * kind: local=本端真实 player / remote=POS 驱动的远端代理。
   */
  getPlayers() { return this.jsonCall('BRO_net_players'); }

  /** 阶段 3F：直接设置某槽位实体坐标（无实体时自动建代理；网页手动驱动用）。 */
  setPlayerPos(slot, x, y, frame) {
    this.call('BRO_net_set_player_pos', Number(slot) | 0, Number(x) || 0, Number(y) || 0,
      frame === undefined ? undefined : Number(frame) | 0);
    this.emit('players', this.getPlayers());
    return this.getPlayers();
  }

  /** 阶段 3G：写远端代理的目标坐标（POS 帧回调用；x/y 由 step 插值逼近）。 */
  setPlayerTarget(slot, x, y, frame) {
    this.call('BRO_net_set_player_target', Number(slot) | 0, Number(x) || 0, Number(y) || 0,
      Number(frame) | 0);
    return true;
  }

  // ---- 阶段 3H：真实第二玩家实体 -------------------------------------------
  /**
   * 在本 WASM 实例里生成一个真实的 player_class 实体（远端玩家，slot = 1-player）。
   * charId 是角色类名（reimu_player/marisa_player/...），必须已进关且有 init_player_data。
   * 返回 {ok, slot, char, x, y, group, globalPlayerKept}；失败含 err。
   */
  spawnRemoteEntity(charId, slot) {
    const s = (slot === undefined || slot === null) ? (1 - this.player) : (Number(slot) | 0);
    let r;
    try { r = this.jsonCall('BRO_net_spawn_player', s, charId); }
    catch (e) { r = { ok: false, err: String(e) }; }
    if (r && r.ok) this.emit('players', this.getPlayers());
    return r;
  }

  /** 把某槽位输入字节写进真实实体的 p.key（每帧由 tick 自动调用；也可手动调试）。 */
  feedEntityKey(slot, byte) {
    return Number(this.call('BRO_net_feed_player_key', Number(slot) | 0, Number(byte) & 0xff)) & 0xff;
  }

  // ---- 3AC：多人 Replay 旁路多流（方案 A）------------------------------------
  // 原版 STGR 只录本地一条输入流；旁路文件每帧记所有玩家，回放时喂回远端实体。
  // 落盘走 MEMFS /replay（storage.mjs 自动持久化），宿主用 eagler read/write 分享。

  /** 开始一局多人录像会话（在 stage.Set("save") 之后调用）。
   *  JS 门面不传参，Lua 侧按已注册实体自动推断 playerCount/localSlot；
   *  需要覆盖时用 bro_eval 直接调 BRO_mre_begin{playerCount=4,...}。 */
  mreBegin() { return this.jsonCall('BRO_mre_begin'); }
  /** 采集当前帧（每帧 GetInput 之后调用）。 */
  mreCapture() { return this.callBool('BRO_mre_capture'); }
  /** 保存旁路到 replay/slotN.multi。 */
  mreSave(slot) { return this.jsonCall('BRO_mre_save', Number(slot) | 0); }
  /** 加载旁路（stage.Set("load") 之后调用）。 */
  mreLoad(slot) { return this.jsonCall('BRO_mre_load', Number(slot) | 0); }
  /** 回放喂帧（每帧 GetInput 之后调用）。 */
  mreFeed() { return this.callBool('BRO_mre_feed'); }
  /** 回放时按需 spawn 缺失的远端实体。 */
  mreEnsureEntities() { return Number(this.call('BRO_mre_ensure_entities')) | 0; }
  /** 回放状态 / 当前录像帧（调试与测试）。 */
  mreStatus() { return this.jsonCall('BRO_mre_status'); }
  mreFrames() { return this.jsonCall('BRO_mre_frames'); }
  mreReadFile(slot) { return this.call('BRO_mre_read_file', Number(slot) | 0); }
  mreReset() { return this.callBool('BRO_mre_reset'); }

  /** 查询槽位实体：{real, valid, x, y, ...}。real=true 表示 New 出来的真实实体。 */
  getPlayerInfo(slot) { return this.jsonCall('BRO_net_player_info', Number(slot) | 0); }

  /** 销毁真实实体（Del + 清注册表）。 */
  destroyRemoteEntity(slot) {
    const r = this.callBool('BRO_net_destroy_player', Number(slot) | 0);
    if (r) this.emit('players', this.getPlayers());
    return r;
  }

  getLocalLoadout() {
    const s = this.getState();
    return s.loadouts[String(this.player)] || null;
  }

  /** 默认键位表来自 Lua setting.keys，改键后 UI 不用同步映射 */
  getSettingKeys(force = false) {
    if (this._settingKeys && !force) return this._settingKeys;
    try {
      this._settingKeys = JSON.parse(this.evalLua('return Serialize(setting.keys)'));
    } catch { this._settingKeys = {}; }
    return this._settingKeys;
  }

  // ---- 写：网页 → WASM ----------------------------------------------------
  setSlot(p) {
    const r = this.callBool('BRO_net_set_slot', Number(p) | 0);
    this.player = Number(p) | 0;
    this.clock.localPlayer = this.player;
    this.emit('state', this.getState());
    return r;
  }

  setCharacter(id) {
    const r = this.callBool('BRO_net_set_character', id);
    if (r) this._broadcastLoadout();
    this.emit('state', this.getState());
    return r;
  }

  setSystems(ids) {
    const arr = Array.isArray(ids) ? ids : String(ids || '').split(/[,\s]+/).filter(Boolean);
    this.call('BRO_net_set_systems', arr.map((n) => Number(n) | 0));
    this._broadcastLoadout();
    this.emit('state', this.getState());
    return this.getLocalLoadout();
  }

  setLoadout(obj = {}) {
    if (obj.slot !== undefined) this.setSlot(obj.slot);
    if (obj.character !== undefined) this.setCharacter(obj.character);
    if (obj.systems !== undefined) this.setSystems(obj.systems);
    return this.getState();
  }

  setSeed(seed) {
    const s = Number(this.call('BRO_net_set_seed', Number(seed) | 0)) | 0;
    if (this.ccall) this.ccall('bro_set_seed', null, ['number'], [s]);
    this.emit('state', this.getState());
    return s;
  }

  setActiveInput(p) {
    if (p === null || p === undefined) this.call('BRO_net_set_active_input');
    else this.call('BRO_net_set_active_input', Number(p) | 0);
    const v = this.getState().activeInput;
    return v === undefined ? null : v;
  }

  startMatch(stage, seed) {
    if (seed !== undefined && seed !== null) this.setSeed(seed);
    const ok = this.callBool('BRO_net_start_match', stage || this.getState().stage);
    this.emit('start', { stage, seed, ok });
    return ok;
  }

  reset() {
    this.call('BRO_net_reset');
    this.roster = {};
    this.remoteReady = {};
    for (let p = 0; p < this.maxPlayers; p++) { this.roster[p] = null; this.remoteReady[p] = false; }
    this.catalogCache = null;
    this.buffer.reset();
    if (this.archive) this.archive.reset();
    this.lastCollect = null;
    this.stats.frames = 0;
    this.localPos = null;
    this._remotePosCount = 0;
    this._lastDigest = { frame: -1, hash: 0 };
    this._divergenceSeen = false;
    // 3L：分叉回滚状态跟随 reset 一起清空。
    this._remoteDigests.clear();
    this._divergenceEvents.length = 0;
    this._divergenceAttempted.clear();
    this._lastRollbackWall = -Infinity;
    this._divergenceRecovery = { seen: 0, converged: 0, unresolved: 0, lastFrame: -1 };
    this._fullReplay = { runs: 0, frames: 0, lastFrame: -1, lastConverged: null, lastMs: 0 };
    this._startVars = null;
    // Round33：reset 使在途 survey 作废——晚到的旧报告凭 gen 被 beginRouteSurvey 拦下。
    this._surveyGen++;
    this.routeSurvey = { active: false, startedAt: null, finishedAt: null, progress: null, lastReport: null };
    this._routeMonitorArmed = false;
    if (this.net && typeof this.net.cancelRouteSurvey === 'function') this.net.cancelRouteSurvey();
    if (this.net && typeof this.net.stopRouteMonitor === 'function') this.net.stopRouteMonitor();
    this.output.reset();
    this._autoFullReplay = false;
    this._lastAutoFullReplayWall = -Infinity;
    this._autoRoutes = { attempted: 0, converged: 0, unresolved: 0, skipped: 0, lastFrame: -1, lastReason: null };
    // 阶段 3J：reset 关闭栅栏回到默认态（与新建实例一致）。
    this.gate.enabled = false;
    this.gate.opened = false;
    this.gate.gated = false;
    this.gate.startFrame = null;
    this.gate.blockedFrames = 0;
    this._gateDirty = false;
    // Round35：暂停同步状态必须随 reset 清零。netcode.resetSession() 已清它的
    // paused，但 multiplayer.pauseSync 此前跨局残留：暂停中重开新局会一上来就
    // paused（默认 freezeEngine=false 误导 HUD/诊断，opt-in 开启则直接锁死新局）。
    if (this.pauseSync) {
      this.pauseSync.localPaused = false;
      this.pauseSync.remotePaused = false;
      this.pauseSync.lastLocalFrame = 0;
      this.pauseSync.lastRemotePauseFrame = 0;
      this.pauseSync.frozenFrames = 0;
    }
    this._disarmWatchdog();
    this._stopWatchdogPump();
    // rematch 复用同一条 NetPeer/DC（startRematch 刻意不重建链路），但 BRO_net_reset
    // 把帧号重置回 1。网络层的帧号水位（remoteAck/_lastSentFrame/_outInputs/repair
    // 锚点）若不一起清，新局所有帧会被 _sendInputBatch 的 first=remoteAck+1 跳过。
    // 这里显式重置网络会话，不碰 DC/PC 本身（对齐 eagler SessionChannel::Reset）。
    if (this.net && typeof this.net.resetSession === 'function') this.net.resetSession();
    this.rollback.reset();
    return this.getState();
  }

  // ---- 输入：网页 → WASM → 对端 -------------------------------------------
  /** 采集本地 8 个 replay 键，得到 KEY_BIT 字节（与 Replay.lua 同构） */
  getLocalKeysByte() {
    if (typeof this.getKeys === 'function') return keyStateToByte(this.getKeys());
    if (!this.input || !this.input.diag) return 0;
    const held = new Set(this.input.diag.held || []);
    const map = this.getSettingKeys();
    const st = {};
    for (const name of KEY_NAMES) st[name] = held.has(map[name]);
    return keyStateToByte(st);
  }

  /**
   * 阶段 3I：统一执行时钟——一个逻辑帧的完整三步。
   * 联机对局主循环应调用本方法（而非手动分调 tick + bro_frame）：
   *   ① tick(f)   按墙钟帧 f 采集本地输入、对齐远端输入、喂实体；
   *   ② bro_frame() 推进引擎一帧（若提供 advance 回调则调它）；
   *   ③ 摘要采样已在 tick 内完成（本帧状态 hash → 对端）。
   * 两端都以同一 f 序列驱动，playFrame=f-delay 对齐，摘要才可比。
   * advance 缺省时不推进引擎（兼容 lobby 这种只跑 UI 的页面）。
   */
  /**
   * 3Z：惰性安装系统资源语义层。未进关时 lstg.system 是 stub（DoFrame[i] 为 table），
   * install 返回 false；进关后变真身才成功。成功后置位，不再重复 eval。
   */
  _ensureSysShare() {
    if (this._sysShareDone || !this.ccall) return;
    try {
      const r = this.ccall('bro_eval', 'string', ['string'],
        ['return tostring((function() if type(BRO_SYSTEM_SHARE)==\'table\' then return BRO_SYSTEM_SHARE.install() end return false end)())']);
      if (String(r) === 'true') this._sysShareDone = true;
    } catch { /* 未就绪，下帧再试 */ }
  }

  stepGame(frame, advance) {
    const f = Number(frame) | 0;
    // 3Z：进关后 lstg.system 才从 stub 变真身，此时惰性安装系统资源共享/独立层
    // （幂等，成功后置位不再尝试）。开机第一次真正推进引擎前调用。
    this._ensureSysShare();
    // 3K：若上一帧之后有迟到的真实输入推翻了预测，先回到同帧再写本帧输入。
    this._rollbackBefore(f, advance);
    this.tick(f);
    // 确认输入看门狗：每逻辑帧观察一次墙钟停滞。完全后台的标签页可能停掉 rAF，
    // 这里由 startNetplay 里挂的 1s 墙钟泵兜底（见 _armWatchdogPump）。
    this._observeWatchdog();
    // 阶段 3J：开闸前只喂输入，不推进引擎（两端从共同帧号起跑）。
    if (this.gate.gated) return null;
    // 暂停同步：默认只广播/记录暂停状态，不冻结 bro_frame。
    // 原因：暂停菜单本身需要引擎帧处理 ESC 并跑 FlyIn/FlyOut 协程（FlyOut 要帧数才置 kill=true），
    // 且 ext.lua:301 已在菜单打开时跳过 DoFrameEx（游戏逻辑已由引擎层冻结）。若在此 return null
    // 冻结全部 bro_frame，菜单无法动画、ESC 无法恢复，会卡死在暂停态。
    // freezeEngine 仅供确定性实验/单测使用，生产默认关闭。
    if (this.isPaused() && this.pauseSync && this.pauseSync.freezeEngine) {
      this.pauseSync.frozenFrames++;
      return null;
    }
    // 预测前沿 STALL 门控：远端真实输入前沿落后本地 playFrame 超过 maxFrames 时
    // 停帧（只喂输入、不推进引擎），等真值追上再继续——对齐 eagler 的硬回滚窗口。
    // 仅在「有真实远端且发过输入」时生效，避免单机/无网环境被误冻。
    if (this._shouldStall(f)) {
      this.stallGate.stalled = true;
      this.stallGate.stallFrames++;
      this.stallGate.totalStalls++;
      return null;
    }
    this.stallGate.stalled = false;
    this.stallGate.stallFrames = 0;
    if (typeof advance === 'function') advance(f);
    else if (typeof this.ccall === 'function') this.ccall('bro_frame', 'number', [], []);
    return this.lastCollect && this.lastCollect.frame;
  }

  // ---- 开局栅栏（阶段 3J） ---------------------------------------------
  /** 启用栅栏并进入「等待开闸」：开闸前 tick/stepGame 只喂输入、不推进游戏。 */
  armGate(opts = {}) {
    this.gate.enabled = true;
    this.gate.opened = false;
    this.gate.gated = true;
    this.gate.startFrame = null;
    this.gate.blockedFrames = 0;
    this.gate.lastWallFrame = 0;
    if (Number.isFinite(opts.margin)) this.gate.margin = Math.max(1, opts.margin | 0);
    this.emit('gate', this.getGate());
    return this.getGate();
  }

  /**
   * host 开闸：选一个两端都没到达、留足余量的共同起跑墙钟帧号并广播。
   * startFrame = max(本端最大墙钟帧, 对端最大输入帧) + margin。
   * 显式传 startFrame 时用调用方的值（便于单测/自定义同步源）。
   * client 不应自行开闸——client 通过 net.onGate 采纳 host 下发的帧号。
   */
  openGate(startFrame) {
    let sf = Number(startFrame);
    if (!Number.isFinite(sf)) {
      const remote = this.stats.lastRemoteFrame >= 0 ? this.stats.lastRemoteFrame : 0;
      sf = Math.max(this.gate.lastWallFrame, remote) + this.gate.margin;
    }
    sf = Math.max(0, sf | 0);
    this.gate.enabled = true;
    this.gate.startFrame = sf;
    // 3P：开闸进入对局 → 锁定当前路径，选路测量不再重建连接。
    if (this.net) this.net.routeLocked = true;
    if (this.role === 'host' && this.net && typeof this.net.sendGate === 'function') {
      this.net.sendGate(sf);
    }
    this.emit('gate', this.getGate());
    return sf;
  }

  /** 栅栏状态快照（给网页 HUD / 单测） */
  getGate() {
    return {
      enabled: this.gate.enabled,
      opened: this.gate.opened,
      gated: this.gate.gated,
      startFrame: this.gate.startFrame,
      lastWallFrame: this.gate.lastWallFrame,
      margin: this.gate.margin,
      blockedFrames: this.gate.blockedFrames,
    };
  }

  // ---- SessionGate 会话握手（对齐 eagler Hello/Ready/commit） ------------
  getSessionGate() {
    const sg = this.sessionGate;
    return {
      enabled: sg.enabled, phase: sg.phase,
      contract: sg.contract, dp: sg.dp,
      peersReady: [...sg.peersReady],
    };
  }

  _contractMatches(other) {
    const mine = this.sessionGate.contract;
    if (!mine || !other) return false;
    return String(other.sessionId || '') === String(mine.sessionId || '')
      && (other.seed == null || mine.seed == null || (other.seed | 0) === (mine.seed | 0))
      && String(other.gameplayAbi || '') === String(mine.gameplayAbi || '')
      && String(other.gameId || '') === String(mine.gameId || '')
      && (other.playerCount == null || mine.playerCount == null
          || (other.playerCount | 0) === (mine.playerCount | 0));
  }

  _sendSession(msg) {
    if (this.net && typeof this.net.sendSession === 'function') this.net.sendSession(msg);
  }

  /**
   * boss 击破跨端收敛：本机 boss 已死时广播，让对端强制结算其 boss。
   * 纯游戏逻辑事件，走可靠有序的 SESSION DC 通道，不依赖 SessionGate 握手状态。
   * stage/id 仅作日志与幂等去重，对端不强制校验，避免 stage 名取不到时失效。
   */
  sendBossClear(stage, id) {
    this._sendSession({ kind: 'boss-clear', stage: String(stage || ''), id: String(id || ''), at: Date.now() });
  }

  /** 发起会话握手：广播本端契约，等双方 Ready 后由 host 提交 D/P commit。 */
  startSessionGate(contract) {
    const sg = this.sessionGate;
    sg.enabled = true;
    if (contract) sg.contract = contract;
    sg.phase = 'hello';
    sg.peersReady.clear();
    this._sendSession({ phase: 'hello', contract: sg.contract });
    this.emit('session', { phase: 'hello', contract: sg.contract });
    return this.getSessionGate();
  }

  _onSessionMessage(msg, who) {
    if (!msg || typeof msg !== 'object') return;
    // boss 击破跨端收敛：这是游戏逻辑事件，不依赖 SessionGate 是否握手完成。
    // 任一端击破 boss 后广播，对端据此强制结算自己的 boss，避免两端 HP 分叉
    // 导致一端卡在 `while IsValid(b) do task.Wait() end` 永久等待。
    if (msg.kind === 'boss-clear') {
      this.emit('boss-clear', { stage: String(msg.stage || ''), id: String(msg.id || ''), from: who });
      return;
    }
    const sg = this.sessionGate;
    if (!sg.enabled) return;
    const phase = String(msg.phase || '');
    if (phase === 'hello') {
      if (!this._contractMatches(msg.contract)) {
        this.emit('error', 'session contract mismatch (hello)');
        return;
      }
      sg.peersReady.add(who);
      // 契约一致才回 Ready —— 对应 eagler MatchesContract 后才 localReady。
      this._sendSession({ phase: 'ready', contract: sg.contract });
      if (sg.phase !== 'committed') sg.phase = 'ready';
      this.emit('session', { phase: 'ready', peer: who });
      return;
    }
    if (phase === 'ready') {
      sg.peersReady.add(who);
      if (sg.phase === 'hello' || sg.phase === 'init') sg.phase = 'ready';
      this.emit('session', { phase: 'ready', peer: who });
      return;
    }
    if (phase === 'commit') {
      if (this.role === 'host') return;
      // Round3 发现3：commit 此前只判 role，任何人都能提前提交并注入 D/P。
      // 与 hello 对称校验契约，且必须来自 host 席位(0)，D/P 需在合法范围。
      if ((who | 0) !== 0) {
        this.emit('error', 'session commit from non-host seat');
        return;
      }
      if (!this._contractMatches(msg.contract)) {
        this.emit('error', 'session contract mismatch (commit)');
        return;
      }
      if (!msg.dp || !Number.isFinite(msg.dp.D) || msg.dp.D < 0 || msg.dp.D > 16) {
        this.emit('error', 'session commit invalid dp');
        return;
      }
      if (msg.dp.P != null && (!Number.isFinite(msg.dp.P) || msg.dp.P < 0 || msg.dp.P > 2)) {
        this.emit('error', 'session commit invalid dp.P');
        return;
      }
      sg.dp = msg.dp;
      sg.phase = 'committed';
      // client 采纳 host 实测的 D（输入延迟），替换固定 margin。
      if (typeof this.clock?.setDelay === 'function') this.clock.setDelay(msg.dp.D);
      this.emit('session-commit', { dp: msg.dp });
      // client 也在同一 sessionId/P 下启动墙钟自适应（两端样本才对得上）。
      this.startPacing(sg.contract, sg.dp);
      return;
    }
  }

  /** host 在 RTT survey 完成后调用：把实测 D/P 作为栅栏提交给对端。 */
  hostCommitSession(dp) {
    const sg = this.sessionGate;
    if (!sg.enabled || this.role !== 'host') return false;
    sg.dp = dp || sg.dp;
    sg.phase = 'committed';
    this._sendSession({ phase: 'commit', contract: sg.contract, dp: sg.dp });
    this.emit('session-commit', { dp: sg.dp });
    // 会话契约对齐后才启动运行期墙钟自适应；P 由 D/P commit 注入。
    this.startPacing(sg.contract, sg.dp);
    return true;
  }

  // ---- 运行期墙钟自适应（对齐 eagler AdonisPhase） ------------------------
  /** 会话 commit 后启动 pacing：绑定 sessionId，注入预测额度 P（≤2）。 */
  startPacing(contract, dp) {
    const pc = this.pacing;
    if (!pc || !pc.enabled) return false;
    const sid = contract && contract.sessionId ? contract.sessionId
      : (this.sessionGate.contract && this.sessionGate.contract.sessionId);
    // sessionId 要能塞进 u64：room 字符串先稳定 hash 成一个正整数。
    let id = 0;
    if (typeof sid === 'number' && Number.isFinite(sid)) id = sid >>> 0 || 1;
    else if (sid) {
      const str = String(sid);
      let h = 2166136261 >>> 0;
      for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      id = h || 1;
    }
    if (!id || this.maxPlayers < 2 || this.player >= this.maxPlayers) return false;
    const pred = Math.min(2, Math.max(0, Number.isFinite(dp && dp.P) ? (dp.P | 0) : 0));
    pc.predictionFrames = pred;
    pc.sessionId = id;
    const ok = pc.phase.reset(id, this.player, this.maxPlayers, pred);
    pc.started = ok;
    return ok;
  }

  /** 本帧到期时刻（墙钟微秒）。放在 tick 开头，且不覆盖重放/回滚。 */
  _pacingObserveDue(wallFrame) {
    const pc = this.pacing;
    if (!pc || !pc.started) return;
    const nowUs = BigInt(Math.round((typeof performance !== 'undefined' && performance.now)
      ? performance.now() * 1000 : Date.now() * 1000));
    pc.phase.observeDue(wallFrame | 0, nowUs);
    const s = pc.phase.pollLocalSample();
    if (s && this.net && typeof this.net.sendPacing === 'function') {
      const bytes = encodeAdonisPhaseSample(s);
      if (bytes && this.net.sendPacing(bytes)) pc.samplesSent++;
    }
  }

  /** 收到远端某帧输入时记到达时刻（first-write-wins，重传不改）。 */
  _pacingObserveArrival(peer, frame) {
    const pc = this.pacing;
    if (!pc || !pc.started) return;
    const nowUs = BigInt(Math.round((typeof performance !== 'undefined' && performance.now)
      ? performance.now() * 1000 : Date.now() * 1000));
    pc.phase.observeArrival(peer | 0, frame | 0, nowUs);
  }

  /** 对端 16 帧窗口样本 → 本地相位器；可能产出墙钟校正额度。 */
  _pacingReceive(sample, peer) {
    const pc = this.pacing;
    if (!pc || !pc.started || !sample) return;
    const bytes = sample.s;
    if (typeof bytes !== 'string') return;
    let raw;
    try {
      if (typeof Buffer !== 'undefined' && Buffer.from) raw = Buffer.from(bytes, 'base64');
      else {
        const bin = atob(bytes);
        raw = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
      }
    } catch { return; }
    const s = decodeAdonisPhaseSample(raw);
    if (!s) return;
    pc.samplesRecv++;
    const before = pc.phase.adjustments();
    pc.phase.receiveSample(s);
    pc.adjustments += pc.phase.adjustments() - before;
  }

  /** 外层调度器每帧取一次：从累计墙钟扣，一次性消费（8ms 上限由 phase 保证）。 */
  takePacingDelayMs() {
    const pc = this.pacing;
    if (!pc || !pc.started) return 0;
    return pc.phase.takeDelayMs();
  }

  // ---- 暂停同步（对齐 eagler net-pause） --------------------------------
  isPaused() {
    const ps = this.pauseSync;
    if (!ps || !ps.enabled) return false;
    return !!(ps.localPaused || ps.remotePaused);
  }

  /** 本机暂停状态变化：更新本地状态并广播 PAUSE/RESUME 给对端。 */
  setLocalPaused(paused, frame = 0) {
    const ps = this.pauseSync;
    if (!ps || !ps.enabled) return false;
    const next = !!paused;
    if (ps.localPaused === next) return false;
    ps.localPaused = next;
    ps.lastLocalFrame = frame | 0;
    ps.frozenFrames = 0;
    this.emit('pause-sync', { paused: this.isPaused(), by: 'local', frame: frame | 0 });
    if (this.net && typeof this.net.sendPause === 'function') {
      this.net.sendPause(next, frame | 0);
    }
    return true;
  }

  // ---- 轻量快照 / 回滚（阶段 3K） ---------------------------------------
  /** 打开快照/回滚。默认关闭，打开后每逻辑帧保存一次轻量状态。 */
  armRollback(opts = {}) {
    const state = this.rollback.arm(opts);
    if (opts.replayFrames === true) this.rollbackReplayFrames = true;
    // 本地手感优先：arm 回滚只启用「远端输入预测纠错」，DIGEST 分叉默认不触发
    // 本地回滚（对齐 eagler 输入确认前沿）；显式 reactToDivergence:true 才恢复。
    this.reactToDivergence = opts.reactToDivergence === true;
    // 3N：分级选路默认关闭。显式打开后，轻量回滚追不平才自动做关卡级重放恢复。
    this._autoFullReplay = opts.autoFullReplay === true;
    if (Number.isFinite(opts.minGap)) this.rollbackMinGap = Math.max(1, opts.minGap | 0);
    return {
      ...state, reactToDivergence: this.reactToDivergence,
      autoFullReplay: this._autoFullReplay,
    };
  }

  disarmRollback() {
    const state = this.rollback.disarm();
    this._divergenceEvents.length = 0;
    return state;
  }

  getRollback() {
    return {
      ...this.rollback.getState(),
      reactToDivergence: this.reactToDivergence,
      autoFullReplay: this._autoFullReplay,
      pendingDivergence: this._divergenceEvents.length,
      recovery: { ...this._divergenceRecovery },
      fullReplay: { ...this._fullReplay },
      autoRoutes: { ...this._autoRoutes },
      output: this.output.snapshot(),
    };
  }

  /** 3X：输入流长归档状态（给 UI/诊断：跨 180 帧窗口的重放能力）。 */
  getReplayArchive() {
    return this.archive ? this.archive.snapshot() : null;
  }

  /** 3M：在开局处抓一份 lstg.var 标量快照，供关卡级重放回滚使用。 */
  captureStartVars() {
    const s = this.call('BRO_net_replay_capture_start');
    this._startVars = (s && s !== 'nil') ? s : null;
    return this._startVars;
  }

  /**
   * 3M：关卡级全状态回滚原型（opt-in，默认不接 stepGame）。
   * 回到关卡起始 + 按帧重放输入流，重建 boss/bullet/item/laser 对象图——
   * 绕过「Lua task 协程无法克隆」的另一条路，代价是回滚 N 帧要真跑 N 帧。
   * expectHash 传对端同帧摘要，可直接判断是否追平。
   */
  fullReplayRollback(targetFrame, opts = {}) {
    const target = Number(targetFrame) | 0;
    if (target < 1) return { frames: 0, converged: false, reason: 'nothing-to-replay' };
    const st = this.getState();
    const stage = opts.stage || st.stage || 'TH06@BossRush';
    const seed = Number.isFinite(opts.seed) ? (opts.seed | 0) : (Number(st.seed) || 0);
    const vars = typeof opts.startVars === 'string' ? opts.startVars
      : (this._startVars || this.captureStartVars());
    const before = Number(this.call('BRO_net_frame_digest', target)) >>> 0;
    const t0 = Date.now();
    let consumed = 0;
    // 3X：优先用长归档的输入流（解 180 帧窗口）；归档缺帧时回退到 InputBuffer。
    const rowAt = (f) => {
      const fromArchive = this.archive && this.archive.at(f);
      if (fromArchive) return fromArchive;
      const row = new Array(this.maxPlayers);
      let any = false;
      for (let p = 0; p < this.maxPlayers; p++) {
        const v = this.buffer.get(p, f);
        row[p] = v === null ? 0 : v;
        if (v !== null) any = true;
      }
      return any ? row : null;
    };
    // 归档/缓冲共同覆盖 1..target 才重放，否则如实拒绝（避免用 0 冒充真值造成假分叉）。
    let haveAll = true;
    for (let f = 1; f <= target; f++) if (!rowAt(f)) { haveAll = false; break; }
    if (!haveAll) {
      return { frames: 0, converged: false, reason: 'input-gap',
        archive: this.archive ? this.archive.snapshot() : null };
    }
    this.call('BRO_net_replay_begin', stage, seed, vars);
    try {
      for (let f = 1; f <= target; f++) {
        // 本地玩家输入走 replayReader → 全局 KeyState；其余玩家走 per-instance p.key。
        const row = rowAt(f);
        for (let p = 0; p < this.maxPlayers; p++) {
          const v = row[p];
          this.call('BRO_net_feed_player_key', p, v);
          if (p === this.player) this.call('BRO_net_replay_push', v);
        }
        if (this.ccall('bro_frame', 'number', [], []) !== 0) {
          return { frames: f, converged: false, reason: 'bro_frame-failed' };
        }
      }
    } finally {
      consumed = Number(this.call('BRO_net_replay_end')) | 0;
    }
    const after = Number(this.call('BRO_net_frame_digest', target)) >>> 0;
    const want = opts.expectHash === undefined ? null : (opts.expectHash >>> 0);
    const converged = want === null ? null : after === want;
    // 3N：可同时验证重放窗口内的多个分叉帧（分级选路要知道「最早错误帧」是否追平）。
    const verify = [];
    if (Array.isArray(opts.verifyFrames)) {
      for (const c of opts.verifyFrames) {
        const cf = Number(c && c.frame) | 0;
        if (cf < 1 || cf > target) continue;
        const ch = Number(this.call('BRO_net_frame_digest', cf)) >>> 0;
        verify.push({
          frame: cf, after: ch, remote: Number(c.hash) >>> 0,
          converged: ch === (Number(c.hash) >>> 0),
        });
      }
    }
    const info = {
      from: 0, to: target, frames: consumed, before, after, expect: want,
      converged, verify,
      changed: before !== after, ms: Date.now() - t0, at: Date.now(),
      archive: this.archive ? { minFrame: this.archive.minFrame, maxFrame: this.archive.maxFrame,
        anchor: this.archive.bestAnchor(target) } : null,
    };
    this._fullReplay.runs++;
    this._fullReplay.frames += consumed;
    this._fullReplay.lastConverged = converged;
    this._fullReplay.lastFrame = target;
    this._fullReplay.lastMs = info.ms;
    this.emit('full-replay-rollback', info);
    return info;
  }

  /** 3L：取走待回滚消费的分叉帧（UI 诊断也可调用）。 */
  takeDivergence() {
    const out = this._divergenceEvents.slice();
    this._divergenceEvents.length = 0;
    return out;
  }

  /**
   * 在写回本帧输入之前消费两类事件：
   *   ① 输入预测纠错（3K）；② 真实 DIGEST 分叉（3L）。
   * replay 默认只重放输入写回；打开 replayFrames 后才逐帧再调 advance（对象图未回滚，慎用）。
   */
  _rollbackBefore(wallFrame, advance) {
    const target = this.clock.playFrame(wallFrame);
    const inputEvents = this.buffer.takeCorrections();
    const rawDiv = this.takeDivergence();
    // 对端跑得更快时可能先报到未来帧：留到本端推进到该帧再消费。
    const future = [], divEvents = [];
    for (const e of rawDiv) ((Number(e.frame) | 0) >= target ? future : divEvents).push(e);
    if (future.length) this._divergenceEvents.push(...future);

    const requeue = () => {
      if (inputEvents.length) this.buffer.correctionEvents.unshift(...inputEvents);
      if (divEvents.length) this._divergenceEvents.unshift(...divEvents);
    };
    if (!this.rollback.enabled) { requeue(); return null; }
    const events = this.reactToDivergence ? inputEvents.concat(divEvents) : inputEvents;
    if (events.length === 0) return null;
    // 冷却：一帧内可能同时收到多个分叉报告，避免连续回滚造成画面抖动。
    if ((wallFrame | 0) - this._lastRollbackWall < this.rollbackMinGap) { requeue(); return null; }

    const replayFn = (rf) => {
      // 3BF：回滚重放必须覆盖房间里所有席位。原写死 p<2 会在 3 人房漏掉 P2 的
      // 真值输入 → 重放后摘要仍分叉（这是「回滚看着跑了但追不平」的隐形 bug）。
      for (let p = 0; p < this.maxPlayers; p++) {
        const v = this.buffer.get(p, rf);
        if (v === null) continue;
        this.call('BRO_net_apply_keys_at', p, rf, v, false);
        this.call('BRO_net_feed_player_key', p, v);
      }
      if (this.rollbackReplayFrames && typeof advance === 'function') advance(rf);
    };
    const rb = this.rollback.beforeFrame(target, events, replayFn);
    if (!rb) {
      // 快照缺失/恢复失败：允许这些分叉帧后续重试。
      for (const e of divEvents) this._divergenceAttempted.delete(Number(e.frame) | 0);
      return null;
    }
    // 3N：目标帧及之后的未提交输出全部作废，避免回滚重演时重复播放/写盘。
    this.output.discardFrom(rb.from);
    this._lastRollbackWall = wallFrame | 0;

    // 3L：对被重放过的分叉帧重算摘要，判断是否追平对端。
    const results = [];
    for (const e of divEvents) {
      const f = Number(e.frame) | 0;
      if (f < rb.from || f >= target) continue;
      const after = Number(this.call('BRO_net_frame_digest', f)) >>> 0;
      const want = Number(e.remote) >>> 0;
      const hit = after === want;
      if (hit) this._divergenceAttempted.delete(f); // 追平后允许以后再次分叉
      results.push({
        frame: f, before: Number(e.local) >>> 0, after, remote: want, converged: hit,
      });
      this._divergenceRecovery.lastFrame = f;
    }
    this._divergenceRecovery.seen += results.length;
    this._divergenceRecovery.converged += results.filter(r => r.converged).length;
    this._divergenceRecovery.unresolved += results.filter(r => !r.converged).length;
    rb.divergence = results;
    rb.converged = results.filter(r => r.converged).length;
    rb.unresolved = results.filter(r => !r.converged).length;

    // 3N：轻量回滚的玩家状态已恢复，但对象图没重建 → unresolved。
    // 打开 autoFullReplay 时按窗口自动升级到关卡级重放恢复（重放后引擎帧号
    // 正好停在 target-1，随后 stepGame 正常推进到 target，不会错位）。
    if (rb.unresolved > 0 && this._autoFullReplay && typeof this.ccall === 'function') {
      rb.fullRecover = this._autoFullRecover(wallFrame | 0, target, results);
    }

    if (results.length) this.emit('rollback-divergence', rb);
    return rb;
  }

  /**
   * 3N：分级选路——轻量回滚追不平，才做关卡级重放恢复。
   * 回放终点必须停在 target-1：stepGame 还要正常推进本帧到 target。
   */
  _autoFullRecover(wallFrame, target, results) {
    const replayTo = (target | 0) - 1;
    const bad = results.filter(r => !r.converged && r.frame >= 1 && r.frame <= replayTo);
    const skip = (reason) => {
      this._autoRoutes.skipped++;
      this._autoRoutes.lastReason = reason;
      return { attempted: false, reason };
    };
    if (replayTo < 1) return skip('no-history-before-target');
    if (bad.length === 0) return skip('no-unresolved-frame-in-window');
    if (wallFrame - this._lastAutoFullReplayWall < this._fullReplayMinGap) return skip('cooldown');
    // 审计#2：输入窗口必须【逐帧完整】覆盖 1..replayTo。旧实现只查两端点
    // buffer.get(p,1)/get(p,replayTo)，中间缺帧照样开跑 → 白跑回滚再报 input-gap。
    // 用 archive.completeRange() 查中间缺帧（归档只在真值齐备时写入，见 _tryArchiveFrame）。
    if (!(this.archive && this.archive.completeRange(1, replayTo))) {
      // 归档缺失时退回 InputBuffer 逐帧检查（兼容未启用 archive 的旧调用方）。
      let complete = true;
      for (let f = 1; f <= replayTo; f++) {
        for (let p = 0; p < this.maxPlayers; p++) {
          if (this.buffer.get(p, f) === null) { complete = false; break; }
        }
        if (!complete) break;
      }
      if (!complete) return skip('input-window-incomplete');
    }
    const expect = this._remoteDigests.get(replayTo);
    const info = this.fullReplayRollback(replayTo, {
      expectHash: expect === undefined ? undefined : expect,
      verifyFrames: bad.map(r => ({ frame: r.frame, hash: r.remote })),
    });
    this._lastAutoFullReplayWall = wallFrame;
    this._autoRoutes.attempted++;
    this._autoRoutes.lastFrame = replayTo;
    const verified = Array.isArray(info.verify) ? info.verify.filter(v => v.converged) : [];
    const converged = verified.length === bad.length &&
      (info.converged === null || info.converged === true);
    if (converged) {
      this._autoRoutes.converged++;
      for (const v of verified) this._divergenceAttempted.delete(v.frame);
    } else {
      this._autoRoutes.unresolved++;
    }
    this._autoRoutes.lastReason = converged ? 'converged' : 'unresolved';
    this.emit('rollback-auto-full', { target, replayTo, converged, info });
    return { attempted: true, converged, replayTo, verified: verified.length, total: bad.length };
  }

  /**
   * 审计#15：「到场席位」= 本端 + 已收到 loadout 的远端 + 已发过输入的远端。
   * 缺席席位（尚未加入 / 断线未摘除 / relay 少注册）的 confirmedAt 停在
   * startFrame-1=0，若计入 min 会把确认前沿钉死，STALL/输出提交/看门狗全废。
   * 不看 remoteReady（它只表示"准备好进关"，不代表席位已发输入）。
   */
  _confirmedSeats() {
    if (!this.mesh) return null; // 1v1：只有两端，缺席风险由对端存在性保证，保持全部席位语义
    const seats = [this.player];
    for (let p = 0; p < this.maxPlayers; p++) {
      if (p === this.player) continue;
      if (this.roster[p] != null || (this.stats && this.stats.lastRemoteFrame >= 0 && this.remoteReady[p])) {
        seats.push(p);
      }
    }
    return seats;
  }

  /** 到场席位的连续确认前沿；无网/1v1 回退到全部席位（兼容旧单测）。 */
  _confirmedThroughActive() {
    const seats = this._confirmedSeats();
    return seats ? this.buffer.confirmedThrough(seats) : this.buffer.confirmedThroughAllRemotes();
  }

  /**
   * 3N：各类帧前沿快照，对齐 eagler rollback.md 的分工：
   * 本地采样 / 模拟 / 远端实际 / 预测 / 输出提交，各自独立，不互相冒充。
   */
  getFrontiers() {
    const s = this.clock.snapshot(this.stats.frames);
    const playFrame = this.lastCollect
      ? this.lastCollect.frame : this.clock.playFrame(this.stats.frames);
    const netTiming = (this.net && typeof this.net.getTiming === 'function')
      ? this.net.getTiming() : {};
    const confirmedAll = this._confirmedThroughActive();
    return {
      localSample: this.stats.frames | 0,
      simulated: playFrame,
      remoteActual: confirmedAll + 1,
      predictedFrom: this.buffer.predictedFrontier(playFrame),
      confirmedByPlayer: s.confirmed ? s.confirmed.slice() : [],
      confirmedThroughAllRemotes: confirmedAll,
      acknowledgedLocal: this.buffer.acknowledgedLocalThroughAllRemotes(netTiming.remoteAck),
      outputCommit: this.output.committedThrough,
      outputPending: this.output.events.length,
    };
  }

  /**
   * 是否因预测前沿过深而停帧（STALL）。
   * 只在真实联机（有 net、且对端确实发过输入）时启用：
   *   - 单机 / 无网 / 对端还没发首帧：返回 false，绝不停帧（兼容既有 e2e/单测）；
   *   - 联机：确认前沿 = min(各远端 confirmed)，playFrame = f - delay；
   *     若 playFrame - confirmedAll > maxFrames，说明本地在过深预测上跑，停帧等真值。
   */
  _shouldStall(wallFrame) {
    const sg = this.stallGate;
    if (!sg || !sg.enabled) return false;
    const net = this.net;
    if (!net || !net.ready) return false;                 // 无真实传输 → 不门控
    if (!(this.stats && this.stats.recv > 0)) return false; // 对端还没发过输入 → 不门控
    const playFrame = this.lastCollect
      ? this.lastCollect.frame : this.clock.playFrame(wallFrame | 0);
    const confirmedAll = this._confirmedThroughActive();
    if (confirmedAll < 0) return false;                    // 还没确认任何帧 → 让它先跑起来
    const distance = playFrame - confirmedAll;
    return distance > sg.maxFrames;
  }

  /** 确认输入看门狗：解除武装（断链/未进局/超时后调用）。 */
  _disarmWatchdog() {
    const w = this.watchdog;
    if (!w) return;
    w.armed = false;
    w.lastConfirmedFrame = -1;
    w.lastAdvanceMs = 0;
    w.timedOut = false;
  }

  /**
   * 每逻辑帧观察「所有远端连续确认前沿」。前沿推进就重置墙钟锚点；
   * 同一前沿持续 >= timeoutMs 且链路确实开着（有真实对端发过输入）时，
   * emit('error', {message:'confirmed-timeout',...}) 一次，交上层处理。
   * 一旦触发即 disarm，避免每帧刷错误；重连/重开经 reset() 重新武装。
   */
  _observeWatchdog() {
    const w = this.watchdog;
    if (!w || !w.enabled || w.timedOut) return;
    const net = this.net;
    // 无真实传输 / 对端还没发过输入：不武装（对齐 eagler 的 Disarm 条件）。
    // Round26：链路处于恢复窗口（ICE restart / RTC 替换）时同样 Disarm —— 对齐
    // eagler SessionChannel.cpp:469 `transport_.Recovering() → watchdog.Disarm()`。
    // ICE restart 全程不置 ready=false，恢复期前沿必然停滞，若不 disarm 会误报
    // confirmed-timeout 把正在重连的对端判负。恢复结束后下一帧自动重新武装。
    const recovering = net && typeof net.isRecovering === 'function' && net.isRecovering();
    if (!net || !net.ready || recovering || !(this.stats && this.stats.recv > 0)) {
      this._disarmWatchdog();
      return;
    }
    const confirmed = this._confirmedThroughActive();
    if (confirmed < 0) { this._disarmWatchdog(); return; }
    const now = Date.now();
    if (!w.armed) {
      w.armed = true;
      w.lastConfirmedFrame = confirmed;
      w.lastAdvanceMs = now;
      return;
    }
    if (confirmed > w.lastConfirmedFrame) {
      w.lastConfirmedFrame = confirmed;
      w.lastAdvanceMs = now;
      return;
    }
    const elapsed = now >= w.lastAdvanceMs ? now - w.lastAdvanceMs : 0;
    if (elapsed >= w.timeoutMs) {
      w.timedOut = true;
      this.emit('error', {
        message: 'confirmed-timeout',
        error: `远端确认输入前沿停滞 >${w.timeoutMs}ms（frame ${confirmed}）`,
        confirmedFrame: confirmed,
        elapsedMs: elapsed,
      });
    }
  }

  /**
   * 墙钟看门狗泵：rAF 被后台节流/暂停时，stepGame 不再被调用，但远端掉线判定
   * 必须照常进行。每秒观察一次确认前沿，与逐帧观测共用同一套 armed 状态。
   */
  _armWatchdogPump() {
    if (!this.watchdog || !this.watchdog.enabled) return;
    this._stopWatchdogPump();
    this._watchdogTimer = setInterval(() => this._observeWatchdog(), 1000);
  }

  _stopWatchdogPump() {
    if (this._watchdogTimer) { clearInterval(this._watchdogTimer); this._watchdogTimer = null; }
  }

  /**
   * eagler 对齐：检查「已连续确认的输入帧被改写」的致命冲突。
   * eagler 把 peer 改动已确认输入当 SessionChannel Fail(InputConflict)，
   * BRO 此前只在 InputBuffer.stats 里计数、无人消费。这里把 InputBuffer
   * 记录的冲突事件转成 error('input-conflict')，由 eagler_adapter 上报网页层。
   * 冲突帧仍按新值入缓冲（保持原覆盖语义），但上层可据此判负/断开/重开，
   * 避免确定性与回滚建立在被篡改的未来输入之上。
   */
  _checkInputConflicts() {
    if (!this.buffer || typeof this.buffer.takeConflicts !== 'function') return;
    const conflicts = this.buffer.takeConflicts();
    if (!conflicts || !conflicts.length) return;
    for (const c of conflicts) {
      this.emit('error', {
        message: 'input-conflict',
        error: `已确认输入被改写：player ${c.player} frame ${c.frame} (${c.from}→${c.to})`,
        player: c.player, frame: c.frame, from: c.from, to: c.to,
      });
    }
  }

  /** 3N：把一项不可逆副作用按当前逻辑帧暂存，确认后才提交。 */
  pushOutput(kind, payload) {
    const f = this.lastCollect ? this.lastCollect.frame : this.clock.playFrame(this.stats.frames);
    return this.output.push(f, kind, payload);
  }

  /**
   * 审计#1：把所有席位的【真值】输入写进长归档——仅当该帧每槽都有真实字节。
   * 缺帧一律跳过（不写 0），由 onInput 收到真值后再次调用补齐。
   * fullReplay 的 rowAt() 依赖本归档，绝不能让「缺帧」冒充「合法全松手」。
   */
  _tryArchiveFrame(frame) {
    if (!this.archive) return false;
    const f = Number(frame) | 0;
    if (f < 0) return false;
    const row = new Array(this.maxPlayers);
    for (let p = 0; p < this.maxPlayers; p++) {
      const v = this.buffer.get(p, f);
      if (v === null || v === undefined) return false; // 有槽缺真值 → 整帧不入档
      row[p] = v & 0xff;
    }
    this.archive.record(f, row);
    return true;
  }

  /**
   * 每逻辑帧调一次（阶段 3E 时序版）：
   *   1. 本地按键按【墙钟帧号】入缓冲并发包；
   *   2. 远端 INPUT 到达时按【它自己的帧号】入缓冲（见 onInput）；
   *   3. 用协商好的 delay 取 playFrame = frame - delay，双端输入写回 Lua；
   *   4. 缺帧用上一帧输入预测，游戏不卡顿；真值到达时记 corrections。
   *
   * 这样两端执行的是「同一个帧号 + 同一份输入字节」，与到达时刻无关。
   */
  tick(frame) {
    const f = Number(frame) | 0;
    this.gate.lastWallFrame = Math.max(this.gate.lastWallFrame, f);
    // 运行期墙钟自适应：本帧到期时刻 + 尝试发一个 16 帧窗口样本（对齐 eagler）。
    this._pacingObserveDue(f);
    this.call('BRO_net_tick', f);
    const keys = this.getLocalKeysByte();

    // 本地输入入缓冲（即使还没连上网也能单机跑，预测逻辑一致）
    this.buffer.push(this.player, f, keys);
    this._checkInputConflicts();
    // 3X/审计#1：真值输入记入长归档——只在【所有席位真值齐备】时写完整行。
    // 旧实现把远端缺帧写成 ?? 0，把「缺帧」伪装成「全松手合法帧」，fullReplay
    // 拿它回放必然再分叉。现在缺帧一律不入档，等 onInput 真值到齐再写。
    this._tryArchiveFrame(f);
    if (this.net && this.net.ready) {
      this.net.sendInput(f, keys);
      this.stats.sent++;
    }

    // 阶段 3J：开闸前只喂输入（上面已 push/send，对端能推进 lastRemoteFrame），
    // 不 collect 写回、不喂实体、不发 POS/DIGEST、不步进——两端从同一帧起跑。
    // 默认 enabled=false，既有单测/e2e 不受影响。
    if (this.gate.enabled) {
      const waiting = this.gate.startFrame === null || f < this.gate.startFrame;
      if (waiting) {
        this.gate.gated = true;
        this.gate.blockedFrames++;
        this.stats.frames++;
        if (this._gateDirty) { this._gateDirty = false; this.emit('gate', this.getGate()); }
        return keys;
      }
      if (this.gate.gated || !this.gate.opened) {
        this.gate.gated = false;
        this.gate.opened = true;
        this.emit('gate-open', this.getGate());
      }
    }

    const col = this.clock.collect(f);
    this.lastCollect = col;
    // 性能优化：把「set_timing + 每位玩家 apply_keys_at/feed_player_key」合并为
    // 一次 evalLua。原来是 1 + 2*N 次跨 WASM 往返（4 人局 9 次，每次 bro_eval
    // 约 4.5us），现在只有 1 次。调用顺序与逐个 call() 完全一致：
    //   BRO_net_set_timing → (p=0 apply,feed) → (p=1 apply,feed) → ...
    // 3AC：从 2 人遗留改为 maxPlayers —— 4 人 Full Mesh 下 P2/P3/P4 的
    // 真值输入此前从未写进实体 p.key（col.inputs 本就覆盖 maxPlayers 槽），
    // 导致多人录像的远端槽全是 0。collect() 按 this.players=maxPlayers 生成 inputs。
    // 阶段 3H：feed_player_key 把该帧输入写进真实实体的 p.key（无实体时无副作用）；
    // 这样远端玩家用自己的 per-instance 输入表行动，本地全局 KeyState 不受污染。
    let lp = null;
    {
      const anyPredicted = col.predicted.includes(true);
      let code = 'BRO_net_set_timing(' + luaValue(this.clock.delay) + ','
        + luaValue(col.frame) + ',' + (anyPredicted ? 'true' : 'false') + ');';
      for (let p = 0; p < this.maxPlayers; p++) {
        const keys = luaValue(col.inputs[p]);
        code += 'BRO_net_apply_keys_at(' + p + ',' + luaValue(col.frame) + ','
          + keys + ',' + luaValue(col.predicted[p]) + ');';
        code += 'BRO_net_feed_player_key(' + p + ',' + keys + ');';
      }
      // 阶段 3G：把本机坐标读取也折进同一次往返（原本 getLocalPos 是一次独立
      // jsonCall ≈ 6.3us），回来后直接 JSON.parse。读取点与旧代码一致：
      // BRO_net_tick 之后、bro_frame(advance) 之前。
      if (this.posSync) {
        code += 'return BRO_net_local_pos();';
      } else {
        code += 'return 1;';
      }
      const result = this.evalLua(code);
      if (this.posSync) {
        lp = JSON.parse(result);
        this.localPos = lp;
      }
    }

    // 阶段 3G：POS 帧发对端；步进远端代理插值。
    if (this.posSync) {
      if (lp && lp.ready && this.net && this.net.ready && typeof this.net.sendPos === 'function') {
        this.net.sendPos(col.frame, lp.x, lp.y);
      }
      this.call('BRO_net_step_entities', this.posAlpha);
    }

    // 阶段 3I：采样本逻辑帧状态摘要 → 发对端（写入 Lua 本地表）。
    // 采样在输入写回之后，反映「本帧将执行的状态」；两端同帧号同输入时应相等。
    if (this.digestSync) this.sampleDigest(col.frame);
    // 3K：保存点与摘要一致（输入已写回、引擎尚未推进），便于同帧校验。
    this.rollback.save(col.frame);
    // 3N：不可逆输出只提交到「到场席位确认 ∧ 已模拟」水位，其余留待确认。
    // 缺席席位不参与——否则它的 0 哨兵会把输出提交永久钉死、240 帧后静默丢弃。
    this.output.commitThrough(this._confirmedThroughActive(), col.frame);
    this.output.trim(col.frame);

    this.stats.frames++;
    if (this._timingDirty) { this._timingDirty = false; this.emit('timing', this.getTiming()); }
    return keys;
  }

  /**
   * 阶段 3I：计算并登记某逻辑帧的本地状态摘要，发给对端。
   * hash 由 WASM 侧按对象/var 加权累加生成（稳定、跨实例一致、顺序无关）。
   * 返回 hash 数字。
   * #38：摘要已改成纯整数，这里也只剩一次数值 call；帧数走数字 getter，
   * 不再每个逻辑帧做一次 Lua→JSON→JSON.parse（旧实现是「越玩越卡」的一半）。
   */
  sampleDigest(frame) {
    const f = Number(frame) | 0;
    if (f < 0) return 0;
    // 性能优化：frame_digest + digest_local_frames 原本是两次跨 WASM 往返。
    // 合成一次 evalLua：要发包时返回 "hash,frames"，否则只返回 "hash"。
    // frame_digest 无论是否发包都要执行（登记本地摘要供回滚/对账用）。
    const sending = this.net && this.net.ready && typeof this.net.sendDigest === 'function';
    const code = sending
      ? 'local h=BRO_net_frame_digest(' + luaValue(f) + ');return tostring(h)..","..tostring(BRO_net_digest_local_frames())'
      : 'return tostring(BRO_net_frame_digest(' + luaValue(f) + '))';
    const out = this.evalLua(code);
    let hash, frames = 0;
    if (sending) {
      const comma = out.indexOf(',');
      hash = Number(comma >= 0 ? out.slice(0, comma) : out) >>> 0;
      if (comma >= 0) frames = Number(out.slice(comma + 1)) || 0;
    } else {
      hash = Number(out) >>> 0;
    }
    this._lastDigest = { frame: f, hash };
    if (sending) this.net.sendDigest(f, hash, frames);
    return hash;
  }

  /** 阶段 3I：读对账结果 {checked,mismatched,firstFrame,recent}。 */
  getDivergence() {
    return this.jsonCall('BRO_net_divergence');
  }

  /** 3O：强制刷新当前 ICE 路径（direct / turn）并回写缓存。 */
  async getRoute() {
    if (this.net && typeof this.net.getRoute === 'function') return this.net.getRoute();
    return { path: 'unknown', mode: 'offline', rtt: null };
  }

  // ---- 开局选路测量（阶段 3P） -------------------------------------------
  /**
   * 「联机开始后卡在加载界面一会做延迟判定选路」的正式入口。
   * 在 count 个间隔里密集 PING 测 RTT/丢包，交给 RouteSelector 评分，
   * 得到 direct/turn 决策。测量期网页不应推进游戏（保持在加载界面）；
   * 测完 emit('route-survey', report)，由调用方据此选路/设延迟/开跑。
   *
   * opts 透传给 NetPeer.runRouteSurvey；额外：
   *   applyDelay 测完是否按 p50 自动设输入延迟（默认 true，仅 host 生效）。
   * 返回 survey 报告（或 null：连接未就绪）。
   */
  async beginRouteSurvey(opts = {}) {
    // Round33：每次发起 survey 都推进 generation；reset() 也会 +1。
    // 在途的旧 survey 晚到时凭 gen 判定为陈旧，直接返回 null（不写回、不 emit、
    // 不折算 D/P），避免 rematch 复用同一 multi 时用旧 session 契约污染新会话。
    const gen = ++this._surveyGen;
    this.routeSurvey = {
      active: true, startedAt: Date.now(), progress: null,
      lastReport: this.routeSurvey ? this.routeSurvey.lastReport : null,
    };
    this.emit('route-survey', { status: 'start', at: this.routeSurvey.startedAt });
    if (!this.net || typeof this.net.runRouteSurvey !== 'function') {
      this.routeSurvey.active = false;
      const empty = { path: 'unknown', reason: 'no-transport', samples: 0 };
      this.routeSurvey.lastReport = empty;
      this.emit('route-survey', { status: 'done', report: empty });
      return empty;
    }
    const report = await this.net.runRouteSurvey({
      count: opts.count, intervalMs: opts.intervalMs, timeoutMs: opts.timeoutMs,
      selectorOpts: opts.selectorOpts,
      onProgress: (done, total, metrics, rtt, player) => {
        if (gen !== this._surveyGen) return; // 陈旧 survey 的进度也不写回
        this.routeSurvey.progress = { done, total, metrics, rtt, player };
        this.emit('route-survey', { status: 'progress', done, total, metrics, rtt, player });
      },
    });
    // await 返回后先校验令牌：reset()/新 survey 已把本次作废时，
    // 绝不能让旧报告落到新会话的 routeSurvey / D-P 提交上。
    if (gen !== this._surveyGen) return null;
    this.routeSurvey.active = false;
    this.routeSurvey.finishedAt = Date.now();
    this.routeSurvey.lastReport = report;
    if (report && opts.applyDelay !== false && this.role === 'host' && report.rtt50 != null) {
      // 用 p50 的一半折算帧数（对齐 autoDelay 的 suggestedDelay 口径）。
      const frames = Math.max(2, Math.ceil((report.rtt50 / 2) / (1000 / 60)) + 1);
      this.setDelay(frames);
    }
    this.emit('route-survey', { status: 'done', report });
    return report;
  }

  /** 把 RTT survey 报告折算为 D/P（对齐 eagler computeDelayProbe）。 */
  computeDelayProbe(report, opts = {}) {
    if (typeof NetPeer.computeDelayProbe === 'function') {
      return NetPeer.computeDelayProbe(report, opts);
    }
    return null;
  }

  /** 读取最近一次选路测量状态（给网页 HUD）。 */
  getRouteSurvey() {
    const netSurvey = this.net && this.net.route ? this.net.route.lastSurvey : null;
    return {
      active: !!(this.routeSurvey && this.routeSurvey.active),
      startedAt: this.routeSurvey ? this.routeSurvey.startedAt : null,
      finishedAt: this.routeSurvey ? this.routeSurvey.finishedAt : null,
      progress: this.routeSurvey ? this.routeSurvey.progress : null,
      report: (this.routeSurvey && this.routeSurvey.lastReport) || netSurvey || null,
    };
  }

  /**
   * 把测量决策落到实际路径：decision=turn 时若当前不是 TURN 则触发回退；
   * 结果写回 net.route。返回 { applied, from, to }。
   */
  applyRouteDecision(report) {
    const r = report || (this.routeSurvey && this.routeSurvey.lastReport);
    const net = this.net;
    if (!r || !r.path || !net) return { applied: false, reason: 'no-report' };
    const cur = (net.getRouteSnapshot ? net.getRouteSnapshot().path : net.route && net.route.path) || 'unknown';
    if (typeof net.applySurveyRoute === 'function') {
      // 3U：mesh 多链路报告带 perPeer —— 每条链路按自己的测量决策落路，
      // 而不是把聚合 path 广播给所有人（P0-P1 直连 / P0-P2 TURN 可并存）。
      // 1v1 报告无 perPeer，仍传单 path，NetPeer 行为零改动。
      let want = r.path;
      if (r.perPeer && typeof r.perPeer === 'object') {
        const byPlayer = {};
        for (const [player, sub] of Object.entries(r.perPeer)) {
          if (sub && sub.path) byPlayer[player] = sub.path;
        }
        if (Object.keys(byPlayer).length) want = byPlayer;
      }
      const ok = net.applySurveyRoute(want);
      return { applied: ok, from: cur, to: want,
        perPeer: r.perPeer ? Object.fromEntries(
          Object.entries(r.perPeer).map(([p, sub]) => [p, sub && sub.path])) : undefined,
        reason: ok ? 'survey-switch' : (net.routeLocked ? 'route-locked' : 'already-or-unsupported') };
    }
    // 兼容老 NetPeer（无 applySurveyRoute）：仅记录建议，不重建。
    return { applied: false, from: cur, to: r.path, reason: 'no-apply-api' };
  }

  // ---- 持续质量监控 / 换路交接（阶段 3Q） --------------------------------
  /**
   * 启用对局期持续选路监控。默认 opt-in 关闭。
   *   autoSwitch=true 时 host 在质量持续劣化过保护期后自动发起换路交接；
   *   否则只 emit('route-quality') 建议，由网页决定要不要 armRouteSwitch()。
   */
  armRouteMonitor(opts = {}) {
    if (!this.net || typeof this.net.armRouteMonitor !== 'function') return null;
    const snap = this.net.armRouteMonitor(opts);
    this._routeMonitorArmed = true;
    this.emit('route-quality', { status: 'armed', monitor: snap });
    return snap;
  }

  stopRouteMonitor() {
    if (this.net && typeof this.net.stopRouteMonitor === 'function') this.net.stopRouteMonitor();
    this._routeMonitorArmed = false;
    this.emit('route-quality', { status: 'stopped' });
  }

  /** 读监控 + 交接状态（给 HUD/单测）。 */
  getRouteMonitor() {
    if (!this.net || typeof this.net.getRouteMonitor !== 'function') return null;
    return this.net.getRouteMonitor();
  }

  /** 手动发起一次换路交接（host）。switchFrame 省略时自动取留白帧。 */
  armRouteSwitch(targetPath, switchFrame) {
    if (!this.net || typeof this.net.proposeRouteSwitch !== 'function') return null;
    const msg = this.net.proposeRouteSwitch(targetPath, switchFrame);
    this.emit('route-handoff', { status: 'proposed', msg });
    return msg;
  }

  /** 网页 UI 读当前时序：RTT、延迟、确认帧、预测/修正次数、逐帧指纹。 */
  getTiming() {
    const t = (this.net && typeof this.net.getTiming === 'function')
      ? this.net.getTiming() : { rtt: null, samples: 0, remoteAck: -1, suggestedDelay: 2 };
    const s = this.clock.snapshot(this.stats.frames);
    const playFrame = this.lastCollect ? this.lastCollect.frame : this.clock.playFrame(this.stats.frames);
    return {
      ...t,
      delay: this.clock.delay,
      playFrame,
      nextPlayFrame: this.clock.playFrame(this.clock.lastWallFrame + 1),
      confirmed: s.confirmed,
      pending: s.pending,
      predicted: s.predicted,
      corrections: s.corrections,
      conflicts: s.conflicts,
      pushed: s.pushed,
      inputDigest: this.buffer.digest(playFrame),
      lastPredicted: this.lastCollect ? this.lastCollect.predicted : [false, false],
      posSync: this.posSync,
      remotePosCount: this._remotePosCount,
      localPos: this.localPos,
      realEntities: this._realEntityFlags(),
      digest: this.getDivergence(),
      lastDigest: this._lastDigest,
      gate: this.getGate(),
      frontiers: this.getFrontiers(),
      rollback: this.rollback ? this.getRollback() : null,
      routeMonitor: this.getRouteMonitor(),
    };
  }

  /** 阶段 3H：两槽位是否有真实实体（供 UI/HUD 显示 co-op 状态）。 */
  _realEntityFlags() {
    const out = {};
    for (let p = 0; p < 2; p++) {
      try { out[p] = !!this.jsonCall('BRO_net_player_info', p).real; }
      catch { out[p] = false; }
    }
    return out;
  }

  /**
   * 设置输入延迟帧数。host 调用会广播给 client，确保两端一致；
   * client 只接受 host 下发的 TIMING，避免两端各自算导致帧号错位。
   */
  setDelay(n) {
    const v = this.clock.setDelay(n);
    this.call('BRO_net_set_timing', this.clock.delay,
      this.lastCollect ? this.lastCollect.frame : 0, false);
    if (v && this.role === 'host' && this.net && typeof this.net.sendTiming === 'function') {
      this.net.sendTiming(this.clock.delay);
    }
    this.emit('timing', this.getTiming());
    return this.clock.delay;
  }

  /** 用测得的 RTT 给出建议延迟（host 调用后广播）。 */
  autoDelay() {
    const t = (this.net && typeof this.net.getTiming === 'function') ? this.net.getTiming() : null;
    if (!t || t.suggestedDelay === undefined) return this.clock.delay;
    return this.setDelay(t.suggestedDelay);
  }

  // ---- 连接 --------------------------------------------------------------
  _broadcastLoadout() {
    if (!this.net || !this.net.ready) return;
    const s = this.getState();
    this.net.sendLoadout({
      player: this.player,
      slot: this.player,
      character: s.loadouts[String(this.player)].char,
      systems: s.loadouts[String(this.player)].systems,
      index: s.loadouts[String(this.player)].index,
      stage: s.stage,
      seed: s.seed,
    });
  }

  async connect() {
    if (this.net) return this.net;
    const opts = { role: this.role, room: this.room, player: this.player,
      maxPlayers: this.maxPlayers,
      signal: this.signal, iceServers: [...this.iceServers, ...this.turnServers],
      preferTurn: this.preferTurn };
    if (this.maxPlayers > 2) {
      // 3T：跨机 3~4 人 → Full Mesh（每对一条 DC）。链路按信令 roster 增量配置，
      // 实际协商延后到 startNet()（网页在 joined/peer 时机调用）。
      this.mesh = this.meshFactory
        ? this.meshFactory({ ...opts, maxPlayers: this.maxPlayers })
        : new NetMesh({ ...opts, maxPlayers: this.maxPlayers });
      this.net = this.mesh;
      this._wireRosterSignal();
    } else {
      this.net = this.netFactory ? this.netFactory(opts) : new NetPeer(opts);
    }
    this._wireNet();
    return this.net;
  }

  /** 3T：信令系统消息（peer/joined/leave）驱动 mesh 席位编排。 */
  _wireRosterSignal() {
    if (!this.signal || typeof this.signal.onMessage !== 'function' || this._rosterWired) return;
    this._rosterWired = true;
    this.signal.onMessage((m) => {
      if (!m || !this.mesh || (m.room && m.room !== this.room)) return;
      let kind = m.kind;
      let roster = Array.isArray(m.roster) ? m.roster.slice() : null;

      // eagler relay 控制面用 type 字段（与 BRO 自有信令的 kind 不同），且
      // peers 消息带的是 peers 数组而非 roster；peer-join / peer-disconnected
      // 是增量事件，维护一个本地 roster 缓存再喂给 mesh.configure。
      if (!kind && m.type === 'peers' && Array.isArray(m.peers)) {
        kind = 'joined';
        roster = m.peers.slice();
      } else if (!kind && m.type === 'peer-join' && Number.isInteger(Number(m.player))) {
        kind = 'joined';
        const base = Array.isArray(this._relayRoster) ? this._relayRoster.slice() : [];
        const p = Number(m.player);
        if (!base.includes(p)) base.push(p);
        roster = base;
      } else if (!kind && m.type === 'peer-disconnected' && Number.isInteger(Number(m.from))) {
        kind = 'leave';
        const base = Array.isArray(this._relayRoster) ? this._relayRoster.slice() : [];
        const p = Number(m.from);
        roster = base.filter((x) => Number(x) !== p);
      }

      if (kind !== 'peer' && kind !== 'joined' && kind !== 'leave') return;
      if (roster) this._relayRoster = roster.slice();
      this.mesh.configure(Array.isArray(roster) ? roster : []);
      this.emit('roster-signal', { kind, from: m.from, roster: this.mesh.getPlayers() });
      if (this._meshStartRequested && !this._meshStarted && this.mesh.peerCount > 0) {
        this._startMesh().catch((e) => this.emit('error', 'mesh start: ' + e.message));
      }
    });
  }

  /** 3T：roster 到达且 startNet() 已请求后，真正启动全部链路。 */
  async _startMesh() {
    if (!this.mesh || this._meshStarted) return this.net;
    this._meshStarted = true;
    const r = await this.mesh.start();
    this.mesh.startHeartbeat(1000);
    this.mesh.onQuality((ev) => this.emit('route-quality', { status: 'evaluate', ...ev }));
    this.mesh.onHandoff((snap) => this.emit('route-handoff', { status: 'update', snapshot: snap }));
    if (this.role === 'host') this.mesh.sendTiming(this.clock.delay);
    this.emit('open', { player: this.player, room: this.room, mesh: true, peers: this.mesh.getPlayers() });
    this._broadcastLoadout();
    if (this.role === 'host') this.mesh.sendSeed(this.getState().seed);
    return r;
  }

  /** 传输层回调接线：1v1 与 mesh 共用（NetMesh 对外接口与 NetPeer 同形）。 */
  _wireNet() {
    // 对齐 eagler：当前 DC 被对端关闭 → 房间快速判负/退回，而不是干等看门狗。
    // NetPeer/NetMesh 都把 onstate 的 'peer-disconnected' 透传到这里（换路/主动
    // 关闭产生的陈旧 DC 事件已被 netcode 用 dc!==ch 判据挡掉）。
    // NetPeer 的 onstate 是按需调用的普通属性（未在构造器声明），NetMesh 则是
    // setter（会把回调广播到各 peer）——两者都可直接赋值，故不做 'in' 判断。
    this.net.onstate = (state, remote, reason) => {
      if (state === 'peer-disconnected') {
        this.emit('error', { message: 'peer-disconnected', player: remote });
      } else if (state === 'peer-failed') {
        // 对齐 eagler fail()：本端判定该 peer 不可恢复（ICE restart 用尽 / G1 失败或超时），
        // 已停止所有恢复定时器。上报网页层判负/退回房间，避免静默挂死。
        // mesh 下 remote 是该 peer 席位；1v1 为 NetPeer.remotePlayer。
        this.emit('error', { message: 'peer-failed', player: remote, reason });
      } else if (state === 'route-handoff-timeout') {
        // 换路交接 7s 未收到对端 commit：复位后允许后续换路重试，上报网页层。
        this.emit('error', { message: 'route-handoff-timeout' });
      }
    };
    this.net.onOpen(() => {
      this.emit('open', { player: this.player, room: this.room });
      this._broadcastLoadout();
      if (this.role === 'host') this.net.sendSeed(this.getState().seed);
    });

    this.net.onLoadout((who, text) => {
      let obj;
      try { obj = JSON.parse(text); } catch { this.emit('error', 'bad loadout json'); return; }
      if (obj && obj.character) {
        // 3BC：Lua 侧空表经 Serialize 变成 {} —— 不能直接 .map，非数组按空处理。
        const systems = Array.isArray(obj.systems) ? obj.systems.map(Number) : [];
        this.call('BRO_net_set_loadout', who, obj.character, systems, obj.index || 1);
      }
      this.roster[who] = obj;
      // Round3 发现4：seed 只认 host 席位(0)。3~4 人下若接受任意 peer 的
      // loadout.seed，第二/第三位玩家可改写 lstg.var.ran_seed，让弹幕 RNG
      // 两端分叉。host 另有 sendSeed 权威通道，这里只补一层保险。
      if (obj && obj.seed !== undefined && (who | 0) === 0) {
        this.call('BRO_net_set_seed', Number(obj.seed) | 0);
      }
      if (obj && obj.stage) this.call('BRO_net_set_slot', this.player); // 刷新本地应用
      this.emit('roster', { player: who, loadout: obj, roster: this.roster });
      this.emit('state', this.getState());
    });

    this.net.onReady((who, text) => {
      let obj = {};
      try { obj = JSON.parse(text); } catch { /* ignore */ }
      this.remoteReady[who] = !!obj.ready;
      this.emit('ready', { player: who, ready: this.remoteReady[who] });
    });

    this.net.onInput((frame, who, keys) => {
      // 运行期墙钟自适应：记录该帧真实到达时刻（重传/回滚不改）。
      this._pacingObserveArrival(who, frame);
      // 按帧号入缓冲，不按到达顺序直接写 KeyState —— 这是帧同步的核心。
      this.buffer.push(who, frame, keys);
      this._checkInputConflicts();
      // M-1：远端真值到达后回填长归档。旧实现用 0 填尚未到达的槽，把「缺帧」
      // 伪装成「合法全松手」——completeRange 只查帧存在即放行，fullReplay 的
      // rowAt 又直接采信，窄窗口内会用 0 代替对方真实按键重放。改为复用
      // _tryArchiveFrame：只有所有席位真值齐备（buffer.get 非 null）才写整行，
      // 缺帧宁可不入档，等最后一位真值到达再补齐。
      this._tryArchiveFrame(frame);
      this.stats.recv++;
      this.stats.lastRemoteFrame = frame;
      this.emit('input', { frame, player: who, keys,
        decoded: byteToKeyState(keys) });
    });

    if (typeof this.net.onAck === 'function') {
      this.net.onAck((frame) => {
        this._timingDirty = true;
        this.emit('ack', { frame, remoteAck: this.net.remoteAck });
      });
    }
    if (typeof this.net.onTiming === 'function') {
      this.net.onTiming((delay) => {
        // client 采纳 host 下发的统一延迟，不自己改。
        if (this.role !== 'host') this.clock.setDelay(delay);
        this.emit('timing', this.getTiming());
      });
    }

    if (typeof this.net.onPos === 'function') {
      this.net.onPos((frame, who, x, y) => {
        // 对端 player 世界坐标 → 写远端代理目标；x/y 由 tick 里的 step 插值逼近。
        this.setPlayerTarget(who, x, y, frame);
        this._remotePosCount++;
        // 性能：getPlayers() 要 Serialize 整张玩家表（实测 ~22us/包）。这份快照只服务
        // 'players' 诊断事件；生产（eagler_adapter）只订阅 'input'，无人订阅时不再白算。
        const payload = { frame, player: who, x, y };
        if ((this._listeners.get('players') || []).length > 0) payload.players = this.getPlayers();
        this.emit('players', payload);
      });
    }

    if (typeof this.net.onGate === 'function') {
      this.net.onGate((startFrame, who) => {
        // 阶段 3J：client 采纳 host 下发的共同起跑帧号。
        // 只有已 armGate 的实例才生效，避免影响未启用栅栏的既有页面。
        if (this.role === 'host' || !this.gate.enabled) return;
        if (this.gate.startFrame !== startFrame) {
          this.gate.startFrame = startFrame >>> 0;
          this._gateDirty = true;
          this.emit('gate', this.getGate());
        }
      });
    }

    // ---- SessionGate 握手（对齐 eagler Hello/Ready + 双向契约校验） ----
    if (typeof this.net.onSession === 'function') {
      this.net.onSession((msg, who) => {
        if (!msg || typeof msg !== 'object') return;
        // boss-clear 是游戏逻辑事件，必须穿过 SessionGate enabled 守卫。
        if (msg.kind !== 'boss-clear' && !this.sessionGate.enabled) return;
        this._onSessionMessage(msg, who);
      });
    }

    // ---- 暂停同步（对齐 eagler net-pause）：对端暂停→本端停帧步进 ----
    if (typeof this.net.onPause === 'function') {
      this.net.onPause((paused, frame, who) => {
        if (!this.pauseSync.enabled) return;
        const wasPaused = this.isPaused();
        this.pauseSync.remotePaused = !!paused;
        this.pauseSync.lastRemotePauseFrame = frame | 0;
        const nowPaused = this.isPaused();
        if (wasPaused !== nowPaused) {
          this.pauseSync.frozenFrames = 0;
          this.emit('pause-sync', { paused: nowPaused, by: who, frame: frame | 0 });
        }
        // 注意：不镜像 Lua pause_menu 到对端。若在此 FlyIn/FlyOut，本机
        // _pollLocalPause 会把镜像出来的菜单误判为「本地暂停」再广播回去，
        // 形成反馈环（一端恢复后另一端卡在暂停）。锁步只需冻结帧步进，
        // 暂停菜单保持各端本地显示即可。
      });
    }

    // ---- 运行期墙钟自适应（对齐 eagler AdonisPhase）：对端 16 帧窗口样本 ----
    if (typeof this.net.onPacing === 'function') {
      this.net.onPacing((sample, who) => this._pacingReceive(sample, who));
    }

    if (typeof this.net.onDigest === 'function') {
      this.net.onDigest((frame, who, hash, objCount) => {
        // 对端同帧状态摘要 → 写 Lua；随后对账（只有双方都有的帧才计入）。
        const f = Number(frame) | 0;
        const h = hash >>> 0;
        this.call('BRO_net_peer_digest', f, h);
        this._remoteDigests.set(f, h);
        // 与 Lua 对端摘要表同界（DIGEST_KEEP=320，multiplayer.lua:1226）：
        // 旧帧已被 Lua 环形淘汰，镜像里再留既无用又让 Map 整局线性增长。
        if (this._remoteDigests.size > DIGEST_KEEP) {
          const cutoff = f - DIGEST_KEEP;
          for (const k of this._remoteDigests.keys()) {
            if (k <= cutoff) this._remoteDigests.delete(k);
          }
        }
        this.emit('digest', { frame: f, player: who, hash: h, objCount });
        // 本地手感优先（对齐 eagler 输入确认前沿）：DIGEST 只做「远端状态检测」，
        // 默认绝不因分叉触发本地回滚。reactToDivergence 关闭时连回滚队列都不入，
        // 避免无谓累积/future 缓冲/requeue 的死开销；诊断 UI 的 divergence 统计
        // 仍照常工作（见下方 getDivergence 分支），只是不再牵动本地引擎。
        // 仅显式开启 reactToDivergence 时才把分叉帧喂给回滚决策（调试/对照用）。
        if (this.reactToDivergence) {
          const localRaw = Number(this.call('BRO_net_local_digest', f));
          if (localRaw >= 0 && h !== (localRaw >>> 0) && !this._divergenceAttempted.has(f)) {
            this._divergenceAttempted.add(f);
            this._divergenceEvents.push({ kind: 'digest', frame: f, local: localRaw >>> 0, remote: h });
          }
        }
        // 性能：getDivergence() 每次 pairs(320) + sort + Serialize（实测 ~118us/包），
        // 这是每帧每包一次。分叉判定已在上面用 BRO_net_local_digest O(1) 完成并入
        // 回滚队列；这里的全表对账只为 'divergence' 诊断 UI 用——生产
        // （eagler_adapter）只订阅 'input'，无人订阅时不再白算这 118us。
        if ((this._listeners.get('divergence') || []).length > 0) {
          const d = this.getDivergence();
          if (d.mismatched > 0 && !this._divergenceSeen) {
            this._divergenceSeen = true;
            this.emit('divergence', d);
          } else if (d.mismatched === 0) {
            this._divergenceSeen = false;
          }
        }
      });
    }

  }

  /** 真正启动 WebRTC 协商；网页在信令 joined/peer 时机调用 */
  async startNet() {
    if (!this.net) await this.connect();
    if (this.mesh) {
      // mesh 必须等 roster 才知道连谁；这里只记请求，
      // 由 _wireRosterSignal 在 roster 到达时调 _startMesh()。
      this._meshStartRequested = true;
      if (this.mesh.peerCount > 0) return this._startMesh();
      return null;
    }
    const r = await this.net.start();
    // 心跳只用于 RTT 采样；开局前由 host 下发统一延迟，保证两端 playFrame 一致。
    if (typeof this.net.startHeartbeat === 'function') this.net.startHeartbeat(1000);
    // 确认输入看门狗墙钟泵：rAF 被后台节流时仍能发现远端确认停滞。
    this._armWatchdogPump();
    // 3Q：持续质量监控 / 换路交接事件转发给网页（默认 net 未 arm，不会触发）。
    if (typeof this.net.onQuality === 'function') {
      this.net.onQuality((ev) => this.emit('route-quality', { status: 'evaluate', ...ev }));
    }
    if (typeof this.net.onHandoff === 'function') {
      this.net.onHandoff((snap) => this.emit('route-handoff', { status: 'update', snapshot: snap }));
    }
    if (this.role === 'host' && typeof this.net.sendTiming === 'function') {
      this.net.sendTiming(this.clock.delay);
    }
    return r;
  }

  sendReady(ready = true) { return this.net ? this.net.sendReady(ready) : false; }

  disconnect() {
    if (!this.net) return false;
    this._disarmWatchdog();
    this._stopWatchdogPump();
    if (typeof this.net.stopHeartbeat === 'function') this.net.stopHeartbeat();
    this.net.close();
    this.net = null;
    this.mesh = null;
    this._meshStarted = false;
    this._meshStartRequested = false;
    this.emit('close', {});
    return true;
  }
}

export { KEY_BIT, keyStateToByte, byteToKeyState, MSG };
