import type {SaveProgress} from './cloud-saves';

const header = 'RecordBufferFile';
const difficulties = ['Easy', 'Normal', 'Hard', 'Lunatic', 'Extra'] as const;
const characters = ['Reimu', 'Marisa', 'Oslo'];

/** Danmakufu CommonData stores each value and its byte length as two records. */
function readThadScore(bytes: Uint8Array) {
  const decoder = new TextDecoder('shift_jis');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records = new Map<string, {type: number; data: Uint8Array}>();
  let offset = 0;
  const invalid = () => new Error('Invalid THAD score file');
  const take = (size: number) => {
    if (size < 0 || size > bytes.length - offset) throw invalid();
    const start = offset;
    offset += size;
    return bytes.subarray(start, offset);
  };
  const readInt = () => {
    take(4);
    return view.getInt32(offset - 4, true);
  };
  if (decoder.decode(take(header.length)) !== header) throw invalid();
  const count = readInt();
  if (count < 0 || count > Math.floor((bytes.length - offset) / 9)) throw invalid();
  for (let index = 0; index < count; index++) {
    const type = take(1)[0];
    const key = decoder.decode(take(readInt()));
    const data = take(readInt());
    if (records.has(key)) throw invalid();
    records.set(key, {type, data});
  }
  if (offset !== bytes.length) throw invalid();
  return (key: string) => {
    const entry = records.get(key);
    const length = records.get(key + '_size');
    if (!entry || entry.type !== 255 || length?.type !== 2 || length.data.length !== 4) return null;
    const size = new DataView(length.data.buffer, length.data.byteOffset, 4).getInt32(0, true);
    if (size !== entry.data.length || size < 4) return null;
    const data = new DataView(entry.data.buffer, entry.data.byteOffset, size);
    const kind = data.getInt32(0, true);
    if (kind === 2 && size === 5) return data.getUint8(4) === 1 ? 1 : 0;
    if (kind !== 0 || size !== 12) return null;
    const value = data.getFloat64(4, true);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  };
}

export function parseThadProgress(bytes?: Uint8Array): SaveProgress[] {
  const read = bytes ? readThadScore(bytes) : () => null;
  return characters.flatMap((name, character) => ['A', 'B'].flatMap((letter, shot) => {
    const loadout = name + letter;
    const totalPlays = read('TotalPlayCount' + loadout) ?? 0;
    return difficulties.map((rank, index) => {
      const clearCount = read('TotalClearCount' + index + '.000000' + loadout) ??
        read('TotalClearCount' + index + loadout) ?? 0;
      const oneCreditClear = read(rank + loadout) === 1;
      const cleared = oneCreditClear || clearCount > 0;
      const ranking = 'Ranking_' + (character + 1) + (shot + 1) + '_' + index + '_Score';
      let bestScore: number | null = null;
      for (let slot = 0; slot < 10; slot++) {
        const score = read(ranking + slot);
        if (score && score > (bestScore ?? 0)) bestScore = score;
      }
      // Native play counts are per loadout, while rankings and clears are per difficulty.
      const knownUnused = !cleared && bestScore === null && totalPlays === 0;
      return {character, shot, difficulty: rank.toLowerCase() as SaveProgress['difficulty'],
        cleared: cleared ? true : bestScore !== null || knownUnused ? false : null,
        oneCreditClear, clearCount, playCount: knownUnused ? 0 : null, bestScore, playtimeSeconds: null};
    });
  }));
}
