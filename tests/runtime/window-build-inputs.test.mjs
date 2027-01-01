import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative} from 'node:path';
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

test('game builds track window input and the overlay headers used by each entry',t=>{
  const cwd=new URL('../../',import.meta.url);
  const output=mkdtempSync(join(tmpdir(),'th09-presentation-'));
  t.after(()=>rmSync(output,{recursive:true,force:true}));
  const env={...process.env,TH09_OUTPUT:output};
  const hash=path=>createHash('sha256').update(readFileSync(new URL(path,cwd))).digest('hex');
  for(const [script,overlay,...args] of [
    ['ports/th08/portable/build.mjs',false],
    ['ports/th08-mp/portable/build.mjs',false],
    ['tests/th09/web/build-presentation.mjs',false],
    ['ports/th09/web/scripts/build-sdl.mjs',true],
    ['ports/th10/portable/build.mjs',false],
    ['ports/th11/portable/build.mjs',true],
    ['ports/th10-mp/portable/build.mjs',false],
    ['ports/th10-mp/portable/build.mjs',true,'--multiplayer'],
  ]){
    const {inputs}=JSON.parse(execFileSync(process.execPath,[script,...args,'--print-inputs'],
      {cwd,env,encoding:'utf8',maxBuffer:4*1024*1024}));
    const command=[script,...args].join(' ');
    if (script.startsWith('ports/th08')) {
      for (const name of ['presentation/Extrapolation.hpp','presentation/SdlGameViewport.hpp','replay/Workspace.hpp','text/Cp932Table.hpp']) {
        const header='common/include/eagler/'+name;
        assert.equal(inputs['../../'+header]?.sha256,hash(header),command+' '+name);
      }
      assert.ok(!Object.keys(inputs).some(name=>name.includes('/eagler/netplay/')),command);
    }
    const windowInput='common/include/eagler/input/SdlWindowInput.hpp';
    assert.equal(inputs['../../'+windowInput]?.sha256,hash(windowInput),command+' '+windowInput);
    for(const header of ['ImGuiHost.hpp','SdlWindowContext.hpp']){
      const path='common/src/overlay/'+header;
      const entry=inputs['../../'+path];
      if(overlay) assert.equal(entry?.sha256,hash(path),command+' '+header);
      else assert.equal(entry,undefined,command+' '+header);
    }
  }
});
