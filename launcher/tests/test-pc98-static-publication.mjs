import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {test} from 'node:test';
import {exportPC98Disks} from '../../tools/build/pc98-disks.mjs';
import {publishPC98Blocks} from '../lib/pc98-static-publication.mjs';
import {th03StoryLanguageOptions, validateNativeTH03Data} from '../lib/th03-data-publication.mjs';

test('native TH03 publication rejects validly hashed legacy disks and corrupted native data', () => {
  const content = Buffer.from('asset data'), header = Buffer.alloc(12);
  header.write('EPC98PK1');
  const make = (path, payload = content) => {
    const index = Buffer.from(JSON.stringify({game:'th03', schema:'eagler-touhou/pc98-content/1',
      files:[{path, offset:0, bytes:payload.length, sha256:createHash('sha256').update(payload).digest('hex')}]}));
    header.writeUInt32LE(index.length,8);
    return Buffer.concat([header,index,payload]);
  };
  const native = make('native-th03/PODDUI/splash.bmp');
  assert.doesNotThrow(() => validateNativeTH03Data(native));
  assert.deepEqual(th03StoryLanguageOptions(make('native-th03/TH3EN.DAT')).map(({id})=>id), ['ja','lang_en']);
  const review = make('native-th03/story/zh-CN.t3sb');
  assert.throws(() => th03StoryLanguageOptions(review), /pre-rendered/);
  assert.throws(() => th03StoryLanguageOptions(make('native-th03/glyphs.bin',Buffer.from('T3UFN001'))), /pre-rendered/);
  assert.throws(() => th03StoryLanguageOptions(make('native-th03/FONT.ROM')), /pre-rendered/);
  assert.throws(() => th03StoryLanguageOptions(make('native-th03/AZINN.DAT')), /pre-rendered/);
  const prefix = Buffer.from('T3ST0001\x01\x1c\x29\x01','ascii');
  const run = Buffer.alloc(18);
  run.writeUInt16LE(1, 8); run.writeUInt16LE(1, 10); run.writeUInt16LE(1, 14);
  const catalog = Buffer.concat([prefix,...Array(28).fill(run),Buffer.alloc(297 * 2)]);
  const hans = 'native-th03/story/zh-CN.t3st';
  assert.deepEqual(th03StoryLanguageOptions(make(hans,catalog)).map(({id})=>id), ['ja','lang_zh-hans']);
  assert.throws(() => th03StoryLanguageOptions(make(hans,catalog.subarray(0,-1))), /Unicode story catalog/);
  assert.throws(() => th03StoryLanguageOptions(make('native-th03/story/zh-TW.t3st',catalog)), /Unicode story catalog/);
  assert.throws(() => validateNativeTH03Data(make('disks/3-jp.hdi.gz')), /native-th03/);
  native[native.length-1] ^= 1;
  assert.throws(() => validateNativeTH03Data(native), /Corrupt TH03 DATA asset/);
});

test('publishes independently addressed blocks only when disks match DATA', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pc98-publish-'));
  try {
    const paths = ['disks/3-cn.hdi.gz', 'disks/3-jp.hdi.gz', 'common.bin'];
    const payload = paths.map(path => gzipSync(Buffer.from(path)));
    let offset = 0;
    const entries = paths.map((path, index) => {
      const bytes = payload[index], item = {path, offset, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')};
      offset += bytes.length; return item;
    });
    const manifest = Buffer.from(JSON.stringify({game: 'th03', files: entries})), header = Buffer.alloc(12);
    header.write('EPC98PK1'); header.writeUInt32LE(manifest.length, 8);
    const data = join(root, 'th03.data'); await writeFile(data, Buffer.concat([header, manifest, ...payload]));
    await exportPC98Disks({game: 'th03', output: root, entries, payload});
    const files = {}, components = {}, staging = join(root, 'site');
    const descriptorFile = async (source, target) => ({source, target, bytes: (await readFile(join(staging, source))).length, revision: 'test'});
    assert.equal(await publishPC98Blocks({game: 'th03', source: root, data, staging, descriptorFile, packageFiles: files, components}), true);
    assert.equal(components['pc98-disk:disks:3-cn.hdi.gz'].files.length, 1);
    assert.ok(files['pc98-disk-manifest']);
    const split = await readFile(join(staging, 'games/th03/th03.data'));
    const splitIndex = JSON.parse(split.subarray(12, 12 + split.readUInt32LE(8)));
    assert.deepEqual(splitIndex.files.map(file => file.path), ['common.bin']);
    const diskManifest = JSON.parse(await readFile(join(root, 'disks.json'), 'utf8'));
    await writeFile(join(root, diskManifest.blocks[diskManifest.files[0].blocks[0]].file), 'damaged');
    await assert.rejects(publishPC98Blocks({game: 'th03', source: root, data, staging, descriptorFile, packageFiles: {}, components: {}}), /corrupt/);
  } finally { await rm(root, {recursive: true, force: true}); }
});
