import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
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
