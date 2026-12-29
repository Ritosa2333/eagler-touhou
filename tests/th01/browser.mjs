import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {findChromiumExecutable} from '../../launcher/lib/chromium-executable.mjs';
const require=createRequire(new URL('../../launcher/package.json',import.meta.url)),puppeteer=require('puppeteer-core');
const {build}=require('esbuild');
const touchDriver=(await build({entryPoints:[resolve(import.meta.dirname,'../../launcher/app/services/player-direct-touch.ts')],bundle:true,format:'esm',platform:'browser',write:false})).outputFiles[0].contents;
const root=resolve(import.meta.dirname,'../..'),portRoot=resolve(root,'ports/th01'),buildRoot=resolve(process.env.PC98_TEST_BUILD_ROOT||portRoot),runtime=resolve(buildRoot,'build-eagler'),out=resolve(process.env.PC98_TEST_OUTPUT_DIR||tmpdir(),'th01/browser');
await mkdir(out,{recursive:true});
const data=await readFile(resolve(buildRoot,'content/th01.data'));
let browser,relay,log='';const sockets=[],errors=[],requests=[],failures=[],results=[];
const wait=async(check,label,ms=90000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error(label+' timeout\n'+log);};
const html=`<!doctype html><style>body{margin:0;background:#111}iframe{width:640px;height:480px;border:0}</style><script>
window.events=[];window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await(await fetch('/data')).arrayBuffer()});
addEventListener('message',e=>{if(e.data?.protocol==='eagler-touhou/1')events.push(e.data);});
window.addRuntime=(seat,mp)=>{const f=document.createElement('iframe');f.id='p'+seat;f.src='/runtime/th01.html?runtimeEpoch='+(seat+1)+(mp?'&runtimeVariant=multiplayer':'')+(window.forceNoWorker?'&netWorker=0':'');document.body.append(f);};
window.rpc=(seat,command,fields={})=>new Promise((yes,no)=>{const f=document.getElementById('p'+seat),request=crypto.randomUUID(),timer=setTimeout(()=>{cleanup();no(Error(command+' timeout'));},120000);function cleanup(){clearTimeout(timer);removeEventListener('message',recv);}function recv(e){if(e.source===f.contentWindow&&e.data?.request===request){cleanup();e.data.ok?yes(e.data):no(Error(e.data.error));}}addEventListener('message',recv);f.contentWindow.postMessage({protocol:'eagler-touhou/1',game:'th01',epoch:seat+1,request,command,...fields},location.origin);});</script>`;
const server=createServer(async(req,res)=>{try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
  if(path==='/touch-driver.js'){res.setHeader('Content-Type','text/javascript');res.end(touchDriver);return;}
  if(path==='/data'){res.end(data);return;}
  if(/^\/music\/\d{2}\.ogg$/.test(path)){res.setHeader('Content-Type','audio/ogg');res.end(await readFile(resolve(buildRoot,'content',path.slice(1))));return;}
  if(!path.startsWith('/runtime/')){res.writeHead(404).end();return;}
  const file=resolve(runtime,decodeURIComponent(path.slice(9)));if(!file.startsWith(runtime+sep))throw Error('path');
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.css':'text/css','.json':'application/json'})[extname(file)]||'application/octet-stream');res.write(await readFile(file));
  if(path==='/runtime/app.js'){
    res.write('\nwindow.th01Native={core,audio:()=>({ready:sfxReady,cursor:soundCursor})};\n');
  }
  res.end();
}catch(error){res.writeHead(404).end(error.message);}});
await new Promise(r=>server.listen(Number(process.env.PC98_TEST_HTTP_PORT||18381),'127.0.0.1',r));
function connection(url){
  const socket=new WebSocket(url),messages=[],waiters=[];sockets.push(socket);
  socket.addEventListener('message',event=>{const m=JSON.parse(event.data);messages.push(m);for(const waiter of [...waiters])if(waiter.test(m))waiter.resolve(m);});
  return {socket,async send(message,test){messages.length=0;const pending=this.wait(test);socket.send(JSON.stringify(message));return pending;},wait(test){const previous=messages.find(test);if(previous)return Promise.resolve(previous);return new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('lobby timeout '+JSON.stringify(messages)+' '+log)),10000);const waiter={test,resolve(m){clearTimeout(timer);waiters.splice(waiters.indexOf(waiter),1);m.type==='error'?no(Error(m.error)):yes(m);}};waiters.push(waiter);});}};
}
try{
  browser=await puppeteer.launch({executablePath:await findChromiumExecutable(),headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  const page=await browser.newPage();await page.setViewport({width:1920,height:500});
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE',e.message);});
  page.on('request',r=>requests.push(r.url()));page.on('requestfailed',r=>failures.push({url:r.url(),error:r.failure()?.errorText}));
  page.on('response',r=>{if(r.status()>=400)failures.push({url:r.url(),status:r.status()});});
  if(process.env.PC98_TEST_RELAY==='1')await page.evaluateOnNewDocument(()=>{delete window.RTCPeerConnection;});
  if(process.env.PC98_TEST_AUDIO_GATE==='1')await page.evaluateOnNewDocument(()=>{
    const resume=AudioContext.prototype.resume;
    window.__audioResumeAttempts=0;window.__allowAudioResume=false;
    AudioContext.prototype.resume=function(){window.__audioResumeAttempts++;return window.__allowAudioResume?resume.call(this):Promise.reject(new DOMException('User gesture required','NotAllowedError'));};
  });
  page.on('console',m=>{if(m.type()==='error')console.error('CONSOLE',m.text());});
  const load=async(count,mp)=>{
    await page.goto('http://127.0.0.1:'+server.address().port);
    await page.evaluate(({count,mp,noWorker})=>{window.forceNoWorker=noWorker;for(let i=0;i<count;i++)addRuntime(i,mp);},{count,mp,noWorker:process.env.PC98_TEST_NO_WORKER==='1'});
    await wait(async()=>{const result=await page.evaluate(count=>({ready:events.filter(e=>e.event==='ready').length===count,errors:events.filter(e=>e.event==='error')}),count);if(result.errors.length)throw Error(JSON.stringify(result.errors));return result.ready;},'Runtime ready');
  };
  const verifyTouch=async()=>{
    const frame=page.frames().find(f=>f.url().includes('runtimeEpoch=1'));
    await frame.evaluate(()=>{const input=globalThis.__eaglerPC98Input,original=input.pointer.bind(input);globalThis.testMoves=[];globalThis.restoreTestPointer=()=>{input.pointer=original;};input.pointer=message=>{original(message);if(message.type==='move')globalThis.testMoves.push(input.motion());};});
    await page.evaluate(async()=>{
      const frame=document.getElementById('p0'),r=frame.getBoundingClientRect(),surface=document.createElement('div');surface.id='testTouchSurface';
      Object.assign(surface.style,{position:'absolute',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',zIndex:'999',touchAction:'none'});document.body.append(surface);
      const {bindPlayerDirectTouch}=await import('/touch-driver.js');
      bindPlayerDirectTouch({surface,frame,ios:false,allowed:()=>true,zoom:{isActive:()=>false},context:()=>({target:frame.contentWindow,targetOrigin:location.origin,protocol:'eagler-touhou/1',game:'th01',epoch:1,launched:true,ready:true,spectator:false})});frame.contentWindow.focus();
    });
    const cdp=await page.createCDPSession();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:256,y:240,id:1}]});
    await page.evaluate(()=>{const button=document.createElement('button');document.body.append(button);button.focus();button.remove();});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:320,y:240,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
    const moves=await frame.evaluate(()=>{globalThis.restoreTestPointer();return globalThis.testMoves;});assert(moves.some(m=>m.active&&m.x>0),'launcher drag survives iframe focus loss');
    await page.evaluate(()=>document.getElementById('testTouchSurface').remove());console.log('PASS launcher touch and focus');
  };
  if(!process.argv.includes('--net-only')){
    await load(1,false);console.log('SOLO ready');
    await page.evaluate(()=>rpc(0,'configure',{music:'ogg',options:{touchEnabled:true,touchSensitivity:150,alwaysHitbox:true}}));
    await page.evaluate(()=>rpc(0,'launch'));console.log('SOLO launch acknowledged');
    await wait(()=>page.evaluate(()=>events.some(e=>e.event==='first-frame')),'solo presentation');
    if(process.env.PC98_TEST_TOUCH==='1')await verifyTouch();
    await page.screenshot({path:resolve(out,'solo.png')});
    const frame=page.frames().find(f=>f.url().includes('runtimeEpoch='));
    const health=await frame.evaluate(async()=>{const m=await import('./app.js');return m.managedAPI.health();});
    assert(health.frames>0);assert.equal(health.menu,1,'single player starts at the native title menu');
    const sendKey=(code,key,keyCode,down)=>
      page.evaluate(fields=>rpc(0,'keyboard',fields),{code,key,keyCode,down});
    const tap=async(code,key,keyCode)=>{
      await sendKey(code,key,keyCode,true);
      await new Promise(r=>setTimeout(r,100));
      await sendKey(code,key,keyCode,false);
      await new Promise(r=>setTimeout(r,40));
    };
    const view=()=>frame.evaluate(async()=>{
      const health=(await import('./app.js')).managedAPI.health(),{core}=window.th01Native;
      const canvas=document.getElementById('game'),context=canvas.getContext('2d');
      const oldCanvas=new OffscreenCanvas(640,400),oldContext=oldCanvas.getContext('2d',{alpha:false});
      core.th_render();
      const copy=new ImageData(640,400);copy.data.set(new Uint8Array(core.memory.buffer,core.th_pixels(),copy.data.length));oldContext.putImageData(copy,0,0);
      const pixels=context.getImageData(0,0,640,400).data,expected=oldContext.getImageData(0,0,640,400).data;
      return {...health,identical:pixels.every((value,index)=>value===expected[index])};
    });
    if(process.env.PC98_TH01_ORIGINAL_DISC)assert.ok(health.opening,'original-disc package includes the opening');
    if(health.opening){
      if(health.opening==='logo'){
        await tap('KeyZ','z',90);
        await frame.waitForFunction(async()=>(await import('./app.js')).managedAPI.health().opening==='title');
      }
      if((await view()).opening==='title'){
        await tap('KeyZ','z',90);
        assert.equal((await view()).opening,'hit-key');
      }
      await sendKey('KeyZ','z',90,true);
      await frame.waitForFunction(async()=>(await import('./app.js')).managedAPI.health().transition==='title-window');
      const windowOpening=await view();
      assert.equal(windowOpening.identical,false,'the title window expands before revealing the native menu');
      await frame.waitForFunction(async()=>(await import('./app.js')).managedAPI.health().transition===null);
      const afterOpening=await view();
      assert.equal(afterOpening.opening,null);
      assert.equal(afterOpening.menu,1,'HIT KEY opens the menu without activating START');
      assert.equal(afterOpening.identical,true,'the animation settles on the original native menu pixels');
      await sendKey('KeyZ','z',90,false);
      console.log('PASS TH01 original opening');
    }
    const idleStart=await view();
    await new Promise(r=>setTimeout(r,1000));const idleEnd=await view();
    assert.equal(idleEnd.menu,1,'title remains open without input');
    assert.equal(idleEnd.frames,idleStart.frames,'static title is not redrawn');
    assert(idleStart.identical&&idleEnd.identical,'direct Wasm surface matches the old copied pixels');
    const menuState=()=>frame.evaluate(()=>[th01Native.core.th_get(50,0),th01Native.core.th_get(51,0)]);
    await tap('ArrowUp','ArrowUp',38);
    assert.deepEqual(await menuState(),[1,5],'ABOUT is a separate title option after QUIT');
    await (await page.$('#p0')).screenshot({path:resolve(out,'title-about.png')});
    await tap('KeyZ','z',90);
    assert.deepEqual(await menuState(),[14,5]);
    assert((await view()).identical,'About is drawn by the game core on the native framebuffer');
    await (await page.$('#p0')).screenshot({path:resolve(out,'about-details.png')});
    await tap('KeyX','x',88);
    assert.deepEqual(await menuState(),[1,5]);
    await tap('KeyZ','z',90);
    assert.deepEqual(await menuState(),[14,5]);
    await tap('Enter','Enter',13);
    assert.deepEqual(await menuState(),[1,5]);
    await tap('ArrowDown','ArrowDown',40);
    assert.deepEqual(await menuState(),[1,0],'returning from About leaves the title menu active');
    console.log('PASS TH01 native About opens and returns inside the game');
    await tap('ArrowDown','ArrowDown',40);
    const moved=await view();assert(moved.frames>idleEnd.frames&&moved.identical,'title selection redraws with correct pixels');
    assert.deepEqual(await menuState(),[1,1]);
    await tap('ArrowUp','ArrowUp',38);
    await sendKey('KeyZ','z',90,true);
    await new Promise(r=>setTimeout(r,100));
    const fadeOut=await view();
    assert.equal(fadeOut.transition,'start-out');
    assert.equal(fadeOut.menu,1,'title remains the current scene while fading out');
    assert.equal(fadeOut.identical,false,'fade changes the actual canvas palette');
    await frame.waitForFunction(async()=>(await import('./app.js')).managedAPI.health().transition==='stage-in');
    await wait(async()=>{const state=await view();return state.menu===0&&state.frames>moved.frames&&state.identical;},'native game replaces title');
    await frame.waitForFunction(()=>{const {core,audio}=th01Native;return core.th_get(11,0)>=2&&
      core.th_sound_event(1)===14&&audio().ready&&audio().cursor>=2;});
    await frame.waitForFunction(()=>!th01Native.core.th_get(117,0),{timeout:5000});
    assert.equal((await view()).phase,0,'holding START through the entrance does not launch the orb');
    await sendKey('KeyZ','z',90,false);
    console.log('PASS title fades to the shrine; native entrance cue 14 is consumed');
    await tap('Escape','Escape',27);
    await wait(async()=>{const state=await view();return state.menu===3&&state.identical;},'pause menu redraws');
    const pause=await view();await new Promise(r=>setTimeout(r,250));assert.equal((await view()).frames,pause.frames,'stable pause is not redrawn');
    await tap('Escape','Escape',27);
    await wait(async()=>{const state=await view();return state.menu===0&&state.frames>pause.frames&&state.identical;},'resume redraws');
    results.push({solo:health});console.log('SOLO presented',health.frames);
    await page.evaluate(()=>rpc(0,'sync'));const saved=await page.evaluate(()=>rpc(0,'list'));
    assert(saved.files.some(file=>file.path==='scores.dat'),'native score must be exported');
    const score=await page.evaluate(()=>rpc(0,'read',{path:'scores.dat'}));for(let at=8;at<808;at+=20)assert.equal(new DataView(Uint8Array.from(score.bytes).buffer).getUint32(at,true),0,'fresh score table is empty');
    await frame.waitForFunction(()=>!th01Native.core.th_get(117,0),{timeout:5000});
    await tap('KeyZ','z',90);
    await frame.waitForFunction(()=>th01Native.core.th_get(0,0)===1);
    await frame.evaluate(()=>th01Native.core.th_debug_hit(0,1)); // Exhaust the life stock.
    await frame.waitForFunction(async()=>{
      const h=(await import('./app.js')).managedAPI.health();
      return h.transition==='miss'&&h.phase===3&&!document.querySelector('#solo-replay-dialog')?.open;
    });
    await tap('KeyZ','z',90);
    assert.equal((await view()).phase,3,'a shot during the miss animation does not continue the run');
    await frame.waitForFunction(async()=>(await import('./app.js')).managedAPI.health().transition==='continue-in',{timeout:5000});
    await frame.waitForFunction(async()=>{
      const h=(await import('./app.js')).managedAPI.health();
      return h.transition===null&&h.menu===9;
    },{timeout:5000});
    console.log('PASS final life plays the miss animation before Continue');
  }
  if(!process.argv.includes('--solo-only')){
    relay=spawn(process.execPath,['services/relay/src/netplay-relay.mjs'],{cwd:root,windowsHide:true,env:{...process.env,EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_RTC_TIMEOUT_MS:'10000',EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:process.env.PC98_TEST_RELAY==='1'?'1':'0'},stdio:['ignore','pipe','pipe']});
    relay.stdout.on('data',b=>{log+=b;});relay.stderr.on('data',b=>{log+=b;});
    await wait(()=>/listening ws:\/\/127.0.0.1:(\d+)/.test(log),'relay startup',15000);
    const relayPort=/listening ws:\/\/127.0.0.1:(\d+)/.exec(log)[1],count=Number(process.env.PC98_TEST_PLAYERS||2),room='th01mp-managed'+Date.now().toString(36),generation='a'.repeat(64),lobbies=[];
    for(let seat=0;seat<count;seat++){
      const client=connection('ws://127.0.0.1:'+relayPort+'/?'+new URLSearchParams({room,lobby:'pc98-public-'+seat,member:'pc98-private-'+seat,intent:seat?'join':'create',players:String(count),difficulty:'1'}));lobbies.push(client);
      await client.wait(m=>m.type==='state'||m.type==='error');await client.send({type:'take-seat',seat,loadout:0},m=>!!m.room?.seats[seat]||m.type==='error');
    }
    const ballCount=Number(process.env.PC98_TEST_BALL_COUNT || (process.env.PC98_TEST_TOUCH==='1'?2:6));await lobbies[0].send({type:'settings',playerCount:count,difficulty:1,ballCount},m=>m.room?.ballCount===ballCount);
    await load(count,true);console.log('MP ready');
    await page.evaluate(async count=>{for(let s=0;s<count;s++)await rpc(s,'configure',{music:'none',options:{multiplayerPreflight:true}});},count);
    const preview=await page.evaluate(()=>rpc(0,'prepare-room'));assert.equal(preview.presented,true);console.log('MP title presented');await page.screenshot({path:resolve(out,'room.png')});
    for(let seat=0;seat<count;seat++)await lobbies[seat].send({type:'set-ready',ready:true,runtimeGeneration:generation},m=>m.room?.seats[seat]?.ready||m.type==='error');
    const start=await lobbies[0].send({type:'start',adonisMode:process.env.PC98_TEST_ROLLBACK==='1'?0:1},m=>m.type==='start'||m.type==='error');
    await page.evaluate(async({count,room,relayPort,serial,generation,rollback,ballCount})=>Promise.all(Array.from({length:count},async(_,s)=>{
      await rpc(s,'configure',{music:'ogg',options:{netplayMode:'lan',netplayUrl:'ws://127.0.0.1:'+relayPort+'/?'+new URLSearchParams({room,run:String(serial),member:'pc98-private-'+s,runtimeGeneration:generation}),netplayPlayer:s,musicSource:s===0?'akyu':'original',netplayPlayerCount:count,netplayBallCount:ballCount,netplayDifficulty:1,netplaySeed:1234,netplayAdonisMode:rollback?0:1,netplayLoadouts:Array.from({length:count},(_,i)=>({character:0,shot:0}))}});
      if(s===0)for(let i=1;i<=14;i++){const name=String(i).padStart(2,'0')+'.ogg',response=await fetch('/music/'+name),blob=await response.blob(),bytes=await blob.arrayBuffer(),sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join(''),url=URL.createObjectURL(blob);try{await rpc(s,'resources',{resources:[{url,path:'/bgm/akyu/'+name,bytes:bytes.byteLength,sha256}]});}finally{URL.revokeObjectURL(url);}}
      await rpc(s,'launch');
    })),{count,room,relayPort,serial:start.serial,generation,rollback:process.env.PC98_TEST_ROLLBACK==='1',ballCount});console.log('MP launch acknowledged');
    const frames=()=>page.frames().filter(f=>/th01.html\?runtimeEpoch=/.test(f.url())).sort((a,b)=>Number(new URL(a.url()).searchParams.get('runtimeEpoch'))-Number(new URL(b.url()).searchParams.get('runtimeEpoch')));
    const health=()=>Promise.all(frames().map(f=>f.evaluate(async()=>{const {managedAPI}=await import('./netplay/app.js');return managedAPI.health();})));
    await wait(async()=>{const errors=await page.evaluate(()=>events.filter(e=>e.event==='error'));if(errors.length)throw Error(JSON.stringify(errors));const states=await health();return states.length===count&&states.every(s=>s.running&&s.confirmed>=120&&s.frames>0);},'MP confirmed gameplay',120000);
    if(process.env.PC98_TEST_AUDIO==='1'){
      await wait(async()=>(await Promise.all(frames().map(f=>f.evaluate(()=>{const audio=window.th01Net.session.game.audio;return audio.context?.state==='running'&&!!audio.source;})))).every(Boolean),'music starts without an extra game-screen gesture',30000);
      console.log('PASS TH01 multiplayer music starts automatically');
    }
    if(process.env.PC98_TEST_AUDIO_GATE==='1'){
      for(const [seat,frame] of frames().entries()){
        const attempts=await frame.evaluate(()=>window.__audioResumeAttempts);assert(attempts>0,'launch must attempt audio');
        await frame.evaluate(seat=>{window.__allowAudioResume=true;const bridge=window.__eaglerDirectInputBridge,base={protocol:'eagler-touhou/1',game:'th01',epoch:seat+1,command:'direct-touch',id:77,x:.5,y:.5};if(!bridge.submit({...base,type:'down'})||!bridge.submit({...base,type:'up'}))throw Error('hosted touch rejected');},seat);
        await wait(()=>frame.evaluate(previous=>window.__audioResumeAttempts>previous&&window.th01Net.session.game.audio.context?.state==='running',attempts),'hosted touch resumes blocked audio',10000);
      }
      console.log('PASS TH01 hosted touch unlocks blocked multiplayer audio');
    }
    if(process.env.PC98_TEST_TOUCH==='1'){
      await verifyTouch();
      await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',down:true}));
      await new Promise(r=>setTimeout(r,200));await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',down:false}));
      await wait(async()=>{const errors=await page.evaluate(()=>events.filter(e=>e.event==='error'));if(errors.length)throw Error(JSON.stringify(errors));return frames()[0].evaluate(()=>{const s=window.th01Net.session.game.state();return s&&!s.menu;});},'native gameplay',30000);
      for(let seat=0;seat<count;seat++){
        const position=()=>frames()[seat].evaluate(seat=>window.th01Net.session.game.state().players[seat].left,seat);
        const before=await position(),direction=before>280?-1:1;
        await frames()[seat].evaluate(({seat,direction})=>{const bridge=globalThis.__eaglerDirectInputBridge,base={protocol:'eagler-touhou/1',game:'th01',epoch:seat+1,command:'direct-touch',id:87,y:.5};for(const [type,x] of [['down',.5],['move',.5+direction*.12],['up',.5+direction*.12]])if(!bridge.submit({...base,type,x}))throw Error('touch rejected');},{seat,direction});
        await wait(async()=>direction*((await position())-before)>0,'quick touch moves native P'+(seat+1),10000);
      }
      console.log('PASS TH01 multiplayer quick touch moves each player');
    }
    for(const frame of frames()) assert.equal(await frame.evaluate(()=>window.th01Net.room.settings.count),ballCount,'each peer receives the ball rule');
    for(const state of await health())assert.equal(state.rollbackEnabled,process.env.PC98_TEST_ROLLBACK==='1'&&process.env.PC98_TEST_NO_WORKER!=='1','room rollback setting must reach the simulation');
    for(const [index,frame] of frames().entries()){
      const audio=await frame.evaluate(async()=>{
        const version=await import('./bgm-version.js');
        if(version.bgmVersion()!=='new')return {version:version.bgmVersion(),duration:0};
        const manifest=await (await fetch('./bgm/akyu/manifest.json')).json();
        const track=Object.values(manifest.tracks)[0];
        const bytes=await (await fetch('./bgm/'+track.url)).arrayBuffer();
        const context=new AudioContext();const decoded=await context.decodeAudioData(bytes);await context.close();
        return {version:version.bgmVersion(),duration:decoded.duration};
      });
      assert.equal(audio.version,index===0?'new':'old','music choice is local to each player');if(index===0)assert(audio.duration>1,'album track decodes');
    }
    if(process.env.PC98_TEST_LAG==='1'){
      await frames()[1].evaluate(()=>{const peer=window.th01Net.session.peers.get('host'),send=peer.channel.send.bind(peer.channel),end=performance.now()+4000;
        peer.channel.send=text=>{const data=JSON.parse(text);if(data.type==='input'&&performance.now()<end)setTimeout(()=>{if(peer.channel.readyState==='open')send(text);},70);else send(text);};});
    }
    if(process.env.PC98_TEST_SLIDE==='1'){
      await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyZ',down:true}));
      await new Promise(resolve=>setTimeout(resolve,250));await page.evaluate(()=>rpc(0,'keyboard-clear'));
      await page.evaluate(()=>rpc(0,'keyboard',{code:'ArrowRight',down:true}));
      await new Promise(resolve=>setTimeout(resolve,120));await page.evaluate(()=>rpc(0,'keyboard',{code:'KeyX',down:true}));
      await new Promise(resolve=>setTimeout(resolve,100));await page.evaluate(async()=>{await rpc(0,'keyboard-clear');await rpc(0,'keyboard',{code:'ArrowLeft',down:true});});
      await new Promise(resolve=>setTimeout(resolve,350));await page.evaluate(()=>rpc(0,'keyboard-clear'));
    }
    await page.evaluate(async count=>{for(let s=0;s<count;s++)await rpc(s,'keyboard',{code:s%2?'ArrowLeft':'ArrowRight',down:true});},count);
    if(process.env.PC98_TEST_LAG==='1')for(let i=0;i<8;i++){
      await new Promise(resolve=>setTimeout(resolve,130));
      await page.evaluate(async i=>{await rpc(1,'keyboard-clear');await rpc(1,'keyboard',{code:i%2?'ArrowLeft':'ArrowRight',down:true});},i);
    }
    const before=(await health())[0].confirmed;
    await wait(async()=>(await health()).every(s=>s.confirmed>=before+360),'moving players remain synchronized',30000);
    await page.evaluate(async count=>{for(let s=0;s<count;s++)await rpc(s,'keyboard-clear');},count);
    const states=await health();
    for(const frame of frames())assert.equal(await frame.evaluate(()=>window.th01Net.session.recorder.error),'','confirmed replay must remain valid during rollback');
    if(process.env.PC98_TEST_LAG==='1'){
      const checked=await frames()[0].evaluate(async()=>{
        const tape=window.th01Net.session.recorder.snapshot(),{NativeSimulation}=await import('./netplay/runtime-core.js');
        const core=(await WebAssembly.instantiateStreaming(fetch('./game.wasm'),{})).instance.exports;core.th_score_data();
        const simulation=new NativeSimulation(core,tape.header.settings,tape.header.hostSlot);simulation.reset();
        let slideFrames=0;
        for(const [frame,row] of tape.rows.entries()){
          const mode=core.th_get(36,0),sprite=core.th_get(39,0),x=core.th_get(30,0),input=row.inputs[0];
          simulation.step(row.inputs);
          if(mode===2&&sprite<2&&(input&2)||mode===2&&sprite>=2&&sprite<4&&(input&1)){
            if(core.th_get(36,0)===2){if(sprite<2&&core.th_get(30,0)>x||sprite>=2&&core.th_get(30,0)<x)throw Error('slide reversed at '+frame);slideFrames++;}
          }
          if(JSON.stringify(simulation.checksum())!==row.proof)throw Error('confirmed replay mismatch at '+frame);
        }
        return {rows:tape.rows.length,slideFrames};
      });
      assert(checked.rows>120,'replay verification covers confirmed gameplay');if(process.env.PC98_TEST_SLIDE==='1')assert(checked.slideFrames>0,'replay must include reversing during a slide');
      console.log('MP confirmed replay verified',checked);
    }

    if(process.env.PC98_TEST_LAG==='1')assert(states.some(s=>s.rollbackCount>0&&s.replayedFrames>0),'late inputs must trigger actual repair');
    await page.screenshot({path:resolve(out,'multiplayer.png')});
    const route=process.env.PC98_TEST_RELAY==='1'?'relay':'rtc';
    assert(log.includes('mode='+route),'must exercise the requested '+route+' route: '+log);
    assert.equal((await page.evaluate(()=>events.filter(e=>e.event==='first-frame'))).length,count);results.push({players:count,states});console.log('MP confirmed gameplay',JSON.stringify(states));
    await page.evaluate(async count=>Promise.all(Array.from({length:count},(_,s)=>rpc(s,'network-cancel'))),count);
    await wait(()=>page.evaluate(count=>events.filter(e=>e.event==='exit'&&e.status==='success').length===count,count),'all runtime exits',15000);
    console.log('MP all runtime instances exited');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(failures.filter(f=>!f.url.endsWith('/favicon.ico')&&!f.error?.includes('ERR_ABORTED')),[],'runtime assets including music must load');
  assert(!requests.some(url=>/\/api\//.test(url)),'standalone room APIs must never be requested');
  await writeFile(resolve(out,'result.json'),JSON.stringify({passed:true,results,failures,scope:'Actual TH01 WASM and supplied local DATA; Launcher wire protocol and main Relay. Full Launcher UI and remote/mobile networks have separate checks.'},null,2));
  console.log('PASS managed TH01',JSON.stringify(results));
}finally{
  await writeFile(resolve(out,'diagnostics.json'),JSON.stringify({errors,failures,log},null,2));
  for(const s of sockets)s.close();await browser?.close();relay?.kill();server.close();
}
