import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PreparedContent,RuntimeAssets} from '../src/managed-data.mjs';
import {prepareLocalization} from '../src/localization/loader.mjs';
import {mountSdlContent} from '../src/sdl-content.mjs';

const [retail,pack,output]=process.argv.slice(2);
if(!retail||!pack||!output)
  throw Error('Usage: node prepare-native-language.mjs th12.dat lang_x.zip native-lang_x.zip');
const {unzipSync,zipSync}=createRequire(new URL('../../../launcher/package.json',import.meta.url))('fflate');
const entries=unzipSync(await readFile(pack));
const manifest=JSON.parse(new TextDecoder().decode(entries['manifest.json']));
const localization=await prepareLocalization({
  language:manifest.language,manifest,readFile:path=>entries[path.slice(1)],
});
if(!localization.overlay)throw Error('Select a translated th12 language pack');

const assets=new RuntimeAssets({
  location:{href:'https://example.invalid/?managedData=1'},
  fetch:async url=>new Response(await readFile(url)),
});
assets.content=await PreparedContent.open(await readFile(retail));
if(!assets.content.retail)throw Error('Supply the Japanese retail th12.dat');
assets.localization=localization;

const prefix='/thcrap/th12/';
const files={};
await mountSdlContent({FS:{
  mkdirTree(){},
  writeFile(path,data){
    const name=path.slice('/game/'.length);
    if(name.startsWith('native-')||name.startsWith('overrides/')){
      files[prefix.slice(1)+name]=data;
    }else if(Object.hasOwn(localization.overlay.dialoguePatches,name)){
      files[prefix.slice(1)+'messages/'+name]=data;
    }
  },
}},assets);
const records=Object.entries(files).map(([name,data])=>({
  path:'/'+name,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),
}));
files['manifest.json']=new TextEncoder().encode(JSON.stringify({...manifest,files:records}));
await writeFile(output,zipSync(files,{level:6}));
console.log(manifest.language+' | '+records.length+' files');
