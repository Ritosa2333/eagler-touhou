import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {nodeChecks} from './required-tests.mjs';
import {selectedPortGames} from './port-selection.mjs';
import {STATUS_SCHEMA,checkStates,retainedVerification,validateStatusReport} from './status.mjs';
import {builds,targets,dependencyRevision,sourceIdentity,inspectInputs} from './inputs.mjs';
import {existsSync,mkdirSync,mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {runtimeTestTargets, runtimeTargetKey} from './runtime-targets.mjs';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedCheckInvocation} from './check.mjs';
import {missingTests} from '../../launcher/scripts/test-selected.mjs';

const repoRoot=fileURLToPath(new URL('../../',import.meta.url));

test('required Node checks reject empty files, missing cases and skipped selections', t => {
  const dir = mkdtempSync(resolve(tmpdir(), 'selected tests '));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const active = 'active.mjs', empty = 'empty.mjs', skipped = 'skipped.mjs', broken = 'broken.mjs';
  writeFileSync(resolve(dir, active), `import {test} from 'node:test';
    test('touch [1]', () => {});
    test('touch [2]', () => {});
    test.skip('touch [3]', () => {});`);
  writeFileSync(resolve(dir, broken), "import {test} from 'node:test'; test('broken', () => { throw new Error(); });");
  writeFileSync(resolve(dir, empty), '');
  writeFileSync(resolve(dir, skipped), "import {test} from 'node:test'; test.todo('later');");
  function check(files, names, expected) {
    const {executable, args} = nodeChecks(files, names);
    const run = spawnSync(executable, args, {cwd:dir, env:{}, encoding:'utf8', windowsHide:true});
    assert.equal(run.status, expected, run.stdout + run.stderr);
  }
  check([active], ['touch [1]', 'touch [2]'], 0);
  check([active], ['touch [4]', 'touch [2]'], 1);
  check([active], ['touch [3]', 'touch [2]'], 1);
  check([active], ['touch ['], 1);
  check([active], [], 0);
  for (const second of [empty, skipped, broken]) check([active, second], [], 1);

  const nested = 'nested.test.mjs';
  writeFileSync(resolve(dir, nested), `import {test, describe} from 'node:test';
    describe('room', () => {
      test('join', () => {});
      test('return', t => t.skip(''));
      test('replay', t => t.todo(''));
    });`);
  check([nested], ['room join'], 0);
  check([nested], ['join', 'return'], 1);
  check([nested], ['join', 'replay'], 1);

  mkdirSync(resolve(dir, 'suite/subdir'), {recursive:true});
  check([active, 'suite'], [], 1);
  const subtest = resolve(dir, 'suite/subdir/handoff-test.cjs');
  writeFileSync(subtest, `require('node:test')('room', async t => {
    await t.test('return', t => t.skip('missing fixture'));
  });`);
  check([active, 'suite'], [], 1);
  writeFileSync(subtest, `require('node:test')('room', async t => {
    await t.test('join', () => {});
    await t.test('return', t => t.skip('missing fixture'));
  });`);
  check(['suite'], [], 0);
  check(['suite'], ['room'], 1);
  check(['suite', subtest], [], 1);
});

test('each selected Vitest file needs a passing case from this run', () => {
  const files = ['tests/a.mjs', 'tests/b.mjs'].map(file => resolve(repoRoot, file));
  const result = (name, status) => ({name: resolve(repoRoot, name), assertionResults: [{status}]});
  const first = result(files[0], 'passed');
  assert.deepEqual(missingTests(files, [first, first]), [files[1]]);
  assert.deepEqual(missingTests(files, [first, result('other/b.mjs', 'passed')]), [files[1]]);
  assert.deepEqual(missingTests(files, [first, result(files[1], 'pending')]), [files[1]]);
  assert.deepEqual(missingTests(files, [result(files[1], 'passed'), first]), []);
});

test('each requested scenario has to run even when a sibling passes', () => {
  const file = resolve(repoRoot, 'tests/room.mjs');
  const results = [{name:file, assertionResults:[
    {fullName:'room install', status:'passed'},
    {fullName:'room reload', status:'pending'},
  ]}];
  assert.deepEqual(missingTests([file], results, ['install', 'reload', 'return']), ['reload', 'return']);
  assert.deepEqual(missingTests([file], results, ['install']), []);
  assert.deepEqual(missingTests([file], results, ['room']), ['room']);
});

