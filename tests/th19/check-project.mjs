import {createReadStream,existsSync} from 'node:fs';
import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../ports/th19/',import.meta.url));
const inside=path=>path.startsWith(resolve(root)+sep);
function local(name){const path=resolve(root,name);if(!inside(path))throw Error(`Path outside game: ${name}`);return path;}
async function hash(path){const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex');}
async function verify(name,expected){const path=local(name),s=await stat(path);if(s.size!==expected.bytes)throw Error(`Incomplete resource: ${name}. Run git lfs pull if this is an LFS clone.`);if(await hash(path)!==expected.sha256)throw Error(`SHA256 mismatch: ${name}`);}
for(const name of ['index.html','standalone.mjs','serve.mjs','package.json','scripts/build-eagler.mjs','scripts/static-server.mjs','content/msgothic.ttf']) {
 if(!existsSync(local(name)))throw Error(`Missing game file: ${name}`);
}
const resources=JSON.parse(await readFile(local('game-resources.json'),'utf8'));
await verify(resources.gameData.source,resources.gameData);
for(let i=0;i<resources.music.ogg.files.length;i++)await verify(resources.music.ogg.base+resources.music.ogg.files[i],{bytes:resources.music.ogg.sizes[i],sha256:resources.music.ogg.sha256[i]});
const runtime=JSON.parse(await readFile(local('runtime/runtime-files.json'),'utf8'));
for(const [name,entry]of Object.entries(runtime.files))await verify('runtime/'+name,entry);
for(const source of await readdir(local('web/sdl-runtime'))){
 if(source==='frame-asset.mjs'&&!runtime.files['th19-frames.wasm'])continue;
 const built=source==='managed.html'?'th19.html':source;
 if(!runtime.files[built]||await hash(local('web/sdl-runtime/'+source))!==runtime.files[built].sha256)
  throw Error(`Adapter changed; run npm run build: ${source}`);
}
console.log(JSON.stringify({passed:true,musicFiles:resources.music.ogg.files.length,runtimeFiles:Object.keys(runtime.files).length,wasm:runtime.files['th19.wasm'].sha256}));
