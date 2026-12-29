// Build th12_prepared_test with BUILD_TESTING=ON and TH12_BUILD_SDL_HOST=ON, then run
// node tests/th12/prepared/check.mjs <binary> [th12.data [overlay.json]]
// Compare the exact bytes consumed through the native archive and SDL file
// callbacks with the existing Web mount. An optional local TH12PK01 argument
// exercises the same comparison without writing any of its assets to disk.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';
import {TH12_DATA_LAYOUT} from '../../../launcher/lib/th12-content-layout.mjs';
import {PreparedContent, RuntimeAssets, DATA_MAGIC, DATA_SCHEMA} from '../../../ports/th12/src/managed-data.mjs';
import {mountSdlContent} from '../../../ports/th12/src/sdl-content.mjs';

const [binary, localData, localOverlay] = process.argv.slice(2);
const hash = data => createHash('sha256').update(data).digest('hex');
const identity = PRODUCT_GAMES.th12.package.nativePreparedArchive;
assert.equal(identity.layout, TH12_DATA_LAYOUT);
const catalog = JSON.parse(readFileSync(new URL('../../../native/assets/game_catalog.json', import.meta.url), 'utf8'));
assert.deepEqual(catalog.find(game => game.id === 'th12').data.prepared, identity);

const sprite = {entry: 0, x: -1.5, y: 2, w: 3, h: 4};
const script = {entry: 0, sourceId: -12, commands: [{offset: 0, op: 2, time: -1, mask: 0, ints: [1, -4]}]};
const sig = {
  entries: [{name: 'loading/sig.png', image: 'sig-0.png', width: 4, height: 4}],
  sprites: Object.fromEntries(Array.from({length: 12}, (_, i) => [i, {...sprite, x: i + 0.5}])),
  scripts: {0: script},
};
const bullet = {entries: [], types: Array(31).fill({
  script: 1, size: 4.5, flags: 0, colors: Array(16).fill({sprite: 1, spawnSprite: 2, cancelSprite: 3}),
})};
const ending = {file: 'staff.msg', commands: [{time: 0, op: 1, payloadHex: 'aabb00'}]};
const menu = {
  atlases: {sig},
  endings: [{file: 'e00.msg', sha256: 'a'.repeat(64), commands: [{time: 0, op: 0, payloadHex: ''}]}],
  credits: ending, musicWarning: {lines: ['test']},
  musicComments: [{id: 'th12_01', label: 'A', title: 'B', lines: ['C']}],
};
const items = {
  'loading-resources.json': {}, 'menu-resources.json': menu,
  'stage01-background.json': {near: 12.5, far: 1500}, 'atlases.json': {ascii: {entries: []}, bullet},
  'sound-index.json': Array.from({length: 60}, (_, id) => ({id, volume: -800, loop: false, file: 'test.wav'})),
  'music-index.json': [{id: 'th12_01', loopStart: 1, loopEnd: 2}],
  'default.ecl': [15], 'sig-0.png': [5], 'ascii.anm': [6], 'bullet.anm': [7], 'test.wav': [8],
  'demo0.rpy': [0], 'demo1.rpy': [1], 'demo2.rpy': [2],
};

function pack(alter = () => {}) {
  let offset = 0;
  const entries = Object.entries(items).map(([name, data]) => {
    const body = Buffer.from(name.endsWith('.json') ? JSON.stringify(data) : data);
    const file = {path: 'assets/' + name, bytes: body.length, sha256: hash(body), offset};
    offset += body.length;
    return {body, file};
  });
  const manifest = {schema: DATA_SCHEMA, game: 'th12', layout: TH12_DATA_LAYOUT, files: entries.map(e => e.file)};
  alter(manifest);
  const encoded = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(12);
  header.write(DATA_MAGIC);
  header.writeUInt32LE(encoded.length, 8);
  return Buffer.concat([header, encoded, ...entries.map(e => e.body)]);
}

async function mount(data) {
  const assets = new RuntimeAssets({location: {href: 'http://localhost/?managedData=1'}});
  assets.content = await PreparedContent.open(data);
  const files = new Map();
  await mountSdlContent({FS: {
    mkdirTree() {},
    writeFile(path, bytes) { files.set(path.slice('/game/'.length), bytes); },
    analyzePath(path) { return {exists: files.has(path.slice('/game/'.length))}; },
  }}, assets);
  return files;
}

