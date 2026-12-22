import {verifyInGameReplaySave} from './coop-browser-original.mjs';
import {observeCoopPalettes,verifyRecordedPalettes} from './coop-browser-palettes.mjs';
import assert from 'node:assert/strict';import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';import {basename,join} from 'node:path';import {createHash} from 'node:crypto';import {setTimeout as sleep} from 'node:timers/promises';
// A new, independent author Launcher participant spectates; no data is seeded and no player-ready/message callback is stubbed.
export async function verifyBrowserResult({watcher,players,seats,invite,child,until,work,inspect}){
 const nativeSave=process.env.TH128_TEST_IN_GAME_SAVE==='1';
 const proof={seats,operations:[]};const note=async op=>{proof.operations.push(op);await writeFile(join(work,'result-progress.json'),JSON.stringify(proof,null,2));};
 const waitChild=(p,pred,what,ms=45000)=>until(what,async()=>{const val=await child(p);return val&&await pred(val)?val:null;},ms);
 const action=async(p,key)=>{const {f}=await waitChild(p,v=>v.status.scene==='match','interactive game');await f.focus('#game');await p.keyboard.press(key);};
 const resultAction=name=>`[data-replay-result-action="${name}"]:enabled`;
 const clickResult=async(p,name)=>{
   const button=await p.waitForSelector(resultAction(name),{visible:true,timeout:100000});
   await button.evaluate(node=>node.scrollIntoView({block:'nearest'}));
   await p.waitForFunction(selector=>{
     const node=document.querySelector(selector),rect=node?.getBoundingClientRect();
     return !!rect&&node.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
   },{timeout:8000},resultAction(name));
   await button.click();
 };
 if(watcher){const duringPause=process.env.TH128_TEST_ADMISSION_PAUSE==='1';if(duringPause){await action(players[0],'Escape');await waitChild(players.at(-1),v=>v.status.paused,'observer admission while common timeline held');}await watcher.goto(invite(seats),{waitUntil:'domcontentloaded'});await watcher.waitForFunction(()=>{const e=document.querySelector('#mpSpectatorJoin');return e&&!e.hidden&&!e.disabled;},{timeout:35000});await inspect(watcher,'06-room-viewer');await watcher.evaluate(()=>{const buttons=[...document.querySelectorAll('#mpSpectatorJoin,#mpSpectatorPreviewJoin')];const visible=buttons.find(b=>b.getClientRects().length>0);if(visible&&/加入旁观|Join spectator/i.test(visible.textContent))visible.click();});
  const initial=await waitChild(watcher,({status})=>status.scene==='match'&&status.frame>=10,'actual spectator first frame',105000);proof.joinedAt=initial.status.frame;await note('late spectator saw native game');if(duringPause){await action(players[0],'Escape');await waitChild(players[0],v=>!v.status.paused,'players resumed after late spectator joined');}
  const toggle=await watcher.waitForSelector('#cooperativeSpectatorToggle',{visible:true,timeout:10000});if(await toggle.evaluate(e=>e.getAttribute('aria-expanded')!=='true'))await toggle.click();await watcher.click('#cooperativeSpectatorPause');await watcher.waitForFunction(()=>/继续|恢复|Resume/i.test(document.querySelector('#cooperativeSpectatorPause')?.title??''),{timeout:12000});await sleep(220);const frozen=(await child(watcher)).status.frame,hostStart=(await child(players[0])).status.frame;
  await waitChild(players[0],v=>v.status.frame>=hostStart+8,'players advance during observer pause');await sleep(150);assert.equal((await child(watcher)).status.frame,frozen);proof.pausedAt=frozen;await note('viewer pause did not stop players');
  // Return to live through the real author spectator controls; keyboard playback is independent of the game players.
  await watcher.click('#cooperativeSpectatorLive');await waitChild(watcher,v=>v.status.frame>frozen,'observer resumed');
 }
 if(process.env.TH128_TEST_PALETTE)proof.cirnoPalettes=await observeCoopPalettes({players,watcher,child,until,work});
 await waitChild(players.at(-1),v=>v.status.scene==='match'&&!v.status.paused&&v.status.frame>=45,'fresh recorded inputs');
 await action(players.at(-1),'Escape');await waitChild(players[0],v=>v.status.paused,'common pause for end');const ender=players.at(-1);for(const key of nativeSave?['ArrowDown','ArrowDown','Enter']:['ArrowDown','Enter'])await action(ender,key);const confirm=await waitChild(ender,v=>v.status.confirm==='no'&&v.status.menu===(nativeSave?'save':'end'),'original end confirmation');await (await confirm.f.$('#game')).screenshot({path:join(work,'end-confirm.png')});for(const key of ['ArrowUp','Enter'])await action(ender,key);
 if(nativeSave){await verifyInGameReplaySave({page:ender,frame:confirm.f,until,work});proof.inGameSave=true;}
 const party=[...players,...(watcher?[watcher]:[])];
 await Promise.all(party.map(page=>page.waitForSelector(resultAction('review'),{visible:true,timeout:100000})));
 await note(watcher?'players and spectator received sealed result in the shared room UI':'both players received sealed result in the shared room UI');
 async function download(p,name){
   const dir=join(work,'recordings-'+name);await mkdir(dir);const cdp=await p.createCDPSession();
   await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
   try{
     await clickResult(p,'download');
     const filename=await until('download full '+name,async()=>(await readdir(dir)).find(x=>x.endsWith('.th128mp')));
     return {file:join(dir,filename),bytes:await readFile(join(dir,filename))};
   }finally{await cdp.detach();}
 }
 const first=await download(players[0],'P1'),record=JSON.parse(first.bytes);assert.equal(record.schema,'th128-coop-replay/1');assert.equal(record.header.rules.players,seats);assert.equal(record.tail.reason,'left');assert.ok(record.tail.frameCount>20);assert.equal(record.held.length,record.tail.frameCount*seats);proof.frames=record.tail.frameCount;proof.replaySHA256=createHash('sha256').update(first.bytes).digest('hex');
 if(watcher){const observed=await download(watcher,'observer');assert.deepEqual(observed.bytes,first.bytes);proof.identicalObserverFile=true;}await note('downloaded confirmed original game-input recording');
 const reviewIndex=nativeSave?seats-1:watcher?seats:0,reviewer=party[reviewIndex];
 if(!nativeSave)await clickResult(reviewer,'save');
 await clickResult(reviewer,'review');
 await waitChild(reviewer,v=>v.status.scene==='replay'&&v.status.frame>=4,'post-run replay advances');
 const perspective='.replay-transport button[aria-label="玩家视角"]';
 await (await reviewer.waitForSelector(perspective,{visible:true,timeout:12000})).click();
 await reviewer.click(`[role=option][data-value="${seats-1}"]`);
 await reviewer.waitForFunction((selector,seat)=>document.querySelector(selector)?.textContent.trim()===seat,
   {timeout:12000},perspective,`P${seats}`);
 const closeSelector='.replay-transport button[aria-label="退出播放"]:enabled';
 await reviewer.waitForFunction(selector=>{
   const button=document.querySelector(selector);
   if(!button)return false;
   const bounds=button.getBoundingClientRect();
   return button.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2));
 },{timeout:12000},closeSelector);
 await reviewer.click(closeSelector);
 await waitChild(reviewer,v=>v.status.scene==='title','in-room replay closes back to results');
 await clickResult(reviewer,'library');
 await reviewer.waitForSelector('.replay-file-browser [data-replay-watch]',{visible:true,timeout:35000});
 if(nativeSave)assert.equal(await reviewer.$eval('.replay-file-browser [data-replay-watch]',el=>el.dataset.replayWatch.includes('No.02-')),true);
 proof.localArchive=true;
 async function importReplay(file){
   const bytes=await readFile(file),name=basename(file);
   await reviewer.$eval('.replay-file-browser',(panel,filename,encoded)=>{
     const data=new DataTransfer();
     data.items.add(new File([Uint8Array.from(atob(encoded),value=>value.charCodeAt(0))],filename));
     panel.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));
   },name,bytes.toString('base64'));
   const row=await reviewer.waitForSelector(`[data-replay-watch="replay/${name}"]`,{visible:true,timeout:35000});
   await row.click();
   await (await reviewer.waitForSelector('[data-replay-stage]',{visible:true,timeout:18000})).click();
   return waitChild(reviewer,v=>v.status.scene==='replay'&&v.status.frame>=4,'imported replay advances');
 }
 const imported=await importReplay(first.file);
 if(proof.cirnoPalettes)await verifyRecordedPalettes(record,proof.cirnoPalettes,imported.f,until);
 if(process.env.TH128_TEST_FREEZE_MULTIPLIER){const multiplier=record.header.rules.freezeMotivationMultiplier??1;assert.equal(multiplier,Number(process.env.TH128_TEST_FREEZE_MULTIPLIER));proof.freezeMotivationMultiplier=multiplier;}
 if(process.env.TH128_DIALOGUE_TAPE){
   await importReplay(process.env.TH128_DIALOGUE_TAPE);
   await reviewer.focus('.replay-transport [role=slider]');
   await reviewer.keyboard.press('End');
   const played=await waitChild(reviewer,v=>v.f.evaluate(()=>{const c=document.querySelector('#stage-text');if(c.hidden||Number(c.dataset.messageLines)<1)return false;
     const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let opaque=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>90)opaque++;return opaque>100;
   }),'real original dialogue pixels in the multiplayer bubble',45000);
   await (await played.f.$('main')).screenshot({path:join(work,'original-dialogue.png')});proof.dialoguePixels=true;
 }
 await reviewer.click('.replay-workspace-header .replay-back');
 await reviewer.waitForSelector('.replay-workspace-header',{hidden:true,timeout:15000});
 await note('file reopened in the shared Replay workspace and returned to room');
 const code=new URL(invite(0)).searchParams.get('mpRoom');
 await Promise.all(party.map(async(p,seat)=>{
   if(p!==reviewer)await clickResult(p,'return');
   await p.waitForFunction(code=>[...document.querySelectorAll('#mpRoomView')].some(room=>
     room.querySelector('#mpRoomCode')?.textContent?.trim()===code&&room.querySelector('#mpLeaveRoom')?.getBoundingClientRect().width>0),
   {timeout:45000},code);
   await inspect(p,'07-returned-P'+seat);
 }));
 await note('everyone returned independently through author room owner');return proof;
}
