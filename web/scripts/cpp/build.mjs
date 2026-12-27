import {existsSync, rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const out = resolve(process.env.TH11_CORE_TEST_OUTPUT || resolve(import.meta.dirname, '../../artifacts/cpp'));
const wasm = resolve(out, 'game-core-test.wasm');
const report = resolve(out, 'game-core-test-build.json');
for (const file of [wasm, report]) rmSync(file, {force: true});

const tool = 'tools/build/wasi-comparison.mjs';
const root = resolve(import.meta.dirname, '../../../../..');
const workspace = existsSync(resolve(root, tool)) ? root : process.env.EAGLER_WORKSPACE;
if (!workspace) throw new Error('Set EAGLER_WORKSPACE to the checkout containing ' + tool);
const {buildComparison} = await import(pathToFileURL(resolve(workspace, tool)));

await buildComparison(import.meta.filename, {
  wasm, report,
  game: 'th11',
  reportSharedHeaders: true,
});
