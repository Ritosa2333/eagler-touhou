import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SITE_FILES,REQUIRED_ONLINE_FILES} from '../../tools/package-online-site.mjs';
import {minchoRasterFiles} from '../../tools/build-mincho-raster.mjs';
const site=fileURLToPath(new URL('../../site/',import.meta.url));
test('website contains every literal relative JavaScript import used by the latest game',()=>{
 const sourceFiles=[...SITE_FILES,...REQUIRED_ONLINE_FILES];
 const files=new Set([...sourceFiles,...minchoRasterFiles,'runtime/keyboard-input-bridge.mjs','runtime/local-replay.mjs']),missing=[];
 for(const name of sourceFiles){
  if(!name.endsWith('.mjs'))continue;
  const text=fs.readFileSync(path.join(site,name),'utf8');
  for(const m of text.matchAll(/(?:^import[^;\n]*?from\s*|import\s*\()\s*['"]([^'"]+)['"]/gm)){
   if(!m[1].startsWith('.'))continue;
   const reference=name==='runtime/launcher-session.mjs'&&m[1]==='../../../../common/browser/keyboard-input-bridge.mjs'
     ? './keyboard-input-bridge.mjs' : m[1];
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(name),reference));
   if(!files.has(target))missing.push(name+' -> '+target);
  }
 }
 assert.deepEqual(missing,[]);
});
