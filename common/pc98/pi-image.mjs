// Pi's 16-color pixel stream, after the caller reads the image header and palette.
// Format reference: https://mooncore.eu/bunny/txt/pi-pic.htm
export function decodePi16(stream, width, height) {
  const pixels = new Uint8Array(width * height);
  const recent = Array.from({length: 16}, (_, color) =>
    Uint8Array.from({length: 16}, (_, rank) => (color - rank) & 15));
  let bitOffset = 0, out = 0, color = 0;
  function bit() {
    if (bitOffset >= stream.length * 8) throw Error('Pi bitstream ended early');
    const n = bitOffset++;
    return (stream[n >>> 3] >>> (7 - (n & 7))) & 1;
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
        : [0, width, width * 2, width - 1, width + 1][code];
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
  return pixels;
}
