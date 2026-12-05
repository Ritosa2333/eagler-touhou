export const PC98_FRAME = 440000 / 24830;
export const FADE_LEVELS = 16;
const WIDTH = 640, HEIGHT = 400;
const MISS_SIZE = 32, PLAYER_TOP = HEIGHT - MISS_SIZE;

export function fadePixels(source, target, level, inward) {
  for (let i = 0; i < source.length; i += 4) {
    for (let j = 0; j < 3; ++j) {
      const component = Math.floor(source[i + j] / 17);
      target[i + j] = (inward ? Math.min(component,level) : Math.max(0,component - level)) * 17;
    }
    target[i + 3] = 255;
  }
}

export function fadeStep(elapsed) {
  return Math.min(15,Math.floor(Math.max(0,elapsed) / PC98_FRAME));
}

export const gameOverTicks = Array.from({length:16},(_, frame) => 1 + Math.floor(frame / 6))
  .reduce((ends,duration) => [...ends,(ends.at(-1) ?? 0) + duration],[]);
export function gameOverPose(tick,left) {
  const cel = gameOverTicks.findIndex(end => tick < end);
  if (cel === -1) return null;
  const d = 8 * (cel + 1);
  return {cel:cel % 2,scroll:(cel % 2) * 8,reimu:[left,PLAYER_TOP],
    effects:[[left-d,PLAYER_TOP],[left-d,PLAYER_TOP-d],[left,PLAYER_TOP-d],
      [left+d,PLAYER_TOP-d],[left+d,PLAYER_TOP]].filter(([x]) => x >= 0 && x < WIDTH-MISS_SIZE)};
}

export function unpackMiss(bytes) {
  const palette = Uint32Array.from({length:16},(_, i) => 0xff000000 |
    (bytes[i*3]*17) | (bytes[i*3+1]*17) << 8 | (bytes[i*3+2]*17) << 16);
  return {palette,cels:Array.from({length:3},(_, cel) =>
    bytes.subarray(48 + cel*MISS_SIZE**2,48 + (cel+1)*MISS_SIZE**2))};
}

export async function loadMiss() {
  const path = 'assets/th01-miss.bin', content = globalThis.__eaglerPC98Content;
  const response = content ? await content.fetch(path) : await fetch(new URL(path,import.meta.url));
  if (response.status === 404) return null;
  if (!response.ok) throw Error('TH01 miss asset: HTTP ' + response.status);
  return unpackMiss(new Uint8Array(await response.arrayBuffer()));
}

export function drawGameOver(source,target,pose,art) {
  const origin = pose.scroll * WIDTH;
  target.set(source.subarray(source.length-origin));
  target.set(source.subarray(0,source.length-origin),origin);
  if (!art) return;
  function put(sprite,[left,top]) {
    const x0 = left & ~7;
    for (let y = 0; y < MISS_SIZE; ++y) for (let x = 0; x < MISS_SIZE; ++x) {
      const color = sprite[y*MISS_SIZE+x];
      if (color !== 15) target[((top+y+pose.scroll)%HEIGHT)*WIDTH+x0+x] = art.palette[color];
    }
  }
  put(art.cels[2],pose.reimu);
  for (const pos of pose.effects) put(art.cels[pose.cel],pos);
}
