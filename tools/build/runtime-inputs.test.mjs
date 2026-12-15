import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {addCompiledInputs, compiledInputs, embeddedInputs} from './runtime-inputs.mjs';
import {inspectInputs, targets} from '../ports/inputs.mjs';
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
      assert.equal(disabled['../../'+path],undefined,script+' '+header);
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
  const fonts=WEB_TOUCH_FONT_ASSETS.map(asset=>`${WEB_TOUCH_FONT_DIR}/${asset}`).sort();
  const listed=[];
  for(const [name,entry] of Object.entries(builds.games)) for(const [variant,definition] of Object.entries(entry.variants)){
    const recipe={...entry.sourceBuild,...definition.sourceBuild};
    const inputs=(recipe.workspaceInputs??[]).filter(input=>input.startsWith(WEB_TOUCH_FONT_DIR+'/'));
    if(!inputs.length) continue;
    listed.push(name+' '+variant);
    assert.deepEqual([...inputs].sort(),fonts,name+' '+variant);
  }
  assert.deepEqual(listed.sort(),['th11 multiplayer','th11 normal']);
});

test('compiled inputs follow the Web configuration and keep undecided branches',()=>{
  const repository=mkdtempSync(resolve(tmpdir(),'eagler-inputs-'));
  try {
    const write=(name,text)=>{const file=resolve(repository,name);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,text);return file;};
    const a=write('common/a.hpp','#include "b.hpp"\n#ifdef __EMSCRIPTEN__\n#include <eagler/web.hpp>\n#else\n#include "native.hpp"\n#endif\n');
    write('common/b.hpp','#ifndef TOKEN\n#include "token.hpp"\n#endif\n#if defined(FEATURE) && !defined(__EMSCRIPTEN__)\n#include "never.hpp"\n#elif defined(FEATURE) && defined(__EMSCRIPTEN__)\n#include <eagler/web.hpp>\n#endif\n');
    for(const name of ['common/token.hpp','common/native.hpp','common/never.hpp','include/eagler/web.hpp','common/optional.hpp'])write(name,'');
    const unit=write('game/unit.cpp','#include "../common/a.hpp"\n#if UNKNOWN_BUILD\n#include "../common/optional.hpp"\n#endif\n');
    const flags=['-I'+resolve(repository,'include'),'-DFEATURE=1'];
    const web=['common/a.hpp','common/b.hpp','common/token.hpp','include/eagler/web.hpp'],withOptional=[...web.slice(0,2),'common/optional.hpp',...web.slice(2)];
    const names=defines=>compiledInputs([unit],[...flags,...defines],repository).map(file=>relative(repository,file)).sort();
    assert.deepEqual(names(['-DUNKNOWN_BUILD=0']),web);
    assert.deepEqual(names(['-DUNKNOWN_BUILD=1']),withOptional);
    // A macro the flags leave open keeps its branch; the other branches stay decided.
    assert.deepEqual(names([]),withOptional);
    const inventory=[a];
    assert.equal(addCompiledInputs(inventory,[unit],[...flags,'-DUNKNOWN_BUILD=0'],repository),inventory);
    assert.deepEqual(inventory.map(file=>relative(repository,file)),web);
    assert.deepEqual(addCompiledInputs(inventory,[unit],[...flags,'-DUNKNOWN_BUILD=0'],repository),inventory);
    // A file the build already follows per unit is left to it.
    const shared=[a];
    addCompiledInputs(shared,[unit],[...flags,'-DUNKNOWN_BUILD=0'],repository,[resolve(repository,'common/b.hpp')]);
    assert.deepEqual(shared.map(file=>relative(repository,file)),web.filter(name=>name!=='common/b.hpp'));
  } finally {rmSync(repository,{recursive:true,force:true});}
});

