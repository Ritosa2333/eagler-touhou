// Run against the Eagler dev server with --native-build DATA and Runtime.
// Pass --practice-seed for the fixed-seed input flow.
// Pass --boss-gauge to reach the default boss directly in solo Practice.
// Pass --marisa-clock to check the Stage 4 boss countdown and orb notice.
// Pass --about to check the About page and Extra access, with --touch to check suppression.
// Pass --focus-setting to exercise the saved Slow Movement option in Story.
// Pass --logic-fps to check the solo logic counter while playing and paused.
// Pass --rapid-taps to check repeated playfield taps during gameplay.
// Pass --touch to drive Story from the Launcher touch controls.
// Pass --touch-menus for swipes, taps and sliders on a phone viewport.
// Pass --dialogue=ja|lang_zh-hans|lang_zh-hant for localized dialogue and paint cadence.
// Pass --touch-dialogue for tap and long-press on the Simplified Chinese dialogue.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {enableTouch,hitboxPoints,startGameTouch,startTouchFire,touchButton,touchCanvas,touchGame} from './browser-touch.mjs';

const require=createRequire(new URL('../../../launcher/package.json',import.meta.url));
const {launch}=require('puppeteer-core');
const url=new URL(process.env.PC98_LAUNCHER_URL || 'http://127.0.0.1:18320/');
url.searchParams.set('test','th02');
const browser=await launch({executablePath:await findChromiumExecutable(),headless:true});
try {
  const page=await browser.newPage();
  const logicFps=process.argv.includes('--logic-fps');
  const rapidTaps=process.argv.includes('--rapid-taps');
  const touchDialogue=process.argv.includes('--touch-dialogue');
  const dialogueLanguage=process.argv.find(arg=>arg.startsWith('--dialogue='))?.split('=')[1]??(touchDialogue?'lang_zh-hans':undefined);
  const limitedTouch=process.argv.includes('--limited-touch');
  const touchMenus=process.argv.includes('--touch-menus');
  const touch=rapidTaps||limitedTouch||touchMenus||touchDialogue||process.argv.includes('--touch');
  await page.setViewport(dialogueLanguage||touchMenus||rapidTaps?{width:844,height:390,isMobile:true,hasTouch:true,deviceScaleFactor:2}:{width:1360,height:900,hasTouch:touch});
  if(touch)await enableTouch(page,{mode:limitedTouch?'touch':'touch-unlimited',language:dialogueLanguage});
  const errors=[];
  const clearStates=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    const line=message.text();
    if(line.startsWith('extra_unlocked='))clearStates.push(line);
  });
  await page.evaluateOnNewDocument(({touch,dialogueLanguage})=>{
    if(!touch&&window===window.top)localStorage.setItem('eagler-touhou-language-v1-th02',dialogueLanguage??'ja');
    if(dialogueLanguage&&window!==window.top){
      window.dialogueProbe={paints:0,pcmBlocks:0,japanese:[]};
      const present=OffscreenCanvasRenderingContext2D.prototype.putImageData;
      OffscreenCanvasRenderingContext2D.prototype.putImageData=function(data,...args){
        if(data.width===640&&data.height===400)++dialogueProbe.paints;
        return present.call(this,data,...args);
      };
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(!this.loop&&this.buffer?.sampleRate===48000)++dialogueProbe.pcmBlocks;
        return start.apply(this,args);
      };
      const decode=TextDecoder.prototype.decode;
      TextDecoder.prototype.decode=function(...args){
        const value=decode.apply(this,args);
        if(this.encoding==='shift_jis'&&value.includes('靈夢：'))dialogueProbe.japanese.push(value.trim());
        return value;
      };
    }
    localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');
    window.runtimeEvents=[];
    addEventListener('message',event=>{
      if(event.origin===location.origin&&event.data?.protocol==='eagler-touhou/1'&&event.data.game==='th02')runtimeEvents.push(event.data);
    });
  },{touch,dialogueLanguage});
  async function openTh02() {
    await page.goto(url.href);
    await page.waitForFunction(()=>window.__eaglerBoot?.done===true,{timeout:45000});
    await page.locator('a[data-book-product="th02"]').click();
    await page.waitForFunction(()=>document.querySelector('#launch')?.disabled===false);
  }
  async function launchSoew() {
    const eventCount=await page.evaluate(()=>runtimeEvents.length);
    await page.locator('#launch').click();
    await page.waitForFunction(eventCount=>{
      document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();
      document.querySelector('#touchHelpClose')?.click();
      const recent=runtimeEvents.slice(eventCount);
      const error=recent.find(e=>e.event==='error');if(error)throw Error(error.error);
      return recent.some(e=>e.event==='first-frame');
    },{timeout:90000,polling:150},eventCount).catch(async error=>{
      const state=await page.evaluate(()=>({events:runtimeEvents,body:document.body.innerText.slice(-2400),iframe:document.querySelector('#gameFrame')?.src}));
      throw Error(JSON.stringify({state,errors}),{cause:error});
    });
    const frame=page.frames().find(f=>/th02\.html.*runtimeEpoch=/.test(f.url()));
    assert(frame);
    if(!touch)await frame.click('#canvas');
    return frame;
  }
  const press=(key,delay=45)=>page.keyboard.press(key,{delay});
  const wait=ms=>new Promise(done=>setTimeout(done,ms));
  async function openStoryShots(frame) {
    for(let i=0;i<5&&!/ショット選択|choose shot|选择机体|選擇機體/u.test(await frame.title());i++) {
      if(touch)await touchGame(page);
      else await press('Enter',130);
      await wait(400);
    }
    await frame.waitForFunction(()=>/ショット選択|choose shot|选择机体|選擇機體/u.test(document.title));
    await wait(700);
  }
  await openTh02();
  assert.equal(await page.$('#th02LocalCoop'),null,'the single-player page has no local co-op entry');
  await page.locator('#launch').click();
  const install='.game-install-dialog [data-install-action=download]:not(:disabled)';
  await page.waitForSelector(install,{visible:true});
  await page.evaluate(()=>document.querySelector('.game-install-dialog .install-resource-music [aria-checked="true"]')?.click());
  await page.click(install);
  await page.waitForSelector('.game-install-dialog',{hidden:true});
  const frame=await launchSoew();
  assert.equal(clearStates[0],'extra_unlocked=0 main_clears=000 extra_clears=000','clean browser profile starts without imported progress');
  const events=()=>page.evaluate(()=>window.runtimeEvents);
  assert((await events()).some(e=>e.event==='runtime-info'&&e.renderer==='SoEW Native'));
  await openStoryShots(frame);
  const practiceSeed=process.argv.includes('--practice-seed');
  const about=process.argv.includes('--about');
  const marisaClock=process.argv.includes('--marisa-clock');
  const bossGauge=marisaClock||process.argv.includes('--boss-gauge');
  const focusSetting=process.argv.includes('--focus-setting');
  if(touchMenus){
    const pixels=async fn=>frame.waitForFunction(fn,{timeout:5000});
    await touchCanvas(page,frame,180,205,200);
    await pixels(()=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d');
      const at=(x,y)=>ctx.getImageData(x*c.width/640,y*c.height/400,1,1).data.slice(0,3).join(',');
      return at(515,36)!=='0,0,0'&&at(515,36)===at(627,326); // C's box takes the active frame color.
    });
    await touchButton(page,'#touchEscape');
    await wait(1050);
    await press('F2');
    await pixels(()=>Math.abs(parseFloat(document.querySelector('canvas').style.getPropertyValue('--aspect'))-4/3)<0.001);
    await touchCanvas(page,frame,185,112,0,180);
    await touchCanvas(page,frame,185,210);
    await frame.waitForFunction(()=>/Z \/ Enter[:：](?:決定|确认|確認| confirm)\s+X \/ Esc[:：](?:戻る|返回| back)/i.test(document.title),{timeout:5000});
    await wait(700);
    await touchCanvas(page,frame,185,210);
    const stageRow=index=>frame.waitForFunction(index=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d');
      const sx=c.width/640,sy=c.height/400;
      const ink=ctx.getImageData(595*sx,210*sy,1,1).data;
      if(!ink.slice(0,3).some(Boolean))return false;
      const data=ctx.getImageData(296*sx,(160+index*24)*sy,116*sx,16*sy).data;
      return data.some((v,i)=>i%4===0&&v===ink[0]&&data[i+1]===ink[1]&&data[i+2]===ink[2]);
    },{timeout:5000},index);
    await stageRow(1);
    await touchCanvas(page,frame,330,203,0,-155);
    await stageRow(0);
    await touchCanvas(page,frame,331,267); // Stage 5, in the CRT 4:3 picture.
    const setupAt=(x,y)=>frame.waitForFunction((x,y)=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d'),sx=c.width/640,sy=c.height/400;
      const color=(x,y)=>ctx.getImageData(x*sx,y*sy,1,1).data.slice(0,3).join(',');
      return color(595,100)!=='0,0,0'&&color(x,y)===color(595,100);
    },{timeout:5000},x,y);
    await setupAt(595,190);
    await touchCanvas(page,frame,409,145,65); // Power slider, not a menu swipe.
    await setupAt(241,146);
    await setupAt(474,151);
    await touchButton(page,'#touchEscape');
    await stageRow(4);
    console.log('PASS TH02 phone title/shot swipes, practice navigation, CRT hit-testing and slider drag');
  } else if(dialogueLanguage){
    await press('Escape');
    await wait(1050);
    await press('ArrowDown');
    await press('Enter');
    await wait(1050);
    await press('Enter'); // Practice shot → stages. The fresh profile defaults to Stage 2.
    await wait(250);
    await press('ArrowUp');
    await wait(150);
    await press('Enter');
    await wait(250);
    for(let i=0;i<4;++i){await press('ArrowUp');await wait(100);}
    await press('ArrowRight'); // Dialogue: Skip → Show.
    for(let i=0;i<4;++i){await press('ArrowDown');await wait(100);}
    await press('Enter');
    await frame.waitForFunction(()=>/Seed|シード|种子|種子/u.test(document.title));
    await wait(4700); // The initial slide and both text-reveal rows finish before the idle sample.
    const probe=()=>frame.evaluate(()=>structuredClone(dialogueProbe));
    const idle=await probe();
    await wait(450);
    const after=await probe();
    assert.equal(after.paints,idle.paints,'Waiting dialogue does not repaint identical frames');
    assert(after.pcmBlocks>idle.pcmBlocks,'Audio continues scheduling PCM while no frame is painted');
    const textHash=()=>frame.evaluate(()=>{
      const canvas=document.querySelector('canvas'), sx=canvas.width/640, sy=canvas.height/400;
      const data=canvas.getContext('2d').getImageData(112*sx,336*sy,288*sx,32*sy).data;
      let hash=0,white=0;
      for(let i=0;i<data.length;i+=4){
        const ink=data[i]===255&&data[i+1]===255&&data[i+2]===255;
        hash=(Math.imul(hash,31)+Number(ink))|0;white+=Number(ink);
      }
      return {hash,white};
    });
    const first=await textHash();
    assert(first.white>100,'Dialogue text is visible before confirmation');
    assert.equal(idle.japanese.some(text=>text.includes('化け化け')),dialogueLanguage==='ja','Only Japanese reads the original dialogue');
    if(touchDialogue)await touchGame(page);
    else await press('z',100);
    await wait(500);
    assert((await probe()).paints>idle.paints,'Confirmation paints the next dialogue');
    assert.notEqual((await textHash()).hash,first.hash,'Confirmation advances the text');
    if(touchDialogue){
      await wait(2400);
      const beforeHold=(await probe()).paints;
      const beforeHoldText=await textHash();
      await wait(250);
      assert.equal((await probe()).paints,beforeHold,'The second line is waiting for input before the hold');
      const {finger}=await startGameTouch(page);
      try{
        await frame.waitForFunction(before=>dialogueProbe.paints>=before+20,{timeout:2000},beforeHold);
        assert.notEqual((await textHash()).hash,beforeHoldText.hash,'Holding advances beyond the waiting text');
      }finally{await finger.end();}
      console.log('PASS TH02 long press advances dialogue before the finger is lifted');
    }
    console.log('PASS TH02 '+dialogueLanguage+' dialogue, static-frame suppression and confirmation');
  } else if(about){
    await press('Escape');
    await wait(1050);
    await press('ArrowUp'); // Story → Quit → About.
    await press('ArrowUp');
    await press('Enter');
    const onAbout=()=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d');
      const sx=c.width/640,sy=c.height/400;
      const hasText=(y,color,x=32)=>{
        const line=ctx.getImageData(Math.round(x*sx),Math.round(y*sy),Math.round(160*sx),Math.round(16*sy)).data;
        return line.some((v,i)=>i%4===0&&(v<<16|line[i+1]<<8|line[i+2])===color);
      };
      return [72,96,204,248].every(y=>hasText(y,0xffffff))&&
        [114,140,158,176].every(y=>hasText(y,0xdfc9e9))&&hasText(350,0xdfc9e9,448);
    };
    await frame.waitForFunction(onAbout,{timeout:5000});
    await wait(350);
    for(const key of 'riqka')await press(key);
    await wait(1050);
    assert(await frame.evaluate(onAbout),'wrong name stays on About');
    for(const key of 'rika')await press(key);
    await wait(1050);
    if(touch){
      assert(await frame.evaluate(onAbout),'touch mode ignores the name');
      console.log('PASS TH02 touch mode ignores RIKA');
    }else{
      const enterExtra=async game=>{
        await press('Enter');
        await game.waitForFunction(()=>{
          if(!/ショット選択|choose shot|选择机体|選擇機體/u.test(document.title))return false;
          const c=document.querySelector('canvas'),sx=c.width/640,sy=c.height/400;
          // Only Extra shows the fixed resources note above the shot choices.
          const line=c.getContext('2d').getImageData(32*sx,56*sy,360*sx,32*sy).data;
          return line.some((v,i)=>i%4===0&&v===255&&line[i+1]===255&&line[i+2]===255);
        },{timeout:5000});
        await wait(700);
        await press('Enter');
        await game.waitForFunction(()=>/一時停止|Esc: Pause|暂停菜单|暫停選單/u.test(document.title),{timeout:10000});
      };
      await enterExtra(frame);
      await openTh02();
      const reopened=await launchSoew();
      assert.deepEqual(clearStates,[clearStates[0],clearStates[0]],'the pass does not grant any clears');
      await openStoryShots(reopened);
      await press('Escape');
      await wait(1050);
      await press('ArrowDown');
      await enterExtra(reopened);
      console.log('PASS TH02 RIKA selects Extra and persists without granting clears');
    }
  } else if(practiceSeed||bossGauge) {
    await press('Escape'); // Story shot select → title.
    await wait(1050);
    await press('ArrowDown'); // Practice.
    await press('Enter');
    await wait(1050);
    await press('Enter'); // Shot → stage list.
    if(marisaClock){
      await wait(250);
      await press('ArrowDown',100); // Stage 2 → Stage 3.
      await wait(100);
      await press('ArrowDown',100); // Stage 3 → Stage 4.
      await wait(100);
    }
    await press('Enter'); // Stage → practice setup.
    if(marisaClock)await wait(200);
    if(bossGauge){
      await press('Enter'); // Start at the selected stage's boss.
      await frame.waitForFunction(()=>{
        const c=document.querySelector('canvas'),ctx=c.getContext('2d');
        const sx=c.width/640,sy=c.height/400;
        const has=(x,y,w,h,red,green,blue)=>{
          const pixels=ctx.getImageData(Math.round(x*sx),Math.round(y*sy),Math.round(w*sx),Math.round(h*sy)).data;
          return pixels.some((v,i)=>i%4===0&&v===red&&pixels[i+1]===green&&pixels[i+2]===blue);
        };
        return has(448,112,90,10,180,220,255)&&has(546,112,30,10,180,220,255)&&
          has(448,122,8,1,0,216,255)&&has(568,131,8,1,0,216,255)&&
          has(448,133,128,10,180,220,255);
      },{timeout:15000,polling:150}).catch(async cause=>{
        throw Error(`Solo practice boss HUD not detected: ${await frame.title()}`,{cause});
      });
      if(marisaClock){
        await frame.waitForFunction(()=>{
          const canvas=document.querySelector('canvas');
          const ctx=canvas.getContext('2d'),sx=canvas.width/640,sy=canvas.height/400;
          const row=(x,y,w,h)=>ctx.getImageData(Math.round(x*sx),Math.round(y*sy),Math.round(w*sx),Math.round(h*sy)).data;
          const orbBars=row(448,180,128,22);
          if(!orbBars.some((v,i)=>i%4===0&&v===0&&orbBars[i+1]===216&&orbBars[i+2]===255))return false;
          const note=row(448,143,128,20);
          if(!note.some((v,i)=>i%4===0&&v===255&&note[i+1]===224&&note[i+2]===151))return false;
          const timer=row(546,112,30,10);
          const ink=timer.filter((v,i)=>i%4===0).join(',');
          if(!timer.some((v,i)=>i%4===0&&v===180&&timer[i+1]===220&&timer[i+2]===255))return false;
          if(window.firstMarisaClock===undefined)window.firstMarisaClock=ink;
          return ink!==window.firstMarisaClock;
        },{timeout:12000,polling:100});
        console.log('PASS Eagler TH02 Stage 4 orb notice and ticking countdown');
      }
    }else{
      await press('ArrowUp');
      await press('ArrowUp'); // Start → New Seed → Enter Seed.
      for(const digit of '8675309')await press(digit);
      await press('Enter');
      await press('ArrowDown');
      await press('ArrowDown');
      await press('Enter');
      await frame.waitForFunction(()=>/シード 8675309|Seed 8675309/u.test(document.title),{timeout:10000}).catch(async cause=>{
        throw Error(`Practice did not launch with 8675309: ${await frame.title()}`,{cause});
      });
    }
  } else {
    if(focusSetting){
      await press('Escape');
      await wait(1050);
      for(let i=0;i<4;++i)await press('ArrowUp'); // Story → Quit → About → Music → Options.
      await press('Enter');
      for(let i=0;i<6;++i)await press('ArrowDown'); // Autofire.
      await press('Tab'); // Slow Movement, in the same row.
      await press('ArrowLeft');
      await press('Escape');
      for(let i=0;i<4;++i)await press('ArrowDown'); // Options → Story.
      await openStoryShots(frame);
    }
    if(touch)await touchGame(page);
    else await press('Enter');
    await frame.waitForFunction(()=>/一時停止|Esc: Pause/u.test(document.title));
    await frame.waitForFunction(()=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d');
      const pixels=(x,y,w,h)=>ctx.getImageData(x*c.width/640,y*c.height/400,w*c.width/640,h*c.height/400).data;
      const colored=(red,i,rgba)=>i%4===0&&(red!==rgba[i+1]||red!==rgba[i+2]);
      return pixels(550,375,82,17).some((v,i)=>i%4!==3&&v>240)&&
        pixels(32,32,380,200).some(colored)&&pixels(432,32,144,200).some(colored);
    });
    if(touch){
      if(rapidTaps){
        const readFps=()=>Number(document.querySelector('#pc98-game-fps').textContent.slice(5));
        await frame.waitForFunction(()=>Number(document.querySelector('#pc98-game-fps').textContent.slice(5))>=40);
        const {finger,cx,cy}=await startGameTouch(page);
        await finger.end();
        await wait(2100);
        const idleFps=await frame.evaluate(readFps);
        await frame.evaluate(()=>{
          const fps=document.querySelector('#pc98-game-fps');
          window.tapProbe={start:performance.now(),titleUpdates:0,fps:[]};
          window.tapObserver=new MutationObserver(records=>{
            if(records.some(({target})=>fps.contains(target)))tapProbe.fps.push(Number(fps.textContent.slice(5)));
            tapProbe.titleUpdates+=records.filter(({target})=>document.querySelector('title').contains(target)).length;
          });
          const options={childList:true,subtree:true,characterData:true};
          tapObserver.observe(document.querySelector('title'),options);
          tapObserver.observe(fps,options);
        });
        for(let i=0;i<100;++i)await page.touchscreen.tap(cx,cy);
        const sample=await frame.evaluate(idleFps=>{
          tapObserver.disconnect();
          return {idleFps,elapsed:performance.now()-tapProbe.start,titleUpdates:tapProbe.titleUpdates,fps:tapProbe.fps};
        },idleFps);
        assert.equal(sample.titleUpdates,0,JSON.stringify(sample));
        assert(sample.fps.length>=2&&Math.min(...sample.fps.slice(1))>=Math.max(35,sample.idleFps*0.8),JSON.stringify(sample));
        console.log('PASS TH02 rapid taps do not refresh the title or stall logic',sample);
      }
      const read=()=>frame.evaluate(hitboxPoints);
      const deadline=Date.now()+10000;
      while(!(await read()).length&&Date.now()<deadline)await wait(100);
      const initial=await read();
      assert.equal(initial.length,1,'Launcher always-hitbox should draw one marker before pressing focus');
      await touchGame(page,90,0,limitedTouch?300:0);
      await wait(400);
      const moved=await read();
      assert.equal(moved.length,1);
      assert(moved[0].x>initial[0].x+25,JSON.stringify({initial,moved}));
      await startTouchFire(page);
      await page.waitForFunction(()=>runtimeEvents.some(e=>e.event==='audio-health'&&e.state==='running'));
      if(rapidTaps)await frame.evaluate(()=>{
        window.tabCounters=new Set();
        const fill=CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText=function(text,...args){
          if(/^(Miss|Bomb) \d+$/.test(text))tabCounters.add(text);
          return fill.call(this,text,...args);
        };
      });
      await press('Tab'); // Show the effective native input in the gameplay HUD.
      const shotKey=()=>{
        const c=document.querySelector('#canvas'),ctx=c.getContext('2d');
        return Array.from(ctx.getImageData(471*c.width/640,20*c.height/400,1,1).data.slice(0,3)).join(',');
      };
      const shotActive=()=>frame.waitForFunction(()=>{
        const c=document.querySelector('#canvas'),p=c.getContext('2d').getImageData(471*c.width/640,20*c.height/400,1,1).data;
        return p[0]===156&&p[1]===72&&p[2]===218;
      },{timeout:5000});
      await shotActive();
      if(rapidTaps){
        await frame.waitForFunction(()=>tabCounters.has('Bomb 0')&&[...tabCounters].some(text=>text.startsWith('Miss ')));
      }
      const other=await browser.newPage();
      const roundTrip=async()=>{
        await other.bringToFront();
        await frame.waitForFunction(()=>document.hidden,{polling:50,timeout:5000});
        await page.bringToFront();
        await frame.waitForFunction(()=>!document.hidden&&parent.document.hasFocus(),{timeout:5000});
      };
      await roundTrip();
      await shotActive();
      assert.equal(await page.$eval('#touchFire',e=>e.getAttribute('aria-pressed')),'true');
      await touchButton(page,'#touchFire');
      await roundTrip();
      for(let i=0;i<5;++i){await wait(50);assert.equal(await frame.evaluate(shotKey),'255,255,255');}
      await other.close();
      await startTouchFire(page);
      console.log('PASS TH02 foreground resumes native fire only when the toggle is on');
      const pauseMenu=(shown)=>{
        const c=document.querySelector('#canvas'),ctx=c.getContext('2d');
        const row=ctx.getImageData(Math.floor(214*c.width/640),Math.floor(237.5*c.height/400),
          Math.floor(20*c.width/640),1).data;
        const underline=row.every((v,i)=>i%4===3||v===255);
        return underline===shown;
      };
      await touchButton(page,'#touchEscape');
      await frame.waitForFunction(pauseMenu,{timeout:5000},true);
      await touchButton(page,'#touchEscape');
      await frame.waitForFunction(pauseMenu,{timeout:5000},false);
      await wait(300);
      await touchGame(page,-90,0,limitedTouch?300:0);
      await wait(400);
      assert((await read())[0]?.x<moved[0].x-25,'Touch should move the player again after resuming');
      if(rapidTaps){
        await touchButton(page,'#touchBomb');
        await frame.waitForFunction(()=>tabCounters.has('Bomb 1'));
        console.log('PASS TH02 Tab shows Miss and updates Bomb on activation');
      }
      const hasColor=(x,y,w,h,r,g,b,present=true)=>{
        const c=document.querySelector('#canvas'),ctx=c.getContext('2d');
        const p=ctx.getImageData(x*c.width/640,y*c.height/400,w*c.width/640,h*c.height/400).data;
        return p.some((v,i)=>i%4===0&&v===r&&p[i+1]===g&&p[i+2]===b)===present;
      };
      await touchButton(page,'#touchThpracBackspace');
      await frame.waitForFunction(hasColor,{timeout:5000},228,17,13,2,170,170,170);
      await touchCanvas(page,frame,65,32);
      await frame.waitForFunction(hasColor,{timeout:5000},45,24,125,18,102,255,136);
      await wait(100);
      await touchButton(page,'#touchThpracBackspace');
      await touchButton(page,'#touchNativePracticeF12');
      await frame.waitForFunction(hasColor,{timeout:5000},350,47,240,70,76,70,83);
      await wait(100);
      await touchButton(page,'#touchNativePracticeF12');
      await frame.waitForFunction(hasColor,{timeout:5000},350,47,240,70,76,70,83,false);
      await frame.evaluate(()=>{
        const set=Module.eaglerSetAudioLevels;
        Module.eaglerSetAudioLevels=(music,effects)=>{window.lastMix=[music,effects];set(music,effects);};
      });
      await page.locator('#player .game-settings-toggle').click();
      const [music,effects]=await page.$$('.game-settings-popover [role=slider]');
      assert(music&&effects,'Launcher exposes separate music and effect sliders');
      await music.focus();
      await press('Home');
      await frame.waitForFunction(()=>window.lastMix?.[0]===0&&window.lastMix[1]>0);
      await effects.focus();
      await press('Home');
      await frame.waitForFunction(()=>window.lastMix?.every(level=>level===0));
      assert.deepEqual((await events()).filter(e=>e.event==='error'),[]);
      assert.deepEqual(errors,[]);
      console.log('PASS TH02 solo touch menus, drag, fire control, pause and resume; Launcher music/SFX sliders reach the runtime');
    }else{
    if(focusSetting){
      const hasFocusDot=()=>frame.evaluate(()=>{
        const c=document.querySelector('canvas');
        const pixels=c.getContext('2d').getImageData(32*c.width/640,308*c.height/400,384*c.width/640,70*c.height/400).data;
        return pixels.some((v,i)=>i%4===0&&v===255&&pixels[i+1]===217&&pixels[i+2]===220);
      });
      await page.keyboard.down('ShiftLeft');
      await wait(250);
      assert.equal(await hasFocusDot(),false,'Slow Movement Off should suppress the focus dot');
      await page.keyboard.up('ShiftLeft');
      await press('Tab'); // Details is still available during play.
      await frame.waitForFunction(()=>{
        const c=document.querySelector('canvas');
        const pixels=c.getContext('2d').getImageData(448*c.width/640,112*c.height/400,128*c.width/640,30*c.height/400).data;
        return pixels.some((v,i)=>i%4===0&&v===180&&pixels[i+1]===220&&pixels[i+2]===255);
      });
      console.log('PASS Eagler TH02 Slow Movement Off suppresses focus; Tab still shows details');
    }
    await press('ArrowLeft',200);
    await page.waitForFunction(()=>runtimeEvents.some(e=>e.event==='audio-health'&&e.state==='running'));
    const gameFps=(min,max)=>{
      const match=document.querySelector('#pc98-game-fps')?.textContent.match(/^FPS: (\d+)$/);
      return !!match&&Number(match[1])>=min&&Number(match[1])<=max;
    };
    if(logicFps)await frame.waitForFunction(gameFps,{timeout:7000},35,58);
    await press('Escape');
    if(logicFps){
      await frame.waitForFunction(gameFps,{timeout:7000},0,0);
      await press('Escape');
      await frame.waitForFunction(gameFps,{timeout:7000},35,58);
      await press('Escape');
      console.log('PASS TH02 logic FPS stops on pause and resumes with simulation');
    }
    await wait(120);
    await press('KeyQ');
    await frame.waitForFunction(()=>!(/一時停止|Esc: Pause/u.test(document.title)));
    await wait(700);
    await press('ArrowUp');
    await press('Enter');
    await page.waitForFunction(()=>runtimeEvents.some(e=>e.event==='exit'&&e.code===0));
    await page.waitForFunction(()=>![...document.querySelectorAll('iframe')].some(el=>el.src.includes('runtimeEpoch=')));
    }
  }
  assert.deepEqual((await events()).filter(e=>e.event==='error'),[]);
  assert.deepEqual(errors,[]);
  if(!touch&&!dialogueLanguage)console.log(about?'PASS Eagler TH02 renders the disclaimer and credits on About':
    bossGauge?'PASS Eagler TH02 solo Practice shows the full-width cyan bar and clock':
    practiceSeed?'PASS Eagler TH02 fixed-seed practice launch':'PASS Eagler TH02 install, SoEW Native title, Stage 1, audio and return');
} finally {
  await browser.close();
}
