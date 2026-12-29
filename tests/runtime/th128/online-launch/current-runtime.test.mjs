import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {SITE_FILES, REQUIRED_ONLINE_FILES} from '../../../../ports/th128/tools/package-online-site.mjs';
import {dependencies} from '../dependencies.mjs';

const site = new URL('../../../../ports/th128/site/', import.meta.url);
function checkGraph(entries, allowed, recursive = false) {
  const pending = new Set(entries);
  for (const file of pending) {
    assert.ok(allowed.has(file), `Missing entry ${file}`);
    const source = readFileSync(new URL(file, site), 'utf8');
    for (const target of dependencies(file, source)) {
      assert.ok(allowed.has(target), `${file} depends on missing ${target}`);
      if (recursive) pending.add(target);
    }
  }
}

test('replay delivery includes all dependencies of the file bridge', () => {
  checkGraph(['runtime/replay-file-bridge.mjs'], new Set(SITE_FILES), true);
});

test('launcher, page and file owners parse and refer to shipped modules', () => {
  checkGraph([
    'play.mjs', 'import-entry.mjs', 'runtime/page-launch-context.mjs',
    'runtime/native-score-file.mjs', 'runtime/music-output.mjs', 'runtime/native-ending-browser-host-v4.mjs',
    'runtime/sound.mjs', 'runtime/launcher-session.mjs',
  ], new Set([...SITE_FILES, ...REQUIRED_ONLINE_FILES]));
});

test('the prepared website closes every literal relative JavaScript import', () => {
  const files = new Set([...SITE_FILES, ...REQUIRED_ONLINE_FILES]);
  checkGraph([...files].filter(file => file.endsWith('.mjs')), files);
});
