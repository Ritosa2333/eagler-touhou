import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';

/** Runtime-owned encoding map; font outlines remain shared Host content. */
export function createCp932Map() {
  const bytes = new Uint8Array(65536 * 2), view = new DataView(bytes.buffer);
  const decoder = new TextDecoder('shift_jis');
  for (let code = 0; code < 65536; code++) {
    const text = decoder.decode(code < 256 ? Uint8Array.of(code) : Uint8Array.of(code >> 8, code & 255));
    view.setUint16(code * 2, text.length === 1 && text !== '\ufffd' ? text.charCodeAt(0) : 0x30fb, true);
  }
  return bytes;
}

// Use the same two-byte little-endian lookup table on the web and SDL hosts.
export function cp932Map() { return Buffer.from(createCp932Map()); }

if (import.meta.main) {
  if (process.argv.length !== 3) throw Error('Usage: node cp932.mjs OUTPUT_FILE');
  const output = process.argv[2];
  mkdirSync(dirname(output), {recursive: true});
  writeFileSync(output, cp932Map());
}
