/** Synthetic DOM: real Router links and main-derived masthead/select ownership. */
import {test, vi, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {authoredSourcesPlugin} from './authored-sources.mjs';
const here=dirname(fileURLToPath(import.meta.url)),project=resolve(here,'../..'),require=createRequire(resolve(project,'package.json'));
let env,React,createRoot,hydrateRoot,renderToString,owners,buildDirectory,root;
before(async()=>{
 env=installMountedDom(); React=await import(pathToFileURL(require.resolve('react'))); ({createRoot,hydrateRoot}=await import(pathToFileURL(require.resolve('react-dom/client'))));({renderToString}=await import(pathToFileURL(require.resolve('react-dom/server'))));
 buildDirectory=await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || here,'shell-links-build-'));
 await require('esbuild').build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`
 export * from './app/components/launcher/OptionsPanel.tsx';
 export {AppLink} from './app/components/launcher/AppLink.tsx';
 export * from './app/components/launcher/LauncherMasthead.tsx';
 export * from './app/components/launcher/MainSelect.tsx';
 export * from './app/components/launcher/products.ts';
 export * from './app/components/room/MultiplayerDiagnostics.tsx';
 export * from './app/components/room/MultiplayerOnlineFold.tsx';
 export * from './app/i18n.tsx';
 export * from './app/ui/scrollbars.tsx';
 export * from './app/navigation/document-locale.ts';
 export {StandalonePageShell} from './app/standalone-pages.tsx';
 export {MemoryRouter,useLocation,useNavigate,Link} from 'react-router';
 export {accountsEnabled,isPreviewOnlyPage,resolveReleaseFeatures} from './app/release-features.ts';
 `},bundle:true,platform:'node',format:'esm',jsx:'automatic',loader:{'.webp':'dataurl'},define:{'import.meta.env':JSON.stringify({DEV:false,VITE_PREVIEW_FEATURES:'false',VITE_UI_REVIEW_ENABLED:'true',VITE_ACCOUNTS_ENABLED:'true'})},outfile:resolve(buildDirectory,'bundle.mjs'),logLevel:'silent',plugins:[authoredSourcesPlugin(project),{name:'dependencies',setup(ctx){ctx.onResolve({filter:/^[^./]/},args=>({path:args.path,external:true}));ctx.onResolve({filter:/^\.\.?\/.*\.mjs$/},args=>{const path=resolve(dirname(args.importer),args.path).replace(/\.mjs$/,'.mts');if(existsSync(path))return {path};});}}]});
 owners=await import(pathToFileURL(resolve(buildDirectory,'bundle.mjs')));
});
afterEach(async()=>{if(root)await React.act(async()=>root.unmount());root=null;env.document.body.replaceChildren();assert.deepEqual(env.errors.splice(0),[]);});
after(async()=>{env?.close();if(buildDirectory)await rm(buildDirectory,{recursive:true,force:true});});
const el=(name,props,...children)=>React.createElement(name,props,...children);
for(const path of ['/about.html','/faq.html','/guide.html','/multiplayer.html','/u/ja.html'])for(const locale of ['en','ja'])test(`static ${path} hydrates before applying query locale ${locale}`,async()=>{
 function Locale(){return el('output',{id:'hydrated-locale'},owners.useDocumentUiLocale());}
 const container=env.document.createElement('div');env.document.body.append(container);
 container.innerHTML=renderToString(el(owners.MemoryRouter,{initialEntries:[path]},el(Locale)));
 assert.equal(container.textContent,'zh-CN');
 const recovered=[];
 await React.act(async()=>{root=hydrateRoot(container,el(owners.MemoryRouter,{initialEntries:[path+'?lang='+locale]},el(Locale)),{onRecoverableError:error=>recovered.push(error.message)});});
 assert.equal(container.textContent,locale);assert.deepEqual(recovered,[],'Static and client hydration snapshots must match');
});
const n=selector=>{const node=env.document.querySelector(selector);assert.ok(node,selector);return node;};
function Address(){const value=owners.useLocation();return el('output',{id:'address'},value.pathname+value.search+value.hash);}
async function mount(component,{basename,initialEntries=['/en.html?game=th07mp']}={}){const container=env.document.createElement('div');env.document.body.append(container);root=createRoot(container);await React.act(async()=>root.render(el(owners.MemoryRouter,{basename,initialEntries},el(owners.LocaleProvider,{locale:'en'},component,el(Address)))));}
async function click(selector){await React.act(async()=>n(selector).click());}
for (const [target, reload] of [
  ['/u/uptime', false], ['/u/faq.html', false], ['/u/ratings.html', false],
  ['/uptime/', true], ['/faq.html', true], ['/ratings.html', true], ['/docs/multiplayer/th09', true],
]) test(`opening ${target} from the launcher ${reload ? 'loads a document' : 'keeps the launcher'}`, async () => {
  const to = target + '?lang=en';
  await mount(el(owners.AppLink, {to}, 'Open'), {basename: '/play', initialEntries: ['/play/en.html']});
  assert.equal(n('a').getAttribute('href'), '/play' + to);
  let follow;
  env.document.addEventListener('click', event => {
    follow = !event.defaultPrevented;
    event.preventDefault();
  }, {once: true});
  await click('a');
  assert.equal(follow, reload);
  assert.equal(n('#address').textContent, reload ? '/en.html' : to);
});
for(const href of ['lobby.html','lobby.html?game=th06mp&test=1#rooms'])test(`Options lobby link preserves selected product and central Router: ${href}`,async()=>{
 const product=owners.createLibraryProducts(['th07mp'],x=>x,()=>'?game=th07mp')[0];
 await mount(el(owners.OptionsPanel,{product,open:true,onBack(){},lobbyHref:href,assetUrl:x=>x},el('span',null,'body')));
 const anchor=n('#optionsLobbyLink');assert.equal(anchor.tagName,'A');assert.equal(new URL(anchor.href).searchParams.get('game'),'th07mp');
 await click('#optionsLobbyLink');assert.equal(n('#address').textContent,href.includes('test=1')?'/lobby.html?game=th07mp&test=1#rooms':'/lobby.html?game=th07mp');
});
test('Original preselection MP diagnostics subtree exists hidden and retains one owner across SP/MP changes',async()=>{
 const products=owners.createLibraryProducts(['th06','th07mp'],x=>x,id=>'?game='+id);let select;
 function Surface(){const[index,setIndex]=React.useState(0);select=setIndex;return el(owners.OptionsPanel,{product:products[index],open:false,onBack(){},assetUrl:x=>x,
  multiplayerDiagnostics:el(owners.MultiplayerDiagnostics,{getRelayUrl:()=>'',guideHref:'/docs/multiplayer/th07'})},el('section',{id:'active-settings-body'},'Synthetic active settings slot'));}
 await mount(el(Surface));const shell=n('#mpShell'),fold=n('#mpSettingsFold'),diagnostics=n('#mpNetworkDiagnostics'),check=n('#mpNetworkCheck'),results=n('#mpNetworkResults');
 assert.equal(shell.hidden,true);assert.equal(fold.children.length,0);assert.equal(n('#active-settings-body').parentElement.className,'options-scroll');
 // Exact original th07mp-ui48–50 order assertion, before MP selection.
 assert.ok(check.compareDocumentPosition(results)&env.window.Node.DOCUMENT_POSITION_FOLLOWING);
 for(const index of [1,0,1]){await React.act(async()=>select(index));assert.equal(n('#mpShell'),shell);assert.equal(n('#mpSettingsFold'),fold);assert.equal(n('#mpNetworkDiagnostics'),diagnostics);assert.equal(n('#mpNetworkCheck'),check);assert.equal(n('#mpNetworkResults'),results);assert.equal(shell.hidden,index===0);assert.equal(env.document.querySelectorAll('#active-settings-body').length,1);assert.equal(env.document.querySelectorAll('#mpNetworkResults').length,1);}
 assert.equal(n('#mpGuideOpen').getAttribute('href'),'/docs/multiplayer/th07');assert.equal(results.hidden,true,'Mounting retained probe presentation does not start a probe');
});
test('Original hidden legacy online fold preserves readiness, retained normalized input and required action ports',async()=>{
 let update,creates=0,invalid=0;const joins=[];
 function Surface(){const[configuration,setConfiguration]=React.useState('loading');update=setConfiguration;return el(owners.MultiplayerOnlineFold,{configuration,onCreate(){creates++;},onJoin(code){joins.push(code);},onInvalidCode(){invalid++;}});}
 await mount(el(Surface));const fold=n('#mpOnlineFold'),head=n('[data-mp-fold=online]'),input=n('#mpJoinCode');
 assert.equal(fold.hidden,true,'Mature main intentionally keeps this legacy entry hidden');assert.equal(head.disabled,true);assert.equal(head.title,owners.translate('en','multiplayer.configLoading'));
 await click('#mpCreateRoom');assert.equal(creates,0);await React.act(async()=>update('missing'));assert.equal(head.title,owners.translate('en','multiplayer.serviceMissing'));
 await React.act(async()=>update('ready'));assert.equal(head.disabled,false);assert.equal(head.getAttribute('aria-expanded'),'true');assert.equal(fold.hidden,true);assert.equal(input.disabled,false);
 await click('#mpCreateRoom');assert.equal(creates,1);await click('#mpJoinRoom');assert.equal(invalid,1);
 await React.act(async()=>{input.value='abc12x34567890';input.dispatchEvent(new env.window.Event('input',{bubbles:true}));});assert.equal(input.value,'12345678');
 await click('#mpJoinRoom');assert.deepEqual(joins,['12345678']);await click('[data-mp-fold=online]');assert.equal(head.getAttribute('aria-expanded'),'false');assert.equal(n('[data-mp-fold-body=online]').hasAttribute('inert'),true);
 await React.act(async()=>update('missing'));await React.act(async()=>update('ready'));assert.equal(head.getAttribute('aria-expanded'),'true');assert.equal(input.value,'12345678');assert.equal(fold.hidden,true);
});
function Masthead({variant='lobby',assetUrl=x=>x,launcherHref='/en.html',faqHref='faq.html',aboutHref='about.html',...props}){const[open,setOpen]=React.useState(false);return el(owners.LauncherMasthead,{...props,variant,assetUrl,launcherHref,faqHref,aboutHref,menuOpen:open,onMenuOpenChange:setOpen,lessMotion:false,onToggleMotion(){},onDonation(){},onFirstUse(){},languageControl:el(owners.MainSelect,{id:'uiLanguageSelect',className:'option-select ui-language-select','data-trigger-i18n':'ui.language.menu',value:'en',onChange(){}},el('option',{value:'zh-CN'},'简体中文'),el('option',{value:'en'},'English'),el('option',{value:'ja'},'日本語'))});}
test('the shared Help menu puts feedback first, then help documents',async()=>{
 await mount(el(Masthead,{variant:'help',nativeLinks:true}),{initialEntries:['/faq.html?lang=en']});
 assert.equal(env.document.querySelector('.masthead-links a[href="https://feedback.touhouonline.com/"]'),null);
 await openMenu('#mastheadHelpToggle','#mastheadHelpPanel');
 const panel=n('#mastheadHelpPanel'), items=[...panel.querySelectorAll('[role="menuitem"]')];
 assert.deepEqual(items.map(item=>item.getAttribute('href') ?? item.id),[
  'https://feedback.touhouonline.com/','firstUseNoticeOpen','faq.html','docs/multiplayer?lang=en','ui-review.html?lang=en',
 ]);
 const [feedback,,,,handbook]=items;
 assert.equal(feedback.textContent,'Feedback');
 assert.equal(feedback.getAttribute('href'),'https://feedback.touhouonline.com/');
 assert.equal(feedback.target,'_blank');
 assert.equal(feedback.rel,'noopener noreferrer');
 assert.equal(handbook.target,'_blank');
 assert.equal(handbook.rel,'noopener noreferrer');
 const icons=[...panel.querySelectorAll('svg')];
 assert.equal(new Set(icons.map(icon=>icon.innerHTML)).size,items.length);
 await React.act(async()=>panel.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 await vi.waitFor(()=>assert.equal(env.document.activeElement,n('#mastheadHelpToggle')));
});
test('Lobby launcher back keeps original anchor and uses Router, standalone docs remain native',async()=>{await mount(el(Masthead));assert.equal(n('#launcherLink').getAttribute('href'),'/en.html');await openMenu('#mastheadHelpToggle','#mastheadHelpPanel');assert.equal(n('a[href="faq.html"]').getAttribute('data-discover'),null);await click('#launcherLink');assert.equal(n('#address').textContent,'/en.html');});
async function openMenu(toggle, panel) {await React.act(async()=>{const trigger=n(toggle);trigger.focus();trigger.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));});await vi.waitFor(async()=>{await React.act(async()=>{await new Promise(resolve=>env.window.requestAnimationFrame(resolve));});assert.ok(env.document.querySelector(panel));});}
const openMasthead=()=>openMenu('#mastheadMenuToggle','#mastheadMenuPanel');
test('Radix masthead menu opens by keyboard and Escape restores its trigger',async()=>{
 await mount(el(Masthead));await openMasthead();assert.equal(n('#mastheadMenuPanel').getAttribute('role'),'menu');
 await React.act(async()=>n('#mastheadMenuPanel').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 assert.equal(n('#mastheadMenuToggle').getAttribute('aria-expanded'),'false');await vi.waitFor(async()=>{await React.act(async()=>{await new Promise(resolve=>env.window.requestAnimationFrame(resolve));});assert.equal(env.document.activeElement.id,'mastheadMenuToggle');});
});
async function openLanguages() {
 await React.act(async()=>{const trigger=n('.masthead-language-trigger');trigger.focus();trigger.dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));});
 await vi.waitFor(()=>assert.ok(env.document.querySelector('.masthead-menu-language')));
}

