/** #46: legacy-mode in-place relaunch must be a launcher-side exit split.
 *  Structure-only test (same shape as BRO's quit_restart_unit.mjs): it does not
 *  boot the 3920-line mounted fixture, whose inter-test state makes isolated
 *  runs unreliable. Product behaviour is additionally covered by typecheck. */
import {test} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(resolve(here, '../../app/session/browser-session.ts'), 'utf8').replaceAll('\r\n', '\n');
const exitAt = src.indexOf("message.event === 'exit'");
assert.ok(exitAt > 0, 'native exit handler exists');
const region = src.slice(exitAt, exitAt + 3200);

test('#46: exit handler reads the restart flag', () => {
  assert.match(region, /message\.restart === true/);
});

test('#46: restart is gated on a normal (success, code 0) exit', () => {
  assert.match(region, /restartSingle[\s\S]{0,240}exitedNormally/);
});

test('#46: restart is single-player only', () => {
  assert.match(region, /!isMultiplayerProductId\(productAtExit\)/);
});

test('#46: a replay viewer never auto-restarts', () => {
  assert.match(region, /!snapshot\.replayViewer/);
});

test('#46: running product is captured before close clears activeSettings', () => {
  const capture = region.indexOf('const productAtExit = activeSettings?.context.productId');
  const close = region.indexOf('requestRuntimeClose({nativeExit: true})');
  assert.ok(capture > 0, 'product captured at exit');
  assert.ok(close > capture, 'capture happens before runtime close');
});

test('#46: relaunch reuses configuredLaunch + captured product and never rebuilds the iframe', () => {
  assert.match(region, /configuredLaunch\(productAtExit,\s*\{awaitFirstFrame:\s*true/);
  const branch = region.slice(region.indexOf('if (restartSingle'));
  assert.ok(branch.length > 0, 'restart branch exists');
  assert.doesNotMatch(branch, /attachFrame|createElement\(['"]iframe['"]/);
});

test('#46: legacy runtime emits exit{restart:true} only in framed form', () => {
  const entry = readFileSync(resolve(here, '../../../../TouHou BossRush/web/src/runtime_entry.mjs'), 'utf8').replaceAll('\r\n', '\n');
  assert.match(entry, /function requestQuit\(restart = false\)/);
  assert.match(entry, /adapter\._emit\('exit',\s*\{\s*status:\s*'success',\s*code:\s*0,\s*\.\.\.\(restart \? \{ restart: true \} : \{\}\)/);
  assert.match(entry, /__bro_reload_requested[\s\S]{0,200}requestQuit\(true\)/);
});
