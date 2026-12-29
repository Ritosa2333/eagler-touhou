// Production shell and WASM with a deliberately invalid archive. The WebGL
// capture uses geometric colors only and shares the native fixture's layout.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';
import {decodeScenePreview} from '../../ports/th143/web/scene-preview-store.mjs';

const puppeteer=createRequire(new URL('../../launcher/package.json',import.meta.url))('puppeteer-core');
const root=resolve(process.argv[2]||'ports/th143/web');
const manifest=JSON.parse(await readFile(resolve(root,'runtime-files.json'),'utf8'));
const host=`<!doctype html><script>
window.events=[];
window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:new ArrayBuffer(32)});
addEventListener('message',e=>{if(e.origin===location.origin)events.push(e.data);});
window.rpc=(command,fields={})=>new Promise((ok,no)=>{
 const request=crypto.randomUUID(),timeout=setTimeout(()=>no(Error(command+' timed out')),30000);
 function receive(e){
  if(e.origin!==location.origin||e.data.request!==request)return;
  clearTimeout(timeout);removeEventListener('message',receive);ok(e.data);
 }
 addEventListener('message',receive);
 frames[0].postMessage({protocol:'eagler-touhou/1',game:'th143',epoch:1,request,command,...fields},location.origin);
});
</script><iframe src="/th143.html?hosted=1&managedData=1&runtimeEpoch=1"></iframe>`;
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://localhost').pathname.slice(1);
  if(!path){res.setHeader('Content-Type','text/html');res.end(host);return;}
  const target=resolve(root,path);
  if(!target.startsWith(root+sep)||!Object.hasOwn(manifest.files,path))throw Error('path');
  res.setHeader('Content-Type',({'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm',
   '.html':'text/html','.css':'text/css'})[extname(path)]||'application/octet-stream');
  res.end(await readFile(target));
 }catch{res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
 browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader']});
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 async function open(){
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForFunction(()=>events.some(e=>e.event==='ready'&&e.game==='th143'));
 }
 await open();
 const colors=await page.evaluate(async()=>{
  const {createRenderer}=await import('/renderer.mjs');
  const {HostFiles}=await import('/host-files.mjs');
  const {OriginalResources}=await import('/resources.mjs');
  const {ScenePreviewStore}=await import('/scene-preview-store.mjs');
  const canvas=document.createElement('canvas'),renderer=createRenderer(canvas);
  const gl=canvas.getContext('webgl'),background=document.createElement('canvas');
  const red=[-606,5,1,0,0,0,0,320,480,0,1,1,0,0,1,1];
  const blue=[-606,5,0,0,1,320,0,320,480,0,1,0,0,1,1,1];
  const ui=[-606,5,0,1,0,0,0,640,480,0,1,0,1,0,1,24];
  const photo=[-426,1,16000,320,0,320,240,120,160,-Math.PI/2,120,160,1280,960,0,100];
  const sample=[16000,320,0,120,160,30,20,120,160,0,1,1,1,1,0,29];
  function draw(queue,stage=false){renderer.draw(new Float32Array(queue.flat()),0,queue.length,new Map(),()=>{},stage?background:null);}
  function pixel(y){
   const p=new Uint8Array(4);
   gl.readPixels(160,959-2*y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p];
  }
  renderer.requestScenePreview();
  draw([red,blue,ui,photo],true);
  const preview=renderer.snapshotScenePreview(),overlay=pixel(40);
  draw([sample]);const top=pixel(45),bottom=pixel(150);
  renderer.resetScenePreview();
  const reset=renderer.snapshotScenePreview()===null;
  const files=new HostFiles(),resources=new OriginalResources();
  const previews=new ScenePreviewStore(files,resources);
  await previews.save(0,0,preview);
  resources.worker.terminate();previews.db?.close();files.db.close();
  return {overlay,top,bottom,reset,error:gl.getError()};
 });
 assert.deepEqual(colors,{overlay:[0,255,0,255],top:[255,0,0,255],bottom:[0,0,255,255],reset:true,error:0});
 await open();
 const path='sc01_01.dat';
 const read=await page.evaluate(path=>rpc('read',{path}),path);
 assert.equal(read.ok,true,read.error);
 const {rgba}=decodeScenePreview(read.bytes,0,0);
 assert.deepEqual([...rgba.slice(4*32,4*33)],[255,0,0,255]);
 assert.deepEqual([...rgba.slice(4*255,4*256)],[0,0,255,255]);
 assert.equal((await page.evaluate(path=>rpc('remove',{path}),path)).ok,true);
 assert.equal((await page.evaluate(()=>rpc('configure',{music:'none',options:{}}))).ok,true);
 const launch=await page.evaluate(()=>rpc('launch',{launchSerial:1}));
 assert.equal(launch.ok,false);assert.match(launch.error,/THA1/);
 assert.deepEqual((await page.evaluate(()=>rpc('list'))).files,[]);
 assert.deepEqual(errors,[]);
 console.log('TH143 browser WebGL camera, saved preview, reopen and invalid-archive rejection passed');
}finally{await browser?.close();server.close();}
