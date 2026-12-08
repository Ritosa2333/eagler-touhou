const { readdir, readFile } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');
const create = require(resolve(process.argv[2]));
const root = resolve(process.argv[3]);
(async () => {
  const m = await create();
  m.FS.mkdir('/content');
  async function copy(dir, target) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const dst = `${target}/${entry.name}`;
      if (entry.isDirectory()) { m.FS.mkdir(dst); await copy(join(dir, entry.name), dst); }
      else m.FS.writeFile(dst, await readFile(join(dir, entry.name)));
    }
  }
  await copy(root, '/content');
  m.FS.mkdirTree('/content/PODDUI');
  for (const name of ['unifont.otf','cp932.bin'])
    m.FS.writeFile('/content/PODDUI/'+name,await readFile(join(process.argv[4],name)));
  assert.equal(m._th03_visual_test_white_tone(), 1, 'white transitions blend with the neutral palette at 20%; dark fades are unchanged');
  assert.equal(m._th03_visual_test_portrait_blend(), 1, 'portrait uses 80% opacity beneath later effects');
  assert.equal(m._th03_visual_test_bomb_blend(), 1, 'late Bomb uses one 20% layer beneath subsequent writes');
  assert.equal(m._th03_visual_test_shot_hit_cel(), 1, 'the shot hit circle uses its original colors next to a reduced Bomb flash');
  assert.equal(m._th03_visual_test_attack_marker(), 1, 'cross-field attack markers stay opaque while Bomb rings use 20% in the same field');
  assert.equal(m._th03_visual_test_player_defeat(), 1, 'the player defeat ring uses its original colors next to a reduced Bomb flash');
  assert.equal(m._th03_visual_test_warning_no_flash(), 1, 'both Warning paths keep the text and portrait without pulsing the screen or playfield');
  assert.equal(m._th03_visual_test_hyper_gauge(), 1, 'both Hyper gauges retain full brightness, all tiers and original alternation next to a reduced Bomb flash');
  assert.equal(m._th03_visual_test_boss_arrival(), 1, 'all nine Boss entrance cues retain original pixels and frame timing beside a reduced Bomb flash');
  assert.equal(m._th03_visual_test_boss_defeat(), 1, 'the Boss defeat explosion uses its original colors next to a reduced Bomb flash');
  assert.equal(m._th03_visual_test_explosion_cels(), 1, 'enemy and fireball explosion cels remain at original positions while living enemies interpolate');
  const created = m._th03_visual_create();
  assert.equal(created, 1, `visual create: ${created}`);
  const pointer = m._th03_visual_pixels();
  assert.ok(pointer, 'initial surface');
  for (let i = 0; i < 120; i++) assert.equal(m._th03_visual_step(0x20, 0), 0, `tick ${i}`);
  assert.ok(m._th03_visual_pixels(), 'advanced surface');
  assert.ok(m.HEAPU8.subarray(pointer, pointer + 640 * 400 * 4).some(value => value !== 0));
  m._th03_visual_destroy();
  console.log('TH03 native visual: resources, 120 ticks and surfaces passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