function check(path, files, ...args) {
  const result = spawnSync(binary, [path, ...args], {encoding: 'utf8', input: [...files.keys()].join('\n') + '\n'});
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
  const digests = new Map(result.stdout.trim().split(/\r?\n/).map(line => line.split(' ')));
  for (const [name, body] of files) assert.equal(digests.get(name), hash(body), name);
  console.log('Matched', files.size, 'files');
}

function overlay(file, patch, valid) {
  const result = spawnSync(binary, [file, '--overlay'], {encoding: 'utf8', input: JSON.stringify(patch)});
  assert.equal(result.status, valid ? 0 : 1, String(result.error ?? result.stderr));
  if (valid) assert.equal(Number(result.stdout), Object.keys(patch.dialoguePatches).length);
  else assert.match(result.stderr, /original MSG mismatch/);
}

const root = mkdtempSync(join(tmpdir(), 'th12-content-'));
try {
  const file = join(root, 'th12.data');
  const good = pack();
  writeFileSync(file, good);
  const expected = await mount(good);
  check(file, expected);
  const dir = join(root, 'game');
  for (const [name, bytes] of expected) {
    mkdirSync(dirname(join(dir, name)), {recursive: true});
    writeFileSync(join(dir, name), bytes);
  }
  check(dir, expected);
  const base = {
    schema: 'th12-localization-overlay/2', game: 'th12', language: 'lang_en', sourceKind: 'thcrap',
    sourceExeSha256: '99907258b44ea25be41fb4e607cbe7f64b79021148d9fb95a9a7ebf979095417',
    dialogue: {}, dialoguePatches: {}, spells: {}, musicComments: {}, textures: {},
    endingPatches: {'e00.msg': {sourceSha256: menu.endings[0].sha256, entries: [{anchors: [{offset: 12, texts: []}]}]}},
  };
  // A locally constructed manifest may not vouch for a different original.
  for (const input of [file, dir]) {
    const patch = structuredClone(base);
    overlay(input, patch, false);
    patch.endingPatches['e00.msg'].sourceSha256 = hash(expected.get('e00.msg'));
    overlay(input, patch, true);
  }
  check(join(root, 'th12.dat'), new Map([['sig.anm', Buffer.from([0x1a, 0x2b])]]), '--retail');

  const reject = (data, message) => {
    writeFileSync(file, data);
    const result = spawnSync(binary, [file], {encoding: 'utf8'});
    assert.equal(result.status, 1, String(result.error ?? result.stderr));
    assert.match(result.stderr, message);
  };
  reject(pack(m => m.metadata = Array.from({length: 40}).reduce(value => [value], 0)), /too deeply nested/);
  reject(pack(m => m.layout = 'wrong'), /manifest identity/);
  reject(pack(m => m.game = 'th13'), /manifest identity/);
  reject(pack(m => m.files[0].path = 'assets/../a.json'), /asset name/);
  reject(pack(m => m.files[1].path = m.files[0].path), /duplicate/);
  reject(pack(m => m.files[0].offset = 1), /extent/);
  reject(pack(m => m.files[0].sha256 = '0'.repeat(64)), /digest mismatch/);
  reject(good.subarray(0, -1), /extent/);
  reject(Buffer.concat([good, Buffer.from([0])]), /trailing/);
  if (localData) {
    const bytes = readFileSync(localData);
    assert.equal(bytes.length, identity.bytes);
    assert.equal(hash(bytes), identity.sha256);
    const mounted = await mount(bytes);
    check(localData, mounted);
    if (localOverlay) {
      const patch = JSON.parse(readFileSync(localOverlay, 'utf8'));
      overlay(localData, patch, true);
      // A changed overlay cannot substitute the synthesized bytes' digest.
      const rebuilt = hash(mounted.get('e00.msg'));
      assert.notEqual(patch.endingPatches['e00.msg'].sourceSha256, rebuilt);
      patch.endingPatches['e00.msg'].sourceSha256 = rebuilt;
      overlay(localData, patch, false);
    }
  }
} finally {
  rmSync(root, {recursive: true, force: true});
}
