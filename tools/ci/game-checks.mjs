import {execFileSync} from 'node:child_process';
import {appendFileSync, readdirSync} from 'node:fs';
import {readRuntimeSources} from '../ports/runtime-sources.mjs';
import {workspaceRuns} from '../ports/shared-checks.mjs';

const deep = {
  th02: ['tests/audio/th02/native-audio.test.mjs', 'tests/input/th02/hosted-touch.test.mjs',
    'tests/netplay/th02/native-coop-peers.test.mjs', 'tests/resources/th02/native-data.test.mjs'],
  th05: ['tests/runtime/th05/managed-adapter.test.mjs'],
  th09: ['tests/th09/server', 'tests/th09/web/server/retail-font-inputs.test.mjs'],
  th10: ['tests/th10/replay-verifier/golden.test.mjs', 'tests/th10/replay-verifier/playback-validation.test.mjs'],
  th14: ['tests/runtime/th14/frame-scheduler.test.mjs'],
  th19: ['tests/th19/source'],
  th128: ['tests/netplay/th128', 'tests/practice/th128'],
};

export function selectedTests(games) {
  const known = Object.keys(readRuntimeSources().builds.games);
  if (!games.length || games.some(id => !known.includes(id))) throw new Error('Invalid game scope');
  const suites = readdirSync('tests', {withFileTypes: true})
    .filter(entry => entry.isDirectory() && (!known.includes(entry.name) || games.includes(entry.name)))
    .flatMap(({name}) => readdirSync('tests/' + name).filter(file => file.endsWith('.test.mjs'))
      .map(file => 'tests/' + name + '/' + file));
  return {suites, required: games.flatMap(id => deep[id] ?? [])};
}

export function unlistedTests(files, {suites, required}, additional = []) {
  const listed = new Set([...suites, ...additional]);
  return files.filter(path => path.startsWith('tests/') && path.endsWith('.test.mjs') &&
    !listed.has(path) && !required.some(input => path === input || path.startsWith(input + '/')));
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
  const {suites, required} = selectedTests(games);
  const shared = workspaceRuns().filter(row => row.targets.some(target => games.includes(target.game)));
  reportCoverage({suites, required}, shared);
  const run = (args, env = process.env) => execFileSync(process.execPath, args, {stdio: 'inherit', env});
  if (!suites.length) throw new Error('No game suites');
  run(['--test', '--test-concurrency=2', ...suites]);
  if (required.length) run(['tools/ports/required-tests.mjs', ...required]);
  // Prebuilt-only titles and some PC-98 targets have no source gate.
  const selected = [...new Set(shared.flatMap(row => row.targets.map(target => target.game)))];
  if (selected.length) run(['tools/ports/check.mjs', '--shared-workspace'],
    {...process.env, EAGLER_PORT_CHECK_GAMES: JSON.stringify(selected)});
  else console.log('No shared source gates apply to', games);
}
