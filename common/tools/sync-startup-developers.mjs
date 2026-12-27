import {existsSync, globSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const workspace = resolve(import.meta.dirname, '../..');
const moduleName = 'startup-branding.mjs';
const headerPath = 'portable/sdl/StartupBranding.hpp';
const outputPaths = ['site/' + moduleName, 'web/sdl-runtime/' + moduleName, headerPath];
const read = path => readFileSync(path, 'utf8');
const normalized = text => text.replaceAll('\r\n', '\n');
const generated = source => '// Generated from eagler-common/browser/' + source + '.\n' +
  normalized(read(new URL('../browser/' + source, import.meta.url)));
const moduleText = generated('startup-developers.mjs');
const headerText = generated('StartupBranding.hpp');

function collectStartupFiles(directory, expected) {
  if (!existsSync(directory)) throw Error('Missing runtime source directory: ' + directory);
  for (const file of globSync(['site/game-sdl.mjs', 'web/sdl-runtime/{shell,managed}.mjs'], {cwd: directory})) {
    const caller = resolve(directory, file);
    const shell = read(caller);
    if (!/\b(?:from\s*|import\s*\(\s*)['"]\.\/startup-branding\.mjs['"]/.test(shell)) continue;
    if (/\binstallStartupBranding\s*\([^,]+,\s*\{[^}]*\btheme\s*[:,}]/.test(shell)) continue;
    expected.set(resolve(dirname(caller), moduleName), {caller, content: moduleText});
  }
  for (const file of globSync('web/cpp/sdl/*.cpp', {cwd: directory})) {
    const caller = resolve(directory, file);
    if (/^\s*#\s*include\s*["<](?:[^"<>\n]*\/)?StartupBranding\.hpp[">]/m.test(read(caller))) {
      expected.set(resolve(directory, headerPath), {caller, content: headerText});
      break;
    }
  }
}

export function syncStartupDevelopers(targets, {root = workspace, check = false, allPorts = false} = {}) {
  const directories = new Set(targets.map(({directory}) => resolve(root, directory)));
  const expected = new Map();
  for (const directory of directories) collectStartupFiles(directory, expected);

  const issues = [];
  if (allPorts) for (const name of globSync('ports/*', {cwd: root})) directories.add(resolve(root, name));
  for (const directory of directories) {
    for (const name of outputPaths) {
      const file = resolve(directory, name);
      if (!expected.has(file) && existsSync(file) &&
          /^\/\/ Generated from eagler-common\/browser\/(?:StartupBranding|startup-developers)\./.test(read(file))) {
        issues.push('Unexpected startup credit: ' + file);
      }
    }
  }
  let updated = 0;
  for (const [file, {caller, content}] of expected) {
    const exists = existsSync(file);
    if (exists && normalized(read(file)) === content) continue;
    if (check) {
      issues.push(`${exists ? 'Stale' : 'Missing'} startup credit: ${file} required by ${caller}`);
    } else {
      mkdirSync(dirname(file), {recursive: true});
      writeFileSync(file, read(caller).includes('\r\n') ? content.replaceAll('\n', '\r\n') : content);
      updated++;
    }
  }
  if (issues.length) throw Error(issues.join('\n'));
  return {files: expected.size, updated};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const roots = args.filter(arg => !arg.startsWith('-'));
  let scope;
  if (roots.length) {
    if (args.some(arg => arg.startsWith('-') && arg !== '--check')) throw Error('Use paths or --game, not both');
    scope = {targets: roots.map(directory => ({directory})), root: process.cwd(), check: args.includes('--check')};
  } else {
    const {runtimeGenerationScope} = await import('../../tools/ports/runtime-targets.mjs');
    scope = await runtimeGenerationScope(args);
  }
  const {targets, ...options} = scope;
  const {files, updated} = syncStartupDevelopers(targets, options);
  if (options.allPorts && !files) throw Error('No startup credit consumers in registered runtimes');
  console.log(options.check ? `PASS ${files} startup credits` : `SYNC ${updated}/${files} startup credits`);
}
