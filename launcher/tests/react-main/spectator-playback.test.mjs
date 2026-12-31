// Mounted adapters and the shared TH09-derived view. No native world restore claim.
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {installMountedDom} from './mounted-dom-environment.mjs';
const project=resolve(import.meta.dirname,'../..'),require=createRequire(resolve(project,'package.json'));
let env,work,React,createRoot,views;const mounts=[];
before(async()=>{
 env=installMountedDom();React=await import('react');({createRoot}=await import('react-dom/client'));
 work=await mkdtemp(resolve(project,'.cache/spectator-ui-'));const outfile=resolve(work,'views.mjs');
 await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:[
 "export * from './app/components/player/SpectatorPlayback.tsx';",
 "export * from './app/components/player/SpectatorMatchScore.tsx';",
 "export * from './src/launcher/spectator-playback.mts';",
 "export * from './app/i18n.tsx';"].join('\n')},bundle:true,format:'esm',platform:'node',jsx:'automatic',outfile,logLevel:'silent',
 plugins:[{name:'shared-react',setup(ctx){ctx.onResolve({filter:/^[^./]/},args=>({path:args.path,external:true}));}}]});
 views=await import(pathToFileURL(outfile).href);
});
afterEach(async()=>{
 for(const root of mounts.splice(0))await React.act(async()=>root.unmount());
 env.document.body.replaceChildren();
 assert.equal(env.document.querySelectorAll('[data-spectator-timeline-view-style]').length,0,'shared styles retire with the last view');
 assert.deepEqual(env.errors.splice(0),[]);
});
after(async()=>{env?.close();if(work)await rm(work,{recursive:true,force:true});});
const report=(extra={})=>({version:1,run:'session_1',revision:1,min:600,position:600,received:1600,edge:1510,target:1200,
 paused:false,seeking:true,following:false,ended:false,nodes:[{id:1,kind:'stage',frame:600,stage:4,bossSlots:0},{id:2,kind:'boss',frame:1200,stage:4,bossSlots:3}],...extra});
const owner={epoch:3,game:'th06',launched:true,spectator:true};
test('TH09 native controls retain their listeners when moved from room to fullscreen',async()=>{
 const frame=env.document.createElement('iframe');frame.id='gameFrame';env.document.body.append(frame);
 const native=frame.contentDocument,panel=native.createElement('section'),toggle=native.createElement('button'),score=native.createElement('div');
 panel.id='spectatorTimeline';panel.dataset.collapsed='true';toggle.className='spectator-toggle';score.id='spectatorScore';panel.append(toggle,score);native.body.append(panel);
 let toggles=0;toggle.addEventListener('click',()=>{toggles++;panel.dataset.collapsed=String(panel.dataset.collapsed!=='true');});
 const render=async(compact=false)=>{const host=env.document.createElement('div');env.document.body.append(host);const root=createRoot(host);mounts.push(root);
  await React.act(async()=>root.render(React.createElement(views.LocaleProvider,{locale:'en'},React.createElement(views.SpectatorMatchScore,{wins:[2,1],minutes:3,names:['A','B'],compact}))));return {host,root};};
 const room=await render();assert.equal(room.host.querySelector('#spectatorTimeline'),panel);assert.equal(panel.dataset.collapsed,'false');assert.equal(toggles,1);
 assert.ok(score.textContent.includes('<2 : 1>'));
 await React.act(async()=>room.root.unmount());mounts.splice(mounts.indexOf(room.root),1);assert.equal(panel.parentElement,native.body);
 const fullscreen=await render();assert.equal(fullscreen.host.querySelector('#spectatorTimeline'),panel);assert.equal(toggles,1,'the native panel and playback callbacks are reused');
 await React.act(async()=>fullscreen.root.unmount());mounts.splice(mounts.indexOf(fullscreen.root),1);
 const mobile=await render(true);
 assert.equal(mobile.host.querySelector('[data-compact-spectator] #spectatorTimeline'),panel);
 assert.equal(panel.dataset.collapsed,'true');
 assert.ok(score.textContent.includes('<2 : 1>'),'the score is still present while collapsed');
 toggle.click();assert.equal(panel.dataset.collapsed,'false');
 toggle.click();assert.equal(panel.dataset.collapsed,'true');
 await React.act(async()=>mobile.root.unmount());mounts.splice(mounts.indexOf(mobile.root),1);
 assert.equal(panel.dataset.collapsed,'false','fullscreen does not change the previous room state');
 assert.equal(panel.parentElement,native.body);
});
async function fixture(locale='zh-CN'){
 const model=views.createSpectatorPlayback(),calls=[];
 let runtime=owner;
 const container=env.document.createElement('div');env.document.body.append(container);const root=createRoot(container);mounts.push(root);
 const session={baseUrl:'https://example.test/',spectatorPlayback:model,getSnapshot:()=>({runtime}),async controlSpectator(...args){calls.push(args);}};
 const render=(compact=false)=>React.act(async()=>root.render(React.createElement(views.LocaleProvider,{locale},React.createElement(views.SpectatorPlayback,{session,compact}))));
 await render();
 return {model,calls,container,session,render,async update(value,context=owner){runtime=context;await React.act(async()=>model.update(context,value));},async click(selector){await React.act(async()=>container.querySelector(selector).click());}};
}
test('TH02 uses the native tick for elapsed time, lag and seek previews',async()=>{
 const f=await fixture('en');
 await f.update(report({min:0,position:565,edge:1130,received:1130,target:565,seeking:false,
  tickMs:9328*1000/526315,nodes:[]}),{...owner,game:'th02'});
 const panel=f.container.querySelector('.spectator-timeline');
 assert.equal(panel.querySelector('[id$="CurrentTime"]').textContent,'0:10');
 assert.equal(panel.querySelector('[id$="EdgeTime"]').textContent,'0:20');
 assert.ok(panel.textContent.includes('0:10 / 0:20'));
 assert.ok(panel.textContent.includes(views.translate('en','spectator.lag',{seconds:11})));
 const range=panel.querySelector('input');
 range.value='283';range.dispatchEvent(new env.window.Event('input',{bubbles:true}));
 assert.equal(range.getAttribute('aria-valuetext'),'0:05');
});

