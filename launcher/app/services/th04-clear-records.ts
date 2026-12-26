import type {SaveProgress} from './cloud-saves';
import {readLocalSaveFiles} from './local-save-storage';

const ranks = ['easy', 'normal', 'hard', 'lunatic', 'extra'] as const;

export function parseTh04Records(score?: Uint8Array, config?: Uint8Array) {
  if (score && score.length !== 1500 && score.length !== 1518) throw Error('Invalid TH04 score file');
  const view = score && new DataView(score.buffer, score.byteOffset, score.length);
  const stars = score && new TextDecoder().decode(score.subarray(1500, 1508)) === 'TH4CLR1\0' ? score.subarray(1508) : undefined;
  const progress: SaveProgress[] = [];
  for (let character = 0; character < 2; character++) {
    for (const [rank, difficulty] of ranks.entries()) {
      // Rankings are shared by both shots. The port saves scores in tens.
      const index = character * 5 + rank;
      const bestScore = (view?.getInt32(index * 150 + 10, true) ?? 0) * 10 || null;
      for (let shot = 0; shot < 2; shot++) {
        const style = character * 2 + shot;
        const oneCreditClear = config?.[12 + style * 5 + rank] === 1;
        const cleared = oneCreditClear || !!((stars?.[index] ?? 0) & (1 << shot));
        progress.push({character, shot, difficulty, cleared, oneCreditClear, bestScore,
          clearCount: null, playtimeSeconds: null, playCount: cleared || bestScore ? null : 0});
      }
    }
  }
  return {progress, playCount: null, playtimeSeconds: null};
}

export async function readTh04Records() {
  const files = await readLocalSaveFiles('th04', ['th04_score.dat', 'th04_game.cfg'], 'ja', indexedDB);
  if (!files.length) return null;
  const read = async (name: string) => {
    const file = files.find(file => file.name === name);
    return file && new Uint8Array(await file.arrayBuffer());
  };
  return parseTh04Records(await read('th04_score.dat'), await read('th04_game.cfg'));
}
