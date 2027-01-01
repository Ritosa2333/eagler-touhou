import {audioSource} from './pmd-source.mjs';
import {loadPracticeResources,installPractice} from './practice-assets.js';
import {createBrowserSoloRecorder} from './replay/external-recorder.js';
import {restoreExternalReplayDisk} from './replay/external-codec.js';
import {fingerprint} from './replay/tape.js';
import {SoloMusic} from './solo-music.js';
import {NP21} from './dosbox-adapter.js';
import {WorkerNP21} from './solo-worker-client.js';
import {gameVersion} from './game-version.js';
import {Fat12} from './solo-fat12.js';
import {extractOriginalPmd} from './pmd-archives.mjs';
import {PmdPlayer} from './pmd-player.mjs';
import {OriginalSfx} from './original-sfx.mjs';
import {assetBytes} from './preload-cache.js';

// Recreate the deterministic game and music bridge patches from installed resources.
async function replayBase(data,resources,practice,audioMode,saves={}){
  await installPractice(data,resources,practice);
  const fat=new Fat12(data);for(const [name,bytes] of Object.entries(saves))fat.put('GENSO/'+name,bytes);
  if(audioMode==='independent'){
    const bridge=Object.create(SoloMusic.prototype);bridge.sfx=true;bridge.player={pmd:{},load:async()=>{}};
    await bridge.install(data,'GENSO');
  }
  return data;
}

