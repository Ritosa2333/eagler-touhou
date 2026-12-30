import {normalizeTouchLayoutPriorityOrder, touchLayoutControlMeta, touchLayoutControlNames, touchLayoutScaleMin,
  type TouchLayoutControlName, type TouchLayoutProfile, type TouchLayoutControlPlacement} from '../../../src/launcher/touch-layout-model.mts';
export function controlElement(surface: HTMLElement, name: TouchLayoutControlName): HTMLElement {
  const element = surface.querySelector<HTMLElement>(`#${touchLayoutControlMeta[name].id}`);
  if (!element) throw new Error(`Missing touch control: ${name}`);
  return element;
}
// Match the SDL action group and Flutter preview. The safe rectangle may
// change when the system bars move without a window resize.
export function fitJoystickDefaults(surface: HTMLElement, safe: DOMRect) {
  if (!surface.classList.contains('touch-joystick-enabled')) return;
  const hud = surface.querySelector<HTMLElement>('#touchHud:not(.native-actions)')?.getBoundingClientRect();
  if (!hud) return;
  const host = surface.getBoundingClientRect();
  const portrait = host.height > host.width;
  const stick = controlElement(surface, 'joystick').offsetWidth || 112;
  const rightStrip = portrait ? 0 : 52, topStrip = portrait ? 52 : 0;
  const stacked = portrait && safe.width - 12 < (stick + 8 + 168) * touchLayoutScaleMin;
  const across = Math.min(1, Math.max(1, safe.width - 12 - rightStrip) / (stacked ? 168 : stick + 8 + 168));
  const stickScale = Math.min(across, Math.max(1, safe.height - 64) / stick);
  const bottomStrip = stacked ? stick * stickScale + 8 : 0;
  const scale = Math.min(across, Math.max(1, safe.height - 12 - topStrip - bottomStrip) / 228);
  const left = safe.right - 6 - rightStrip - 168 * scale;
  const anchor = host.top + (portrait ? host.height - 244 : host.height / 2 - 96);
  const top = Math.max(safe.top + topStrip + 6, Math.min(safe.bottom - bottomStrip - 6 - 228 * scale, anchor));
  // TH02 stacks Backspace and F12, using all 68px above Focus.
  const practiceOffset = surface.querySelector('.native-practice-touch-keys') ? 0 : 14;
  const pauseY = safe.top + 6 + (portrait && safe.width < 264 ? 52 : 0);
  const beside = !portrait && safe.height < stick * stickScale + 114 && left >= safe.left + 106;
  surface.style.setProperty('--touch-pause-x', `${safe.left - host.left + 6}px`);
  surface.style.setProperty('--touch-pause-y', `${pauseY - host.top}px`);
  surface.style.setProperty('--touch-restart-x', `${safe.left - host.left + (beside ? 58 : 6)}px`);
  surface.style.setProperty('--touch-restart-y', `${pauseY - host.top + (beside ? 0 : 52)}px`);
  surface.style.setProperty('--touch-action-x', `${left - hud.left}px`);
  surface.style.setProperty('--touch-action-y', `${top - hud.top}px`);
  surface.style.setProperty('--touch-action-scale', String(scale));
  surface.style.setProperty('--touch-practice-x', `${left - host.left + 72 * scale}px`);
  surface.style.setProperty('--touch-practice-y', `${top - host.top + practiceOffset * scale}px`);
  surface.style.setProperty('--touch-stick-edge', host.width <= 760 ? '14px' : '18px');
  surface.style.setProperty('--touch-stick-scale', String(stickScale));
  return {scale, stickScale};
}
/** Main captureDefaultTouchLayoutProfile: derive defaults from final authored
 * CSS, never from an approximate second coordinate table. */
export function captureTouchLayoutDefaults(surface: HTMLElement, unavailable: string): TouchLayoutProfile {
  const elements = touchLayoutControlNames.map(name => [name, controlElement(surface, name)] as const);
  const previous = elements.map(([name, element]) => ({name, element, hidden: element.hidden, style: element.getAttribute('style')}));
  const custom = surface.classList.contains('touch-layout-custom');
  surface.classList.add('touch-layout-capturing'); surface.classList.remove('touch-layout-custom');
  for (const [, element] of elements) {element.hidden = false; element.removeAttribute('style');}
  try {
    const safe = surface.querySelector<HTMLElement>('#touchLayoutSafeZone')!.getBoundingClientRect();
    if (!safe.width || !safe.height) throw new Error(unavailable);
    const joystick = fitJoystickDefaults(surface, safe);
    const fighting = !!surface.querySelector('.native-actions');
    const controls: TouchLayoutProfile['controls'] = {};
    for (const [name, element] of elements) {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) throw new Error(unavailable);
      const scale = name === 'bomb' && !fighting ? 1.5 : 1;
      const factor = name === 'joystick' ? joystick?.stickScale :
        ['focus', 'fire', 'bomb', 'function', 'thpracMenu'].includes(name) ? joystick?.scale : 1;
      controls[name] = {x: Math.max(0, Math.min(1, (rect.left + rect.width / 2 - safe.left) / safe.width)),
        y: Math.max(0, Math.min(1, (rect.top + rect.height / 2 - safe.top) / safe.height)),
        scale: Math.max(touchLayoutScaleMin, scale * (factor ?? 1)), priority: touchLayoutControlMeta[name].priority};
    }
    return {controls: normalizeTouchLayoutPriorityOrder(controls), viewport: {x: 0}};
  } finally {
    for (const {element, hidden, style} of previous) {element.hidden = hidden; if (style == null) element.removeAttribute('style'); else element.setAttribute('style', style);}
    surface.classList.toggle('touch-layout-custom', custom); surface.classList.remove('touch-layout-capturing');
  }
}
export function visibleTouchControls(surface: HTMLElement) {
  return touchLayoutControlNames.filter(name => {const element = controlElement(surface, name); return !element.hidden && getComputedStyle(element).display !== 'none';});
}
export function effectiveControlScale(element: HTMLElement, item: TouchLayoutControlPlacement, safe: DOMRect) {
  return Math.min(item.scale, Math.max(1, safe.width - 12) / Math.max(1, element.offsetWidth), Math.max(1, safe.height - 12) / Math.max(1, element.offsetHeight));
}
export function effectivePlacement(element: HTMLElement, item: TouchLayoutControlPlacement, safe: DOMRect) {
  const scale = effectiveControlScale(element, item, safe);
  const marginX = Math.min(.5, (element.offsetWidth * scale / 2 + 6) / Math.max(1, safe.width));
  const marginY = Math.min(.5, (element.offsetHeight * scale / 2 + 6) / Math.max(1, safe.height));
  return {x: Math.max(marginX, Math.min(1 - marginX, item.x)), y: Math.max(marginY, Math.min(1 - marginY, item.y))};
}
export function overlapRatio(a: DOMRect, b: DOMRect) {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return width * height / Math.max(1, Math.min(a.width * a.height, b.width * b.height));
}
