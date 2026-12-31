import { type ComponentProps, useEffect, useLayoutEffect, useRef } from 'react';
import { prefersStillMotion } from '../../ui/micro-motion';
import { cn } from '../../ui/utils';
import { useFlatCovers } from './cover-preference';
import { mountCase } from './jewel-display';
import './jewel-cover.css';

type Props = Pick<ComponentProps<'img'>, 'className' | 'loading' | 'fetchPriority'> & {
  src: string;
  alt: string;
  onLoad?: () => void;
  onError?: () => void;
} & (
  | {variant?: 'shelf'}
  | {
    variant: 'detail';
    gameId: string;
    subtitle: string;
    japaneseTitle?: string;
    onSwipe?: (direction: -1 | 1) => void;
  }
);

// Keep the hit area still while the print and its shadow move together.
function followFlatCover(art: HTMLElement, hit: HTMLElement) {
  const detail = hit.closest('.game-detail-cover');
  const release = () => {
    art.style.removeProperty('--cover-pull');
    window.removeEventListener('blur', release);
  };
  const follow = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || event.buttons || prefersStillMotion(hit)) return;
    if (detail?.getAnimations().length) return;
    const box = hit.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const gain = Math.min(.08, 8 / Math.max(1, Math.hypot(x, y)));
    if (!art.style.getPropertyValue('--cover-pull')) window.addEventListener('blur', release);
    art.style.setProperty('--cover-pull', `${x * gain}px ${y * gain}px`);
  };
  hit.addEventListener('pointermove', follow);
  hit.addEventListener('pointerleave', release);
  hit.addEventListener('pointercancel', release);
  return () => {
    release();
    hit.removeEventListener('pointermove', follow);
    hit.removeEventListener('pointerleave', release);
    hit.removeEventListener('pointercancel', release);
  };
}

export function JewelCover(props: Props) {
  const {src,alt,loading='lazy',className,fetchPriority,onLoad,onError,variant='shelf'} = props;
  const flat = useFlatCovers();
  const target = useRef<HTMLSpanElement>(null);
  const shadow = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const touch = useRef<{x:number;y:number} | null>(null);
  const cover = useRef<HTMLImageElement>(null);
  // The server-rendered image may already have loaded before hydration.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Both the display mode and src can replace the keyed image before hydration.
  useEffect(() => {
    const current = cover.current;
    if (!current?.complete) return;
    if (current.naturalWidth) onLoad?.();
    else onError?.();
  }, [flat,onError,onLoad,src]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The keyed canvas and image are replaced when src changes.
  useLayoutEffect(() => {
    const image = cover.current;
    const element = target.current;
    const surface = canvas.current;
    const shade = shadow.current;
    if (!element || !image) return;
    if (flat) return element.parentElement ? followFlatCover(element, element.parentElement) : undefined;
    if (!surface || !shade) return;
    const mounted = mountCase({canvas:surface, target:element, shadow:shade, image, mode:variant,
      ready(painted) {
        if (!painted) delete element.dataset.rendered;
        else if (!element.dataset.rendered) element.dataset.rendered = 'true';
      },
    });
    return () => mounted.dispose();
  }, [flat,src,variant]);

  const art = <span key={flat ? 'flat' : src} ref={target} data-flat={flat || undefined} className={cn('jewel-cover',className)}>
    <span className="jewel-shadow" ref={shadow}/>
    <img key={src} ref={cover} src={src} alt={alt} loading={loading} decoding="async" fetchPriority={fetchPriority}
      draggable={false} onLoad={onLoad} onError={onError}/>
    {!flat && <canvas ref={canvas} width={0} height={0} inert/>}
  </span>;
  if (props.variant !== 'detail') return art;
  return <span className="jewel-detail"
    onPointerDown={e => {
      touch.current = e.pointerType === 'touch' && e.isPrimary ? {x:e.clientX,y:e.clientY} : null;
    }}
    onPointerCancel={() => {touch.current = null;}}
    onPointerUp={e => {
      const start = touch.current;
      touch.current = null;
      if (!start || !props.onSwipe) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(e.clientY - start.y) * 1.5) {
        props.onSwipe(dx < 0 ? 1 : -1);
      }
    }}>
    {art}
  </span>;
}
