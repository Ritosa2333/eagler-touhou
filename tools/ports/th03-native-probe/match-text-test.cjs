const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {mkdir, readdir, readFile, writeFile} = require('node:fs/promises');
const {join, resolve} = require('node:path');

const [wasm, content, ui, output] = process.argv.slice(2);
const create = require(resolve(wasm));

async function files(dir, prefix) {
  const entries = [];
  for (const item of await readdir(dir, {withFileTypes:true})) {
    const source = join(dir, item.name), target = prefix + '/' + item.name;
    if (item.isDirectory()) entries.push(...await files(source, target));
    else if (item.isFile()) entries.push([target, await readFile(source)]);
  }
  return entries;
}

function crop(image, x, y, width, height) {
  const hash = createHash('sha256');
  for (let row = y; row < y + height; row++) {
    hash.update(image.subarray((row * 640 + x) * 4, (row * 640 + x + width) * 4));
  }
  return hash.digest('hex');
}

function assertAligned(image, center, top) {
  const columns = [];
  for (let x = center - 94; x <= center + 94; x++) {
    for (let y = top; y < top + 16; y++) {
      const offset = (y * 640 + x) * 4;
      if (image[offset] > 215 && image[offset + 1] > 215 && image[offset + 2] > 215) {
        columns.push(x);
        break;
      }
    }
  }
  assert.ok(columns.length > 12, 'entry line contains rendered ink');
  assert.ok(Math.abs((columns[0] + columns.at(-1)) / 2 - center) <= 4,
    `entry line at y=${top} is centered on portrait x=${center}`);
}

async function shot(locale, screen, image) {
  const rgb = Buffer.alloc(640 * 400 * 3);
  for (let i = 0; i < 640 * 400; i++) rgb.set(image.subarray(i * 4, i * 4 + 3), i * 3);
  await writeFile(join(output, locale + '-' + screen + '.ppm'),
    Buffer.concat([Buffer.from('P6\n640 400\n255\n'), rgb]));
}

async function run(assets, locale, index) {
  const game = await create();
  for (const [path, bytes] of assets) {
    game.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    game.FS.writeFile(path, bytes);
  }
  game.FS.mkdirTree('/user/REPLAY');
  game._th03_classic_external_music(1);
  game._th03_classic_story_language(index);
  game._th03_classic_room_seed(42);
  assert.equal(game._th03_classic_create_versus(), 1);
  const scene = () => game._th03_classic_scene();
  const step = (frames = 1, input = 0, system = input) => {
    for (let i = 0; i < frames; i++) {
      assert.equal(game._th03_classic_step_pair(input, input, system, 0), 0, locale + ' scene ' + scene());
    }
  };
  const pixels = () => {
    const ptr = game._th03_classic_pixels();
    assert.ok(ptr);
    return game.HEAPU8.slice(ptr, ptr + 640 * 400 * 4);
  };
  step(150);
  assert.equal(scene(), 3);
  const select = pixels();
  if (index >= 3) {
    for (const left of [32, 416]) {
      const background = select.slice((355 * 640 + left + 9) * 4, (355 * 640 + left + 9) * 4 + 4);
      for(let y = 346; y < 356; y++) for(let x = left + 4; x < left + 8; x++) {
        const offset = (y * 640 + x) * 4;
        assert.deepEqual(select.subarray(offset, offset + 4), background, `cleared charge-label overhang x=${x}, y=${y}`);
      }
    }
  }
  for (let i = 0; i < 8 && scene() === 3; i++) {
    step(5, 32);
    step(25);
  }
  assert.equal(scene(), 11, 'native match entry');
  step(55);
  const splash = pixels();
  if (index >= 3) {
    for (const center of [192, 448]) {
      for (const top of [292, 308]) assertAligned(splash, center, top);
    }
  }
  for (let i = 0; i < 25 && !game._th03_classic_surrender_allowed(); i++) {
    step(5, 32);
    step(25);
  }
  assert.ok(game._th03_classic_surrender_allowed());
  step(5, 0, 0x1000);
  step(25);
  assert.equal(game._th03_classic_paused(), 1, 'native pause opened');
  const pause = pixels();
  step(5, 32);
  step(25);
  assert.equal(game._th03_classic_paused(), 0, 'native pause resumed');
  step(130);
  assert.ok(game._th03_classic_surrender_allowed());
  const simulation = game._th03_semantic_state_hash();
  assert.ok(simulation, 'the native match is active');
  game._th03_classic_surrender(1, 1);
  step(90);
  const result = pixels();
  let resultTicks = 90;
  while (scene() !== 12 && resultTicks < 900) {
    step(5, 32);
    step(25);
    resultTicks += 30;
  }
  assert.equal(scene(), 12, 'the PvP score proceeds to the original winner dialogue');
  step(360);
  const win = pixels();
  await shot(locale, 'entry', splash);
  await shot(locale, 'select', select);
  await shot(locale, 'pause', pause);
  await shot(locale, 'score', result);
  await shot(locale, 'winner-dialogue', win);
  game._th03_classic_destroy();
  return {
    selectedName:crop(select, 256, 136, 128, 176),
    entry:crop(splash, 72, 288, 472, 40),
    footer:crop(splash, 300, 328, 300, 49),
    wins:crop(result, 88, 32, 152, 64),
    pause:crop(pause, 192, 128, 256, 112),
    score:crop(result, 32, 96, 144, 240),
    totalIndent:crop(result, 32, 320, 48, 16),
    numbers:[128, 160, 192, 224, 256, 320].map(y => crop(result, 208, y, 90, 16)).join(),
    quote:crop(win, 80, 272, 468, 48),
    portrait:crop(win, 224, 64, 192, 192),
    resultTicks,
    simulation,
  };
}

(async () => {
  await mkdir(output, {recursive:true});
  const assets = [...await files(content, '/content'), ...await files(ui, '/content/PODDUI')];
  const results = [];
  for (const [index, locale] of ['ja', 'en', 'zh-CN', 'zh-TW'].entries()) {
    results.push(await run(assets, locale, index + 1));
  }
  for (const field of ['entry', 'pause', 'score', 'quote']) {
    assert.equal(new Set(results.map(result => result[field])).size, 4, field + ' displays four languages');
  }
  assert.notEqual(results[0].selectedName, results[1].selectedName, 'English selection uses the same name art as solo');
  assert.equal(new Set(results.map(result => result.portrait)).size, 1, 'the winning portrait is unchanged');
  assert.equal(new Set(results.map(result => result.resultTicks)).size, 1, 'the result timing does not depend on player locale');
  assert.equal(new Set(results.map(result => result.numbers)).size, 1, 'score numbers do not change with locale');
  assert.equal(new Set(results.map(result => result.totalIndent)).size, 1, 'localized Total keeps the original six-cell indent');
  assert.equal(new Set(results.map(result => result.footer)).size, 1, 'the original room entry stamp is not localized');
  assert.equal(new Set(results.map(result => result.wins)).size, 1, 'the original result emblem is not localized');
  assert.equal(new Set(results.map(result => result.simulation)).size, 1, 'mixed locales keep the same native match state');
  console.log('TH03 match UI: English selection, four winner dialogues, entry, pause and score screens');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
