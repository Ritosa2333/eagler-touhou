import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {relative} from 'node:path';
import {inspectInputs, root, slash, targets} from '../../tools/ports/inputs.mjs';

test('both th11 link steps declare the touch fonts and notices used for release selection', () => {
  const builds = targets({game:'th11',variant:'both'});
  assert.deepEqual(builds.map(build => build.variant), ['normal','multiplayer']);
  for (const build of builds) {
    const embedded = inspectInputs(build).inputFiles.map(path => slash(relative(root,path)))
      .filter(path => path.startsWith('native/assets/')).sort();
    assert.ok(embedded.some(path => path.endsWith('.ttf')));
    assert.ok(embedded.some(path => path.endsWith('.txt')));
    assert.deepEqual([...(build.recipe.workspaceInputs ?? [])].sort(), embedded, build.variant);
  }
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
