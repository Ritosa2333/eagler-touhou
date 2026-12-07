// Run against the account-enabled launcher dev server with isolated account and Runtime fixtures.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {strToU8, zipSync} from 'fflate';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {PRODUCT_GAMES} from '../../../common/contracts/product-catalog.mjs';

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173/');
const game = 'th09', username = 'layout-fixture';
const duelId = '00000000-0000-4000-8000-000000000009';
const recordedAt = Date.parse('2026-11-20');
const duel = {duelId, playedAt:recordedAt, wins:1, losses:0, replayCount:1, opponent:null};
const profile = '/u/' + username;
const apiProfile = '/api/v1/profiles/' + username;
const remoteName = '2026-11-20 - Alice vs Bob';
const match = '/api/v1/th09/duels/' + duelId + '/replays';
const runtime = '/runtime/th09mp/th09.html';
const data = new Uint8Array([1,2,3]);
const hash = createHash('sha256').update(data).digest('hex');
const dataLayout = 'sha256-'+'b'.repeat(64);
const manifest = {schema:'eagler-touhou/site-manifest/1',protocol:'eagler-touhou/1',profile:'web-validation-test',
  shared:{resourceMode:'hosted',vanillaFont:'msgothic.ttc',unicodeFont:'unifont.otf'},
  games:{th09:{runtime:'runtime/th09/th09.html',multiplayerRuntime:runtime.slice(1),
    gameData:{path:'th09.data',bytes:data.length,sha256:hash,version:'sha256-'+hash,layout:dataLayout},
    languages:[],languageOptions:[{id:'ja',title:'日本語',pack:null}],music:{midi:{files:[]}}}}};
const fixtures = {
  '/site-manifest.json':manifest,
  '/release-catalog.json':{schema:'eagler-touhou/release-catalog/1', games:{}},
  '/api/ready':{ready:true},
  '/api/auth/get-session':{user:null},
  [apiProfile]:{username, nickname:'Replay Fixture', joinedAt:new Date(recordedAt).toISOString(), details:{display:{gameDataDefault:game}}},
  [apiProfile+'/th09-duels']:{summary:{games:1,wins:1}, ratingHistory:[], rankHistory:[], characters:[], characterRatings:[], duels:[duel]},
  [apiProfile+'/th09-replays']:{duels:[duel], nextCursor:null},
  [match]:{files:[{roundId:'1:1',name:remoteName,frames:7200,characters:[0,1]}]},
};
const dataSource = PRODUCT_GAMES.th09.package.dataTarget.slice(1);
const files = Object.fromEntries([['game-data',dataSource],['font','msgothic.ttc'],['unicode','unifont.otf']]
  .map(([id,source]) => [id,{source,target:'/'+source,revision:id+'-r1',bytes:data.length,sha256:hash}]));
const descriptor = {schema:'eagler-touhou/package/1',game,revision:'profile-replay-fixture',
  runtimeRequirement:{protocol:'eagler-touhou/1',target:game,dataFile:'game-data',dataLayout},
  files,base:{files:Object.keys(files)},components:{}};
