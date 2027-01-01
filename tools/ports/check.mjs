#!/usr/bin/env node
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, relative, delimiter} from 'node:path';
import {spawnSync, execFileSync} from 'node:child_process';
import {checkRuns, workspaceRuns} from './shared-checks.mjs';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {targets, root, inspectInputs, sourceDependencies, sourceIdentity, slash} from './inputs.mjs';
import {checkRuntimeSource, pc98Games, runtimeSources} from './runtime-contracts.mjs';
import {nodeChecks} from './required-tests.mjs';
import {runtimeTargetKey} from './runtime-targets.mjs';
import {assertCliArguments} from '../testing/cli-options.mjs';
import {runWithReport} from '../testing/cli-report.mjs';
import {STATUS_SCHEMA, validateStatusReport} from './status.mjs';

const ownSources = ['tools/ports/check.mjs','tools/ports/inputs.mjs','tools/ports/runtime-sources.mjs','tools/ports/runtime-contracts.mjs',
  'tools/testing/cli-options.mjs','tools/testing/cli-report.mjs','tools/ports/runtime-targets.mjs',
  'launcher/scripts/test-selected.mjs','tools/ports/status.mjs','tools/ports/shared-checks.json','tools/build/runtime-inputs.mjs',
  'tools/ports/runtime-builds.json','tools/ports/workspace.json','launcher/src/contracts/runtime-protocol.mts',
  'common/contracts/product-catalog.mjs'].map(name => resolve(root, name));

let cachedBunExecutable;
function bunExecutableOnPath() {
  if (cachedBunExecutable) return cachedBunExecutable;
  const version = readFileSync(resolve(root,'launcher/.bun-version'),'utf8').trim();
  const names = process.platform === 'win32' ? ['bun.exe'] : ['bun'];
  const directories = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const name of names) for (const directory of directories) {
      const candidate = resolve(directory.replace(/^"|"$/g, ''), name);
      if (!existsSync(candidate)) continue;
      try {
        const actual = execFileSync(candidate,['--version'],{encoding:'utf8',windowsHide:true,timeout:30_000}).trim();
        if (actual === version) return cachedBunExecutable = candidate;
      } catch { /* Continue past shims and incompatible Bun installations. */ }
  }
  return null;
}

export function sharedCheckInvocation(gate, {bunExecutable} = {}) {
  if (!gate.files.length) throw new Error('No test files for ' + gate.id);
  if (!gate.runner) {
    return nodeChecks(gate.files.map(file => resolve(root, file)));
  }
  if (gate.runner !== 'vitest' || !['repository','unit','workspace'].includes(gate.project))
    throw new Error(`Unknown shared check runner: ${gate.runner}/${gate.project ?? ''}`);
  const bun = bunExecutable ?? bunExecutableOnPath();
  if (!bun) throw new Error(`Bun ${readFileSync(resolve(root,'launcher/.bun-version'),'utf8').trim()} is required for shared Vitest checks.`);
  const launcher = resolve(root,'launcher');
  return {
    executable:bun,
    args:['scripts/test-selected.mjs', gate.project, ...gate.files.map(file => slash(relative(launcher, resolve(root, file))))],
  };
}

function commandCheck({gate, label, env}, output) {
  const log = label + '.log';
  let passed = false;
  let details;
  try {
    const {executable, args} = sharedCheckInvocation(gate);
    const result = spawnSync(executable, args, {cwd: resolve(root, 'launcher'), encoding: 'utf8',
      env: {...process.env, ...env}, windowsHide: true, maxBuffer: 16*1024*1024, timeout: 180000});
    passed = !result.error && result.status === 0;
    details = [executable + ' ' + args.join(' '), result.stdout, result.stderr, result.error?.message].join('\n');
  } catch (error) {
    details = 'Runner setup failed: ' + error.message;
  }
  writeFileSync(resolve(output, log), details, 'utf8');
  const complete = gate.complete ?? true;
  return passed ? {status: 'passed', complete}
    : {status: 'failed', complete, error: 'Executable checks failed; see ' + log};
}

function evidenceSources(target) {
  const names = execFileSync('git', ['ls-files','--cached','--others','--exclude-standard','-z','--',
    target.directory,'launcher/app','launcher/src','launcher/lib','launcher/tests','launcher/package',
    'launcher/package.json','launcher/package-lock.json','tests/runtime','tests/'+target.game,
    ':(glob)tests/*/'+target.game+'/**','common/browser',
    ...(pc98Games.includes(target.game) ? ['tests/pc98'] : []),
    'launcher/config','common/include','common/contracts','common/testkit','tools/ports','tools/build','tools/browser','tools/testing'],
    {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024}).split('\0').filter(Boolean);
  return [...ownSources, ...names.filter(name=>/\.(?:mjs|mts|ts|tsx|jsx|cpp|c|h|hpp|inc|html|json)$/.test(name))
    .map(name=>resolve(root,name)).filter(existsSync)];
}

export function validatePortLayout(directory, inputFiles) {
  const issues = [];
  const owner = resolve(root, directory);
  const compiler = new Set(inputFiles.map(path => resolve(path)));
  const names = execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z','--',directory],
    {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024}).split('\0').filter(Boolean);
  for (const name of names) {
    const child = resolve(root,name);
    if (!existsSync(child)) continue;
    const local = slash(relative(owner,child)), top = local.split('/')[0];
    if (/(?:_web$|^(?:analysis|reports|incremental|source_reconstruction|native_recovered|handoff|deploy|\.github)$)/.test(top))
      issues.push(`${directory}/${top}: directory is outside the current port layout`);
    // Disassembly retained beside decompiler indexes is source documentation.
    const disassembly = /^decompiled\/.+\.asm$/i.test(local);
    if (/\.(?:asm|obj|pdb|dmp)$/i.test(local) && !disassembly && !compiler.has(child))
      issues.push(`${name}: not a declared compiler input`);
  }
  return [...new Set(issues)];
}

