import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';

const runtime=process.env.TH01_TEST_RUNTIME;
test('TH01 packaged simulation Worker restores native controls without dispatching speculative effects',{
  skip:!runtime&&'Set TH01_TEST_RUNTIME to build-eagler',
},async()=>{
  const {launchBrowser}=await import('../../tools/browser/launch.mjs');
  const {files}=JSON.parse(await readFile(resolve(runtime,'runtime-files.json')));
  const origin='http://127.0.0.1:18114';
  const browser=await launchBrowser();
  try {
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      const path=url.pathname.slice(1);
      if(!path)return route.fulfill({contentType:'text/html',body:'<!doctype html><canvas width="640" height="400"></canvas>'});
      if(!Object.hasOwn(files,path))return route.fulfill({status:404});
      return route.fulfill({path:resolve(runtime,path),contentType:
        path.endsWith('.wasm')?'application/wasm':path.endsWith('.json')?'application/json':'text/javascript'});
    });
    await page.goto(origin);
    const result=await page.evaluate(async()=>{
      const {WorkerGameRuntime}=await import('./netplay/runtime-worker-client.js');
      const game=new WorkerGameRuntime(document.querySelector('canvas'),0,1);
      const published=[];
      game.audio.update=core=>published.push(core.th_get(11,0));
      try {
        await game.load({players:2,count:2,initialSpares:2,initialBombs:2,rank:1,startStage:'normal'});
        const initial=game.cache.checksum;
        const rows=[[0,128],[0,0],[4,0],[0,0],[0,0],[0,0]];
        const advance=async()=>{
          for(const [i,row] of rows.entries())await game.execute(row,i,true);
          return game.cache.checksum;
        };
        const direct=await advance();
        const restored=(await game.restore(0)).checksum;
        const replayed=await advance();
        const early=published.length;
        game.confirm(6);
        const complete=published.length;
        game.confirm(6);
        return {initial,restored,direct,replayed,early,complete,repeated:published.length};
      } finally { game.stop(); }
    });
    assert.deepEqual(result.initial,result.restored);
    assert.deepEqual(result.direct,result.replayed);
    assert.equal(result.early,1);
    assert.equal(result.complete,7);
    assert.equal(result.repeated,7);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
