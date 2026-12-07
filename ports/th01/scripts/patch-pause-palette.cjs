// Apply after patch-sariel-wind.cjs, using the WABT version in this directory.
// node patch-pause-palette.cjs <input.wasm> <output.wasm>
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync,writeFileSync} = require('node:fs');
const [source,target] = process.argv.slice(2);
const core = readFileSync(source);
assert.equal(createHash('sha256').update(core).digest('hex'),
  'bc92927d31c6eb1082b8a27c4f58ba4c8472ce1bbfb2ddc2e1dc98afccfd05b0');

require('wabt')().then(wabt => {
  const original = wabt.readWasm(core,{readDebugNames:true});
  original.generateNames();
  original.applyNames();
  const wat = original.toText({foldExprs:false,inlineExport:false});
  const begin = wat.indexOf('            loop $L786\n');
  const end = wat.indexOf('br_if $L786',begin);
  const loop = wat.slice(begin,end);
  const scale = 'i32.const 40\n                i32.mul\n                i32.const 100\n                i32.div_u';
  assert.equal(loop.split(scale).length,4);
  // Convert 8-bit RGB back to VRAM's 4-bit DAC, darken, then expand to RGB.
  // Keep the existing skip for palette index 7 and menu/overlay conditions.
  const adjusted = loop.replaceAll(scale, 'i32.const 17\n                i32.div_u\n                '+scale+
    '\n                i32.const 17\n                i32.mul');
  const output = wabt.parseWat('pause-palette.wat',wat.slice(0,begin)+adjusted+wat.slice(end),
    {sat_float_to_int:true,bulk_memory:true});
  output.resolveNames();
  output.validate();
  writeFileSync(target,Buffer.from(output.toBinary({write_debug_names:true}).buffer));
});
