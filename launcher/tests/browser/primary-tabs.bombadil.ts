import {always, eventually} from '@antithesishq/bombadil';
import {actions, extract, getFingerprint} from '@antithesishq/bombadil/browser';

const ui = extract(({document, window}) => {
  const nav = document.querySelector('.launcher-bottom-navigation');
  if (!nav?.clientHeight || document.querySelector('#eaglerPreload') ||
      !document.querySelector('.launcher-page-surface[data-page]')) return null;

  const host = window as Window & {tabMetrics?: {
    route: string, switches: number, frames: number, handleFrames: number,
    navShift: number, handleShift: number, overflow: number,
  }};
  // A transition can start and finish between two Bombadil snapshots.
  if (!host.tabMetrics) {
    const start = nav.getBoundingClientRect();
    const trace = {
      route: '', switches: 0, frames: 0, handleFrames: 0, navShift: 0, handleShift: 0, overflow: 0,
    };
    host.tabMetrics = trace;
    const sample = () => {
      const route = document.querySelector<HTMLElement>('.launcher-page-surface')?.dataset.page;
      if (route && route !== trace.route) {
        if (trace.route) trace.switches++;
        trace.route = route;
      }
      trace.frames++;
      const root = document.documentElement;
      trace.overflow = Math.max(trace.overflow, root.scrollWidth - root.clientWidth);
      const bar = document.querySelector('.launcher-bottom-navigation')?.getBoundingClientRect();
      trace.navShift = Math.max(trace.navShift, bar?.height ?
        Math.max(Math.abs(bar.top - start.top), Math.abs(bar.left - start.left)) : start.height);
      const handle = document.querySelector('.directory-bookmark-handle')?.getBoundingClientRect();
      if (handle?.height) {
        trace.handleFrames++;
        const offset = handle.top + handle.height / 2 - window.innerHeight / 2;
        trace.handleShift = Math.max(trace.handleShift, Math.abs(offset));
      }
      window.requestAnimationFrame(sample);
    };
    sample();
  }
  const target = nav.querySelectorAll('a')[host.tabMetrics.route === 'library' ? 1 : 0];
  if (!target) return null;
  const {x, y, width, height} = target.getBoundingClientRect();
  const point = {x: x + width / 2, y: y + height / 2};
  const hit = target.contains(document.elementFromPoint(point.x, point.y));
  return {...host.tabMetrics, click: hit ? {point, fingerprint: getFingerprint(target)} : null};
});

export const primaryTabs = actions(() => {
  const click = ui.current?.click;
  return click ? [{Click: click}, 'Wait'] : ['Wait'];
});

export const bottomStaysFixed = always(() => (ui.current?.navShift ?? 0) <= 0.5);
export const handleStaysCentered = always(() => (ui.current?.handleShift ?? 0) <= 0.5);
export const noHorizontalOverflow = always(() => (ui.current?.overflow ?? 0) === 0);
export const exercisedBothTabs = eventually(() =>
  Boolean(ui.current && ui.current.switches >= 2 && ui.current.handleFrames > 0)
).within(15, 'seconds');
