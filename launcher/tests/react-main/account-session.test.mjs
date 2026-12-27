/** Mounted account consumers share identity and reject responses from retired sessions. */
import {test, beforeAll, afterAll, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {authoredSourcesPlugin} from './authored-sources.mjs';

const project=fileURLToPath(new URL('../../',import.meta.url));
let env,work,React,createRoot,owners,root,originalLocation,originalLocalStorage,originalCrypto,originalFetch;

beforeAll(async()=>{
  env=installMountedDom();React=await import('react');({createRoot}=await import('react-dom/client'));
  originalLocation=Object.getOwnPropertyDescriptor(globalThis,'location');
  originalLocalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  originalCrypto=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  originalFetch=globalThis.fetch;
  globalThis.fetch=async(input,options)=>{
    const url=new URL(input,env.window.location.origin);
    if(url.pathname==='/api/ready')return Response.json({ready:true});
    const request=globalThis.__accountRequest;
    if(!request)throw Error('account request fixture is missing');
    const body=options?.body?JSON.parse(options.body):undefined;
    const result=await request(url.pathname.slice('/api/'.length)+url.search,body,options);
    return result instanceof Response ? result : Response.json(result);
  };
  Object.defineProperty(globalThis,'location',{configurable:true,value:{origin:env.window.location.origin,href:env.window.location.href,pathname:'/',search:'',replace(){}}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:env.window.localStorage});
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{randomUUID:()=>`session-${Math.random()}`}});
  work=await mkdtemp(resolve(project,'.cache/account-session-mounted-'));
  await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`
    export {useAccountSession,notifyAccountChange} from './app/services/account-session.ts';
    export {UnsavedChangesContext} from './app/navigation/unsaved-changes.tsx';
    export {AccountMenu} from './app/components/launcher/AccountMenu.tsx';
    export {AccountPage} from './app/components/launcher/AccountPage.tsx';
    export {AccountSignOut} from './app/components/launcher/AccountMenu.tsx';
    export {LocaleProvider,translate} from './app/i18n.tsx';
    export {MemoryRouter} from 'react-router';
    export {Tooltip} from 'radix-ui';
  `},bundle:true,platform:'node',format:'esm',jsx:'automatic',packages:'external',loader:{'.webp':'dataurl'},
    define:{'import.meta.env':JSON.stringify({VITE_ACCOUNTS_ENABLED:'true'})},
    outfile:resolve(work,'owners.mjs'),plugins:[authoredSourcesPlugin(project)],logLevel:'silent'});
  owners=await import(pathToFileURL(resolve(work,'owners.mjs')).href);
});

afterEach(async()=>{
  delete globalThis.__accountRequest;
  if(root)await React.act(async()=>root.unmount());
  root=null;env.document.body.replaceChildren();env.window.localStorage.clear();
  assert.deepEqual(env.errors.splice(0),[]);
});

afterAll(async()=>{
  globalThis.fetch=originalFetch;
  env?.close();
  if(originalLocation)Object.defineProperty(globalThis,'location',originalLocation);else delete globalThis.location;
  if(originalLocalStorage)Object.defineProperty(globalThis,'localStorage',originalLocalStorage);else delete globalThis.localStorage;
  if(originalCrypto)Object.defineProperty(globalThis,'crypto',originalCrypto);else delete globalThis.crypto;
  if(work)await rm(work,{recursive:true,force:true});
});

function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}
function SessionProbe({name}){
  const {state}=owners.useAccountSession();
  const value=state.status==='member'?`${state.user.username}:${state.user.name}`:state.status;
  return React.createElement('output',{'data-session-probe':name},value);
}
async function mount(confirmDiscard){
  const container=env.document.createElement('div');env.document.body.append(container);root=createRoot(container);
  await React.act(async()=>root.render(React.createElement(owners.MemoryRouter,{initialEntries:['/']},
    React.createElement(owners.LocaleProvider,{locale:'en'},React.createElement(owners.Tooltip.Provider,null,React.createElement(owners.UnsavedChangesContext.Provider,{value:confirmDiscard?{confirmDiscard}:null},
      React.createElement(SessionProbe,{name:'masthead'}),React.createElement(SessionProbe,{name:'page'}),
      React.createElement(owners.AccountMenu,{interactive:true,assetUrl:path=>new URL(path,env.window.location.origin).pathname})))))));
  return container;
}
async function waitFor(predicate,message){
  await React.act(async()=>{for(let attempt=0;attempt<80&&!predicate();attempt++)await new Promise(resolve=>setTimeout(resolve,2));});
  assert.ok(predicate(),message);
}
function probe(name){return env.document.querySelector(`[data-session-probe="${name}"]`)?.textContent;}

