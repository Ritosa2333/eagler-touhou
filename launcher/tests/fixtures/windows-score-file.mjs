// Minimal score files with checksummed native blocks and literal LZSS tokens.
// Aggregate comes first to exercise the saved block IDs rather than file order.
export function windowsScoreFile(game, {badChecksum = false} = {}) {
  const {magic, headerVersion, length, count, played, rank, starts, clears, oneCredit, practice} = {
    th14: {magic: 'TH41', headerVersion: 5, length: 0x5298, count: 6, played: 5, rank: 3, starts: 0x7b8, clears: 0x7c0, oneCredit: 0x7dc, practice: 0x7f0},
    th16: {magic: 'TH61', headerVersion: 2, length: 0x5318, count: 4, played: 2, rank: 1, starts: 0x5154, clears: 0x5160, oneCredit: 0x517c, practice: 0x5190},
    th17: {magic: 'TH71', headerVersion: 1, length: 0x4820, count: 9, played: 7, rank: 3, starts: 0x465c, clears: 0x4668, oneCredit: 0x4684, practice: 0x4698},
  }[game];
  const statsLength = game === 'th17' ? 0x4b0 : 0x42c, version = game === 'th17' ? 2 : 1;
  const payload = new Uint8Array((count + 1) * length + statsLength), view = new DataView(payload.buffer);
  function check(base, size) {
    const sum = payload.subarray(base + 8, base + size).reduce((a, b) => a + b, 0);
    view.setUint32(base + 4, sum, true);
  }
  for (let id = count; id >= 0; id--) {
    const base = (count - id) * length;
    view.setUint16(base, 0x5243, true);
    view.setUint16(base + 2, version, true);
    view.setUint32(base + 8, length, true);
    view.setUint32(base + 12, id, true);
    view.setUint32(base + 0x10, 100000, true); // Built-in ranking without a timestamp.
    if (id === played || id === count) {
      view.setUint32(base + starts, 3, true);
      view.setUint32(base + clears + rank * 4, 2, true);
      const extra = base + oneCredit + 4 * 4;
      view.setUint32(extra, 1, true);
      view.setUint32(base + clears + 4 * 4, 1, true);
      if (game === 'th14') view.setUint32(base + 0x7bc, 216015, true);
      const row = base + 0x10 + (rank * 10 + 1) * (game === 'th14' ? 28 : 32);
      view.setUint32(row, 42100, true);
      payload[row + 5] = 2;
      view.setBigUint64(row + 16, 1700000000n, true);
      payload[base + practice + 8 + 5] = 1;
    }
    check(base, length);
  }
  const stats = (count + 1) * length;
  view.setUint16(stats, 0x5453, true);
  view.setUint16(stats + 2, version, true);
  view.setUint32(stats + 8, statsLength, true);
  view.setBigUint64(stats + 0x48, 360025n, true);
  check(stats, statsLength);
  if (badChecksum) payload[stats + 4] ^= 1;

  const packed = new Uint8Array(Math.floor((payload.length * 9 + 14) / 8));
  let bit = 0;
  for (const byte of payload) {
    const token = 0x100 | byte;
    for (let i = 8; i >= 0; i--, bit++) packed[bit >>> 3] |= ((token >>> i) & 1) << (7 - (bit & 7));
  }
  const file = new Uint8Array(24 + packed.length), header = new DataView(file.buffer);
  file.set(new TextEncoder().encode(magic));
  header.setUint32(4, file.length, true);
  header.setUint16(8, headerVersion, true);
  header.setUint32(12, 0x100, true);
  header.setUint32(16, packed.length, true);
  header.setUint32(20, payload.length, true);
  file.set(packed, 24);
  const tail = packed.length % 16, end = packed.length - (tail < 4 ? tail : 0) - (packed.length & 1);
  let mask = 0xac, out = 24;
  for (let base = 0; base < end; base += 16) {
    const size = Math.min(16, end - base);
    for (const parity of [1, 2]) for (let i = size - parity; i >= 0; i -= 2) {
      file[out++] = packed[base + i] ^ mask;
      mask = (mask + 0x35) & 255;
    }
  }
  return file;
}
