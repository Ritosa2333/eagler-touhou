// Generated from common/browser/pc98-palette.mjs by common/tools/sync-pc98-palette.mjs.
export const PC98_FRAME = 440000 / 24830;
export const FADE_LEVELS = 16;
const MAX_DAC = FADE_LEVELS - 1, DAC_TO_BYTE = 255 / MAX_DAC;

// Packed RGBA for the Uint32 view of a little-endian Canvas ImageData buffer.
export function pc98Palette(rgb, tone = 100, limit = MAX_DAC) {
  return Uint32Array.from({length: FADE_LEVELS}, (_, i) => {
    const channel = j => Math.min(limit, Math.floor(rgb[i * 3 + j] * tone / 100)) * DAC_TO_BYTE;
    return 0xff000000 | channel(0) | channel(1) << 8 | channel(2) << 16;
  });
}

export function fadePixels(source, target, level, inward) {
  for (let i = 0; i < source.length; i += 4) {
    for (let j = 0; j < 3; ++j) {
      const channel = Math.floor(source[i + j] / DAC_TO_BYTE);
      target[i + j] = (inward ? Math.min(channel, level) : Math.max(0, channel - level)) * DAC_TO_BYTE;
    }
    target[i + 3] = 255;
  }
}

export function fadeStep(elapsed) {
  return Math.min(MAX_DAC, Math.floor(Math.max(0, elapsed) / PC98_FRAME));
}
