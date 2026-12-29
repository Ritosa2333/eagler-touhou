import {helpSources} from '../../lib/help-sources.mjs';
import {isolateGitFixture} from '../../../tools/testing/git-fixture.mjs';
import {test,beforeAll,afterAll,onTestFinished} from 'vitest';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
const project=fileURLToPath(new URL('../../',import.meta.url));
let work,api;
beforeAll(async()=>{
  work=await mkdtemp(resolve(process.env.EAGLER_TEST_OUTPUT_DIR || project,'.cache/documentation-test-'));
  const outfile=resolve(work,'api.mjs');
  await build({absWorkingDir:project,stdin:{resolveDir:project,loader:'ts',contents:`export * from './app/components/documents/content.tsx';export * from './app/components/documents/catalog.ts';export * from './scripts/ui-rewrite/document-history.ts';export * from './src/launcher/i18n.mts';`},outfile,bundle:true,packages:'external',platform:'node',format:'esm',jsx:'automatic',logLevel:'silent'});
  api=await import(pathToFileURL(outfile).href);
});
afterAll(async()=>{await rm(work,{recursive:true,force:true});});
const markup=body=>renderToStaticMarkup(createElement('div',null,body));
test('embedded terms resolve local donation links within the deployment mount',()=>{
  const html=markup(api.renderHelpContent('<a href="/assets/donation.webp">Donate</a><a href="terms.html#rule">Rule</a><a href="https://example.org/">External</a>',new URL('https://eagler.invalid/app/terms.html'),'en'));
  assert.ok(html.includes('href="/app/assets/donation.webp"'));
  assert.ok(html.includes('href="https://example.org/"'));
  assert.ok(html.includes('href="/app/terms.html#rule"'));
  assert.ok(!html.includes('eagler.invalid'));
});
test('authored headings and localized safe links produce matching TOC anchors',()=>{
  const {body,toc}=api.prepareHelpDocument('<h1>Title</h1><h2>One &amp; two</h2><h2>One &amp; two</h2><a href="lobby.html">Lobby</a><a href="compatibility.html">Help</a><a href="#section-2">Jump</a>','/app/','ja');
  const html=markup(body);
  assert.deepEqual(toc,[{title:'One & two',url:'#section-1',depth:2},{title:'One & two',url:'#section-2',depth:2}]);
  assert.ok(!html.includes('<h1'));assert.ok(html.includes('id="section-2"'));
  assert.ok(html.includes('/app/lobby.html?lang=ja'));assert.ok(html.includes('/app/compatibility.ja.html'));assert.ok(html.includes('href="#section-2"'));
});
test('document rendering drops executable content and limits nested fragments',()=>{
  const source='<script>alert(1)</script><svg onload="bad()"></svg><iframe src="https://example.com"></iframe><a href="javascript:bad()" onclick="bad()" style="color:red">link</a><img src="data:text/html,bad"/><p class="unknown markdown-blockquote">safe</p>';
  const html=markup(api.prepareHelpDocument(source,'/','en').body);
  assert.ok(!/script|svg|iframe|javascript|onclick|style=|data:text|unknown/.test(html));assert.ok(html.includes('markdown-blockquote'));assert.ok(html.includes('safe'));
  assert.doesNotThrow(()=>markup(api.prepareHelpDocument('<div>'.repeat(120)+'hidden'+'</div>'.repeat(120),'/','en').body));
});
test('document history follows content provenance and detects uncommitted edits',async()=>{
  onTestFinished(isolateGitFixture());
  const repo=resolve(work,'repo');const launcher=resolve(repo,'launcher');await mkdir(launcher,{recursive:true});
  const git=(...args)=>execFileSync('git',['-c','user.name=Doc Writer','-c','user.email=docs@example.invalid',...args],{cwd:repo,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  git('init','-q');
  for(const files of Object.values(helpSources)){
    for(const name of Object.values(files)){
      const source=resolve(launcher,name);
      await mkdir(dirname(source),{recursive:true});
      await writeFile(source,'Published content\n');
    }
  }
  for(const locale of ['en','ja']){await mkdir(resolve(launcher,'messages'),{recursive:true});await writeFile(resolve(launcher,`messages/${locale}.json`),JSON.stringify(Object.fromEntries(api.helpDocuments.map(doc=>[doc.content.replaceAll('.','_'),'Published content'])),null,2)+'\n');}
  git('add','.');git('commit','-qm','Initial documents');
  const original=api.readDocumentHistory(launcher);assert.equal(original['zh-CN'].faq.author,'Doc Writer');assert.equal(original.en.faq.author,'Doc Writer');
  const file=resolve(launcher,'messages/en.json'),catalog=JSON.parse(await readFile(file,'utf8'));catalog.other='An unrelated control';await writeFile(file,JSON.stringify(catalog,null,2)+'\n');
  git('add','.');git('-c','user.name=Other Writer','commit','-qm','Change another control');
  assert.equal(api.readDocumentHistory(launcher).en.faq.commit,original.en.faq.commit,'Unrelated message edits do not replace the document author');
  await writeFile(resolve(repo,'docs/play/faq.md'),'Uncommitted revision\n');catalog.content_faq='Uncommitted translation';await writeFile(file,JSON.stringify(catalog,null,2)+'\n');
  await writeFile(resolve(repo,'docs/play/privacy.en.md'),'Updated policy\n');
  const dirty=api.readDocumentHistory(launcher);assert.equal(dirty.en.privacy.pending,true);
  assert.equal(dirty.ja.privacy.pending,false);assert.equal(dirty['zh-CN'].faq.pending,true);assert.equal(dirty.en.faq.pending,true);
  const japanese=await readFile(resolve(launcher,'messages/ja.json'),'utf8');git('rm','launcher/messages/ja.json');git('commit','-qam','Remove translation fixture');await writeFile(resolve(launcher,'messages/ja.json'),japanese);
  assert.equal(api.readDocumentHistory(launcher).ja.about.pending,true,'Untracked translations are explicitly marked');
});

test('all documentation languages render their authored headings and preserve About contact links',()=>{
  for(const locale of ['zh-CN','en','ja'])for(const page of api.helpDocuments){
    const source=api.translateUi(locale,page.content),{body,toc}=api.prepareHelpDocument(source,'/app/',locale),html=markup(body);
    assert.ok(html.length>100,`${locale} ${page.id}`);assert.ok(toc.length>0);
    for(const heading of toc)assert.ok(html.includes(`id="${heading.url.slice(1)}"`));
    assert.ok(!html.includes('<h1'),'Page title is provided by DocsTitle');
    if(page.id==='terms')assert.ok(html.includes('href="/app/assets/donation.webp"'));
    if(page.id==='privacy'){
      assert.equal(toc[0].title,{'zh-CN':'我们收集哪些信息',en:'What we collect',ja:'収集する情報'}[locale]);
      assert.doesNotMatch(html,/<(?:blockquote|em)\b/);
    }
    if(page.id==='about'){
      assert.ok(html.includes('mailto:ayanews@outlook.com'));
      for(const invite of ['https://qm.qq.com/q/eeUrxIltug','https://qm.qq.com/q/XFO8KoiegU']){
        assert.ok(html.includes(`href="${invite}" target="_blank" rel="noopener noreferrer"`), locale);
      }
    }
    if(page.id==='firstUse'){
      assert.equal([...html.matchAll(/role="note"/g)].length,2,locale);
      assert.doesNotMatch(html,/\[!NOTE\]/);
    }
    if(page.id==='faq'){
      assert.equal([...html.matchAll(/role="note"/g)].length,2,locale);
      assert.match(html,/--callout-color:var\(--color-fd-warning/);
      assert.doesNotMatch(html,/\[!(?:NOTE|WARNING)\]/);
    }
  }
});
