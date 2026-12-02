// Exercise two consecutive rulesets in the same runtime and compare the vanilla match to a pre-patch build.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {presentationServer} from '../../scripts/presentation-server.mjs';

const require = createRequire(resolve(process.env.BROWSER_TEST_PACKAGE || 'package.json'));
const samples = 1600;
async function play(page, enabled) {
  return page.evaluate(async ({enabled, samples}) => {
    const c = window.core;
    if (c._th09_rework_pofv && !c._th09_rework_pofv(+enabled)) throw Error('Room rule rejected');
    if (enabled && !c._th09_rework_pofv) throw Error('Missing ReworkPoFV support');
    if (!c._th09_local_charge_priority(0) || !c._th09_adonis_configure(0) ||
        !c._th09_rollback_begin(12345,0,3,5,10,0x1234,0x5678,0x901,0)) throw Error(probeError());
    const world = await window.traceWorld(samples,frame=>{
      const direction = Math.floor(frame/24)%2 ? 64 : 128;
      const fire = frame%240 < 210 ? 1 : 0;
      if (!c._th09_probe_rollback_step(direction|fire|4, (direction^192)|fire|4, 0)) throw Error(probeError());
    });
    c.FS.mkdirTree('/save/replay');
    if (!c._th09_probe_save_replay()) throw Error(probeError());
    const bytes = c.FS.readFile('/save/replay/th9_25.rpy');
    if (enabled) window.balanceReplay = bytes.slice();
    const result = {world, replay:await window.digest(bytes),
      tagged:new TextDecoder().decode(bytes).includes('ReworkPoFV/1')};
    c._th09_network_end();
    if (!c._th09_room_return()) throw Error(probeError());
    return result;
  }, {enabled,samples});
}

async function playback(page, fixture, variant) {
  return page.evaluate(async ({fixture,variant,samples}) => {
    const c = window.core;
    if (!c._th09_room_preview(0)) throw Error(probeError());
    const bytes = fixture ? Uint8Array.from(fixture) : window.balanceReplay.slice();
    if (variant === 'unmarked') {
      const tag = new TextEncoder().encode('ReworkPoFV/1');
      const offset = bytes.findIndex((_,i)=>tag.every((v,j)=>bytes[i+j]===v));
      if (offset < 0) throw Error('Missing replay rule tag');
      bytes[offset] = 0;
    }
    c.HEAPU8.set(bytes,c._th09_import_buffer(bytes.length));
    if (!c._th09_probe_replay(bytes.length,9)) throw Error('Replay import: '+probeError());
    const world = await window.traceWorld(samples,frame=>{
      if (!c._th09_game_tick(0)) throw Error('Replay '+variant+' frame '+frame+': '+probeError());
    });
    if (!c._th09_room_return()) throw Error(probeError());
    return world;
  }, {fixture,variant,samples});
}

async function spectate(page, enabled) {
  return page.evaluate(async ({enabled,samples}) => {
    const c=window.core;
    if (!c._th09_room_preview(0) || !c._th09_spectator_prepare()) throw Error(probeError());
    // Self-contained initializer recorded by the room, including the two character selections.
    const begin=new Uint8Array(78);
    new DataView(begin.buffer).setUint16(0,12345,true);
    begin.set([enabled?3:1,3,5,10,10,10,0,0,0,0,1,0],50);
    c.HEAPU8.set(begin,c._th09_spectator_begin_buffer());
    if (!c._th09_spectator_restart(0,begin.length,1)) throw Error('Spectator restart: '+probeError());
    for (let frame=0;frame<samples+90;++frame) {
      if (!c._th09_spectator_feed(frame,5,5,0,0,0,0,0,0)) throw Error(probeError());
    }
    const world = await window.traceWorld(samples,frame=>{
      if (!c._th09_game_tick(0) || c._th09_spectator_frame()!==frame+1) throw Error('Spectator frame '+frame);
    });
    c._th09_spectator_end();
    if (!c._th09_room_return()) throw Error(probeError());
    return world;
  }, {enabled,samples});
}