test('mobile fullscreen keeps the cooperative summary and opens the same playback controls on demand',async()=>{
 const f=await fixture('en');await f.update(report());
 await f.render(true);
 const panel=f.container.querySelector('[data-compact-spectator] .spectator-timeline');
 const details=panel.querySelector('[id$="Details"]');
 assert.equal(details.hidden,true);
 assert.equal(panel.querySelector('[id$="Score"]').textContent,'Stage 4');
 await f.click('[id$="Toggle"]');
 assert.equal(details.hidden,false);
 await f.click('[id$="Pause"]');assert.deepEqual(f.calls.pop(),['pause',undefined,'session_1']);
 await f.click('[id$="Toggle"]');
 await f.render();
 assert.equal(f.container.querySelector('[id$="Details"]').hidden,false,'the room keeps its expanded state');
});
test('TH03 spectator timeline displays the room match score',async()=>{
 const model=views.createSpectatorPlayback(),container=env.document.createElement('div');env.document.body.append(container);
 const root=createRoot(container);mounts.push(root);const session={baseUrl:'https://example.test/',spectatorPlayback:model,getSnapshot:()=>({runtime:owner}),async controlSpectator(){}};
 const render=score=>React.act(async()=>root.render(React.createElement(views.LocaleProvider,{locale:'en'},React.createElement(views.SpectatorPlayback,{session,score}))));
 await render([2,1]);await React.act(async()=>model.update(owner,report()));
 assert.equal(container.querySelector('.spectator-score-value').textContent,'<2 : 1>');
 await render([2,2]);assert.equal(container.querySelector('.spectator-score-value').textContent,'<2 : 2>');
});
test('TH04 spectator duration and lag use the native 56 Hz clock',async()=>{
 const f=await fixture('zh-CN');
 await f.update(report({min:0,position:121,edge:179,received:179,tickMs:1000/56,target:121,nodes:[],paused:true,seeking:false,following:false}),{...owner,game:"th04"});
 const panel=f.container.querySelector('.spectator-timeline');
 assert.equal(panel.querySelector('[id$="MatchDuration"]').textContent,'0:02 / 0:03');
 assert.equal(panel.querySelector('[id$="EdgeTime"]').textContent,'0:03');
 assert.ok(panel.textContent.includes('落后 2 秒'));
 await f.update(report({min:0,position:121,edge:179,received:179,target:121,nodes:[],paused:true,seeking:false}),{...owner,epoch:4});
 assert.equal(f.container.querySelector('[id$="MatchDuration"]').textContent,'0:02 / 0:02');
});
for(const locale of ['zh-CN','en'])test(locale+': cooperative data and commands use the shared TH09 view',async()=>{
 const f=await fixture(locale);assert.equal(f.container.textContent,'');
 await f.update(report({nodes:[...report().nodes,{id:3,kind:'stage',frame:1440,stage:5,bossSlots:0}]}));
 const panel=f.container.querySelector('section.spectator-timeline');assert.ok(panel);
 assert.equal(panel.dataset.collapsed,'false');
 assert.equal(panel.querySelector('[id$="Score"]').textContent,locale==='en'?'Stage 4':'第 4 面');
 assert.equal(panel.querySelector('[data-icon="toggle"]').getAttribute('src'),'https://example.test/assets/room-caret-right.svg');
 assert.equal(panel.querySelector('[id$="Details"]').hidden,false,'seek and live controls are immediately available');
 const marks=panel.querySelector('[id$="RoundMarks"]');
 assert.doesNotMatch(marks.getAttribute('aria-label'),/boss/i);
 const nodes=[...marks.querySelectorAll('button')];assert.equal(nodes.length,2);
 assert.equal(nodes[0].getAttribute('aria-label'),(locale==='en'?'Stage 4':'第 4 面')+' | 0:00');
 assert.equal(nodes[1].getAttribute('aria-label'),(locale==='en'?'Stage 5':'第 5 面')+' | 0:14');
 assert.equal(nodes[1].dataset.nodeKind,'stage');assert.equal(nodes[1].dataset.kind,'match');
 await React.act(async()=>nodes[1].click());assert.deepEqual(f.calls.pop(),['seek',1440,'session_1']);
 await f.click('[id$="Pause"]');assert.deepEqual(f.calls.pop(),['pause',undefined,'session_1']);
 assert.ok(panel.textContent.includes(views.translate(locale,'spectator.seeking')),'commands wait for authoritative native reports');
 await f.update(report({revision:2,paused:true,seeking:false}));await f.click('[id$="Pause"]');assert.equal(f.calls.pop()[0],'play');
 await f.click('[id$="Live"]');assert.equal(f.calls.pop()[0],'live');
 await f.update(null,{...owner,epoch:4,game:'th09'});assert.equal(f.container.textContent,'');
});
test('seeking displays actual progress and keeps pause available before reaching the target',async()=>{
 const f=await fixture('en');await f.update(report());
 const range=f.container.querySelector('input'),panel=f.container.querySelector('.spectator-timeline');
 assert.equal(range.value,'600');assert.equal(range.getAttribute('aria-valuetext'),'0:00');
 assert.equal(panel.querySelector('[id$="Score"]').textContent,'Stage 4');
 await f.update(report({revision:2,position:900}));
 assert.equal(range.value,'900');assert.equal(range.getAttribute('aria-valuetext'),'0:05');
 assert.ok(panel.textContent.includes(views.translate('en','spectator.seeking')));
 await f.click('[id$="Pause"]');assert.deepEqual(f.calls.pop(),['pause',undefined,'session_1']);
 await f.update(report({revision:3,position:900,target:900,paused:true,seeking:false}));
 assert.equal(range.value,'900');assert.ok(panel.textContent.includes('Paused'));
 await f.update(report({revision:4,position:1200,target:1200,paused:false,seeking:false}));
 assert.equal(range.value,'1200');assert.equal(range.getAttribute('aria-valuetext'),'0:10');
 assert.equal(panel.querySelector('[id$="Score"]').textContent,'Stage 4');
});

