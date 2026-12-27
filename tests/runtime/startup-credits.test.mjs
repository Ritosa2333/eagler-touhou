import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {syncStartupDevelopers} from '../../common/tools/sync-startup-developers.mjs';

const script = 'web/sdl-runtime/startup-branding.mjs';
const header = 'portable/sdl/StartupBranding.hpp';
const consumer = "import {installStartupBranding} from './startup-branding.mjs';\nawait installStartupBranding(core, {builtAt});";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'startup-credits-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const path = name => join(root, 'ports/sample', name);
  const write = (name, text) => {
    mkdirSync(dirname(path(name)), {recursive: true});
    writeFileSync(path(name), text);
  };
  const sync = (check, allPorts = true) => syncStartupDevelopers([{game: 'sample', directory: 'ports/sample'}], {root, check, allPorts});
  return {path, write, sync};
}

test('startup scripts and renderer headers can be generated from their consumers alone', t => {
  const {path, write, sync} = fixture(t);
  write('web/sdl-runtime/shell.mjs', consumer.replaceAll('\n', '\r\n'));
  write('web/cpp/sdl/Renderer.cpp', '#include "StartupBranding.hpp"');
  sync(false);
  for (const [file, source, caller] of [
    [script, 'startup-developers.mjs', 'shell.mjs'],
    [header, 'StartupBranding.hpp', 'Renderer.cpp'],
  ]) {
    const template = readFileSync(new URL('../../common/browser/' + source, import.meta.url), 'utf8');
    const original = readFileSync(path(file), 'utf8');
    assert.ok(original.replaceAll('\r\n', '\n').endsWith(template.replaceAll('\r\n', '\n')), file);
    assert.equal(original.includes('\r\n'), file === script);
    const reportsConsumer = error => error.message.includes(file.split('/').at(-1)) && error.message.includes(caller);
    unlinkSync(path(file));
    assert.throws(() => sync(true), reportsConsumer);
    assert.ok(!existsSync(path(file)));
    sync(false);
    assert.equal(readFileSync(path(file), 'utf8'), original);
    write(file, 'outdated');
    assert.throws(() => sync(true), reportsConsumer);
    sync(false);
    assert.equal(readFileSync(path(file), 'utf8'), original);
    utimesSync(path(file), 1, 1);
    sync(false);
    assert.equal(statSync(path(file)).mtimeMs, 1000);
  }
  sync(true);
});

test('a site can use just the timestamp module and a themed shell keeps its own artwork', t => {
  const {path, write, sync} = fixture(t);
  write('site/game-sdl.mjs', consumer);
  write('web/sdl-runtime/managed.mjs', consumer.replace('{builtAt}', '{builtAt, theme: colors}'));
  write(script, 'other generator');
  sync(false);
  sync(true);
  assert.ok(existsSync(path('site/startup-branding.mjs')));
  assert.ok(!existsSync(path(header)));
  assert.equal(readFileSync(path(script), 'utf8'), 'other generator');
});

test('retired copies are reported without removal even after a product leaves the build', t => {
  const {path, write, sync} = fixture(t);
  write('web/sdl-runtime/shell.mjs', consumer);
  sync(false);
  const stale = '../retired/' + script;
  const original = readFileSync(path(script), 'utf8');
  write(stale, original);
  sync(true, false);
  for (const check of [true, false]) {
    assert.throws(() => sync(check), /retired/);
    assert.equal(readFileSync(path(stale), 'utf8'), original);
  }
});
