import {test} from 'vitest';
import assert from 'node:assert/strict';
import {crc32, createThcrapClient, downloadThcrapPack} from '../integrations/thcrap.mjs';

test("thcrap patch precedence", async () => {
const root='https://fixture.test/';
const fixtures=new Map([
 ['script_latin/patch.js',{id:'script_latin',fonts:{'font.ttf':true}}],
 ['script_latin/files.js',{'global.js':1,'th15/title/result00.png':2,'th15/musiccmt.js':3}],
 ['lang_en/patch.js',{id:'lang_en',dependencies:['script_latin']}],
 ['lang_en/files.js',{'th15.js':4,'th15/title/result00.png':5,'th15/musiccmt.js':6}],
]);
const fetchImpl=async url=>{
 const path=new URL(url).pathname.slice(1);
 return fixtures.has(path)?Response.json(fixtures.get(path)):new Response('missing',{status:404});
};
const pack=await createThcrapClient({repository:root,fetchImpl}).resolveLanguage('lang_en','th15');
for(const path of ['th15/title/result00.png','th15/musiccmt.js']){
 assert.equal(pack.assets.find(x=>x.path===path)?.crc32,path.endsWith('.png')?5:6,
  'Language artwork/tables must override font-provider dependencies');
}
assert.equal(pack.assets.find(x=>x.mountPath==='/thcrap/th15/th15.js')?.path,'global.js',
 'Font-options precedence must remain unchanged');
console.log('PASS: language leaf artwork/tables and independent font-options precedence');
});

test('TH12.8 downloads the selected translation from the shared CDN patch stack', async () => {
  const dialogue = 'th128/st_b1.msg.jdiff';
  const text = new TextEncoder().encode('{"0":{"1_0":{"lines":["你好"]}}}');
  const fixtures = new Map([
    ['base_tsa/patch.js', {id: 'base_tsa'}],
    ['base_tsa/files.js', {[dialogue]: 1, 'th12/st01_00.msg.jdiff': 2}],
    ['lang_zh-hans/patch.js', {id: 'lang_zh-hans', dependencies: ['nmlgc/base_tsa']}],
    ['lang_zh-hans/files.js', {[dialogue]: crc32(text)}],
  ]);
  const fetchImpl = async url => {
    const path = new URL(url).pathname.slice(1);
    if (path === 'lang_zh-hans/' + dialogue) return new Response(text);
    return fixtures.has(path) ? Response.json(fixtures.get(path)) : new Response(null, {status: 404});
  };
  const client = createThcrapClient({repository: 'https://fixture.test/', fetchImpl});
  const pack = await client.resolveLanguage('lang_zh-hans', 'th128');
  const {resources} = await downloadThcrapPack(pack, {fetchImpl});
  assert.deepEqual(pack.dependencies, ['nmlgc/base_tsa', 'thpatch/lang_zh-hans']);
  assert.deepEqual(resources.map(item => item.mountPath), ['/thcrap/' + dialogue]);
  assert.deepEqual(resources[0].bytes, text);
});
