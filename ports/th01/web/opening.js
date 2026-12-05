import {PC98_FRAME,FADE_LEVELS,fadePixels,fadeStep} from './scene-transition.js';
export {PC98_FRAME};
const WIDTH = 640, HEIGHT = 400;
export const LOGO_FRAMES = 231;
const LOGO_BYTES = 8272, PALETTE_BYTES = 48;
const logoDelay = LOGO_FRAMES * 2 * PC98_FRAME;
const TITLE_FADE = FADE_LEVELS, TITLE_WAIT = 100, TITLE_LINES = 100;
const titleReady = TITLE_FADE + TITLE_WAIT + TITLE_LINES;

export function openingAssets(bytes) {
  if (bytes.length !== 8 + LOGO_BYTES + PALETTE_BYTES + WIDTH * HEIGHT ||
      new TextDecoder().decode(bytes.subarray(0,7)) !== 'TH01OP1') throw Error('Invalid TH01 opening assets');
  const logo = bytes.subarray(8,8 + LOGO_BYTES);
  const logoPalette = Uint8Array.from({length:48},(_, i) => logo[32 + i - i % 3 + (i + 1) % 3] >>> 4);
  const patterns = Array.from({length:16},(_, pattern) => {
    const packed = logo.subarray(80 + pattern * 512,80 + (pattern + 1) * 512);
    return Uint8Array.from({length:64 * 16},(_, i) => (packed[i >> 1] >>> ((i & 1) ? 0 : 4)) & 15);
  });
  return {patterns, logoPalette, titlePalette:bytes.subarray(8 + LOGO_BYTES,8 + LOGO_BYTES + PALETTE_BYTES),
    title:bytes.subarray(8 + LOGO_BYTES + PALETTE_BYTES)};
}

export async function loadOpening() {
  const path = 'assets/th01-opening.bin';
  const content = globalThis.__eaglerPC98Content;
  const response = content ? await content.fetch(path) : await fetch(new URL(path,import.meta.url));
  // Installed content packs built before the original-disc import still start.
  if (response.status === 404) return null;
  if (!response.ok) throw Error('TH01 opening asset: HTTP ' + response.status);
  return openingAssets(new Uint8Array(await response.arrayBuffer()));
}

function random(seed) {
  return limit => {
    seed = (Math.imul(seed,0x015a4e35) + 1) | 0;
    return ((seed >>> 16) & 0x7fff) % limit;
  };
}

export function logoPose(frame) {
  const pattern = frame < 50 || frame >= 170 ? -1 :
    frame < 55 ? 0 : frame < 60 ? 2 : frame < 65 ? 4 : frame < 110 ? 6 :
      frame < 155 ? 8 : frame < 160 ? 10 : frame < 165 ? 12 : 14;
  const waveFrame = frame - 90;
  const wave = waveFrame >= 0 && waveFrame < 40 ?
    {length:3 + Math.abs(waveFrame - 20), amplitude:4 * (20 - Math.abs(waveFrame - 20)), phase:4 * waveFrame} : null;
  const tone = frame <= 180 ? Math.min(100,2 * (frame + 1)) : Math.max(0,100 - 2 * (frame - 180));
  return {pattern, wave, tone};
}

function logoMotion() {
  const irand = random(1);
  const stars = Array.from({length:50},() => [irand(WIDTH),irand(HEIGHT),irand(32) + 6]);
  const circles = Array.from({length:4},(_, i) => [(i + 1) * 128,320 - i * 80,-8,8]);
  return {stars,circles};
}

function advanceLogo({stars,circles},frame) {
  const angle = (64 + frame) * Math.PI / 128;
  for (const star of stars) {
    const length = star[2];
    star[0] = (star[0] + Math.floor(Math.cos(angle) * length) + WIDTH) % WIDTH;
    star[1] = (star[1] + Math.floor(Math.sin(angle) * length) + HEIGHT) % HEIGHT;
  }
  for (const circle of circles) {
    circle[0] += circle[2];
    circle[1] += circle[3];
    if (circle[0] <= 32 || circle[0] > 607) circle[2] *= -1;
    if (circle[1] <= 32 || circle[1] > 367) circle[3] *= -1;
  }
}

function titleLines() {
  // The separate OP executable starts with master.lib's default seed.
  const irand = random(1), used = new Set(), rows = [];
  while (rows.length < TITLE_LINES * 2) {
    const y = irand(HEIGHT);
    if (!used.has(y)) {used.add(y); rows.push(y);}
  }
  return rows;
}

function palette4(rgb,tone,limit = 15) {
  return Uint32Array.from({length:16},(_, i) => {
    const component = j => Math.min(limit,Math.floor(rgb[i * 3 + j] * tone / 100)) * 17;
    return 0xff000000 | component(0) | component(1) << 8 | component(2) << 16;
  });
}

