import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalSpectator,spectatorNextDelay} from '../browser/pc98-local-spectator.mjs';

for(const game of ['01','02','03','04'])test(`TH${game} normal playback presents each replay step even after scheduling delays`,async()=>{
  const header={game,tickMs:5},rows=Array.from({length:60},()=>({})),batches=[];
  let frame=0,presentations=0,stopped=false;
  const channel={ready:true,close(){},postMessage(message){
    if(message.type!=='pull')return;
    queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,header,first:message.first,
      rows:rows.slice(message.first,message.first+60),available:rows.length,end:{frame:rows.length,reason:'end'}}}));
  }};
  const replica={get frame(){return frame;},get executed(){return frame;},stop(){stopped=true;},
    async advanceBatch(batch){batches.push(batch.length);frame+=batch.length;},async present(){presentations++;}};
  const viewer=createLocalSpectator({game,options:{netplayUrl:'ws://localhost/?room=test&run=1'},
    smoothPresentation:true,liveDelayMs:game==='01'?600:1200,delayOnSeek:['02','04'].includes(game),channelFactory:()=>channel,createReplica:async()=>replica,
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  try{
    const deadline=Date.now()+5000;
    while(frame<rows.length&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(frame,rows.length);assert(batches.every(size=>size===1));
    assert(presentations>=rows.length,'normal playback should not discard frames by batching');
  }finally{viewer.stop();}
  assert(stopped);
});

test('viewer starts before a growing history is fully downloaded',async()=>{
  let created=false;
  const channel={ready:true,close(){},postMessage(message){
    if(message.type==='pull'&&message.first===0)queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,
      header:{game:'01',tickMs:16},first:0,rows:[{}],available:100}}));
  }};
  const viewer=createLocalSpectator({game:'01',options:{netplayUrl:'ws://localhost/?room=test&run=1'},channelFactory:()=>channel,
    createReplica:async()=>{created=true;return {frame:0,stop(){},async present(){},async advance(){}};},
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  try{await new Promise(resolve=>setTimeout(resolve,30));assert(created,'playback should start while later history is still downloading');}
  finally{viewer.stop();}
});

test('pause waits for an in-flight replica batch before reporting a settled position',async()=>{
  let frame=0,release,entered;
  const started=new Promise(resolve=>entered=resolve),pending=new Promise(resolve=>release=resolve);
  const channel={ready:true,close(){},postMessage(message){if(message.type==='pull'&&message.first===0)queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,header:{game:'01',tickMs:16},first:0,rows:Array.from({length:60},()=>({})),available:60}}));}};
  const viewer=createLocalSpectator({game:'01',options:{netplayUrl:'ws://localhost/?room=test&run=1'},channelFactory:()=>channel,
    createReplica:async(_,{onFrame})=>({get frame(){return frame;},stop(){},async present(){onFrame({});},async advanceBatch(batch){entered();await pending;frame+=batch.length;}}),
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  try{await started;viewer.pause(true);assert.equal(viewer.seeking,true);release();
    const deadline=Date.now()+1000;while(viewer.seeking&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(viewer.seeking,false);const settled=viewer.frame;await new Promise(resolve=>setTimeout(resolve,40));assert.equal(viewer.frame,settled);
  }finally{release();viewer.stop();}
});


test('spectator subtracts execution time from the next frame wait',()=>{
  assert.equal(spectatorNextDelay(0,20,14,true),6);
  assert.equal(spectatorNextDelay(0,20,21,true),0);
  assert.equal(spectatorNextDelay(1,20,2,true),0);
  assert.equal(spectatorNextDelay(0,20,21,false),8);
});

test('an ordered live viewer absorbs a burst of confirmed inputs without skipping presentation',async()=>{
  const header={game:'03',tickMs:4,spectatorInputOnly:true};
  let available=60,frame=0;
  const presented=[];
  const channel={ready:true,close(){},postMessage(message){
    if(message.type!=='pull')return;
    const first=message.first,edge=available;
    queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,header,first,
      rows:Array.from({length:Math.min(60,edge-first)},()=>({})),available:edge}}));
  }};
  const viewer=createLocalSpectator({game:'03',indexMatches:true,liveDelayMs:1200,options:{netplayUrl:'ws://localhost/?room=test&run=1'},
    smoothPresentation:true,orderedLive:true,channelFactory:()=>channel,
    createReplica:async()=>({get frame(){return frame;},stop(){},
      present(){presented.push(frame);},advanceBatch(batch){frame+=batch.length;}}),
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  async function waitForFrame(target){
    const deadline=Date.now()+2000;
    while(frame<target&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,4));
    assert.ok(frame>=target);
  }
  try{
    await waitForFrame(1);
    available=360;
    await waitForFrame(25);
    assert.equal(viewer.catching,false);
    assert.deepEqual(presented,Array.from({length:frame+1},(_,i)=>i));
  }finally{viewer.stop();}
});

