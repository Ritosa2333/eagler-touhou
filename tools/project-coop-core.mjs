import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describeCoreInputs} from '../../th128/tools/build-runtime.mjs';

const multiplayer = resolve(import.meta.dirname, '..');
const normal = resolve(multiplayer, '../th128');

// A header changed by the overlay can affect an otherwise untouched .cpp via
// a relative include. Compile every unit from the same private source tree.
export function projectCoopCore(base, parent) {
  const overlay = readFileSync(join(multiplayer, 'native/world-coop.patch'), 'utf8').replaceAll('\r\n', '\n');
  const projected = [...overlay.matchAll(/^--- a\/(src\/[^\n]+)$/gm)].map(match => match[1]);
  if (!projected.includes('src/runtime/WorldExports.cpp') ||
      !projected.includes('src/game/LaserWholeLineEffectsOwner.hpp'))
    throw Error('Invalid cooperative native projection');
  const headers = Object.keys(base.sourceFiles).filter(name => !name.endsWith('.cpp'));
  const stage = mkdtempSync(join(parent, 'compile-'));
  try {
    for (const name of [...headers, ...base.translationUnits]) {
      mkdirSync(dirname(join(stage, name)), {recursive: true});
      copyFileSync(join(normal, name), join(stage, name));
    }
    // CMake may build below a checkout. Never let Git use its root or index.
    const env = {...process.env, GIT_CEILING_DIRECTORIES: dirname(stage)};
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index',
      '--ignore-space-change', '--whitespace=nowarn', '-'], {cwd: stage, input: overlay, env});
    const headerPatch = overlay.split(/(?=^--- a\/src\/)/m).filter(s => /^--- a\/[^\n]+\.hpp\n/.test(s)).join('');
    return {stage, overlay, headerPatch, patchedUnits: projected.filter(name => name.endsWith('.cpp'))};
  } catch (error) {
    rmSync(stage, {recursive: true, force: true});
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {stage} = projectCoopCore(describeCoreInputs(), resolve(process.argv[2]));
  process.stdout.write(stage);
}
