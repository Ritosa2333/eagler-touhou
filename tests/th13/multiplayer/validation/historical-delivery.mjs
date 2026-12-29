import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {assertRuntimeBuildBinding, evaluateRequiredAcceptance} from './formal-required-acceptance.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
import {assertBuildDelivery} from './formal-delivery.mjs';

const root='/work/artifacts/mp-autonomous-formal-20261112';
const network13=root+'/lunatic-rtc-4x-network-13/formal-smoke-progress.json';
const normal14=root+'/lunatic-rtc-4x-14/formal-smoke-progress.json';

test('real network13 mismatched build is rejected and normal14 delivery matches', async () => {
  const bad=JSON.parse(await readFile(network13,'utf8'));
  const good=JSON.parse(await readFile(normal14,'utf8'));
  const expectedBad=bad.expectedFiles.find(file=>file.name==='th13-sdl.wasm');
  const deliveredBad=bad.delivery.filter(row=>new URL(row.url).pathname.endsWith('/th13-sdl.wasm'));
  assert.equal(expectedBad.sha256,'686ba546bfee3342f2c93a46fd402e4e342ce3a9707abd974d42ca7d788d6bff');
  assert.equal(deliveredBad.length,3);
  assert(deliveredBad.every(row=>row.sha256==='e04eb01fbce6833d78d63978a122d15cd64dd179198e1c256a9bcb473c63f1b0'));
  assert.throws(()=>assertBuildDelivery({expectedFiles:bad.expectedFiles,delivery:bad.delivery,playerCount:3}),/Seat 0: delivered th13-sdl.mjs hash/);
  const mjs=bad.delivery.find(row=>row.seat===0 && new URL(row.url).pathname.endsWith('/th13-sdl.mjs'));
  const expectedWithObservedLoader=bad.expectedFiles.map(file=>file.name==='th13-sdl.mjs'?{...file,bytes:mjs.bytes,sha256:mjs.sha256}:file);
  assert.throws(()=>assertBuildDelivery({expectedFiles:expectedWithObservedLoader,delivery:bad.delivery,playerCount:3}),/Seat 0: delivered th13-sdl.wasm size/);
  assert.equal(good.expectedFiles.find(file=>file.name==='th13-sdl.wasm').sha256,'50182ec36e5d85150514079542ebf0e5aaed9459c1d87738484260493c64e8e5');
  assert.equal(assertBuildDelivery({expectedFiles:good.expectedFiles,delivery:good.delivery,playerCount:3}).passed,true);
});

const base='/work/artifacts/delivery-start-browser-20261112';
const build='/work/artifacts/work-observer-mp-zero-interpolation-20261112/build.json';
const fixtureBuild='/work/eagler-touhou/ports/th13-mp/web/artifacts/hud-fixture-20261112/build.json';
const sourceRoot='/work/eagler-touhou/ports/th13-mp/';
const historicalRoot='/work/artifacts/mp-hud-framebuffer-20261112/background-fixture/';
const historicalSources=[
  ...['GameHud.cpp','GameHud.hpp','GameHudDraw.cpp','GameHudFrame.cpp','RunScene.cpp','RunScene.hpp',
    'AnmDrawSchedule.cpp','AnmDrawSchedule.hpp','HudDrawData.hpp','AnmRenderer.cpp','AnmCoordinates.cpp',
    'AnmResource.cpp','AsciiText.cpp','AsciiFrame.cpp','SessionState.hpp'].map(name=>'web/cpp/game/'+name),
  'portable/sdl/Renderer.cpp','portable/sdl/Shaders.hpp','portable/sdl/UnormBlendProfile.hpp',
  'web/cpp/sdl/Application.cpp',
];
async function historicalReadBytes(path) {
  const original=String(path), relative=original.startsWith(sourceRoot) ? original.slice(sourceRoot.length) : null;
  if (!historicalSources.includes(relative)) return readFile(path);
  const manifest=JSON.parse(await readFile(fixtureBuild,'utf8'));
  const bytes=await readFile(historicalRoot+relative);
  assert.equal(sha(bytes),manifest.sourceFiles?.[original],`historical source hash: ${relative}`);
  return bytes;
}
async function realInput() {
  const runtimeManifestBytes=await readFile(build);
  const formalReport=JSON.parse(await readFile(base+'/positive-01/formal-smoke.json','utf8'));
  Object.assign(formalReport,{playerCount:2,frameGuids:['frame-1','frame-2'],documentEpochs:[2,2],
    runtimeBuild:{path:'runtime-build.json',sha256:sha(runtimeManifestBytes)},
    deliveryBoundary:{closed:true,settled:true,pendingRequests:0,pendingBodies:0}});
  return {runtimeManifestBytes,formalReport};
}
function changeManifest(input, edit) {
  const changed=JSON.parse(input.runtimeManifestBytes.toString());edit(changed);
  const bytes=Buffer.from(JSON.stringify(changed));
  return {...input,runtimeManifestBytes:bytes,formalReport:{...input.formalReport,
    runtimeBuild:{path:'runtime-build.json',sha256:sha(bytes)}}};
}

test('real captured delivery binds retained f927 manifest; HUD fixture remains bounded', async()=>{
  const input=await realInput();const binding=assertRuntimeBuildBinding({expectedFiles:input.formalReport.expectedFiles,runtimeManifestBytes:input.runtimeManifestBytes});
  assert.equal(binding.manifest.sha256,'f9274f8d78fa868b3de7ccd2bf69626b2ec64c30acc891afac425444cac5bd47');
  const current=await evaluateRequiredAcceptance(input);
  assert.equal(current.runtime.status,'PASS',current.runtime.reason);
  assert.equal(current.hud.status,'BLOCKED');
  assert.match(current.hud.reason,/HUD fixture\/runtime source mismatch/);
  const result=await evaluateRequiredAcceptance({...input,readBytes:historicalReadBytes});
  assert.equal(result.runtime.status,'PASS',result.runtime.reason);
  assert.equal(result.hud.status,'PASS',result.hud.reason);
  assert.match(result.hud.scope,/not whole-program equivalence/);
  assert.equal(result.original.status,'BLOCKED');assert.equal(result.pixel.status,'BLOCKED');
  assert.equal(result.coverage.status,'BLOCKED');assert.equal(result.tool.status,'NOT_EVALUATED');
  assert.equal(result.determinism.status,'NOT_EVALUATED');assert.equal(result.passed,false);
});

test('runtime source, compiler and evidence source changes reject HUD qualification', async()=>{
  const input={...await realInput(),readBytes:historicalReadBytes};
  assert.equal((await evaluateRequiredAcceptance(input)).hud.status,'PASS','historical control must qualify');
  for(const edit of [m=>{const p=Object.keys(m.sourceFiles).find(p=>p.endsWith('/GameHud.cpp'));m.sourceFiles[p]='0'.repeat(64)},
    m=>m.flags.push('-DUNRELATED_VARIANT'),m=>m.toolchain.emccSha256='0'.repeat(64)]) {
    const result=await evaluateRequiredAcceptance(changeManifest(input,edit));
    assert.equal(result.runtime.status,'PASS');assert.equal(result.hud.status,'BLOCKED');
  }
  const result=await evaluateRequiredAcceptance({...input,readBytes:async path=>{
    const bytes=await historicalReadBytes(path);
    return String(path).endsWith('/web/cpp/game/GameHud.cpp') ? Buffer.concat([bytes,Buffer.from('changed')]) : bytes;
  }});
  assert.equal(result.runtime.status,'PASS');assert.equal(result.hud.status,'BLOCKED');
});