export class Opening {
  constructor(context,assets,start) {
    this.context = context;
    this.assets = assets;
    this.titleAt = start + logoDelay;
    this.logoAt = start;
    this.image = context.createImageData(WIDTH,HEIGHT);
    this.rgba = new Uint32Array(this.image.data.buffer);
    this.indexed = new Uint8Array(WIDTH * HEIGHT);
    this.motion = logoMotion();
    this.motionFrame = 0;
    this.rows = titleLines();
    this.last = -1;
  }
  phase(now) {
    if (now < this.titleAt) return 'logo';
    return (now - this.titleAt) / PC98_FRAME < titleReady ? 'title' : 'hit-key';
  }
  press(now) {
    if (this.phase(now) === 'hit-key') return true;
    if (now < this.titleAt && !this.skipLogo) {
      this.skipLogo = {at:now,frame:Math.floor((now-this.logoAt)/(2*PC98_FRAME))};
      this.titleAt = now + FADE_LEVELS * PC98_FRAME;
      // The last logo frame is held while its palette drops to black.
      this.last = -1;
    } else if (now < this.titleAt) return false;
    else this.titleAt = now - titleReady * PC98_FRAME - 1;
    return false;
  }
  render(now) {
    if (now < this.titleAt) {
      const frame = this.skipLogo ? LOGO_FRAMES + fadeStep(now-this.skipLogo.at) :
        Math.max(0,Math.floor((now - this.logoAt) / (2 * PC98_FRAME)));
      if (this.last === frame) return;
      this.last = frame;
      if (this.skipLogo) {
        this.drawLogo(this.skipLogo.frame,false);
        fadePixels(this.image.data,this.image.data,frame-LOGO_FRAMES,false);
        this.context.putImageData(this.image,0,0);
      } else this.drawLogo(frame);
    } else {
      const frame = Math.max(0,Math.floor((now - this.titleAt) / PC98_FRAME));
      const shown = Math.min(frame,titleReady + 1) + (frame >= titleReady && (frame - titleReady) % 70 < 50 ? 1 : 0);
      if (this.last === 2*LOGO_FRAMES + shown) return;
      this.last = 2*LOGO_FRAMES + shown;
      this.drawTitle(frame);
    }
  }
  show(indexed,palette,paint=true) {
    for (let i = 0; i < indexed.length; ++i) this.rgba[i] = palette[indexed[i]];
    if (paint) this.context.putImageData(this.image,0,0);
  }
  drawLogo(frame,paint=true) {
    while (this.motionFrame < frame) advanceLogo(this.motion,this.motionFrame++);
    this.indexed.fill(0);
    for (const [x,y] of this.motion.stars) if (x >= 96 && x < 544 && y >= 100 && y < 300) {
      this.indexed[y * WIDTH + x] = 5;
    }
    for (let i = 3; i >= 0; --i) {
      const [x,y] = this.motion.circles[i];
      for (let dy = -96; dy <= 96; ++dy) {
        const row = y + dy;
        if (row < 100 || row >= 300) continue;
        const half = Math.floor(Math.sqrt(96 * 96 - dy * dy));
        const left = Math.max(96,x - half), right = Math.min(544,x + half + 1);
        if (left < right) this.indexed.fill(4 - i,row * WIDTH + left,row * WIDTH + right);
      }
    }
    const {pattern,wave,tone} = logoPose(frame);
    if (pattern >= 0) for (let y = 0; y < 16; ++y) {
      const angle = wave ? (Math.floor(y * 256 / wave.length) + wave.phase) * Math.PI / 128 : 0;
      const dx = wave ? (Math.round(127 * Math.sin(angle)) * wave.amplitude) >> 7 : 0;
      for (let i = 0; i < 2; ++i) for (let x = 0; x < 64; ++x) {
        const color = this.assets.patterns[pattern + i][y * 64 + x];
        const px = 256 + i * 64 + x + dx;
        if (color && px >= 96 && px < 544) this.indexed[(192 + y) * WIDTH + px] = color;
      }
    }
    this.show(this.indexed,palette4(this.assets.logoPalette,tone),paint);
  }
  drawTitle(frame) {
    this.titleImage(frame + 1);
    this.context.putImageData(this.image,0,0);
    const sweep = frame - TITLE_FADE - TITLE_WAIT;
    if (sweep >= 0 && sweep < TITLE_LINES) {
      this.context.fillStyle = '#fff';
      for (const row of this.rows.slice(sweep * 2,sweep * 2 + 2)) this.context.fillRect(0,row,WIDTH,1);
    }
    if (frame >= titleReady && (frame - titleReady) % 70 < 50) {
      this.context.fillStyle = '#fff';
      this.context.font = 'bold 16px monospace';
      this.context.textAlign = 'center';
      this.context.textBaseline = 'top';
      this.context.fillText('ＨＩＴ　ＫＥＹ',304,306);
    }
  }
  titleImage(level=15) {
    this.show(this.assets.title,palette4(this.assets.titlePalette,100,level),false);
    return this.image;
  }
}
