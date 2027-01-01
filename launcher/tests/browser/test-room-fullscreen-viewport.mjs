// Production room/player layout, native Chromium fullscreen and a retained iframe.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {authoredSourcesPlugin} from '../react-main/authored-sources.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(process.argv[2] ?? resolve(project, '.cache/room-fullscreen-viewport'));
await mkdir(out, {recursive: true});
const entry = `
import React,{useState,useLayoutEffect} from 'react';
import{createRoot}from'react-dom/client';
import{RoomWorkspace}from'./app/components/room/RoomWorkspace.tsx';
import{PlayerSurface}from'./app/components/player/PlayerSurface.tsx';
import{TouchControlPreview}from'./app/components/settings/TouchControlPreview.tsx';
import{FullscreenRoomRestartButton}from'./app/components/room/RoomRestartVote.tsx';
import{LocaleProvider}from'./app/i18n.tsx';
import './app/ui/foundation.css';
import './app/ui/system.css';
const noop=()=>{},subscribe=()=>noop;
const params=new URLSearchParams(location.search);
const state={product:params.get('game')||'th05mp',connected:true,localClientId:'alice',seat:0,ready:true,
 timingChoice:'auto',rollbackEnabled:true,preferredLoadout:0,canStart:false,preparation:{status:'ready',percent:100},
 room:{code:'1925',synced:true,playerCount:3,difficulty:3,phase:params.has('playing')?'running':'lobby',inputDelay:0,startSerial:0,
 seats:['alice','bob','carol'].map((clientId,index)=>({clientId,name:'P'+(index+1),loadout:index,ready:true,controlMode:'normal',resource:{status:'ready',percent:100}})),spectators:[]}};
const service=new Proxy({subscribe,getSnapshot:()=>state,timingRecommendation:()=>({inputDelay:0})},{get:(o,k)=>o[k]??noop});
const network={subscribe,getSnapshot:()=>0,metric:()=>({state:'connected',rtt:38,jitter:2}),loss:()=>({state:'idle'}),lossReady:()=>false,testLoss:noop,capabilities:()=>({supported:true,rtcAvailable:true,turnConfigured:true}),retry:noop};
function App(){
 const[host,setHost]=useState(null),[fullscreen,setFullscreen]=useState(false);
 const playing=params.has('playing'),inlineTouch=playing&&state.product==='th09mp'&&!fullscreen;
 const joystick=playing&&state.product==='th06mp'&&matchMedia('(orientation:landscape)').matches;
 useLayoutEffect(()=>{
  if(!host||!inlineTouch)return;
  const frame=host.querySelector('#gameFrame');
  host.dataset.roomTouch='th09';
  const update=()=>{const rect=frame.getBoundingClientRect();for(const key of ['left','top','width','height'])host.style.setProperty('--room-touch-'+key,rect[key]+'px');};
  const observer=new ResizeObserver(update);observer.observe(frame);update();
  return()=>{observer.disconnect();delete host.dataset.roomTouch;};
 },[host,inlineTouch]);
 useLayoutEffect(()=>{const changed=()=>setFullscreen(!!document.fullscreenElement);document.addEventListener('fullscreenchange',changed);return()=>document.removeEventListener('fullscreenchange',changed);},[]);
 return <LocaleProvider locale="zh-CN">
  <PlayerSurface open roomWorkspace={!fullscreen} editing={false} gameplayTouchOpacity={playing?1:undefined} gameplayTouchJoystick={joystick} onElement={setHost}>
   {playing && <TouchControlPreview settings={{gameId:state.product==='th09mp'?'th09':'th06',options:{touchEnabled:true,touchMovementMode:joystick?'joystick':'touch-unlimited'}}}/>}
   {playing&&fullscreen&&state.product==='th06mp'&&<FullscreenRoomRestartButton onRequest={noop}/>}
  </PlayerSurface>
  {host&&<RoomWorkspace visible={!fullscreen} service={service} network={network} context={{launched:params.has('playing'),previewReady:true,th09NetworkOverlayOpen:false,launchStage:null,touchEnabled:false,touchMovementMode:'joystick'}} assetUrl={p=>'/'+p} workspaceHost={host} workspaceStage={host.querySelector('.player-stage')} onLeave={noop} onCopyRoomCode={noop} onGuide={noop} onFullscreen={()=>host.requestFullscreen()} onOpenSettings={noop} settingsOpen={false} panel={null} onOpenPanel={noop} onClosePanel={noop}/>}
 </LocaleProvider>;
}
createRoot(document.getElementById('root')).render(<App/>);
`;
const result = await build({absWorkingDir: project, stdin: {contents: entry, loader: 'tsx', resolveDir: project}, bundle: true, format: 'esm', jsx: 'automatic', write: false, outdir: out, external: ['/assets/*','assets/*'], loader: {'.webp': 'dataurl'}, plugins: [authoredSourcesPlugin(project)]});
const js = result.outputFiles.find(file => file.path.endsWith('.js')).text;
const css = result.outputFiles.find(file => file.path.endsWith('.css')).text;
const publicRoot = resolve(project, 'public');
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/') {res.setHeader('content-type', 'text/html; charset=utf-8'); res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@layer properties,foundation,theme,base,components,utilities;</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script>'); return;}
    if (path === '/fixture.js' || path === '/fixture.css') {res.setHeader('content-type', path.endsWith('js') ? 'text/javascript' : 'text/css'); res.end(path.endsWith('js') ? js : css); return;}
    const file = resolve(publicRoot, '.' + path);
    if (!file.startsWith(publicRoot + sep)) throw Error('asset path');
    res.setHeader('content-type', ({'.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'})[extname(path)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {res.writeHead(404).end();}
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await puppeteer.launch({headless: true, executablePath: await findChromiumExecutable()});
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', error => {errors.push(error.message); console.error(error.message);});
  await page.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const visible = () => page.waitForFunction(() => {
    const viewport=document.querySelector('#gameViewport'),frame=document.querySelector('#gameFrame');
    return viewport?.getBoundingClientRect().height>100&&frame?.getBoundingClientRect().height>100;
  });
  for (const game of ['th05mp','th06mp','th09mp']) for (const playing of [false,true]) for (const [width,height] of [[1440,900],[1180,820],[390,844],[844,390]]) {
    await page.setViewport({width,height,hasTouch:game==='th09mp'});
    await page.goto(`${origin}/?game=${game}${playing?'&playing=1':''}`);
    await page.waitForSelector('.room-workspace-fullscreen');
    await visible();
    const touchControlsHidden = () => page.$eval('#touchHud', hud => getComputedStyle(hud).display === 'none');
    const inlineTouch = playing && game==='th09mp';
    if (playing) assert.equal(await touchControlsHidden(), !inlineTouch, 'only supported room gameplay exposes touch controls');
    await page.evaluate(()=>{
      window.retainedFrame=document.querySelector('#gameFrame');
      window.retainedDocument=window.retainedFrame.contentDocument;
      window.retainedDocument.body.innerHTML='<canvas width="640" height="480" style="width:100%;height:100%"></canvas>';
      const canvas=window.retainedDocument.querySelector('canvas');canvas.getContext('2d').fillRect(0,0,640,480);window.retainedCanvas=canvas;
    });
    for(let cycle=0;cycle<3;cycle++) {
      if (inlineTouch) assert(await page.$eval('.room-workspace-fullscreen', button => {
        const rect = button.getBoundingClientRect();
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest('button') === button;
      }), `inline fullscreen control is tappable without scrolling at ${width}×${height}`);
      await page.click('.room-workspace-fullscreen');
      await page.waitForFunction(()=>!!document.fullscreenElement&&!document.querySelector('#player').classList.contains('room-workspace'));
      if (playing) assert.equal(await touchControlsHidden(), false, 'fullscreen exposes the gameplay touch controls');
      if (playing && game==='th06mp') {
        await page.waitForSelector('.room-restart-fullscreen', {visible:true});
        const placement=await page.evaluate(showR=>{
          const vote=document.querySelector('.room-restart-fullscreen'), escape=document.getElementById('touchEscape');
          const restart=document.getElementById('touchRestart');restart.hidden=!showR;
          const box=vote.getBoundingClientRect(), esc=escape.getBoundingClientRect();
          const collisions=['touchRestart','touchFire','touchFocus','touchBomb','touchJoystick'].filter(id=>{
            const r=document.getElementById(id).getBoundingClientRect();
            return r.width>0&&r.height>0&&box.left<r.right&&box.right>r.left&&box.top<r.bottom&&box.bottom>r.top;
          });
          return {left:box.left-esc.left,gap:box.top-esc.bottom,collisions,clickable:vote.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
        },cycle===1);
        assert.deepEqual(placement,{left:0,gap:8,collisions:[],clickable:true},'fullscreen touch vote stays just below ESC with or without optional R');
      }
      await page.evaluate(()=>document.exitFullscreen());
      await page.waitForSelector('#player.room-workspace');
      if (playing) assert.equal(await touchControlsHidden(), !inlineTouch, 'fullscreen exit restores the appropriate touch surface');
      if (inlineTouch) await page.waitForFunction(() => ['touchFire','touchBomb','touchFocus'].every(id => {
        const button=document.getElementById(id),rect=button.getBoundingClientRect();
        return !!rect.width&&!!document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.closest('#'+id);
      }),{timeout:5000}).catch(async error=>{
        const targets=await page.evaluate(()=>['touchFire','touchBomb','touchFocus'].map(id=>{
          const button=document.getElementById(id),rect=button.getBoundingClientRect();
          const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
          return {id,x:rect.left,y:rect.top,width:rect.width,height:rect.height,hit:hit?.id||hit?.className};
        }));
        throw new Error(`TH09 touch targets after fullscreen at ${width}×${height}: ${JSON.stringify(targets)}`,{cause:error});
      });
      await visible();
      assert(await page.evaluate(()=>document.querySelector('#gameFrame')===window.retainedFrame&&window.retainedFrame.contentDocument===window.retainedDocument&&window.retainedDocument.querySelector('canvas')===window.retainedCanvas),'fullscreen exit retains the iframe, document and canvas');
    }
    // A temporarily boxless stage must not poison the image-height cap.
    await page.waitForFunction(()=>parseFloat(document.querySelector('#gameViewport').style.getPropertyValue('--workspace-game-height'))>100);
    const before=await page.$eval('#gameViewport',node=>node.style.getPropertyValue('--workspace-game-height'));
    await page.evaluate(async()=>{
      document.querySelector('.player-stage').style.setProperty('display','contents','important');
      document.dispatchEvent(new Event('webkitfullscreenchange'));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    assert.equal(await page.$eval('#gameViewport',node=>node.style.getPropertyValue('--workspace-game-height')),before,'transient zero width preserves the last usable image height');
    await page.evaluate(()=>{document.querySelector('.player-stage').style.removeProperty('display');document.dispatchEvent(new Event('webkitfullscreenchange'));});
    await visible();
    await page.setViewport({width:height,height:width});
    await visible();
    await page.screenshot({path:resolve(out,`${game}-${playing?'playing':'preview'}-${width}.png`)});
  }
  assert.deepEqual(errors, []);
  console.log('PASS room preview/gameplay fullscreen exits, TH09 touch hit targets, rotation and retained iframe/canvas');
} finally {await browser?.close(); server.close();}
