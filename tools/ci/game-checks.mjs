import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {readRuntimeSources} from '../ports/runtime-sources.mjs';
import {workspaceRuns} from '../ports/shared-checks.mjs';
import {testOwners} from './affected-components.mjs';
import {discoverNodeTests} from '../testing/discovery.mjs';
import {comparisonPorts, runSourceTests, sourcePlan, sourceRuns} from '../../tests/runtime/source-suite.mjs';

export async function selectedTests(games) {
  const known = readRuntimeSources().builds.games;
  if (!Array.isArray(games) || !games.length || games.some(id => !Object.hasOwn(known, id)))
    throw new Error('Invalid game scope');
  const files = (await discoverNodeTests('tests')).filter(file => {
    const owners = testOwners('tests/' + file, known);
    return !owners || owners.some(id => games.includes(id));
  });
  return sourcePlan(files);
}

export function unlistedTests(files, {source, original}, additional = []) {
  const listed = new Set([...sourceRuns(source, original).flatMap(run => run.files), ...additional]);
  return files.filter(path => path.startsWith('tests/') && path.endsWith('.test.mjs') && !listed.has(path));
}

function reportCoverage(selection, shared) {
  const {GITHUB_STEP_SUMMARY: summary, EAGLER_CI_BASE: base} = process.env;
  if (!summary) return;
  const args = base ? ['diff', '--name-only', '--no-renames', '--diff-filter=AMT', '-z', base, 'HEAD'] : ['ls-files', '-z'];
  const files = execFileSync('git', [...args, '--', 'tests/'], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).split('\0');
  const extra = shared.flatMap(({gate}) => gate.files);
  if (process.env.EAGLER_PACKAGED_SAVE === 'true') extra.push('tests/th09/web/server/managed-storage.test.mjs');
  const missing = unlistedTests(files, selection, extra);
  if (!missing.length) return;
  const title = missing.length + ' ' + (base ? 'changed ' : '') + 'game test files outside the direct Node test plan';
  console.log('::warning::' + title);
  for (const file of missing) console.log('Not directly selected:', JSON.stringify(file));
  appendFileSync(summary, ['### ' + title, 'Some need a separate build or local data. See the job log for all paths.',
    ...missing.slice(0, 25).map(file => '- ' + JSON.stringify(file).replace(/[<>&]/g, '_'))].join('\n') + '\n');
}

if (import.meta.main) {
  const games = process.env.EAGLER_CI_GAMES ? JSON.parse(process.env.EAGLER_CI_GAMES) :
    Object.keys(readRuntimeSources().builds.games);
  const selection = await selectedTests(games);
  const shared = workspaceRuns().filter(row => row.targets.some(target => games.includes(target.game)));
  reportCoverage(selection, shared);
  const run = (args, env = process.env) => execFileSync(process.execPath, args, {stdio: 'inherit', env});
  if (!selection.source.length) throw new Error('No game suites');
  runSourceTests(selection);
  const ports = comparisonPorts(games);
  if (ports.length) run(['tests/runtime/source-suite.mjs', ...ports]);
  // Prebuilt-only titles and some PC-98 targets have no source gate.
  const selected = [...new Set(shared.flatMap(row => row.targets.map(target => target.game)))];
  if (selected.length) run(['tools/ports/check.mjs', '--shared-workspace'],
    {...process.env, EAGLER_PORT_CHECK_GAMES: JSON.stringify(selected)});
  else console.log('No shared source gates apply to', games);
}
