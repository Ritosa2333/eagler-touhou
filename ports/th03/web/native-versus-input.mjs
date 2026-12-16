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
