import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {targets,inspectInputs,root} from '../ports/inputs.mjs';

for(const game of ['th01','th02','th03','th04','th05'])test(`${game} source inspection needs no private resources or native compiler`,
  {skip:!existsSync(resolve(root,`ports/${game}/source-import.json`))},()=>{
  const target=targets({game,variant:'normal'})[0],report=inspectInputs(target);
  const owner=resolve(root,target.directory),baseline=JSON.parse(readFileSync(resolve(owner,'source-import.json'),'utf8'));
  assert.equal(report.schema,'eagler-touhou/runtime-inputs/1');
  if (game==='th05') {
    for (const unit of ['Game/ED/Ending.cpp','portable/Pointer.cpp','portable/UI.cpp'])
      assert.ok(report.translationUnits.includes(unit),unit);
    assert.ok(!report.translationUnits.includes('gameLib/Input/KeyInputDI.cpp'));
    assert.ok(report.inputFiles.includes(resolve(root,'common/include/eagler/input/BrowserGamepad.hpp')));
    return;
  }
  for(const name of ['web/managed-shell.mjs','web/managed-input.mjs','web/managed-storage.mjs','scripts/build-eagler.mjs','source-import.json'])
    assert.ok(report.inputFiles.includes(resolve(owner,name)),`source identity covers ${name}`);
  for (const file of ['common/browser/directory-keyboard.mjs','common/families/pc98/user-files.mjs','common/families/pc98/build-user-files.mjs'])
    assert.ok(report.inputFiles.includes(resolve(root,file)), `source identity covers ${file}`);
  assert.equal(report.inputFiles.includes(resolve(root,'tools/build/pc98-web-cores.mjs')),
    game==='th02'||game==='th03');
  if (game==='th02') {
    assert.ok(report.inputFiles.includes(resolve(owner,'web/th02-replay.mjs')));
    assert.ok(report.inputFiles.includes(resolve(owner,'native-solo/bootstrap.ps1')));
    assert.ok(report.compilerFlags.includes('native-core=external-precompiled'));
    assert.ok(report.inputFiles.includes(resolve(root,'common/families/pc98/rollback-core.wasm')));
    return;
  }
  if (game==='th03') {
    assert.deepEqual(report.translationUnits,['../../tools/ports/th03-native-probe/visual.cpp','src/Classic.cpp']);
    for (const name of ['src/Controls.hpp','src/Classic.hpp','../../tools/ports/th03-native-probe/build-visual.ps1'])
      assert.ok(report.inputFiles.includes(resolve(owner,name)),name);
    assert.ok(report.compilerFlags.includes('native-core=external-precompiled'));
    return;
  }
  assert.deepEqual(report.translationUnits,[]);
  assert.ok(report.compilerFlags.includes('native-core=checked-in-precompiled'));
  assert.ok(report.inputFiles.includes(resolve(root,'common/families/pc98/rollback-core.wasm')));
  for (const resource of baseline.resources) {
    const file=resolve(owner,'web',resource);
    if (resource.endsWith('.wasm')) assert.ok(existsSync(file),resource);
    assert.equal(report.inputFiles.includes(file),existsSync(file),resource);
  }
  for (const tool of ['pc98-disks.mjs','pc98-pmd.mjs'])
    assert.equal(report.inputFiles.includes(resolve(root,'tools/build',tool)),game!=='th01',tool);
});
