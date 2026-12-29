import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runtimeScriptReferences} from '../../../../launcher/lib/runtime-generations.mjs';
import {importProjection} from './import-projection.mjs';
import {projectEmscriptenWebLoader,projectLocalOnlineDiscovery,projectManagedProgramIndex} from '../../../../ports/th128-mp/tools/project-browser-programs.mjs';

const probe='globalThis.process?.versions?.node&&globalThis.process?.type!="renderer"';
const guard='if(ENVIRONMENT_IS_NODE){const{createRequire}=await import("module");var require=createRequire(import.meta.url)}';
const loader=(initializer=probe,body=guard)=>`async function Module(){var ENVIRONMENT_IS_NODE=${initializer};${body}return {node:ENVIRONMENT_IS_NODE,require:typeof require}}export default Module;`;

test('local browser projection removes the pinned Node bootstrap even with a real Node global',async()=>{
  const code=projectEmscriptenWebLoader(loader());
  assert.deepEqual(runtimeScriptReferences(code), []);
  const {default:factory}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  assert.deepEqual(await factory(),{node:false,require:'undefined'});
});

test('unrecognized Node initialization or side effects are rejected instead of being deleted',()=>{
  for(const source of [loader('true'),loader(probe,guard.replace('var require=','sideEffect();var require=')),
    loader(probe,guard+guard),loader().replace('export default Module','export default other')])
    assert.throws(()=>projectEmscriptenWebLoader(source),/Unrecognized Emscripten/);
});

test('local resource discovery stays offline and respects cancellation', async () => {
  const file = new URL('../../../../ports/th128/site/runtime/online-resources.mjs',import.meta.url);
  const source = await readFile(file,'utf8');
  const launcher = await readFile(new URL('../../../../ports/th128/tools/launcher-local-resources.mjs',import.meta.url),'utf8');
  assert.equal(projectLocalOnlineDiscovery(launcher),launcher);
  const projected = await importProjection(file.href + '?local', projectLocalOnlineDiscovery(source));
  const fetchImpl = () => assert.fail('local mode attempted online discovery');
  assert.equal(await projected.readOnlineDeployment({fetchImpl}), null);
  await assert.rejects(projected.readOnlineDeployment({fetchImpl, isCurrent: () => false}), {name:'AbortError'});
  await assert.rejects(projected.loadOnlineResources(null, {fetchImpl}), /Invalid TH128 online deployment/);
  assert.throws(() => projectLocalOnlineDiscovery('export async function readOnlineDeployment(){}'),/Unrecognized/);
});

test('the projected program requests its own index and rejects a different room generation before fetching', async () => {
  const source = await readFile(new URL('../../../../ports/th128-mp/runtime/managed-program.mjs', import.meta.url),'utf8');
  const projected = projectManagedProgramIndex(source);
  const base = 'https://test.invalid/runtime/th128/multiplayer/' + 'a'.repeat(64) + '/';
  const page = base + 'th128.html?runtimeVariant=multiplayer&managedData=1';
  const url = base + 'ports/th128-mp/runtime/managed-program.mjs';
  assert.ok(runtimeScriptReferences(projected).some(row =>
    row.kind === 'URL' && new URL(row.specifier, url).href === base + 'runtime/program.json'));
  const {readManagedProgram} = await importProjection(url, projected);
  const calls = [];
  const fetchImpl = url => {
    calls.push(url.href);
    return Response.json({});
  };
  await assert.rejects(readManagedProgram(page, {fetchImpl}), /Invalid TH128 multiplayer program manifest/);
  await assert.rejects(readManagedProgram(page.replace('a'.repeat(64), 'b'.repeat(64)), {fetchImpl}), /outside the owned generation/);
  assert.deepEqual(calls, [base + 'runtime/program.json']);
  assert.throws(() => projectManagedProgramIndex(projected), /Unrecognized/);
});
