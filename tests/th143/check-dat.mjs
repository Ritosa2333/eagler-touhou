import {readFile} from 'node:fs/promises';
import {ThArchive,textDescriptors} from '../../ports/th143/web/archive.mjs';
import {uiConstants} from '../../ports/th143/web/original-code.mjs';
if(process.argv.length!==3)throw Error('Usage: node tests/th143/check-dat.mjs path/to/th143.dat');
const before=performance.now(),archive=new ThArchive(new Uint8Array(await readFile(process.argv[2])));
const data=textDescriptors(archive,uiConstants);
console.log({ms:performance.now()-before,entries:archive.entries.size,descriptors:data.descriptors.length,music:data.music.map(t=>t.file)});