test('compiled inputs follow macro-spelled, forced and revoked includes',()=>{
  const repository=mkdtempSync(resolve(tmpdir(),'eagler-inputs-')),outside=mkdtempSync(resolve(tmpdir(),'eagler-inputs-outside-'));
  try {
    const write=(base,name,text)=>{const file=resolve(base,name);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,text);return file;};
    write(repository,'common/config.hpp','#define HEADER_DEFINED 1\n#define UNIT_HEADER "unit-side.hpp"\n#define OPTION_HEADER "option.hpp"\n#include OPTION_HEADER\n');
    write(repository,'common/other.hpp','#define ANGLE_HEADER <eagler/guarded.hpp>\n');
    write(repository,'common/revoke.hpp','#undef FEATURE\n#ifndef FEATURE\n#include "after-revoke.hpp"\n#endif\n');
    for(const name of ['game/unit-side.hpp','include/eagler/guarded.hpp','include/eagler/from-build.hpp','common/option.hpp','common/never.hpp','common/windows-only.hpp','common/after-revoke.hpp','common/chain.hpp','common/native.hpp','include/eagler/Lower.hpp'])write(repository,name,'');
    const forced=write(repository,'game/forced.hpp','#include "../common/forced-body.hpp"\n');
    write(repository,'common/forced-body.hpp','');
    write(outside,'outside.hpp','');
    const unit=write(repository,'game/second.cpp',[
      '#include "../common/config.hpp"',
      '#include "../common/other.hpp"',
      '#include UNIT_HEADER',
      '#include ANGLE_HEADER',
      '#include BUILD_HEADER',
      '#ifdef _WIN32',
      '#include "../common/windows-only.hpp"',
      '#endif',
      '#ifndef HEADER_DEFINED',
      '#include "../common/never.hpp"',
      '#endif',
      '#include "../common/revoke.hpp"',
      '#if MYSTERY',
      '#include "../common/never.hpp"',
      '#elif !defined(__EMSCRIPTEN__)',
      '#include "../common/native.hpp"',
      '#else',
      '#include "../common/chain.hpp"',
      '#endif',
      '#include <eagler/lower.hpp>',
      '#include <outside.hpp>'].join('\r\n')+'\r\n');
    const flags=['-I'+resolve(repository,'include'),'-I'+outside,'-DFEATURE=1','-include',forced,'-DBUILD_HEADER=<eagler/from-build.hpp>'];
    // A header's own #define and a compiler builtin decide nothing, so their branches
    // stay; an #undef of a build macro withdraws its decision everywhere.
    assert.deepEqual(compiledInputs([unit],flags,repository+sep).map(file=>relative(repository,file)).sort(),[
      'common/after-revoke.hpp','common/chain.hpp','common/config.hpp','common/forced-body.hpp','common/never.hpp',
      'common/option.hpp','common/other.hpp','common/revoke.hpp','common/windows-only.hpp','game/forced.hpp','game/unit-side.hpp',
      'include/eagler/Lower.hpp','include/eagler/from-build.hpp','include/eagler/guarded.hpp']);
  } finally {rmSync(repository,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true});}
});

test('game builds list every common header their Web configuration compiles',()=>{
  const repository=fileURLToPath(new URL('../../',import.meta.url)),common=resolve(repository,'common');
  // th20 is delivered as a source boundary, so its imported build script keeps this gap.
  const boundaryGaps={'th20/normal':['common/third_party/imgui/imgui_user.inl']};
  let inspected=0,compiledHeaders=0;
  for(const target of targets()){
    if(target.recipe.kind==='cmake'||!existsSync(resolve(repository,target.directory)))continue;
    const inputs=inspectInputs(target),listed=new Set(inputs.inputFiles),owner=resolve(repository,target.directory);
    assert.deepEqual(inputs.inputFiles.filter(file=>!existsSync(file)).map(file=>relative(repository,file)),[],
      target.game+'/'+target.variant+' lists an input that is not in the checkout');
    // A build spells an include directory relative to its own workspace.
    const flags=inputs.compilerFlags.map(flag=>flag.startsWith('-I')&&!isAbsolute(flag.slice(2))?'-I'+resolve(owner,flag.slice(2)):flag);
    const compiled=compiledInputs(inputs.translationUnits.map(unit=>resolve(owner,unit)),flags,repository)
      .filter(file=>file.startsWith(common+sep));
    assert.deepEqual(compiled.filter(file=>!listed.has(file)).map(file=>relative(repository,file)),boundaryGaps[target.game+'/'+target.variant]??[],
      target.game+'/'+target.variant+' leaves compiled common headers out of its build identity');
    inspected++;
    compiledHeaders+=compiled.length;
  }
  assert.ok(inspected>0,'no source-built game is checked out');
  assert.ok(compiledHeaders>0,'no compiled common header was followed');
});
