// node patch-player-view.cjs <input.wasm> <output.wasm>
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync, writeFileSync} = require('node:fs');
const [source, target] = process.argv.slice(2);
const bytes = readFileSync(source);
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '4b0b0e94ddc939c18314dacf1d84478a9f318017083bc844fd44d4e79ba0b23d');

const renderName = '$th01::render_int_';
const menuName = '$th01::render_menu__';
const spriteName = '$th01::sprite_int__int__int_';
const textName = '$th01::ui_text_int__int__char_const*__int__bool__bool_';
const indexed = 3892192, rgba = 2577840, menu = 2577536, selected = 2577824;
const slots = 4096, scratch = 8 * slots, marker = 253;

function bounds(wat, name) {
  const start = wat.indexOf(`  (func ${name} `);
  assert(start >= 0, name);
  return [start, wat.indexOf('\n  (func ', start + 1)];
}
function fn(wat, name) { return wat.slice(...bounds(wat, name)); }
function edit(wat, name, patch) {
  const [start, end] = bounds(wat, name);
  return wat.slice(0, start) + patch(wat.slice(start, end)) + wat.slice(end);
}
function replace(body, old, replacement, count = 1) {
  assert.equal(body.split(old).length, count + 1, old);
  return body.replaceAll(old, replacement);
}
function writePixels(body, table, layer, count) {
  const stores = /^( +)i32\.store8$/gm;
  assert.equal([...body.matchAll(stores)].length, count);
  return body.replace(stores, (_line, pad) => `${pad}local.get ${table}\n${pad}local.get ${layer}\n${pad}call $teammate_pixel`);
}

// Use the existing indexed sprite draws. 253 is outside the native drawing
// colors; a later normal draw overwrites it, so bullets, HUD and the local
// player still win the same pixels. Each of the two remote sprites covers at
// most 32*32 pixels. An entry stores its address and [BG, FG1, FG2, flags].
const blend = `
  (func $teammate_pixel (param $at i32) (param $color i32) (param $table i32) (param $layer i32)
    (local $key i32) (local $entry i32) (local $packed i32) (local $prior i32)
    (if (i32.eqz (local.get $layer))
      (then (i32.store8 (local.get $at) (local.get $color)) (return)))
    (local.set $key (i32.xor (local.get $at) (i32.shr_u (local.get $at) (i32.const 12))))
    (loop $probe
      (local.set $entry (i32.add (local.get $table)
        (i32.shl (i32.and (local.get $key) (i32.const ${slots - 1})) (i32.const 3))))
      (local.set $prior (i32.load (local.get $entry)))
      (if (i32.and (i32.ne (local.get $prior) (i32.const 0)) (i32.ne (local.get $prior) (local.get $at)))
        (then (local.set $key (i32.add (local.get $key) (i32.const 1))) (br $probe))))
    (local.set $prior (i32.load8_u (local.get $at)))
    (local.set $packed (i32.load offset=4 (local.get $entry)))
    (if (i32.eq (local.get $prior) (i32.const ${marker}))
      (then
        (local.set $packed (if (result i32) (i32.eq (local.get $layer) (i32.const 1))
          (then (i32.or (i32.and (local.get $packed) (i32.const 0xffff00ff))
            (i32.shl (local.get $color) (i32.const 8))))
          (else (i32.or (i32.and (local.get $packed) (i32.const 0xff00ffff))
            (i32.shl (local.get $color) (i32.const 16)))))))
      (else
        (i32.store (local.get $entry) (local.get $at))
        (local.set $packed (i32.or (local.get $prior)
          (i32.shl (local.get $color) (i32.shl (local.get $layer) (i32.const 3)))))
        (i32.store8 (local.get $at) (i32.const ${marker}))))
    (i32.store offset=4 (local.get $entry) (i32.or (local.get $packed) (i32.shl (local.get $layer) (i32.const 24)))))
  (func $rgba_75 (param $fg i32) (param $bg i32) (result i32)
    ${['0xff00ff', '0xff00'].reduce((out, mask, i) => `(i32.or ${out}
      (i32.and (i32.shr_u (i32.add (i32.add (i32.mul (i32.and (local.get $fg) (i32.const ${mask})) (i32.const 3))
        (i32.and (local.get $bg) (i32.const ${mask}))) (i32.const ${i ? '0x200' : '0x20002'})) (i32.const 2)) (i32.const ${mask})))`, '(i32.const 0xff000000)')})
  (func $finish_teammates (param $at i32) (param $palette i32) (param $scroll i32)
    (local $end i32) (local $pixel i32) (local $packed i32) (local $bg i32) (local $fg i32) (local $index i32)
    (local.set $end (i32.add (local.get $at) (i32.const ${scratch})))
    (loop $next
      (local.set $pixel (i32.load (local.get $at)))
      (if (i32.and (i32.ne (local.get $pixel) (i32.const 0))
                   (i32.eq (i32.load8_u (local.get $pixel)) (i32.const ${marker})))
        (then
          (local.set $packed (i32.load offset=4 (local.get $at)))
          (local.set $bg (i32.load (i32.add (local.get $palette)
            (i32.shl (i32.and (local.get $packed) (i32.const 255)) (i32.const 2)))))
          (local.set $fg (i32.and (i32.shr_u (local.get $packed) (i32.const 8)) (i32.const 255)))
          (if (i32.eq (i32.and (local.get $packed) (i32.const 0x03000000)) (i32.const 0x03000000))
            (then (local.set $bg (call $rgba_75
              (i32.load (i32.add (local.get $palette) (i32.shl (local.get $fg) (i32.const 2)))) (local.get $bg)))))
          (if (i32.and (local.get $packed) (i32.const 0x02000000))
            (then (local.set $fg (i32.and (i32.shr_u (local.get $packed) (i32.const 16)) (i32.const 255)))))
          (i32.store8 (local.get $pixel) (local.get $fg))
          (local.set $index (i32.sub (local.get $pixel) (i32.const ${indexed})))
          (i32.store (i32.add (i32.const ${rgba}) (i32.shl
            (i32.add (i32.rem_u (local.get $index) (i32.const 640))
              (i32.mul (i32.const 640) (i32.rem_u (i32.sub
                (i32.add (i32.div_u (local.get $index) (i32.const 640)) (i32.const 400)) (local.get $scroll))
                (i32.const 400)))) (i32.const 2)))
            (call $rgba_75 (i32.load (i32.add (local.get $palette) (i32.shl (local.get $fg) (i32.const 2)))) (local.get $bg)))))
      (local.set $at (i32.add (local.get $at) (i32.const 8)))
      (br_if $next (i32.ne (local.get $at) (local.get $end)))))`;

