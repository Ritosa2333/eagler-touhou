// Native builds consume the same prepared numerical tables as play.mjs and
// managed-stage-resources.mjs. No executable or game artwork is bundled here.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {originalType33Bytes} from '../../site/runtime/original-bullet-type33.mjs';

const [root,output] = process.argv.slice(2);
if (!root || !output) throw Error('Expected a prepared TH128 assets directory and output file');
const exe = 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4';
const read = name => readFileSync(resolve(root,name));
const catalog = JSON.parse(read('catalog.json'));
const manifestPath = catalog.variants?.ja?.manifest;
if(!/^generations\/[0-9a-f]{32}\/ja\/manifest\.json$/.test(manifestPath))throw Error('Invalid Japanese TH128 manifest path');
const manifest = JSON.parse(read(manifestPath));
if(manifest.schema!=='th128-prepared-assets/1'||manifest.game!=='th128'||manifest.variant!=='ja')
    throw Error('Invalid prepared TH128 assets');
function record(file,schema) {
    const row=JSON.parse(read(manifestPath.replace('manifest.json','animations/'+file+'.json')));
    if(row.sourceExeSha256!==exe||row.schema!==schema)throw Error('Unexpected provenance for '+file);
    return row;
}
function checked(row,size) {
    const text=row.hex;
    if(typeof text!=='string'||text.length!==size*2||!/^[0-9a-f]+$/.test(text))
        throw Error('Invalid original table length');
    const bytes=Buffer.from(text,'hex');
    if(createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw Error('Original table digest differs');
    return bytes;
}
const profiles=new Map();
for(const type of [8,18,20]){
    const bytes=read('runtime/bullet-profile-'+type+'.bin');
    if(bytes.length!==288)throw Error('Unexpected bullet profile size '+type);
    profiles.set(type,bytes);
}
for(const [group,types] of [['native',[4]],['boss',[10]],['spell',[23,29]]]){
    const schema=group==='native'?'th128-original-bullet-profiles/1':'th128-original-'+group+'-bullet-profiles/1';
    const {profiles:rows}=record('bullet-'+group+'-profiles',schema);
    if(rows.length!==types.length)throw Error('Unexpected bullet group '+group);
    for(const type of types)profiles.set(type,checked(rows.find(row=>row.type===type),288));
}
for(const type of [6,13,16,21,24,25,30,32]){
    const row=record(type===32?'bullet-a1-type32-profile':'bullet-type'+type+'-profile','th128-original-typed-bullet-profile/1');
    if(row.type!==type||row.bytes!==288)throw Error('Unexpected bullet type '+type);
    profiles.set(type,checked(row,288));
}
const type9=JSON.parse(readFileSync(new URL('../../site/runtime/bullet-type9-profile.json',import.meta.url)));
if(type9.type!==9||type9.sourceExeSha256!==exe)throw Error('Invalid type 9 profile');
profiles.set(9,checked(type9,288));
profiles.set(33,await originalType33Bytes());
const ice=record('ice-masks','th128-original-ice-masks/1');
if(ice.profiles.length!==5)throw Error('Expected five original ice masks');
const masks=Buffer.concat([21,25,33,49,65].map((rows,i)=>{
    const row=ice.profiles[i],words=i<3?1:2;
    if(row.selector!==i+1||row.rows!==rows||row.words!==words)throw Error('Unexpected ice mask layout');
    return checked(row,rows*words*4);
}));
if(masks.length!==1228)throw Error('Invalid ice masks length');
const chunks=[Buffer.from('TH128TB1')];
for(const [type,data] of profiles)chunks.push(Buffer.of(type),data);
chunks.push(masks);
writeFileSync(output,Buffer.concat(chunks));
