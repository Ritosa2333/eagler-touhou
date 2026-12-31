import type { loadCase } from './jewel-scene';
import type { printInsert } from './jewel-insert';

export type CaseView = {
  canvas: HTMLCanvasElement;
  target: HTMLElement;
  image: HTMLImageElement;
  ready: (rendered: boolean) => void;
} & (
  | {mode: 'shelf' | 'detail'; shadow: HTMLElement}
  | {mode: 'viewer'; print: NonNullable<ReturnType<typeof printInsert>>; angle: number}
);

type Tile = {
  view: CaseView;
  visible: boolean;
  x: number;
  y: number;
  lift: number;
  tx: number;
  ty: number;
  raised: boolean;
  still?: HTMLCanvasElement;
};

// Activity disconnects effects when a shelf is hidden, but retains its canvases.
// Keep the resting frame with its canvas, never in a second catalog of artworks.
const painted = new WeakMap<HTMLCanvasElement, string>();

function frameKey(canvas: HTMLCanvasElement, paper: string) {
  return [canvas.clientWidth, canvas.clientHeight, devicePixelRatio, paper].join('/');
}

function restoreStill(tile: Tile) {
  const {view, still} = tile;
  if (!still || view.mode !== 'shelf') return;
  const context = view.canvas.getContext('2d');
  if (context) {
    context.globalCompositeOperation = 'copy';
    context.drawImage(still, 0, 0);
  }
  view.shadow.style.transform = '';
  tile.still = undefined;
}

let display: ReturnType<typeof createDisplay> | undefined;

export function mountCase(view: CaseView) {
  display ??= createDisplay();
  return display.mount(view);
}

export function releaseUnusedCases() {
  if (display && !display.tiles.size) {
    display.stop();
    display = undefined;
  }
}