for(const basename of ['', '/play']) test(`home sign-out under ${basename || '/'} can retry a failed request without the desktop menu`,async()=>{
  let attempts=0;const navigations=[],replace=globalThis.location.replace;
  globalThis.location.replace=url=>navigations.push(url);
  globalThis.__accountRequest=async path=>{
    if(path==='auth/get-session')return attempts===2?null:{user:{username:'alice',name:'Alice'}};
    if(path==='auth/sign-out'){if(++attempts===1)throw Error('offline');return {};}
    throw Error(path);
  };
  const container=env.document.createElement('div');env.document.body.append(container);root=createRoot(container);
  try{
    await React.act(async()=>root.render(React.createElement(owners.MemoryRouter,{basename,initialEntries:[basename+'/']},React.createElement(owners.LocaleProvider,{locale:'en'},React.createElement(owners.AccountSignOut)))));
    const button=container.querySelector('button');assert.match(button.textContent,/sign out/i);
    await React.act(async()=>button.click());assert.equal(attempts,1);assert.equal(button.disabled,false);assert.ok(container.querySelector('[role=alert]'));assert.deepEqual(navigations,[]);
    await React.act(async()=>button.click());assert.equal(attempts,2);assert.equal(navigations.length,1);assert.equal(new URL(navigations[0],env.window.location.href).pathname,basename+'/en.html');
  }finally{globalThis.location.replace=replace;}
});

test('same-page and cross-tab identity changes are shared, and late account data cannot restore a retired user',async()=>{
  const sessions=[],profiles=[];
  globalThis.__accountRequest=(path)=>{
    if(path==='auth/get-session'){const task=deferred();sessions.push(task);return task.promise;}
    const match=path.match(/^v1\/profiles\/([^/?]+)\?media=urls$/);
    if(match){const task=deferred();profiles.push({username:decodeURIComponent(match[1]),task});return task.promise;}
    throw Error(`Unexpected account request: ${path}`);
  };
  const page=await mount();
  await waitFor(()=>sessions.length===1,'all account consumers share the initial session request');
  assert.equal(sessions.length,1);
  await React.act(async()=>sessions[0].resolve({user:{username:'alice',name:'Alice'}}));
  await waitFor(()=>profiles.some(item=>item.username==='alice'),'the account menu loads Alice profile details');
  const alice=profiles.find(item=>item.username==='alice');

  await React.act(async()=>owners.notifyAccountChange());
  await waitFor(()=>sessions.length===2,'same-page account changes request one shared session refresh');
  assert.equal(sessions.length,2);
  assert.equal(probe('masthead'),'loading','the old identity is hidden while the new session is checked');
  await React.act(async()=>owners.notifyAccountChange());
  await waitFor(()=>sessions.length===3,'a newer session change replaces the older pending request');
  await React.act(async()=>sessions[2].resolve({user:{username:'bob',name:'Bob'}}));
  await waitFor(()=>profiles.some(item=>item.username==='bob'),'the account menu loads Bob profile details');
  const bob=profiles.find(item=>item.username==='bob');
  await React.act(async()=>bob.task.resolve({nickname:'Bobby',details:{avatar:''}}));
  await React.act(async()=>alice.task.resolve({nickname:'Alice stale',details:{avatar:''}}));
  await React.act(async()=>sessions[1].resolve({user:{username:'alice',name:'Alice late'}}));
  assert.equal(probe('masthead'),'bob:Bob');
  assert.equal(probe('page'),'bob:Bob');
  const account=page.querySelector('.masthead-account-entry');
  assert.match(account?.getAttribute('aria-label')??'',/Bobby/);
  assert.doesNotMatch(account?.getAttribute('aria-label')??'',/Alice/);
  assert.equal(account.textContent,'Bobby');

  const oldUrl=env.window.location.href;
  await React.act(async()=>env.window.dispatchEvent(new env.window.StorageEvent('storage',{key:'account-session-changed',newValue:'other-tab'})));
  await waitFor(()=>sessions.length===4,'a cross-tab change refreshes the shared session');
  assert.equal(env.window.location.href,oldUrl,'the page stays mounted while session state changes');
  await React.act(async()=>sessions[3].resolve({user:null}));
  await waitFor(()=>probe('masthead')==='guest','sign-out removes the current member identity');
  assert.equal(probe('page'),'guest');
  assert.equal(page.querySelector('button.masthead-account-entry'),null);
  assert.ok(page.querySelector('.account-login-link'));
  assert.doesNotMatch(page.textContent,/Bobby|Alice stale/);
});

