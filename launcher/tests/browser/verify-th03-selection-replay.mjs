import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const confirm=['KeyZ','z',90],alternate=['KeyX','x',88],up=['ArrowUp','ArrowUp',38],down=['ArrowDown','ArrowDown',40],escape=['Escape','Escape',27],dismiss=['Enter','Enter',13];
const health=async frame=>frame.evaluate(async()=>(await import('./managed-native-room.mjs')).managedAPI.health());
const pixelSample=()=>{
  const source=document.querySelector('#canvas'),sample=document.createElement('canvas');
  sample.width=32;sample.height=20;
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,32,20);
  let hash=2166136261,lit=0;
  const data=ctx.getImageData(0,0,32,20).data;
  for(let i=0;i<data.length;i+=4){
    const rgb=data[i]|data[i+1]<<8|data[i+2]<<16;
    if(rgb)lit++;
    hash=Math.imul(hash^rgb,16777619);
  }
  return {hash:hash>>>0,lit};
};

export async function verifyTh03SelectionReplay({frames:[host,guest,spectator],page,joinSpectator,wait,out}){
  const rpc=(actor,command,fields)=>page.evaluate(({actor,command,fields})=>window.rpc(actor,command,fields),{actor,command,fields});
  const keyEvent=(actor,[code,key,keyCode],down)=>rpc(actor,'keyboard',{code,key,keyCode,location:0,down});
  async function press(actor,key,hold=105){
    await keyEvent(actor,key,true);
    await delay(hold);
    await keyEvent(actor,key,false);
    await delay(105);
  }
  const playback=()=>page.evaluate(()=>events.findLast(e=>e.epoch===3&&e.spectatorPlayback)?.spectatorPlayback);
  const replayFiles=frame=>frame.evaluate(async()=>{
    const {decodeReplay}=await import('./native-replay.mjs');
    const files=[];
    for(const [path,bytes] of __eaglerPC98Files.memory)if(path.endsWith('.th03r')){
      const {inputFormat,rows,native,match}=await decodeReplay(bytes);
      files.push({path,bytes:bytes.length,inputFormat,rows,nativeSize:native.length,match});
    }
    return files.sort((a,b)=>a.match.start-b.match.start);
  });
  async function matchesSelection(lock){
    const [player,viewer]=await Promise.all([health(host),health(spectator)]);
    return player.scene===3&&viewer.scene===3&&viewer.selection===player.selection&&(viewer.selection&0x300)===lock;
  }
  async function surrender(choice){
    await press(0,escape);
    await wait(async()=>(await health(host)).pause?.owner===0,'host opens battle pause',10000);
    await press(0,choice===1?down:up);
    await wait(async()=>(await health(host)).pause?.choice===choice,'native pause choice '+choice,5000);
    await press(0,confirm);
  }
  async function track(frame){
    await frame.evaluate(async sampleSource=>{
      const sample=Function('return ('+sampleSource+')')();
      const {managedAPI}=await import('./managed-native-room.mjs');
      const capture=globalThis.th03Transition={samples:[],active:true};
      let painted=-1;
      function read(at){
        if(!capture.active)return;
        const h=managedAPI.health();
        if(h.frames!==painted){painted=h.frames;capture.samples.push({at,scene:h.scene,selection:h.selection,frame:h.presentedFrame,...sample()});}
        requestAnimationFrame(read);
      }
      requestAnimationFrame(read);
    },String(pixelSample));
  }
  const stopTrack=frame=>frame.evaluate(()=>{th03Transition.active=false;return th03Transition.samples;});
  const results=[];
  for(let match=1;match<=2;match++){
    await wait(async()=>[await health(host),await health(guest)].every(h=>h.scene===3),'players in selection '+match,30000);
    await wait(async()=>(await health(host)).selection>=0&&(await host.evaluate(pixelSample)).lit>0,'host paints selection '+match,10000);
    const initial=(await health(host)).selection;
    await press(0,down,250);
    await wait(async()=>{const h=await health(host);return h.selection>=0&&(h.selection&15)!==(initial&15);},'host moves native cursor '+match+' from '+initial,6000);
    if(match===1)await joinSpectator();
    await wait(()=>matchesSelection(0),'spectator gets current selection '+match,30000);
    const first=await spectator.evaluate(pixelSample);
    assert(first.lit>0,'selection canvas is visible');
    const updates=new Set([first.hash]);
    for(let i=0;i<16&&updates.size<4;i++){
      await delay(100);
      assert(await matchesSelection(0),'no selection input changes during background sampling');
      updates.add((await spectator.evaluate(pixelSample)).hash);
    }
    assert(updates.size>=4,'the native selection background animates with both players idle');
    await press(1,down,250);
    await wait(async()=>((await health(host)).selection&0xf0)!==(initial&0xf0)&&await matchesSelection(0),'guest cursor reaches spectator',10000);
    assert.notEqual((await spectator.evaluate(pixelSample)).hash,first.hash,'cursor changes the native picture');
    await (await spectator.$('#canvas')).screenshot({path:resolve(out,'selection-'+match+'.png')});
    await press(0,confirm);
    await wait(()=>matchesSelection(0x100),'spectator sees host lock',10000);
    await Promise.all([track(host),track(spectator)]);
    await press(1,confirm);
    await wait(async()=>(await health(spectator)).scene===9&&(await playback())?.position>35,'spectator reaches confirmed battle '+match,30000);
    const [player,viewer]=await Promise.all([stopTrack(host),stopTrack(spectator)]);
    await writeFile(resolve(out,'transition-'+match+'.json'),JSON.stringify({player,viewer}));
    const sequence=viewer.map(s=>s.scene).filter((scene,i,all)=>i===0||scene!==all[i-1]);
    assert.deepEqual(sequence,[3,11,9],'spectator paints selection, native intro and battle in order');
    const intro=viewer.filter(s=>s.scene===11);
    assert(intro.some(s=>s.lit>0),'native stage splash is visible');
    assert(viewer.find(s=>s.scene===9)?.lit>0,'handoff paints the first battle frame');
    const loadingBlack=viewer.filter(s=>s.lit===0&&!player.some(p=>p.scene===s.scene&&p.lit===0));
    assert.deepEqual(loadingBlack,[],'spectator adds no black canvas to the native transition');
    await (await spectator.$('#canvas')).screenshot({path:resolve(out,'battle-'+match+'.png')});

    await delay(2100);
    await surrender(1);
    await wait(async()=> (await playback())?.nodes.filter(n=>n.kind==='round').length===2,'spectator sees actual second round',30000);
    const nodes=(await playback()).nodes.filter(n=>n.kind==='round');
    assert.deepEqual(nodes.map(n=>n.stage),[1,2]);
    assert(nodes[1].frame>nodes[0].frame);
    await delay(2100);
    await surrender(2);
    await wait(async()=>(await health(host)).scene===12&&(await health(spectator)).scene===12,'spectator reaches the native WIN scene '+match,20000);
    const winnerImages=new Set();
    for(let i=0;i<16;i++){
      await delay(150);
      assert.equal((await health(spectator)).scene,12,'WIN remains visible until players dismiss it');
      assert.equal((await playback()).ended,false,'the live stream includes WIN');
      winnerImages.add((await spectator.evaluate(pixelSample)).hash);
    }
    assert(winnerImages.size>=3,'the spectator renders the WIN animation, not just its first frame');
    await wait(async()=>{
      const [player,viewer]=await Promise.all([host.evaluate(pixelSample),spectator.evaluate(pixelSample)]);
      return viewer.lit>0&&player.hash===viewer.hash;
    },'WIN dialogue finishes drawing on the spectator',15000);
    await (await spectator.$('#canvas')).screenshot({path:resolve(out,'win-'+match+'.png')});
    if(match===1){
      await Promise.all([track(host),track(guest)]);
      // Use Z to dismiss, and hold the other seat's alternate palette key
      // across the same transition. Neither may lock the invisible selector.
      await keyEvent(0,confirm,true);
      await keyEvent(1,alternate,true);
      try{
        await wait(async()=>{
          const states=await Promise.all([health(host),health(guest)]);
          return states.every(h=>h.scene===3&&h.selection>=0)&&
            (await host.evaluate(pixelSample)).lit>0&&(await guest.evaluate(pixelSample)).lit>0;
        },'both players see the rematch selector',15000);
        const traces=await Promise.all([stopTrack(host),stopTrack(guest)]);
        await writeFile(resolve(out,'win-to-selection.json'),JSON.stringify(traces));
        for(const samples of traces){
          const first=samples.find(s=>s.scene===3),visible=samples.find(s=>s.scene===3&&s.lit>0);
          assert(first&&visible,'the new selection is painted');
          assert(visible.frame-first.frame<=2,'selection must paint without its original 46-tick black hold');
          assert(visible.at-first.at<=150,'selection must become visible within 150 ms on the local room');
        }
        await delay(1100);
        for(const h of await Promise.all([health(host),health(guest)])){
          assert.equal(h.scene,3);
          assert.equal(h.selection&0x300,0,'the WIN input did not choose either player');
        }
        await wait(()=>matchesSelection(0),'spectator sees both players unlocked after WIN',10000);
      }finally{
        await Promise.all([keyEvent(0,confirm,false),keyEvent(1,alternate,false)]);
      }
    }else await wait(async()=>{
      if((await health(host)).scene===3)return true;
      if((await health(host)).scene===12)await press(0,dismiss);
      return false;
    },'winner returns to character selection',30000);
    await wait(async()=>(await replayFiles(host)).length===match&&(await replayFiles(guest)).length===match,'both players save only the completed match',20000);
    results.push({match,sequence,selectionImages:updates.size,winImages:winnerImages.size,firstBattleMs:Math.round(viewer.find(s=>s.scene===9).at-viewer[0].at),introPaints:intro.length,rounds:nodes.map(n=>n.frame)});
  }
  const [local,remote]=await Promise.all([replayFiles(host),replayFiles(guest)]);
  for(let i=0;i<2;i++){
    const {rows,match,inputFormat,nativeSize}=local[i];
    assert.equal(inputFormat,'confirmed-match/1');
    assert(nativeSize>0&&rows[0][1]&&rows[0][5]>=0&&rows.length<=match.frames);
    assert.equal(remote[i].match.start,match.start);
    assert.deepEqual(remote[i].rows,rows,'both players save identical confirmed match rows');
  }
  assert(local[1].match.start>=local[0].match.start+local[0].match.frames);

  for(const [i,file] of local.entries()){
    const bytes=await host.evaluate(path=>Array.from(__eaglerPC98Files.memory.get(path)),file.path);
    await writeFile(resolve(out,'match-'+(i+1)+'.th03r'),Uint8Array.from(bytes));
  }
  await page.evaluate(()=>addRuntime(3));
  await page.waitForFunction(()=>events.some(e=>e.epoch===4&&e.event==='ready'),{timeout:30000});
  const replay=page.frames().find(f=>new URL(f.url()).searchParams.get('runtimeEpoch')==='4');
  assert(await replay.evaluate(path=>__eaglerPC98Files.memory.has(path),local[1].path),'a fresh runtime loads the saved replay from disk');
  await rpc(3,'configure',{music:'none',options:{replayViewer:true},resources:[],runtimeResources:[],sharedResources:[]});
  await rpc(3,'launch',{launchSerial:1});
  await rpc(3,'playback',{action:'open',path:local[1].path,stage:0});
  await wait(async()=>{const h=await health(replay);return h.scene===9&&h.presentedFrame>30;},'second file can play independently',12000);
  await rpc(3,'playback',{action:'pause'});
  await rpc(3,'playback',{action:'seek',value:0});
  await wait(async()=>{const h=await health(replay);return h.scene===9&&h.presentedFrame===0;},'seeking to frame zero restores this match opening',12000);
  console.log('PASS TH03 animated selection, continuous handoff, rounds, WIN and standalone replay',JSON.stringify({results,files:local.map(({bytes,rows,match})=>({bytes,rows:rows.length,start:match.start}))}));
}