test('language list supports keyboard entry and dispatches the selected locale',async()=>{
 await mount(el(Masthead));await openMasthead();await openLanguages();const language=n('.masthead-menu-language');assert.equal(language.getAttribute('aria-label'),owners.translate('en','ui.language'));
 const options=[...env.document.querySelectorAll('[role=menuitemradio]')];assert.equal(options.length,3);assert.deepEqual(options.map(item=>item.textContent),['简体中文','English','日本語']);assert.equal(options.find(item=>item.getAttribute('aria-checked')==='true').textContent,'English');
 const selected=[];n('#uiLanguageSelect').addEventListener('change',event=>selected.push(event.target.value));
 await React.act(async()=>options.find(item=>item.getAttribute('data-state')!=='checked').click());assert.deepEqual(selected,['zh-CN']);
 await vi.waitFor(async()=>{await React.act(async()=>{await new Promise(resolve=>env.window.requestAnimationFrame(resolve));});assert.equal(env.document.querySelector('#mastheadMenuPanel'),null);assert.equal(env.document.activeElement.id,'mastheadMenuToggle');});await openMasthead();await openLanguages();await React.act(async()=>[...env.document.querySelectorAll('[role=menuitemradio]')].find(item=>item.textContent==='日本語').click());assert.deepEqual(selected,['zh-CN','ja']);
});