test('an unavailable session keeps the account icon and can be retried',async()=>{
  let attempts=0;
  globalThis.__accountRequest=async path=>{
    assert.equal(path,'auth/get-session');
    if(++attempts===1)throw Error('account service unavailable');
    return {user:null};
  };
  const page=await mount();
  await waitFor(()=>probe('masthead')==='error','initial connection failure is visible');
  const retryLabel=[owners.translate('en','nav.account'),owners.translate('en','action.retry')].join(' | ');
  const retry=page.querySelector(`button[aria-label="${retryLabel}"]`);
  assert.equal(retry?.dataset.variant,'ghost');
  const icon=retry.querySelector('svg.book-navigation-icon').innerHTML;
  await React.act(async()=>retry.click());
  await waitFor(()=>probe('masthead')==='guest','retry recovers the guest session');
  assert.equal(page.querySelector('.account-login-link svg.book-navigation-icon').innerHTML,icon);
});

async function signOutFromMenu(page){
  await waitFor(()=>!!page.querySelector('button.masthead-account-entry'),'the account profile is ready');
  await React.act(async()=>{
    const trigger=page.querySelector('button.masthead-account-entry');
    trigger.dispatchEvent(new env.window.PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));
    trigger.dispatchEvent(new env.window.PointerEvent('pointerup',{bubbles:true,button:0,pointerType:'mouse'}));
    trigger.click();
  });
  await waitFor(()=>[...env.document.querySelectorAll('[role="menuitem"]')].some(item=>item.textContent?.includes('Sign out')),'the account menu opens');
  const signOut=[...env.document.querySelectorAll('[role="menuitem"]')].find(item=>item.textContent?.includes('Sign out'));
  await React.act(async()=>signOut.dispatchEvent(new env.window.MouseEvent('click',{bubbles:true})));
}

test('a failed sign-out leaves the account menu open with its error',async()=>{
  globalThis.__accountRequest=async path=>{
    if(path==='auth/get-session')return {user:{username:'alice',name:'Alice'}};
    if(path==='v1/profiles/alice?media=urls')return {nickname:'Alice profile',details:{avatar:''}};
    if(path==='auth/sign-out')return Response.json({code:'SIGN_OUT_FAILED'},{status:500});
    throw Error(`Unexpected account request: ${path}`);
  };
  const page=await mount();
  await signOutFromMenu(page);
  await waitFor(()=>!!env.document.querySelector('[role="alert"]'),'the failed sign-out is reported');
  assert.ok(env.document.querySelector('.account-menu-panel'),'the menu remains open so the error is visible');
  assert.match(env.document.querySelector('.account-menu-panel')?.textContent??'',/Alice profile/);
});

