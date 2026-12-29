import assert from 'node:assert/strict';
import {stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {launcherServer, rpc, runtimeFrame, startLauncherPage} from '../../th15/web/sdl/launcher-fixture.mjs';
import {build} from './module.mjs';
import {multiplayer} from '../../th15/web/target.mjs';

if (multiplayer) throw Error('The multiplayer launcher disables THPrac');
const site = await launcherServer();
let browser;
try{
 const font = await stat(resolve(site.site, 'shared/unifont.otf'));
 assert.ok(font.isFile() && font.size > 0);
 browser=await launchBrowser();
 const page=await startLauncherPage(browser,{viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(site.url+'?game=th15');
 await page.waitForFunction(()=>window.__eaglerBoot?.done===true);
 await page.evaluate(()=>document.querySelector('#firstUseNoticeDialog')?.close());
 await page.evaluate(()=>{
  const card=document.querySelector('[data-book-product="th15"], .game[data-game="th15"]:not(.game-multiplayer)');
  if(!card) throw Error('Missing th15 launcher entry');
  card.click();
  if(card.matches('.game')) card.click();
 });
 await page.waitForFunction(()=>document.querySelector('#thpracToggle')?.disabled===false);
 await page.evaluate(()=>{const b=document.querySelector('#thpracToggle');if(b.getAttribute('aria-checked')!=='true')b.click();});
 await page.waitForFunction(()=>document.querySelector('#thpracToggle').getAttribute('aria-checked')==='true');
 assert.equal(await page.locator('#thpracToggle').getAttribute('aria-checked'),'true');
 await page.selectOption('#musicSelect','none',{force:true});
 await page.evaluate(()=>document.querySelector('#launch').click());
 let runtime;
 for(let i=0;i<240;i++){
  await page.evaluate(()=>{const d=document.querySelector('#decisionDialog[open]');if(d&&!d.classList.contains('closing'))document.querySelector('#decisionConfirm')?.click();});
  runtime=runtimeFrame(page);
  const error=await runtime?.evaluate(()=>document.querySelector('#error')?.textContent).catch(()=>'');
  if(error)throw Error(error);
  if(runtime&&await runtime.evaluate(()=>globalThis.Module?._th15_frame()>160).catch(()=>false))break;
  if(i===239)throw Error('Launch timed out: '+await page.locator('#playerStatus').textContent());
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(await runtime.evaluate(()=>Module.eaglerOptions.thpracEnabled),true);
 assert.equal(await runtime.evaluate(()=>Module.FS.stat('/unifont.otf').size),font.size);
 await rpc(page,'keyboard',{code:'F12',down:true});await new Promise(r=>setTimeout(r,100));await rpc(page,'keyboard',{code:'F12',down:false});
 await new Promise(r=>setTimeout(r,200));
 await page.screenshot({path:resolve(build,'launcher-protocol-f12.png')});
 const key=async code=>{await rpc(page,'keyboard',{code,down:true});await new Promise(r=>setTimeout(r,100));await rpc(page,'keyboard',{code,down:false});await new Promise(r=>setTimeout(r,900));};
 await key('F12');
 for(let i=0;i<6&&await runtime.evaluate(()=>Module._th15_phase()===0);i++)await key('KeyZ');
 assert.equal(await runtime.evaluate(()=>Module._th15_phase()),1);
 await key('F12');
 const tap=async(x,y)=>{
  await runtime.evaluate(({x,y})=>Module._th15_thprac_mouse(1,x,y),{x,y});
  await new Promise(r=>setTimeout(r,100));
  await runtime.evaluate(({x,y})=>Module._th15_thprac_mouse(2,x,y),{x,y});
  await new Promise(r=>setTimeout(r,150));
 };
 await tap(100,73);await tap(18,174);
 await key('F12');
 await rpc(page,'keyboard',{code:'KeyZ',down:true});await rpc(page,'keyboard',{code:'ArrowRight',down:true});
 await new Promise(r=>setTimeout(r,100));
 await page.screenshot({path:resolve(build,'launcher-protocol-key-hud.png')});
 await rpc(page,'keyboard',{code:'KeyZ',down:false});await rpc(page,'keyboard',{code:'ArrowRight',down:false});
 await key('Backspace');
 await key('KeyU');await key('F1');
 await page.screenshot({path:resolve(build,'launcher-protocol-backspace-u.png')});
 await rpc(page,'sync',{});
 const files=(await rpc(page,'list',{})).files;
 assert.ok(files.some(f=>f.path==='th15.cfg'));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:true,runtime:runtime.url(),thprac:true,fontMounted:true,keyboardRpc:true,saveRpc:true}));
}finally{await browser?.close();await site.close();}
