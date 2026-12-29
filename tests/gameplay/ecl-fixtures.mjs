export const bits = f => {
  const b = Buffer.alloc(4);
  b.writeFloatLE(f);
  return b.readInt32LE();
};
export function ins(op, args = [], refs = 0, time = 0) {
  const b = Buffer.alloc(16 + args.length * 4);
  b.writeInt32LE(time);
  b.writeUInt16LE(op, 4);
  b.writeUInt16LE(b.length, 6);
  b.writeUInt16LE(refs, 8);
  b[10] = 255;
  b[11] = args.length;
  // Operands can be signed integers or raw 32-bit float bit patterns.
  args.forEach((v, i) => b.writeInt32LE(v | 0, 16 + i * 4));
  return b;
}
export function call(name, values, refs = 0) {
  const text = Buffer.from(name + '\0'),
    nameSize = (text.length + 3) & ~3,
    b = Buffer.alloc(20 + nameSize + values.length * 8);
  b.writeUInt16LE(11, 4);
  b.writeUInt16LE(b.length, 6);
  b.writeUInt16LE(refs, 8);
  b[10] = 255;
  b[11] = values.length + 1;
  b[12] = 24;
  b.writeUInt32LE(nameSize, 16);
  text.copy(b, 20);
  values.forEach(([from, to, value], i) => {
    const p = 20 + nameSize + i * 8;
    b[p] = from.charCodeAt();
    b[p + 1] = to.charCodeAt();
    b.writeInt32LE(value, p + 4);
  });
  return b;
}
export function resource(scripts) {
  const names = Object.keys(scripts).sort(),
    text = Buffer.from(names.join('\0') + '\0'),
    start = (36 + names.length * 4 + text.length + 3) & ~3,
    header = Buffer.alloc(start);
  header.write('SCPT');
  header.writeUInt16LE(1, 4);
  header.writeUInt16LE(names.length, 16);
  text.copy(header, 36 + names.length * 4);
  let offset = start;
  const parts = [header];
  names.forEach((name, i) => {
    header.writeUInt32LE(offset, 36 + i * 4);
    const sh = Buffer.alloc(16);
    sh.write('ECLH');
    parts.push(sh, scripts[name]);
    offset += 16 + scripts[name].length;
  });
  return {
    bytes: Buffer.concat(parts),
    names,
    start
  };
}
