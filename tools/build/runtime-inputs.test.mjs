import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {addSharedHeaders, embeddedInputs} from './runtime-inputs.mjs';
import {WEB_TOUCH_FONT_ASSETS, WEB_TOUCH_FONT_DIR} from '../../common/tools/web-touch.mjs';

test('the journal cache follows its private Web implementation independently of the peer bridge',()=>{
  const root=fileURLToPath(new URL('../../common/',import.meta.url));
  const journal='core/netplay/RollbackJournal.cpp', peer='platform/web/netplay/BrowserPeerTransport.cpp';
  const copy=resolve(root,'platform/web/netplay/JournalCopy.inc');
  const regular=embeddedInputs([journal,peer],root);
  assert.ok(regular.files.includes(copy));
  assert.ok(regular.files.includes(resolve(root,'platform/JournalMemory.hpp')));
  const changed=embeddedInputs([journal,peer],root,path=>path===copy?'changed':readFileSync(path));
  assert.notEqual(changed.key(journal),regular.key(journal));
  assert.equal(changed.key(peer),regular.key(peer));
});

test('large input inventories finish writing to a pipe before the builder exits',()=>{
  const helper=new URL('./runtime-inputs.mjs',import.meta.url).href;
  const flags=Array.from({length:20000},(_,n)=>'-DPIPE_INVENTORY_'+n+'='+('x'.repeat(64)));
  const output=execFileSync(process.execPath,['--input-type=module','-e',`
    import {printRuntimeInputs} from ${JSON.stringify(helper)};
    const flags=Array.from({length:20000},(_,n)=>'-DPIPE_INVENTORY_'+n+'='+('x'.repeat(64)));
    await printRuntimeInputs({workspace:process.cwd(),root:process.cwd(),sources:[],headers:[],flags});
    throw Error('Input inspection continued into the compiler');
  `,'--','--print-inputs'],{encoding:'utf8',maxBuffer:8*1024*1024});
  assert.ok(Buffer.byteLength(output)>1024*1024);
  const report=JSON.parse(output);assert.equal(report.schema,'eagler-touhou/runtime-inputs/1');
  assert.deepEqual(report.compilerFlags,flags);
});

test('game builds track window input with or without the optional room HUD',()=>{
  const cwd=new URL('../../',import.meta.url);
  for(const [script,enable] of [
    ['ports/th08/portable/build.mjs'],
    ['ports/th09/web/scripts/build-sdl.mjs','--release'],
    ['ports/th10/portable/build.mjs'],
    ['ports/th11/portable/build.mjs'],
    ['ports/th10-mp/portable/build.mjs','--multiplayer'],
  ]){
    const inputs=(...flags)=>JSON.parse(execFileSync(process.execPath,[script,...flags,'--print-inputs'],
      {cwd,encoding:'utf8',maxBuffer:4*1024*1024})).inputs;
    const disabled=inputs(), enabled=enable ? inputs(enable) : undefined;
    const windowInput='common/include/eagler/input/SdlWindowInput.hpp';
    const expected=createHash('sha256').update(readFileSync(new URL(windowInput,cwd))).digest('hex');
    for(const manifest of [disabled,enabled].filter(Boolean)){
      assert.equal(manifest['../../'+windowInput]?.sha256,expected,script+' '+windowInput);
    }
    if(!enabled) continue;
    for(const header of ['ImGuiHost.hpp','SdlWindowContext.hpp']){
      const path='common/src/overlay/'+header;
      const digest=createHash('sha256').update(readFileSync(new URL(path,cwd))).digest('hex');
      assert.equal(enabled['../../'+path]?.sha256,digest,script+' '+header);
      assert.equal(disabled['../../'+path]?.sha256,digest,script+' '+header);
    }
  }
});

test('web touch builds track all six JP/SC touch font assets and licenses',()=>{
  const cwd=new URL('../../',import.meta.url);
  assert.equal(WEB_TOUCH_FONT_ASSETS.length,6);
  for(const [script,...flags] of [
    ['ports/th11/portable/build.mjs'],
    ['ports/th11-mp/portable/build.mjs','--multiplayer'],
  ]){
    const manifest=JSON.parse(execFileSync(process.execPath,[script,...flags,'--print-inputs'],
      {cwd,encoding:'utf8',maxBuffer:4*1024*1024})).inputs;
    for(const asset of WEB_TOUCH_FONT_ASSETS){
      const rel=`${WEB_TOUCH_FONT_DIR}/${asset}`;
      const digest=createHash('sha256').update(readFileSync(new URL(rel,cwd))).digest('hex');
      assert.equal(manifest['../../'+rel]?.sha256,digest,script+' '+rel);
    }
  }
});

test('the launcher declares the shared touch fonts as workspace inputs of every runtime that builds them from source',()=>{
  const builds=JSON.parse(readFileSync(new URL('../../launcher/config/runtime-builds.json',import.meta.url)));
  const listed=[];
  for(const [name,entry] of Object.entries(builds.games)) for(const [variant,definition] of Object.entries(entry.variants)){
    const recipe={...entry.sourceBuild,...definition.sourceBuild};
    const inputs=(recipe.workspaceInputs??[]).filter(input=>input===WEB_TOUCH_FONT_DIR);
    if(!inputs.length) continue;
    listed.push(name+' '+variant);
    assert.deepEqual(inputs,[WEB_TOUCH_FONT_DIR],name+' '+variant);
  }
  assert.deepEqual(listed.sort(),['th11 multiplayer','th11 normal']);
});

test('declared shared inventory covers private platform and public headers',()=>{
  const common=fileURLToPath(new URL('../../common/',import.meta.url));
  const files=addSharedHeaders([],common);
  for (const name of ['platform/JournalMemory.hpp','include/eagler/input/SdlWindowInput.hpp','src/overlay/SdlWindowContext.hpp'])
    assert.ok(files.includes(resolve(common,name)),name);
});
