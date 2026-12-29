// Legacy browser input for runtimes without NativeTouch.
import {touchMovementUsesJoystick, type TouchMovementMode} from '../../src/launcher/game-preferences.mts';
/** Original .34 travel and .16 radial dead-zone; native adapters own thresholds. */
export function bindPlayerJoystick({element, knob, allowed, movement, axes, flush}: {
  element: HTMLElement; knob: HTMLElement; allowed(): boolean; movement(): TouchMovementMode;
  axes(x: number, y: number): void; flush(): void;
}) {
  let pointer: number | null = null;
  let lastX = 0, lastY = 0;
  const cleanup: (() => void)[] = [];
  function on(type: 'pointerdown' | 'pointermove' | 'pointerleave', listener: (event: PointerEvent) => void) {
    element.addEventListener(type, listener);
    cleanup.push(() => element.removeEventListener(type, listener));
  }
  function reset(sync = true) {
    if (pointer === null) return;
    const released = pointer;
    pointer = null;
    if (element.hasPointerCapture(released)) element.releasePointerCapture(released);
    lastX = lastY = 0;
    axes(0, 0);
    knob.style.transform = 'translate(-50%,-50%)';
    element.classList.remove('active');
    if (sync) flush();
  }
  function update(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    const rect = element.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    const maxTravel = Math.max(1, Math.min(rect.width, rect.height) * .34);
    const dx = event.clientX - rect.left - rect.width / 2, dy = event.clientY - rect.top - rect.height / 2;
    const distance = Math.hypot(dx, dy), clamped = Math.min(distance, maxTravel);
    const ux = distance > 0 ? dx / distance : 0, uy = distance > 0 ? dy / distance : 0;
    // Pointer deltas include the parent's transform. Translate the knob in
    // local CSS pixels so a scaled joystick follows the finger just once.
    const localX = ux * clamped * (element.offsetWidth || rect.width) / rect.width;
    const localY = uy * clamped * (element.offsetHeight || rect.height) / rect.height;
    knob.style.transform = `translate(calc(-50% + ${localX}px),calc(-50% + ${localY}px))`;
    const radial = Math.min(1, distance / maxTravel), magnitude = radial <= .16 ? 0 : (radial - .16) / (1 - .16);
    const x = Math.round(ux * magnitude * 32767), y = Math.round(uy * magnitude * 32767);
    if (event.type === 'pointermove' && x === lastX && y === lastY) return;
    lastX = x; lastY = y;
    axes(x, y);
    flush();
  }
  on('pointerdown', event => {
    if (!allowed() || !touchMovementUsesJoystick(movement()) || pointer !== null) return;
    event.preventDefault(); pointer = event.pointerId; element.classList.add('active');
    try {element.setPointerCapture(event.pointerId);} catch {} update(event);
  });
  on('pointermove', event => {
    if (event.pointerId !== pointer) return;
    event.preventDefault(); update(event);
  });
  const release = (event: PointerEvent) => {if (event.pointerId === pointer) reset();};
  const document = element.ownerDocument;
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    document.addEventListener(type, release, true);
    cleanup.push(() => document.removeEventListener(type, release, true));
  }
  on('pointerleave', event => {if (!element.hasPointerCapture(event.pointerId)) release(event);});
  return {reset, dispose() {reset(false); for (const off of cleanup) off();}};
}
