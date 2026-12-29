import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SITE_FILES,REQUIRED_ONLINE_FILES} from '../../../../ports/th128/tools/package-online-site.mjs';
const site=fileURLToPath(new URL('../../../../ports/th128/site/',import.meta.url));
test('website contains every literal relative JavaScript import used by the latest game',()=>{
 const files=new Set([...SITE_FILES,...REQUIRED_ONLINE_FILES]),missing=[];
 for(const name of files){
  if(!name.endsWith('.mjs'))continue;
  const file=name==='runtime/thprac-ui-core.mjs'&&process.env.TH128_PRACTICE_UI_OUTPUT
   ?path.join(process.env.TH128_PRACTICE_UI_OUTPUT,path.basename(name)):path.join(site,name);
  const text=fs.readFileSync(file,'utf8');
  for(const m of text.matchAll(/(?:^import[^;\n]*?from\s*|import\s*\()\s*['"]([^'"]+)['"]/gm)){
   if(!m[1].startsWith('.'))continue;
   const target=path.posix.normalize(path.posix.join(path.posix.dirname(name),m[1]));
   if(!files.has(target))missing.push(name+' -> '+target);
  }
 }
 assert.deepEqual(missing,[]);
});
