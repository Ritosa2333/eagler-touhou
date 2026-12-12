import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {splitPreloadPackage} from '../compat/preload-original-files.mjs';
import {canonicalPackagePayload} from '../package/package-descriptor.mjs';
import {assertOriginalResourceUpdate} from '../lib/original-resource-update.mjs';
import {PRODUCT_CONTENT} from '../lib/content-definition.mjs';

const [base, inputs, output] = process.argv.slice(2).map(path=>resolve(path));
const read = async path=>JSON.parse(await readFile(path,'utf8'));
const save = async(path,value)=>{await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(value,null,2)+'\n');};
const manifest = await read(resolve(base,'site-manifest.json'));
const release = await read(resolve(base,'release-manifest.json'));
const inventory = await read(resolve(base,'resource-inventory.json'));
const proof = {schema:'eagler-touhou/original-resource-migration/1',baseReleaseId:release.releaseId,games:{}};
const games = {};
for (const game of ['th06','th07']) {
  const previous = manifest.games[game], before = await read(resolve(base,previous.package.descriptor));
  const primary = before.runtimeRequirement.dataFile, raw = await readFile(resolve(inputs,game+'.data'));
  const hash = createHash('sha256').update(raw).digest('hex');
  if (raw.length!==before.files[primary].bytes || hash!==before.files[primary].sha256) throw Error('Legacy source changed: '+game);
  const result = await splitPreloadPackage({game,descriptor:before},{read:async id=>{
    if(id!==primary) throw Error('Unexpected legacy override');return new Blob([raw]);
  }});
  const {descriptor,payloads} = result;
  for (const entry of Object.values(descriptor.files)) {
    const local = release.files.find(file=>file.path===entry.source);
    if (local?.bytes===entry.bytes && local.sha256===entry.sha256) inventory['/'+entry.source]={bytes:entry.bytes,sha256:entry.sha256};
  }
  proof.games[game] = {input:before.files[primary],files:{}};
  for (const [id,blob] of payloads) {
    const entry = descriptor.files[id];entry.revision=entry.sha256.slice(0,16);
    const path=resolve(output,'payloads',entry.source);await mkdir(dirname(path),{recursive:true});await writeFile(path,new Uint8Array(await blob.arrayBuffer()));
    inventory['/'+entry.source]={bytes:entry.bytes,sha256:entry.sha256};
    proof.games[game].files[id]=entry;
  }
  descriptor.revision=createHash('sha256').update(canonicalPackagePayload(descriptor)).digest('hex').slice(0,16);
  const data=descriptor.files[primary];
  const next={...previous,gameData:{path:data.target.slice(1),bytes:data.bytes,sha256:data.sha256,version:'sha256-'+data.sha256,layout:PRODUCT_CONTENT[game].dataLayout},
    package:{revision:descriptor.revision,descriptor:`${game}-${descriptor.revision}.package.json`}};
  assertOriginalResourceUpdate({game,previous,next,before,descriptor,runtime:{dataLayout:PRODUCT_CONTENT[game].dataLayout},inventory});
  games[game]=next;
  await save(resolve(output,'metadata',next.package.descriptor),descriptor);
}
await save(resolve(output,'metadata/site-manifest.json'),{...manifest,shared:{...manifest.shared,resourceMode:'hosted',vanillaFont:'shared/msgothic.ttc',unicodeFont:'shared/unifont.otf'},games});
await save(resolve(output,'metadata/resource-inventory.json'),inventory);
await save(resolve(output,'metadata/original-files.json'),proof);
await writeFile(resolve(output,'metadata/base-release-id'),release.releaseId+'\n');
console.log(JSON.stringify({games:Object.keys(games),baseReleaseId:release.releaseId,files:Object.values(proof.games).reduce((sum,game)=>sum+Object.keys(game.files).length,0)}));
