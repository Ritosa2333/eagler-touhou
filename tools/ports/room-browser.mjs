import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {gamepadProbeBundle,prepareVirtualGamepad,probeNativeGamepad} from './gamepad-probe.mjs';
import {resultCoverage, roomRuntimeTargets, runtimeTargetKey} from './runtime-targets.mjs';
import {assertCliArguments} from '../testing/cli-options.mjs';
import {canonicalRuntimePayload, parseRuntimeGenerationPath, RUNTIME_GENERATION_FILE, validateRuntimeGeneration} from '../../launcher/src/contracts/runtime-generations.mts';

const option=(name,fallback)=>process.argv.find(value=>value.startsWith(`--${name}=`))?.slice(name.length+3)??fallback;
const base=option('url'),out=option('output'),route=option('route','rtc'),players=Number(option('players','2'));
const disconnect=process.argv.includes('--disconnect');
const rollback=process.argv.includes('--rollback');
const delayOnly=process.argv.includes('--no-rollback');
const frames=Number(option('frames','180'));
const language=option('language');
const repeatRoom=process.argv.includes('--repeat-room');
const th05Stock=option('th05-stock')?.split(',').map(Number);
const returningUser=process.argv.includes('--existing-user');
const gamepad=process.argv.includes('--gamepad');
assert.ok(out,'Required: --output=private-directory');
const directory=resolve(out);await mkdir(directory,{recursive:true});
const report={schema:'eagler-touhou/room-browser/1',status:'running',passed:false,startedAt:new Date().toISOString(),url:base,route,players,
  scope:'Real Launcher room controls, actual production Runtime and private installed DATA; desktop browser session acceptance',targets:[]};
report.disconnectRequested=disconnect;report.returningUser=returningUser;
report.rollbackRequested=rollback;
report.delayOnlyRequested=delayOnly;
report.targetFrames=frames;
report.th05Stock=th05Stock;
report.language=language;report.repeatRoom=repeatRoom;
const save=async()=>{
  const pending=resolve(directory,'report.pending.json');
  await writeFile(pending,JSON.stringify(report,null,2)+'\n');
  await rename(pending,resolve(directory,'report.json'));
};
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

