const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readdir, readFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');

const [wasm, content, ui, story] = process.argv.slice(2);
const create = require(resolve(wasm));
const down = 2, left = 4, right = 8, confirm = 32, cancel = 0x1000;
const title = 1, options = 2, characterSelect = 3, vsStage = 11;

async function files(dir, prefix) {
  const entries = [];
  for (const item of await readdir(dir, {withFileTypes: true})) {
    const src = join(dir, item.name), dst = prefix + '/' + item.name;
    if (item.isDirectory()) entries.push(...await files(src, dst));
    else if (item.isFile()) entries.push([dst, await readFile(src)]);
  }
  return entries;
}

async function main() {
  const assets = [
    ...(await files(content, '/content')).filter(([name]) => !name.startsWith('/content/story/')),
    ...await files(ui, '/content/PODDUI'),
  ];
  const translations = await Promise.all(['zh-CN', 'zh-TW'].map(async locale =>
    ['/content/story/' + locale + '.t3st', await readFile(join(story, locale + '.t3st'))]));

  async function boot({saved, defaultLocale = 1, packs = translations, english = true, page = 4} = {}) {
    const game = await create();
    const fs = game.FS;
    fs.mkdirTree('/user/REPLAY');
    for (const [name, data] of [...assets, ...packs]) {
      if (!english && name === '/content/TH3EN.DAT') continue;
      fs.mkdirTree(name.slice(0, name.lastIndexOf('/')));
      fs.writeFile(name, data);
    }
    if (saved) fs.writeFile('/user/PODD.CFG', saved);
    game._th03_classic_external_music(1);
    game._th03_classic_story_language(defaultLocale);
    assert.equal(game._th03_classic_create(), 1);

    function step(input, frames) {
      for (let i = 0; i < frames; i++) {
        assert.equal(game._th03_classic_step_pair(input, 0, input, 0), 0);
      }
    }
    function press(input) {
      step(input, 5);
      step(0, 25);
    }
    step(0, 150);
    assert.equal(game._th03_classic_scene(), title);
    if (page !== null) {
      for (let n = 0; n < 7; n++) press(down);
      press(confirm);
      assert.equal(game._th03_classic_scene(), options);
      if (page === 4) for (let i = 0; i < 4; i++) press(down);
      if (page === 2 || page === 3) {
        press(1); // Page header.
        press(page === 2 ? right : left);
        press(down);
      }
    }

    return {
      game, step,
      press,
      assists: () => game._th03_classic_options() & 7,
      value(x = 302, top = 343, width = 108, height = 15) {
        const pixels = game._th03_classic_pixels();
        assert.ok(pixels);
        const hash = createHash('sha256');
        // General page language row: hash the drawn value, not the menu state.
        for (let y = top; y < top + height; y++) {
          hash.update(game.HEAPU8.subarray(pixels + (640 * y + x) * 4,
                                         pixels + (640 * y + x + width) * 4));
        }
        return hash.digest('hex');
      },
      close() {
        press(cancel);
        step(0, 60);
        assert.equal(game._th03_classic_scene(), title);
        const settings = fs.readFile('/user/PODD.CFG');
        assert.equal(fs.analyzePath('/user/YUME.CFG').exists, false);
        game._th03_classic_destroy();
        return settings;
      },
    };
  }

  function expectSaved(bytes, locale) {
    const legacy = locale < 3;
    assert.equal(Buffer.from(bytes.subarray(0, 8)).toString(), legacy ? 'T3NSET08' : 'T3NSET09');
    assert.equal(bytes[19] >> 4, legacy ? 0 : locale - 2);
    assert.equal(Boolean(bytes[15] & 4), locale === 2);
  }

  let game = await boot();
  const japanese = game.value();
  game.press(left);
  const traditional = game.value();
  game.press(right);
  assert.equal(game.value(), japanese, 'right wraps from Traditional Chinese to Japanese');
  game.press(confirm);
  const english = game.value();
  game.press(right);
  const simplified = game.value();
  assert.equal(new Set([japanese, english, simplified, traditional]).size, 4, 'all four menu values render distinctly');

  for (const [locale, value, next] of [
    [3, simplified, [right]],
    [4, traditional, [left, left]],
    [2, english, [left]],
    [1, japanese, []],
  ]) {
    const saved = game.close();
    expectSaved(saved, locale);
    game = await boot({saved, defaultLocale: locale === 3 ? 2 : 3});
    assert.equal(game.value(), value, 'native selection survives a fresh runtime with a different startup default');
    for (const input of next) game.press(input);
  }
  game.close();

  game = await boot({page: null});
  game.step(0,120);
  game.press(confirm);
  game.step(0,45);
  game.press(1); // Quit.
  game.press(1); // About.
  const panel = () => game.value(160,264,272,128);
  const mainMenu = panel();
  game.press(confirm);
  assert.equal(game.game._th03_classic_scene(), options);
  const credits = panel();
  assert.notEqual(credits, mainMenu);
  game.press(cancel);
  game.step(0,60);
  assert.equal(game.game._th03_classic_scene(), title);
  game.press(confirm);
  assert.equal(panel(), credits, 'About retains focus after returning to the title');
  game.close();

  game = await boot({page: 0, defaultLocale: 3});
  assert.equal(game.assists(), 7, 'fresh settings enable all three native options');
  game.press(down);
  game.press(down);
  game.press(confirm); // Rapid fire.
  game.press(down);
  game.press(right); // Slow movement.
  const gameplay = game.close();
  assert.equal(Buffer.from(gameplay.subarray(0, 8)).toString(), 'T3NSET10');
  assert.equal(gameplay[19] >> 4, 13, 'both opt-outs and Simplified Chinese share the updated format');
  game = await boot({saved: gameplay, page: 2});
  assert.equal(game.assists(), 4, 'rapid fire and slow movement remain disabled after a restart');
  game.press(confirm); // Smooth motion.
  game.press(down);
  game.press(right); // Hide the hit point.
  game.press(down);
  game.press(confirm); // Hide the fireball clock.
  game.press(down);
  game.press(right); // 4:3.
  const video = game.close();
  game = await boot({saved: video, page: 2});
  assert.equal(game.assists(), 0, 'smooth-motion opt-out also survives a restart');
  const display = () => game.game._th03_classic_options() & 0xf0;
  assert.equal(display(), 0xa0, 'hit point, aspect and clock persist');
  for (let i = 0; i < 4; i++) game.press(down);
  game.press(confirm); // Reset only Display.
  const reset = game.close();
  game = await boot({saved: reset, page: 3});
  assert.equal(display(), 0x10);
  assert.equal(game.assists(), 4, 'reset leaves gameplay alone');
  game.press(left); // Soundtrack Off.
  game.press(down);
  game.press(left);
  for (let i = 0; i < 4; i++) game.press(down);
  game.press(confirm);
  const audioReset = game.close();
  game = await boot({saved: audioReset, page: 0});
  assert.equal(game.game._th03_classic_master_volume(), 100);
  assert.equal(game.assists(), 4);
  for (let i = 0; i < 5; i++) game.press(down);
  game.press(confirm);
  const restored = game.close();
  game = await boot({saved: restored});
  assert.equal(game.assists(), 7, 'general reset restores both assists');
  game.close();

  for (let locale = 1; locale <= 4; locale++) {
    game = await boot({page: 3, defaultLocale: locale});
    const source = () => game.game._th03_classic_music_source();
    const audioRows = () => game.value(224, 260, 320, 140);
    const frontend = audioRows();
    assert.equal(source(), 0);
    game.press(right);
    assert.equal(source(), 1, 'original soundtrack applies without closing the Options page');
    const original = audioRows();
    game.press(confirm);
    assert.equal(source(), 2);
    const akyu = audioRows();
    assert.equal(new Set([frontend, original, akyu]).size, 3, 'all three soundtrack values render');
    const saved = game.close();
    assert.equal(Buffer.from(saved.subarray(0, 8)).toString(), 'T3NSET11');
    assert.equal(saved[22] >> 1, 2);
    game = await boot({saved, page: 3});
    assert.equal(source(), 2, 'Akyu remains selected after re-creating the runtime');
    assert.equal(audioRows(), akyu, 'saved language and soundtrack render together');
    game.press(right);
    assert.notEqual(audioRows(), akyu, 'Off follows Akyu');
    game.press(right);
    assert.equal(source(), 0, 'Off wraps to the launcher setting');
    game.close();
  }

  game = await boot({packs: [translations[1]], english: false});
  const japaneseWithoutOverlay = game.value();
  game.press(right);
  const traditionalWithoutOverlay = game.value();
  assert.notEqual(traditionalWithoutOverlay, japaneseWithoutOverlay);
  const savedWithoutOverlay = game.close();
  expectSaved(savedWithoutOverlay, 4);
  game = await boot({packs: [translations[1]], english: false, saved: savedWithoutOverlay});
  assert.equal(game.value(), traditionalWithoutOverlay, 'available Chinese pack works without English assets');
  game.press(right);
  assert.equal(game.value(), japaneseWithoutOverlay, 'missing locales are skipped');
  game.close();

  const versus = [], advanced = [];
  for (let defaultLocale = 1; defaultLocale <= 4; defaultLocale++) {
    const dev = await boot({defaultLocale, page: null});
    dev.step(0, 120); // Let the title animation finish before the opening key.
    dev.press(confirm); // Open the title's main menu.
    dev.step(0, 45);
    dev.press(down); // VS START.
    dev.press(confirm);
    dev.step(0, 90);
    dev.press(confirm); // 1P vs CPU.
    dev.step(0, 80);
    assert.equal(dev.game._th03_classic_scene(), characterSelect);
    if(defaultLocale===3){
      dev.game._th03_classic_live_navigation();
      const cursor=()=>dev.game._th03_selection_index(0);
      const initial=cursor();
      dev.step(down,1);
      assert.notEqual(cursor(),initial,'single-tick tap between original polls');
      dev.step(1,1);
      assert.equal(cursor(),initial,'immediate reversal');
      dev.step(1,10);
      assert.equal(cursor(),initial,'held direction moves once');
      dev.step(0,4);
    }
    for (let i = 0; i < 320 && dev.game._th03_classic_scene() === characterSelect; i++) {
      dev.step(i % 18 < 9 ? confirm : 0, 1);
    }
    dev.step(0, 18);
    assert.equal(dev.game._th03_classic_scene(), vsStage, 'selection reaches the 1P vs CPU setup');
    const setup = dev.value(200, 32, 240, 16);
    versus.push(setup);
    for (let i = 0; i < 3; i++) {
      dev.step(down, 3); dev.step(0, 12);
    }
    dev.step(confirm, 3); dev.step(0, 15);
    const more = dev.value(200, 32, 240, 16);
    advanced.push(more);
    assert.notEqual(more, setup, 'Advanced page replaces the setup heading');
    const timer = dev.value(336, 64, 128, 16);
    dev.step(right, 3); dev.step(0, 15);
    assert.notEqual(dev.value(336, 64, 128, 16), timer, 'CPU timer value can be changed');
    dev.game._th03_classic_destroy();
  }
  assert.equal(new Set(versus).size, 4, 'VS Setup displays four localized headers');
  assert.equal(new Set(advanced).size, 4, 'Advanced displays four localized headers');
  console.log('TH03 native options: four languages, persisted gameplay/video/soundtrack options, and 1P vs CPU setup and advanced menu passed');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
