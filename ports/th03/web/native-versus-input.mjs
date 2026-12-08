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
