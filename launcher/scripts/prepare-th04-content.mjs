import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {REQUIRED,decodeContent,encodeContent} from '../lib/contracts/th04-content.mjs';

const arg=name=>process.argv.find(value=>value.startsWith('--'+name+'='))?.slice(name.length+3);
if(!arg('original')||!arg('output'))throw Error('Use --original=GENSO_OR_CONTENT --output=DIR');
const original=resolve(arg('original')),output=resolve(arg('output'));
const prepared=existsSync(resolve(original,'content/th04.data'))?resolve(original,'content'):original;
const source=resolve(prepared,'th04.data');
const bytes=existsSync(source)?await readFile(source):await encodeContent(
    await Promise.all(REQUIRED.map(async name=>[name,await readFile(resolve(original,name))])));
await decodeContent(bytes);
await mkdir(output,{recursive:true});
await writeFile(resolve(output,'th04.data'),bytes);
if(prepared!==output && existsSync(resolve(prepared,'music')))
    await cp(resolve(prepared,'music'),resolve(output,'music'),{recursive:true});
