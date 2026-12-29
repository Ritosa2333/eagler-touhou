import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sdlProgramFiles} from '../contracts/product-catalog.mjs';
import {inspectSdlRuntime} from '../contracts/sdl-runtime-identity.mjs';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function readSdlBuild(root, buildRoot, game, profile, labExports) {
  const build = JSON.parse(readFileSync(resolve(buildRoot, 'build.json'), 'utf8'));
  const normal = profile === 'sdl3' || profile === 'presentation-lab';
  const diagnostic = profile === 'presentation-lab' || profile === 'multiplayer-fixtures';
  const variant = profile === 'multiplayer-fixtures' && game === 'th08' ? profile
    : normal ? 'normal' : 'multiplayer';
  if (build.game !== game || build.profile !== profile || build.diagnostic !== diagnostic ||
      (build.variant ?? 'normal') !== variant) {
    throw Error(game + ': Build profile or variant does not match requested package');
  }
  if (!Number.isFinite(Date.parse(build.builtAt))) throw Error('Rebuild Runtime with build timestamp');
  const sources = Object.keys(build.sourceFiles ?? {});
  const fixtureEntries = sources.filter(path => path.endsWith('/FixtureExports.cpp'));
  const expectedFixtures = profile === 'multiplayer-fixtures'
    ? fixtureEntries.length === 1 && fixtureEntries[0] === `../../tests/${game}/multiplayer/FixtureExports.cpp`
    : fixtureEntries.length === 0;
  if (!sources.some(name => name.startsWith('web/cpp/game/')) || !expectedFixtures) {
    throw Error(game + ': Build manifest is missing its source identity inventory or has the wrong fixture sources');
  }
  const {program, wasm, loader} = readSdlArtifacts(root, buildRoot, game, build);
  const binary = inspectSdlRuntime(wasm, game, profile, build.features, labExports);
  const declared = new Set((build.exports ?? []).map(entry => entry.name));
  if (declared.size !== binary.names.length || binary.names.some(name => !declared.has(name))) {
    throw Error(game + ': Build manifest export inventory does not match WASM');
  }
  return {build, program, wasm, loader, binary};
}

// Diagnostics recheck the same build before and after a run without compiling Wasm again.
export function readSdlArtifacts(root, buildRoot, game, build) {
  if (build.game !== game) throw Error(game + ': Wrong SDL build');
  for (const name of Object.keys(build.sourceFiles)) {
    if (sha256(readFileSync(resolve(root, name))) !== build.sourceFiles[name]) {
      throw Error('Rebuild modified source: ' + name);
    }
  }
  const program = sdlProgramFiles(game);
  const wasm = readFileSync(resolve(buildRoot, program.wasm));
  const loader = readFileSync(resolve(buildRoot, program.loader));
  if (sha256(wasm) !== build.sha256 || sha256(loader) !== build.loaderSha256) {
    throw Error(game + ': Build identity mismatch');
  }
  return {program, wasm, loader};
}
