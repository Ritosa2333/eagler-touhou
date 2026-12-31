import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';

const repo = resolve(import.meta.dirname, '../..');
const game = 'ports/thsss';
const card = 'artwork/thsss-card.webp';
const wasm = 'THSSS.Browser.wasm';
const loader = 'THSSS.Browser.js';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => readFileSync(path, 'utf8');
const write = (path, contents) => {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, contents);
};

function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), 'thsss-test-'));
  t.after(() => rmSync(root, {recursive: true, force: true, maxRetries: 3}));
  const port = resolve(root, game);
  const publish = resolve(root, 'publish');
  const output = resolve(port, 'build-eagler');
  const assets = resolve(port, 'THSSS.Browser/wwwroot/assets');
  const content = resolve(port, 'content', card);
  const host = resolve(root, 'games/host-artwork/thsss-card.webp');
  for (const name of ['scripts', 'THSSS.Browser/stage-eagler-runtime.mjs', 'THSSS.Browser/wwwroot']) {
    cpSync(resolve(repo, game, name), resolve(port, name), {
      recursive: true, filter: source => source !== resolve(repo, game, 'THSSS.Browser/wwwroot/assets'),
    });
  }
  for (const helper of ['common/browser/local-replay.mjs', 'common/browser/ordinary-frame.mjs', 'tools/build/install-runtime.mjs']) {
    cpSync(resolve(repo, helper), resolve(root, helper));
  }
  symlinkSync(resolve(repo, 'launcher/node_modules'), resolve(root, 'node_modules'), 'junction');
  write(resolve(port, 'README/thsss-card.webp'), 'cover');
  write(resolve(publish, wasm), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]));
  write(resolve(publish, loader), 'let nodeCrypto = require("node:crypto");\n' +
    'function createThsssModule() {return "THSSS.Browser.wasm"}\nexport default createThsssModule;');
  function run(args, destination, {fail, skipAssets = false, preload} = {}) {
    const result = spawnSync(process.execPath, [...(preload ? ['--import', preload] : []), ...args], {
      cwd: port, encoding: 'utf8', env: {...process.env, THSSS_PUBLISH_DIR: publish,
        EAGLER_RUNTIME_OUTPUT: destination, EAGLER_THSSS_SKIP_ASSETS: skipAssets ? '1' : '0'},
    });
    assert.ifError(result.error);
    if (fail) {
      assert.notEqual(result.status, 0, result.stdout);
      assert.match(result.stderr, fail);
    } else assert.equal(result.status, 0, result.stderr);
  }
  const stage = (dest = output, options) => run(['THSSS.Browser/stage-eagler-runtime.mjs'], dest, options);
  const link = (dest, options) => run(['scripts/link-runtime.mjs', ...(dest ? [dest] : [])], output, options);
  return {root, port, publish, output, assets, content, host, stage, link};
}