test('language list returns to its entry before Escape closes the menu',async()=>{
 await mount(el(Masthead));await openMasthead();await openLanguages();
 assert.equal(env.document.activeElement.getAttribute('aria-checked'),'true');
 await React.act(async()=>n('.masthead-menu-language [aria-checked=true]').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 assert.equal(env.document.querySelector('.masthead-menu-language'),null);assert.equal(env.document.activeElement,n('.masthead-language-trigger'));assert.equal(n('#mastheadMenuToggle').getAttribute('aria-expanded'),'true');
 await openLanguages();await React.act(async()=>n('.masthead-menu-language [aria-checked=true]').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true})));
 assert.equal(env.document.activeElement,n('.masthead-language-trigger'));
 await React.act(async()=>n('.masthead-language-trigger').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 assert.equal(n('#mastheadMenuToggle').getAttribute('aria-expanded'),'false');
});
test('developer options follows language within settings',async()=>{
 await mount(el(Masthead));await openMasthead();
 const items=[...n('#mastheadMenuPanel [aria-label="Settings"]').querySelectorAll('.ui-menu-item')];
 assert.equal(items.at(-2),n('.masthead-language-trigger'));
 assert.equal(items.at(-1).textContent,owners.translate('en','developer.options'));
});

test('developer options contains beta mode and returns with Escape',async()=>{
 await mount(el(Masthead));await openMasthead();
 assert.equal(env.document.querySelector('#runtimeDiagnosticsToggle'),null);
 await React.act(async()=>{n('.masthead-developer-trigger').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));});
 assert.equal(env.document.querySelector('#runtimeDiagnosticsToggle'),null);
 assert.equal(n('#betaFeaturesToggle').getAttribute('aria-checked'),'false');
 await React.act(async()=>n('#betaFeaturesToggle').dispatchEvent(new env.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
 assert.equal(env.document.activeElement,n('.masthead-developer-trigger'));
 assert.equal(n('#mastheadMenuToggle').getAttribute('aria-expanded'),'true');
});

