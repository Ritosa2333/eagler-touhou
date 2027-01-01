import {decodeReplayBody, encodeReplay, replayUserBlock} from './replay-codec.mjs';
const schema = 'eagler-th143/motion/1';
export function readMotion(record) {
  const motions = new Map();
  for (const user of record.users || []) {
    if (user[8] !== 127) continue;
    const text = new TextDecoder().decode(user.subarray(12)).replace(/\0.*$/s, '');
    const data = JSON.parse(text); if (data.schema !== schema) continue;
    if (!Array.isArray(data.frames) || data.frames.length > record.records.length / 3) throw Error('Invalid touch replay extent');
    let last = -1;
    for (const row of data.frames) {
      if (!Array.isArray(row) || row.length !== 3 || !Number.isInteger(row[0]) || row[0] <= last || row[0] >= record.records.length / 3 || !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || Math.abs(row[1]) > 184 || row[2] < 32 || row[2] > 432) throw Error('Invalid touch replay position');
      motions.set(row[0], row.slice(1)); last = row[0];
    }
  }
  return motions;
}
export function encodeMotionReplay(body, motions) {
  const record = decodeReplayBody(body), frames = [...motions].filter(([frame]) => frame < record.records.length / 3 - 1).map(([frame, point]) => [frame, ...point]);
  return encodeReplay({...record, users: [replayUserBlock(127, JSON.stringify({schema, frames}))]});
}

export function createTouchInput({options, stageActive, pulse, focus, motion}) {
  const fingers = new Map(); let dx = 0, dy = 0, lastTap = -Infinity;
  function cancel(id) {
    const all = id === undefined, primary = all || id === fingers.keys().next().value;
    if (all) fingers.clear();
    else if (!fingers.delete(id)) return;
    if (primary) dx = dy = 0;
    lastTap = -Infinity;
    if (all || options().touchFocusMode === 'two-finger') focus(fingers.size >= 2);
  }
  return {cancel,
    event({type, action, id, x, y}) {
      const mode = type || action, config = options(); if (!config.touchEnabled || !Number.isFinite(x) || !Number.isFinite(y)) return;
      if (mode === 'cancel') {cancel(id); return;}
      if (mode === 'down') {fingers.set(id, {x, y, start: performance.now(), distance: 0, menuX:0,menuY:0});}
      else {
        const p = fingers.get(id); if (!p) return;
        if (mode === 'move') {
          const mx = (x - p.x) * 640, my = (y - p.y) * 480; p.distance += Math.hypot(mx, my);
          if(!stageActive()){
            p.menuX+=mx;p.menuY+=my;
            if(Math.max(Math.abs(p.menuX),Math.abs(p.menuY))>=32){pulse(Math.abs(p.menuX)>Math.abs(p.menuY)?p.menuX>0?'right':'left':p.menuY>0?'down':'up');p.menuX=p.menuY=0;}
          }
          if (id === fingers.keys().next().value && !config.touchMovementMode?.startsWith('joystick')) {const scale = Math.max(100, Math.min(300, config.touchSensitivity || 150)) / 100; dx += mx * scale; dy += my * scale;}
          p.x = x; p.y = y;
        } else if (mode === 'up') {
          if (p.distance < 12 && performance.now() - p.start < 300) {
            if (!stageActive()) pulse('confirm');
            else if (config.doubleTapBombEnabled && performance.now() - lastTap < 300) {pulse('bomb'); lastTap = -Infinity;}
            else lastTap = performance.now();
          }
          fingers.delete(id);
        }
      }
      if (config.touchFocusMode === 'two-finger') focus(fingers.size >= 2);
    },
    step() {
      if (!stageActive() || options().touchMovementMode?.startsWith('joystick')) {dx = dy = 0; return;}
      if (dx || dy) {motion(dx, dy, options().touchMovementMode === 'touch-unlimited' ? 1 : 0); dx = dy = 0;}
    },
  };
}