test('thsss input receipt includes the builder and card and excludes local and test files', () => {
  const port = resolve(repo, game);
  const result = spawnSync(process.execPath, ['scripts/build-eagler.mjs', '--print-inputs'],
    {cwd: port, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  assert.equal(result.status, 0, result.stderr);
  const {inputs} = JSON.parse(result.stdout);
  for (const name of ['scripts/build-eagler.mjs', 'THSSS.Browser/stage-eagler-runtime.mjs', 'scripts/runtime-directory.mjs',
    'README/thsss-card.webp', '../../tools/build/install-runtime.mjs', '../../common/browser/local-replay.mjs',
    '../../common/browser/ordinary-frame.mjs']) {
    assert.equal(inputs[name]?.sha256, sha256(readFileSync(resolve(port, name))), name);
  }
  assert.equal(inputs['scripts/link-runtime.mjs'], undefined);
  assert.ok(!Object.keys(inputs).some(name => name.includes('/tests/')));
});

test('failed thsss staging preserves the previous verified runtime and supports retry', t => {
  const {stage, publish, output} = fixture(t);
  stage();
  const receipt = resolve(output, 'runtime-files.json');
  const previous = read(receipt);
  const shell = resolve(output, 'shell.mjs');
  assert.equal(sha256(readFileSync(shell)), JSON.parse(previous).files['shell.mjs'].sha256);
  const script = resolve(publish, loader);
  const original = read(script);
  write(script, 'invalid');
  stage(output, {fail: /ES module loader/});
  assert.equal(read(receipt), previous);
  assert.equal(sha256(readFileSync(shell)), JSON.parse(previous).files['shell.mjs'].sha256);
  write(script, original);
  stage();
  assert.equal(read(receipt), previous);
  write(resolve(output, 'private.txt'), 'keep');
  stage(output, {fail: /private.txt/});
  assert.equal(read(resolve(output, 'private.txt')), 'keep');
});

test('thsss refuses aliased inputs and never replaces a linked output or a private directory', t => {
  const {root, stage, publish, output} = fixture(t);
  symlinkSync(publish, resolve(root, 'also-publish'), 'junction');
  stage(resolve(root, 'also-publish/nested'), {fail: /overlap/i});
  assert.ok(!existsSync(resolve(publish, 'nested')));
  stage(publish, {fail: /overlap/i});
  assert.ok(existsSync(resolve(publish, wasm)));
  const external = resolve(root, 'external');
  write(resolve(external, 'private.txt'), 'keep');
  symlinkSync(external, output, 'junction');
  stage(output, {fail: /link|overlap/i});
  assert.equal(realpathSync(output), realpathSync(external));
  unlinkSync(output);
  stage(external, {fail: /private|unmanaged/i});
  assert.equal(read(resolve(external, 'private.txt')), 'keep');
});

test('thsss candidate skips local assets, standalone keeps its data links and existing cover', t => {
  const {stage, output, assets} = fixture(t);
  write(resolve(assets, 'thsss.dat'), 'source');
  write(resolve(assets, card), 'my cover');
  mkdirSync(resolve(assets, 'BGM'));
  stage(output, {skipAssets: true});
  assert.equal(read(resolve(assets, card)), 'my cover');
  assert.ok(!existsSync(resolve(output, 'assets')));
  stage();
  stage();
  assert.equal(read(resolve(assets, card)), 'my cover');
  assert.equal(read(resolve(output, card)), 'cover');
  assert.equal(read(resolve(output, 'assets/thsss.dat')), 'source');
  assert.equal(realpathSync(resolve(output, 'assets/BGM')), realpathSync(resolve(assets, 'BGM')));
  assert.ok(!read(resolve(output, 'runtime-files.json')).includes('assets/'));
});

test('thsss local linking preflights all destinations and follows a new runtime together', t => {
  const {root, stage, output, host, content, link} = fixture(t);
  const one = resolve(root, 'one');
  const two = resolve(root, 'two');
  stage(one);
  stage(two);
  write(host, 'custom');
  link(one, {fail: /thsss-card.webp/});
  assert.equal(read(host), 'custom');
  assert.ok(!existsSync(output) && !existsSync(content));
  unlinkSync(host);
  write(resolve(output, 'save.dat'), 'private');
  link(one, {fail: /build-eagler/});
  assert.equal(read(resolve(output, 'save.dat')), 'private');
  rmSync(output, {recursive: true});
  link(one);
  link();
  link(output);
  assert.equal(realpathSync(output), realpathSync(one));
  link(two);
  for (const path of [content, host]) {
    assert.ok(lstatSync(path).isSymbolicLink());
    assert.equal(realpathSync(path), realpathSync(resolve(two, card)));
  }
  unlinkSync(resolve(one, 'thsss.html'));
  link(one, {fail: /thsss.html/});
  assert.equal(realpathSync(output), realpathSync(two));
});

// Fail at the last rename, after the old path has already moved aside.
function failOnce(root, destination) {
  const preload = resolve(root, 'busy.mjs');
  write(preload, [
    'import fs from "node:fs";',
    'import {syncBuiltinESMExports} from "node:module";',
    'import {basename} from "node:path";',
    'const rename = fs.renameSync;',
    'fs.renameSync = (from, to) => {',
    '  if (to === ' + JSON.stringify(destination) + ' && basename(from) === "next") throw Error("busy destination");',
    '  return rename(from, to);',
    '};',
    'syncBuiltinESMExports();',
  ].join('\n'));
  return {fail: /busy destination/, preload: pathToFileURL(preload).href};
}

test('a final rename error restores both staged files and the complete set of links', t => {
  const {root, publish, stage, output, host, content, link} = fixture(t);
  const one = resolve(root, 'one');
  const two = resolve(root, 'two');
  stage(one);
  const previous = read(resolve(one, 'runtime-files.json'));
  const path = resolve(publish, loader);
  write(path, read(path).replace('return "', 'return "new code '));
  stage(one, failOnce(root, one));
  assert.equal(read(resolve(one, 'runtime-files.json')), previous);
  stage(two);
  assert.notEqual(read(resolve(two, 'runtime-files.json')), previous);
  link(one);
  link(two, failOnce(root, host));
  assert.equal(realpathSync(output), realpathSync(one));
  for (const cover of [host, content]) assert.equal(realpathSync(cover), realpathSync(resolve(one, card)));
  link(two);
  assert.equal(realpathSync(output), realpathSync(two));
  assert.equal(realpathSync(host), realpathSync(resolve(two, card)));
});

test('a linked parent cannot redirect a thsss cover into someone else’s content', t => {
  const {stage, root, output, port, link, host} = fixture(t);
  const data = resolve(root, 'external');
  mkdirSync(data);
  symlinkSync(data, resolve(port, 'content'), 'junction');
  stage();
  link(undefined, {fail: /linked parent/});
  assert.ok(!existsSync(resolve(data, card)));
  assert.ok(!existsSync(host));
  assert.ok(!lstatSync(output).isSymbolicLink());
});
