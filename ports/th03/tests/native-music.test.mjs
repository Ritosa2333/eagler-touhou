import test from 'node:test';import assert from 'node:assert/strict';import {createNativeMusic,musicTrack,nativeMusicSource} from '../web/native-music-player.mjs';
import {ManagedContent} from '../web/managed-data.mjs';
const audioBlob=new Blob(['OggS'],{type:'audio/ogg'});
const catalog=tracks=>Response.json({tracks});
const serveTrack=(path,tracks)=>async input=>String(input)==='./bgm/akyu/manifest.json'
 ? catalog(tracks) : (assert.ok(new URL(input).pathname.endsWith(path)),new Response(audioBlob));
const selectTracks={'select-m26':{url:'akyu/02.opus',fullLoop:true}};
test('native cue mapping keeps stage and alternate track identities',()=>{assert.equal(musicTrack(1,0),'op');assert.equal(musicTrack(2,0),'select');assert.equal(musicTrack(3,7),'dec');assert.equal(musicTrack(4,2),'00mm');assert.equal(musicTrack(5,0),'win');});
test('alternate music responds only to song commands and stops cleanly',async()=>{
 const prev={Audio:globalThis.Audio,fetch:globalThis.fetch,location:globalThis.location},instances=[];
 globalThis.Audio=class{constructor(){this.paused=true;instances.push(this);}play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}removeAttribute(){this.src='';}load(){}};
 const root=new URL('../web/',import.meta.url);
 globalThis.location=root;
 globalThis.fetch=(input,init)=>String(input)==='./bgm/akyu/manifest.json'?Promise.resolve(catalog(selectTracks)):prev.fetch(input,init);
 try{
  const content=new ManagedContent(new Blob(),[],'th03');
  const url=URL.createObjectURL(audioBlob);
  const sha256=Buffer.from(await crypto.subtle.digest('SHA-256',await audioBlob.arrayBuffer())).toString('hex');
  try{await content.addResources([{path:'/bgm/akyu/02.ogg',url,bytes:audioBlob.size,sha256}]);}
  finally{URL.revokeObjectURL(url);}
  content.install(globalThis,root);
  const errors=[],m=createNativeMusic({source:'akyu',onError:e=>errors.push(e)});
  m.commands(Uint8Array.from([0,2,0,0,1,2,0,0,8,0,0,0]));
  await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(errors,[]);assert.equal(instances.length,1);
  const src=instances[0].src;assert.match(src,/^blob:/);
  assert.equal(await (await prev.fetch(src)).text(),'OggS');assert.equal(instances[0].paused,false);
  m.commands(Uint8Array.of(1,2,0,0));await new Promise(r=>setTimeout(r,0));
  assert.notEqual(instances[0].src,src);await assert.rejects(()=>prev.fetch(src));
  const next=instances[0].src;
  m.commands(Uint8Array.of(2,0,0,0));assert.equal(instances[0].paused,true);
  await assert.rejects(()=>prev.fetch(next));m.stop();
 }finally{Object.assign(globalThis,prev);delete globalThis.__eaglerPC98Content;}
});
test('original music uses its independent PMD source and resumes after pause',async()=>{
 const calls=[],gain={gain:{value:1},connect(){}},audio={currentTime:0,destination:{},createGain:()=>gain},source={connect(output){assert.equal(output,gain);calls.push('connect');},start(){calls.push('start');},pause(){calls.push('pause');},stop(){calls.push('stop');}};
 const player={async createSource(bytes){calls.push([...bytes]);return source;},dispose(){calls.push('dispose');}};
 const music=createNativeMusic({outputGain:.25,readTrack:id=>{assert.equal(id,'select');return Uint8Array.of(1,2);},preparePmd:async()=>player});
 music.commands(Uint8Array.from([0,2,0,0,1,2,0,0]));music.unlock(audio);await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(calls,[[1,2],'connect','start']);assert.equal(music.playing,true);
 assert.equal(gain.gain.value,.25);
 music.setOutputGain(0);assert.equal(gain.gain.value,0);assert.equal(music.playing,true);
 music.setMasterVolume(50);music.commands(Uint8Array.of(12,0,50,0));
 music.setOutputGain(.5);assert.equal(gain.gain.value,.125);
 assert.deepEqual(calls,[[1,2],'connect','start'],'adjusting gain does not restart the track');
 music.commands(Uint8Array.from([3,0,0,0,4,0,0,0]));assert.deepEqual(calls.slice(-2),['pause','start']);
 music.stop();assert.deepEqual(calls.slice(-2),['stop','dispose']);
});