const archive = zipSync({'package.json':strToU8(JSON.stringify(descriptor)),[dataSource]:data,'msgothic.ttc':data,'unifont.otf':data});
// Match the native TH09 frame's aspect fit; only its protocol boundary is stubbed.
const engine = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000}body{display:grid;place-items:center}canvas{width:min(100vw,133.333333vh);height:min(75vw,100vh)}</style>
<canvas width="640" height="480"></canvas><script>
window.Module={};
window.FS={mkdirTree(){},writeFile(){}};
const base = {protocol:'eagler-touhou/1',game:'th09',epoch:Number(new URL(location.href).searchParams.get('runtimeEpoch'))};
const emit = (event,fields) => parent.postMessage({...base,event,...fields},location.origin);
addEventListener('message',event => {
  if(event.source!==parent||event.origin!==location.origin)return;
  const m=event.data;
  if(m.request)parent.postMessage({...base,request:m.request,ok:true},location.origin);
  if(m.command==='launch')emit('first-frame',{launchSerial:m.launchSerial});
  if(m.command==='playback'&&m.action==='open'){
    window.playStartSize=[innerWidth,innerHeight];
    emit('runtime-info',{playback:{kind:'replay',path:m.path,frame:60,totalFrames:7200,paused:true,rate:1,difficulty:1,left:0,right:1,stage:1,rounds:[{frame:0,round:1}]}});
  }
});
emit('ready');
</script>`;

const browser = await puppeteer.launch({headless:true,executablePath:await findChromiumExecutable()});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  const portrait={width:390,height:844,isMobile:true,hasTouch:true,deviceScaleFactor:2};
  await page.setViewport(portrait);
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');
    localStorage.setItem('browser-warning-dismissed','1');
    if (location.pathname === '/lobby.html') Object.defineProperty(navigator,'onLine',{value:false});
  });
  await page.setRequestInterception(true);
  let replayPanelHeld = false, releaseReplayPanel;
  const replayPanelReady = new Promise(resolve => {releaseReplayPanel = resolve;});
  page.on('request', async request => {
    const url = new URL(request.url());
    if (url.origin !== origin.origin) return request.abort();
    // The permanent player must size itself even while the lazy panel is still loading.
    if (url.pathname === '/app/components/player/ReplayWorkspace.tsx') {
      replayPanelHeld = true;
      await replayPanelReady;
    }
    if (url.pathname === runtime) return request.respond({contentType:'text/html',body:engine});
    if (url.pathname === match+'/1-1') return request.respond({contentType:'application/x-th09-rpyx',body:Buffer.from(data)});
    if (url.pathname in fixtures || url.pathname.startsWith('/api/')) {
      const body = fixtures[url.pathname];
      return request.respond({status:body ? 200 : 404, contentType:'application/json',body:JSON.stringify(body??{})});
    }
    return request.continue();
  });
  await page.goto(new URL(profile+'?lang=zh-CN',origin).href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__eaglerBoot?.done && !document.querySelector('#eaglerPreload'));
  await page.evaluate(async ({packageBytes,replayBytes}) => {
    const {installParsedPackageZip}=await import('/package/package-installer.mjs');
    const {parsePackageZip}=await import('/package/package-zip.mjs');
    const {gamePreferenceStorageKey}=await import('/src/launcher/game-preferences.mts');
    localStorage.setItem(gamePreferenceStorageKey('th09mp'),JSON.stringify({music:'none'}));
    await installParsedPackageZip(await parsePackageZip(new File([new Uint8Array(packageBytes)],'th09.zip')));
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('/savesth09mp',21);
      request.onupgradeneeded=()=>request.result.createObjectStore('FILE_DATA');
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    await new Promise((resolve,reject)=>{
      const write=db.transaction('FILE_DATA','readwrite');
      write.objectStore('FILE_DATA').put({mode:0o100666,timestamp:new Date(),contents:new Uint8Array(replayBytes)},'/savesth09mp/replay/th9_01.rpy');
      write.oncomplete=resolve;
      write.onerror=()=>reject(write.error);
    });
    db.close();
  },{packageBytes:[...archive],replayBytes:[...data]});
  const tap=async selector=>(await page.waitForSelector(selector,{visible:true,timeout:15000})).evaluate(button=>button.click());
  await tap('.profile-th09-history-meta button');
  await tap('.profile-th09-replays .th09-replay-actions button:first-child');
  await page.waitForFunction(() => document.querySelector('#gameFrame')?.contentWindow.playStartSize);
  assert.equal(replayPanelHeld, true, 'playback has started while the panel module is held');
  releaseReplayPanel();
  await page.waitForSelector('[data-profile-replays] .replay-archive-set',{visible:true,timeout:10000}).catch(async error => {
    throw new Error(JSON.stringify({errors,frames:page.frames().map(frame=>frame.url()),
      text:await page.evaluate(()=>document.body.innerText.slice(-2000))}),{cause:error});
  });
  const sizes = () => page.evaluate(() => {
    const viewport = document.querySelector('#gameViewport');
    const frame = document.querySelector('#gameFrame');
    const canvas = frame.contentDocument.querySelector('canvas');
    const size = element => [element.clientWidth,element.clientHeight];
    return {viewport:size(viewport),frame:size(frame),canvas:size(canvas),start:frame.contentWindow.playStartSize,
      playerWidth:document.querySelector('#player').clientWidth, documentWidth:document.documentElement.scrollWidth,
      screenWidth:document.documentElement.clientWidth, scale:visualViewport.scale};
  });
  const checkFit = (layout,width) => {
    assert.equal(layout.screenWidth,width);
    assert.equal(layout.documentWidth,width,'opening Replay must not expand the phone layout viewport');
    assert.equal(layout.playerWidth,width,'Replay fills the screen without horizontal clipping');
    assert.equal(layout.scale,1,'the browser must not zoom to fit the profile behind Replay');
    assert.deepEqual(layout.frame,layout.viewport);
    assert.ok(Math.abs(layout.canvas[0]*3/4-layout.canvas[1])<=1,'TH09 retains its 4:3 picture');
  };
  const profileLayout = await sizes();
  checkFit(profileLayout,portrait.width);
  assert.deepEqual(profileLayout.start,profileLayout.frame,'profile playback starts at its final size');
  await page.setViewport({...portrait,width:844,height:390,isLandscape:true});
  await page.waitForFunction(()=>document.querySelector('#player[data-workspace-short-landscape]')?.clientWidth===844);
  checkFit(await sizes(),844);
  await page.setViewport(portrait);
  await page.waitForFunction(()=>document.querySelector('#player:not([data-workspace-short-landscape])')?.clientWidth===390);
  checkFit(await sizes(),390);
  await tap('.replay-workspace-header .replay-back');
  await page.waitForFunction(()=>!document.querySelector('#player.open'));
  assert.equal(new URL(page.url()).pathname,profile);

  await page.goto(new URL('/lobby.html?game=th09mp&lang=zh-CN',origin).href,{waitUntil:'domcontentloaded'});
  await tap('.lobby-compact-replay');
  await tap('[data-replay-file="replay/th9_01.rpy"] [data-replay-watch]');
  await page.waitForFunction(()=>document.querySelector('#gameFrame')?.contentWindow.playStartSize);
  const localLayout = await sizes();
  checkFit(localLayout,390);
  assert.deepEqual(profileLayout.canvas,localLayout.canvas,'the profile and lobby Replay button use the same picture size');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
console.log('Profile and local Replay viewport: PASS');