test('shared port checks use their declared Vitest project or native Node runner',()=>{
  const gates=JSON.parse(readFileSync(resolve(repoRoot,'tools/ports/shared-checks.json'),'utf8')).gates;
  for(const gate of gates){
    const imports=gate.files.map(file=>readFileSync(resolve(repoRoot,file),'utf8'));
    const vitest=imports.map(source=>/from\s+['"]vitest['"]/.test(source));
    if(vitest.some(Boolean)){
      assert.ok(vitest.every(Boolean),`${gate.id} mixes test runners`);
      assert.equal(gate.runner,'vitest',`${gate.id} must declare its Vitest runner`);
      assert.ok(['repository','unit','workspace'].includes(gate.project),`${gate.id} must declare a test project`);
      const command=sharedCheckInvocation(gate,{bunExecutable:'bun-test'});
      assert.equal(command.executable,'bun-test');
      const [script, project, ...files] = command.args;
      assert.ok(existsSync(resolve(repoRoot,'launcher',script)));
      assert.equal(project, gate.project);
      assert.deepEqual(files.map(file => resolve(repoRoot, 'launcher', file)),
        gate.files.map(file => resolve(repoRoot, file)));
    }else{
      assert.ok(imports.every(source=>/from\s+['"]node:test['"]/.test(source)),`${gate.id} is not a native node:test gate`);
      assert.equal(gate.runner,undefined,`${gate.id} should continue using Node`);
      const command=sharedCheckInvocation(gate);
      assert.equal(command.executable,process.execPath);
      const [script, ...files] = command.args;
      assert.ok(existsSync(script));
      assert.deepEqual(files, gate.files.map(file => resolve(repoRoot, file)));
    }
  }
});

test('every published source recipe is selected for checks',async()=>{
  const all=targets();
  const expected=(await runtimeTestTargets()).filter(({game,variant})=>{
    const entry=builds.games[game];
    return entry.builder!=='prebuilt'||entry.sourceBuild!=null||entry.variants[variant].sourceBuild!=null;
  });
  assert.deepEqual(all.map(runtimeTargetKey).sort(),expected.map(runtimeTargetKey).sort());
});

test('th05 declares source checks for both Runtime variants',()=>{
  for(const [variant,directory] of [['normal','ports/th05'],['multiplayer','ports/th05-mp']]){
    const [target]=targets({game:'th05',variant});
    assert.equal(target.directory,directory);
    assert.equal(target.recipe.kind,'node');
    assert.deepEqual(target.recipe.build,['scripts/build-eagler.mjs']);
  }
});

test('th20 compiler include precedence uses the same module order on every platform',()=>{
  const input=inspectInputs(targets({game:'th20',variant:'normal'})[0]);
  const modules=input.compilerFlags.map(flag=>flag.replaceAll('\\','/'))
    .filter(flag=>/-I.*\/ports\/th20\/src\/[^/]+$/.test(flag));
  assert.ok(modules.some(flag=>flag.endsWith('/game_session')));
  assert.ok(modules.some(flag=>flag.endsWith('/gameplay')));
  assert.deepEqual(modules,[...modules].sort());
});

test('source identity normalizes line endings and preserves non-UTF-8 source bytes',()=>{
  const directory=mkdtempSync(resolve(tmpdir(),'eagler-source-identity-')),file=resolve(directory,'source.mjs');
  try {
    writeFileSync(file,'line\n');const lf=sourceIdentity([file]);
    writeFileSync(file,'line\r\n');assert.equal(sourceIdentity([file]),lf);
    writeFileSync(file,Buffer.from([0xff]));const first=sourceIdentity([file]);
    writeFileSync(file,Buffer.from([0xfe]));assert.notEqual(sourceIdentity([file]),first);
  } finally {
    assert.equal(dirname(directory),resolve(tmpdir()));rmSync(directory,{recursive:true,force:true});
  }
});
import {adaptationMarkdown,preserveManualEvidence,MANUAL_EVIDENCE,notApplicable} from '../docs/new-adaptation.mjs';

test('regenerating source status preserves hand-written runtime acceptance records',()=>{
  const generated=adaptationMarkdown({game:'th20',directory:'ports/th20',variants:['normal']});
  const notes=`${MANUAL_EVIDENCE}\n\nDISPLAY-04: device, build identity, steps and evidence link\n`;
  const updated=preserveManualEvidence(generated,`old generated table\n${notes}`);
  assert.ok(updated.includes('| BUILD-01 |'));
  assert.equal(updated.slice(updated.indexOf(MANUAL_EVIDENCE)),notes);
  assert.equal(preserveManualEvidence(generated,''),generated);
});

test('single-game inspection is explicit and ordinary tests retain full coverage',()=>{
  assert.deepEqual(selectedPortGames(['th06','th07'],{}),['th06','th07']);
  assert.deepEqual(selectedPortGames(['th06','th07'],{EAGLER_PORT_CHECK_GAMES:'["th07"]'}),['th07']);
  for (const value of ['[]','["th99"]','"th06"','null','["th06","th07"]','["th06","th06"]'])
    assert.throws(()=>selectedPortGames(['th06'],{EAGLER_PORT_CHECK_GAMES:value}));
  assert.throws(()=>targets({game:'th99'}));
  assert.throws(()=>targets({game:'th20',variant:'multiplayer'}));
});

test('failed evidence wins, partial checks cannot complete an acceptance item',()=>{
  const state=gates=>checkStates({port:{game:'th08'},variant:'normal',checks:[{id:'RUNTIME-06'}],gates,notApplicableFor:()=>null})['RUNTIME-06'].status;
  const gate={id:'option-adapter',checks:['RUNTIME-06'],status:'passed'};
  assert.equal(state([{...gate,complete:false}]),'待核对');
  assert.equal(state([gate]),'已实现');
  assert.equal(state([gate,{...gate,id:'native-endpoint',status:'failed'}]),'检查失败');
});

test('executed build evidence survives regeneration and expires when its source changes',()=>{
  const gate={id:'compiled-runtime',checks:['BUILD-03'],level:'build',status:'passed',complete:true};
  const previous={sourceDigest:'a'.repeat(64),gates:[gate]};
  assert.deepEqual(retainedVerification(previous,'a'.repeat(64)),[gate]);
  assert.deepEqual(retainedVerification(previous,'b'.repeat(64)),[]);
  const state=checkStates({port:{game:'th08'},variant:'normal',checks:[{id:'BUILD-03'}],gates:[gate],notApplicableFor:()=>null});
  assert.equal(state['BUILD-03'].status,'已验证');
});

test('dependency pins and local edits invalidate evidence while clean checkout state stays portable',()=>{
  const pin='a'.repeat(40),path='ports/th06/vendored/SDL';
  const absent=dependencyRevision(path,pin,null),clean=dependencyRevision(path,pin,{revision:pin,dirty:false});
  assert.deepEqual(absent,clean);
  const digest=dependency=>sourceIdentity([],{dependencies:[dependency]});
  assert.notEqual(digest(clean),digest(dependencyRevision(path,'b'.repeat(40),null)));
  assert.notEqual(digest(clean),digest(dependencyRevision(path,pin,{revision:pin,dirty:true,sha256:'c'.repeat(64)})));
  assert.throws(()=>dependencyRevision(path,pin,{revision:'b'.repeat(40)}),/differs/);
});

test('reports reject invented targets, duplicate gates and nonexistent acceptance items',()=>{
  const target={game:'th08',variant:'normal',sourceDigest:'a'.repeat(64),gates:[
    {id:'native',checks:['INPUT-04'],level:'source-contract',status:'passed'}]};
  const check=targets=>validateStatusReport({schema:STATUS_SCHEMA,targets},{expectedTargets:[target],checkIds:new Set(['INPUT-04'])});
  assert.deepEqual(check([target]),[]);
  for (const checks of [[], undefined]) {
    assert.ok(check([{...target,gates:[{...target.gates[0],checks}]}]).some(issue=>issue.includes('没有适配编号')));
  }
  assert.ok(check([{...target,game:'th99'}]).some(issue=>issue.includes('未登记')));
  assert.ok(check([{...target,gates:[...target.gates,...target.gates]}]).some(issue=>issue.includes('重复')));
  assert.ok(check([{...target,gates:[{...target.gates[0],checks:['INPUT-99']}]}]).some(issue=>issue.includes('未登记适配')));
  assert.ok(check([{...target,sourceDigest:null}]).some(issue=>issue.includes('源码身份')));
});

test('th12 optional focus enhancement does not exempt required restart and always-hitbox behavior',()=>{
  for(const variant of ['normal','multiplayer'])assert.equal(notApplicable({id:'RUNTIME-06'},'th12',variant),null);
});

test('th12 source identity includes the shipped SDL browser boundary in both variants',()=>{
  for(const target of targets({game:'th12',variant:'both'})){
    const input=inspectInputs(target),suffixes=input.inputFiles.map(file=>file.replaceAll('\\','/'));
    for(const suffix of ['/site/game-sdl.mjs','/site/sdl.html','/src/managed-input.mjs'])assert.ok(suffixes.some(file=>file.endsWith(suffix)),suffix);
    assert.ok(input.translationUnits.includes('portable/sdl/Application.cpp'));
  }
});
