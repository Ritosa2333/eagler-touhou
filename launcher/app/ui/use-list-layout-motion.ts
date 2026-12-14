import {useLayoutEffect, useRef} from 'react';
import {microArrivalFrames, microLayoutTiming, microReorderFrames, prefersStillMotion} from './micro-motion';

const slideTiming = {duration: 300, easing: 'cubic-bezier(.22,.7,.2,1)'};

/** Capture one list before an intentional change, then animate its committed layout.
 * Background data updates never request motion on their own. */
export function useListLayoutMotion<List extends HTMLElement>(selector: string, layoutKey: string, motion: 'micro' | 'slide' = 'micro') {
  const ref = useRef<List>(null);
  const positions = useRef<{list: List; layoutKey: string; arrivals: boolean; items: Map<HTMLElement, DOMRect>} | null>(null);
  const running = useRef(new WeakMap<HTMLElement, Animation>());

  function capture(arrivals = false) {
    const list = ref.current;
    if (!list || prefersStillMotion(list)) return;
    positions.current = {list, layoutKey, arrivals, items: new Map(
      Array.from(list.querySelectorAll<HTMLElement>(selector))
        .filter(element => element.getClientRects().length > 0)
        .map(element => [element, element.getBoundingClientRect()]),
    )};
  }

  useLayoutEffect(() => {
    const previous = positions.current;
    positions.current = null;
    const list = ref.current;
    if (!previous || list !== previous.list || previous.layoutKey === layoutKey || prefersStillMotion(list)) return;
    for (const element of list.querySelectorAll<HTMLElement>(selector)) {
      if (!element.getClientRects().length) continue;
      const before = previous.items.get(element);
      if (!before && !previous.arrivals) continue;
      running.current.get(element)?.cancel();
      const after = element.getBoundingClientRect();
      const x = before ? before.left - after.left : 0, y = before ? before.top - after.top : 0;
      if (before && !x && !y) continue;
      const frames = !before ? microArrivalFrames : motion === 'slide'
        ? [{translate: `${x}px ${y}px`}, {translate: '0px 0px'}]
        : microReorderFrames(x, y);
      running.current.set(element, element.animate(frames, before && motion === 'slide' ? slideTiming : microLayoutTiming));
    }
  });
  return {ref, capture};
}
