import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {port, web} from '../../th15/web/target.mjs';

const {commonInclude, commonRoot} = await import(pathToFileURL(resolve(port, 'portable/common-root.mjs')));
const args = process.argv.slice(2);
const [data, upstream, option] = args;
const menusOnly = data === '--menus-only';
if (menusOnly ? args.length !== 1 : !data || !upstream || args.length > 3 || (option && option !== '--generate-sites'))
  throw Error('Usage: node tests/practice/th15/check.mjs <original.dat> <thprac_purple> [--generate-sites] | --menus-only');
const sdk = process.env.TH15_EMSDK;
if (!sdk) throw Error('Set TH15_EMSDK to the Emscripten SDK directory');
const compiler = ['install', 'upstream'].map(layout => resolve(sdk, layout, 'emscripten/emcc.py')).find(existsSync);
if (!compiler) throw Error('Emscripten compiler missing in ' + sdk);
const out = resolve(web, process.env.TH15_PRACTICE_OUT || 'artifacts/thprac-check');
mkdirSync(out, {recursive: true});
const env = {...process.env, EM_CONFIG: resolve(sdk, '.emscripten'), TEMP: out, TMP: out};
const game = resolve(web, 'cpp/game');
const fixture = name => resolve(import.meta.dirname, name);
function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    cwd: port, env, windowsHide: true, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(command + ' ' + args[0] + ' failed: ' + result.status + '\n' + (result.stderr || '') + (result.stdout || ''));
  return result.stdout;
}

function compile(name, sources, flags) {
  const target = resolve(out, name + '.cjs');
  const response = resolve(out, name + '.rsp.utf-8');
  // The complete game link for menu tests exceeds the Windows command line limit.
  const args = ['-std=c++17', '-UNDEBUG', '-sDEFAULT_TO_CXX=1', '-I' + commonInclude, '-I' + game,
    ...flags, ...sources, '-o', target];
  writeFileSync(response, args.map(value => JSON.stringify(value)).join('\n'));
  run('python', [compiler, '@' + response]);
  return target;
}

const large = ['-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=2097152'];
if (!menusOnly) {
  for (const script of ['generate-thprac', 'generate-thprac-tools'])
    run(process.execPath, ['portable/' + script + '.mjs', resolve(upstream), '--check']);
  run(process.execPath, [fixture('native-sites.mjs'), resolve(dirname(data), 'th15.exe')]);

  const sections = [fixture('sections.cpp'), ...[
    'PracticePatcher', 'PracticeProgram', 'PracticeConfig', 'PracticeReplay', 'Archive',
    'ResourceCrypt', 'Lzss', 'EclResource', 'MusicLayout',
  ].map(name => resolve(game, name + '.cpp'))];
  const flags = ['-O2', '-sNODERAWFS=1', '-sINITIAL_MEMORY=134217728', ...large];
  if (option === '--generate-sites') {
    const target = compile('sites', sections, [...flags, '-DTH15_PRACTICE_SITE_GENERATION=1']);
    const sites = run(process.execPath, [target, resolve(data), '--emit-sites'], true);
    writeFileSync(resolve(game, 'PracticeSiteChecks.hpp'), sites);
  }
  run(process.execPath, [compile('sections', sections, flags), resolve(data)]);

  const gameplay = [fixture('gameplay.cpp'), ...[
    'SpellCard', 'SpellDraw', 'EnemyInterrupts', 'ChapterCheckpoint', 'SessionRuntime',
  ].map(name => resolve(game, name + '.cpp'))];
  run(process.execPath, [compile('gameplay', gameplay, ['-O2', '-sNODERAWFS=1'])]);
  run(process.execPath, [compile('tools', [resolve(commonRoot, 'tests/thprac-test.cpp')], ['-O2'])]);
}

const sources = readdirSync(game).filter(file => file.endsWith('.cpp')).map(file => resolve(game, file));
run(process.execPath, [compile('menus', [fixture('menus.cpp'), ...sources], ['-O1', ...large])]);
