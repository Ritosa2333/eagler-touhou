import {readFile} from 'node:fs/promises';
import {ThArchive,textDescriptors} from '../web/archive.mjs';
import {uiConstants} from '../web/original-code.mjs';
const before=performance.now(),archive=new ThArchive(new Uint8Array(await readFile(new URL('../content/th143.dat',import.meta.url))));
const data=textDescriptors(archive,uiConstants);
console.log({ms:performance.now()-before,entries:archive.entries.size,descriptors:data.descriptors.length,music:data.music.map(t=>t.file)});