const option = (args, name) => args.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('node tools/ports/check.mjs --shared-workspace');
    console.log('node tools/ports/check.mjs [--game=th08] [--variant=normal|multiplayer|both] [--output=DIR]');
    return;
  }
  if (args.length === 1 && args[0] === '--shared-workspace') {
    const runs = workspaceRuns();
    if (!runs.length) throw new Error('No shared workspace tests selected');
    for (const [index, {gate, label, env}] of runs.entries()) {
      console.log(label);
      try {
        const command = sharedCheckInvocation(gate);
        execFileSync(command.executable, command.args, {
          cwd:resolve(root, 'launcher'), stdio:'inherit', env:{...process.env, ...env}, windowsHide:true,
        });
      } catch (error) {
        console.error('Failed: ' + label);
        for (const pending of runs.slice(index + 1)) console.error('Not run: ' + pending.label);
        throw error;
      }
    }
    return;
  }
  const output = resolve(option(args, 'output') || resolve(root, 'artifacts/validation/ports'));
  const report = await runWithReport({output, schema:STATUS_SCHEMA}, (result, save) =>
    checkSources(args, output, result, save));
  if (report.failure) console.error(report.failure);
  if (!report.passed) process.exitCode = 1;
}

async function checkSources(args, output, report, save) {
  report.targets = [];
  assertCliArguments(args, {values:['game', 'variant', 'output'], flags:['all']});
  const game = option(args, 'game');
  if (game && args.includes('--all')) throw new Error('Choose either --all or --game');
  const selected = targets({game, variant:option(args, 'variant')});
  if (!selected.length) throw new Error('No source targets selected');
  report.identityAlgorithm = 'sha256/canonical-source-text';
  report.requiredTargets = selected.map(runtimeTargetKey);
  await save();
  const preparation=spawnSync(process.execPath,[resolve(root,'launcher/scripts/build-launcher.mjs'),'--force'],
    {cwd:resolve(root,'launcher'),encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:180000});
  writeFileSync(resolve(output,'launcher-build.log'),`${preparation.stdout ?? ''}${preparation.stderr ?? ''}${preparation.error?.message ?? ''}`);
  const launcherFailed = preparation.error || preparation.status !== 0;
  const shared = new Map(selected.map(target => [target, []]));
  for (const run of checkRuns(selected)) {
    const result = launcherFailed && run.gate.scope === 'launcher'
      ? {status:'failed', complete:false, error:'Not run because the launcher build failed; see launcher-build.log'}
      : commandCheck(run, output);
    for (const target of run.targets) shared.get(target).push({...run.gate, ...result});
  }
  for (const target of selected) {
    const label = `${target.game}-${target.variant}`;
    try {
      const input = inspectInputs(target);
      const dependencies = await sourceDependencies(target);
      writeFileSync(resolve(output, `${label}-inputs.json`), JSON.stringify(input,null,2)+'\n');
      const issues = validatePortLayout(target.directory, input.inputFiles);
      const owner = resolve(root,target.directory);
      const nativeFiles = input.translationUnits.map(name => resolve(owner,name));
      const runtime = runtimeSources(target);
      const files = [...input.inputFiles, ...runtime.files.map(name=>resolve(owner,name)),
        resolve(owner,target.recipe.kind === 'cmake' ? 'CMakeLists.txt' : target.recipe.build[0]), ...evidenceSources(target)];
      const gates = [{id:'source-inputs', status:issues.length ? 'failed':'passed', level:'source-inputs', complete:true,
        files:[target.directory], ...(issues.length ? {error:issues.join('\n')}: {})},
        ...await checkRuntimeSource({...target, product:PRODUCT_GAMES[target.game], nativeFiles, root, runtime}),
        ...shared.get(target)];
      const identity = sourceIdentity(files,{game:target.game,variant:target.variant,
        features:target.definition.features,selection:input.selection,dependencies,
        compilerFlags:input.compilerFlags.map(flag=>flag.replaceAll('\\','/').replaceAll(slash(root),'<repo>'))});
      report.targets.push({game:target.game, variant:target.variant, directory:target.directory,
        sourceDigest:identity, sourceSelection:input.selection, dependencies, translationUnits:input.translationUnits.length,
        features:target.definition.features, command:input.command, gates});
      const failed = gates.filter(gate=>gate.status==='failed');
      console.log(`${target.game}/${target.variant}: ${failed.length ? 'FAIL':'PASS'} (${gates.length-failed.length}/${gates.length} checks)`);
      for (const gate of failed) console.log(`  ${gate.id}: ${gate.error.split('\n')[0]}`);
    } catch (error) {
      report.targets.push({game:target.game,variant:target.variant,directory:target.directory,sourceDigest:null,
        gates:[{id:'source-inputs',status:'failed',level:'source-inputs',complete:true,error:error.message},
          ...shared.get(target)]});
      console.log(`${target.game}/${target.variant}: FAIL (${error.message.split('\n')[0]})`);
    }
    await save();
  }
  if (launcherFailed) throw new Error('Launcher module build failed; see launcher-build.log');
  const validation = validateStatusReport(report, {expectedTargets:selected});
  if (validation.length) throw new Error(validation.join('\n'));
  report.passed = report.targets.every(target => target.gates.every(gate => gate.status === 'passed'));
}

if (resolve(process.argv[1] ?? '') === resolve(import.meta.filename)) {
  main(process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
}
