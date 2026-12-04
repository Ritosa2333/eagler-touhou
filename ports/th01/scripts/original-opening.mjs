import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

export const OPENING_ASSET = 'assets/th01-opening.bin';
const DISC_SHA1 = '84c720bcb14a712a4ffb89f9b664c3e4f21687ec';
const WIDTH = 640, HEIGHT = 400;

// The TH01 GRP variant uses Pi compression but stores four-bit RGB values.
// Format reference: https://mooncore.eu/bunny/txt/pi-pic.htm
export function decodeGrp(grp) {
  const palette = grp.subarray(18, 66);
  const pixels = Buffer.alloc(WIDTH * HEIGHT);
  const recent = Array.from({length: 16}, (_, color) =>
    Uint8Array.from({length: 16}, (_, rank) => (color - rank) & 15));
  let bitOffset = 66 * 8, out = 0, color = 0;
  function bit() {
    if (bitOffset >= grp.length * 8) throw Error('TH01 GRP bitstream ended early');
    const n = bitOffset++;
    return (grp[n >>> 3] >>> (7 - (n & 7))) & 1;
  }
  function bits(n) {
    let value = 0;
    while (n-- > 0) value = (value << 1) | bit();
    return value;
  }
  function delta() {
    const rank = bit() ? bit() : !bit() ? 2 + bit() : !bit() ? 4 + bits(2) : 8 + bits(3);
    const row = recent[color];
    color = row[rank];
    row.copyWithin(1, 0, rank);
    row[0] = color;
    pixels[out++] = color;
  }
  function repetition(first = false) {
    let previous = -1;
    while (out < pixels.length) {
      const code = bit() ? (bit() ? 3 + bit() : 2) : bit();
      if (code === previous) break;
      previous = code;
      let lengthBits = 0;
      while (bit()) ++lengthBits;
      const length = ((1 << lengthBits) + bits(lengthBits) - Number(first)) * 2;
      first = false;
      const distance = code === 0 ? (out < 4 || pixels[out - 1] === pixels[out - 2] ? 2 : 4)
        : [0, WIDTH, WIDTH * 2, WIDTH - 1, WIDTH + 1][code];
      const end = Math.min(out + length, pixels.length);
      while (out < end) {
        const from = out - distance;
        pixels[out++] = pixels[from >= 0 ? from : from & 1];
      }
      color = pixels[out - 1];
    }
  }
  delta(); delta(); repetition(true);
  while (out < pixels.length) {
    delta(); delta();
    if (out < pixels.length && !bit()) repetition();
  }
  return {palette, pixels};
}

export async function importOpening(isoPath) {
  const iso = await readFile(isoPath);
  if (createHash('sha1').update(iso).digest('hex') !== DISC_SHA1) {
    throw Error('Expected pc98-touhou-cd.iso (SHA-1 ' + DISC_SHA1 + ')');
  }
  // Extents from the TH01 directory of this exact, hash-verified ISO.
  const logo = iso.subarray(1908736, 1908736 + 8272); // TOUHOU.DAT (BFNT)
  const title = decodeGrp(iso.subarray(1683456, 1683456 + 3568)); // REIIDEN2/3.GRP (same extent)
  return Buffer.concat([Buffer.from('TH01OP1\0'), logo, title.palette, title.pixels]);
}
