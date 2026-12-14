import {copyFile, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname, resolve} from 'node:path';
import {TH143_MUSIC_FILES} from '../lib/th143-content-layout.mjs';

const options=new Map();
for(const argument of process.argv.slice(2)) {
  const match=/^--(original|output)=(.+)$/.exec(argument);
  if(!match||options.has(match[1]))throw Error(`Invalid argument: ${argument}`);
  options.set(match[1],resolve(match[2]));
}
if(!options.has('original')||!options.has('output'))throw Error('Usage: node scripts/prepare-th143-content.mjs --original=DIR --output=DIR');
const original=options.get('original'),output=options.get('output');
const names=['th143.dat',...TH143_MUSIC_FILES.map(name=>`music/${name}`)];
for(const name of names) {
  const info=await stat(resolve(original,name));
  if(!info.isFile()||!info.size)throw Error(`Missing TH143 resource: ${name}`);
}
const files={};
for(const name of names) {
  const source=resolve(original,name),bytes=await readFile(source);
  if(name.endsWith('.ogg')&&bytes.subarray(0,4).toString()!=='OggS')throw Error(`Invalid OGG resource: ${name}`);
  const target=resolve(output,name);await mkdir(dirname(target),{recursive:true});
  if(source!==target)await copyFile(source,target);
  files[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
await writeFile(resolve(output,'provenance.json'),JSON.stringify({schema:'eagler-touhou/prepared-content/1',game:'th143',files},null,2)+'\n');
console.log(JSON.stringify({game:'th143',files:names.length}));
