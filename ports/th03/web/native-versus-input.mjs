// The native entry splash and WIN dialogue only read the shared system word.
// Both seats may dismiss them, but the selection, battle and pause controls
// must keep their existing seat ownership.
export function versusSystemInput(scene, inputs, lanes, sharedIntermission = true) {
  const shared = sharedIntermission && (scene === 11 || scene === 12);
  const buttons = inputs[0] | (shared ? inputs[1] : 0);
  return lanes[0] | (shared ? lanes[1] : 0) |
    (scene !== 9 && (buttons & 128) ? 0x1000 : 0) |
    (buttons & 256 ? 0x2000 : 0);
}

// Tag a dismissal at capture time: a queued WIN input can reach the
// simulation after selection starts, where only the player lanes can lock.
export function createRoomSelectionInput() {
  const confirm = 512 | 32 | 16 | 256;
  let blocked = 0;
  return (bits, scene, selectionPainted) => {
    if (scene !== 3 || !selectionPainted) {
      blocked = bits & confirm;
      if (scene === 12) return (bits & ~confirm) | (bits & confirm ? 256 : 0);
      if (scene === 3) return bits & ~confirm;
      return bits;
    }
    blocked &= bits;
    bits &= ~blocked;
    // 256 in the wire stream is reserved for queued WIN dismissals.
    return bits & 256 ? (bits & ~256) | 512 : bits;
  };
}

// A stalled simulation cannot consume controls, but a tap can start and
// finish between two ticks. Keep distinct presses, never a backlog of holds.
export function createRoomDirections() {
  const taps = [];
  let held = 0, chord = false;
  return {
    change(next) {
      if (next === held) return;
      const pressed = next & ~held;
      if (pressed) {
        // A second key pressed while the first is still down is a diagonal.
        if (chord && (next & held) === held) taps[taps.length - 1] = next;
        else {
          if (taps.length === 3) taps.shift();
          taps.push(next);
        }
      }
      chord = !!pressed;
      held = next;
    },
    sample() {
      if (taps.length <= 1) chord = false;
      return taps.shift() ?? held;
    },
    clear() {
      taps.length = 0;
      held = 0;
      chord = false;
    },
  };
}

// Warning cut-ins and extra vsyncs take network ticks without reading player
// actions. Keep one X per seat until the next gameplay tick, not until the
// player has enough gauge. The native game still decides Bomb vs Hyper.
export function createRoomBombInput(engine) {
  let pending = 0;
  return {
    capture: () => pending,
    restore(value) { pending = value; },
    clear() { pending = 0; },
    apply(lanes) {
      const pressed = (lanes[0] & 16) | ((lanes[1] & 16) << 1);
      if (!(pending | pressed)) return;
      if (engine._th03_classic_scene() !== 9 || !engine._th03_classic_surrender_allowed()) {
        pending = 0;
        return;
      }
      pending |= pressed;
      if (!engine._th03_classic_reads_controls()) {
        lanes[0] &= ~16;
        lanes[1] &= ~16;
        return;
      }
      lanes[0] |= pending & 16;
      lanes[1] |= (pending >> 1) & 16;
      pending = 0;
    },
  };
}
