import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {embeddedInputs} from './runtime-inputs.mjs';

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

test('Web input selection follows the private gamepad include without hashing a desktop branch', t => {
  const common = resolve(import.meta.dirname, '../../common');
  const root = mkdtempSync(resolve(tmpdir(), 'runtime-includes-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const source = resolve(root, 'game.cpp');
  writeFileSync(source, [
    '#include <eagler/input/BrowserGamepad.hpp>',
    '#ifndef __EMSCRIPTEN__',
    '#include <eagler/input/LauncherGamepad.hpp>',
    '#endif',
  ].join('\n'));
  const inputs = embeddedInputs([source], root, readFileSync, resolve(common, 'include'),
    ['eagler/input/BrowserGamepad.hpp']);
  assert.deepEqual(inputs.files, [
    resolve(common, 'browser/browser-gamepad-input.hpp'),
    resolve(common, 'include/eagler/input/BrowserGamepad.hpp'),
  ]);
});

test('a shared protocol change only affects its actual include chain', () => {
  const root = resolve(import.meta.dirname, '../../common');
  const protocol = 'core/netplay/NetplayCore.cpp';
  const journal = 'core/netplay/RollbackJournal.cpp';
  const header = resolve(root, 'include/eagler/input/FrameInput.hpp');
  const inputs = read => embeddedInputs([protocol, journal], root, read, resolve(root, 'include'));
  const original = inputs(readFileSync);
  const changed = inputs(path => path === header ? 'changed' : readFileSync(path));
  assert.ok(original.files.includes(header));
  assert.notEqual(original.key(protocol), changed.key(protocol));
  assert.equal(original.key(journal), changed.key(journal));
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

test('game builds track window input with or without the optional room HUD',t=>{
  const output=mkdtempSync(resolve(tmpdir(),'th09-inputs-'));
  t.after(()=>rmSync(output,{recursive:true,force:true}));
  const cwd=new URL('../../',import.meta.url);
  for(const [script,enable,withoutHud=script] of [
    ['ports/th08/portable/build.mjs'],
    // Both CLI modes build the production host. Only the presentation test
    // entry supplies a diagnostic application without the room overlay.
    ['ports/th09/web/scripts/build-sdl.mjs','--release','tests/th09/web/build-presentation.mjs'],
    ['ports/th10/portable/build.mjs'],
    ['ports/th11/portable/build.mjs'],
    ['ports/th10-mp/portable/build.mjs','--multiplayer'],
  ]){
    const inputs=(entry,...flags)=>JSON.parse(execFileSync(process.execPath,[entry,...flags,'--print-inputs'],
      {cwd,env:{...process.env,TH09_OUTPUT:output},encoding:'utf8',maxBuffer:4*1024*1024})).inputs;
    const disabled=inputs(withoutHud), enabled=enable ? inputs(script,enable) : undefined;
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
