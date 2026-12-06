// node patch-orb-reset.cjs <input.wasm> <output.wasm>
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');
const [source, target] = process.argv.slice(2);
const bytes = readFileSync(source);
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '02a990eb930e52f340f27309312f954d60fa88b698b92fd742866d26d9194a3d');

require('wabt')().then(wabt => {
  const original = wabt.readWasm(bytes, {readDebugNames: true});
  original.generateNames();
  original.applyNames();
  const wat = original.toText({foldExprs: false, inlineExport: false});
  const start = wat.indexOf('  (func $th01::orbs_reset__ ');
  const end = wat.indexOf('\n  (func ', start + 1);
  const body = wat.slice(start, end);

  // The old loop addressed eight slots via negative offsets from their end.
  // That end address was outside rebuild-nine's relocation range. Clear all
  // nine relocated slots before the existing launch setup, alongside the
  // already-reset portal timers and pair-collision state.
  const oldClear = `    i32.const -768
    local.set $l0
    loop $L6
${Array.from({length: 12}, (_, i) => `      local.get $l0
      i32.const ${2538576 + i}
      i32.add
      i32.const 0
      i32.store8`).join('\n')}
      local.get $l0
      i32.const 12
      i32.add
      local.tee $l0
      br_if $L6
    end`;
  const clear = `    i32.const 4171008
    i32.const 0
    i32.const ${9 * 96}
    memory.fill`;
  assert.equal(body.split(oldClear).length, 2);
  const patched = wabt.parseWat('orb-reset.wat', wat.slice(0, start) + body.replace(oldClear, clear) + wat.slice(end),
    {sat_float_to_int: true, bulk_memory: true});
  patched.resolveNames();
  patched.validate();
  writeFileSync(target, Buffer.from(patched.toBinary({write_debug_names: true}).buffer));
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