// A single WebGL context serves the shelf and detail. Scrolling keeps the
// already rendered 2D frames until the cards themselves leave the library.
function createDisplay() {
  const tiles = new Map<Element,Tile>();
  const queue = new Set<Tile>();
  const lifetime = new window.AbortController();
  const {signal} = lifetime;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let scene: Awaited<ReturnType<typeof loadCase>>;
  let loading = false;
  let frame = 0;
  let last = 0;
  let paper = '';

  function reset(tile: Tile) {
    tile.raised = false;
    tile.tx = tile.ty = 0;
  }

  function shelfCovered(tile: Tile) {
    return tile.view.mode === 'shelf' && !!tile.view.target.closest('.book-content-main[data-covered]');
  }

  function schedule(tile: Tile) {
    if (!tile.visible || signal.aborted) return;
    const {view} = tile;
    if (!view.image.naturalWidth && !scene?.hasCover(view.image.src)) return;
    if (view.mode !== 'viewer' && !tile.raised && !tile.lift && !tile.x && !tile.y &&
      painted.get(view.canvas) === frameKey(view.canvas, paper)) return;
    queue.add(tile);
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function clear(tile: Tile) {
    queue.delete(tile);
    reset(tile);
    tile.x = tile.y = tile.lift = 0;
    const {view} = tile;
    tile.still = undefined;
    painted.delete(view.canvas);
    view.canvas.width = view.canvas.height = 0;
    if (view.mode !== 'viewer') view.shadow.style.transform = '';
    view.ready(false);
  }

  function stop() {
    lifetime.abort();
    intersection.disconnect();
    resized.disconnect();
    theme.disconnect();
    if (frame) cancelAnimationFrame(frame);
    scene?.dispose();
    scene = undefined;
    for (const tile of tiles.values()) clear(tile);
  }

  async function start() {
    loading = true;
    try {
      const {loadCase} = await import('./jewel-scene');
      if (signal.aborted) return;
      const result = await loadCase(signal,stop);
      if (signal.aborted) return result?.dispose();
      if (!result) return stop();
      scene = result;
      frame = requestAnimationFrame(paint);
    } catch {
      stop();
    }
  }

  function draw(tile: Tile) {
    if (!scene) return;
    const {view, x, y, lift} = tile;
    const {canvas} = view;
    const resting = view.mode !== 'viewer' && !x && !y && !lift;
    if (resting && tile.still && painted.get(canvas) === frameKey(canvas,paper)) {
      restoreStill(tile);
      return;
    }
    // Only the hovered tile needs a temporary copy. Put it back on pointer
    // leave or detach, so a hidden shelf cannot retain a tilted case.
    if (view.mode === 'shelf' && !resting && !tile.still && painted.has(canvas)) {
      const still = document.createElement('canvas');
      still.width = canvas.width;
      still.height = canvas.height;
      still.getContext('2d')?.drawImage(canvas, 0, 0);
      tile.still = still;
    }
    if (!resting && view.mode === 'detail') painted.delete(canvas);
    scene.paint(view,x,y,lift,paper);
    if (resting) {
      tile.still = undefined;
      painted.set(canvas, frameKey(canvas,paper));
    }
    view.ready(true);
  }

  function paint(now: number) {
    frame = 0;
    if (!scene) {
      if (!loading && queue.size) void start();
      return;
    }
    // A retiring shelf stays mounted for its fade. Freeze it instead of rendering
    // the old pointer tilt back to neutral in front of the incoming cover.
    for (const item of queue) if (shelfCovered(item)) queue.delete(item);
    const pending = Array.from(queue);
    const tile = pending.find(t => t.view.mode !== 'shelf') ?? pending.find(t => t.raised || t.lift) ?? pending[0];
    if (!tile) return;
    queue.delete(tile);
    const {view} = tile;
    if (reduced.matches || document.body.classList.contains('less-motion')) {
      reset(tile);
      tile.x = tile.y = tile.lift = 0;
    }
    const f = 1-Math.exp(-Math.min(48,now-last)/(tile.raised ? 64 : 24));
    last = now;
    const approach = (value: number,goal: number) => Math.abs(value-goal) < .002 ? goal : value+(goal-value)*f;
    const lift = Number(tile.raised && view.mode === 'shelf');
    tile.x = approach(tile.x,tile.tx);
    tile.y = approach(tile.y,tile.ty);
    tile.lift = approach(tile.lift,lift);
    try {
      draw(tile);
    } catch {
      stop();
      return;
    }
    if (tile.x !== tile.tx || tile.y !== tile.ty || tile.lift !== lift) queue.add(tile);
    if (queue.size) frame = requestAnimationFrame(paint);
  }

  function refresh() {
    const style = getComputedStyle(document.body);
    paper = style.getPropertyValue('--book-paper').trim() || style.backgroundColor;
    for (const tile of tiles.values()) schedule(tile);
  }

  const intersection = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const tile = tiles.get(entry.target);
      if (!tile) continue;
      tile.visible = entry.isIntersecting;
      if (tile.visible) {
        schedule(tile);
      } else {
        queue.delete(tile);
        reset(tile);
        tile.x = tile.y = tile.lift = 0;
        restoreStill(tile);
      }
    }
  }, {rootMargin:'320px 0px'});
  const resized = new ResizeObserver(entries => {
    for (const entry of entries) {
      const tile = tiles.get(entry.target);
      if (tile) schedule(tile);
    }
  });
  const theme = new MutationObserver(refresh);
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-book-theme']});
  theme.observe(document.body,{attributes:true,attributeFilter:['class']});
  reduced.addEventListener('change',refresh,{signal});
  window.addEventListener('resize',refresh,{signal});
  window.addEventListener('blur',() => {
    for (const tile of tiles.values()) {
      if (!tile.raised) continue;
      reset(tile);
      schedule(tile);
    }
  },{signal});
  refresh();

  function mount(view: CaseView) {
    const tile: Tile = {view, visible:false,x:0,y:0,lift:0,tx:0,ty:0,raised:false};
    const {target,canvas,image} = view;
    const onLoad = () => schedule(tile);
    const leave = () => {
      if (!tile.raised) return;
      reset(tile);
      schedule(tile);
    };
    function follow(event: PointerEvent) {
      if (event.pointerType === 'touch' || reduced.matches || document.body.classList.contains('less-motion')) return;
      if (view.mode === 'detail' && target.closest('.game-detail-cover')?.getAnimations().length) return;
      const bounds = target.getBoundingClientRect();
      const factor = view.mode === 'detail' ? .78 : 1;
      tile.tx = factor*(2*(event.clientX-bounds.left)/bounds.width-1);
      tile.ty = factor*(2*(event.clientY-bounds.top)/bounds.height-1);
      tile.raised = true;
      schedule(tile);
    }
    // A warmed renderer can supply the correct material before the first zoom frame.
    if (scene && view.mode === 'detail' && view.shadow.clientWidth && (image.naturalWidth || scene.hasCover(image.src))) {
      try {
        draw(tile);
      } catch {
        stop();
      }
    }
    tiles.set(canvas,tile);
    if (!signal.aborted) {
      if (!image.complete) image.addEventListener('load', onLoad);
      intersection.observe(canvas);
      resized.observe(canvas);
      target.addEventListener('pointermove',follow);
      target.addEventListener('pointerleave',leave);
      target.addEventListener('pointercancel',leave);
    }
    return {
      setAngle(value:number) {
        if (view.mode !== 'viewer') return;
        view.angle = value;
        schedule(tile);
      },
      dispose() {
        image.removeEventListener('load', onLoad);
        intersection.unobserve(canvas);
        resized.unobserve(canvas);
        target.removeEventListener('pointermove',follow);
        target.removeEventListener('pointerleave',leave);
        target.removeEventListener('pointercancel',leave);
        tiles.delete(canvas);
        queue.delete(tile);
        restoreStill(tile);
        // Activity disconnects effects while the library DOM is still retained.
        // Release on actual removal, including switching to flat artwork.
        if (!tiles.size) queueMicrotask(() => {
          if (!canvas.isConnected) releaseUnusedCases();
        });
      }
    };
  }
  return {mount,tiles,stop};
}
