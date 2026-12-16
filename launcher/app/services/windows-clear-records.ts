import {PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
import type {SaveProgress} from './cloud-saves';
import {readLocalSaveFiles} from './local-save-storage';

const difficulties = ['easy', 'normal', 'hard', 'lunatic', 'extra'] as const;

// Native CR blocks end with an aggregate spell block after the playable loadouts.
const layouts = {
  th14: {magic: 'TH41', headerVersion: 5, blockVersion: 1, loadouts: 6, shots: 2, rowSize: 28, blockSize: 0x5298, statsSize: 0x42c,
    starts: 0x7b8, clears: 0x7c0, oneCredit: 0x7dc, practice: 0x7f0},
  th16: {magic: 'TH61', headerVersion: 2, blockVersion: 1, loadouts: 4, shots: 1, rowSize: 32, blockSize: 0x5318, statsSize: 0x42c,
    starts: 0x5154, clears: 0x5160, oneCredit: 0x517c, practice: 0x5190},
  th17: {magic: 'TH71', headerVersion: 1, blockVersion: 2, loadouts: 9, shots: 3, rowSize: 32, blockSize: 0x4820, statsSize: 0x4b0,
    starts: 0x465c, clears: 0x4668, oneCredit: 0x4684, practice: 0x4698},
} as const;
type Game = keyof typeof layouts;

function invalid(): never { throw new Error('Invalid native score file'); }

// These score containers use the same 16-byte shuffle and MSB-first LZSS.
function decodeScorePayload(packed: Uint8Array, size: number) {
  const stream = packed.slice();
  const tail = packed.length % 16;
  const end = packed.length - (tail < 4 ? tail : 0) - (packed.length & 1);
  let cursor = 0, key = 0xac;
  for (let base = 0; base < end; base += 16) {
    const length = Math.min(16, end - base);
    for (let parity = 1; parity <= 2; parity++) {
      for (let pos = length - parity; pos >= 0; pos -= 2) {
        stream[base + pos] = packed[cursor++]! ^ key;
        key = (key + 0x35) & 255;
      }
    }
  }

  const result = new Uint8Array(size), ring = new Uint8Array(8192);
  let bit = 0, written = 0;
  function bits(width: number) {
    if (bit + width > stream.length * 8) invalid();
    let value = 0;
    for (let i = 0; i < width; i++, bit++) value = (value << 1) | ((stream[bit >>> 3]! >>> (7 - (bit & 7))) & 1);
    return value;
  }
  function put(value: number) {
    result[written++] = value;
    ring[written & 8191] = value; // The first byte is written to slot 1.
  }
  while (written < size) {
    if (bits(1)) put(bits(8));
    else {
      const offset = bits(13), length = bits(4) + 3;
      if (!offset || length > size - written) invalid();
      for (let i = 0; i < length; i++) put(ring[(offset + i) & 8191]!);
    }
  }
  // The native writers emit the 14-bit zero terminator, dropping the last
  // partial byte. Imported files can also retain its zero padding.
  const remaining = stream.length * 8 - bit;
  if (remaining < 7 || remaining > 21 || bits(remaining) !== 0) invalid();
  return result;
}

function loadoutProgress(game: Game, id: number, block: DataView): SaveProgress[] {
  const layout = layouts[game];
  const character = Math.floor(id / layout.shots);
  const shot = layout.shots === 1 ? null : id % layout.shots;
  return difficulties.map((difficulty, rank) => {
    const clearCount = block.getUint32(layout.clears + rank * 4, true);
    const oneCreditClear = block.getUint32(layout.oneCredit + rank * 4, true) > 0;
    let bestScore: number | null = null;
    for (let row = 0; row < 10; row++) {
      const entry = 0x10 + (rank * 10 + row) * layout.rowSize;
      if (!block.getBigUint64(entry + 16, true)) continue; // Default rankings have no timestamp.
      // Player Data displays the stored score followed by the continue count.
      bestScore = Math.max(bestScore ?? 0, block.getUint32(entry, true) * 10 + block.getUint8(entry + 5));
    }
    const cleared = clearCount > 0 || oneCreditClear;
    // Starts are counted per loadout. Reached flags identify played difficulties.
    const stages = layout.practice + rank * 8 * 8;
    let attempted = cleared || bestScore !== null;
    for (let stage = 1; stage <= 7 && !attempted; stage++) attempted = block.getUint8(stages + stage * 8 + 5) !== 0;
    return {character, shot, difficulty, cleared, oneCreditClear, clearCount,
      playCount: attempted ? null : 0, bestScore, playtimeSeconds: null};
  });
}

export function parseWindowsClearRecords(game: Game, file: Uint8Array) {
  const layout = layouts[game];
  const header = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length <= 24 || file.length > 2 * 1024 * 1024 || String.fromCharCode(...file.subarray(0, 4)) !== layout.magic ||
      header.getUint16(8, true) !== layout.headerVersion || header.getUint32(4, true) !== file.length ||
      header.getUint32(16, true) !== file.length - 24) invalid();
  const size = header.getUint32(20, true);
  if (!size || size > layout.blockSize * (layout.loadouts + 1) + layout.statsSize) invalid();
  const bytes = decodeScorePayload(file.subarray(24), size);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (offset: number) => view.getUint32(offset, true);
  const progress: SaveProgress[] = [];
  const seen = new Set<number>();
  let playCount = 0, playFrames = 0, playtimeSeconds: number | null = null;
  for (let base = 0; base < size;) {
    if (size - base < 12 || view.getUint16(base + 2, true) !== layout.blockVersion) invalid();
    const tag = view.getUint16(base, true), length = word(base + 8);
    const isCharacter = tag === 0x5243; // CR or ST
    if ((!isCharacter && tag !== 0x5453) || length !== (isCharacter ? layout.blockSize : layout.statsSize) ||
        length > size - base) invalid();
    let checksum = 0;
    for (let pos = base + 8; pos < base + length; pos++) checksum += bytes[pos]!;
    if (checksum !== word(base + 4)) invalid();
    if (isCharacter) {
      const id = word(base + 12);
      if (id > layout.loadouts || seen.has(id)) invalid();
      seen.add(id);
      if (id < layout.loadouts) {
        playCount += word(base + layout.starts);
        if (game === 'th14') playFrames += word(base + 0x7bc);
        progress.push(...loadoutProgress(game, id, new DataView(bytes.buffer, bytes.byteOffset + base, length)));
      }
    } else {
      if (playtimeSeconds !== null) invalid();
      playtimeSeconds = Number(view.getBigUint64(base + 0x48, true)) / 100;
    }
    base += length;
  }
  if (!progress.length) invalid();
  // th14 Player Data counts gameplay frames per character and shot.
  return {progress, playCount, playtimeSeconds: game === 'th14' ? playFrames / 60 : playtimeSeconds};
}

export async function readWindowsClearRecords(game: Game, language: string, factory = globalThis.indexedDB) {
  const [file] = await readLocalSaveFiles(game, [PRODUCT_GAMES[game].storage.scoreFile], language, factory);
  return file ? parseWindowsClearRecords(game, new Uint8Array(await file.arrayBuffer())) : null;
}
