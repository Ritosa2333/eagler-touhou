import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {findChromiumExecutable} from '../../lib/chromium-executable.mjs';
import {authoredSourcesPlugin} from '../react-main/authored-sources.mjs';

const project = fileURLToPath(new URL('../../', import.meta.url));
const entry = `
import {useLayoutEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {RoomWorkspace} from './app/components/room/RoomWorkspace';
import {PlayerSurface} from './app/components/player/PlayerSurface';
import {ReplayWorkspace} from './app/components/player/ReplayWorkspace';
import {createTouchNativePorts} from './app/services/touch-native';
import {LocaleProvider} from './app/i18n';
import './app/ui/foundation.css';
import './app/ui/system.css';

const noop=()=>{},subscribe=()=>noop, params=new URLSearchParams(location.search);
const replay=params.has('replay'), playing=params.has('playing');
const state={product:'th06mp',connected:true,localClientId:'alice',displayName:'Alice',seat:0,ready:true,
 timingChoice:'auto',rollbackEnabled:false,preferredLoadout:0,canStart:true,preparation:{status:'ready',percent:100},
 room:{code:'1925',synced:true,playerCount:2,difficulty:1,phase:playing?'running':'lobby',inputDelay:0,startSerial:0,
 seats:['alice','bob'].map((clientId,index)=>({clientId,name:clientId,loadout:index,ready:true,controlMode:'normal',resource:{status:'ready',percent:100}})),spectators:[]}};
const service=new Proxy({subscribe,getSnapshot:()=>state,timingRecommendation:()=>({inputDelay:0})},{get:(o,k)=>o[k]??noop});
const network={subscribe,getSnapshot:()=>0,metric:()=>({state:'connected',rtt:38,jitter:2}),capabilities:()=>({supported:true}),
 loss:()=>({state:'idle'}),lossReady:()=>false,testLoss:noop,retry:noop};
const playback={kind:'replay',path:'replay/round-0.th09r',frame:120,total:1800,paused:false,seeking:false,target:null,rate:1,ended:false,difficulty:1,left:0,right:1,stage:1};
const files={open:true,phase:'ready',productId:'th09mp',rows:Array.from({length:8},(_,i)=>({path:'replay/round-'+i+'.th09r',name:'Round '+i,size:2048})),descriptions:{}};
const replayModel={subscribe,getSnapshot:()=>files};
const app={locale:'zh-CN',replayViewer:true,runtime:{runtimeInfo:{playback}}};
const nativeTouch=createTouchNativePorts({document,screen,mobile:false,translate:key=>key});
const toggle=(target)=>nativeTouch.isFullscreen()?nativeTouch.exitPlayerFullscreen():nativeTouch.enterFullscreen(target);
const session={subscribe,baseUrl:location.origin+'/',getSnapshot:()=>app,getReplays:()=>replayModel,nativeTouch,
 getRuntime:()=>({send:async(_,command)=>{window.lastCommand=command;}}),
 togglePlayerFullscreen:()=>toggle(document.querySelector('#gameViewport'))};
const context={previewReady:true,launched:playing,th09NetworkOverlayOpen:false,launchStage:null,touchEnabled:false,touchMovementMode:'joystick'};
const onFrame=frame=>{if(frame)frame.src='/runtime/th16/fixture.html';};
function App(){
 const [host,setHost]=useState(null),[fullscreen,setFullscreen]=useState(false);
 useLayoutEffect(()=>{
  const changed=()=>setFullscreen(!!document.fullscreenElement);
  document.addEventListener('fullscreenchange',changed);
  return()=>document.removeEventListener('fullscreenchange',changed);
 },[]);
 const roomWorkspace=!replay&&!fullscreen;
 return <LocaleProvider locale="zh-CN">
  <PlayerSurface open editing={false} roomWorkspace={roomWorkspace} replayWorkspace={replay} roomGameplayKeyboard={playing} onElement={setHost} onFrame={onFrame}>
   {replay&&<ReplayWorkspace session={session}/>}
  </PlayerSurface>
  {roomWorkspace&&host&&<RoomWorkspace products={[]} service={service} network={network} context={context}
   assetUrl={p=>'/'+p} workspaceHost={host} workspaceStage={host.querySelector('.player-stage')}
   onFullscreen={()=>toggle(host)} onLeave={noop} onCopyRoomCode={noop} onGuide={noop} onOpenSettings={noop}
   settingsOpen={false} panel={null} onOpenPanel={noop} onClosePanel={noop}/>}
 </LocaleProvider>;
}
createRoot(document.getElementById('root')).render(<App/>);
`;
const bundle = await build({
  absWorkingDir:project, stdin:{contents:entry,loader:'tsx',resolveDir:project}, outdir:'.cache/workspace-landscape-scroll',
  bundle:true,format:'esm',jsx:'automatic',write:false,external:['/assets/*','assets/*'],loader:{'.webp':'dataurl'},
  plugins:[{name:'workspace-route',setup(ctx){
    ctx.onResolve({filter:/navigation\/surface-navigation$/},()=>({namespace:'test-route',path:'replay'}));
    ctx.onLoad({filter:/.*/,namespace:'test-route'},()=>({contents:'export const useSurfaceNavigation=()=>({infoDialogOpen:()=>true});'}));
  }},authoredSourcesPlugin(project)],
});
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=contain"><style>@layer properties,foundation,theme,base,components,utilities;</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script type="module" src="/fixture.js"></script>';
const runtime = '<!doctype html><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#000;touch-action:none}canvas{display:block;width:100%;height:100%}</style><canvas width="640" height="480"></canvas>';
const assets = new Map([
  ['/', ['text/html',html]], ['/runtime/th16/fixture.html',['text/html',runtime]],
  ...bundle.outputFiles.map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',[file.path.endsWith('.css')?'text/css':'text/javascript',file.text]]),
]);
const server = createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const asset=assets.get(path);
  if(asset){res.writeHead(200,{'content-type':asset[0]+'; charset=utf-8'}).end(asset[1]);return;}
  if(/^\/assets\/[\w.-]+\.svg$/.test(path)){
    try {const svg=await readFile(new URL('../../public'+path,import.meta.url));res.writeHead(200,{'content-type':'image/svg+xml'}).end(svg);return;} catch {}
  }
  res.writeHead(404).end();
});
await new Promise(done=>server.listen(Number(process.env.WORKSPACE_LANDSCAPE_PREVIEW_PORT)||0,'127.0.0.1',done));
const origin = 'http://127.0.0.1:'+server.address().port;
if(process.env.WORKSPACE_LANDSCAPE_PREVIEW_PORT) {
  console.log(origin);
} else {
let browser;
try {
  browser=await puppeteer.launch({headless:true,executablePath:await findChromiumExecutable()});
  const page=await browser.newPage(), errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  const setSize=(width,height,touch=true)=>page.setViewport({width,height,isMobile:touch,hasTouch:touch,isLandscape:width>height});
  const open=async(query)=>{
    await page.goto(origin+query);
    await page.waitForFunction(()=>{
      const frame=document.querySelector('#gameFrame');
      return frame?.contentDocument?.querySelector('canvas') && frame.parentElement?.hasAttribute('data-workspace-stacked') === (getComputedStyle(document.querySelector('#player')).display === 'flex');
    });
  };
  const swipe=async(x,from,to)=>{
    const handle=await page.touchscreen.touchStart(Math.round(x),Math.round(from));
    for(let i=1;i<=8;i++){
      await handle.move(Math.round(x),Math.round(from+(to-from)*i/8));
      await new Promise(done=>setTimeout(done,20));
    }
    await handle.end();
  };
  for(const query of ['/?room','/?replay']) for(const [width,height] of [[667,375],[844,390],[1024,440]]){
    await setSize(width,height);
    await open(query);
    const state=await page.evaluate(()=>{
      const player=document.getElementById('player'),viewport=document.getElementById('gameViewport'),frame=document.getElementById('gameFrame');
      const {x,y,width,height}=viewport.getBoundingClientRect();
      return {x,y,width,height,overflow:player.scrollHeight-player.clientHeight,overflowX:player.scrollWidth-player.clientWidth,
       hit:document.elementFromPoint(x+width/2,y+height/2)?.id};
    });
    assert(state.height<=height*.6+1 && state.height>140,JSON.stringify({query,width,height,state}));
    assert(Math.abs(state.width/state.height-4/3)<.02,'compact preview preserves the aspect ratio');
    assert(state.x>=44,'a swipe lane remains even during interactive gameplay');
    assert(state.overflow>100&&state.overflowX<=1,'page scrolls vertically and fits horizontally');
    assert.equal(state.hit,'gameViewport','passive playback does not capture the touch');
    await swipe(state.x+state.width/2,state.y+state.height*.8,Math.max(24,state.y-30));
    await page.waitForFunction(()=>document.getElementById('player').scrollTop>45,{timeout:3000}).catch(async error=>{
      throw new Error(`${query} ${width}×${height}: swipe did not scroll (scrollTop ${await page.$eval('#player',node=>node.scrollTop)})`,{cause:error});
    });
    const target=query.includes('replay')?'.replay-file-browser header':'#roomWorkspaceTab-chat';
    await page.$eval(target,node=>node.scrollIntoView({block:'center'}));
    assert(await page.$eval(target,node=>{const r=node.getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight;}), 'lower controls are reachable');
  }
  await open('/?room');
  await page.waitForSelector('#player[data-workspace-compact] .room-workspace-lounge-host .room-workspace-spectators');
  await setSize(1120,640);
  await page.waitForSelector('#player:not([data-workspace-compact]) .room-workspace-column .room-workspace-spectators');
  await setSize(1024,440);
  await page.waitForSelector('#player[data-workspace-compact] .room-workspace-lounge-host .room-workspace-spectators');

  await open('/?playing');
  const active=await page.$eval('#gameFrame',frame=>{
    const r=frame.getBoundingClientRect();
    return {target:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id,swipeY:r.y+r.height*.8};
  });
  assert.equal(active.target,'gameFrame','interactive room gameplay keeps pointer input');
  await swipe(28,active.swipeY,28);
  await page.waitForFunction(()=>document.getElementById('player').scrollTop>45);
  await open('/?room');
  await page.tap('.room-workspace-fullscreen');
  await page.waitForFunction(()=>document.fullscreenElement?.id==='player'&&!document.fullscreenElement.classList.contains('room-workspace'));
  assert.equal(await page.$eval('#gameFrame',node=>getComputedStyle(node).pointerEvents),'auto','fullscreen room input does not inherit preview rules');
  await page.evaluate(()=>document.exitFullscreen());
  await page.waitForSelector('#player.room-workspace');

  await setSize(390,844);
  await open('/?replay');
  const assertSizing=()=>page.waitForFunction(()=>{
    const root=document.getElementById('player'),r=document.getElementById('gameViewport').getBoundingClientRect();
    return root.clientWidth===390&&r.width>=340&&Math.abs(r.width/r.height-4/3)<.02;
  });
  await assertSizing();
  await page.evaluate(()=>{
    window.originalFrame=document.getElementById('gameFrame');
    window.originalDocument=window.originalFrame.contentDocument;
    window.originalCanvas=window.originalDocument.querySelector('canvas');
  });
  assert.deepEqual(await page.evaluate(()=>['.player-stage','.replay-stage-controls'].map(q=>getComputedStyle(document.querySelector(q)).containerType)),['normal','inline-size']);
  await page.tap('.replay-transport .replay-fullscreen');
  await page.waitForFunction(()=>document.fullscreenElement?.id==='gameViewport');
  await setSize(844,390);
  await page.waitForFunction(()=>{
    const r=document.fullscreenElement?.getBoundingClientRect();
    return r?.width===844&&r.height===390&&window.originalFrame.clientWidth===844&&window.originalFrame.clientHeight===390;
  });
  await page.tap('.replay-fullscreen-exit');
  await page.waitForFunction(()=>!document.fullscreenElement&&document.getElementById('gameViewport').getBoundingClientRect().height<=235);
  assert(await page.evaluate(()=>document.getElementById('gameFrame')===originalFrame&&originalFrame.contentDocument===originalDocument&&originalDocument.querySelector('canvas')===originalCanvas), 'rotate/exit retains the replay iframe, document and canvas');
  await page.tap('.replay-toggle');
  await page.waitForFunction(()=>window.lastCommand?.action==='pause');
  await page.evaluate(()=>originalDocument.defaultView.dispatchEvent(new CustomEvent('eagler-thprac-menu',{detail:{open:true}})));
  assert.equal(await page.$eval('#gameFrame',frame=>getComputedStyle(frame).pointerEvents),'auto','practice panel still accepts input');

  await setSize(844,390,false);
  await open('/?replay');
  assert.equal(await page.$eval('#player',node=>getComputedStyle(node).display),'grid','a short desktop window keeps the two-column layout');
  assert.deepEqual(errors,[]);
  console.log('PASS: touch scrolling in landscape room and replay, retained gameplay/practice input, and portrait fullscreen replay rotation');
} finally {
  await browser?.close();
  await new Promise(done=>server.close(done));
}
}
