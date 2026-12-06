import {test,beforeAll,afterAll,afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {authoredSourcesPlugin} from './authored-sources.mjs';

const project=fileURLToPath(new URL('../../',import.meta.url));
let env,work,api,React,createRoot,MemoryRouter,root,downloads;
beforeAll(async()=>{
 env=installMountedDom();React=await import('react');({createRoot}=await import('react-dom/client'));({MemoryRouter}=await import('react-router'));
 await mkdir(resolve(project,'.cache'),{recursive:true});work=await mkdtemp(resolve(project,'.cache/shared-install-view-'));
 const outfile=resolve(work,'view.mjs');
 await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`
 export {GameInstallDialog} from './app/components/launcher/GameInstallDialog.tsx';
 export {GameInstallShortcut,GameInstallPage} from './app/components/launcher/GameInstallProgress.tsx';
 export {createGameDownloads} from './app/models/game-downloads.ts';
 export {LocaleProvider} from './app/i18n.tsx';`},outfile,bundle:true,platform:'node',format:'esm',packages:'external',jsx:'automatic',logLevel:'silent',plugins:[authoredSourcesPlugin(project)]});
 api=await import(pathToFileURL(outfile).href);
});
afterEach(async()=>{if(root){await React.act(()=>root.unmount());root=null;}downloads?.dispose();downloads=null;env.document.body.replaceChildren();assert.deepEqual(env.errors,[]);});
afterAll(async()=>{env?.close();if(work)await rm(work,{recursive:true,force:true});});
const el=(...args)=>React.createElement(...args);
const act=fn=>React.act(async()=>{await fn();});
const node=selector=>{const result=env.document.querySelector(selector);assert.ok(result,selector);return result;};
async function mount(element){const host=env.document.createElement('div');env.document.body.append(host);root=createRoot(host);await act(()=>root.render(el(MemoryRouter,null,el(api.LocaleProvider,{locale:'zh-CN'},element))));}
const plan=(ready,downloadable=true)=>({dataReady:ready,required:[{id:'data',title:'游戏数据',ready,downloadable,bytes:100},{id:'/msgothic.ttc',title:'msgothic.ttc',ready,downloadable,shared:ready}],music:{id:'music',title:'音乐',ready,downloadable},languages:[]});
function sessionFor(resources){return {metadata:{getSnapshot:()=>({phase:'ready'}),subscribe:()=>()=>{},initialize:async()=>{}},
 settings:{getSnapshot:()=>({gameId:'th07',language:'ja',context:{musicAvailability:{midiAvailable:false}}}),setMusic(){},setLanguage(){}},
 acquisition:{originalFileNames:()=>['th07.dat'],getOriginalMusicTask:()=>null},
 installation:{plan:async()=>resources,importFiles:async()=>{}},downloads:{getSnapshot:()=>({active:null,pending:[]})},
 getRuntime:()=>null,completeInstallation:()=>false,enqueueInstallation:()=>true,reportInstallationProgress(){},feedback:{toast(){}}};}

for(const [ready,downloadable]of [[true,true],[false,true],[false,false]])test(`shared installer always offers the existing game acquisition link (${ready}/${downloadable})`,async()=>{
 const session=sessionFor(plan(ready,downloadable));await mount(el(api.GameInstallDialog,{session,job:{game:'th07',version:'original'},onClose(){}}));
 const get=[...env.document.querySelectorAll('.install-resource-actions a')].find(a=>a.textContent==='获取游戏');
 assert.ok(get);assert.equal(get.href,'https://www16.big.or.jp/~zun/html/game.html');assert.equal(get.querySelector('svg'),null);
 assert.equal(node('.install-resource-actions').firstElementChild,get);
 assert.ok(node('.game-install-dialog [data-install-action=import]'));
 assert.equal(!!env.document.querySelector('[data-install-action=download]'),downloadable);
});

test('shared installer owns multi-selection and retries an encrypted selection with its password',async()=>{
 const session=sessionFor(plan(false)),calls=[];
 session.installation.importFiles=async(...args)=>{calls.push(args);if(!args[4])throw Object.assign(Error('password needed'),{name:'RetailArchivePasswordError'});};
 await mount(el(api.GameInstallDialog,{session,job:{game:'th07',version:'original'},onClose(){}}));
 const picker=node('.game-install-dialog input[type=file]');assert.equal(picker.multiple,true);
 const files=[new env.window.File(['data'],'th07.dat'),new env.window.File(['music'],'thbgm.dat')];
 Object.defineProperty(picker,'files',{configurable:true,value:files});await act(()=>picker.dispatchEvent(new env.window.Event('change',{bubbles:true})));
 const password=node('input[type=password]');
 await act(()=>{Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype,'value').set.call(password,'secret');password.dispatchEvent(new env.window.Event('input',{bubbles:true}));});
 await act(()=>node('[data-install-action=import]').click());
 assert.equal(calls.length,2);assert.deepEqual(calls[1][2],files);assert.equal(calls[1][4],'secret');
});

for(const target of ['shortcut','page'])test(`download failure offers import through the shared installer (${target})`,async()=>{
 const requested=[],job={game:'th07',version:'original'};
 downloads=api.createGameDownloads({download:async()=>{throw Error('msgothic.ttc: HTTP 503');},onFailure(){}});
 const props={downloads,assetUrl:path=>path,onImport:request=>requested.push(request)};
 await mount(target==='shortcut'?el(api.GameInstallShortcut,props):el(api.GameInstallPage,props,'附加内容'));
 await act(()=>downloads.enqueue(job));
 assert.equal(downloads.getSnapshot().failed.length,1);
 if(target==='shortcut'){
  assert.match(node('.game-install-slow').textContent,/下载异常.*导入/);
  await act(()=>node('.game-install-slow button').click());
 }else{
  const buttons=[...node('[data-download-failed=th07]').querySelectorAll('button')];
  assert.deepEqual(buttons.map(button=>button.textContent),['重试','导入']);
  assert.match(node('[data-download-failed=th07] p').textContent,/HTTP 503/);
  await act(()=>buttons[1].click());
 }
 assert.equal(requested.length,1);assert.equal(requested[0].game,job.game);assert.equal(requested[0].version,job.version);
});
