const {readdir,readFile}=require('node:fs/promises');
const {resolve,join}=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const create=require(resolve(process.argv[2]));const root=resolve(process.argv[3]),ui=resolve(process.argv[4]);
async function copy(m,dir,dst){for(const e of await readdir(dir,{withFileTypes:true})){const p=dst+'/'+e.name;if(e.isDirectory()){m.FS.mkdir(p);await copy(m,join(dir,e.name),p);}else if(e.isFile())m.FS.writeFile(p,await readFile(join(dir,e.name)));}}
(async()=>{
 const {createRollbackMatch}=await import(pathToFileURL(resolve('ports/th03/web/native-match-rollback.mjs')));
 const {createConfirmedDriver}=await import(pathToFileURL(resolve('ports/th03/web/native-confirmed-driver.mjs')));
 const {packTouch}=await import(pathToFileURL(resolve('ports/th03/web/touch-input.js')));
 const modules=await Promise.all([create(),create(),create()]);
 const createReference=process.env.TH03_REFERENCE_BUILD&&require(resolve(process.env.TH03_REFERENCE_BUILD));
 const reference=createReference?await createReference():null;
 const timings={};
 if(process.env.TH03_PROFILE==='1')for(const m of modules.slice(0,2))for(const name of ['_th03_classic_capture','_th03_classic_restore','_th03_classic_step_pair','_th03_classic_audio_commit']){
  const original=m[name];timings[name]??={count:0,total:0,max:0};m[name]=(...args)=>{const start=performance.now();try{return original(...args);}finally{const ms=performance.now()-start,record=timings[name];record.count++;record.total+=ms;record.max=Math.max(record.max,ms);}};
 }
 async function boot(m){m.FS.mkdir('/content');m.FS.mkdir('/user');m.FS.mkdir('/user/REPLAY');await copy(m,root,'/content');m.FS.mkdir('/content/PODDUI');await copy(m,ui,'/content/PODDUI');m._th03_classic_external_music(process.env.TH03_TEST_EXTERNAL_MUSIC==='1'?1:0);assert.equal(m._th03_classic_create_versus(),1);assert.equal(m._th03_classic_step_pair(0,0,0,0),0);assert.equal(m._th03_classic_scene(),3);}
 for(const m of reference?[...modules,reference]:modules)await boot(m);
 const spectator=createConfirmedDriver(modules[2]),referenceDriver=reference&&createConfirmedDriver(reference);let compared=0,interstitialCompared=0,referenceCompared=0;
 const pixels=m=>{const ptr=m._th03_classic_pixels();assert.ok(ptr,'native surface available');return m.HEAPU8.subarray(ptr,ptr+640*400*4);};
 const queues=[[],[]], channels=[{},{}], errors=[],played=[[],[]],confirmedInputs=[[],[]],blockedCaptures=[0,0],interstitialCaptures=[0,0],interstitialRestores=[0,0];let hostTick=0,audibleBattleFrames=0,battleEffectCommands=0;
 modules.slice(0,2).forEach((m,i)=>{const restore=m._th03_classic_restore;m._th03_classic_restore=slot=>{if(m._th03_semantic_interstitial())interstitialRestores[i]++;return restore(slot);};const capture=m._th03_classic_capture;m._th03_classic_capture=slot=>{const result=capture(slot);if(!result&&hostTick>700)blockedCaptures[i]++;if(result&&m._th03_semantic_interstitial()){interstitialCaptures[i]++;}return result;};});
 channels.forEach((ch,i)=>ch.send=message=>{const type=JSON.parse(message).type,extra=process.env.TH03_REORDER_CHARGE==='1'&&type==='native-charge'?(hostTick%3===0?3:0):0;queues[1-i].push({message,due:hostTick+(hostTick>700?(process.env.TH03_BOTH_DELAY?Number(process.env.TH03_BOTH_DELAY):(i===1?3:0)):0)+extra});});
 const scheduled=[];
 const matches=channels.map((channel,seat)=>createRollbackMatch({seat,channel,schedule:callback=>scheduled.push(callback),engine:modules[seat],sample:()=>{const bits=hostTick<500?0:hostTick<650?(hostTick%60<5?512:0):((hostTick%600<180)?32:512);const active=hostTick>=800&&hostTick<900;return packTouch(bits,{active,begin:hostTick===800,x:active?(seat?-16:16):0,y:active?8:0});},onConfirmedInput:(frame,inputs,metadata)=>confirmedInputs[seat].push([frame,...inputs,metadata.replaySamples,metadata.charge]),onFrame:(frame,pcm,commands)=>{if(frame>1500&&pcm.some(v=>v!==0))audibleBattleFrames++;if(frame>1500&&commands)for(let i=0;i<commands.length;i+=4)if(commands[i]===8||commands[i]===9)battleEffectCommands++;let hash=2166136261;for(const value of pcm)hash=Math.imul(hash^value,16777619);played[seat].push([frame,pcm.length,hash>>>0]);},onError:e=>errors.push(e),now:()=>hostTick*5}));
 for(hostTick=0;hostTick<Number(process.env.TH03_TEST_TICKS||18000);hostTick++){
  matches.forEach(m=>m.tick());
  for(let i=0;i<2;i++){
   let batch=[];
   for(let n=0;n<queues[i].length;){
    if(queues[i][n].due>hostTick){n++;continue;}
    const {message}=queues[i].splice(n,1)[0];
    if(process.env.TH03_BATCH_INPUT==='1'&&JSON.parse(message).type!=='native-rollback-proof')batch.push(message);
    else {if(batch.length){channels[i].oninputbatch(batch);batch=[];}channels[i].onmessage({data:message});}
   }
   if(batch.length)channels[i].oninputbatch(batch);
  }
  // Run deferred corrections between virtual display ticks; the synchronous loop never yields to timers.
  while(scheduled.length)scheduled.shift()();
  if(errors.length)throw errors[0];
  if(hostTick%1000===0)console.log("progress",hostTick,matches.map(m=>[m.frame,m.confirmed,m.rollbacks]),modules[0]._th03_semantic_round());
  while(spectator.frame<confirmedInputs[0].length){const row=confirmedInputs[0][spectator.frame];
    const m=modules[2];if(m._th03_semantic_interstitial() && interstitialCompared<8){
      assert.equal(m._th03_classic_capture(15),1,'capture during warning animation');
      const probe=()=>{assert.equal(m._th03_classic_step_pair(0,0,0,0),0);const p=m._th03_classic_pixels();return [m._th03_semantic_state_hash(),m.HEAPU8.slice(p,p+640*400*4),m._th03_semantic_replay_samples()];};
      const first=probe();assert.equal(m._th03_classic_restore(15),1);assert.deepEqual(probe(),first,'warning replay restores simulation and pixels');assert.equal(m._th03_classic_restore(15),1);interstitialCompared++;
    }
    spectator.step(row.slice(1,3),row[4]);
    if(referenceDriver){
      referenceDriver.step(row.slice(1,3),row[4]);
      if(spectator.frame%60===1){
        assert.deepEqual(pixels(m),pixels(reference),`native RGBA differs at frame ${spectator.frame}`);
        referenceCompared++;
      }
    }
  }
  if(hostTick%120===0&&matches[0].frame===matches[0].confirmed&&spectator.frame===matches[0].frame&&spectator.frame>750){
    assert.equal(modules[2]._th03_classic_scene(),modules[0]._th03_classic_scene());
    if(modules[0]._th03_classic_scene()===9)assert.equal(modules[2]._th03_semantic_state_hash(),modules[0]._th03_semantic_state_hash());
    const a=modules[0]._th03_classic_pixels(),b=modules[2]._th03_classic_pixels();assert.deepEqual(modules[2].HEAPU8.slice(b,b+640*400*4),modules[0].HEAPU8.slice(a,a+640*400*4));compared++;
  }
 }
 if(process.env.TH03_TEST_EXTERNAL_MUSIC==='1')assert.ok(audibleBattleFrames>0&&battleEffectCommands>0,'battle effect commands and audio continue with native music muted');
 if(!process.env.TH03_BOTH_DELAY)assert.ok(compared>0,'confirmed spectator re-simulation matched native player');
 if(process.env.TH03_BOTH_DELAY){console.log('snapshot boundary blocks',blockedCaptures,'interstitial captures/restores',interstitialCaptures,interstitialRestores);assert.ok(interstitialCaptures.every(n=>n>0)&&interstitialCompared>=8,'captured and replayed warning cut-ins');assert.ok(matches.every(m=>m.frame>=hostTick-30),'both games must keep up with the game clock after startup');}
 assert.ok(matches[0].rollbacks>0,'late input caused real rollback');
 assert.ok(matches.every(m=>m.snapshotStats.captures>0&&m.snapshotStats.restores>0),'native semantic snapshots were captured and restored');
 const common=Math.min(played[0].length,played[1].length);
 assert.ok(common>0,'both peers confirmed frames');
 assert.deepEqual(played[0].slice(0,common),played[1].slice(0,common),'shared confirmed frames and audio must match');
 assert.deepEqual(confirmedInputs[0].slice(0,common),confirmedInputs[1].slice(0,common),'confirmed input stream must match after rollback');
 assert.ok(confirmedInputs[0].slice(0,common).some((row,i)=>row[0]===i&&row[1]>2**40),'confirmed stream includes touch data');
 assert.ok(confirmedInputs[0].slice(0,common).some(row=>row[4]?.some(sample=>sample[0]>0)),'confirmed stream includes charging progress');
 assert.ok(confirmedInputs[0].slice(0,common).some(row=>row[4]?.some(sample=>sample[2]>=1024)),'confirmed stream includes a released charge attack');
 if(reference){
  console.log(`Pixel-identical to the reference at ${referenceCompared} frames`);
  // The spectator probe deliberately steps the audio device twice around some
  // snapshots. Check PCM with two clean re-simulations of the confirmed tape.
  const audioModules=await Promise.all([create(),createReference()]);
  for(const m of audioModules)await boot(m);
  const drivers=audioModules.map(m=>createConfirmedDriver(m));
  const pcm=m=>{const start=m._th03_classic_audio()>>>2;return m.HEAP32.subarray(start,start+2*m._th03_classic_audio_frames());};
  for(const [frame,p1,p2,,charge] of confirmedInputs[0].slice(0,common)){
   for(const driver of drivers)driver.step([p1,p2],charge);
   assert.deepEqual(pcm(audioModules[0]),pcm(audioModules[1]),`native PCM differs at frame ${frame}`);
  }
  console.log(`PCM-identical to the reference for ${common} confirmed frames`);
 }
 console.log('Native peers corrected delayed inputs, confirmed audio exactly once',matches.map(m=>({frame:m.frame,confirmed:m.confirmed,rollbacks:m.rollbacks,snapshots:m.snapshotStats})));
 if(process.env.TH03_PROFILE==='1')console.log('Native call timings (ms)',timings);
})().catch(e=>{console.error(e);process.exitCode=1;});