test('pre-session masthead reserves the account slot without guessing a login destination', async () => {
  await mount(el(Masthead, {interactive:false}));
  assert.equal(n('.account-loading').getAttribute('aria-busy'), 'true');
  assert.equal(env.document.querySelector('.book-profile-trigger'), null);
  assert.equal(env.document.querySelector('.masthead-account-entry[href]'), null);
});

test('mounted Router links remove the deployment mount before navigation', async () => {
  const masthead = el(Masthead, {interactive:false,variant:'help', launcherHref:'/review/en.html', assetUrl:path=>'/review/'+path});
  await mount(masthead, {basename:'/review/', initialEntries:['/review/about.html?lang=zh-CN']});
  assert.equal(n('.account-loading').getAttribute('aria-busy'), 'true');
  assert.equal(n('.book-lobby-link').getAttribute('href'), '/review/lobby.html?lang=en');
});

test('source-only preview keeps account routes gated unless accounts are explicitly enabled', () => {
  const sourceOnly = owners.resolveReleaseFeatures({DEV: true});
  assert.equal(sourceOnly.accountsEnabled, false);
  assert.equal(sourceOnly.isPreviewOnlyPage('/ui-review.html'), false);
  for (const path of ['/login.html', '/profile.html', '/u/reimu.1_test']) assert.equal(sourceOnly.isPreviewOnlyPage(path), true);
  assert.equal(owners.resolveReleaseFeatures({DEV: true, VITE_ACCOUNTS_ENABLED: 'true'}).accountsEnabled, true);
  assert.equal(owners.accountsEnabled, true, 'the synthetic component harness opts into account navigation');
});

