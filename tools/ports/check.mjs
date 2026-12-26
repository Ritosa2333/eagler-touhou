#!/usr/bin/env node
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, relative, delimiter} from 'node:path';
import {spawnSync, execFileSync} from 'node:child_process';
import {checkRuns} from './shared-checks.mjs';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {targets, root, inspectInputs, sourceDependencies, sourceIdentity, slash} from './inputs.mjs';
import {checkRuntimeSource, runtimeSources} from './runtime-contracts.mjs';
import {nodeHostExecutable} from '../../launcher/lib/node-runtime.mjs';
import {STATUS_SCHEMA, checkStates, retainedVerification, validateStatusReport, readStatusReport} from './status.mjs';
import {adaptationMarkdown, preserveManualEvidence, portDefinitions, notApplicable} from '../docs/new-adaptation.mjs';

const spec = JSON.parse(readFileSync(resolve(root, 'docs/adaptation/checklist.json'), 'utf8'));
const ownSources = ['tools/ports/check.mjs','tools/ports/inputs.mjs','tools/ports/runtime-contracts.mjs',
  'tools/ports/status.mjs','tools/ports/shared-checks.json','tools/build/runtime-inputs.mjs',
  'docs/adaptation/checklist.json','tools/docs/new-adaptation.mjs',
  'launcher/config/runtime-builds.json','launcher/config/workspace.json','launcher/src/contracts/runtime-protocol.mts',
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
  if (!gate.runner) {
    return {executable:nodeHostExecutable(), args:gate.files.map(file=>resolve(root,file))};
  }
  if (gate.runner !== 'vitest' || !['repository','unit','workspace'].includes(gate.project))
    throw new Error(`Unknown shared check runner: ${gate.runner}/${gate.project ?? ''}`);
  const bun = bunExecutable ?? bunExecutableOnPath();
  if (!bun) throw new Error(`Bun ${readFileSync(resolve(root,'launcher/.bun-version'),'utf8').trim()} is required for shared Vitest checks.`);
  const launcher = resolve(root,'launcher');
  const args = gate.project === 'workspace'
    ? ['--bun','run','vitest','run','--config','vitest.workspace.config.ts','--project','workspace']
    : ['--bun','run','vitest','run','--project',gate.project];
  return {
    executable:bun,
    args:[...args,...gate.files.map(file=>relative(launcher,resolve(root,file)).replaceAll('\\','/'))],
  };
}

export function missingTestFiles(files, testResults) {
  const passed = new Set(testResults
    .filter(file => file.assertionResults.some(test => test.status === 'passed'))
    .map(file => resolve(file.name)));
  return files.filter(file => !passed.has(resolve(root, file)));
}

function commandCheck({gate, label, env}, output) {
  const {complete=true}=gate;
  const logs = [];
  let code = 0;
  const report = gate.runner === 'vitest' ? resolve(output, label + '.vitest.json') : null;
  const commands = [];
  try {
    const {executable, args} = sharedCheckInvocation(gate);
    if (report) {
      writeFileSync(report, '');
      args.push('--reporter=default', '--reporter=json', '--outputFile.json=' + slash(report));
      commands.push({executable, args});
    } else {
      for (const file of args) commands.push({executable, args:[file]});
    }
  } catch (error) {
    logs.push(`Runner setup failed: ${error.message}`);
    code = 1;
  }
  for (const command of commands) {
    const result = spawnSync(command.executable, command.args, {cwd:resolve(root,'launcher'), encoding:'utf8',
      env:{...process.env,...env},
      windowsHide:true, maxBuffer:16*1024*1024, timeout:180000});
    logs.push(`${command.executable} ${command.args.join(' ')}\n${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`);
    if (result.error || result.status !== 0) code = 1;
  }
  if (report && code === 0) {
    try {
      const missing = missingTestFiles(gate.files, JSON.parse(readFileSync(report, 'utf8')).testResults);
      if (missing.length) {
        logs.push('No passing test in: ' + missing.join(', '));
        code = 1;
      }
    } catch (error) {
      logs.push('Invalid Vitest report: ' + error.message);
      code = 1;
    }
  }
  writeFileSync(resolve(output, label + '.log'), logs.join('\n'), 'utf8');
  return {status:code ? 'failed' : 'passed', complete,
    ...(code ? {error:'Executable checks failed; see ' + label + '.log'} : {})};
}

