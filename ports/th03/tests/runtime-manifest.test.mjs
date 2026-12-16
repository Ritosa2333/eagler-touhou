import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {writeRuntimeGeneration} from '../../../launcher/lib/runtime-generations.mjs';
import {runtimeFileNames} from '../../../launcher/lib/runtime-release.mjs';
import {stripReplayPatchPauseLetters} from '../web/native-text-assets.mjs';

const script=fileURLToPath(new URL('../scripts/build-eagler.mjs',import.meta.url));
const font=fileURLToPath(new URL('../../../common/fonts/msgothic.ttc',import.meta.url));
const fontLicense=fileURLToPath(new URL('../../../common/fonts/Umefont.LICENSE.html',import.meta.url));
const run=(...args)=>promisify(execFile)(process.execPath,[script,...args],{
 env:{...process.env,TH03_NATIVE_AKYU:''},
});
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

test('TH03 keeps Replay Patch title lettering but removes the pause font from DATA',()=>{
 const archive=Buffer.alloc(157532,0xa5);
 archive.write('T3PFNT1\0',89014);
 archive.write('T3PGJ1\0',92182);
 const clean=stripReplayPatchPauseLetters(archive);
 assert.deepEqual(Buffer.from(clean.subarray(89014,92182)),archive.subarray(89014,92182));
 assert(clean.subarray(92182+32,93462).every(byte=>byte===0));
 assert.deepEqual(Buffer.from(clean.subarray(93462)),archive.subarray(93462));
 assert(archive.subarray(92182+32,93462).every(byte=>byte===0xa5));
 assert.deepEqual(clean,stripReplayPatchPauseLetters(clean));
});

test('TH03 Runtime rebundles all executable dependencies without changing installed DATA',async()=>{
 const root=await mkdtemp(join(tmpdir(),'th03-runtime-manifest-'));
 try{
  for(const dir of ['core','retail','ui'])await mkdir(join(root,dir));
  const core=join(root,'core','classic.js');
  await writeFile(core,'/* previous runtime */');
  await writeFile(join(root,'core','classic.wasm'),Buffer.from([0,97,115,109,1,0,0,0]));
  await writeFile(join(root,'retail','TOUHOU.DAT'),'fixture');
  await writeFile(join(root,'retail','FONT.ROM'),'retired machine font');
  await writeFile(join(root,'ui','T3UFN001.BIN'),'obsolete');
  const output=join(root,'output'),build=join(output,'build-eagler');
  const args=['--native-build='+join(root,'core'),'--native-content='+join(root,'retail'),
   '--native-ui='+join(root,'ui'),'--output-root='+output,'--native-font='+font,'--native-font-license='+fontLicense];
  const freeze=async()=>{
   const manifest=await json(join(build,'manifest.json'));
   const {files}=await json(join(build,'runtime-files.json'));
   const {['manifest.json']:manifestIdentity,...runtime}=files;
   const manifestBytes=await readFile(join(build,'manifest.json'));
   assert.deepEqual(manifestIdentity,{bytes:manifestBytes.length,sha256:sha256(manifestBytes)});
   assert.deepEqual(manifest.files,runtime);
   return writeRuntimeGeneration({site:join(root,'site'),root:'runtime/th03/',source:build,
    entry:'th03.html',names:runtimeFileNames('th03',files),expected:files});
  };
  await run(...args);
  const previous=await freeze();
  const dataPath=join(output,'content','th03.data');
  const installed=await readFile(dataPath);
  assert(!installed.includes(Buffer.from('T3UFN001.BIN')));
  assert(!installed.includes(Buffer.from('FONT.ROM')));
  assert.deepEqual(await readFile(join(build,'fonts/game.otf')),await readFile(font));
  const cp932=await readFile(join(build,'fonts/cp932.bin'));
  assert.equal(cp932.length,65536*2);
  assert.equal(String.fromCharCode(cp932.readUInt16LE(0x82a0*2)),'あ');
  await writeFile(join(build,'old-runtime.mjs'),'/* obsolete */');
  await writeFile(core,'/* updated runtime */');
  await run(...args);
  const updated=await freeze();
  assert.notEqual(updated.generation,previous.generation);
  assert.deepEqual(await readFile(dataPath),installed);
  await assert.rejects(readFile(join(build,'old-runtime.mjs')),{code:'ENOENT'});
  const {inputs}=JSON.parse((await run('--print-inputs')).stdout);
  const names=updated.files.map(({path})=>path);
  for(const name of ['native-room-selection.mjs','native-frame-clock.mjs','native-room-start.mjs','native-confirmed-audio.mjs',
   'story-languages.mjs','bgm/akyu/manifest.json','pc98-local-spectator.mjs']){
   assert(names.includes(name),name);
   assert(Object.keys(inputs).some(path=>path.endsWith('/'+name)),name);
  }
  assert(inputs['../../tools/ports/th03-native-probe/apply_native_options.py']);
  assert(inputs['../../tools/ports/th03-native-probe/match-ui-text.hpp']);
  assert(inputs['../../tools/ports/th03-native-probe/runtime-font.hpp']);
  assert(names.includes('fonts/cp932.bin'));
  assert(names.includes('native-text-assets.mjs'));
  assert(!names.includes('th03.data'));

  const album=join(root,'album');
  await mkdir(album);
  const {tracks}=await json(join(build,'bgm/akyu/manifest.json'));
  const first=Object.values(tracks)[0].url.split('/').at(-1);
  await writeFile(join(album,first),'wrong audio');
  await assert.rejects(run(...args,'--native-akyu='+album),/TH03 Akyu track identity mismatch/);
  assert.equal((await freeze()).generation,updated.generation);
 }finally{await rm(root,{recursive:true,force:true});}
});
