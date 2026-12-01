import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import puppeteer from '../../../launcher/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
const args=Object.fromEntries(process.argv.slice(2).map(v=>{const i=v.indexOf('=');return [v.slice(2,i),v.slice(i+1)];}));
const runtime=resolve(args.runtime||'ports/thkkd-mp/runtime'),data=resolve(args.data||'ports/thkkd/build/web-content/thkkd.data'),output=resolve(args.output||'ports/thkkd-mp/build/multiplayer-world');mkdirSync(output,{recursive:true});
const server=createServer((request,response)=>{
  const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname),file=pathname==='/fixture.data'?data:resolve(runtime,'.'+pathname);
  if(file!==data&&!file.startsWith(runtime+sep)){response.writeHead(404);response.end();return;}
  response.setHeader('Cross-Origin-Opener-Policy','same-origin');response.setHeader('Cross-Origin-Embedder-Policy','require-corp');
  response.setHeader('Content-Type',({'.mjs':'text/javascript','.wasm':'application/wasm','.html':'text/html','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
  const stream=createReadStream(file);stream.on('error',()=>{response.statusCode=404;response.end();});stream.pipe(response);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,protocolTimeout:300000,args:['--mute-audio'],defaultViewport:{width:960,height:720}}),page=await browser.newPage();
const report={category:'T15',scope:'真实世界帧循环与逐席位输入',build:JSON.parse(readFileSync(resolve(runtime,'manifest.json'),'utf8')),rows:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
try{
  await page.goto(`http://127.0.0.1:${server.address().port}/thkkd.html?standalone=1&runtimeEpoch=1&data=/fixture.data`);
  await page.waitForFunction(()=>globalThis.__thkkdRuntime?.status().first,{timeout:120000});
  await page.evaluate(async()=>{await __thkkdRuntime.stop();window.requestAnimationFrame=()=>0;});
  for(const count of [2,3])for(let selection=0;selection<9;selection++){
    const row=await page.evaluate(({count,selection})=>{
      const r=__thkkdRuntime,c=r.core,check=v=>{if(v<0)throw Error(c.UTF8ToString(c._thkkd_error()));};
      const real=(i,offset)=>{const v=new DataView(new ArrayBuffer(8));v.setUint32(0,c._thkkd_mp_word(i,offset),true);v.setUint32(4,c._thkkd_mp_word(i,offset+4),true);return v.getFloat64(0,true);};
      const read=()=>Array.from({length:count},(_,i)=>({x:real(i,0x90),y:real(i,0x98),fast:real(i,0xb0),lives:c._thkkd_mp_word(i,0x14),bombs:c._thkkd_mp_word(i,0x18),power:c._thkkd_mp_word(i,8)}));
      check(c._thkkd_mp_start(count,0,1,0x12345678,selection,(selection+3)%9,(selection+6)%9,0));const before=read(),firstFrame=c._thkkd_word(0xb3e2e8);
      for(let i=0;i<12;i++)check(c._thkkd_mp_step(1|16,2|16,count===3?4|16:0));
      const moved=read();for(let i=0;i<48;i++)check(c._thkkd_mp_step(16,16,count===3?16:0));
      const after=read(),result={count,selection,before,moved,after,frames:c._thkkd_mp_frame(),worldFrames:c._thkkd_word(0xb3e2e8)-firstFrame,character:c._thkkd_word(0xa74c0c),weapon:c._thkkd_word(0xa7e614),scene:c._thkkd_word(0xa78e2c),identities:r.platform.renderer.commands.map(command=>command.identity).filter(Boolean)};r.platform.renderer.present(0);c._thkkd_stop();return result;
    },{count,selection});
    assert.equal(row.frames,60);assert.equal(row.worldFrames,60,'world advances once per logic frame');assert.equal(row.character,Math.floor(selection/3));assert.equal(row.weapon,selection%3);
    assert.equal(row.moved[0].x,row.before[0].x-12*row.before[0].fast);assert.equal(row.moved[1].x,row.before[1].x+12*row.before[1].fast);
    if(count===3)assert.ok(row.moved[2].y<row.before[2].y);
    for(let i=0;i<count;i++){assert.equal(row.after[i].x,row.moved[i].x,'other seats retain independent motion');assert.equal(row.after[i].lives,2);}
    delete row.identities;
    report.rows.push(row);console.log(JSON.stringify({count,selection,frames:row.frames,result:'passed'}));
  }
  await page.screenshot({path:resolve(output,'three-player.png')});
  report.combat=await page.evaluate(()=>{
    const r=__thkkdRuntime,c=r.core,check=v=>{if(v<0)throw Error(c.UTF8ToString(c._thkkd_error()));};check(c._thkkd_mp_start(3,1,1,1234,0,4,8,0));
    for(let frame=0;frame<1800;++frame){const fire=16,bomb=frame===450?32:0;check(c._thkkd_mp_step(fire|bomb,fire,fire));}
    r.platform.renderer.present(0);const result={frames:c._thkkd_mp_frame(),worldFrame:c._thkkd_word(0xb3e2e8),hostCharacter:c._thkkd_word(0xa74c0c),hostWeapon:c._thkkd_word(0xa7e614),players:Array.from({length:3},(_,i)=>({state:c._thkkd_mp_word(i,0),lives:c._thkkd_mp_word(i,0x14),bombs:c._thkkd_mp_word(i,0x18),ghost:c._thkkd_mp_info(i,1)}))};
    const padState=r.input.padState;r.input.padState=()=>65535;for(let i=0;i<12;++i)check(c._thkkd_mp_step(0,0,0));r.input.padState=padState;
    result.livePadIsolation={frames:c._thkkd_mp_frame(),scene:c._thkkd_word(0xa78e2c)};c._thkkd_stop();return result;
  });
  assert.equal(report.combat.frames,1800);assert.equal(report.combat.hostCharacter,1);assert.equal(report.combat.hostWeapon,1);
  assert.deepEqual(report.combat.livePadIsolation,{frames:1812,scene:0},'virtual seat input excludes live local gamepad state');
  await page.screenshot({path:resolve(output,'combat.png')});
  assert.deepEqual(report.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);process.exitCode=1;console.error(error);await page.screenshot({path:resolve(output,'failure.png')});}
finally{writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await browser.close();await new Promise(resolve=>server.close(resolve));}
