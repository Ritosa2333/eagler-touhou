import {deflateSync} from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {CONTENT_SCHEMA, gameplayIdentity} from '../../portable/content-bundle.mjs';
import {openSplitContent} from '../../portable/split-content.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('TH075 rejects an index without gameplay identity before fetching resources', async () => {
  const index = JSON.stringify({schema:'eagler-touhou/th075-multiplayer-assets/1',files:[
    {path:'/fonts/original-glyphs.bin',bytes:4,sha256:hash('font')},
  ]});
  const requests=[];
  await assert.rejects(openSplitContent('https://example.test/'+hash(index)+'.json',hash(index),async url=>{
    requests.push(String(url));return new Response(index);
  }),/gameplay identity/i);
  assert.equal(requests.length,1);
});

test('TH075 verifies redirected download blobs and rejects redirected indexes', async t => {
  const font = '/fonts/original-glyphs.bin';
  const catalog = '/music/catalog.bin';
  const payload = Buffer.from('font');
  const files = [{path: font, bytes: payload.length, sha256: hash(payload)},
    {path: catalog, bytes: 1, sha256: hash('x')}];
  const index = JSON.stringify({schema: 'eagler-touhou/th075-multiplayer-assets/1', gameplayIdentity:'eagler-touhou/th075-netplay/1:'+hash('fixture'), files});
  const indexHash = hash(index), indexPath = '/' + indexHash + '.json';
  let corrupt = false, redirectIndex = false;
  async function serve(handler) {
    const server = createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
  }
  const downloads = await serve((req, res) => {
    res.end(req.url === indexPath ? index : corrupt ? 'fake' : payload);
  });
  const launcher = await serve((req, res) => {
    if (req.url === indexPath && !redirectIndex) return res.end(index);
    res.writeHead(307, {Location: downloads + req.url}).end();
  });
  const content = await openSplitContent(launcher + indexPath, indexHash);
  assert.deepEqual(Buffer.from(await content.read(font)), payload);
  corrupt = true;
  await assert.rejects(content.read(font), /Corrupt TH075 multiplayer asset/);
  redirectIndex = true;
  await assert.rejects(openSplitContent(launcher + indexPath, indexHash), TypeError);
});

test('TH075 multiplayer downloads only resources requested by the Runtime', async () => {
  const root = await mkdtemp(join(tmpdir(), 'th075-split-'));
  try {
    const output = join(root, 'output');
    await mkdir(join(root, 'music'));
    const font = '/fonts/original-glyphs.bin';
    const catalog = '/music/catalog.bin';
    const shared = '/resources/base/data/system/battle.dat.z';
    const reimu = '/resources/base/data/character/00.dat.z';
    const marisa = '/resources/base/data/character/01.dat.z';
    const unused = '/resources/base/data/character/02.dat.z';
    const stage = '/resources/base/data/background/BG00a.dat.z';
    const story = '/resources/base/data/character/reimu/stage1.dat.z';
    const tracks = ['00a.ogg', '00b.ogg', 'sys99_ed.ogg'];
    const paths = [font, catalog, shared, reimu, marisa, unused, stage, story];
    const contents = (path, level = 6) => {
      const raw = Buffer.from(path);
      if (!path.endsWith('.z')) return raw;
      const size = Buffer.alloc(4); size.writeUInt32LE(raw.length);
      return Buffer.concat([size, deflateSync(raw, {level})]);
    };
    const blobs = paths.map(path => contents(path));
    let offset = 0;
    const files = blobs.map((bytes, i) => {
      const file = {path: paths[i], offset, bytes: bytes.length, sha256: hash(bytes)};
      offset += bytes.length;
      return file;
    });
    const index = Buffer.from(JSON.stringify({schema: CONTENT_SCHEMA, files}));
    const header = Buffer.alloc(12);
    header.write('E75DATA1');
    header.writeUInt32LE(index.length, 8);
    await writeFile(join(root, 'th075.data'), Buffer.concat([header, index, ...blobs]));
    for (const name of tracks) await writeFile(join(root, 'music', name), '/music/' + name);
    const script = fileURLToPath(new URL('../../portable/prepare-split-content.mjs', import.meta.url));
    const release = JSON.parse(execFileSync(process.execPath, [script, '--prepared=' + root, '--output=' + output]));
    const requests = [];
    let corrupt = false;
    const fetchAsset = async url => {
      const file = basename(url.pathname);
      requests.push(file);
      if (corrupt) return new Response('tampered');
      return new Response(await readFile(join(output, file)));
    };
    const content = await openSplitContent('https://example.test/assets/' + release.manifest, release.sha256, fetchAsset);
    assert.equal(content.gameplayIdentity, await gameplayIdentity(paths.slice().reverse(), path => contents(path, 0)));
    assert.notEqual(content.gameplayIdentity, await gameplayIdentity(paths, path => contents(path === reimu ? marisa : path)));
    const assetName = path => hash(contents(path)) + '.bin';
    assert(!content.paths.includes(story));
    assert(!content.paths.includes('/music/sys99_ed.ogg'));
    assert.deepEqual(requests, [release.manifest]);

    assert(!content.paths.includes(font));
    for (const path of [catalog, shared]) assert.deepEqual(Buffer.from(await content.read(path)), contents(path));
    assert.deepEqual(requests, [release.manifest, ...[catalog, shared].map(assetName)]);
    const match = [reimu, marisa, stage, '/music/00a.ogg'];
    await Promise.all([...match, reimu].map(async path => {
      assert.deepEqual(Buffer.from(await content.read(path)), contents(path));
    }));
    assert.deepEqual(requests.slice(3), match.map(assetName));
    assert(!requests.includes(assetName(unused)));
    assert(!requests.includes(assetName('/music/00b.ogg')));
    await assert.rejects(content.read(story), /not declared/);
    corrupt = true;
    await assert.rejects(content.read(reimu), /Corrupt|Truncated/);
    corrupt = false;
    assert.deepEqual(Buffer.from(await content.read(reimu)), contents(reimu));
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