// The About state reuses the title backdrop, native frame and native text.
// The lobby's passive title poster uses -2 to keep its original layout.
const aboutMenu = 14;
const label = (text, y, color) => {
  const data = Buffer.alloc(Math.ceil((Buffer.byteLength(text) + 1) / 4) * 4);
  data.write(text);
  const x = 320 - [...text].reduce((n, glyph) => n + (glyph.codePointAt(0) > 255 ? 16 : 8), 0) / 2;
  return Array.from({length: data.length / 4}, (_, i) =>
    `    (i32.store offset=${4*i} (local.get $line) (i32.const ${data.readInt32LE(4*i)}))`).join('\n') +
    `\n    (call ${textName} (i32.const ${x}) (i32.const ${y}) (local.get $line) ${color} (i32.const 0) (i32.const 0))`;
};
const title = `
  (func $solo_title (result i32) (i32.eq (i32.load (i32.const 2536992)) (i32.const 1)))
  (func $about_open (result i32) (i32.eq (i32.load (i32.const ${menu})) (i32.const ${aboutMenu})))
  (func $display_menu (result i32)
    (select (i32.const 1) (i32.load (i32.const ${menu})) (call $about_open)))
  (func $about_title_item (param $selected i32)
    (local $line i32)
    (local.set $line (i32.sub (global.get $__stack_pointer) (i32.const 16)))
    (global.set $__stack_pointer (local.get $line))
${label('ＡＢＯＵＴ', 356, '(select (i32.const 15) (i32.const 5) (i32.eq (local.get $selected) (i32.const 5)))')}
    (global.set $__stack_pointer (i32.add (local.get $line) (i32.const 16))))
  (func $about_page
    (local $line i32)
    (local.set $line (i32.sub (global.get $__stack_pointer) (i32.const 48)))
    (global.set $__stack_pointer (local.get $line))
${[
    ['ＡＢＯＵＴ', 237, 15],
    ['Unofficial Touhou fan remake', 261, 15],
    ['Based on ReC98 and', 280, 15],
    ["IxinorTyan's th01-multiorb-lab", 299, 15],
    ['Original game, art and music: ZUN', 322, 15],
    ['Not affiliated with or endorsed by ZUN', 339, 15],
    ['Z / X : RETURN', 358, 15],
  ].map(([text, y, color]) => label(text, y, `(i32.const ${color})`)).join('\n')}
    (global.set $__stack_pointer (i32.add (local.get $line) (i32.const 48))))`;

