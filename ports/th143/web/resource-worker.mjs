import {decodeReplay,decodeReplayBody,encodeReplay,replayUserBlock} from './replay-codec.mjs';
import {ThArchive,anmTextures,textDescriptors} from './archive.mjs';
import {uiConstants} from './original-code.mjs';
import {loadOriginalSoundWaves} from './sound-effects.mjs';
import {createScore,decodeScore,encodeScore} from './score-codec.mjs';
import {encodeScenePreview} from './scene-preview-store.mjs';
let archive;
self.postMessage({phase:'worker-ready'});
self.onmessage=async({data:{id,type,name}})=>{
 try{
  let result,transfer=[];
  if(type==='open'){
    self.postMessage({phase:'fetch-dat'});
    console.info('TH143 archive: fetching managed DAT');
   const response=await fetch(name||'./th143.dat');if(!response.ok)throw Error(`th143.dat HTTP ${response.status}`);
   archive=new ThArchive(new Uint8Array(await response.arrayBuffer()));
    self.postMessage({phase:'parse-metadata'});
    console.info('TH143 archive: parsing metadata',archive.entries.size);
   result={...textDescriptors(archive,uiConstants),entries:archive.entries.size};
    console.info('TH143 archive: metadata ready');
  }else if(type==='bank'){
   const bytes=archive.read(name),textures=anmTextures(bytes);if(name==='ascii_1280.anm')for(const t of textures)t.coordinateScale=t.entry===0?2:1;result={bytes,textures};transfer=[bytes.buffer,...textures.map(t=>t.rgba.buffer)];
  }else if(type==='sounds'){
   result=[...await loadOriginalSoundWaves(file=>archive.read(file))];transfer=result.flatMap(([,wave])=>wave.channels.map(channel=>channel.buffer));
  }else if(type==='replay-decode'){
   result=decodeReplay(name);transfer=[result.body.buffer,result.metadata.buffer,result.stage.buffer,result.records.buffer,result.fps.buffer,...result.users.map(u=>u.buffer)];
  }else if(type==='replay-encode'){
   const r=decodeReplayBody(name);result=encodeReplay({...r,users:[replayUserBlock(0,`TH143 Replay\r\nVersion 1.00a\r\nName ${r.name}\r\nDay ${r.day+1}\r\nScene ${r.scene+1}\r\nScore ${r.score}\r\nSlow Rate ${r.slowRate.toFixed(2)}\r\n`)]});transfer=[result.buffer];
  }else if(type==='preview-encode'){
   result=encodeScenePreview(name.image,name.day,name.scene);transfer=[result.buffer];
  }else if(type==='score-encode'){
   const source=name.native?decodeScore(Uint8Array.from(atob(name.native),c=>c.charCodeAt(0))):createScore();
   result=encodeScore(source,{records:name.records,progress:name.progress,details:name.details});transfer=[result.buffer];
  }else if(type==='read'){
   const bytes=archive.read(name);result=bytes;transfer=[bytes.buffer];
  }else throw Error(`Unknown resource request ${type}`);
  self.postMessage({id,result},transfer);
 }catch(error){self.postMessage({id,error:error.message});}
};