test('production enables accounts by default and supports an explicit opt-out', () => {
  const accountPaths = ['/login.html', '/profile.html', '/ratings.html', '/u/reimu.1_test'];
  const production = owners.resolveReleaseFeatures({DEV: false});
  assert.equal(production.accountsEnabled, true);
  for (const path of accountPaths) assert.equal(production.isPreviewOnlyPage(path), false, path);
  assert.equal(production.isPreviewOnlyPage('/ui-review.html'), true);

  const previewOptIn = owners.resolveReleaseFeatures({DEV: false, VITE_PREVIEW_FEATURES: 'true', VITE_ACCOUNTS_ENABLED: 'false'});
  assert.equal(previewOptIn.accountsEnabled, false);
  assert.equal(previewOptIn.isPreviewOnlyPage('/ui-review.html'), false);
  for (const path of accountPaths) assert.equal(previewOptIn.isPreviewOnlyPage(path), true, path);
});


test('Settings retains site actions, settings and information without duplicating Help',async()=>{
 await mount(el(Masthead));await openMasthead();
 assert.equal(n('#mastheadMenuPanel').querySelector('[role="group"][aria-label="'+owners.translate('en','nav.account')+'"]'),null);
 for(const key of ['nav.site','nav.settings','nav.aboutSite'])assert.ok(n('#mastheadMenuPanel').querySelector('[role="group"][aria-label="'+owners.translate('en',key)+'"]'));
 assert.equal(n('#mastheadMenuPanel').querySelector('#firstUseNoticeOpen,a[href="faq.html"],a[href^="docs/multiplayer"],a[href^="ui-review.html"],a[href^="https://feedback.touhouonline.com/"]'),null);
 assert.equal([...env.document.links].some(link => link.pathname.endsWith('/migrate.html')), false);
 const privacy=n('#mastheadMenuPanel a[href="privacy.html?lang=en"]');
 assert.equal(privacy.closest('[role="group"]').getAttribute('aria-label'),owners.translate('en','nav.aboutSite'));
 assert.equal(privacy.textContent.trim(),owners.translate('en','nav.privacyPolicy'));
 const status=n('#mastheadMenuPanel a[href="uptime/?lang=en"]');
 assert.equal(status.textContent,owners.translate('en','nav.serviceStatus'));
 assert.equal(status.closest('[role="group"]').getAttribute('aria-label'),owners.translate('en','nav.site'));
 assert.equal(n('.book-menu-donation').closest('[role="group"]'),status.closest('[role="group"]'));
 assert.equal(n('.masthead-language-trigger').closest('[role="group"]').getAttribute('aria-label'),owners.translate('en','nav.settings'));
 assert.equal(n('.masthead-developer-trigger').closest('[role="group"]'),n('.masthead-language-trigger').closest('[role="group"]'));
 assert.deepEqual([...n('#mastheadMenuPanel').querySelectorAll('.masthead-menu-heading')].map(x=>x.textContent),['Site','Settings','About this site']);
});

