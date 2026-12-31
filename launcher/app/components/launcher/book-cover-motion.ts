import {prefersStillMotion} from '../../ui/micro-motion';
import {animateUiFrames, type SurfaceAnimation} from '../../ui/surface-motion';

export function moveBook(element: HTMLElement, frames: Parameters<typeof animateUiFrames>[1], duration: number,
  ease: [number, number, number, number] = [.2, .78, .25, 1]) {
  return animateUiFrames(element, frames, {}, {duration, ease});
}

/** Keep the same square cover in view as the shelf or detail layout changes. */
export function animateBookCover(target: HTMLElement, from: DOMRect, to: DOMRect, motion: 'open' | 'back' | 'resize', tilt?: string) {
  if (!from.width || !to.width) return null;
  const x = from.left - to.left + (from.width - to.width) / 2;
  const y = from.top - to.top + (from.height - to.height) / 2;
  const offset = `${x}px ${y}px`;
  const scale = String(from.width / to.width);
  const frames = {
    // The incoming case starts at rest in WebGL. Ease out the shelf's last
    // pointer pose on the compositor without redrawing during the zoom.
    ...(tilt && {transform: [tilt, 'none']}),
    translate: motion === 'back' ? ['0 0',offset] : [offset,'0 0'],
    scale: motion === 'back' ? ['1',scale] : [scale,'1'],
  };
  return moveBook(target, frames, motion === 'open' ? 455 : motion === 'back' ? 355 : 280,
    motion === 'open' ? [.33, .09, .18, 1] : undefined);
}

const drapeEase: [number,number,number,number] = [.25,.1,.25,1];

export function revealBookBackground(hero: HTMLElement) {
  const image = hero.querySelector<HTMLElement>('.game-detail-backdrop');
  return image && moveBook(image, {opacity:['0','1']}, 360, drapeEase);
}

// The hero is detached by the route commit. Its last painted case travels above
// the grid, independently of the shelf fade and the card's clipping ancestors.
export function returnBookCover(detail: {art: HTMLElement; box: DOMRect; bounds: DOMRect}, target?: HTMLElement | null) {
  const {art,box,bounds} = detail;
  const jacket = art.querySelector<HTMLElement>('.jewel-detail');
  if (!jacket || !box.width || prefersStillMotion(document.body)) return;
  function layer(source: HTMLElement, rect: DOMRect, zIndex: number) {
    const copy = source.cloneNode(true) as HTMLElement;
    copy.setAttribute('aria-hidden','true');
    Object.assign(copy.style, {
      position:'fixed', pointerEvents:'none', zIndex, inset:'auto',
      left:rect.left+'px', top:rect.top+'px', width:rect.width+'px', height:rect.height+'px',
    });
    document.body.append(copy);
    return copy;
  }
  const background = art.closest('.game-detail-hero')?.querySelector<HTMLElement>('.game-detail-drape');
  const drape = background && layer(background,bounds,0);
  const fade = drape && moveBook(drape,{opacity:[getComputedStyle(drape).opacity,'0']},360,drapeEase);
  const old = layer(jacket,box,3);
  old.classList.add('game-detail-return');
  const image = jacket.querySelector('canvas');
  if (image?.width) old.querySelector('canvas')?.getContext('2d')?.drawImage(image,0,0);
  const to = target?.getBoundingClientRect();
  const inView = to && to.width && to.bottom > bounds.top && to.top < bounds.bottom;
  const back = inView ? animateBookCover(old,to,box,'back')
    : moveBook(old,{opacity:['1','0'],translate:['0 0','0 15px'],scale:['1','.95']},170);
  if (inView && target) target.style.visibility = 'hidden';
  const finish = () => {
    old.remove();
    if (inView && target) target.style.removeProperty('visibility');
  };
  void Promise.resolve(back?.finished).then(finish);
  void Promise.resolve(fade?.finished).then(() => drape?.remove());
  return () => {back?.cancel(); fade?.cancel(); finish(); drape?.remove();};
}

// Keep only a still image of the previous work during a turn, never a second live case.
export function changeBookCover(art: HTMLElement, copy: HTMLElement, backdrop: HTMLImageElement | null,
  previous: string, direction: number) {
  const jacket = art.querySelector<HTMLElement>('.jewel-detail');
  if (!jacket) return;
  const incoming = moveBook(jacket, {
    opacity:['.22','1'], translate:[direction * 45 + 'px 0','0 0'], scale:['.96','1'],
  }, 305);
  if (!incoming) return;
  const motions: (SurfaceAnimation | null)[] = [incoming,
    moveBook(copy, {opacity:['0','1'], translate:[direction * 17 + 'px 0','0 0']}, 270)];
  const old = new Image();
  old.className = 'game-detail-outgoing';
  old.alt = '';
  old.src = previous;
  art.append(old);
  const leaving = moveBook(old, {
    opacity:['1','0'], translate:['0 0', -direction * 32 + 'px 0'], scale:['1','.94'],
  }, 165);
  if (leaving) void leaving.finished.then(() => old.remove());
  else old.remove();
  motions.push(leaving);
  const background = new Image();
  if (backdrop) {
    background.className = backdrop.className;
    background.alt = '';
    background.src = previous;
    backdrop.before(background);
    const fade = moveBook(backdrop, {opacity:['0','1']}, 485);
    if (fade) void fade.finished.then(() => background.remove());
    else background.remove();
    motions.push(fade);
  }
  return () => {
    for (const motion of motions) motion?.cancel();
    old.remove();
    background.remove();
  };
}