test('shared touch release expands once and suppresses the compatibility click',async()=>{
 const f=await fixture();await f.update(report());const panel=f.container.querySelector('.spectator-timeline');
 await f.click('[id$="Toggle"]');
 const bar=panel.querySelector('.spectator-bar'),toggle=panel.querySelector('[id$="Toggle"]');
 await React.act(async()=>bar.dispatchEvent(new env.window.PointerEvent('pointerup',{bubbles:true,pointerId:3,pointerType:'touch'})));
 assert.equal(panel.dataset.collapsed,'false');
 await React.act(async()=>toggle.dispatchEvent(new env.window.MouseEvent('click',{bubbles:true,detail:1})));
 assert.equal(panel.dataset.collapsed,'false');
});

test('a paused background seek can be stopped through the shared pause button',async()=>{
 const f=await fixture('en');await f.update(report({position:800,paused:true,seeking:true}));
 assert.equal(f.container.querySelector('[id$="Pause"]').getAttribute('aria-label'),'Pause');
 await f.click('[id$="Pause"]');assert.deepEqual(f.calls.pop(),['pause',undefined,'session_1']);
 await f.update(report({revision:2,position:800,target:800,paused:true,seeking:false}));
 assert.equal(f.container.querySelector('[id$="Pause"]').getAttribute('aria-label'),'Resume');
 assert.equal(f.container.querySelector('input').value,'800');
});
test('encoded route keys remain seek identities without becoming visible stage numbers',async()=>{
 const f=await fixture('en');await f.update(report({position:1300,target:1300,nodes:[
  {id:1,kind:'stage',frame:600,stage:257,bossSlots:0},{id:2,kind:'boss',frame:1200,stage:257,bossSlots:2}]}));
 const panel=f.container.querySelector('.spectator-timeline');assert.equal(panel.querySelector('[id$="Score"]').textContent,'Stage');
 await f.click('[id$="Toggle"]');const stage=panel.querySelector('[data-node-kind="stage"]');
 assert.equal(stage.getAttribute('aria-label'),'Stage | 0:00');assert.ok(!panel.textContent.includes('257'));
 await React.act(async()=>stage.click());assert.deepEqual(f.calls.pop(),['seek',600,'session_1']);
});
test('shared dragging freezes bounds and displayed time, then clamps against the latest native edge',async()=>{
 const f=await fixture();await f.update(report());await f.click('[id$="Toggle"]');const range=f.container.querySelector('input');
 await React.act(async()=>{
  range.dispatchEvent(new env.window.PointerEvent('pointerdown',{bubbles:true,pointerId:1}));
  range.value='1300';range.dispatchEvent(new env.window.Event('input',{bubbles:true}));
 });
 await f.update(report({revision:2,received:1700,edge:1610,target:1250}));
 assert.equal(range.min,'600');assert.equal(range.max,'1510');assert.equal(range.value,'1300');assert.equal(range.getAttribute('aria-valuetext'),'0:11');
 await React.act(async()=>range.dispatchEvent(new env.window.Event('change',{bubbles:true})));
 assert.deepEqual(f.calls.pop(),['seek',1300,'session_1']);assert.equal(range.max,'1610');
 assert.equal(range.value,'600','the command does not change native position optimistically');
});
test('keyboard range change dispatches once, pointer cancel dispatches nothing',async()=>{
 const f=await fixture();await f.update(report());const range=f.container.querySelector('input');
 await React.act(async()=>{
  range.value='1260';range.dispatchEvent(new env.window.Event('input',{bubbles:true}));
  range.dispatchEvent(new env.window.Event('change',{bubbles:true}));
  range.dispatchEvent(new env.window.KeyboardEvent('keyup',{bubbles:true,key:'ArrowRight'}));
 });
 assert.deepEqual(f.calls.splice(0),[['seek',1260,'session_1']]);
 await React.act(async()=>{
  range.dispatchEvent(new env.window.PointerEvent('pointerdown',{bubbles:true,pointerId:1}));
  range.value='1400';range.dispatchEvent(new env.window.Event('input',{bubbles:true}));
  range.dispatchEvent(new env.window.PointerEvent('pointercancel',{bubbles:true,pointerId:1}));
  range.dispatchEvent(new env.window.Event('change',{bubbles:true}));
 });
 assert.deepEqual(f.calls,[]);
});
test('an epoch change cancels an old drag even when its title run string is reused',async()=>{
 const f=await fixture();await f.update(report());const range=f.container.querySelector('input');
 await React.act(async()=>{
  range.dispatchEvent(new env.window.PointerEvent('pointerdown',{bubbles:true,pointerId:1}));
  range.value='1400';range.dispatchEvent(new env.window.Event('input',{bubbles:true}));
 });
 await f.update(report({revision:2}),{...owner,epoch:4});
 await React.act(async()=>range.dispatchEvent(new env.window.Event('change',{bubbles:true})));
 assert.deepEqual(f.calls,[]);
});
test('an obsolete action error cannot leak into the next run',async()=>{
 const f=await fixture();await f.update(report());let rejectAction;
 f.session.controlSpectator=()=>new Promise((_,reject)=>{rejectAction=reject;});
 await f.click('[id$="Pause"]');
 await f.update(report({run:'session_2',revision:1}));
 await React.act(async()=>rejectAction(new Error('obsolete failure')));
 assert.equal(f.container.querySelector('[role="alert"]').hidden,true);
 assert.ok(!f.container.textContent.includes('obsolete failure'));
});
