import {useLayoutEffect, useRef} from 'react';
import {microArrivalFrames, microLayoutTiming, microReorderFrames, prefersStillMotion} from '../../ui/micro-motion';

const FAVORITE_REORDER_EVENT = 'lobby-favorite-reorder';
const FILTER_REORDER_EVENT = 'lobby-filter-reorder';
const running = new WeakMap<HTMLElement, Animation>();
const slideTiming = {duration: 300, easing: 'cubic-bezier(.22,.7,.2,1)'};

export function beginFavoriteReorder() {
  window.dispatchEvent(new Event(FAVORITE_REORDER_EVENT));
}

export function beginFilterReorder() {
  window.dispatchEvent(new Event(FILTER_REORDER_EVENT));
}

/** Animate deliberate list changes without disturbing normal room arrivals or exits. */
export function useFavoriteReorder(selector: string, favorites: readonly string[], {filterSignature, slide = false}: {
  filterSignature?: string;
  slide?: boolean;
} = {}) {
  const positions = useRef<{items: Map<HTMLElement, DOMRect>; filter: boolean; signature: string; selector: string} | null>(null);
  const signature = JSON.stringify([[...favorites].sort(), filterSignature]);
  const listensForFilters = filterSignature !== undefined;
  useLayoutEffect(() => {
    const capture = (filter: boolean) => {
      if (prefersStillMotion(document.body)) return;
      positions.current = {filter, signature, selector, items: new Map(Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(element => element.getClientRects().length > 0)
        .map(element => [element, element.getBoundingClientRect()]))};
    };
    const favorite = () => capture(false);
    const filter = () => capture(true);
    window.addEventListener(FAVORITE_REORDER_EVENT, favorite);
    if (listensForFilters) window.addEventListener(FILTER_REORDER_EVENT, filter);
    return () => {window.removeEventListener(FAVORITE_REORDER_EVENT, favorite); window.removeEventListener(FILTER_REORDER_EVENT, filter);};
  }, [selector, signature, listensForFilters]);
  useLayoutEffect(() => {
    const previous = positions.current;
    positions.current = null;
    if (!previous || previous.signature === signature || previous.selector !== selector) return;
    for (const [element, before] of previous.items) {
      if (!element.isConnected || !element.getClientRects().length) continue;
      running.get(element)?.cancel();
      const after = element.getBoundingClientRect();
      const x = before.left - after.left, y = before.top - after.top;
      if ((!x && !y) || prefersStillMotion(element)) continue;
      const animation = slide
        ? element.animate([{translate: `${x}px ${y}px`}, {translate: '0px 0px'}], slideTiming)
        : element.animate?.(microReorderFrames(x, y), microLayoutTiming);
      if (animation) running.set(element, animation);
    }
    if (previous.filter) for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (previous.items.has(element) || !element.getClientRects().length || prefersStillMotion(element)) continue;
      const animation = element.animate?.(microArrivalFrames, microLayoutTiming);
      if (animation) running.set(element, animation);
    }
  }, [selector, signature, slide]);
}
