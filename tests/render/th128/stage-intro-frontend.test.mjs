import {gameArchive} from '../../th128/archive.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {bootPlay} from '../../runtime/th128/play.mjs';

const {stageLogoRecord:logoRecord,stageIntroTrackNumber:trackNumber,installStageIntro:install,stageIntroDrawFailure:drawFailure}
  =await bootPlay({expose:['stageLogoRecord','stageIntroTrackNumber','installStageIntro','stageIntroDrawFailure']});

test('actual frontend stage logo loader binds selected logo, variant base, bank30 texture and native load', async()=>{
  const bytes=process.env.TH128_TEST_ARCHIVE ? gameArchive().read('logo_a1_1.anm') : Uint8Array.of(0x41,0x4e,0x4d);
  const metadata={entries:[{}],provenance:{name:'logo_a1_1.anm',bytes:bytes.length,
    sha256:Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')}};
  await assert.rejects(install({id:1,logo:'logo_a1_1.anm'},null,null,async()=>metadata,async()=>new Uint8Array(3)), /checksum/);
  const record=logoRecord({id:1,logo:'logo_a1_1.anm',background:'st_a1_1.std'});
  assert.deepEqual(record,{id:1,logo:'logo_a1_1.anm',metadata:'animations/logo_a1_1.json',bytes:'runtime/logo_a1_1.anm'});
  assert.throws(()=>logoRecord({id:0,logo:'logo_a1_1.anm'}),/canonical stage id/);
  assert.throws(()=>logoRecord({id:1,logo:'st_a1_1.std'}),/canonical stage id/);
  const calls=[];let nextPointer=1000;
  const module={
    _th128_world_load_stage_intro(id,logoPointer,logoLength,dataPointer,size){
      calls.push({id,logoPointer,logoLength,dataPointer,size});return 1;
    },
    _free(pointer){calls.push({freed:pointer});},
    UTF8ToString(){return '';}
  };
  const renderer={async loadBank(bank,meta,assetBase,{signal}){calls.push({bank,meta,assetBase,signal});}};
  const memory=value=>{const pointer=nextPointer;nextPointer+=Math.max(1,value.length);return pointer;};
  const result=await install({id:1,logo:'logo_a1_1.anm'},module,renderer,async name=>{
    assert.equal(name,'animations/logo_a1_1.json');return metadata;
  },async name=>{
    assert.equal(name,'runtime/logo_a1_1.anm');return bytes;
  },memory,'/assets/generations/test/zh/',{aborted:false});
  assert.equal(result.logo,'logo_a1_1.anm');
  const bank=calls.find(call=>call.bank===30);
  assert.ok(bank&&bank.assetBase==='/assets/generations/test/zh/'&&bank.meta===metadata);
  const native=calls.find(call=>call.id===1);
  assert.ok(native&&native.logoLength===13&&native.size===bytes.length);
  assert.equal(calls.filter(call=>Object.hasOwn(call,'freed')).length,2);
});

test('actual caption binding uses first/boss roles once and checksums are not bypassed',async()=>{
  assert.equal(trackNumber('th128_02.wav'),2);
  assert.equal(trackNumber('th128_00.wav'),0);
  assert.equal(trackNumber('bad.wav'),-1);
  const calls=[];
  const state={stageIntroLoaded:true,stageIntroCaptionKey:'',module:{_th128_world_track_caption(track,role){
    calls.push([track,role]);return true;
  },UTF8ToString(){return '';}}};
  const page=await bootPlay({expose:['stageIntroCaption']});
  Object.assign(page.state,state);
  const caption=page.stageIntroCaption;
  assert.equal(caption('th128_00.wav',0),true);
  assert.equal(caption('th128_00.wav',0),true);
  assert.deepEqual(calls,[[0,0]]);
  assert.equal(caption('th128_02.wav',1),true);
  assert.deepEqual(calls,[[0,0],[2,1]]);
  assert.equal(drawFailure({_th128_world_stage_intro_draw_error:()=>1,UTF8ToString:()=> 'sticky logo draw failure'}),'sticky logo draw failure');
  assert.equal(drawFailure({}), '');
  const switches=[],captions=[],heard=[];
  const record=async track=>{heard.push(track);};
  const musicState={stageSelection:{stage:{music:['th128_00.wav','th128_02.wav']}},stageIntroLoaded:true,
    messageMusicSerial:0,stageMusic:{switchTo(track){switches.push(track);}}};
  const syncCaption=(track,role)=>{captions.push([track,role]);};
  const music=await bootPlay({expose:['syncGameplayMusicState'],replace:{stageIntroCaption:syncCaption,recordOwnedHeardTrack:record,error:assert.fail}});
  Object.assign(music.state,musicState);
  music.syncGameplayMusicState({musicSerial:7});
  music.syncGameplayMusicState({musicSerial:7});
  assert.deepEqual(switches,['th128_02.wav']);
  assert.deepEqual(captions,[['th128_02.wav',1]]);
  music.syncGameplayMusicState({musicSerial:8});
  assert.deepEqual(switches,['th128_02.wav','th128_02.wav']);
  assert.deepEqual(heard,switches);
});
