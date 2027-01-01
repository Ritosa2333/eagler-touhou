import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {nodeChecks} from './required-tests.mjs';
import {selectedPortGames} from './port-selection.mjs';
import {STATUS_SCHEMA,validateStatusReport} from './status.mjs';
import {builds,targets,dependencyRevision,sourceIdentity,inspectInputs} from './inputs.mjs';
import {existsSync,mkdirSync,mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {runtimeTestTargets, runtimeTargetKey} from './runtime-targets.mjs';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedCheckInvocation} from './check.mjs';
import {checkRuns, workspaceRuns} from './shared-checks.mjs';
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

test('single-game inspection is explicit and ordinary tests retain full coverage',()=>{
  assert.deepEqual(selectedPortGames(['th06','th07'],{}),['th06','th07']);
  assert.deepEqual(selectedPortGames(['th06','th07'],{EAGLER_PORT_CHECK_GAMES:'["th07"]'}),['th07']);
  for (const value of ['[]','["th99"]','"th06"','null','["th06","th07"]','["th06","th06"]'])
    assert.throws(()=>selectedPortGames(['th06'],{EAGLER_PORT_CHECK_GAMES:value}));
  assert.throws(()=>targets({game:'th99'}));
  assert.throws(()=>targets({game:'th20',variant:'multiplayer'}));
});

test('workspace and shared checks keep the requested games and variants', () => {
  const workspace = (games, mode) => workspaceRuns({
    EAGLER_PORT_CHECK_GAMES: JSON.stringify(games), EAGLER_PORT_CHECK_VARIANT: mode,
  });
  const mp = workspace(['th075'], 'multiplayer');
  assert.ok(mp.length);
  assert.ok(mp.every(run => run.targets.every(target => target.game === 'th075' && target.variant === 'multiplayer')));
  assert.throws(() => workspace(['thsss'], 'multiplayer'), /thsss/);
  assert.throws(() => workspace(['th03', 'th075'], 'normal'), /th03/);
  const normal = targets({variant: 'normal'}).filter(target => ['th06', 'th07'].includes(target.game));
  const launcher = checkRuns(normal).filter(run => run.gate.scope === 'launcher');
  assert.ok(launcher.length);
  for (const {env} of launcher) {
    assert.deepEqual(JSON.parse(env.EAGLER_PORT_CHECK_GAMES).sort(), ['th06', 'th07']);
    assert.equal(env.EAGLER_PORT_CHECK_VARIANT, 'normal');
  }
  const shared = workspace(['th06'], 'both').find(run => run.gate.scope === 'directory');
  assert.equal(shared.env.EAGLER_PORT_CHECK_VARIANT, 'both');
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

test('a stopped shared run distinguishes the failing check from later games', () => {
  const env = {...process.env, NODE_TEST_CONTEXT:undefined, EAGLER_PORT_CHECK_VARIANT:undefined,
    EAGLER_PORT_CHECK_GAMES:'["th06","th12"]', CXX:resolve(repoRoot,'missing-test-compiler')};
  const run = spawnSync(process.execPath, ['tools/ports/check.mjs', '--shared-workspace'],
    {cwd:repoRoot, env, encoding:'utf8', windowsHide:true, timeout:30000});
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /Failed: held-touch-continuity-th06-both/);
  assert.match(run.stderr, /Not run: held-touch-continuity-th12-normal/);
  assert.doesNotMatch(run.stdout, /held-touch-continuity-th12-normal/);
});

test('a failed selection replaces the previous source report without starting another mode', t => {
  const output = mkdtempSync(resolve(tmpdir(), 'port-status-'));
  t.after(() => rmSync(output, {recursive:true, force:true}));
  const file = resolve(output, 'report.json');
  const previous = {schema:STATUS_SCHEMA, runId:'old', status:'passed', passed:true,
    targets:[{game:'th12', variant:'normal'}]};
  writeFileSync(file, JSON.stringify(previous));
  let last = previous.runId;
  for (const [args, reason] of [
    [['--game=missing', '--variant=multiplayer'], /Unknown game/],
    [['--game=th06', '--game=missing'], /Duplicate option/],
    [['--variant=normal', '--variant=invalid'], /Duplicate option/],
    [['--game='], /requires/],
    [['--all', '--game=missing'], /--all/],
  ]) {
    const run = spawnSync(process.execPath, ['tools/ports/check.mjs', '--output=' + output, ...args],
      {cwd:repoRoot, encoding:'utf8', windowsHide:true, timeout:15000});
    assert.equal(run.status, 1, run.stdout + run.stderr);
    const report = JSON.parse(readFileSync(file, 'utf8'));
    assert.notEqual(report.runId, last);
    assert.equal(report.status, 'failed');
    assert.equal(report.passed, false);
    assert.match(report.failure, reason);
    assert.deepEqual(report.targets, []);
    last = report.runId;
  }
});

test('a report contains only the game and mode actually selected for this run', () => {
  const [normal, multiplayer] = targets({game:'th08'});
  const inputs = {id:'source-inputs', level:'source-inputs', status:'passed'};
  const record = {...normal, sourceDigest:'a'.repeat(64), gates:[inputs]};
  const check = records => validateStatusReport({schema:STATUS_SCHEMA, targets:records}, {expectedTargets:[normal]});
  assert.deepEqual(check([record]), []);
  assert.match(check([]).join(), /th08\/normal/);
  assert.match(check([record, {...record, variant:multiplayer.variant}]).join(), /th08\/multiplayer/);
  assert.match(check([record, record]).join(), /重复/);
  assert.match(check([{...record, gates:[inputs, inputs]}]).join(), /重复/);
  assert.match(check([{...record, sourceDigest:null}]).join(), /源码身份/);
  assert.match(check([{...record, gates:[{...inputs, status:'failed'}]}]).join(), /失败依据/);
  const missing = {...inputs, status:'failed', error:'missing input'};
  assert.deepEqual(check([{...record, sourceDigest:null, gates:[missing]}]), []);
  const built = {id:'production-build', level:'build', status:'passed', command:['build'], environment:'Windows'};
  assert.match(check([{...record, gates:[inputs, built]}]).join(), /产物身份/);
  assert.deepEqual(check([{...record, gates:[inputs, {...built, evidence:{sha256:'b'.repeat(64)}}]}]), []);
});

test('source inputs bind shared formats to the games that consume them', () => {
  const content = resolve(repoRoot, 'common/formats/th075-content.mjs');
  const replay = resolve(repoRoot, 'common/formats/th09-replay.mjs');
  const encoding = resolve(repoRoot, 'common/tools/cp932.mjs');
  for (const game of ['th075', 'th09']) {
    for (const target of targets({game})) {
      const {inputFiles} = inspectInputs(target);
      const files = new Set(inputFiles);
      assert.equal(inputFiles.length, files.size);
      assert.equal(files.has(content), game === 'th075');
      assert.equal(files.has(encoding), game === 'th075');
      assert.equal(files.has(replay), game === 'th09');
    }
  }
});

test('th12 source identity includes the shipped SDL browser boundary in both variants',()=>{
  for(const target of targets({game:'th12',variant:'both'})){
    const input=inspectInputs(target),suffixes=input.inputFiles.map(file=>file.replaceAll('\\','/'));
    for(const suffix of ['/site/game-sdl.mjs','/site/sdl.html','/src/managed-input.mjs'])assert.ok(suffixes.some(file=>file.endsWith(suffix)),suffix);
    assert.ok(input.translationUnits.includes('portable/sdl/Application.cpp'));
  }
});
