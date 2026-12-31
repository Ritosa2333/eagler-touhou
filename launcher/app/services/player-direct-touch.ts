import {isGameId, PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
import {postDirectTouch, postTouchCancel, type TouchRuntimeContext, type DirectTouchPoint} from '../../src/launcher/touch-runtime-protocol.mts';
import type {GameZoomPointerInput} from '../../src/launcher/game-zoom.mts';

function cancelsById({game}: TouchRuntimeContext) {
  if (!isGameId(game)) return false;
  const product = PRODUCT_GAMES[game];
  return 'touchCancelById' in product && product.touchCancelById;
}

export interface TouchZoomPort {
  isActive(): boolean;
  beginPointer(input: GameZoomPointerInput): unknown;
  movePointer(input: GameZoomPointerInput): unknown;
  endPointer(input: GameZoomPointerInput): unknown;
  cancelGesture(): void;
}
export function bindPlayerDirectTouch({surface, frame, ios, zoom, context, allowed}: {
  surface: HTMLElement; frame: HTMLElement; ios: boolean; zoom: TouchZoomPort;
  context(): TouchRuntimeContext; allowed(): boolean;
}) {
  const points = new Map<number, DirectTouchPoint>();
  const cleanup: (() => void)[] = [];
  let nextId = -1000000;
  let rect: {left: number; top: number; width: number; height: number} | null = null;
  function on<K extends keyof HTMLElementEventMap>(type: K, listener: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) {
    surface.addEventListener(type, listener, options); cleanup.push(() => surface.removeEventListener(type, listener, options));
  }
  const invalidate = () => {rect = null;};
  function point(event: {clientX: number; clientY: number}, force = false) {
    if (force || !rect) {
      const measured = frame.getBoundingClientRect();
      if (!(measured.width > 0) || !(measured.height > 0)) return null;
      rect = {left: measured.left, top: measured.top, width: measured.width, height: measured.height};
    }
    return {x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height};
  }
  const zoomInput = (touch: Touch): GameZoomPointerInput => ({pointerId: touch.identifier, pointerType: 'touch', clientX: touch.clientX, clientY: touch.clientY, currentTarget: surface});
  function onPointer(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'lostpointercapture',
    listener: (event: PointerEvent) => void) {
    // iOS uses Touch.identifier. A compatibility PointerEvent can carry the
    // same numeric ID as a different touch throughout the gesture.
    on(type, event => {if (!ios || event.pointerType !== 'touch') listener(event);});
  }
  onPointer('pointerdown', event => {
    if (surface.hidden || !allowed() || points.has(event.pointerId)) return;
    const p = point(event, points.size === 0 || zoom.isActive()); if (!p) return;
    event.preventDefault(); const contact = {id: nextId--, ...p}; points.set(event.pointerId, contact);
    try {surface.setPointerCapture(event.pointerId);} catch {}
    if (zoom.isActive()) zoom.beginPointer(event);
    postDirectTouch(context(), 'down', contact);
  });
  onPointer('pointermove', event => {
    const contact = points.get(event.pointerId); if (!contact) return;
    const zooming = zoom.isActive();
    if (zooming) zoom.movePointer(event);
    const p = point(event, zooming); if (!p) return;
    event.preventDefault(); Object.assign(contact, p);
    postDirectTouch(context(), 'move', contact);
  });
  // TH20 cancels the entire gesture, including other held fingers. Retire
  // those contacts here as well so later releases cannot reach a new menu.
  function cancelGesture({pointerType, clientX, clientY}: GameZoomPointerInput) {
    if (zoom.isActive()) for (const pointerId of points.keys())
      zoom.endPointer({pointerId, pointerType, clientX, clientY, currentTarget: surface});
    cancel();
  }
  function release(event: PointerEvent) {
    const contact = points.get(event.pointerId); if (!contact) return;
    event.preventDefault();
    const runtime = context();
    if (event.type !== 'pointerup' && runtime.game === 'th20') return cancelGesture(event);
    const p = Number.isFinite(event.clientX) ? point(event, zoom.isActive()) : null;
    if (p) Object.assign(contact, p); points.delete(event.pointerId);
    if (zoom.isActive()) zoom.endPointer(event);
    const byId = cancelsById(runtime);
    if (event.type !== 'pointerup' && byId) postTouchCancel(runtime, contact.id);
    else if (event.type !== 'pointerup' && (runtime.game === 'hsob' || runtime.game === 'th02' || runtime.game === 'th14' || runtime.game === 'th16')) postTouchCancel(runtime);
    else postDirectTouch(runtime, 'up', contact);
    if (!points.size && !byId) invalidate();
  }
  onPointer('pointerup', release); onPointer('pointercancel', release); onPointer('lostpointercapture', release);
  on('touchstart', event => {
    if (!ios || surface.hidden || !allowed()) return; event.preventDefault();
    for (const touch of Array.from(event.changedTouches)) {
      if (points.has(touch.identifier)) continue;
      const p = point(touch, points.size === 0 || zoom.isActive()); if (!p) continue;
      const contact = {id: nextId--, ...p}; points.set(touch.identifier, contact);
      if (zoom.isActive()) zoom.beginPointer(zoomInput(touch)); postDirectTouch(context(), 'down', contact);
    }
  }, {passive: false});
  on('touchmove', event => {
    if (!ios) return; event.preventDefault();
    const touches = Array.from(event.changedTouches);
    // One event can move both fingers. Finish the transform before
    // measuring the frame once for all contacts in that event.
    if (zoom.isActive()) {
      for (const touch of touches) if (points.has(touch.identifier)) zoom.movePointer(zoomInput(touch));
      invalidate();
    }
    for (const touch of touches) {
      const contact = points.get(touch.identifier); if (!contact) continue;
      const p = point(touch); if (!p) continue;
      Object.assign(contact, p); postDirectTouch(context(), 'move', contact);
    }
  }, {passive: false});
  const releaseIos = (event: TouchEvent) => {
    if (!ios) return; event.preventDefault();
    const runtime = context();
    if (event.type === 'touchcancel' && runtime.game === 'th20') {
      const owned = Array.from(event.changedTouches).find(touch => points.has(touch.identifier));
      if (owned) cancelGesture(zoomInput(owned));
      return;
    }
    const byId = cancelsById(runtime);
    const cancelled = event.type === 'touchcancel' && (runtime.game === 'hsob' || runtime.game === 'th02' || runtime.game === 'th14' || runtime.game === 'th16');
    for (const touch of Array.from(event.changedTouches)) {
      const contact = points.get(touch.identifier); if (!contact) continue;
      const p = point(touch, zoom.isActive()); if (p) Object.assign(contact, p);
      points.delete(touch.identifier); if (zoom.isActive()) zoom.endPointer(zoomInput(touch));
      if (event.type === 'touchcancel' && byId) postTouchCancel(runtime, contact.id);
      else if (!cancelled) postDirectTouch(runtime, 'up', contact);
    }
    if (cancelled) postTouchCancel(runtime);
    if (!points.size && !byId) invalidate();
  };
  on('touchend', releaseIos, {passive: false}); on('touchcancel', releaseIos, {passive: false});
  function cancel(notify = true) {
    invalidate();
    if (!points.size) return;
    points.clear(); zoom.cancelGesture();
    if (notify) postTouchCancel(context());
  }
  function viewportChanged() {
    // A held point belongs to the old frame. Reprojecting it onto the new
    // canvas turns a single-pixel move into a jump across the playfield.
    const runtime = context();
    if (!rect || !cancelsById(runtime)) return invalidate();
    const next = frame.getBoundingClientRect();
    if (next.width === rect.width && next.height === rect.height &&
        next.left === rect.left && next.top === rect.top) return;
    // Even after release, old runtimes can still be waiting for a second tap.
    cancel(false);
    postTouchCancel(runtime);
  }
  return {cancel, viewportChanged, hasPointers: () => points.size > 0, dispose() {cancel(); for (const off of cleanup) off();}};
}
