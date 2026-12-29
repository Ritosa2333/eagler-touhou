import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {CHINESE_STORY_FILE,CHINESE_STORY_PATH,MUSIC_ROOM_FILES,DATA_LAYOUT_SPEC, DATA_MAGIC, DATA_SCHEMA, ManagedContent} from '../../ports/th02/web/managed-data.mjs';
import {nativeNotices,stageNativeSolo} from '../../ports/th02/scripts/native-solo-package.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const payload = Buffer.from('fixture');
function pack(...paths) {
  const index = Buffer.from(JSON.stringify({schema:DATA_SCHEMA, game:'th02',
    files:paths.map((path,i)=>({path, offset:i*payload.length, bytes:payload.length, sha256:hash(payload)}))}));
  const header = Buffer.alloc(12);
  header.write(DATA_MAGIC);
  header.writeUInt32LE(index.length, 8);
  return Buffer.concat([header, index, ...paths.map(()=>payload)]);
}

test('TH02 Launcher and native loader agree on the DATA identity', async () => {
  assert.equal(PRODUCT_GAMES.th02.dataLayout, 'sha256-'+hash(JSON.stringify(DATA_LAYOUT_SPEC)));
  const path = 'native/content/full-files.json';
  const content = await ManagedContent.open(pack(path,CHINESE_STORY_PATH,...MUSIC_ROOM_FILES.map(name=>'native/content/'+name)));
  assert.equal(await (await content.fetch(path)).text(), payload.toString());
});

test('TH02 rejects DATA with legacy disk entries', async () => {
  await assert.rejects(ManagedContent.open(pack('previous-generation.hdi.gz')), /条目无效/);
});

test('TH02 DATA cannot advertise Chinese without the story pack', async () => {
  await assert.rejects(ManagedContent.open(pack('native/content/full-files.json')), /missing chinese-story-v1/);
});

test('TH02 DATA requires all Music Room translations', async () => {
  for(const missing of MUSIC_ROOM_FILES)
    await assert.rejects(ManagedContent.open(pack(CHINESE_STORY_PATH,...MUSIC_ROOM_FILES.filter(name=>name!==missing).map(name=>'native/content/'+name))), /missing music-room/);
});

test('TH02 packages a Chinese story imported after the source file list was generated', async () => {
  const root=await mkdtemp(join(tmpdir(),'th02-story-package-'));
  try{
    const build=join(root,'build'),port=join(root,'port'),source=join(port,'native-solo'),content=join(build,'content');
    await Promise.all([mkdir(content,{recursive:true}),mkdir(join(source,'web'),{recursive:true})]);
    await Promise.all([
      ...['soew-full.mjs','soew-full.wasm'].map(file=>writeFile(join(build,file),payload)),
      ...['full.mjs','audio.mjs','font-cells.mjs','clock.mjs','pixel-scale.mjs'].map(file=>writeFile(join(source,'web',file),payload)),
      ...nativeNotices.map(file=>writeFile(join(source,file),payload)),
      writeFile(join(content,'full-files.json'),'["STAGE0.TXT"]\n'),
      writeFile(join(content,'STAGE0.TXT'),payload),
      ...MUSIC_ROOM_FILES.map(name=>writeFile(join(content,name),payload)),
    ]);
    const files=new Map();
    const options={build,port,output:join(root,'output'),runtime:[],addData:(path,bytes)=>files.set(path,bytes)};
    await assert.rejects(stageNativeSolo(options),{code:'ENOENT',path:join(content,CHINESE_STORY_FILE)});
    await writeFile(join(content,CHINESE_STORY_FILE),payload);
    await stageNativeSolo(options);
    assert.deepEqual(JSON.parse(files.get('native/content/full-files.json')),['STAGE0.TXT',CHINESE_STORY_FILE,...MUSIC_ROOM_FILES]);
    assert.deepEqual(files.get(CHINESE_STORY_PATH),payload);
    assert.equal(files.has('native/soew-glyphs.bin'),false);
  }finally{await rm(root,{recursive:true,force:true});}
});
