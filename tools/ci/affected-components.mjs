import {branchBase} from './integration-base.mjs';
import {candidateInputs, readRuntimeSources, runtimeSource, sourceOwners} from '../ports/runtime-sources.mjs';
import {appendFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {frontendInputs} from '../workspace.mjs';

const catalog = 'tools/ports/runtime-builds.json';
const sourceInputs = ['tools/ports/runtime-sources.mjs', catalog, 'tools/ports/workspace.json'];

export function frontendAffected(files) {
  const inputs = [...frontendInputs, ...sourceInputs, 'tools/workspace.mjs', 'tools/browser/', 'tools/testing/', 'tools/ci/', '.github/workflows/'];
  return files === null || files.some(file =>
    inputs.some(input => input.endsWith('/') ? file.startsWith(input) : file === input));
}

const rules = /^(?:\.github\/workflows\/|tools\/(?:ci\/|workspace\.mjs$)|launcher\/config\/|\.gitmodules$|package\.json$)/;

// Both change detection and the test runner accept tests/<game>/ and
// tests/<feature>/<game>/. Unowned fixtures apply to all games.
export function testOwners(path, games) {
  const [, scope, child] = path.split('/');
  if (scope === 'pc98') return Object.keys(games).filter(id => /^th0[1-5]$/.test(id));
  const game = Object.hasOwn(games, scope) ? scope : child;
  return Object.hasOwn(games, game) ? [game] : null;
}

export function planChecks(files, workspace, builds, previousBuilds) {
  const repositories = workspace.repositories;
  // Test selection and reported results both use the current catalog. Keep
  // the base revision's promised modes even when both lists shrink together.
  for (const [game, entry] of Object.entries(previousBuilds?.games ?? {})) {
    for (const variant of ['normal', 'multiplayer']) {
      const prior = entry.variants[variant];
      if (!prior) continue;
      const {recipe} = runtimeSource(game, variant, builds.games[game], repositories);
      if ((entry.sourceBuild || prior.sourceBuild) && !recipe)
        throw new Error(game + '/' + variant + ': missing source build from the base revision');
    }
  }

  const ports = Object.values(repositories).filter(path => path.startsWith('ports/'));
  const services = Object.values(repositories).filter(path => path.startsWith('services/'));
  const matches = pattern => files === null || files.some(path => pattern.test(path));
  const full = matches(rules) || files.some(file => sourceInputs.includes(file));
  const common = full || matches(/^common\//);
  const platform = full || matches(/^(?:native\/|common\/(?:android|contracts|platform)\/|tests\/runtime\/android|tools\/ports\/.*(?:native|android))/);
  const affected = new Set(['launcher']);
  if (common) affected.add(repositories.common);
  for (const service of services) {
    if (full || matches(/^common\/contracts\//) || files.some(path => path === service || path.startsWith(service + '/')))
      affected.add(service);
  }
  if (matches(/^docs\/dev\/relay-deploy\.md$/)) affected.add(repositories.relay);

  const games = new Set();
  let shared = common || matches(/^tools\/(?:ports|build|testing)\//);
  for (const path of files ?? []) {
    if (path.startsWith('tests/')) {
      const owners = testOwners(path, builds.games);
      if (owners) for (const id of owners) games.add(id);
      else shared = true;
    } else if (path.startsWith('ports/')) {
      const game = path.split('/')[1].replace(/-mp$/, '');
      if (Object.hasOwn(builds.games, game)) games.add(game);
      else shared = true;
    }
  }
  for (const game of Object.keys(builds.games)) {
    if (shared || candidateInputs(game, {layout: workspace, builds}).workspaceInputs.some(path => files.includes(path)))
      games.add(game);
  }
  for (const game of games) {
    for (const variant of Object.keys(builds.games[game].variants)) {
      for (const owner of sourceOwners(game, variant, {builds, layout: workspace})) affected.add(repositories[owner]);
    }
  }
  if (shared) for (const port of ports) affected.add(port);
  return {affected: [...affected].sort(), games: [...games].sort(), platform, full,
    frontend: full || frontendAffected(files)};
}

export function affectedComponents(files, workspace, builds) {
  return planChecks(files, workspace, builds).affected;
}

export function requiredJobs({affected, frontend, platform, games}, integration) {
  const required = [];
  if (frontend) required.push('frontend');
  if (!integration || games.length) required.push('game-tests');
  if (affected.includes('common')) required.push('common_ci_native');
  if (integration ? games.length : affected.length > 1) required.push('source-contracts');
  if (integration && platform) required.push('platform');
  if (!integration || games.includes('th09')) required.push('web-runtime');
  if (integration && (platform || games.length)) required.push('native');
  for (const path of affected) if (path.startsWith('services/')) required.push(path.slice(9));
  if (affected.includes('services/relay') || affected.includes('common')) required.push('native-udp');
  return required;
}

const validBase = base => /^(?:refs\/remotes\/origin\/main|[a-f0-9]{40,64})$/.test(base) && !/^0+$/.test(base);

function baseCatalog(base, cwd) {
  if (!validBase(base)) return;
  const paths = [catalog, 'launcher/config/runtime-builds.json'];
  const git = args => execFileSync('git', args, {cwd, encoding: 'utf8'});
  const files = git(['ls-tree', '--name-only', base, '--', ...paths]).split('\n');
  const path = paths.find(name => files.includes(name));
  if (path) return JSON.parse(git(['show', base + ':' + path]));
}

export function changedFiles(base, cwd) {
  if (!validBase(base)) return null;
  // A whole-repository import exceeds Node's default 1 MiB stdout buffer.
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--'],
    {cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).split('\0').filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {layout, builds} = readRuntimeSources();
  const integration = process.env.EAGLER_INTEGRATION === 'true';
  const requested = process.env.EAGLER_CI_BASE;
  const {mode, base, history} = integration ? branchBase() :
    {mode: 'event', base: requested, history: requested || process.env.GITHUB_SHA};
  const cwd = resolve(import.meta.dirname, '../..');
  const files = changedFiles(base, cwd);
  const previous = files === null || files.includes(catalog) ? baseCatalog(history, cwd) : undefined;
  const plan = planChecks(files, layout, builds, previous);
  const {affected, games, frontend, platform} = plan;
  const outputs = {...plan, mode, history, required: requiredJobs(plan, integration || process.env.EAGLER_PREVIEW === 'true')};
  const paths = execFileSync('git', ['ls-tree', '-d', '--name-only', 'HEAD:ports'], {encoding: 'utf8'});
  for (const path of paths.trim().split('\n')) {
    if (!Object.values(layout.repositories).includes('ports/' + path)) throw new Error('Unregistered port: ' + path);
  }
  if (process.env.GITHUB_OUTPUT) {
    const extra = games.flatMap(game => candidateInputs(game, {layout, builds}).extraDirectories);
    const checkout = [...new Set(['tools', 'common', ...affected, ...extra])].join('\n');
    const lines = Object.entries(outputs).map(([key, value]) => key + '=' +
      (typeof value === 'string' ? value : JSON.stringify(value)));
    await appendFile(process.env.GITHUB_OUTPUT, lines.join('\n') + '\ncheckout<<EAGLER_SCOPE\n' + checkout + '\nEAGLER_SCOPE\n');
  }
  const summary = ['### ' + mode + ' | ' + (base || 'full') + ' → ' + process.env.GITHUB_SHA,
    'Games: ' + (games.join(', ') || 'none'), 'Components: ' + affected.join(', '),
    'Frontend: ' + frontend + ' | Platform: ' + platform,
    'Selected jobs: ' + outputs.required.join(', '),
    'Source and automated tests only. Device play and merge compatibility are not certified.'];
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.join('\n\n') + '\n');
  console.log(JSON.stringify(outputs));
}
