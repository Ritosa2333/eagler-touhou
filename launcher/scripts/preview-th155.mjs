// Local runtime origin for the shared launcher's EAGLER_UI_SERVER_ORIGIN.
// Serve only the catalogued program files. No game file is served by this host.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {HOST_PROTOCOL,PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {PRODUCT_CONTENT} from '../lib/content-definition.mjs';

const root=resolve(process.argv[2]);
const product=PRODUCT_GAMES.th155;
const layout=PRODUCT_CONTENT.th155.dataLayout;
const game={
  runtime:product.runtime,gameDataImportOnly:true,
  gameData:{version:layout,layout,path:product.package.dataTarget.slice(1),bytes:1146031631,sha256:layout.slice(7)},
  music:{midi:{supported:false,files:[]}},languageOptions:product.localLanguageOptions,languages:[],
  offlineCompatibility:{schema:'eagler-touhou/offline-game-pack/1',requiredShared:product.requiredShared,
    runtimeCompatibility:{protocol:HOST_PROTOCOL,dataLayout:layout,versionSource:'offline-pack'},
    languages:{source:'offline-pack',baseline:['ja']}}
};
const manifest={schema:'eagler-touhou/site-manifest/1',protocol:HOST_PROTOCOL,profile:'web-development',
  shared:{resourceMode:'import',testBuild:true},games:{th155:game}};
const files=new Map(product.runtimeAssets.map(name=>['/runtime/th155/'+name,name]));
const types={html:'text/html; charset=utf-8',mjs:'text/javascript',wasm:'application/wasm',ttc:'font/collection',json:'application/json'};
createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  res.setHeader('Cache-Control','no-store');
  if(url.pathname==='/site-manifest.json')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(manifest));
  if(url.pathname==='/release-catalog.json')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({schema:'eagler-touhou/release-catalog/1',games:{}}));
  const name=files.get(url.pathname);
  if(name){
    try{
      const bytes=readFileSync(resolve(root,name));
      return res.writeHead(200,{'Content-Type':types[name.split('.').at(-1)]??'application/octet-stream'}).end(bytes);
    }catch(e){if(e.code!=='ENOENT')throw e}
  }
  res.writeHead(404).end();
}).listen(5186,'127.0.0.1',()=>console.log('Local program origin on 127.0.0.1:5186'));
