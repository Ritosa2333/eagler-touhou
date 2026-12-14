// Rebuild the Sariel rendering fix from the previous checked-in core:
// node patch-sariel-wind.cjs <input.wasm> <output.wasm>
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');

const [source, target] = process.argv.slice(2);
const wasm = readFileSync(source);
assert.equal(createHash('sha256').update(wasm).digest('hex'),
  '12e249fdb974da4f12440e0033bc0a88e60fab6d95f626293c2a1db446422c42');

function readUleb(at) {
  let value = 0, shift = 0, byte;
  do {
    byte = wasm[at++];
    value |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);
  return [value, at];
}

function leb(value, signed = false) {
  const out = [];
  for (;;) {
    const byte = value & 0x7f;
    value >>>= 7;
    if (!value && !(signed && (byte & 0x40))) return [...out, byte];
    out.push(byte | 0x80);
  }
}

let section = 8;
while (wasm[section] !== 10) {
  const [length, start] = readUleb(section + 1);
  section = start + length;
}
const [codeLength, codeStart] = readUleb(section + 1);
let [, entry] = readUleb(codeStart);
// Function 173 is th01::render_stage_background__ (no imports or parameters).
for (let i = 0; i < 173; i++) {
  const [length, start] = readUleb(entry);
  entry = start + length;
}
const [bodyLength, bodyStart] = readUleb(entry);
const body = wasm.subarray(bodyStart, bodyStart + bodyLength);
const scratch = 24;
const edits = [];

function maskStores(prefix, color, offset = 0) {
  const memarg = [0, ...leb(offset)]; // Byte access, alignment 1.
  const store = [0x41, color, 0x3a, ...memarg];
  const needle = Buffer.from([...prefix, ...store]);
  const replacement = Buffer.from([
    ...prefix,
    0x22, scratch,        // local.tee address
    0x2d, ...memarg,      // i32.load8_u
    0x41, 12, 0x46,      // i32.const COL_AIR; i32.eq
    0x04, 0x40,          // if (no result)
    0x20, scratch, ...store,
    0x0b,                // end
  ]);
  for (let at = body.indexOf(needle); at !== -1; at = body.indexOf(needle, at + needle.length)) {
    edits.push({ at, length: needle.length, replacement });
  }
}

// The original wind only paints into palette index 12 on the background page.
// The port redraws that page before these stores, so the destination supplies
// the same mask. Keep every stripe's existing position, timing, and color.
maskStores([], 2, 3892192); // Leading stripe (eight unrolled byte stores).
for (let displacement = 40960; displacement <= 40963; displacement++) {
  for (const color of [2, 3, 4]) maskStores([0x41, ...leb(displacement, true), 0x6a], color);
}
assert.equal(edits.length, 24);
edits.sort((a, b) => a.at - b.at);
const parts = [Buffer.from([1, scratch + 1, 0x7f])]; // One group of i32 locals.
let cursor = 3;
for (const { at, length, replacement } of edits) {
  parts.push(body.subarray(cursor, at), replacement);
  cursor = at + length;
}
parts.push(body.subarray(cursor));
const patched = Buffer.concat(parts);
const patchedCode = Buffer.concat([
  wasm.subarray(codeStart, entry), Buffer.from(leb(patched.length)), patched,
  wasm.subarray(bodyStart + bodyLength, codeStart + codeLength),
]);
const output = Buffer.concat([
  wasm.subarray(0, section + 1), Buffer.from(leb(patchedCode.length)), patchedCode,
  wasm.subarray(codeStart + codeLength),
]);
assert.ok(WebAssembly.validate(output));
writeFileSync(target, output);
