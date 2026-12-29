import {deflateSync,inflateSync} from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {CONTENT_SCHEMA, RESOURCE_SCHEMA, gameplayIdentity, validateResourceIndex, resourceFileName, openContentBundle} from '../../../ports/th075-mp/portable/content-bundle.mjs';
import {openSplitContent} from '../../../ports/th075-mp/portable/split-content.mjs';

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
    const script = fileURLToPath(new URL('../../../ports/th075-mp/portable/prepare-split-content.mjs', import.meta.url));
    const release = JSON.parse(execFileSync(process.execPath, [script, '--prepared=' + root, '--output=' + output, '--scope=multiplayer']));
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

    const fullOutput = join(root, 'full');
    const fullRelease = JSON.parse(execFileSync(process.execPath, [script, '--prepared=' + root, '--output=' + fullOutput]));
    const fullIndex = JSON.parse(await readFile(join(fullOutput, fullRelease.manifest)));
    assert.deepEqual(JSON.parse(await readFile(join(fullOutput,'th075.resources.json'))),fullIndex,'the CLI output is directly reusable as a prepared Host input');
    assert.equal(fullIndex.schema, RESOURCE_SCHEMA);
    assert.equal(fullIndex.gameplayIdentity, content.gameplayIdentity);
    assert(fullIndex.files.some(file=>file.path===story));
    assert(fullIndex.files.some(file=>file.path==='/music/sys99_ed.ogg'));
    assert((await readdir(fullOutput)).every(name=>/\.(?:json|z|bin|ogg)$/.test(name)));
    const storyFile=fullIndex.files.find(file=>file.path===story);
    const storyBytes=await readFile(join(fullOutput,resourceFileName(storyFile)));
    assert.equal(hash(storyBytes),storyFile.sha256);
    assert.equal(storyBytes.length,storyFile.bytes);
    assert.deepEqual(inflateSync(storyBytes.subarray(4)),Buffer.from(story));
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('full resource indices reject unsafe paths, missing original identities and duplicate entries', () => {
  const catalog={path:'/music/catalog.bin',bytes:1,sha256:hash('x')};
  const resource={path:'/resources/base/test.dat.z',bytes:12,sha256:hash('z'),rawBytes:1,rawSha256:hash('x')};
  const index=files=>({schema:RESOURCE_SCHEMA,gameplayIdentity:'eagler-touhou/th075-netplay/1:'+hash('fixture'),files});
  assert.equal(validateResourceIndex(index([resource,catalog])).files[0].path,catalog.path);
  assert.throws(()=>validateResourceIndex(index([catalog,{...resource,rawSha256:undefined}])),/identity/);
  assert.throws(()=>validateResourceIndex(index([catalog,{...resource,path:'/resources/base/../test.dat.z'}])),/entry/);
  assert.throws(()=>validateResourceIndex(index([catalog,resource,resource])),/entry/);
});

test('retail conversion emits independently readable resources and retains the compatibility DATA reader', async () => {
  const {th075Resources}=await import('../../../launcher/src/launcher/th075-retail.mjs');
  function archive(entries) {
    const index=Buffer.alloc(2+entries.length*108);index.writeUInt16LE(entries.length);let offset=index.length;
    for(const [i,[name,bytes]]of entries.entries()) {const at=2+i*108;index.write(name,at,100,'ascii');index.writeUInt32LE(bytes.length,at+100);index.writeUInt32LE(offset,at+104);offset+=bytes.length;}
    for(let i=2,key=100,step=100;i<index.length;i++){index[i]^=key;key=(key+step)&255;step=(step+77)&255;}
    return new Blob([index,...entries.map(([,bytes])=>bytes)]);
  }
  const base=archive([['data/system/title.dat',Buffer.from('title')],['data/character/sakuya/stage1.dat',Buffer.from('story')]]);
  const patch=archive([['data/character/meiling/meiling.pat',Buffer.from('pattern')]]);
  const {index,payloads}=await th075Resources(base,patch);
  assert.equal(index.schema,RESOURCE_SCHEMA);assert.equal(payloads.size,4);
  const reused=await th075Resources(base,patch,{reuseResource:async path=>payloads.get(path),compressResource:()=>assert.fail('cached resources must bypass compression')});
  assert.deepEqual(reused.index,index);
  let offset=0;
  const table=Buffer.from(JSON.stringify({schema:CONTENT_SCHEMA,gameplayIdentity:index.gameplayIdentity,files:index.files.map(file=>{const entry={...file,offset};offset+=file.bytes;return entry;})}));
  const header=Buffer.alloc(12);header.write('E75DATA1');header.writeUInt32LE(table.length,8);
  const legacy=await openContentBundle(new Blob([header,table,...index.files.map(file=>payloads.get(file.path))]));
  assert.equal(legacy.gameplayIdentity,index.gameplayIdentity);
  for(const file of index.files)assert.deepEqual(new Uint8Array(await payloads.get(file.path).arrayBuffer()),await legacy.read(file.path));
  const emitted=[];
  const streamed=await th075Resources(base,patch,{onResource:async(file,blob)=>{emitted.push([file.path,await blob.arrayBuffer()]);}});
  assert.equal(streamed.payloads.size,0,'streaming publication must not retain every payload');
  assert.equal(emitted.length,4);assert.deepEqual(streamed.index,index);
  const controller=new AbortController();controller.abort();
  await assert.rejects(th075Resources(base,patch,{signal:controller.signal}),{name:'AbortError'});
});
