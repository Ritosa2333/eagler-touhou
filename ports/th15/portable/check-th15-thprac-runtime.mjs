// Actual BrowserRuntime input/filter/touch owners, with stopped-RAF logical ticks.
// Private original assets only. Not a real-handset or native-execution claim.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
const root=resolve(import.meta.dirname,'../web');
const build=process.env.TH15_THPRAC_BROWSER_BUILD||resolve(root,'artifacts/thprac-purple-browser-check');
const assets=process.env.TH15_THPRAC_BROWSER_ASSETS||resolve(root,'artifacts/thprac-private-assets');
const shared=process.env.TH15_SHARED_FONT_ROOT||assets;
const fonts=(await readdir(resolve(assets,'fonts'))).filter(n=>n.endsWith('.bin'));
const files=new Map([['/module.mjs',resolve(build,'th15-application.mjs')],['/th15-application.wasm',resolve(build,'th15-application.wasm')],['/th15.dat',process.env.TH15_ORIGINAL_DAT||resolve(assets,'th15.dat')],['/msgothic.ttc',resolve(shared,'msgothic.ttc')],['/unifont.otf',resolve(shared,'unifont.otf')],...fonts.map(n=>['/fonts/'+n,resolve(assets,'fonts',n)])]);
const html='<canvas id="canvas" width="640" height="480"></canvas><script type="module">import create from "/module.mjs";window.fixture=await create({canvas:document.querySelector("canvas"),eaglerOptions:{thpracEnabled:true,thpracLocale:"en"}});</script>';
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}if(!files.has(path)){res.writeHead(404).end();return;}res.setHeader('Content-Type',path.endsWith('.mjs')?'text/javascript':path.endsWith('.wasm')?'application/wasm':'application/octet-stream');res.end(await readFile(files.get(path)));}catch(e){res.writeHead(500).end(String(e));}});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;const observations=[],errors=[];
try{
 browser=await launchBrowser();const page=await browser.newPage({viewport:{width:900,height:650},hasTouch:true});page.on('pageerror',e=>errors.push(String(e)));
 const initialize=async fonts=>{
  const c=fixture;c.FS.mkdir('/fonts');c.FS.mkdir('/save');
  for(const p of ['/th15.dat','/msgothic.ttc','/unifont.otf',...fonts.map(n=>'/fonts/'+n)]){
   const response=await fetch(p);if(!response.ok)throw Error('Missing '+p);
   c.FS.writeFile(p,new Uint8Array(await response.arrayBuffer()));
  }
  window.read=(p,n)=>Array.from(c.HEAP32.subarray(p/4,p/4+n));window.state=()=>read(c._th15_probe_state(),16);window.prac=()=>read(c._th15_probe_practice_state(),20);window.options=()=>read(c._th15_probe_practice_options(),13);window.config=()=>read(c._th15_probe_practice_config(),8);window.world=()=>Array.from(c.HEAPU32.subarray(c._th15_probe_world_state()/4,c._th15_probe_world_state()/4+16));
  window.error=()=>{const p=c._th15_error();return new TextDecoder().decode(c.HEAPU8.subarray(p,c.HEAPU8.indexOf(0,p)));};
  c.resetBrowserKeyboard=()=>{};c._th15_music_enabled(0);c._th15_render_scale(1);if(!c._th15_initialize())throw Error(error());c._th15_loop_start();c._th15_loop_stop();
  window.step=()=>{c._sdl_defer(1);const ok=c._th15_probe_tick();c._sdl_commit();c._sdl_defer(0);if(!ok)throw Error(error()+' '+state());return state();};window.frames=n=>{for(let i=0;i<n;i++)step();};
  window.key=scan=>{c._th15_key(scan,1);frames(2);c._th15_key(scan,0);frames(2);};
  window.shortcut=bits=>{c.eaglerControls={thpracKeyboardBits:bits};frames(2);c.eaglerControls={thpracKeyboardBits:0};frames(2);};
  window.menu=(screen,phase=2)=>{for(let i=0;i<350;i++){if(state()[0]===0&&state()[8]===screen&&state()[9]===phase)return;step();}throw Error('Menu timeout '+screen+' '+state());};
  window.choose=(cursor,screen)=>{for(let i=0;i<20&&state()[10]!==cursor;i++)key(208);if(state()[10]!==cursor)throw Error('Cursor '+state());key(44);menu(screen);};
  window.tap=(x,y)=>{c._th15_touch(1,9,x/640,y/480);step();c._th15_touch(0,9,x/640,y/480);step();c._th15_touch(2,9,x/640,y/480);step();};
  window.drag=(x,y,toX,toY)=>{c._th15_touch(1,9,x/640,y/480);step();c._th15_touch(0,9,x/640,y/480);step();for(let i=1;i<=12;i++){c._th15_touch(1,9,(x+(toX-x)*i/12)/640,(y+(toY-y)*i/12)/480);step();}c._th15_touch(2,9,toX/640,toY/480);step();};
  menu(1);
 };
 async function openTitle(){
  await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>window.fixture,null,{timeout:90000});
  await page.evaluate(initialize,fonts);
 }
 await openTitle();
 observations.push(await page.evaluate(()=>{shortcut(512);if(!prac()[4])throw Error('Mobile F12 missing');shortcut(512);if(prac()[4])throw Error('Mobile F12 cannot close');choose(2,6);choose(1,7);choose(0,9);frames(20);if(!prac()[1])throw Error('Practice overlay missing');return {kind:'BrowserRuntime native Practice via authoritative keys',state:state(),practice:prac()};}));
 await page.locator('canvas').screenshot({path:resolve(build,'runtime-practice-mobile.png')});
 await page.evaluate(()=>{tap(525,172);tap(300,262);if(prac()[9]!==4)throw Error('Real touch popup section '+prac());key(44);for(let i=0;i<240&&state()[0]!==1;i++)step();if(state()[0]!==1||!prac()[7])throw Error('Real input practice launch '+state());fixture._th15_probe_protection(900);frames(40);shortcut(256);if(!prac()[5])throw Error('Mobile Tab missing');shortcut(1);shortcut(2);if(!prac()[11])throw Error('Mobile F1 missing');shortcut(2);shortcut(1);shortcut(512);tap(100,73);tap(411,97);if(!options()[2])throw Error('Disable Z owner missing');shortcut(512);fixture._th15_key(44,1);frames(2);if(world()[2]&1)throw Error('Disable Z not applied to authoritative frame');fixture._th15_key(44,0);frames(2);shortcut(512);tap(411,97);shortcut(512);fixture._th15_key(44,1);frames(2);if(!(world()[2]&1))throw Error('Restored Z not applied to authoritative frame');fixture._th15_key(44,0);frames(2);});
 observations.push({kind:'Mobile F12/Tab/Backspace/F1 and actual gameplay disable-Z filter',passed:true});
 await page.evaluate(()=>{shortcut(512);tap(18,174);if(!options()[5])throw Error('Keyboard monitor checkbox');tap(100,200);frames(3);fixture._th15_key(44,1);frames(10);fixture._th15_key(44,0);frames(10);});
 await page.locator('canvas').screenshot({path:resolve(build,'runtime-key-monitor.png')});
 const downloadPending=page.waitForEvent('download',{timeout:10000});await page.evaluate(()=>tap(260,200));const download=await downloadPending;assert.equal(download.suggestedFilename(),'APS.csv');const stream=await download.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();assert.ok(csv.startsWith('frame,aps,up,down,left,right,Z,X,C,D,Ctrl,Shift\n'));assert.ok(csv.split('\n').some(line=>/^\d+,\d+,-,-,-,-,O,/.test(line)));observations.push({kind:'Actual monitor recording and browser APS.csv download',rows:csv.trim().split('\n').length-1});
 await page.evaluate(()=>{tap(18,174);tap(18,148);if(!options()[4])throw Error('Fast retry checkbox');shortcut(512);fixture._th15_probe_protection(0);frames(2);if(!fixture._th15_probe_player_hit())throw Error('Hit event failed');});
 const retry=await page.evaluate(()=>{const trace=[];let maximum=0,seenPause=false,restarted=false,previous=state()[5];for(let i=0;i<200;i++){step();maximum=Math.max(maximum,prac()[12]);seenPause||=fixture._th15_phase()===2;trace.push([state()[5],prac()[12],world()[5],fixture._th15_phase()]);if(state()[5]<previous&&prac()[7]){restarted=true;break;}previous=state()[5];}if(!restarted||maximum<1)throw Error('Fast retry did not consume native countdown '+JSON.stringify(trace));return {kind:'Real hit -> native death -> fast retry -> replacement run',maximum,seenPause,restarted,trace};});observations.push(retry);
 await page.locator('canvas').screenshot({path:resolve(build,'runtime-fast-retry.png')});
 observations.push(await page.evaluate(()=>{shortcut(512);const before=options()[2];fixture._th15_touch(1,19,411/640,97/480);frames(1);fixture._th15_touch(0,19,411/640,97/480);fixture._th15_touch(2,19,411/640,97/480);frames(3);if(options()[2]===before)throw Error('Quick touch F12 click lost between simulation ticks');tap(411,97);shortcut(512);return {kind:'Quick F12 touch down/up between ticks',passed:true};}));
 await page.evaluate(()=>{fixture._th15_keys_clear();frames(2);if(prac()[12])throw Error('Blur input countdown retained');});
 await page.evaluate(()=>{frames(40);key(1);frames(30);if(fixture._th15_phase()!==2)throw Error('Pause not active '+state());key(16);menu(1);choose(2,6);choose(1,7);for(let i=0;i<3;i++)key(205);if(state()[10]!==3)throw Error('Reisen selection '+state());key(44);menu(9);frames(20);});
 await page.locator('canvas').screenshot({path:resolve(build,'runtime-reisen-config.png')});
 observations.push(await page.evaluate(()=>{const before=config();drag(375,382,425,382);if(config()[5]<=before[5])throw Error('Touch value drag missing '+config());tap(370,252);if(config()[0]===before[0])throw Error('Touch life slider missing');drag(600,250,600,430);return {kind:'Real touch slider/drag and scrollbar',before,after:config()};}));
 await page.locator('canvas').screenshot({path:resolve(build,'runtime-reisen-scrolled.png')});
 for(const count of [1,2,3]){
  observations.push(await page.evaluate(count=>{tap([0,340,410,500][count],420);if(config()[7]!==count)throw Error('Shield touch config '+count+' '+config());key(44);for(let i=0;i<240&&state()[0]!==1;i++)step();fixture._th15_probe_protection(900);frames(40);const shield=()=>read(fixture._th15_probe_shield_state(),10),initial=shield(),lives=world()[8],bombs=world()[10];if(initial[0]!==count||initial[1]!==1||initial[4]!==0)throw Error('Shield initialization '+initial);if(initial[5]!==Number(count===3)||initial[6]!==Number(count>=2))throw Error('Shield ANM children '+initial);const trace=[initial];for(let remaining=count-1;remaining>=0;remaining--){if(!fixture._th15_probe_player_hit())throw Error('Shield hit event');frames(2);const s=shield();if(s[0]!==remaining||world()[8]!==lives||world()[10]!==bombs||prac()[17]!==0)throw Error('Shield hit not cancelled '+s+' '+world());trace.push(s);frames(35);}if(shield()[1]!==0)throw Error('Last shield not exhausted '+shield());return {kind:'Real Reisen shield ANM initialization and all hit cancellations',count,trace,lives,bombs};},count));
  if(count!==3)await page.evaluate(()=>{key(1);frames(30);key(16);menu(1);choose(2,6);choose(1,7);key(44);menu(9);frames(20);drag(600,250,600,430);});
 }
 await openTitle();
 const run=await page.evaluate(()=>{
  const practice=()=>{choose(2,6);choose(1,7);choose(0,9);frames(20);};
  const launch=()=>{
   const start=state()[7];key(44);
   for(let n=0;n<240&&state()[0]!==1;n++)step();
   if(state()[0]!==1||state()[2]!==6||prac()[10]!==52)throw Error('Stage 6 final spell missing '+state());
   return state()[7]-start;
  };
  const pause=()=>{key(1);frames(30);if(fixture._th15_phase()!==2)throw Error('Pause failed '+state());};
  const counters=()=>prac().slice(17,19);
  practice();
  for(let stage=1;stage<6;stage++)key(205);
  key(208);key(205);key(205);key(208);key(203);key(208);key(203);
  const first=launch();
  fixture._th15_probe_protection(2000);fixture._th15_key(44,1);
  const spell=()=>read(fixture._th15_probe_spell_state(),6);
  for(let n=0;n<1300&&!spell()[5];n++)step();
  fixture._th15_key(44,0);
  if(spell()[1]!==103||!spell()[5])throw Error('Final spell did not finish '+spell());
  pause();key(16);menu(1);practice();
  const reentry=launch();frames(280);
  const pixels=fixture._th15_probe_pixels(),bullets=world()[14];
  let bright=0;
  for(let y=80;y<420;y++)for(let x=60;x<380;x++){
   const p=pixels+(y*640+x)*4;
   if(fixture.HEAPU8[p]>220&&fixture.HEAPU8[p+1]>220&&fixture.HEAPU8[p+2]>220)bright++;
  }
  shortcut(256);
  for(let n=0;n<950&&!prac()[17];n++)step();
  frames(120);key(45);frames(15);
  const spent=counters();
  pause();key(1);frames(38);const resumed=counters();
  pause();key(19);frames(58);
  if(fixture._th15_phase()!==1||state()[2]!==6||prac()[10]!==52||state()[5]>=280)throw Error('Esc+R did not restart the spell '+state());
  return {kind:'Final spell exit and practice restart',first,reentry,bullets,bright,spent,resumed,restarted:counters()};
 });
 observations.push(run);
 assert.equal(run.reentry,run.first,'Slowdown leaked into the title transition');
 assert.ok(run.bullets>0&&run.bright>0,'Active bullets hidden behind the transition');
 assert.deepEqual(run.spent,[1,1]);
 assert.deepEqual(run.resumed,run.spent);
 assert.deepEqual(run.restarted,[0,0]);
 assert.deepEqual(errors,[]);await writeFile(resolve(build,'practice-runtime.json'),JSON.stringify({passed:true,observations,scope:'BrowserRuntime stopped-RAF input/GUI/game owners; private DAT/fonts; music disabled; desktop headless touch protocol, not handset/native parity'},null,2));console.log(JSON.stringify({passed:true,observations}));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
