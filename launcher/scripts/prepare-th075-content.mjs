// Prepare one canonical small-file tree for the normal and multiplayer Runtime.
import {existsSync} from 'node:fs';
import {mkdir,readFile,copyFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareTh075Resources} from './prepare-th075-resources.mjs';
import {RESOURCE_SCHEMA,RESOURCE_LAYOUT,validateResourceIndex,resourceFileName} from '../lib/contracts/th075-content.mjs';
const arg=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
if(!arg('original')||!arg('output'))throw Error('Use --original=DIR --output=DIR');
const original=resolve(arg('original')),output=resolve(arg('output'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
let source=[original,resolve(original,'assets-ogg')].find(dir=>existsSync(resolve(dir,'th075.resources.json')));
let index;
if(source)index=validateResourceIndex(JSON.parse(await readFile(resolve(source,'th075.resources.json'),'utf8')));
else {
  const prepared=[original,resolve(original,'assets-ogg')].find(dir=>existsSync(resolve(dir,'th075.data')));
  const assets=existsSync(resolve(original,'th075_web/assets'))?resolve(original,'th075_web/assets'):original;
  const input=prepared?'--prepared='+prepared:existsSync(resolve(original,'th075.dat'))?'--original='+original:'--assets='+assets;
  const release=await prepareTh075Resources([input,'--output='+output]);
  index=validateResourceIndex(JSON.parse(await readFile(resolve(output,release.manifest),'utf8')));
  source=output;
}
await mkdir(output,{recursive:true});
const music=[],resources=[];
for(const file of index.files){
  const name=resourceFileName(file),bytes=await readFile(resolve(source,name));
  if(bytes.length!==file.bytes||hash(bytes)!==file.sha256)throw Error('Corrupt th075 resource: '+file.path);
  if(file.path.endsWith('.ogg')){
    const target='music/'+file.path.split('/').at(-1);
    await mkdir(resolve(output,'music'),{recursive:true});
    await copyFile(resolve(source,name),resolve(output,target));
    music.push({path:target,bytes:file.bytes,sha256:file.sha256});
  }else{
    if(source!==output)await copyFile(resolve(source,name),resolve(output,name));
    resources.push(file);
  }
}
if(source!==output){
  // Prepared Host trees keep soundtrack declarations outside the game index.
  let previous;
  try{previous=JSON.parse(await readFile(resolve(source,'provenance.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  for(const file of previous?.music||[]){
    if(!/^music\/[a-z0-9_]+\.ogg$/.test(file.path))throw Error('Unsafe th075 soundtrack path');
    const bytes=await readFile(resolve(source,file.path));
    if(bytes.length!==file.bytes||hash(bytes)!==file.sha256)throw Error('Corrupt th075 soundtrack');
    await mkdir(resolve(output,'music'),{recursive:true});await copyFile(resolve(source,file.path),resolve(output,file.path));music.push(file);
  }
}
const bytes=Buffer.from(JSON.stringify(validateResourceIndex({...index,files:resources}))+'\n');
await writeFile(resolve(output,'th075.resources.json'),bytes);
await writeFile(resolve(output,'provenance.json'),JSON.stringify({schema:RESOURCE_SCHEMA,data:{bytes:bytes.length,sha256:hash(bytes),layout:RESOURCE_LAYOUT},music},null,2)+'\n');
console.log(JSON.stringify({game:'th075',output,resources:resources.length}));
