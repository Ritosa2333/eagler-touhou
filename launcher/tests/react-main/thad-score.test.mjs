import {describe, expect, it} from 'vitest';
import {parseThadProgress} from '../../app/services/thad-score';

function scoreFile(fields) {
  const i32 = (value) => {
    const bytes = Buffer.alloc(4);
    bytes.writeInt32LE(value);
    return bytes;
  };
  const record = (type, name, bytes) =>
    Buffer.concat([Buffer.of(type), i32(name.length), Buffer.from(name), i32(bytes.length), bytes]);
  const entries = Object.entries(fields).flatMap(([name, value]) => {
    const bytes = Buffer.alloc(12);
    bytes.writeDoubleLE(value, 4);
    return [record(255, name, bytes), record(2, name + '_size', i32(bytes.length))];
  });
  return Buffer.concat([Buffer.from('RecordBufferFile'), i32(entries.length), ...entries]);
}

describe('THAD 1.10a score progress', () => {
  it('reads all six loadouts and uses the original ending and ranking keys', () => {
    const rows = parseThadProgress(scoreFile({
      'TotalClearCount1.000000ReimuA': 2, NormalReimuA: 1, TotalPlayCountReimuA: 10,
      'TotalClearCount2.000000MarisaB': 1, TotalPlayCountMarisaB: 3,
      ExtraOsloB: 1, Ranking_31_3_Score0: 350000, Ranking_31_3_Score1: 0,
      'HIGH_SCORE3.00000012': 1000000,
    }));
    expect(rows).toHaveLength(30);
    const cell = (character, shot, difficulty) =>
      rows.find(row => row.character === character && row.shot === shot && row.difficulty === difficulty);
    expect(cell(0, 0, 'normal')).toMatchObject({cleared: true, oneCreditClear: true, clearCount: 2});
    expect(cell(1, 1, 'hard')).toMatchObject({cleared: true, oneCreditClear: false, clearCount: 1});
    expect(cell(2, 1, 'extra')).toMatchObject({cleared: true, oneCreditClear: true});
    expect(cell(2, 0, 'lunatic')).toMatchObject({cleared: false, bestScore: 350000, playCount: null});
    expect(cell(0, 0, 'easy')).toMatchObject({cleared: null, playCount: null});
    expect(cell(0, 1, 'lunatic')).toMatchObject({cleared: false, bestScore: null, playCount: 0});
  });

  it('rejects corrupt entries and recognizes an empty score file', () => {
    expect(parseThadProgress(scoreFile({})).every(row => row.cleared === false && row.playCount === 0)).toBe(true);
    expect(() => parseThadProgress(Buffer.from('unrelated data'))).toThrow(/score/i);
    expect(() => parseThadProgress(scoreFile({EasyReimuA: 1}).subarray(0, -1))).toThrow(/score/i);
  });
});
