// Real fonts + native Wasm + packaged DATA; no exported glyph atlas.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';

const root=resolve(import.meta.dirname,'../../..'),port=resolve(root,'ports/th02');
const {launch}=createRequire(resolve(root,'launcher/package.json'))('puppeteer-core');
const output=resolve(process.env.SOEW_UI_EVIDENCE || tmpdir(),'th02-validation-fonts');await mkdir(output,{recursive:true});
assert(process.env.EAGLER_TEST_UNICODE_FONT,'Set EAGLER_TEST_UNICODE_FONT to Unifont');
const requests=[],errors=[];
const direct=`<!doctype html><style>body{margin:0}canvas{width:640px;height:400px}</style><canvas width="640" height="400" tabindex="0"></canvas><script type="module">
import {playFull} from '/preview/full.mjs';
window.start=async language=>{
 const fonts=new Map(await Promise.all(['/msgothic.ttc','/unifont.otf'].map(async path=>[path,await (await fetch(path)).blob()])));
 window.player=await playFull(document.querySelector('canvas'),new URL('/preview/content/',location.href),{fonts,titleLanguage:language,settings:{language,music:0}});
};
window.startStage=async language=>{
 const fonts=new Map(await Promise.all(['/msgothic.ttc','/unifont.otf'].map(async path=>[path,await (await fetch(path)).blob()])));
 window.player=await playFull(document.querySelector('canvas'),new URL('/preview/content/',location.href),{fonts,manualFrames:true,settings:{language,music:0},confirmedCoop:{rules:[2,0,1,2,3,0,1,2,1234,3,language],seat:0,music:0}});
 player.confirmed.step(0,[0,0,0]);player.present();
};</script>`;
const managed=`<!doctype html><style>body{margin:0}iframe{border:0;width:640px;height:400px}</style><script>
window.events=[];
window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await (await fetch('/data')).arrayBuffer()});
window.addEventListener('message',e=>events.push(e.data));
window.rpc=(command,fields={})=>new Promise((yes,no)=>{
 const request=crypto.randomUUID();
 const receive=e=>{if(e.data?.request!==request)return;removeEventListener('message',receive);e.data.ok?yes(e.data):no(Error(e.data.error));};
 addEventListener('message',receive);
 document.querySelector('iframe').contentWindow.postMessage({protocol:'eagler-touhou/1',game:'th02',epoch:1,command,request,...fields},location.origin);
});</script><iframe src="/runtime/th02.html?runtimeEpoch=1&runtimeVariant=multiplayer&gameGeneration=font-test"></iframe>`;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;requests.push(path);
 try{
  if(path==='/direct'||path==='/managed'){res.setHeader('Content-Type','text/html');res.end(path==='/direct'?direct:managed);return;}
  const file=path==='/msgothic.ttc'?(process.env.EAGLER_TEST_FONT||resolve(process.env.WINDIR,'Fonts/msgothic.ttc')):
   path==='/unifont.otf'?process.env.EAGLER_TEST_UNICODE_FONT:path==='/data'?resolve(port,'content/th02.data'):
   path.startsWith('/preview/')?resolve(port,'native-solo/build-web',path.slice(9)):
   path.startsWith('/runtime/')?resolve(port,'build-eagler',path.slice(9)):null;
  if(!file){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',/\.m?js$/.test(path)?'text/javascript':path.endsWith('.html')?'text/html':path.endsWith('.wasm')?'application/wasm':'application/octet-stream');
  res.end(await readFile(file));
 }catch(error){res.writeHead(500).end(String(error));}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await launch({executablePath:await findChromiumExecutable(),headless:true});
 for(const [language,name] of ['ja','en','zh-Hans','zh-Hant'].entries()){
  const context=await browser.createBrowserContext(),page=await context.newPage();
  await page.setViewport({width:640,height:400});page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/direct');await page.waitForFunction(()=>typeof start==='function');await page.evaluate(language=>start(language),language);
  assert.deepEqual(await page.evaluate(()=>[...document.fonts].map(font=>font.status)),['loaded','loaded','loaded']);
  await page.screenshot({path:resolve(output,name+'-title.png')});
  await page.keyboard.press('F12');await page.waitForFunction(()=>player.inputScene()===2);
  await page.screenshot({path:resolve(output,name+'-tools.png')});
  const raster=await page.evaluate(async ({language})=>{
   const {fontCells}=await import('/preview/font-cells.mjs'),cells=fontCells();
   const text=['練習ツール','Practice Tools','练习工具','練習工具'][language];
   const pixels=new Uint32Array(640*400);cells.paint(pixels,[...text].map(c=>c.codePointAt(0)),640,400,29,21,0xffffff,language<2?0:language-1);
   const actual=document.querySelector('canvas').getContext('2d').getImageData(0,0,640,400).data;
   const ink=[...pixels.entries()].filter(([,value])=>value===0xffffff).map(([i])=>i);
   const color=Array.from(actual.slice(4*ink[0],4*ink[0]+3));
   return {count:ink.length,color,match:color.some(Boolean)&&ink.every(i=>color.every((value,c)=>actual[4*i+c]===value))};
  },{language});
  assert(raster.count>50&&raster.match,name+' tools must use the loaded runtime font: '+JSON.stringify(raster));
  await page.keyboard.press('F12');
  // Extra is locked in a clean save: five moves reach Music Mode.
  for(let i=0;i<5;++i)await page.keyboard.press('ArrowDown',{delay:45});
  await page.keyboard.press('Enter',{delay:45});
  await page.waitForFunction(()=>/音楽室：|Music room:|音乐室：|音樂室：/.test(document.title));
  const musicFrame=await page.evaluate(()=>player.health().frames);
  await page.waitForFunction(frame=>player.health().frames>frame+35,{},musicFrame);
  await page.screenshot({path:resolve(output,name+'-music.png')});
  if(language>=2){
   await page.goto(base+'/direct');await page.waitForFunction(()=>typeof startStage==='function');
   await page.evaluate(language=>startStage(language),language);
   await page.screenshot({path:resolve(output,name+'-stage1.png')});
   const subtitle=await page.evaluate(async language=>{
    const {fontCells}=await import('/preview/font-cells.mjs'),cells=fontCells(),text='Purple Dawn';
    const pixels=new Uint32Array(640*400);cells.paint(pixels,[...text].map(c=>c.codePointAt(0)),640,400,212,208,0xffffff,language-1);
    const actual=document.querySelector('canvas').getContext('2d').getImageData(0,0,640,400).data;
    const ink=[...pixels.entries()].filter(([,value])=>value===0xffffff).map(([i])=>i);
    return ink.length>30&&ink.every(i=>actual[4*i]===255&&actual[4*i+1]===255&&actual[4*i+2]===255);
   },language);
   assert(subtitle,name+' must keep the English stage subtitle');
  }
  await context.close();
 }
 for(const transport of ['configure','resources']){
  const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/managed');await page.waitForFunction(()=>events.some(e=>e.event==='ready'));
  await page.evaluate(async transport=>{
   const fonts=[{path:'/msgothic.ttc',url:'/msgothic.ttc'},{path:'/unifont.otf',url:'/unifont.otf'}];
   if(transport==='resources')await rpc('resources',{resources:fonts});
   await rpc('configure',{music:'none',language:'lang_zh-hans',sharedResources:transport==='configure'?fonts:[],options:{}});
   const result=await rpc('prepare-room');if(result.presented!==true)throw Error('No native title frame');
   await rpc('configure',{music:'none',language:'lang_zh-hans',sharedResources:[],options:{}});
   await rpc('prepare-room');
  },transport);
  await page.close();
 }
 assert(!requests.some(path=>/glyphs\.bin|glyph-cells|stage-glyphs/.test(path)),'No pre-generated glyph resources may be requested');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({languages:4,managedFontTransports:2,preGeneratedGlyphRequests:0,screenshots:output}));
}finally{await browser?.close();await new Promise(done=>server.close(done));}
