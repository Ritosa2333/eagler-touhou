import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runPortTests} from './required-tests.mjs';
import {inspectInputs,root} from './inputs.mjs';
import {selectedSources} from './shared-checks.mjs';

for(const target of selectedSources('immediate-sfx-routing')){
 if(target.game==='th128'){
  const file=target.variant==='multiplayer'?'tests/netplay/th128/presentation/coop-sound.test.mjs':'tests/audio/th128/sound.test.mjs';
  test(`th128 ${target.variant} plays sound through its runtime`,()=>runPortTests(target,[file]));
 }
 test(`${target.game} ${target.variant} compiles its SFX output route`,()=>checkOutput(target));
}

async function checkOutput(target){
 const inputs=inspectInputs(target),owner=resolve(root,target.directory);
 if(target.game==='th143'){
  const {checkTh143Host} = await import('../../tests/th143/web-host.test.mjs');
  assert(inputs.translationUnits.includes('cpp/core/BootRuntime.cpp'));
  checkTh143Host(target.directory,'immediate-sfx-routing');
  return;
 }
 if(target.game==='th128' && target.variant==='multiplayer'){
  assert(inputs.translationUnits.includes('../th128/src/runtime/WorldExports.cpp'));
  const hooks=resolve(owner,'native/CoopSeats.inc');
  assert(inputs.inputFiles.includes(hooks));
  const native=readFileSync(hooks,'utf8'), stage=readFileSync(resolve(owner,'runtime/coop-stage.mjs'),'utf8');
  for(const endpoint of ['th128_coop_sound_count','th128_coop_sound_data']){
   assert(native.includes(endpoint));assert(stage.includes('_'+endpoint));
  }
  return;
 }
 if(target.game==='th128'){
  const native='src/runtime/WorldExports.cpp';
  assert(inputs.translationUnits.includes(native));
  const world=readFileSync(resolve(owner,native),'utf8'),play=readFileSync(resolve(owner,'site/play.mjs'),'utf8');
  for(const endpoint of ['th128_world_sound_begin_window','th128_world_sound_ack_window']){
   assert(world.includes(endpoint));assert(play.includes('_'+endpoint));
  }
  return;
 }
 if(target.game==='th05'){
  assert(inputs.translationUnits.includes('portable/Platform.cpp'));
  const platform=readFileSync(resolve(owner,'portable/Platform.cpp'),'utf8');
  if(target.variant==='multiplayer'){
   assert(inputs.translationUnits.includes('portable/Netplay.cpp'));
   assert.match(platform,/void PlaySound\(int index\)\{if\(coop::QueueSound\(index\)\)return;EM_ASM\(\{Module\.eaglerAudio\?\.sound\(\$0\)/);
   const netplay=readFileSync(resolve(owner,'portable/Netplay.cpp'),'utf8');
   // tests/th05/frame-driver.cpp drives delayed and preloaded input through this route.
   assert.match(netplay,/through\s*=\s*timeline\.Confirmed\(core\)/);
   assert.match(netplay,/through\s*==\s*Netplay::INVALID_FRAME/);
   assert.match(netplay,/it->first\s*<=\s*through/);
   assert.match(netplay,/if\(event.kind==0\)web::PlaySound\(event.index\)/);
   assert.match(netplay,/it=audio.erase\(it\)/);
  }else assert.match(platform,/void PlaySound\(int index\)\{EM_ASM\(\{Module\.eaglerAudio\?\.sound\(\$0\)/);
  const audio=readFileSync(resolve(owner,'web/audio.mjs'),'utf8');
  assert.match(audio,/sfx=createSfx\(ctx\(\),files\)/);assert.match(audio,/sound\(index\).*sfx\?\.trigger\(index\)/);
  assert.match(audio,/pump\(\)\{sfx\?\.pump\(\)/);return;
 }
 const routes=inputs.translationUnits.map(path=>readFileSync(resolve(owner,path),'utf8'))
  .filter(source=>source.includes('#include <eagler/audio/WebSfx.hpp>'));
 assert(routes.length,`${target.directory}: no shared SFX output in compiled sources`);
 assert(routes.some(source=>source.includes('web_sfx::upload(')&&source.includes('web_sfx::play(')),
  `${target.directory}: sound upload and playback must reach shared output`);
 if(target.recipe.kind==='node')
  assert(inputs.inputFiles.includes(resolve(root,'common/include/eagler/audio/WebSfx.hpp')),
   `${target.directory}: WebSfx.hpp must participate in build identity`);
 else assert.match(readFileSync(resolve(owner,'CMakeLists.txt'),'utf8'),/EAGLER_COMMON_ROOT.*\/cmake\/EaglerCommon\.cmake/);
}
