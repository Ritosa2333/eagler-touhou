import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {globSync, readFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';

const repo = resolve(import.meta.dirname, '../../..');
const files = patterns => globSync(patterns, {cwd: repo});
const read = path => readFileSync(resolve(repo, path), 'utf8');

test('startup shells load the generated module or embed the current wordmark', () => {
  const targets = [];
  const modules = new Set(files(['ports/*/site/startup-branding.mjs', 'ports/*/web/sdl-runtime/startup-branding.mjs']));
  for (const path of files(['ports/*/site/game-sdl.mjs', 'ports/*/web/sdl-runtime/{shell,managed}.mjs'])) {
    const source = read(path);
    if (!source.includes('./startup-branding.mjs')) continue;
    assert.match(source, /await\s+installStartupBranding\s*\(/, path);
    const module = join(dirname(path), 'startup-branding.mjs');
    modules.delete(module);
    if (!read(module).includes('eagler-common/browser/startup-developers.mjs')) targets.push(module);
  }
  assert.deepEqual([...modules], [], 'unreferenced startup modules');
  for (const path of files('ports/*/resources/shell.html')) {
    const source = read(path);
    if (!source.includes('installStartupBranding')) continue;
    assert.match(source, /await\s+installStartupBranding\s*\(/, path);
    assert.match(source, /BEGIN GENERATED STARTUP BRANDING/, path);
    targets.push(path);
  }
  execFileSync(process.execPath, ['common/tools/sync-startup-branding.mjs', '--check', ...targets], {cwd: repo});
});

test('generated startup headers have a renderer that loads the credits', () => {
  for (const header of files('ports/*/portable/sdl/StartupBranding.hpp')) {
    const game = resolve(repo, dirname(header), '../..');
    const sources = globSync('web/cpp/sdl/*.cpp', {cwd: game});
    assert.ok(sources.some(file => {
      const source = read(resolve(game, file));
      return source.includes('StartupBranding.hpp') && source.includes('startup_branding::load(');
    }), header);
  }
});
