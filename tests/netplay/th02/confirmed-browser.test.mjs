import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {ManagedContent} from '../../../ports/th02/web/managed-data.mjs';

const build = process.env.TH02_TEST_BUILD, data = process.env.TH02_TEST_DATA;
test('TH02 native effects survive correction and publish only once in frame order', {
  skip: !(build && data) && 'Set TH02_TEST_BUILD and TH02_TEST_DATA',
}, async t => {
  const {launchBrowser} = await import('../../../tools/browser/launch.mjs');
  const game = await ManagedContent.open(await readFile(data));
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:18113';
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname.slice(1);
      if (!path) return route.fulfill({contentType:'text/html', body:
        '<!doctype html><canvas style="width:640px;height:400px"></canvas>'});
      if (path.startsWith('content/')) {
        const response = await game.fetch('native/' + path);
        return route.fulfill({status:response.status, body:Buffer.from(await response.arrayBuffer())});
      }
      if (!/^[a-z-]+\.(mjs|wasm)$/.test(path)) return route.abort();
      return route.fulfill({path:resolve(build,path),
        contentType:path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'});
    });
    await page.goto(origin);
    const run = async (seat, correct) => page.evaluate(async ({seat,correct}) => {
      const {playFull} = await import('./full.mjs');
      const player = await playFull(document.querySelector('canvas'), undefined, {
        hosted:true, manualFrames:true,
        confirmedCoop:{rules:[2,0,1,2,3,0,1,2,739,3,0],seat,music:0},
      });
      const world = player.confirmed;
      const audio = () => player.health().audio;
      const rejected = fn => { try { fn(); } catch { return true; } return false; };
      let frame = 0;
      for (;player.inputScene()!==1 && frame<1000;++frame) world.step(frame,[frame%2 ? 16 : 0,0,0]);
      if (player.inputScene()!==1) throw Error('TH02 never entered gameplay');
      for (let i=0;i<4;++i) world.step(frame++,[0,0,0]);
      const start = frame, initial = audio().sfx;
      const rows = [[32,16,0],[0,4,0],[64,0,0],[0,0,0],[0,16,0],[0,8,0]];
      if (correct) {
        const before = world.hash();
        for (const row of rows) world.step(frame++,[row[0]^64,0,0],true);
        if (audio().sfx!==initial || audio().paused) throw Error('Speculation published audio');
        if (!rejected(()=>world.step(frame,[0,0,0],true))) throw Error('Overwrote an unconfirmed row');
        world.restore(start);
        if (world.hash()!==before || !rejected(()=>world.confirm(start))) throw Error('Stale correction');
        frame=start;
        for (const row of rows) world.step(frame++,row,true);
        if (audio().sfx!==initial || audio().paused) throw Error('Replay published audio');
        if (!rejected(()=>world.confirm(start+1))) throw Error('Out-of-order confirmation');
      }
      const output=[];
      for (const [index,row] of rows.entries()) {
        if (!correct) world.step(frame++,row);
        world.confirm(start+index);
        output.push([audio().sfx-initial,audio().paused]);
        world.confirm(start+index);
        if (audio().sfx-initial!==output.at(-1)[0]) throw Error('Republished effects');
      }
      if (correct&&!rejected(()=>world.restore(start))) throw Error('Rewound confirmed state');
      player.present();
      const result = {hash:world.hash(),output,frame:player.health().gameFrame};
      player.stop();
      return result;
    },{seat,correct});
    const direct = await run(0,false);
    t.diagnostic(JSON.stringify(direct));
    assert.deepEqual(direct.output.map(row=>row[1]), [false,false,true,true,false,false]);
    assert.ok(direct.output.at(-1)[0]>0);
    assert.deepEqual(await run(1,true), direct);
    assert.deepEqual(await run(-1,true), direct);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