for(const stage of ['confirmation','signing back in','request','remount']) test('a change of account retires sign-out during '+stage,async()=>{
  let username='alice';
  const confirming=stage==='confirmation'||stage==='signing back in';
  const confirm=deferred(),response=deferred(),confirmations=[],signOuts=[],navigations=[],replace=location.replace;
  location.replace=url=>navigations.push(url);
  const changed=()=>React.act(async()=>env.window.dispatchEvent(new env.window.StorageEvent('storage',{key:'account-session-changed'})));
  globalThis.__accountRequest=async path=>{
    if(path==='auth/get-session')return {user:{username,name:username}};
    if(path==='auth/sign-out'){signOuts.push(username);return response.promise;}
    if(path.startsWith('v1/profiles/'))return {nickname:username};
    throw Error(path);
  };
  try{
    const page=await mount(async()=>{
      confirmations.push(username);
      return username==='bob'?false:confirm.promise;
    });
    await signOutFromMenu(page);
    if(!confirming)await React.act(async()=>confirm.resolve(true));
    username='bob';
    if(stage==='remount'){
      await React.act(async()=>root.unmount());
      await mount();
    }else await changed();
    await waitFor(()=>probe('page')==='bob:bob','Bob is signed in');
    if(stage==='request')await signOutFromMenu(page);
    if(stage==='signing back in'){
      username='alice';
      await changed();
      await waitFor(()=>probe('page')==='alice:alice','Alice signs in again');
    }
    await React.act(async()=>{confirm.resolve(true);response.resolve({});});
    assert.deepEqual(signOuts,confirming?[]:['alice']);
    assert.equal(probe('page'),username+':'+username);
    assert.deepEqual(navigations,[]);
    assert.equal(env.window.localStorage.getItem('account-session-changed'),null);
    assert.ok(!env.document.querySelector('.account-menu-panel'),'no old menu');
    assert.ok(!env.document.querySelector('[role="alert"]'),'no old error');
    assert.deepEqual(confirmations,stage==='request'?['alice','bob']:['alice']);
  }finally{location.replace=replace;}
});

test('a cancelled sign-out can be retried across a refresh of the same member',async()=>{
  let name='Alice',confirm=deferred(),signedOut=false;
  const navigations=[],replace=location.replace,now=Date.now;
  location.replace=url=>navigations.push(url);
  globalThis.__accountRequest=async path=>{
    if(path==='auth/get-session')return signedOut?null:{user:{username:'alice',name}};
    if(path==='auth/sign-out'){signedOut=true;return {};}
    if(path.startsWith('v1/profiles/'))return {nickname:name};
    throw Error(path);
  };
  try{
    const page=await mount(()=>confirm.promise);
    await signOutFromMenu(page);
    await React.act(async()=>confirm.resolve(false));
    assert.equal(signedOut,false);
    assert.deepEqual(navigations,[]);
    confirm=deferred();
    await signOutFromMenu(page);
    name='Alicia';
    Date.now=()=>now()+60_000;
    await React.act(async()=>env.window.dispatchEvent(new env.window.Event('focus')));
    assert.equal(probe('page'),'alice:Alicia');
    await React.act(async()=>confirm.resolve(true));
    assert.equal(signedOut,true);
    assert.equal(probe('page'),'guest');
    assert.deepEqual(navigations,['/en.html']);
    assert.ok(env.window.localStorage.getItem('account-session-changed'));
  }finally{Date.now=now;location.replace=replace;}
});

for(const [basename,search,expected] of [
  ['/play','?mode=register&x=a%20b&lang=en&x=%2f%2F','/play/profile.html?x=a%20b&lang=en&x=%2f%2F'],
  ['/u','?next='+encodeURIComponent('/u/alice?x=a%20b&x=%2f%2F#edit'),'/u/u/alice?x=a%20b&x=%2f%2F#edit'],
  ['/play','?next=%2Flogin.html&lang=ja','/play/profile.html?lang=ja'],
  ['/play','?next=%2F%2Fexample.invalid','/play/profile.html'],
]) test(`signed-in login entry returns inside the launcher: ${expected}`,async()=>{
  const entry=basename+'/login.html'+search;
  const here=new URL(entry,env.window.location.origin);
  const location=globalThis.location;
  const navigations=[];
  globalThis.__accountRequest=async path=>path==='auth/get-session'?{user:{username:'alice',name:'Alice'}}:null;
  const container=env.document.createElement('div');
  env.document.body.append(container);
  root=createRoot(container);
  try{
    Object.defineProperty(globalThis,'location',{configurable:true,value:{href:here.href,origin:here.origin,replace:url=>navigations.push(new URL(url,here).href)}});
    await React.act(async()=>root.render(React.createElement(owners.MemoryRouter,{basename,initialEntries:[entry]},
      React.createElement(owners.LocaleProvider,{locale:'en'},React.createElement(owners.AccountPage)))));
    await waitFor(()=>navigations.length>0,'signed-in players return to the page they came from');
    assert.deepEqual(navigations,[new URL(expected,here).href]);
  }finally{Object.defineProperty(globalThis,'location',{configurable:true,value:location});}
});
