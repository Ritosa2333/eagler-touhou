import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import puppeteer from 'puppeteer-core';
import {inspectUiAppearance} from './ui-appearance-probe.mjs';
import {readUiLayout,layoutDifferences,inspectInputAlignment,inspectMastheadLayers,inspectPopupLayers,inspectSurfaceMotion,inspectLayoutMotion,captureSurfaceMotion,surfaceMotionFailures} from './ui-layout-probe.mjs';

// The full audit needs a development server with VITE_ACCOUNTS_ENABLED=true.
const origin=process.argv.slice(2).find(argument=>!argument.startsWith('--'))||'http://127.0.0.1:8151/';
const motionOnly=process.argv.includes('--motion-only');
const output=resolve(process.env.UI_AUDIT_OUTPUT||'.cache/ui-system');
const executablePath=process.env.CHROME_PATH||[
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find(existsSync);
assert.ok(executablePath,'Set CHROME_PATH to an installed Chromium browser');
await mkdir(output,{recursive:true});
const browser=await puppeteer.launch({headless:true,executablePath});
const frames=[],motionTraces=[],failures=[];
const matrix=[{name:'landscape',width:1280,height:800},{name:'portrait',width:390,height:844}];
const fixtures=name=>new URL('/@fs/'+resolve('tests/visual/'+name).replaceAll('\\','/'),origin).href;
let page,theme,view;
async function click(selector){await page.waitForSelector(selector,{visible:true});await page.click(selector);}
async function button(name,scope='button'){
  const handles=await page.$$(scope);
  for(const handle of handles){
    const matches=await handle.evaluate((e,name)=>!e.closest('[hidden]')&&e.getBoundingClientRect().height>0&&(e.getAttribute('aria-label')===name||e.textContent.trim()===name),name);
    if(matches){await handle.click();return;}
    await handle.dispose();
  }
  throw Error('Visible control missing: '+name);
}
async function go(path){
  await page.goto(path.startsWith('http')?path:new URL(path,origin).href,{waitUntil:'networkidle2'});
  await page.evaluate(()=>document.fonts.ready);
}
async function fixture(name){
  await go(fixtures(name));
  await page.waitForSelector('#root > :not(style)');
  if(await page.evaluate(()=>document.documentElement.dataset.bookTheme)!==theme)await button(theme==='light'?'亮色':'深色');
  await page.waitForFunction(theme=>document.documentElement.dataset.bookTheme===theme,{},theme);
}
async function shot(module){
  const appearance=await page.evaluate(inspectUiAppearance);
  const inputAlignment=await page.evaluate(inspectInputAlignment);
  const mastheadLayers=await page.evaluate(inspectMastheadLayers);
  const popupLayers=await page.evaluate(inspectPopupLayers);
  const surfaceMotion=await page.evaluate(inspectSurfaceMotion);
  const layoutMotion=await page.evaluate(inspectLayoutMotion);
  const file=`${module}-${theme}-${view.name}.png`;
  assert.equal(appearance.theme,theme,'actual theme for '+file);
  const location=page.url();
  frames.push({file,module,theme,orientation:view.name,width:view.width,height:view.height,url:location,appearance,inputAlignment,mastheadLayers,popupLayers,surfaceMotion,layoutMotion});
  if(appearance.errors.length)failures.push({file,errors:appearance.errors});
  if(inputAlignment.errors.length)failures.push({file,errors:inputAlignment.errors});
  if(mastheadLayers.errors.length)failures.push({file,errors:mastheadLayers.errors});
  if(popupLayers.errors.length)failures.push({file,errors:popupLayers.errors});
  if(surfaceMotion.errors.length)failures.push({file,errors:surfaceMotion.errors});
  if(layoutMotion.errors.length)failures.push({file,errors:layoutMotion.errors});
  const frameControl=await page.$('#specimenFraming');
  // Fixture chrome must be hidden even while a native or Base UI modal owns focus.
  if(frameControl)await frameControl.evaluate(node=>node.click());
  await page.screenshot({path:resolve(output,file),fullPage:false});
  if(frameControl)await frameControl.evaluate(node=>node.click());
}
async function closeNotice(){await page.evaluate(()=>document.querySelector('#siteNotice:not([hidden]) #siteNoticeClose')?.click());}
async function closeTouch(){await click('#touchLayoutExit');if(await page.$('dialog[open] #decisionConfirm'))await click('#decisionConfirm');await page.waitForSelector('#touchLayoutEditor',{hidden:true});}
async function assertNavigationTypeface() {
  const navigation = view.width <= 780 ? '.launcher-bottom-navigation' : '.book-main-nav';
  const selected = `${navigation} [aria-current="page"]`;
  await page.waitForSelector(selected, {visible:true});
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.$eval(selected,element=>getComputedStyle(element).fontWeight),view.width<=780?'600':'650');
  assert.equal(await page.$eval(`${navigation} a:not([aria-current="page"])`,element=>getComputedStyle(element).fontWeight),'500');
  const client=await page.createCDPSession();
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const {root}=await client.send('DOM.getDocument');
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:root.nodeId,selector:selected});
    const {fonts}=await client.send('CSS.getPlatformFontsForNode',{nodeId});
    assert.ok(fonts.some(font=>font.isCustomFont&&font.familyName.includes('Noto Sans SC')),'Navigation uses the bundled face');
  } finally {await client.detach();}
}
async function stableLayout(before,label){
  assert.deepEqual(layoutDifferences(before,await page.evaluate(readUiLayout)),[],label);
}
async function inputPanelOrigin(){
  return page.$eval('.input-device-panel',element=>{const {x,y}=element.getBoundingClientRect();return{x,y};});
}
async function stableInputPanel(before){
  const after=await inputPanelOrigin();
  for(const axis of ['x','y'])assert.ok(Math.abs(after[axis]-before[axis])<=.5,'input panel moved on '+axis);
}
async function assertBookToolbar(){
  await page.waitForSelector('.book-sort', {visible:true});
  const result=await page.$eval('.book-tools',toolbar=>{
    const narrow=innerWidth<=780;
    const visible=[...toolbar.children].filter(element=>!element.matches('input[aria-hidden=true][tabindex="-1"]')&&element.getClientRects().length);
    return {narrow, height:narrow||matchMedia('(pointer: coarse)').matches?44:36,
      fits:toolbar.scrollWidth<=toolbar.clientWidth+1,
      controls:visible.map(element=>{
        const {height,y}=element.getBoundingClientRect(),css=getComputedStyle(element);
        return {height,y,background:css.backgroundColor,border:css.borderColor,radius:css.borderRadius,font:css.font};
      })};
  });
  assert.equal(result.fits,true,'book toolbar stays in one row');
  assert.equal(result.controls.length,2,'the toolbar only contains the view and sort controls');
  assert.equal(result.controls[0].height,result.height);
  assert.deepEqual(result.controls, Array(2).fill(result.controls[0]), 'book toolbar uses shared alignment and styling');
}
async function application(){
  await go('/');await page.waitForSelector('#mastheadMenuToggle:not(:disabled)');await page.waitForSelector('#eaglerPreload',{hidden:true});await closeNotice();
  await assertBookToolbar();
  await assertNavigationTypeface();
  await click('[data-book-view=covers]');await shot('home');
  for(const label of ['编号倒序','按作品名称','按作品编号']){
    const before=await page.evaluate(readUiLayout);
    await click('.book-sort');await page.waitForSelector('.ui-select-content[data-open] [role=option]',{visible:true});await stableLayout(before,'sort open');
    await button(label,'.ui-select-content[data-open] [role=option]');await stableLayout(before,'sort selection');
  }
  await click('[data-book-view=list]');await shot('home-list');await click('[data-book-view=covers]');
  await page.type(view.width <= 780 ? '.masthead-library-search input' : '.book-sidebar input[type=search]','no-matching-visual-specimen');await shot('home-empty');
  // Reload clears the unsaved search.
  await go('/');await page.waitForSelector('#eaglerPreload',{hidden:true});await closeNotice();
  await click('#mastheadMenuToggle');await page.waitForSelector('#mastheadMenuPanel[data-open]',{visible:true});
  if(view.width<=780)await page.waitForSelector('#mastheadMenuPanel:focus-within');
  await shot('more-menu');await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement?.id==='mastheadMenuToggle');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'mastheadMenuToggle');
  await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
  const compact=view.width<=780,detail=compact?'.tools.is-open':'.book-game-detail';
  await click('#bookGameGrid .book-game-link[href*="game=th10"]');await page.waitForSelector(detail,{visible:true});await shot('options-scrolled');
  await click(compact?'#libraryBack':'.book-sidebar [data-book-category="all"]');await page.waitForSelector(detail,{hidden:true});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await click('#bookGameGrid .book-game-link[href*="game=th06"]');await page.waitForSelector(detail,{visible:true});await shot('game-detail');
  await click('#gameSettingsOpen');await page.waitForSelector('.game-settings-page',{visible:true});await shot('options');
  for(const [name,module]of [['键盘改键','keyboard'],['手柄改键','gamepad']]){
    await page.$eval('.input-settings-entries',element=>element.scrollIntoView({block:'nearest',behavior:'instant'}));
    const before=await page.evaluate(readUiLayout);
    await button(name);await page.waitForSelector('.input-settings-dialog',{visible:true});await stableLayout(before,'input dialog open');await shot(module);
    if(module==='keyboard'){
      const opened=await page.evaluate(readUiLayout),panel=await inputPanelOrigin();
      await click('#keyboardLayoutSelect-trigger');await shot('keyboard-layout-menu');await button('WASD','.ui-select-content[data-open] [role=option]');
      assert.equal(await page.$eval('#keyboardLayoutSelect',e=>e.value),'wasd');
      await click('#keyboardLayoutSelect-trigger');await button('上下左右','.ui-select-content[data-open] [role=option]');
      await button('手柄改键','.input-device-tabs [role=tab]');await stableLayout(opened,'input device switch');await stableInputPanel(panel);await shot('input-device-switch');
      await button('键盘改键','.input-device-tabs [role=tab]');await stableLayout(opened,'input device return');await stableInputPanel(panel);
    }
    await page.keyboard.press('Escape');await page.waitForSelector('.input-settings-dialog',{hidden:true});await stableLayout(before,'input dialog close');
  }
  // Rotate while the dialog holds the scroll lock, then compare the underlying sheet
  // before/after close. Separate fixed-size screenshots missed this boundary.
  const originalView=view,originalViewport=page.viewport();
  await button('键盘改键');await page.waitForSelector('.input-settings-dialog',{visible:true});
  try {
    view={name:originalView.name+'-rotated',width:originalViewport.height,height:originalViewport.width};
    await page.setViewport({...originalViewport,width:view.width,height:view.height});
    const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const sheet=()=>page.$eval('.game-settings-page:not([hidden])',element=>{const r=element.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
    await settle();const beforeClose=await sheet();
    await page.keyboard.press('Escape');await page.waitForSelector('.input-settings-dialog',{hidden:true});
    await settle();const afterClose=await sheet();
    for(const property of ['x','y','width','height'])assert.ok(Math.abs(afterClose[property]-beforeClose[property])<=.5,'rotated input close shifted options '+property);
    await shot('keyboard-rotation-close');
  } finally {view=originalView;await page.setViewport(originalViewport);}
  await page.$eval('#advancedOptions .options-group-head', element => element.scrollIntoView({block:'nearest',behavior:'instant'}));
  await shot('advanced');
  await click('#touchLayoutEdit');await page.waitForSelector('#touchLayoutEditor',{visible:true});await shot('touch');
  await click('#touchMovementMode-trigger');await page.waitForSelector('.ui-select-content[data-open]',{visible:true});
  assert.equal(await page.$eval('.ui-select-content[data-open]',e=>e.dataset.uiSurface),'application');await shot('touch-menu');await page.keyboard.press('Escape');
  const fire=await page.$('#touchFire'),box=await fire.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+24,box.y+box.height/2+16,{steps:4});await page.mouse.up();
  assert.equal(await page.$eval('#touchLayoutSave',e=>e.disabled),false);await shot('touch-drag');await closeTouch();
}
async function profile(){
  // The current profile route requires a member. Keep the session and save data local.
  const date='2026-01-01T00:00:00Z',user={username:'reimu',name:'博丽灵梦'};
  const statistics={game:'th06',parserVersion:1,format:'native-th06',complete:true,loadouts:[],warnings:[],
    playtimeSeconds:7200,applicationTimeSeconds:7200,playCount:3,clearCount:1,
    progress:[{character:0,shot:0,difficulty:'normal',cleared:true,oneCreditClear:true,clearCount:1,playCount:3,bestScore:12000000,playtimeSeconds:7200}]};
  const responses={
    '/api/ready':{ready:true},'/api/auth/get-session':{user},
    '/api/v1/profiles/reimu':{username:user.username,nickname:user.name,joinedAt:date,
      details:{bio:'博丽神社',links:[],display:{gameDataDefault:'all',order:[],visible:{friends:true,career:true,records:true,content:true}}}},
    '/api/v1/profiles/reimu/statistics':{career:true,records:true,playtimeSeconds:7200,games:[{product:'th06',uploadedAt:date,statistics}]},
    '/api/v1/profiles/reimu/social':{visible:true,following:null,friends:[],followingUsers:[],followers:[],followingCount:0,followerCount:0,friendCount:0},
    '/api/v1/me/cloud-saves':{products:[],saves:[],limits:{fileBytes:1024,totalBytes:1024,files:1}},
  };
  const intercept=request=>{
    const url=new URL(request.url());
    if(url.origin!==new URL(origin).origin||!url.pathname.startsWith('/api/'))return request.continue();
    const data=responses[url.pathname];
    return request.respond({status:data?200:404,contentType:'application/json',body:JSON.stringify(data??{})});
  };
  await page.setRequestInterception(true);page.on('request',intercept);
  try{
    await go('/profile.html');await page.waitForSelector('#profile-career .clear-work-label',{visible:true});await shot('profile-overview');
    await page.$eval('#profile-career',element=>element.scrollIntoView());await shot('profile-career');
    await click('#profile-career button.clear-work-label');await page.waitForSelector('.clear-matrix[data-loadouts=true]',{visible:true});await shot('career-viewer');
    await click('.profile-game-return');await page.$eval('#profile-records',element=>element.scrollIntoView());await shot('profile-records');
    await click('.profile-social-counts a');await click('.profile-social-tabs a[href*="social=friends"]');
    await page.waitForSelector('.profile-social-page[aria-busy=false]',{visible:true});await shot('profile-friends');
    for(const [panel,module]of [['edit','edit'],['game-settings','game-settings'],['security','security']]){
      await go('/u/reimu#settings');await click('.account-settings-nav a[href$="#'+panel+'"]');
      await page.waitForSelector('.account-settings[data-detail=true] .account-settings-content',{visible:true});
      for(const [key,suffix]of [['Home',''],['End','-bottom']]){
        await page.keyboard.down('Control');await page.keyboard.press(key);await page.keyboard.up('Control');
        await shot('profile-'+module+suffix);
      }
    }
    responses['/api/auth/get-session']={user:null};
    await go('/login.html');await page.waitForSelector('.account-switch',{visible:true});await shot('account-login');
    await click('.account-switch');await page.waitForSelector('#account-password-confirmation',{visible:true});await shot('account-register');
  }finally{
    await page.setRequestInterception(false);page.off('request',intercept);
  }
}
async function directory(){
  await fixture('directory.html');await page.waitForSelector('#roomList .lobby-room-row');
  await shot('directory-list');
  await button('筛选房间');await page.waitForSelector('.book-room-filter-popup[data-open] [role=menuitemcheckbox]',{visible:true});await shot('directory-filters');
  await page.keyboard.press('Escape');await page.waitForSelector('.book-room-filter-popup',{hidden:true});
  for(const[label,module]of [['创建房间','create'],['输入房间号','join']]){await button(label);await page.waitForSelector('#roomDialog[open]');await shot('directory-'+module);await click('#closeDialog');}
  await button('切换空列表');await page.waitForSelector('#roomList .lobby-room-row',{hidden:true});await shot('directory-empty');
}
async function room(){
  await fixture('room-frame.html');await page.waitForSelector('#mpRoomView');await shot('room-main');
  for(const [label,module]of [['房间 / 难度设置','game'],['聊天','chat']]){await button(label,'[role=tab]');await shot('room-'+module);}
  for(const [trigger,panel] of [['.mp-seat-edit:not([hidden])','personal'],['.room-spectator-preview-trigger','spectators']]){
    await click(trigger);await page.waitForSelector('#mpRoomPanel[open][data-panel='+panel+']',{visible:true});await shot('room-'+panel);
    await button('完成');await page.waitForSelector('#mpRoomPanel',{hidden:true});
  }
  await button('设置');await page.waitForSelector('#mpSettingsRoomDrawer',{visible:true});await shot('room-options');
}
async function replay(){
  await fixture('replay.html');await button('打开录像');await page.waitForSelector('.replay-workspace-files');await shot('replay-idle');
  const items='.replay-file-menu[data-open] [role=menuitem]';
  const menu=async()=>{await button('管理 th6_01.rpy');await page.waitForSelector(items,{visible:true});};
  await click('[data-replay-watch="replay/th6_01.rpy"]');await click('[data-replay-file="replay/th6_01.rpy"] [data-replay-stage="2"]');await shot('replay-playback');
  await menu();await shot('replay-menu');await button('移动',items);
  await page.waitForSelector('.replay-workspace-move',{visible:true});await shot('replay-move');await button('取消','.replay-workspace-move button');
  await page.waitForSelector('.replay-workspace-move',{hidden:true});
  await menu();await button('删除',items);await page.waitForSelector('dialog[open] #decisionCancel');await shot('replay-confirm');await click('#decisionCancel');
  await page.waitForSelector('dialog[open] #decisionCancel',{hidden:true});
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'管理 th6_01.rpy');
  await fixture('replay.html?game=th09mp');await button('打开录像');await click('[data-replay-file="replay/th9_01.rpy"]');await shot('replay-rounds');
}
async function input(){
  await fixture('input.html');await click('.input-settings-heading');await button('手柄改键');await page.waitForSelector('.input-settings-dialog');await shot('gamepad-device');
  await click('#inputGamepadDevice-trigger');await shot('gamepad-device-menu');await page.keyboard.press('Escape');
  const slider=await page.$('.input-axis-threshold input[type=range]');await slider.press('Home');await slider.press('ArrowRight');await shot('gamepad-threshold');
  const opened=await page.evaluate(readUiLayout);
  await click('.input-context-toolbar .ui-select-trigger');await shot('input-context-menu');await button('本地双人','.ui-select-content[data-open] [role=option]');await stableLayout(opened,'input context switch');await shot('local-input');
  await click('#localInputLayout-trigger');await shot('local-layout-menu');await page.keyboard.press('Escape');await button('玩家 2','[role=tab]');await shot('local-player2');
}
async function windows(){
  await fixture('windows.html');
  for(const[label,module]of [['旁观控制','spectator-controls'],['资源导入','resource-import'],['下载任务','transfer-progress'],['下载失败','transfer-error'],['错误详情','startup-error'],['标题联机','title-network'],['联机状态','netplay-connection'],['网络诊断','network-results'],['标定报告','calibration-report']]){
    await button(label,'.window-specimen-nav button');
    if(module==='resource-import')await page.waitForSelector('.game-install-dialog [data-install-action="import"]',{visible:true});
    await shot(module);
    if(module==='resource-import'){await page.keyboard.press('Escape');await page.waitForSelector('.game-install-dialog',{hidden:true});}
    if(module==='calibration-report')await button('关闭','dialog[open] button');
  }
  await button('触控帮助','.window-specimen-nav button');await shot('touch-help');await click('#help-controls .options-group-head');await shot('touch-help-focus');
  await click('#touchHelpClose');await page.waitForSelector('#touchHelp',{hidden:true});
  await button('格斗操作','.window-specimen-nav button');await page.waitForSelector('#touchHelp',{visible:true});await shot('fighting-help');
}
async function verifyMotion(name,end,action,{selector,waitForInput=true,expectMotion=true}={}) {
  const pending=page.evaluate(captureSurfaceMotion,{selector,waitForInput,publishReady:true,duration:expectMotion?1000:600});
  void pending.catch(()=>{});
  await page.waitForFunction(()=>document.documentElement.dataset.motionCaptureReady==='true',{timeout:4000});
  await action();
  const trace=await pending,inspection=await page.evaluate(inspectSurfaceMotion);
  const errors=[...surfaceMotionFailures(trace,{end,expectMotion}),...inspection.errors];
  const assets=await page.$$eval('script[src],link[rel="stylesheet"]',nodes=>nodes.map(node=>node.src||node.href));
  motionTraces.push({name,theme,view:view.name,url:page.url(),assets,trace,errors});
  assert.deepEqual(trace.viewport,{width:view.width,height:view.height},'actual motion viewport');
  assert.equal(trace.theme,theme,'actual motion theme');
  assert.deepEqual(errors,[],name);
}
async function motionAcceptance(mode){
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:mode==='system-reduced'?'reduce':'no-preference'}]);
  await page.evaluateOnNewDocument(({theme,mode})=>{
    localStorage.setItem('eagler.book.theme',JSON.stringify(theme));
    localStorage.setItem('eagler-touhou-less-motion-v1',mode==='site-reduced'?'1':'0');
    localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');
  },{theme,mode});
  await go('/');await page.waitForSelector('#mastheadMenuToggle:not(:disabled)');await page.waitForSelector('#eaglerPreload',{hidden:true});await closeNotice();
  const compact = view.width <= 780;
  const detail = compact ? '.tools' : '.book-game-detail';
  const back = compact ? '#libraryBack' : '.book-sidebar [data-book-category="all"]';
  const returned = compact ? 'closed' : 'open';
  const openOptions = {selector:detail,expectMotion:mode==='normal'};
  const closeOptions = {...openOptions,selector:compact ? detail : '.book-content-main'};
  const openGame = () => click('#bookGameGrid .book-game-link');
  const waitForDetail = open => page.waitForSelector(detail,{visible:open,hidden:!open});
  await verifyMotion(mode+'-open','open',openGame,openOptions);
  await verifyMotion(mode+'-close',returned,()=>click(back),closeOptions);
  await waitForDetail(false);
  if(mode==='normal'){
    await openGame();await waitForDetail(true);
    await verifyMotion('normal-back-forward','open',async()=>{
      // These are same-document transitions. Synchronize with the actual surface,
      // without counting DevTools navigation round trips against the frame budget.
      await page.evaluate(()=>history.back());await waitForDetail(false);
      await page.evaluate(()=>history.forward());await waitForDetail(true);
    },{...openOptions,waitForInput:false});
    if (compact) await page.waitForFunction(()=>document.activeElement?.id==='libraryBack');
    else await page.focus(back);
    await verifyMotion(compact ? 'normal-escape' : 'normal-keyboard-back',returned,
      ()=>page.keyboard.press(compact ? 'Escape' : 'Enter'),closeOptions);
    await waitForDetail(false);
  }
}
try{
 for(theme of ['light','dark'])for(view of [...matrix,{name:'short-landscape',width:844,height:390}])for(const mode of ['normal','site-reduced','system-reduced']){
  const context=await browser.createBrowserContext();page=await context.newPage();await page.setViewport(view);
  try{await motionAcceptance(mode);}catch(error){failures.push({theme,view:view.name,mode,url:page.url(),error:error.stack});}
  await context.close();
 }
 if(!motionOnly){
 for(theme of ['light','dark'])for(view of matrix){
  const context=await browser.createBrowserContext();page=await context.newPage();await page.setViewport(view);
  await page.evaluateOnNewDocument(theme=>{localStorage.setItem('eagler.book.theme',JSON.stringify(theme));localStorage.setItem('eagler-touhou-less-motion-v1','1');localStorage.setItem('eagler-touhou-first-use-notice-seen-v1','1');},theme);
  page.on('pageerror',error=>failures.push({theme,view:view.name,error:error.message}));
  try{
    await application();await profile();
    for(const route of ['about','faq','ui-review']){
      await go('/'+route+'.html');await page.waitForSelector(route==='ui-review'?'#catalog-main h1':'#nd-page h1',{visible:true});await shot(route);
    }
    await directory();await room();await replay();await input();await windows();
  }
  catch(error){failures.push({theme,view:view.name,url:page.url(),error:error.stack});}
  await context.close();
 }
 // Short-height layout gets its own independent pass.
 view={name:'short-landscape',width:844,height:390};
 for(theme of ['light','dark']){
  page=await browser.newPage();await page.setViewport(view);await fixture('replay.html?game=th09mp');await button('打开录像');await click('[data-replay-file="replay/th9_01.rpy"]');await shot('replay-rounds');await input();await page.close();
 }
 }
}finally{
 await writeFile(resolve(output,'frames.json'),JSON.stringify(frames,null,2));await writeFile(resolve(output,'motion.json'),JSON.stringify(motionTraces,null,2));await writeFile(resolve(output,'failures.json'),JSON.stringify(failures,null,2));await browser.close();
}
assert.deepEqual(failures,[],'UI audit failed. See frames.json and failures.json in '+output);
console.log(`PASS | ${frames.length} screenshots | ${motionTraces.length} motion traces | light/dark | landscape/portrait/short landscape`);
