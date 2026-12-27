import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {authoredSourcesPlugin} from './react-main/authored-sources.mjs';
import {PRODUCT_CONTENT} from '../lib/content-definition.mjs';
import {DATA_LAYOUT_SPEC as th01Layout} from '../../ports/th01/web/managed-data.mjs';
import {DATA_LAYOUT_SPEC as th02Layout} from '../../ports/th02/web/managed-data.mjs';
import {DATA_LAYOUT_SPEC as th03Layout} from '../../ports/th03/web/managed-data.mjs';
import {DATA_LAYOUT_SPEC as th04Layout} from '../lib/contracts/th04-content.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const legacy = 'sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579';
const th02BeforeChineseStory = 'sha256-f51fae05e90b8107529013ec71a376f2155de2cc815a097ee5466590e66bf954';
const priorLayouts=[...['th01','th02','th03','th04'].map(game=>[game,legacy]),['th02',th02BeforeChineseStory]];

for (const [game,oldLayout] of priorLayouts) test(`${game} ${oldLayout===legacy?'legacy installations':'pre-Chinese-story DATA'} upgrade before pinning a runtime`, async () => {
  const project=resolve(import.meta.dirname,'..'),require=createRequire(resolve(project,'package.json'));
  const {IDBFactory,IDBKeyRange}=require('fake-indexeddb');
  globalThis.indexedDB=new IDBFactory(); globalThis.IDBKeyRange=IDBKeyRange;
  for (const [game, spec] of Object.entries({th01:th01Layout,th02:th02Layout,th03:th03Layout,th04:th04Layout}))
    assert.equal('sha256-'+hash(JSON.stringify(spec)), PRODUCT_CONTENT[game].dataLayout, `${game} layout matches launcher`);
  assert.notEqual(PRODUCT_CONTENT.th03.dataLayout,legacy);
  assert.notEqual(PRODUCT_CONTENT.th01.dataLayout,legacy);
  await mkdir(resolve(project,'.cache'),{recursive:true});
  const root=await mkdtemp(resolve(project,'.cache/pc98-upgrade-'));
  try {
    const {build}=require('esbuild'),outfile=join(root,'owners.mjs');
    await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`export {createPackageAcquisition} from './app/services/package-acquisition.ts'; export {ensurePC98Disks} from './app/services/game-resources.ts'; export {installPackageFromRemote} from './package/package-installer.mjs'; export {readCurrentPackageGeneration} from './package/package-store.mjs';`},outfile,bundle:true,platform:'node',format:'esm',packages:'external',plugins:[{name:'fixture-assets',setup(context){context.onResolve({filter:/\?url$/},args=>({path:args.path,namespace:'fixture-url'}));context.onLoad({filter:/.*/,namespace:'fixture-url'},()=>({contents:'export default "https://fixture.invalid/asset"',loader:'js'}));}},authoredSourcesPlugin(project)],logLevel:'silent'});
    const {createPackageAcquisition,ensurePC98Disks,installPackageFromRemote,readCurrentPackageGeneration}=await import(pathToFileURL(outfile).href);
    {
      const bodies=new Map();
      const file=(name,value,target)=>{const bytes=Buffer.from(value), digest=hash(bytes);bodies.set(name,bytes);return {source:name,target,bytes:bytes.length,sha256:digest,revision:digest.slice(0,16)};};
      const oldData=file(`${game}-old.data`,'old '+game,`/${game}.data`);
      const newData=file(`${game}-new.data`,'new '+game,`/${game}.data`);
      const layout=PRODUCT_CONTENT[game].dataLayout;
      const descriptor=(revision,data,components={},files={})=>({schema:'eagler-touhou/package/1',game,revision,
        runtimeRequirement:{protocol:'eagler-touhou/1',target:game,dataFile:'game-data',dataLayout:revision==='old'?oldLayout:layout},
        files:{'game-data':data,...files},base:{files:['game-data']},components});
      let old=descriptor('old',oldData);
      const next=descriptor('new',newData);
      if (game!=='th01'&&oldLayout===legacy) {
        const path=game==='th03'?'3-jp.hdi.gz':game==='th02'?'previous-generation.hdi.gz':'th04-solo-jp.hdi.gz';
        const id='pc98-block:'+hash('block-'+game);
        const manifest=file(`${game}-manifest.json`,'manifest '+game,'/pc98/disks.json');
        const block=file(`${game}-block.gz`,'block '+game,`/pc98/disk-blocks/${id.slice(11)}.gz`);
        const components={'pc98-manifest':{type:'pc98-disk',files:['pc98-disk-manifest']},[`pc98-disk:${path}`]:{type:'pc98-disk',files:[id]}};
        old=descriptor('old',oldData,components,{'pc98-disk-manifest':manifest,[id]:block});
        // Exercise an update from split disk components to a complete DATA package.
      }
      const requested=[]; let failure='';
      const fetchImpl=async url=>{const path=new URL(url).pathname.slice(1);requested.push(path);
        if(path===`${game}.package.json`) {
          if(failure==='layout') return Response.json({...next,runtimeRequirement:{...next.runtimeRequirement,dataLayout:'sha256-'+hash('wrong layout')}});
          if(failure==='descriptor') return Response.json({...next,files:{'game-data':{...newData,sha256:oldData.sha256}}});
          if(failure==='native-layout-with-disks') return Response.json({...old,revision:'new',
            runtimeRequirement:next.runtimeRequirement,files:{...old.files,'game-data':newData}});
          return Response.json(next);
        }
        if(path===`${game}-new.data`) {
          if(failure==='offline') return new Response('',{status:503});
          if(failure==='corrupt') return new Response('bad '+game);
        }
        return bodies.has(path)?new Response(bodies.get(path)):new Response('',{status:404});};
      const descriptorUrl=`https://example.test/${game}.package.json`;
      const initial=await installPackageFromRemote(old,{descriptorUrl,fetchImpl,desiredFileIds:Object.keys(old.files)});
      const catalog={schema:'eagler-touhou/release-catalog/1',games:{[game]:{revision:'new',descriptor:`${game}.package.json`}}};
      const snapshot={siteManifest:{shared:{resourceMode:'hosted'},games:{[game]:{gameData:{layout,sha256:newData.sha256,bytes:newData.bytes}}}},releaseCatalog:catalog};
      let loaded=false;
      const acquisition=createPackageAcquisition({baseUrl:'https://example.test/',translate:key=>key,fetchImpl,
        metadata:{getSnapshot:()=>loaded?snapshot:{siteManifest:null,releaseCatalog:null},initialize:async()=>{if(failure==='metadata')throw Error('offline');loaded=true;},refreshInstalled:async()=>{}},
        dependencies:{repairInstalled:async current=>current.generation},testBuild:true});
      if (old.components['pc98-manifest']) {
        requested.length=0; failure='metadata';
        await assert.rejects(acquisition.acquire({productId:game,music:'none',language:'ja'}), /package.incompatibleUpdateUnavailable/);
        assert.deepEqual(requested,[]);
        assert.equal((await readCurrentPackageGeneration(game)).generation.id,initial.generation.id);
      }
      for(const mode of ['offline','layout','descriptor','corrupt',...(old.components['pc98-manifest']?['native-layout-with-disks']:[])]){
        requested.length=0; failure=mode;
        await assert.rejects(acquisition.acquire({productId:game,music:'none',language:'ja'}));
        assert.equal((await readCurrentPackageGeneration(game)).generation.id,initial.generation.id, `${game} ${mode}: keeps previous installation`);
        if(!['offline','corrupt'].includes(mode))assert.deepEqual(requested,[`${game}.package.json`],'reject metadata before requesting DATA');
      }
      requested.length=0; failure='';
      const result=await acquisition.acquire({productId:game,music:'none',language:oldLayout===th02BeforeChineseStory?'lang_zh-hans':'ja'});
      assert.equal(result.generation.descriptor.revision,'new',`${game} must update before runtime selection`);
      assert.notEqual(result.generation.id,initial.generation.id);
      assert.equal((await readCurrentPackageGeneration(game)).generation.id,result.generation.id);
      assert(requested.includes(`${game}-new.data`));
      assert.equal(requested.filter(path=>path===`${game}.package.json`).length,1,'install the descriptor that passed validation');
      assert.equal(result.generation.descriptor.components['pc98-manifest'],undefined);
      assert(!requested.includes(`${game}-block.gz`),'upgrade must not redownload old disk blocks');
      requested.length=0;
      const same=await acquisition.acquire({productId:game+'mp',music:'none',language:'ja'});
      assert.equal(same.generation.id,result.generation.id);
      assert.deepEqual(requested,[],'an up-to-date room launch reuses the installed objects');
    }
  } finally {await rm(root,{recursive:true,force:true});}
});
