import {touchMovementUsesJoystick, type TouchMovementMode} from '../../src/launcher/game-preferences.mts';
export const JOYSTICK_DIRECTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export function usesTh075DirectionPad(game: string | undefined, movement: TouchMovementMode) {
  return game === 'th075' && movement === 'joystick';
}
/** Original .34 travel and .16 radial dead-zone; native adapters own thresholds. */
export function bindPlayerJoystick({element, knob, allowed, movement, directionPad, axes, schedule, flush}: {
  element: HTMLElement; knob: HTMLElement; allowed(): boolean; movement(): TouchMovementMode;
  directionPad(): boolean;
  axes(x: number, y: number): void; schedule(): void; flush(): void;
}) {
  let pointer: number | null = null;
  let direction: number | null = null;
  const cleanup: (() => void)[] = [];
  function showDirection(next: number | null) {
    if (direction === next) return;
    direction = next;
    for (const sector of element.querySelectorAll('[data-joystick-direction]')) {
      sector.classList.toggle('is-active', next !== null && sector.getAttribute('data-joystick-direction') === String(next));
    }
  }
  function on(type: 'pointerdown' | 'pointermove' | 'pointerleave', listener: (event: PointerEvent) => void) {
    element.addEventListener(type, listener);
    cleanup.push(() => element.removeEventListener(type, listener));
  }
  function reset(sync = true) {
    if (pointer === null) return;
    const released = pointer;
    pointer = null;
    if (element.hasPointerCapture(released)) element.releasePointerCapture(released);
    axes(0, 0);
    showDirection(null);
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
    if (directionPad()) {
      const next = distance < Math.min(rect.width, rect.height) * .1 ? null :
        (Math.floor((Math.atan2(dy, dx) + Math.PI / 8) / (Math.PI / 4)) & 7);
      showDirection(next);
      const angle = (next ?? 0) * Math.PI / 4;
      axes(next === null ? 0 : Math.round(Math.cos(angle) * 32767) || 0, next === null ? 0 : Math.round(Math.sin(angle) * 32767) || 0);
      schedule(); return;
    }
    const ux = distance > 0 ? dx / distance : 0, uy = distance > 0 ? dy / distance : 0;
    knob.style.transform = `translate(calc(-50% + ${ux * clamped}px),calc(-50% + ${uy * clamped}px))`;
    const radial = Math.min(1, distance / maxTravel), magnitude = radial <= .16 ? 0 : (radial - .16) / (1 - .16);
    axes(Math.round(ux * magnitude * 32767), Math.round(uy * magnitude * 32767)); schedule();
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
