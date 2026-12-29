import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {extname,resolve,sep} from 'node:path';

const root=resolve(import.meta.dirname,'../../../ports/th04/web');
const common=resolve(root,'../../../common/families/pc98');
const mime={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript',
  '.wasm':'application/wasm','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};

// Standalone pages import the same support modules flattened by build-eagler.
export function sourceFile(name){
  const prefix='common/families/pc98/';
  if(name.startsWith(prefix))name=name.slice(prefix.length);
  const file=resolve(root,name);
  if(!file.startsWith(root+sep))throw Error('invalid standalone asset');
  if(existsSync(file))return file;
  if(['pmd-player.wasm','sfx-driver.mjs','music-bridge.mjs'].includes(name)){
    const build=process.env.PC98_TEST_BUILD_ROOT||resolve(root,'..');
    return resolve(build,'build-eagler',name);
  }
  if(name==='pc98-disk-blocks.mjs')return resolve(root,'../../../launcher/lib',name);
  if(name==='pc98-practice-theme.css')return resolve(common,'../../browser',name);
  if(name==='pmd-source.mjs')return resolve(root,'../scripts',name);
  if(/^(?:pc98-[a-z-]+|direct-input-bridge|directory-keyboard)\.mjs$/.test(name))return resolve(common,'../../browser',name);
  if(/^(?:rollback-client\.mjs|rollback-core\.wasm|pmd-[a-z-]+\.mjs|original-sfx\.mjs|(?:sfx|pmd)-worklet\.js|sfx-worker\.mjs|sfx-worker-environment\.js)$/.test(name))return resolve(common,name);
  if(process.env.PC98_ASSETS_DIR&&name.startsWith('assets/')){
    const assets=resolve(process.env.PC98_ASSETS_DIR,'assets');
    const filename=resolve(assets,name.slice(7));
    if(!filename.startsWith(assets+sep))throw Error('invalid content path');
    return filename;
  }
  return file;
}

// AudioWorklet fetches its script outside Playwright page routing.
export async function serveStandalone(transform,read=name=>readFile(sourceFile(name))){
  const server=createServer(async(req,res)=>{
    try{
      const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1));
      if(name==='favicon.ico'){res.writeHead(204).end();return;}
      if(!name){res.setHeader('content-type','text/html');res.end('<!doctype html>');return;}
      const bytes=await read(name);
      res.setHeader('content-type',mime[extname(name)]||'application/octet-stream');
      res.end(transform(name,bytes));
    }catch(error){
      res.writeHead(error.code==='ENOENT'?404:500).end(error.message);
    }
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  return {origin:'http://127.0.0.1:'+server.address().port,close:()=>server.close()};
}

// Keep complete production modules and their normal relative imports. Only the
// disposable page receives test functions with access to the module scope.
export async function standalone(page,entry,fixtures){
  const server=await serveStandalone((name,bytes)=>Object.hasOwn(fixtures,name)?
    Buffer.concat([bytes,Buffer.from('\n'+fixtures[name]+'\n')]):bytes);
  page.once('close',server.close);
  await page.goto(server.origin+'/'+entry);
}