test('scroll visibility handles nested panes independently and releases its timers on unmount',async()=>{
 await mount(el(owners.UiScrollbars));
 vi.useFakeTimers();
 try {
  const first=env.document.createElement('section'),second=env.document.createElement('section');
  env.document.body.append(first,second);
  const scroll=element=>element.dispatchEvent(new env.window.Event('scroll'));
  scroll(first);vi.advanceTimersByTime(400);scroll(second);scroll(first);
  assert.ok(first.hasAttribute('data-ui-scrolling'));assert.ok(second.hasAttribute('data-ui-scrolling'));
  vi.advanceTimersByTime(799);assert.ok(first.hasAttribute('data-ui-scrolling'));
  vi.advanceTimersByTime(1);assert.equal(first.hasAttribute('data-ui-scrolling'),false);assert.equal(second.hasAttribute('data-ui-scrolling'),false);
  scroll(env.document);assert.ok(env.document.documentElement.hasAttribute('data-ui-scrolling'));
  scroll(first);await React.act(async()=>root.unmount());root=null;
  assert.equal(first.hasAttribute('data-ui-scrolling'),false);assert.equal(env.document.documentElement.hasAttribute('data-ui-scrolling'),false);
  scroll(second);assert.equal(second.hasAttribute('data-ui-scrolling'),false);
  assert.equal(vi.getTimerCount(),0);
 }finally{vi.useRealTimers();}
});

test('the mobile About panel links to current documents and returns to the menu', async t => {
 const matchMedia = env.window.matchMedia;
 t.onTestFinished(() => {env.window.matchMedia = matchMedia;});
 env.window.matchMedia = query => {
  const media = matchMedia.call(env.window, query);
  return query.includes('max-width') ? {...media, matches:true} : media;
 };
 await mount(el(Masthead, {variant:'library'}));
 await click('#mastheadMenuToggle');
 await click('[data-overview-panel="about"]');
 for (const href of ['about.html','terms.html?lang=en','privacy.html?lang=en']) {
  assert.ok(n('#mastheadMenuPanel a[href="' + href + '"]'));
 }
 assert.equal([...env.document.links].some(link => link.pathname.endsWith('/migrate.html')), false);
 await click('#mastheadMenuPanel button[aria-label="' + owners.translate('en', 'action.back') + '"]');
 assert.equal(env.document.activeElement, n('[data-overview-panel="about"]'));
});

test('the UI review route can be published independently of beta features', () => {
  const hidden = owners.resolveReleaseFeatures({DEV: false, VITE_PREVIEW_FEATURES: 'true', VITE_UI_REVIEW_ENABLED: 'false'});
  assert.equal(hidden.uiReviewEnabled, false);
  assert.equal(hidden.isPreviewOnlyPage('/ui-review.html'), true);
  const shown = owners.resolveReleaseFeatures({DEV: false, VITE_PREVIEW_FEATURES: 'false', VITE_UI_REVIEW_ENABLED: 'true'});
  assert.equal(shown.uiReviewEnabled, true);
  assert.equal(shown.isPreviewOnlyPage('/ui-review.html'), false);
});

test('reading language changes preserve the article entry and its return destination', async () => {
  const state = {source: 'reading-list'}, search = '?view=progress&ref=a%20b&ref=~', hash = '#section-9';
  const article = '/faq.html' + search, localized = article + '&lang=ja' + hash;
  let navigate, location;
  function Reader() {
    navigate = owners.useNavigate();
    location = owners.useLocation();
    return el(owners.StandalonePageShell, null, el(owners.Link, {id: 'article', to: article + hash, state}, 'Read'));
  }
  await mount(el(Reader), {basename: '/play', initialEntries: [
    '/play/guide.html?lang=en', {pathname: '/play/faq.html', search: search + '&lang=en', hash, state},
  ]});
  await openMasthead();
  await openLanguages();
  await React.act(async () => [...env.document.querySelectorAll('[role=menuitemradio]')].find(item => item.textContent === '日本語').click());
  async function expectArticleThenBack() {
    assert.equal(n('#address').textContent, localized);
    assert.equal(env.document.documentElement.lang, 'ja');
    const entry = location;
    await React.act(() => navigate(-1));
    assert.equal(n('#address').textContent, '/guide.html?lang=en');
    assert.deepEqual(entry.state, state);
  }
  await expectArticleThenBack();
  await click('#article');
  await expectArticleThenBack();
});
