import {createHash} from 'node:crypto';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {runtimeFileNames, directoryFeatureAttestation} from '../../../launcher/lib/runtime-release.mjs';
import {assertRuntimeDataShell} from '../../../launcher/lib/runtime-data-provider.mjs';
import {assertRuntimeProtocolSources} from '../../../launcher/lib/runtime-protocol-shell.mjs';

const root=resolve(import.meta.dirname,'../web'),files={},sources=[];
async function walk(directory='') {
  for(const entry of (await readdir(resolve(root,directory),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    const name=directory?`${directory}/${entry.name}`:entry.name;
    if(entry.isDirectory()){await walk(name);continue;}
    if(!entry.isFile()||name==='runtime-files.json'||name.endsWith('.d.mts'))continue;
    const bytes=await readFile(resolve(root,name));
    files[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    if(/\.(?:html|m?js)$/.test(name))sources.push({name,source:bytes.toString('utf8')});
  }
}
await walk();runtimeFileNames('th143',files);
await directoryFeatureAttestation('th143',root);
assertRuntimeDataShell(await readFile(resolve(root,'th143.html'),'utf8'),'th143','normal');
assertRuntimeProtocolSources(sources,'th143','normal');
await writeFile(resolve(root,'runtime-files.json'),JSON.stringify({schema:'eagler-touhou/runtime-directory/1',files},null,2)+'\n');
console.log(`TH143 runtime inventory: ${Object.keys(files).length} files`);
