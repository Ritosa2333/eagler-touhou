import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {decodePi16} from '../../../common/families/pc98/pi-image.mjs';

export const OPENING_ASSET = 'assets/th01-opening.bin';
export const MISS_ASSET = 'assets/th01-miss.bin';
const DISC_SHA1 = '84c720bcb14a712a4ffb89f9b664c3e4f21687ec';
const WIDTH = 640, HEIGHT = 400;

// This GRP variant uses a fixed 640×400 Pi stream with a four-bit RGB palette.
export function decodeGrp(grp) {
  return {palette: grp.subarray(18, 66), pixels: decodePi16(grp.subarray(66), WIDTH, HEIGHT)};
}

function importMiss(iso) {
  // MIKO.PTN in the original 東方靈異.伝 packfile: RLE, XOR 0x76.
  const packed = iso.subarray(1935360 + 263460,1935360 + 263460 + 14091).map(b => b ^ 0x76);
  const ptn = Buffer.alloc(14418);
  let written = 0;
  for (let i = 0; i < packed.length;) {
    const color = packed[i++];
    ptn[written++] = color;
    while (i < packed.length && packed[i] === color) {
      const count = 1 + packed[i+1];
      ptn.fill(color,written,written+count);
      written += count;
      i += 2;
    }
  }
  if (written !== ptn.length || ptn.toString('ascii',0,4) !== 'HPTN') throw Error('Unexpected TH01 MIKO.PTN');
  const cels = [20,21,22].map(cel => Buffer.from(Array.from({length:1024},(_, pixel) => {
    const base = 55 + cel*513 + (pixel >> 3), shift = 7 - (pixel & 7);
    let color = 0;
    for (let plane = 0; plane < 4; ++plane) color |= ((ptn[base+plane*128] >> shift) & 1) << plane;
    return color;
  })));
  return Buffer.concat([ptn.subarray(6,54),...cels]);
}

export async function importOpening(isoPath) {
  const iso = await readFile(isoPath);
  if (createHash('sha1').update(iso).digest('hex') !== DISC_SHA1) {
    throw Error('Expected pc98-touhou-cd.iso (SHA-1 ' + DISC_SHA1 + ')');
  }
  // Extents from the TH01 directory of this exact, hash-verified ISO.
  const logo = iso.subarray(1908736, 1908736 + 8272); // TOUHOU.DAT (BFNT)
  const title = decodeGrp(iso.subarray(1683456, 1683456 + 3568)); // REIIDEN2/3.GRP (same extent)
  return new Map([
    [OPENING_ASSET,Buffer.concat([Buffer.from('TH01OP1\0'), logo, title.palette, title.pixels])],
    [MISS_ASSET,importMiss(iso)],
  ]);
}
