import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const testPath = /\/(?:tests?|__tests__)\/|\/test[_-][^/]+\.|(?:[._-]test|\.spec)\.(?:[cm]?[jt]sx?|py|cpp|c|hpp|h)$/i;
const registration = [
  /^\s*(?:add_test|TEST_CASE|TEST_F|BOOST_AUTO_TEST_CASE)\s*\(/m,
  /^\s*#\s*if\w*\b[^\n]*\b\w*(?:SELF_TEST|UNIT_TEST|MULTIPLAYER_FIXTURES|PRESENTATION_AUDIT)\b/m,
  /['"]node:test['"]|['"]--self-test['"]/,
];

test('game sources leave test registration and scenarios to the root suite', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'ports/'],
    {cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024}).split('\0');
  const issues = [];
  for (const file of files) {
    if (!file || /\/(?:third_party|vendored)\//.test(file)) continue;
    const path = resolve(root, file);
    if (!existsSync(path)) continue;
    if (testPath.test(file)) {
      issues.push(file);
    } else if (/(?:\.(?:[cm]?[jt]s|cpp|c|hpp|h|inc|cmake)|\/CMakeLists\.txt)$/.test(file)) {
      const source = readFileSync(path, 'utf8');
      if (registration.some(pattern => pattern.test(source))) issues.push(file);
    }
  }
  assert.deepEqual(issues, [], 'Move tests and diagnostic hooks to tests/<requirement>/ and exercise the production entry point');
});
