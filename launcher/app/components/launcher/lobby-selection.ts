import type {PointerEvent as ReactPointerEvent} from 'react';

// Preview against the rail's scroll coordinates. Only release changes the room filter.
export function startLobbySelection(event: ReactPointerEvent<HTMLElement>, selected: readonly string[], apply: (ids: string[]) => void) {
  const nav = event.currentTarget;
  if (event.pointerType !== 'mouse' || event.button !== 0 || !nav.contains(event.target as Node)) return;
  const bounds = nav.getBoundingClientRect();
  const x = event.clientX - bounds.left;
  if (x >= nav.clientWidth) return;
  const y = event.clientY - bounds.top + nav.scrollTop;
  const pointer = event.pointerId;
  const additive = event.ctrlKey || event.metaKey;
  const box = document.createElement('div');
  box.className = 'lobby-selection-box';
  const controller = new AbortController();
  const {signal} = controller;
  let animation = 0;
  let preview: string[] = [];
  const rows = Array.from(nav.querySelectorAll<HTMLElement>('[data-lobby-rail-product]'))
    .filter(row => !row.closest('[inert]') && row.offsetHeight > 0);
  function draw(clientX: number, clientY: number) {
    cancelAnimationFrame(animation);
    const endX = Math.max(0, Math.min(nav.clientWidth, clientX - bounds.left));
    const endY = Math.max(0, Math.min(nav.clientHeight, clientY - bounds.top)) + nav.scrollTop;
    const left = Math.min(x, endX), top = Math.min(y, endY);
    const right = Math.max(x, endX), bottom = Math.max(y, endY);
    Object.assign(box.style, {left: left + 'px', top: top + 'px', width: Math.max(1, right - left) + 'px', height: (bottom - top) + 'px'});
    const ids = new Set(additive ? selected : []);
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      const rowY = rect.top - bounds.top + nav.scrollTop;
      const hit = rect.right >= left + bounds.left && rect.left <= right + bounds.left && rowY <= bottom && rowY + rect.height >= top;
      row.toggleAttribute('data-in-selection', hit);
      if (hit && row.dataset.lobbyRailProduct) ids.add(row.dataset.lobbyRailProduct);
    }
    preview = [...ids];
    const step = clientY < bounds.top + 20 ? -10 : clientY > bounds.bottom - 20 ? 10 : 0;
    if (step) animation = requestAnimationFrame(() => {
      const before = nav.scrollTop;
      nav.scrollTop += step;
      if (nav.scrollTop !== before) draw(clientX, clientY);
    });
  }
  function finish(commit: boolean) {
    controller.abort();
    cancelAnimationFrame(animation);
    if (!box.isConnected) return;
    box.remove();
    for (const row of rows) row.removeAttribute('data-in-selection');
    if (commit) apply(preview);
  }
  window.addEventListener('pointermove', move => {
    if (move.pointerId !== pointer) return;
    if (!box.isConnected) {
      if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < 5) return;
      // Capturing on the nav keeps release from activating the row under the pointer.
      nav.setPointerCapture(pointer);
      nav.append(box);
    }
    draw(move.clientX, move.clientY);
  }, {signal});
  window.addEventListener('pointerup', up => {
    if (up.pointerId === pointer) finish(true);
  }, {signal});
  window.addEventListener('pointercancel', () => finish(false), {signal});
  window.addEventListener('blur', () => finish(false), {signal});
  window.addEventListener('keydown', key => {
    if (key.key === 'Escape') finish(false);
  }, {signal});
}