async function loadedRoomInputs(page, game, responses) {
  const frame=await (await page.locator('#gameFrame').elementHandle({timeout:5000})).contentFrame();
  assert.ok(frame, 'Missing observed Runtime frame');
  const entry=new URL(frame.url()), pathOffset=entry.pathname.indexOf('/runtime/');
  const runtimePath=pathOffset<0?null:parseRuntimeGenerationPath(entry.pathname.slice(pathOffset+1));
  const assets=responses.get(frame);
  assert.ok(assets, 'Missing observed Runtime responses');
  assert.ok(assets.has(entry.href), 'Missing observed Runtime entry response');
  const program={entry:entry.pathname, generation:runtimePath?.generation??null};
  if(runtimePath){
    const inventoryPath=entry.pathname.slice(0,-runtimePath.file.length)+RUNTIME_GENERATION_FILE;
    const inventory=await page.request.get(new URL(inventoryPath,entry).href,{timeout:5000});
    assert.ok(inventory.ok(), 'Loaded Runtime generation inventory is unavailable');
    const declared=validateRuntimeGeneration(await inventory.json());
    assert.equal(runtimePath.file,declared.entry);
    assert.equal(declared.generation,runtimePath.generation);
    assert.equal(sha256(canonicalRuntimePayload(declared.entry,declared.files)),declared.generation,'Loaded program generation matches its inventory');
    program.files=declared.files;
  }else{
    const root=new URL('./',entry).href;
    const loaded=[...assets.values()].filter(response=>response.url().startsWith(root));
    program.files=[];
    for(const response of loaded){
      const bytes=await response.body();
      assert.ok(bytes.length,'Empty loaded Runtime response');
      program.files.push({path:new URL(response.url()).pathname,bytes:bytes.length,sha256:sha256(bytes)});
    }
  }
  let data;
  if(entry.searchParams.has('th075Assets')){
    assert.equal(game,'th075');
    const index=new URL(entry.searchParams.get('th075Assets'),entry);
    const response=assets.get(index.href);
    assert.ok(response,'Missing observed split DATA index');
    const bytes=await response.body();
    const hash=sha256(bytes);
    assert.equal(hash,entry.searchParams.get('th075AssetsHash'),'Loaded split DATA index matches the launch identity');
    data={source:'split-index',bytes:bytes.length,sha256:hash};
  }else{
    const epoch=Number(entry.searchParams.get('runtimeEpoch')), generation=entry.searchParams.get('gameGeneration');
    assert.ok(generation && Number.isSafeInteger(epoch) && epoch>0,'Runtime loaded without a managed DATA identity');
    data=await page.evaluate(async ({game,generation,epoch})=>{
      const receipt=window.acceptanceData.findLast(value=>value.game===game && value.generation===generation && value.epoch===epoch);
      return receipt ? {...receipt,sha256:await receipt.hash,hash:undefined} : null;
    },{game,generation,epoch});
    assert.ok(data?.bytes>0 && /^[a-f0-9]{64}$/.test(data.sha256),'Missing digest of the DATA supplied to the running Runtime');
    data.source='managed';
  }
  return {program,data};
}
async function completeRoomInstallation(page, file) {
  const dialog=page.locator('.game-install-dialog');
  await page.waitForFunction(()=>document.querySelector('.game-install-dialog, #decisionDialog[open]') ||
    document.querySelector('#mpRoomResourceProgress')?.dataset.status==='ready',null,{timeout:120000});
  if(!await dialog.isVisible())return;
  const importButton=dialog.locator('[data-install-action="import"]');
  const download=dialog.locator('[data-install-action="download"]');
  if(file){
    const chooser=page.waitForEvent('filechooser');
    await importButton.click();
    await (await chooser).setFiles(file);
  }else{
    await dialog.locator('.install-resource-required').waitFor({state:'visible'});
    assert.ok(await download.count(), 'Room requires local DATA; supply its Package path with --packages');
    await download.click();
  }
  await dialog.waitFor({state:'hidden',timeout:120000});
}
async function dismiss(page){
  if(await page.locator('#firstUseNoticeDialog[open]').count()){
    await page.locator('#firstUseNoticeClose').click();await page.waitForFunction(()=>!document.querySelector('#firstUseNoticeDialog')?.open);
  }
}
async function chooseRoomOption(page, id, value) {
  const select = page.locator('#'+id);
  if (await select.inputValue() === value) return;
  const trigger = page.locator(`#${id}-trigger`);
  if (await trigger.isVisible()) {
    await trigger.click();
    await page.locator(`[data-product-choice="${value}"]:visible, [role="option"][data-value="${value}"]:visible`).click();
    assert.equal(await select.inputValue(), value);
  } else {
    await select.selectOption(value);
  }
}
async function roomSnapshot(page){return page.evaluate(()=>({body:document.body.innerText,
  ready:document.querySelector('#mpReady')?.getAttribute('aria-pressed'),
  startDisabled:document.querySelector('#mpStartGame')?.disabled,
  sessions:Object.fromEntries(Object.entries(sessionStorage).filter(([key])=>key.includes('room'))),events:window.acceptanceEvents??[]}));}