test('a bounded spectator batch resumes at its first unplayed row',async()=>{
  const rows=Array.from({length:60},(_,index)=>({index})),seen=[];
  let frame=0,partial=0;
  const channel={ready:true,close(){},postMessage(message){
    if(message.type==='pull')queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,
      header:{game:'03',tickMs:4},first:message.first,rows:rows.slice(message.first),available:rows.length,end:{frame:rows.length,reason:'end'}}}));
  }};
  const viewer=createLocalSpectator({game:'03',indexMatches:true,liveDelayMs:1200,options:{netplayUrl:'ws://localhost/?room=test&run=1'},channelFactory:()=>channel,
    createReplica:async()=>({get frame(){return frame;},stop(){},present(){},advanceBatch(batch){if(batch.length>2)partial++;for(const row of batch.slice(0,2)){seen.push(row.index);frame++;}}}),
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  try{
    viewer.seek(0);
    const deadline=Date.now()+2000;
    while(viewer.received<rows.length&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
    viewer.live();
    while(frame<rows.length&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
    assert.ok(partial>0);
    assert.deepEqual(seen,rows.map(row=>row.index));
  }finally{viewer.stop();}
});

test('match spectators play the opening normally and accelerate only an explicit live target',async()=>{
  const header={game:'03',tickMs:20,spectatorInputOnly:true};
  let available=600,frame=0;
  const batches=[],targets=[];
  const channel={ready:true,close(){},postMessage(message){
    if(message.type!=='pull')return;
    const first=message.first,edge=available;
    queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,header,first,
      rows:Array.from({length:Math.min(60,edge-first)},()=>({})),available:edge}}));
  }};
  const viewer=createLocalSpectator({game:'03',indexMatches:true,liveDelayMs:1200,options:{netplayUrl:'ws://localhost/?room=test&run=1'},
    smoothPresentation:true,orderedLive:true,joinLive:false,channelFactory:()=>channel,
    createReplica:async(_,{onFrame})=>({get frame(){return frame;},stop(){},present(){onFrame({});},
      advanceBatch(batch){batches.push(batch.length);if(batch.length>1){targets.push(viewer.target);available=900;}frame+=batch.length;}}),
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  async function wait(check){const end=Date.now()+4000;while(!check()&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,4));assert(check());}
  try{
    await wait(()=>viewer.received===600&&frame>=3);
    assert.equal(viewer.following,false);assert.equal(viewer.catching,false);assert(batches.every(size=>size===1));
    viewer.pause(true);await new Promise(resolve=>setTimeout(resolve,30));const frozen=frame;
    await new Promise(resolve=>setTimeout(resolve,40));assert.equal(frame,frozen);
    viewer.pause(false);await wait(()=>frame>=frozen+3);assert.equal(viewer.following,false);assert(batches.every(size=>size===1));
    viewer.live();const target=viewer.target;assert.equal(target,540);
    await wait(()=>frame>=target&&!viewer.catching&&viewer.received===900);
    assert(targets.length>0);assert(targets.every(value=>value===target),'incoming input cannot move the requested live target');
    viewer.pause(true);await new Promise(resolve=>setTimeout(resolve,30));batches.length=0;
    available=1200;viewer.pause(false);const resumed=frame;await wait(()=>viewer.received===1200&&frame>=resumed+3);
    assert(batches.every(size=>size===1),'resume and later input bursts do not re-arm fast-forward');
  }finally{viewer.stop();}
});

test('an explicit live request before the match header survives initialization',async()=>{
  let frame=0;const batches=[];
  const channel={ready:true,close(){},postMessage(message){
    if(message.type==='pull')queueMicrotask(()=>channel.onmessage?.({data:{type:'slice',viewer:message.viewer,
      header:{game:'03',tickMs:20},first:message.first,rows:Array.from({length:Math.min(60,600-message.first)},()=>({})),available:600}}));
  }};
  const viewer=createLocalSpectator({game:'03',indexMatches:true,liveDelayMs:1200,options:{netplayUrl:'ws://localhost/?room=test&run=1'},
    smoothPresentation:true,orderedLive:true,joinLive:false,channelFactory:()=>channel,
    createReplica:async(_,{onFrame})=>({get frame(){return frame;},stop(){},present(){onFrame({});},advanceBatch(batch){batches.push(batch.length);frame+=batch.length;}}),
    validateHeader(){},validateRow(){},stable:JSON.stringify});
  try{
    viewer.live();const end=Date.now()+4000;
    while(frame<540&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,4));
    assert(frame>=540);assert(batches.some(size=>size>1));assert.equal(viewer.following,true);
  }finally{viewer.stop();}
});
