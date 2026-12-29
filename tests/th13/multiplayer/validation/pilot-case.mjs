import {webcrypto} from 'node:crypto';
import {installPilot} from './formal-pilot.mjs';

export async function decide({bytes = new Uint8Array(), trance = false, dialogue = false, until = 3, empty = false, runMode = 1, pause = {screen:0}, title = {}, saved = false} = {}) {
  const previousDocument = globalThis.document, jobs = [], keys = [], frames = [];
  let clock = 1;
  const probe = new Int32Array(32);
  probe[0] = runMode; probe[2] = 1; probe[5] = 1;
  const seat = {seat: 0, character: 1, x: 0, y: 400, phase: 1, phase_frame: 40,
    invulnerable: 0, dead: 0, ghost: 0, seat_count: 1, extra_lives: 1, bombs: 1, power: 400};
  const hazards = {dialogue, boss_main_serial: 1,
    enemies: [{serial: 1, dead: false, flags: 0x22, body_invulnerable: 0,
      x: 0, y: 100, dx: 0, dy: 0, width: 1, height: 1, angle: 0, life: 1}],
    bullets: [{alive: true, collision_ready: true, flags: 18, scale: 1,
      width: 8, height: 8, x: -5, y: 400, vx: 0, vy: 0}], items: [], spirits: []};
  if (empty) hazards.bullets = [];
  const module = {
    FS: {readFile: () => bytes, readdir: () => saved ? ["th13mp_01.rpy"] : []},
    HEAP32: probe, HEAPU32: new Uint32Array(32), UTF8ToString: value => value,
    onGameFrame() {},
    _th13_frame: () => clock, _th13_probe_state: () => 0,
    _th13_mp_rollback_status: () => 0,
    _th13_debug_mp_net_state: () => JSON.stringify({simulating: false, capture_frame: clock}),
    _th13_debug_pause_state: () => JSON.stringify(pause),
    _th13_debug_pending: () => JSON.stringify(title),
    _th13_debug_mp_seat_state: () => JSON.stringify(seat),
    _th13_debug_mp_hazards: () => JSON.stringify(hazards),
    _th13_debug_mp_trance_state: () => JSON.stringify({active: +trance, slot: 0, owner: -1}),
    _th13_debug_mp_laser_contact: () => 0,
    _th13_key: (...args) => keys.push(args),
  };
  const window = {Module: module, crypto: {subtle: {digest(...args) {
    const promise = webcrypto.subtle.digest(...args);
    jobs.push(promise);
    return promise;
  }}}};
  globalThis.document = {querySelector: () => ({contentWindow: window})};
  try {
    const install = (0, eval)("(" + String(installPilot) + ")");
    install({seat: 0});
    const initial={mask:window.__pilot.mask,keys:structuredClone(keys)};
    ++clock; module.onGameFrame(true, 0, 1); frames.push({clock, mask:window.__pilot.mask});
    await Promise.all(jobs);
    ++clock; module.onGameFrame(true, 0, 1); frames.push({clock, mask:window.__pilot.mask});
    while(clock < until) { ++clock; module.onGameFrame(true, 0, 1); frames.push({clock, mask:window.__pilot.mask}); }
    return {state: window.__pilot, keys, frames, initial};
  } finally {
    globalThis.document = previousDocument;
  }
}
