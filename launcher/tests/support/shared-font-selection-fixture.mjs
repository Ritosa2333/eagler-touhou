import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {transformSync} from 'esbuild';
import {build} from 'esbuild';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {authoredSourcesPlugin} from '../react-main/authored-sources.mjs';

export async function fontSelectionFixture() {
await mkdir('.cache',{recursive:true});const work=await mkdtemp(resolve('.cache/font-selection-'));
const outfile=resolve(work,'actual.mjs');
await build({stdin:{contents:"export * from './app/services/game-resources.ts';export {PRODUCT_GAMES as TEST_PRODUCTS} from 'test-products';",resolveDir:resolve(),loader:'ts'},outfile,bundle:true,platform:'node',format:'esm',logLevel:'silent',
 external:['fs-native-extensions'],loader:{'.wasm':'file'},
 plugins:[{name:'test-product-port',setup(ctx){
  ctx.onResolve({filter:/^(?:test-products|.*contracts\/product-catalog\.mts)$/},args=>{if(args.path==='test-products'||args.importer.replaceAll('\\','/').endsWith('/app/services/game-resources.ts'))return{path:'products',namespace:'fixture'};});
  ctx.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:'export const PRODUCT_GAMES={fixture:{},th14:{}};'}));
 }},authoredSourcesPlugin(resolve())]});
const api=await import(pathToFileURL(outfile).href);
async function select(product,language='ja',practice=false,installed=[],game='fixture'){
 // The product declaration is substituted through the module seam, not an extracted legacy UI function.
 api.TEST_PRODUCTS[game]=product;
 const {sharedResources}=api;
 const files=Object.fromEntries(installed.map((target,i)=>[i,{target}]));
 const generation=installed.length?{descriptor:{base:{files:Object.keys(files)},files},files:Object.fromEntries(Object.keys(files).map(k=>[k,{objectId:'installed'}]))}:null;
 return sharedResources({game,language,thprac:practice,generation,host:{shared:{vanillaFont:'shared/msgothic.ttc',unicodeFont:'shared/unifont.otf'}},baseUrl:'https://mirror.invalid/',translate:x=>x}).map(x=>x.path);
}

return {select, close: () => rm(work,{recursive:true,force:true})};
}