async function handshake(page) {
  return page.evaluate(async () => {
    const iframe=document.createElement('iframe');
    iframe.src='/';
    const loaded=new Promise(done=>iframe.onload=done);
    document.body.appendChild(iframe);
    await loaded;
    const peers=[window,iframe.contentWindow];
    try {
      await peers[1].openProbe(5,10,2,3,true);
      for (const sameRules of [true,false]) {
        for (const [side,w] of peers.entries()) {
          const channel={readyState:'open',bufferedAmount:0,send:bytes=>{
            const remote=peers[1-side];
            remote.__eaglerPeerTransport.received.push(new remote.Uint8Array(bytes));
          }};
          w.__eaglerPeerTransport={route:'rtc',localPlayer:side,playerCount:2,received:[],receivedHead:0,
            peers:new Map([[1-side,{inputOpen:true,controlOpen:true,inputDc:channel,controlDc:channel}]])};
        }
        for (const [side,w] of peers.entries()) {
          const c=w.core;
          if (!c._th09_room_preview(0) || !c._th09_rework_pofv(+(side===0 || sameRules)) ||
              !c._th09_local_charge_priority(0) || !c._th09_adonis_configure(0) ||
              !c._th09_rollback_begin(12345,side,3,5,10,0x1234,0x5678,0x901,0)) throw Error(w.probeError());
        }
        let states=[];
        for(let attempt=0;attempt<100;++attempt) {
          states=peers.map(w=>w.core._th09_rollback_pump());
          if(states.includes(0) || states.every(x=>x===2)) break;
          await new Promise(done=>setTimeout(done,10));
        }
        if(sameRules ? !states.every(x=>x===2) : !states.includes(0)) throw Error('Ruleset handshake '+states);
        for(const w of peers) {
          w.core._th09_network_end();
          if(!w.core._th09_room_return()) throw Error(w.probeError());
        }
      }
    } finally { iframe.remove(); }
  });
}

async function matches(browser, directory, modes, fixture) {
  const host = await presentationServer(0,{artifactDirectory:directory});
  const page = await browser.newPage();
  try {
    await page.goto(host.url);
    await page.evaluate(async () => {
      await openProbe(5,10,2,3,true);
      window.digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
        v=>v.toString(16).padStart(2,'0')).join('');
      window.traceWorld = (count,advance) => {
        const width=48, trace=new Int32Array(count*width), c=window.core;
        for(let frame=0;frame<count;++frame) {
          advance(frame);
          const at=c._th09_probe_world()/4;
          trace.set(c.HEAP32.subarray(at,at+width),frame*width);
        }
        return window.digest(trace);
      };
      const dc = {readyState:'open',send(){}};
      globalThis.__eaglerPeerTransport = {route:'rtc',localPlayer:0,playerCount:2,received:[],receivedHead:0,
        peers:new Map([[1,{inputOpen:true,controlOpen:true,inputDc:dc,controlDc:dc}]])};
    });
    const results = [];
    for (const mode of modes) results.push(await play(page,mode));
    const legacy = await playback(page,fixture,'original');
    const spectator = await spectate(page,false);
    if (!modes.includes(true)) return {results,legacy,spectator};
    await page.evaluate(()=>{
      const c=window.core;
      for(let left=0;left<16;left+=2) {
        if(!c._th09_rework_pofv(1) || !c._th09_rollback_begin(12345,0,3,left,left+1,0x1234,0x5678,0x901,0) ||
           !c._th09_probe_rollback_step(1,1,0)) throw Error('Character pair '+left+': '+probeError());
        c._th09_network_end();
        if(!c._th09_room_return()) throw Error(probeError());
      }
    });
    const tagged = await playback(page,null,'tagged');
    const unmarked = await playback(page,null,'unmarked');
    assert.notEqual(tagged,unmarked,'Playback must select the rules from the replay');
    assert.notEqual(await spectate(page,true),spectator,'Spectator must use the rules recorded by the host');
    assert.equal(await spectate(page,false),spectator);
    await handshake(page);
    return {results,legacy,spectator};
  } finally {
    await page.close();
    host.netplay.close();
    await new Promise(done=>host.server.close(done));
  }
}

assert.ok(process.env.PC_BUILD && process.env.BASELINE_BUILD);
const browser = await require('puppeteer-core').launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE,
  protocolTimeout:600000,args:['--enable-unsafe-swiftshader']});
try {
  const fixture = Array.from(readFileSync(process.env.TH09_REPLAY_FILE));
  const old = await matches(browser,process.env.BASELINE_BUILD,[false,false,false],fixture);
  const current = await matches(browser,process.env.PC_BUILD,[false,true,false],fixture);
  const [baseline,baselineAgain,baselineThird] = old.results;
  const [vanilla,patched,vanillaAgain] = current.results;
  assert.equal(current.legacy,old.legacy,'Legacy replay diverged');
  assert.equal(current.spectator,old.spectator,'Vanilla spectator diverged');
  assert.deepEqual(vanilla,baseline);
  assert.notEqual(patched.world,baselineAgain.world);
  assert.equal(patched.tagged,true);
  assert.deepEqual(vanillaAgain,baselineThird);
  console.log(JSON.stringify({samples,characters:16,baseline,patched,vanillaAgain,legacy:current.legacy,spectator:current.spectator}));
} finally {
  await browser.close();
}