function evidenceSources(target) {
  const names = execFileSync('git', ['ls-files','--cached','--others','--exclude-standard','-z','--',
    target.directory,'launcher/app','launcher/src','launcher/lib','launcher/tests','launcher/package',
    'launcher/package.json','launcher/package-lock.json','tests/runtime',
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

function parseArgs(args) {
  const options = {variant:'both', output:resolve(root,'artifacts/validation/ports')};
  for (const arg of args) {
    if (arg === '--all') continue;
    if (arg === '--write-status') {options.writeStatus = true; continue;}
    if (arg === '--check-status') {options.checkStatus = true; continue;}
    const match = arg.match(/^--(game|variant|output)=(.+)$/);
    if (!match) throw new Error(`Unknown argument: ${arg}`);
    options[match[1]] = match[1] === 'output' ? resolve(match[2]) : match[2];
  }
  return options;
}

function compactRecord(record) {
  // The complete compiler inventory is a local/CI artifact; the tracked status
  // keeps its identity, scope, and the executable evidence used by the table.
  const {inputFiles, ...compact} = record;
  return compact;
}

async function main(args) {
  if (args.includes('--help')) {
    console.log('node tools/ports/check.mjs [--game=th08] [--variant=normal|multiplayer|both] [--write-status|--check-status] [--output=DIR]');
    return;
  }
  const options = parseArgs(args);
  const selected = targets(options);
  mkdirSync(options.output, {recursive:true});
  const preparation=spawnSync(process.execPath,[resolve(root,'launcher/scripts/build-launcher.mjs'),'--force'],
    {cwd:resolve(root,'launcher'),encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:180000});
  writeFileSync(resolve(options.output,'launcher-build.log'),`${preparation.stdout ?? ''}${preparation.stderr ?? ''}${preparation.error?.message ?? ''}`);
  const launcherFailed = preparation.error || preparation.status !== 0;
  const previous = readStatusReport(root);
  const shared = new Map(selected.map(target => [target, []]));
  for (const run of checkRuns(selected)) {
    const result = launcherFailed && run.gate.scope === 'launcher'
      ? {status:'failed', complete:false, error:'Not run because the launcher build failed; see launcher-build.log'}
      : commandCheck(run, options.output);
    for (const target of run.targets) shared.get(target).push({...run.gate, ...result});
  }
  const records = [];
  for (const target of selected) {
    const label = `${target.game}-${target.variant}`;
    try {
      const input = inspectInputs(target);
      const dependencies = await sourceDependencies(target);
      writeFileSync(resolve(options.output, `${label}-inputs.json`), JSON.stringify(input,null,2)+'\n');
      const issues = validatePortLayout(target.directory, input.inputFiles);
      const owner = resolve(root,target.directory);
      const nativeFiles = input.translationUnits.map(name => resolve(owner,name));
      const runtime = runtimeSources(target);
      const files = [...input.inputFiles, ...runtime.files.map(name=>resolve(owner,name)),
        resolve(owner,target.recipe.kind === 'cmake' ? 'CMakeLists.txt' : target.recipe.build[0]), ...evidenceSources(target)];
      const gates = [{id:'source-inputs', status:issues.length ? 'failed':'passed', level:'source-inputs', complete:true,
        checks:['BUILD-01'], files:[target.directory], ...(issues.length ? {error:issues.join('\n')}: {})},
        ...checkRuntimeSource({...target, product:PRODUCT_GAMES[target.game], nativeFiles, root, runtime}),
        ...shared.get(target)];
      const identity = sourceIdentity(files,{game:target.game,variant:target.variant,
        features:target.definition.features,selection:input.selection,dependencies,
        compilerFlags:input.compilerFlags.map(flag=>flag.replaceAll('\\','/').replaceAll(slash(root),'<repo>'))});
      gates.push(...retainedVerification(previous?.targets?.find(record=>record.game===target.game && record.variant===target.variant),identity));
      records.push({game:target.game, variant:target.variant, directory:target.directory,
        sourceDigest:identity, sourceSelection:input.selection, dependencies, translationUnits:input.translationUnits.length,
        features:target.definition.features, command:input.command, gates});
      const failed = gates.filter(gate=>gate.status==='failed');
      console.log(`${target.game}/${target.variant}: ${failed.length ? 'FAIL':'PASS'} (${gates.length-failed.length}/${gates.length} checks)`);
      for (const gate of failed) console.log(`  ${gate.id}: ${gate.error.split('\n')[0]}`);
    } catch (error) {
      records.push({game:target.game,variant:target.variant,directory:target.directory,sourceDigest:null,
        gates:[{id:'source-inputs',status:'failed',level:'source-inputs',complete:true,checks:['BUILD-01'],error:error.message}]});
      console.log(`${target.game}/${target.variant}: FAIL (${error.message.split('\n')[0]})`);
    }
  }
  const selectedKeys = new Set(records.map(record=>`${record.game}/${record.variant}`));
  const combined = [...(previous?.targets ?? []).filter(record=>!selectedKeys.has(`${record.game}/${record.variant}`)), ...records]
    .sort((a,b)=>`${a.directory}/${a.variant}`.localeCompare(`${b.directory}/${b.variant}`,'en'));
  const report = {schema:STATUS_SCHEMA, identityAlgorithm:'sha256/canonical-source-text',
    targets:combined.map(compactRecord)};
  const validation = validateStatusReport(report,{expectedTargets:options.game ? selected:targets(), allowedTargets:targets(),
    checkIds:new Set(spec.checks.map(check=>check.id))});
  writeFileSync(resolve(options.output,'report.json'),JSON.stringify(report,null,2)+'\n');
  if (launcherFailed) throw new Error('Launcher module build failed; see launcher-build.log');
  if (options.writeStatus) {
    writeFileSync(resolve(root,'docs/adaptation/status.json'),JSON.stringify(report,null,2)+'\n');
    for (const port of portDefinitions()) {
      if (options.game && port.game !== options.game) continue;
      const evidence = Object.fromEntries(port.variants.map(variant=>{
        const result = combined.find(record=>record.directory===port.directory&&record.variant===variant);
        return [variant, result ? checkStates({port,variant,checks:spec.checks,gates:result.gates,notApplicableFor:notApplicable}) : {}];
      }));
      const path=resolve(root,port.directory,'ADAPTATION.md');
      writeFileSync(path,preserveManualEvidence(adaptationMarkdown(port,{evidence}),existsSync(path)?readFileSync(path,'utf8'):''));
    }
  }
  if (options.checkStatus) {
    if (!previous) validation.push('Missing docs/adaptation/status.json; run --write-status');
    else for (const record of records) {
      const old = previous.targets.find(item=>item.game===record.game&&item.variant===record.variant);
      if (old?.sourceDigest !== record.sourceDigest) validation.push(`${record.game}/${record.variant}: stale status source identity`);
    }
  }
  for (const issue of validation) console.error(issue);
  if (validation.length || records.some(record=>record.gates.some(gate=>gate.status==='failed'))) process.exitCode=1;
}

if (resolve(process.argv[1] ?? '') === resolve(import.meta.filename)) {
  main(process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
}