// An attempt owns its canvas, DOS instance, clocks, recording and music.
// A parked attempt retains the original JSPI continuation, never a RAM snapshot.
export function createSoloAttempt({canvas,practice,settings,replay=null,standby=false,effects=null,deferReplay=false,sources,applyReplayInput,callbacks={}}){
  const started=performance.now(),timings={};
  const mark=name=>{timings[name]=Math.round(performance.now()-started);};
  const emit=(name,...args)=>{if(attempt.foreground&&!attempt.cancelled)callbacks[name]?.(...args);};
  const attempt={canvas,practice,settings,standby,sfx:effects,timings,
    takeEffects(){const value=this.sfx;this.sfx=null;value?.stop();return value;},core:null,recorder:null,music:null,patch:null,blob:null,ready:false,foreground:false,cancelled:false,
    stop(){if(this.cancelled)return;this.cancelled=true;this.foreground=false;clearTimeout(this.timeout);this.recorder?.dispose();this.sfx?.dispose();this.music?.dispose();this.core?.dispose();}};
  const fail=error=>{attempt.error=error;if(attempt.foreground)emit('onError',error);else attempt.stop();};
  attempt.task=(async()=>{
    try{
      const {language,audioMode,runtime,recordEnabled,volume}=settings;
      const resources=await loadPracticeResources(language);attempt.patch=resources.spec.patch;mark('resources');
      if(attempt.cancelled)throw Error('练习已取消');
      let data,baseDisk;
      const version=gameVersion(language);
      const manifest=await fetch(version.soloPatch,{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error(`配置 HTTP ${r.status}`);return r.json();});
      if(replay?.disk)data=replay.disk.slice();
      else{
        data=await assetBytes(version.soloDisk,{hash:manifest.disk.sha256,size:manifest.disk.size,gzip:true});
        baseDisk=data.slice();if(replay){if(['installed-practice/1','installed-practice/2'].includes(replay.header.diskBaseKind))await replayBase(data,resources,replay.header.practice,replay.header.audioMode,replay.savedFiles);data=await restoreExternalReplayDisk(replay,data);}
      }
      if(attempt.cancelled)throw Error('练习已取消');
      if(!replay)await installPractice(data,resources,practice);
      mark('disk');
      if(audioMode==='independent'){
        const music=attempt.music=new SoloMusic(text=>emit('onStatus',text));
        music.player.pmd={tracks:extractOriginalPmd(audioSource,new Fat12(data)),engine:await PmdPlayer.prepare(music.context,import.meta.url)};
        const fat=new Fat12(data),bridge=replay?fat.find('GENSO/WEBMUSIC.COM',{optional:true}):undefined;
        if(!replay||bridge!==undefined&&fat.read(bridge).length===883){attempt.sfx??=await OriginalSfx.create(audioSource,fat);music.sfx=attempt.sfx;}
        // No background audio, including boot/title commands.
        music.suspend();
        if(replay)await music.attachReplay();else await music.install(data,'GENSO');
        music.player.setVolume(volume??.7);
      }
      if(attempt.cancelled)throw Error('练习已取消');
      mark('audio');
      const savedFiles={};if(!replay&&recordEnabled){for(const name of ['GENSOU.SCR', 'MIKO.CFG']){const bytes=globalThis.__eaglerPC98Files?.memory.get(name);if(bytes)savedFiles[name]=bytes;}baseDisk=await replayBase(baseDisk,resources,practice,audioMode,savedFiles);}
      let externalReplay=null;
      if(replay){
        const identity=await fingerprint(sources);
        // Playback consumes the recorded clocks. Keep the exact previous
        // sources for both the managed and standalone practice adapters.
        const beforePacing={
          '../practice-attempt.js':sources.includes('../managed-gameover.mjs')
            ?'f1c9d215a952b5624d27773259c4ce0355cfd8343d402b175ca117de0b23b4f0'
            :'cdbbf70ee77d88e78eb89b596e09066327bf832f8d804aa3d3d32a116aac88d4',
          '../dosbox-adapter.js':'1bb1de7d34a856dc56ff48c83b9a2dcc2bc09e1167d9fcc2e05590fe13617529',
          './external-host.js':'7e21ceb137676a12b3f2743f3c6dfbae6d252b645c131b6995c48adc9308fd84',
        };
        const previousSources={...beforePacing,
          '../practice-attempt.js':'26d784d106e358aa5e3437da0185bde05fc1124cd327d21ddcb908504721399c',
          './external-host.js':'2fe7aa28a3455126f6b31237a81cf2b26ec913cf6d26bfca227dce5119d31a59',
          './external-codec.js':'68f341b34017ed413b30900d32af0e99ae1ffdd6241b68f5594e6ae3477dca5f',
          './external-lifecycle.js':'4d0b7aa637efd19f0f8951ae280e190f7a0ba801d96c93305d7cf8357fdfb44d',
          '../netplay/local-bgm.js':'05a3cfd570beabae7c05a5a66720e4e781cc39175907e209fe5fb5ebed3e390c',
        };
        const earlierSources={...previousSources,
          '../practice-attempt.js':'091e33204a297f396901c0b13d1da7f6686b4811dd7d59139f2d3e6bcb0616d9',
          './external-host.js':'a8ccea815c47f0ab5ae478f2af4e7a9365a22d12bcf9337fe5e6faa7610a4bbf',
          '../solo-worker.js':'c606d752e295310d381628ec109960c1f9661b7b9dbdbf352fd46c176b60d48e',
        };
        if((identity!==replay.header.identity&&await fingerprint(sources,beforePacing)!==replay.header.identity&&
          await fingerprint(sources,previousSources)!==replay.header.identity&&
          await fingerprint(sources,earlierSources)!==replay.header.identity)||replay.header.runtime!==runtime||replay.header.boundaryMode!=='sleep')throw Error('Replay 与当前游戏或模拟器版本不一致');
        externalReplay={mode:'playback',boundaryMode:'sleep',clocks:replay.clocks,events:replay.events,endBoundary:replay.header.endBoundary,endReason:replay.header.result.endReason,endPhase:replay.header.result.endPhase,timeline:replay.header.result.timeline,memoryScope:replay.header.result.memoryScope,
          onEnd:value=>{const matches=value.memoryHash===replay.header.result.memoryHash&&value.memorySha256===replay.header.result.memorySha256;emit('onPlaybackEnd',matches);},onError:fail};
      }else if(recordEnabled){
        try{
          const identity=await fingerprint(sources);
          if(attempt.cancelled)throw Error('练习已取消');
          attempt.recorder=createBrowserSoloRecorder({game:'04',language,runtime,identity,patch:attempt.patch,boundaryMode:'sleep',disk:data.slice(),baseDisk,practice,audioMode,savedFiles,memoryScope:settings.memoryScope,reuse:!!settings.memoryScope,diskBaseKind:'installed-practice/2',
            deferEncoding:deferReplay,onStatus:text=>{attempt.recordStatus=text;emit('onRecordingStatus',text);},onFailure:error=>emit('onFailure',error),
            onFile:(blob,result)=>{attempt.blob=blob;emit('onFile',blob,result,practice);},onResult:result=>emit('onResult',result,practice)});
          externalReplay=attempt.recorder.config;
        }catch(error){if(attempt.cancelled)throw error;attempt.recordingError=error.message;}
      }
      if(attempt.cancelled)throw Error('练习已取消');
      mark('recording');
      const config={canvas,exitOnGameQuit:!!settings.exitOnGameQuit,externalReplay,practice,practiceStandby:standby,practicePatch:attempt.patch,wasmBinary:resources.wasmBinary,applyReplayInput,externalEffects:!!attempt.sfx,
        onError:fail,onExit:()=>{if(attempt.cancelled)return;if(attempt.foreground){attempt.recorder?.finish();emit('onExit');}else{attempt.error=Error('预备练习意外退出');attempt.stop();}}};
      Object.assign(config,{ExMemory:7,Latencys:100,SampleHz:44100,SNDboard:4,nativeSoloAudio:!externalReplay&&audioMode!=='original',no_mouse:true,use_menu:false,fontfile:'font.bmp'});
      attempt.core=runtime==='worker'?await WorkerNP21.create(config,{game:'04',patch:attempt.patch,music:attempt.music?.reader.patch,onError:fail}):await NP21.create(config);
      if(attempt.cancelled){attempt.core.dispose();throw Error('练习已取消');}
      if(attempt.error)throw attempt.error;
      mark('core');
      attempt.recorder?.attach(attempt.core);
      if(attempt.core.isWorker)attempt.core.onMusic=(ax,hash)=>{if((ax>>>8)===12){const state=attempt.core.snapshot.practice;if(attempt.foreground&&(practice.mode!=='target'||state?.ready&&!state.waiting&&!state.outcome))attempt.sfx?.command(ax);}else attempt.music?.player.command(ax,hash);};
      else attempt.core.module.observeReplayBoundary=()=>attempt.music?.poll(attempt.core.module.HEAPU8,performance.now(),true);
      await attempt.core.addDiskImage('th04-solo.hdi',data);
      await attempt.core.setHdd(0,'th04-solo.hdi');
      if(attempt.cancelled)throw Error('练习已取消');
      mark('boot');
      attempt.core.run();
      attempt.music?.start();
      if(standby){
        attempt.timeout=setTimeout(()=>{attempt.error=Error('预备练习超时');attempt.stop();},120000);
        await attempt.core.prepared;
      }
      clearTimeout(attempt.timeout);
      if(attempt.cancelled)throw attempt.error||Error('练习已取消');
      attempt.ready=true;return attempt;
    }catch(error){attempt.stop();throw error;}
  })();
  return attempt;
}