test('Akyu output gain respects native volumes and cannot lift a fade',async()=>{
 const previous={Audio:globalThis.Audio,fetch:globalThis.fetch},instances=[];
 globalThis.Audio=class{constructor(){instances.push(this);this.paused=true;}play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}removeAttribute(){}load(){}};
 globalThis.fetch=serveTrack('/bgm/akyu/02.ogg',selectTracks);
 try{
  const m=createNativeMusic({source:'akyu',outputGain:.5});m.setMasterVolume(50);m.setMusicVolume(40);
  m.commands(Uint8Array.of(1,2,0,0));await new Promise(r=>setTimeout(r,0));
  const audio=instances[0],src=audio.src;
  assert.ok(Math.abs(audio.volume-.07)<1e-9);
  m.setOutputGain(0);assert.equal(audio.volume,0);assert.equal(audio.paused,false);
  m.commands(Uint8Array.of(12,0,20,0));assert.equal(audio.volume,0);
  m.setOutputGain(.25);assert.ok(Math.abs(audio.volume-.0175)<1e-9);assert.equal(audio.src,src);
  m.commands(Uint8Array.of(5,0,8,0));m.setOutputGain(1);assert.equal(audio.volume,0);
  m.commands(Uint8Array.of(1,2,0,0));await new Promise(r=>setTimeout(r,0));
  assert.ok(Math.abs(audio.volume-.07)<1e-9);
  m.stop();
 }finally{globalThis.Audio=previous.Audio;globalThis.fetch=previous.fetch;}
});

test('silent spectator catch-up preserves the current track without playing skipped tracks',async()=>{
 const calls=[],audio={currentTime:0,destination:{},createGain:()=>({gain:{value:1},connect(){}})};
 const player={async createSource(){return {connect(){},start(){calls.push('start');},pause(){calls.push('pause');},stop(){}};},dispose(){}};
 const music=createNativeMusic({outputEnabled:false,readTrack:id=>{calls.push(id);return Uint8Array.of(1);},preparePmd:async()=>player});
 music.unlock(audio);
 music.commands(Uint8Array.of(1,2,0,0,2,0,0,0,1,3,0,0));
 assert.equal(music.track,'00mm');
 assert.equal(music.playing,false);
 assert.deepEqual(calls,[]);
 music.setOutputEnabled(true);
 await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(calls,['00mm','start']);
 music.setOutputEnabled(false);
 assert.equal(music.playing,false);
 music.setOutputEnabled(true);
 assert.deepEqual(calls,['00mm','start','pause','start']);
 music.stop();
});

test('in-game soundtrack overrides the launcher and switches the current cue in place',async()=>{
 const previous={Audio:globalThis.Audio,fetch:globalThis.fetch},elements=[],pmd=[];
 const turn=()=>new Promise(resolve=>setImmediate(resolve));
 let started;const aplayed=new Promise(resolve=>{started=resolve;});
 globalThis.Audio=class{constructor(){this.paused=true;elements.push(this);}play(){this.paused=false;started();return Promise.resolve();}pause(){this.paused=true;}removeAttribute(){}load(){}};
 globalThis.fetch=serveTrack('/bgm/akyu/01.ogg',{'op-m26':{url:'akyu/01.opus',fullLoop:true}});
 const context={currentTime:0,destination:{},createGain:()=>({gain:{value:1},connect(){}})};
 const music=createNativeMusic({readTrack:id=>{assert.equal(id,'op');return Uint8Array.of(1);},
  preparePmd:async()=>({async createSource(){return {connect(){},start(){pmd.push('start');},stop(){pmd.push('stop');}};},dispose(){}})});
 try{
  assert.equal(nativeMusicSource(0,'akyu'),'akyu');
  music.unlock(context);
  music.commands(Uint8Array.of(1,1,0,0));
  await turn();
  assert.deepEqual(pmd,['start']);
  music.setSource(nativeMusicSource(2,'original'));
  await aplayed;
  assert.deepEqual(pmd,['start','stop']);
  assert.equal(music.track,'op');
  assert.equal(elements[0].paused,false);
  const src=elements[0].src;assert.match(src,/^blob:/);
  music.setSource(nativeMusicSource(1,'akyu'));
  await turn();
  assert.equal(elements[0].paused,true);
  await assert.rejects(()=>previous.fetch(src));
  assert.deepEqual(pmd,['start','stop','start']);
  assert.equal(music.playing,true);
  music.commands(Uint8Array.of(2,0,0,0));
  music.setSource(nativeMusicSource(0,'akyu'));
  await turn();
  assert.equal(music.playing,false,'switching soundtrack does not restart disabled BGM');
 }finally{music.stop();globalThis.Audio=previous.Audio;globalThis.fetch=previous.fetch;}
});

test('a pending Akyu read cannot restart a stopped cue',async()=>{
 const previous=globalThis.fetch,urls=[];
 let resolveTrack,started;
 const pending=new Promise(resolve=>{resolveTrack=resolve;}),startedRead=new Promise(resolve=>{started=resolve;});
 globalThis.fetch=async input=>{
  if(String(input)==='./bgm/akyu/manifest.json')return catalog(selectTracks);
  urls.push(String(input));started();return pending;
 };
 try{
  const errors=[],music=createNativeMusic({source:'akyu',onError:e=>errors.push(e)});
  music.commands(Uint8Array.of(1,2,0,0));await startedRead;
  music.commands(Uint8Array.of(2,0,0,0));resolveTrack(new Response(audioBlob));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(urls.length,1);assert.equal(music.playing,false);assert.deepEqual(errors,[]);
  music.stop();
 }finally{globalThis.fetch=previous;}
});