require('wabt')().then(wabt => {
  const original = wabt.readWasm(bytes, {readDebugNames: true});
  original.generateNames();
  original.applyNames();
  let wat = original.toText({foldExprs: false, inlineExport: false});
  const sprite = writePixels(fn(wat, spriteName)
    .replace(`(func ${spriteName} (type $t1) (param $p0 i32) (param $p1 i32) (param $p2 i32)`,
      '(func $teammate_sprite (param $p0 i32) (param $p1 i32) (param $p2 i32) (param $table i32) (param $layer i32)'),
  '$table', '$layer', 4);
  wat = edit(wat, renderName, body => {
    body = replace(body, '(local $l30 i64)\n', '(local $l30 i64) (local $table i32) (local $layer i32)\n');
    const start = body.indexOf('              loop $L505\n');
    const end = body.indexOf('                br_if $L505\n', start);
    const players = writePixels(body.slice(start, end), '$table', '$layer', 10);
    body = body.slice(0, start) + `              (if (i32.and (i32.and (local.get $l24) (i32.gt_u (local.get $l29) (i32.const 1)))
                (i32.eqz (i32.load (i32.const ${menu}))))
                (then
                  (local.set $table (i32.sub (local.get $l1) (i32.const ${scratch})))
                  (global.set $__stack_pointer (local.get $table))
                  (memory.fill (local.get $table) (i32.const 0) (i32.const ${scratch}))))
` + replace(players, '              loop $L505\n', `              loop $L505
                (local.set $layer (select (i32.add (local.get $l2) (i32.const 1)) (i32.const 0)
                  (i32.and (i32.ne (local.get $table) (i32.const 0)) (i32.ne (local.get $l2) (local.get $l26)))))
`).replace(`call ${spriteName}`, 'local.get $table\n                  local.get $layer\n                  call $teammate_sprite') + body.slice(end);
    body = replace(body, '            br_if $L788\n            br $B0', `            br_if $L788
            (if (local.get $table)
              (then (call $finish_teammates (local.get $table) (local.get $l1) (local.get $l8))))
            br $B0`);
    body = body.replace(/^( +)i32\.const 0\n +i32\.load offset=2577536$/gm, '$1call $display_menu');
    return replace(body, `            call ${menuName}`, `            local.get $p0\n            call ${menuName}`, 2);
  });
  wat = edit(wat, menuName, body => {
    body = replace(body, '(type $t0)\n', '(param $view i32)\n');
    body = replace(body, '                    i32.const 0\n                    i32.load offset=2577536\n                    local.tee $l0',
      '                    call $display_menu\n                    local.tee $l0');
    body = replace(body, `            i32.const 196\n            i32.const 242\n            i32.const 248\n            i32.const 142\n            call $th01::menu_frame_int__int__int__int_`,
      `            (if (call $about_open)
              (then (call $th01::menu_frame_int__int__int__int_ (i32.const 106) (i32.const 222) (i32.const 428) (i32.const 162)))
              (else (call $th01::menu_frame_int__int__int__int_ (i32.const 196) (i32.const 242) (i32.const 248) (i32.const 142))))`);
    body = replace(body, '                    i32.const 0\n                    i32.load offset=2577824\n                    local.set $l0',
      `                    (if (call $about_open) (then (call $about_page) (br $B71)))
                    i32.const 0\n                    i32.load offset=2577824\n                    local.set $l0`);
    const sixth = '(i32.and (call $solo_title) (i32.ne (local.get $view) (i32.const -2)))';
    body = replace(body, '                      i32.const 22\n                      i32.mul', `                      (select (i32.const 19) (i32.const 22) ${sixth})
                      i32.mul`);
    return replace(body, '                      br_if $L77\n', `                      br_if $L77
                      (if ${sixth} (then (call $about_title_item (local.get $l0))))
`);
  });
  wat = edit(wat, '$th_menu_input', body => replace(body, '(local $l5 i32)\n', `(local $l5 i32)
    (if (call $about_open)
      (then
        (if (i32.eq (i32.and (local.get $p0) (i32.const -2)) (i32.const 4))
          (then (i32.store (i32.const ${menu}) (i32.const 1))))
        (return (i32.const 0))))
    (if (i32.and (call $solo_title) (i32.eq (i32.load (i32.const ${menu})) (i32.const 1)))
      (then
        (if (i32.lt_u (local.get $p0) (i32.const 2))
          (then
            (i32.store (i32.const ${selected}) (i32.rem_u (i32.add (i32.load (i32.const ${selected}))
              (select (i32.const 5) (i32.const 1) (i32.eqz (local.get $p0)))) (i32.const 6)))
            (return (i32.const 0))))
        (if (i32.and (i32.eq (local.get $p0) (i32.const 4)) (i32.eq (i32.load (i32.const ${selected})) (i32.const 5)))
          (then
            (i32.store (i32.const ${menu}) (i32.const ${aboutMenu}))
            (return (i32.const 0))))))
`));
  const [insert] = bounds(wat, renderName);
  wat = wat.slice(0, insert) + [blend, title, sprite].join('\n') + '\n' + wat.slice(insert);
  const patched = wabt.parseWat('player-view.wat', wat, {sat_float_to_int: true, bulk_memory: true});
  patched.resolveNames();
  patched.validate();
  writeFileSync(target, Buffer.from(patched.toBinary({write_debug_names: true}).buffer));
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
