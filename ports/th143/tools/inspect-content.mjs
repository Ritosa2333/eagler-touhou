import {readFile, stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readRetailArchive, readRetailBgmIndex, parseBgmTracks} from '../../../common/browser/touhou-archive.mjs';

const [datPath,bgmPath]=process.argv.slice(2);
if(!datPath||!bgmPath)throw Error('Usage: node inspect-content.mjs path/to/th143.dat path/to/thbgm.dat');
const data = new Blob([await readFile(resolve(datPath))]);
const entries = await readRetailArchive(data, 'th143');
const bgm = resolve(bgmPath);
const tracks = parseBgmTracks(await readRetailBgmIndex(data, 'th143', entries), (await stat(bgm)).size);
const result = {bgm, tracks, entries: entries.length, version: entries.filter(e => e.name.endsWith('.ver')).map(e => e.name)};
console.log(JSON.stringify(result, null, 2));
