import {build} from '../../../launcher/node_modules/esbuild/lib/main.js';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const port=resolve(import.meta.dirname,'..');
await build({entryPoints:[resolve(port,'tools/ogg-stream-worker.entry.mjs')],outfile:resolve(port,'web/vendor/ogg-stream-worker.mjs'),bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
const packages=['@wasm-audio-decoders/ogg-vorbis','@wasm-audio-decoders/common','codec-parser','simple-yenc'];
let notices='OGG Vorbis decoder and dependencies\nhttps://github.com/eshaz/wasm-audio-decoders\n\n';
for(const name of packages){
 for(const file of ['LICENSE','LICENSE.md','LICENSE.txt'])try{const text=await readFile(resolve(port,'node_modules',name,file),'utf8');notices+=`\n--- ${name} ---\n${text}\n`;break;}catch{}
}
await writeFile(resolve(port,'web/vendor/OGG-LICENSES.txt'),notices);
console.log('Built bounded OGG streaming worker');