async function nativeSnapshot(page, game){return page.evaluate(transportGlobal=>{
  const r=document.querySelector('#gameFrame')?.contentWindow;
  if(!r)return null;
  const transport=r[transportGlobal]??r.__eaglerPeerTransport;
  const runtime=Object.keys(r).filter(key=>/^__th\d+Runtime$/.test(key)).map(key=>r[key])[0];
  const module=runtime?.Module??r.Module,core=runtime?.core??r.core??module;
  let native=null,rollback=null,mpError='';
  for(const name of ['th11_mp_status','_th15_mp_status','_th13_mp_status'])if(typeof core?.[name]==='function'){
    const memory=core.memory?.buffer??module?.HEAPU8?.buffer;
    if(memory)native=Array.from(new Uint32Array(memory,core[name](),24));
  }
  if(typeof core?._th13_mp_rollback_status==='function'){
    const memory=core.memory?.buffer??module?.HEAPU8?.buffer;
    if(memory)rollback=Array.from(new Uint32Array(memory,core._th13_mp_rollback_status(),9));
  }
  if(typeof core?._th13_mp_error==='function'){
    const memory=core.memory?.buffer??module?.HEAPU8?.buffer,p=core._th13_mp_error();
    if(memory&&p){const bytes=new Uint8Array(memory,p),end=bytes.indexOf(0);mpError=new TextDecoder().decode(bytes.subarray(0,end<0?256:end));}
  }
  const options=module?.eaglerOptions??core?.eaglerOptions??{};
  return{active:r.__eaglerNetplayLanActive??(native?!!native[1]:false),
    frame:r.__eaglerNetplayLanFrame??native?.[3]??-1,confirmed:r.__eaglerNetplayLanConfirmed??native?.[4]??-1,
    route:transport?.route??r.__eaglerNetplayTransport??'',
    failed:r.__eaglerNetplayFailed===true||transport?.failed===true,error:r.__eaglerNetplayError||transport?.error||'',native,rollback,mpError,
    transportState:{disconnected:transport?.disconnected===true,recovering:transport?.isRecovering?.()===true},
    state:runtime?.status?.()??null,gameplayStage:r.__eaglerNetplayGameplayStage??null,
    rollback:r.__eaglerNetplayLanRollback??null,resimulated:r.__eaglerNetplayLanResimulated??null,
    initialStock:window.acceptanceInitialStock,
    options:{player:options.netplayPlayer,players:options.netplayPlayerCount,mode:options.netplayMode,adonisMode:options.netplayAdonisMode,prediction:options.netplayPredictionLimit,initialSpares:options.netplayInitialSpares,initialBombs:options.netplayInitialBombs},
    language:typeof module?._th05_codepage==='function'?{codepage:module._th05_codepage(),
      config:new TextDecoder().decode(module.FS.readFile('/data/config.ini')),simplifiedGlyphs:module.eaglerFontStats?.simplifiedGlyphs??0,
      practiceLabel:(()=>{const ptr=module._th05_practice_label();let end=ptr;while(module.HEAPU8[end])end++;return new TextDecoder().decode(module.HEAPU8.subarray(ptr,end));})()}:null,
    events:window.acceptanceEvents??[]};
},PRODUCT_GAMES[game].multiplayer.peerTransportGlobal);}
function checkLanguage(states){
  if(!language)return;
  for(const state of states){
    assert.equal(state.language?.codepage,language==='ja'?932:936,'Native game text must retain the selected language');
    assert.equal(state.language.config,language==='ja'?'':'MOD_FILE = chs.dat\n');
    assert.equal(state.language.practiceLabel,language==='ja'?'無敵':'无敌');
  }
}
try{
  await save();
  assertCliArguments(process.argv.slice(2), {
    values:['url','output','route','players','frames','language','th05-stock','game','packages'],
    flags:['disconnect','rollback','no-rollback','repeat-room','existing-user','gamepad'],
  });
  assert.ok(base,'Required: --url=local-launcher');
  assert.ok(['rtc','relay'].includes(route));assert.ok([2,3].includes(players));
  assert.ok(Number.isSafeInteger(frames)&&frames>=180&&frames<=3600);
  assert.ok(!rollback||!delayOnly);
  if(language)assert.ok(['ja','lang_zh-hans'].includes(language));
  if(th05Stock)assert.ok(th05Stock.length===2&&Number.isInteger(th05Stock[0])&&th05Stock[0]>=0&&th05Stock[0]<=5&&Number.isInteger(th05Stock[1])&&th05Stock[1]>=0&&th05Stock[1]<=3);
  const targets=await roomRuntimeTargets({game:option('game'),players});
  const packages=option('packages')?JSON.parse(await readFile(resolve(option('packages')),'utf8')):{};
  const gamepadBundle=gamepad?await gamepadProbeBundle():null;
  const {launchBrowser}=await import('../browser/launch.mjs');
  report.commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();
  const harness=await readFile(new URL(import.meta.url));
  report.harnessSha256=createHash('sha256').update(harness).digest('hex');
  if(gamepad){report.gamepadProbeSha256=createHash('sha256').update(await readFile(new URL('./gamepad-probe.mjs',import.meta.url))).digest('hex');report.gamepadBundleSha256=createHash('sha256').update(gamepadBundle).digest('hex');await writeFile(resolve(directory,'gamepad-bundle.js'),gamepadBundle);await writeFile(resolve(directory,'gamepad-probe.mjs'),await readFile(new URL('./gamepad-probe.mjs',import.meta.url)));}
  await writeFile(resolve(directory,'harness.mjs'),harness);
  for(const target of targets){
    const {game}=target;
    const browser=await launchBrowser({args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling','--disable-renderer-backgrounding']});report.browser=browser.version();
    const contexts=[],pages=[],runtimeResponses=[],record={id:runtimeTargetKey(target),game,players,route,steps:[],errors:[],consoleErrors:[],httpErrors:[]};report.targets.push(record);
    const step=async(name,operation)=>{record.stage=name;record.steps.push({name,at:new Date().toISOString()});await save();return operation();};
    try{
      for(let seat=0;seat<players;seat++){
        const context=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(context);
        if(language)await context.addInitScript(({game,language})=>{for(const product of [game,game+'mp'])localStorage.setItem('eagler-touhou-language-v1-'+product,language);},{game,language});
        if(returningUser)await context.addInitScript(()=>localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1'));
        if(gamepad)await prepareVirtualGamepad(context,gamepadBundle);
        if(route==='relay')await context.addInitScript(()=>Object.defineProperty(window,'RTCPeerConnection',{value:undefined,configurable:true}));
        await context.addInitScript(()=>{
          if(window!==window.top){
            const identity=new URL(location.href).searchParams;
            if(identity.get('managedData')!=='1'||window.frameElement?.id!=='gameFrame')return;
            const owner=window.parent, original=owner.__eaglerPrepareManagedRuntimeDataV1;
            if(typeof original!=='function')return;
            const unwrap=()=>{if(owner.__eaglerPrepareManagedRuntimeDataV1===observe)owner.__eaglerPrepareManagedRuntimeDataV1=original;};
            const observe=async request=>{
              unwrap();
              const receipt=await original(request);
              const hash=(async()=>{
                const buffer=receipt.buffer??await receipt.blob.arrayBuffer();
                const digest=await owner.crypto.subtle.digest('SHA-256',buffer);
                return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
              })().catch(()=>null);
              owner.acceptanceData.push({game:request.game,generation:request.generation,epoch:request.epoch,
                bytes:receipt.bytes,fileId:receipt.fileId,hash});
              return receipt;
            };
            owner.__eaglerPrepareManagedRuntimeDataV1=observe;
            addEventListener('pagehide',unwrap,{once:true});
            return;
          }
          window.acceptanceData=[];
          window.acceptanceEvents=[];addEventListener('message',event=>{
          if(event.source===document.querySelector('#gameFrame')?.contentWindow&&event.data?.protocol==='eagler-touhou/1'){
            acceptanceEvents.push(event.data);
            const m=event.source.Module;
            if(event.data.event==='first-frame'&&typeof m?._th05_coop_value==='function')window.acceptanceInitialStock=Array.from({length:m.eaglerOptions.netplayPlayerCount},(_,seat)=>[m._th05_coop_value(seat,0),m._th05_coop_value(seat,1)]);
          }
        });});
        const page=await context.newPage();pages.push(page);
        const responses=new Map();runtimeResponses.push(responses);
        page.on('response',response=>{
          const request=response.request();
          if(!response.ok()||!['document','script','fetch','xhr'].includes(request.resourceType()))return;
          let frame;
          try {frame=request.frame();} catch {return;}
          if(frame.parentFrame()!==page.mainFrame())return;
          if(!/\.(?:html?|m?js|wasm|json)$/.test(new URL(response.url()).pathname))return;
          if(!responses.has(frame))responses.set(frame,new Map());
          responses.get(frame).set(response.url(),response);
        });
        page.on('pageerror',error=>record.errors.push({seat,error:String(error)}));
        page.on('console',message=>{if(message.type()==='error')record.consoleErrors.push({seat,stage:record.stage,text:message.text()});});
        page.on('response',response=>{if(response.status()>=400&&!response.url().endsWith('/favicon.ico'))record.httpErrors.push({seat,url:response.url(),status:response.status()});});
        await step(`P${seat+1}-directory`,async()=>{
          await page.goto(new URL('lobby.html',base).href);
          await page.locator('#createButton:not([disabled])').waitFor({state:'visible'});
          await dismiss(page);
        });
        await step(`P${seat+1}-room`,async()=>{
          await page.locator(seat===0?'#createButton':'#codeButton').click();
          await page.locator('#submitRoom').waitFor({state:'visible'});
          if(seat===0 || await page.locator('#gameSelect-trigger:visible, #gameSelect:visible').count()) {
            await chooseRoomOption(page,'gameSelect',game+'mp');
          }
          if(seat===0){
            await chooseRoomOption(page,'capacitySelect',String(players));
            if(!PRODUCT_GAMES[game].multiplayer.inGameSelection)await chooseRoomOption(page,'difficultySelect','1');
            await chooseRoomOption(page,'visibilitySelect','private');
          }
          else await page.locator('#roomCodeInput').fill(record.room);
          await page.locator('#submitRoom').click();await page.locator('#mpRoomCode').waitFor({state:'visible'});
          record.room=(await page.locator('#mpRoomCode').innerText()).trim();
          await completeRoomInstallation(page,packages[game]);
          const me=page.locator(`[data-mp-seat-me="${seat}"]`);
          await page.waitForFunction(seat=>{
            const me=document.querySelector(`[data-mp-seat-me="${seat}"]`),drop=document.querySelector(`[data-mp-seat-drop="${seat}"] button`);
            return me?.hidden===false||drop?.disabled===false&&drop.getClientRects().length>0;
          },seat);
          // Auto-assignment may hide the claim button between the wait and
          // interaction. Check both controls atomically against the current DOM.
          await page.evaluate(seat=>{
            const me=document.querySelector(`[data-mp-seat-me="${seat}"]`),drop=document.querySelector(`[data-mp-seat-drop="${seat}"] button`);
            if(me?.hidden!==false&&drop&&!drop.disabled&&drop.getClientRects().length)drop.click();
          },seat);
          await page.waitForFunction(seat=>document.querySelector(`[data-mp-seat-me="${seat}"]`)?.hidden===false,seat);
          if(await page.locator('#mpMusicSelect').count())await page.locator('#mpMusicSelect').selectOption('none',{force:true});
        });
      }
      for(let seat=0;seat<players;seat++)await step(`P${seat+1}-ready`,async()=>{
        const reload=pages[seat].locator('.room-resource-reload-confirm');
        if(await reload.isVisible())await reload.click();
        if(await pages[seat].locator('#mpRoomResourceRetry').isVisible())await pages[seat].locator('#mpRoomResourceRetry').click();
        await pages[seat].waitForFunction(()=>document.querySelector('#decisionDialog')?.open||document.querySelector('#mpReady')?.disabled===false,null,{timeout:120000});
        if(await pages[seat].locator('#decisionDialog[open]').count())await pages[seat].locator('#decisionConfirm').click();
        await pages[seat].locator('#mpReady').click();
        await pages[seat].waitForFunction(()=>document.querySelector('#mpReady')?.getAttribute('aria-pressed')==='true',null,{timeout:120000});
      });
      // Joining/importing can finish a pending loadout or resource change after
      // another seat first readies. Reconfirm against the final shared settings.
      if(game==='th05'&&th05Stock)await step('team-initial-stock',async()=>{
        await pages[0].locator('#roomWorkspaceTab-game').click();
        await pages[0].locator('#mpTh05InitialSpares').selectOption(String(th05Stock[0]),{force:true});
        await pages[0].waitForFunction(spares=>Number(document.querySelector('#mpTh05InitialSpares')?.value)===spares,th05Stock[0]);
        await pages[0].locator('#mpTh05InitialBombs').selectOption(String(th05Stock[1]),{force:true});
        for(const page of pages)await page.waitForFunction(([spares,bombs])=>Number(document.querySelector('#mpTh05InitialSpares')?.value)===spares&&Number(document.querySelector('#mpTh05InitialBombs')?.value)===bombs,th05Stock);
        for(const page of pages.slice(1))assert.ok(await page.locator('#mpTh05InitialSpares').isDisabled(),'Guest stock settings must be readonly');
        assert.ok((await Promise.all(pages.map(page=>page.locator('#mpReady').getAttribute('aria-pressed')))).every(value=>value!=='true'),'Team stock changes must clear every ready flag');
        await pages[0].locator('#mpRoomSettings').screenshot({path:resolve(directory,'th05-stock-settings.png')});
        await pages[0].locator('#roomWorkspaceTab-chat').click();
      });
      if(rollback||delayOnly)await step(rollback?'enable-rollback':'disable-rollback',async()=>{
        await pages[0].locator('#roomWorkspaceTab-game').click();
        const toggle=pages[0].locator('#mpRollbackToggle');await toggle.waitFor({state:'visible'});
        if(await toggle.getAttribute('aria-checked')==='true')await toggle.click();
        await pages[0].waitForFunction(()=>document.querySelector('#mpRollbackToggle')?.getAttribute('aria-checked')==='false');
        if(rollback){await toggle.click();
          await pages[0].waitForFunction(()=>document.querySelector('#mpRollbackToggle')?.getAttribute('aria-checked')==='true');}
        await pages[0].locator('#roomWorkspaceTab-chat').click();
      });
      for(const page of pages)if(await page.locator('#mpReady').getAttribute('aria-pressed')!=='true'){
        await page.locator('#mpReady').click();await page.waitForFunction(()=>document.querySelector('#mpReady')?.getAttribute('aria-pressed')==='true');
      }
      record.ready=await Promise.all(pages.map(roomSnapshot));
      const snapshotNative=page=>nativeSnapshot(page,game);
      if(language){record.previewLanguage=await Promise.all(pages.map(snapshotNative));checkLanguage(record.previewLanguage);}
      await step('synchronized-start',async()=>{
        // A late resource reload can retire a READY toggle that was applied
        // just before it; re-assert both seats before waiting for Start.
        for(const page of pages){
          if(await page.locator('#mpReady').getAttribute('aria-pressed')!=='true'&&await page.locator('#mpReady').isEnabled()){
            record.steps.push({name:'ready-reassert',at:new Date().toISOString()});
            await page.locator('#mpReady').click();
          }
        }
        for(const page of pages)await page.waitForFunction(()=>document.querySelector('#mpReady')?.getAttribute('aria-pressed')==='true',null,{timeout:60000});
        await pages[0].waitForFunction(()=>!document.querySelector('#mpStartGame')?.disabled,null,{timeout:30000});
        const previousEvents=await Promise.all(pages.map(page=>page.evaluate(()=>window.acceptanceEvents.length)));
        await pages[0].locator('#mpStartGame').click();
        const matchStarted=(from)=>window.acceptanceEvents.slice(from).some(event=>event.event==='first-frame'&&event.launchSerial!==0);
        await Promise.all(pages.map(async (page,seat)=>{
          const from=previousEvents[seat];
          await page.waitForFunction(from=>document.querySelector('#decisionDialog')?.open||
            window.acceptanceEvents.slice(from).some(event=>event.event==='first-frame'&&event.launchSerial!==0),from,{timeout:120000});
          if(await page.locator('#decisionDialog[open]').count()){
            const message=await page.locator('#decisionDialog').innerText();
            assert.match(message,/无音乐|without (?:background )?music|no (?:background )?music/i,'Unexpected launch confirmation');
            (record.launchConfirmations??=[]).push(message);
            await page.locator('#decisionConfirm').click();
          }
          await page.waitForFunction(matchStarted,from,{timeout:120000});
        }));
      });
      await step('loaded-program-and-data',async()=>{
        record.inputs=[];
        for(let seat=0;seat<pages.length;seat++)record.inputs.push(await loadedRoomInputs(pages[seat],game,runtimeResponses[seat]));
      });
      if(PRODUCT_GAMES[game].multiplayer.inGameSelection)await step('native-versus-selection',async()=>{
        for(let round=0;round<12;round++)for(const page of pages){
          await page.bringToFront();await page.frameLocator('#gameFrame').locator('canvas').first().focus();
          await page.keyboard.press('z',{delay:100});await page.waitForTimeout(220);
        }
        for(const page of pages)await page.keyboard.down('Control');
        await pages[0].waitForTimeout(1600);for(const page of pages)await page.keyboard.up('Control');
      });
      await step(`actual-native-frame-${frames}`,async()=>{
        const deadline=Date.now()+120000;
        while(true){record.native=await Promise.all(pages.map(snapshotNative));
          if(record.native.every(state=>state?.active&&state.frame>=frames))break;
          if(record.native.some(state=>state?.failed||state?.error))throw Error('Native session failed: '+JSON.stringify(record.native));
          if(Date.now()>deadline)throw Error(`Native session did not reach frame ${frames}: `+JSON.stringify(record.native));
          await pages[0].waitForTimeout(200);
        }
        for(let seat=0;seat<players;seat++){
          const state=record.native[seat];assert.equal(state.options.player,seat);assert.equal(state.options.players,players);assert.equal(state.options.mode,'lan');assert.equal(state.route,route);
          if(game==='th09')assert.equal(state.state?.session?.[0],1,'TH09 must enter an actual versus match');
          await pages[seat].screenshot({path:resolve(directory,`${game}-${players}p-${route}-p${seat+1}.png`)});
          await pages[seat].frameLocator('#gameFrame').locator('canvas').first().screenshot({path:resolve(directory,`${game}-${players}p-${route}-p${seat+1}-canvas.png`)});
        }
      });
      if(rollback)assert.ok(record.native.every(state=>state.options.adonisMode!==1&&state.options.prediction===PRODUCT_GAMES[game].multiplayer.inputTiming.sendPredictionLimit),'Launcher must send rollback timing and limits to every native seat');
      if(delayOnly)assert.ok(record.native.every(state=>state.options.adonisMode===1&&state.rollback===0),'Delay-only rooms must disable native prediction');
      if(game==='th05'&&th05Stock)for(const state of record.native){assert.equal(state.options.initialSpares,th05Stock[0]);assert.equal(state.options.initialBombs,th05Stock[1]);assert.deepEqual(state.initialStock,Array.from({length:players},()=>[th05Stock[0]+1,th05Stock[1]]));}
      checkLanguage(record.native);
      if(repeatRoom)await step('native-room-return-and-second-start',async()=>{
        assert.equal(game,'th05','Native pause-menu coordinates are TH05-specific');
        const host=pages[0],epochs=await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#gameFrame').src)));
        await host.frameLocator('#gameFrame').locator('canvas').focus();await host.keyboard.press('Escape',{delay:100});
        for(const page of pages)await page.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow.Module._th05_input_scene()===0);
        await host.frameLocator('#gameFrame').locator('canvas').screenshot({path:resolve(directory,'th05-pause-language.png')});
        for(const key of ['ArrowDown','ArrowDown','z']){await host.keyboard.press(key,{delay:100});await host.waitForTimeout(100);}
        for(const page of pages)await page.waitForFunction(()=>window.acceptanceEvents?.some(event=>event.event==='room-menu')&&document.querySelector('#gameFrame')?.contentWindow.Module._th05_scene()===2,null,{timeout:30000});
        record.returnedLanguage=await Promise.all(pages.map(snapshotNative));checkLanguage(record.returnedLanguage);
        const previousFrames=await Promise.all(pages.map(page=>page.evaluate(()=>acceptanceEvents.filter(e=>e.event==='first-frame').length)));
        for(const page of pages){await page.waitForFunction(()=>!document.querySelector('#mpReady')?.disabled);if(await page.locator('#mpReady').getAttribute('aria-pressed')!=='true')await page.locator('#mpReady').click();}
        await host.waitForFunction(()=>!document.querySelector('#mpStartGame')?.disabled);await host.locator('#mpStartGame').click();
        for(let seat=0;seat<players;seat++)await pages[seat].waitForFunction(previous=>acceptanceEvents.filter(e=>e.event==='first-frame').length>previous&&document.querySelector('#gameFrame')?.contentWindow.__eaglerNetplayLanFrame>=180,previousFrames[seat],{timeout:120000});
        record.secondNative=await Promise.all(pages.map(snapshotNative));checkLanguage(record.secondNative);
        assert.deepEqual(await Promise.all(pages.map(page=>page.evaluate(()=>document.querySelector('#gameFrame').src))),epochs,'Room return and restart retain the initialized engine');
      });
      if(gamepad)await step('native-gamepad-sampling',async()=>{
        record.gamepad=[];
        for(const page of pages){const frame=await(await page.locator('#gameFrame').elementHandle()).contentFrame();
          assert.ok(frame,'Actual Runtime frame required');
          try{record.gamepad.push({passed:true,...await probeNativeGamepad(page,frame)});}catch(error){record.gamepad.push({passed:false,error:String(error.stack||error)});}}
      });
      if(disconnect)await step('peer-departure-and-freeze',async()=>{
        record.disconnect={before:await Promise.all(pages.map(snapshotNative)),requestedAt:new Date().toISOString()};
        await contexts.pop().close();pages.pop();
        const deadline=Date.now()+(route==='relay'?35000:20000);
        while(true){
          const current=await snapshotNative(pages[0]);
          const playerOpen=await pages[0].locator('#player').evaluate(element=>element.classList.contains('open'));
          const notified=await pages[0].locator('#netplayConnectionReturn').isVisible();
          if(current?.failed||current?.error||!playerOpen||notified){record.disconnect.after={native:current,playerOpen,notified};break;}
          if(Date.now()>deadline)throw Error('Departed peer did not reach the remaining client');
          await pages[0].waitForTimeout(100);
        }
        await pages[0].waitForTimeout(800);
        record.disconnect.settled=await snapshotNative(pages[0]);
        if(record.disconnect.after.playerOpen&&record.disconnect.after.native?.frame>=0)
          assert.equal(record.disconnect.settled?.frame,record.disconnect.after.native.frame,'Native world must stop advancing after disconnect');
        if(await pages[0].locator('#netplayConnectionReturn').isVisible()){
          record.disconnect.notification=await pages[0].locator('#netplayConnectionWindow').innerText();
          await pages[0].locator('#netplayConnectionReturn').click();
          await pages[0].waitForFunction(()=>!document.querySelector('#player')?.classList.contains('open'),null,{timeout:30000});
          assert.equal((await pages[0].locator('#mpRoomCode').innerText()).trim(),record.room,'Disconnect return keeps the same room');
          record.disconnect.returnedToRoom=true;
        }
      });
      assert.deepEqual(record.errors,[]);
      // Discovery falls back to the same-origin download when unavailable;
      // the router also returns 503 when no media node has this file yet.
      // Retain discovery misses as evidence;
      // actual DATA, language, Runtime and artwork responses must still succeed.
      const discoveryUnavailable=failure=>[404,405,503].includes(failure.status)&&new URL(failure.url).pathname==='/_eagler/resource-routes';
      record.discoveryMisses=record.httpErrors.filter(discoveryUnavailable);
      const requiredFailures=record.httpErrors.filter(failure=>!discoveryUnavailable(failure));
      const nonCardFailures=requiredFailures.filter(failure=>!/\/assets\/th\d+-card\.(?:webp|png|jpe?g)$/.test(new URL(failure.url).pathname));
      assert.deepEqual(nonCardFailures,[]);
      if(gamepad){record.stage='native-gamepad-sampling';assert.ok(record.gamepad.every(result=>result.passed),JSON.stringify(record.gamepad.filter(result=>!result.passed)));}
      record.runtimePassed=true;
      record.stage='site-assets';assert.deepEqual(requiredFailures,[]);record.passed=true;
    }catch(error){record.passed=false;record.error=String(error.stack||error);record.failure=await Promise.all(pages.map(page=>roomSnapshot(page).catch(error=>({error:String(error)}))));
      if(pages.length){
        record.inputs??=[];
        for(let seat=0;seat<pages.length;seat++)if(!record.inputs[seat]){
          record.inputs[seat]=null;
          try{record.inputs[seat]=await loadedRoomInputs(pages[seat],game,runtimeResponses[seat]);}
          catch(inputError){(record.inputErrors??=[]).push({seat,error:String(inputError)});}
        }
      }
      for(let seat=0;seat<pages.length;seat++)await pages[seat].screenshot({path:resolve(directory,`${game}-failure-p${seat+1}.png`)}).catch(()=>{});
    }finally{try{for(const context of contexts)await context.close();}finally{await browser.close();}await save();console.log(`${game}: ${record.passed?'PASS':record.runtimePassed?'NATIVE PASS / SITE ASSETS FAIL':'FAIL'} at ${record.stage} ${record.error?.split('\n')[0]??''}`);}
  }
  report.coverage=resultCoverage(targets.map(runtimeTargetKey),report.targets);
  report.passed=report.coverage.complete;
  report.status=report.passed?'passed':'failed';
}catch(error){report.status='failed';report.failure=String(error.stack||error);console.error(error.message);}
finally{report.finishedAt=new Date().toISOString();await save();}
if(!report.passed)process.exitCode=1;
