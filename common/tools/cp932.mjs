// Use the same two-byte little-endian lookup table on the web and SDL hosts.
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';

export function cp932Map() {
  const decoder = new TextDecoder('shift_jis');
  const mapping = Buffer.alloc(65536 * 2);
  for (let code = 0; code < 65536; ++code) {
    const bytes = code < 256 ? Uint8Array.of(code) : Uint8Array.of(code >> 8, code & 255);
    const value = decoder.decode(bytes);
    mapping.writeUInt16LE(value.length === 1 && value !== '�' ? value.charCodeAt(0) : 0x30fb, code * 2);
  }
  return mapping;
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw Error('Usage: node cp932.mjs OUTPUT_FILE');
  const output = process.argv[2];
  mkdirSync(dirname(output), {recursive: true});
  writeFileSync(output, cp932Map());
}
