import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {Opening,openingAssets,logoPose,LOGO_FRAMES} from '../../ports/th01/web/opening.js';
import {PC98_FRAME,fadePixels,fadeStep,FADE_LEVELS} from '../../ports/th01/web/pc98-palette.mjs';
import {decodeGrp,importOpening,MISS_ASSET} from '../../ports/th01/scripts/original-opening.mjs';
import {drawGameOver,drawTitleWindow,gameOverPose,gameOverTicks,TITLE_WINDOW_TICKS,unpackMiss} from '../../ports/th01/web/scene-transition.js';
import {NativeSimulation} from '../../ports/th01/web/netplay/runtime-core.js';
import {captureNative,decodeNative,encodeNative,replicaBinary,restoreNative} from '../../ports/th01/web/replay/native-state.js';

const binary = await readFile(new URL('../../ports/th01/web/game.wasm',import.meta.url));
const INDEXED = 3892192, WIDTH = 640, HEIGHT = 400;
const settings = {players:2,count:1,rank:1,lifeCompensation:false,startStage:'normal'};
const native = async bytes => (await WebAssembly.instantiate(bytes ?? binary)).instance.exports;

test('the standalone TH01 palette module matches the shared browser source', async () => {
  const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const bundled = await read('../../ports/th01/web/pc98-palette.mjs');
  assert.equal(bundled.slice(bundled.indexOf('\n') + 1), await read('../../common/browser/pc98-palette.mjs'));
});

test('GRP importer expands a full-screen Pi repetition with the palette intact', () => {
  const stream = '101000' + '1'.repeat(16) + '0' + (128000-65536).toString(2).padStart(16,'0');
  const grp = Buffer.alloc(66 + Math.ceil(stream.length/8));
  grp.set([15,8,1],18);
  for(let i=0;i<stream.length;i++)if(stream[i]==='1')grp[66+(i>>3)]|=128>>(i&7);
  const {palette,pixels} = decodeGrp(grp);
  assert.deepEqual([...palette.subarray(0,3)],[15,8,1]);
  assert.equal(pixels.length,WIDTH*HEIGHT);
  assert.ok(pixels.every(color => color===0));
});

test('opening runs original logo patterns and waits for a fresh title input', () => {
  assert.deepEqual([49,50,55,60,65,110,155,160,165,170].map(t => logoPose(t).pattern),
    [-1,0,2,4,6,8,10,12,14,-1]);
  assert.deepEqual(logoPose(110).wave,{length:3,amplitude:80,phase:80});
  assert.equal(logoPose(180).tone,100);
  assert.equal(logoPose(LOGO_FRAMES - 1).tone,0);

  const asset = Buffer.alloc(8 + 8272 + 48 + WIDTH * HEIGHT);
  asset.write('TH01OP1');
  asset.set([0x30,0x50,0x70],8 + 32 + 3);
  asset[8 + 80] = 0x10;
  const decoded = openingAssets(asset);
  assert.deepEqual([...decoded.logoPalette.subarray(3,6)],[5,7,3]);
  assert.deepEqual([...decoded.patterns[0].subarray(0,2)],[1,0]);
  const draws = [];
  const context = {
    createImageData:() => ({data:new Uint8ClampedArray(WIDTH * HEIGHT * 4)}),
    putImageData:() => draws.push('image'),fillRect:() => draws.push('line'),
    fillText:text => draws.push(text),
  };
  const opening = new Opening(context,decoded,0), title = LOGO_FRAMES * 2 * PC98_FRAME;
  opening.render(55 * 2 * PC98_FRAME);
  assert.equal(opening.phase(title - 1),'logo');
  opening.render(title + 123 * PC98_FRAME);
  assert.deepEqual(draws.slice(-3),['image','line','line']);
  opening.render(title + 220 * PC98_FRAME);
  assert.equal(draws.at(-1),'ＨＩＴ　ＫＥＹ');
  asset[8+8272+3]=15;
  decoded.title[306*WIDTH+304]=1;
  assert.deepEqual([...opening.titleImage().data.subarray((306*WIDTH+304)*4,(306*WIDTH+304)*4+4)],[255,0,0,255],
    'the handoff uses bare title pixels without the HIT KEY text');
  opening.render(title + 275 * PC98_FRAME);
  assert.equal(draws.at(-1),'image');
  assert.equal(opening.press(title + 276 * PC98_FRAME),true);
  const skipped = new Opening(context,decoded,0);
  assert.equal(skipped.press(1000),false);
  assert.equal(skipped.press(1010),false,'repeat presses cannot skip through the logo fade');
  assert.equal(skipped.phase(1000 + 15 * PC98_FRAME),'logo');
  assert.equal(skipped.phase(1000 + 16 * PC98_FRAME),'title');
  assert.equal(skipped.press(1300),false);
  assert.equal(skipped.phase(1300),'hit-key');
  assert.equal(skipped.press(1310),true);
});

test('the title window opens vertically from the center before displaying native options', () => {
  // Give each background pixel a distinct color, making displaced scanlines visible to the test.
  const background = Uint32Array.from({length:WIDTH*HEIGHT},(_, i) => 0xff770000 + i);
  const result = new Uint32Array(WIDTH*HEIGHT);
  const left = 196, center = 320;
  drawTitleWindow(background,result,0);
  assert.deepEqual(result,background);
  for (const [tick,top,bottom] of [[2,305,320],[8,281,344],[TITLE_WINDOW_TICKS-1,245,380]]) {
    drawTitleWindow(background,result,tick);
    assert.equal(result[top*WIDTH+center],0xff2233dd);
    assert.equal(result[bottom*WIDTH+center],0xff2233dd);
    for (let i=0;i<result.length;++i) {
      const x=i%WIDTH,y=Math.floor(i/WIDTH);
      if (x<left||x>=444||y<top||y>bottom) assert.equal(result[i],background[i]);
      else assert.ok(result[i]===0xff000000||result[i]===0xff0011bb||result[i]===0xff2233dd);
    }
  }
  assert.equal(result[312*WIDTH+center],0xff000000,'no menu label is copied between the caps');
});

test('binary handoff uses PC-98 palette steps through black', () => {
  const source=Uint8ClampedArray.of(17,136,255,255), out=new Uint8ClampedArray(4);
  for (const [age,inward,expected] of [[0,false,[17,136,255,255]],
    [8,false,[0,0,119,255]],[15,false,[0,0,0,255]],[0,true,[0,0,0,255]],
    [8,true,[17,136,136,255]],[15,true,[17,136,255,255]]]) {
    fadePixels(source,out,fadeStep((age+.1)*PC98_FRAME),inward);
    assert.deepEqual([...out],expected);
  }
  assert.equal(fadeStep(FADE_LEVELS*PC98_FRAME),15);
});

test('last-life animation alternates scroll and sends five effects outward before Continue', () => {
  assert.equal(gameOverTicks.at(-1),30);
  assert.deepEqual(gameOverPose(0,304).effects,[[296,368],[296,360],[304,360],[312,360],[312,368]]);
  assert.equal(gameOverPose(1,304).scroll,8);
  assert.equal(gameOverPose(29,0).effects.length,3);
  assert.equal(gameOverPose(30,304),null);
  const source=new Uint32Array(WIDTH*HEIGHT), target=new Uint32Array(source.length);
  source[392*WIDTH]=17;
  const pose=gameOverPose(1,304), cels=Array.from({length:3},()=>new Uint8Array(1024).fill(15));
  cels[1][0]=1;cels[2][0]=2;
  drawGameOver(source,target,pose,{cels,palette:[0,123,456]});
  assert.equal(target[0],17);
  assert.equal(target[376*WIDTH+304],456);
  assert.equal(target[360*WIDTH+288],123);
});

test('original disc supplies two distinct miss effects and the fallen Reimu cel',
  {skip:!process.env.PC98_TH01_ORIGINAL_DISC},async () => {
    const art=unpackMiss((await importOpening(process.env.PC98_TH01_ORIGINAL_DISC)).get(MISS_ASSET));
    for (const cel of art.cels) {
      assert.ok(cel.includes(15));
      assert.ok(cel.some(color=>color!==15));
    }
    assert.notDeepEqual(art.cels[0],art.cels[1]);
    assert.notDeepEqual(art.cels[0],art.cels[2]);
  });

test('the pause palette uses the PC-98 four-bit DAC and preserves white', async () => {
  const c = await native();
  c.th_init(1,1,1,0);
  c.th_render();
  const indexed = new Uint8Array(c.memory.buffer,INDEXED,WIDTH * HEIGHT).slice();
  const rgb = new Uint8Array(c.memory.buffer,c.th_pixels(),WIDTH * HEIGHT * 4);
  const normal = rgb.slice();
  c.th_set_pause_overlay(1);
  c.th_render();
  assert.ok(indexed.includes(7));
  const checked = new Set();
  for (let p=0;p<indexed.length;++p) {
    const index=indexed[p];
    if (index>15||checked.has(index)) continue;
    checked.add(index);
    const offset = 4*p;
    for (let channel=0;channel<3;++channel) {
      const value=normal[offset+channel];
      assert.equal(rgb[offset+channel],index===7?value:Math.floor(Math.floor(value/17)*.4)*17,
        `color ${index} component ${channel}`);
    }
  }
  assert.ok(checked.size>4);
});

test('pause release freezes the room for 20 ticks and is restored for spectators', async () => {
  for (const quits of [false,true]) {
    const core = await native(await replicaBinary(binary));
    const sim = new NativeSimulation(core,settings,0);
    sim.reset();
    sim.step([0,128]);
    assert.equal(core.th_get(50,0),3);
    if(quits)sim.step([2,0]); // Quit is the right-hand option.
    sim.step([4,0]);
    assert.equal(core.th_get(50,0),0);
    const left = core.th_get(30,0);
    const saved = await decodeNative(await encodeNative(captureNative(sim,'pause')));
    for (let t=0;t<19;++t)sim.step([2,0]);
    assert.equal(core.th_get(30,0),left);
    assert.equal(core.th_get(50,0),0);
    sim.step([2,0]);
    assert.equal(core.th_get(30,0),left);
    assert.equal(core.th_get(50,0),quits?4:0);
    const expected = sim.checksum();
    restoreNative(sim,saved,'pause');
    for (let t=0;t<20;++t)sim.step([2,0]);
    assert.deepEqual(sim.checksum(),expected);
  }
});

test('ordinary stages open the bonus box from the center, then start the next entrance', async () => {
  const c = await native();
  c.th_init(1,1,1,0);
  c.th_stage_command(14,0,6,0,0,0);
  c.th_start_stage_entrance();
  for(let t=0;t<500&&c.th_get(117,0);t++)c.th_step(0,0,0);
  c.th_stage_command(15,0,0,0,0,0);
  c.th_render();
  const pixels = new Uint8Array(c.memory.buffer,INDEXED,WIDTH * HEIGHT);
  const before = pixels.slice();
  c.th_step(0,0,0);c.th_step(0,0,0);
  c.th_render();
  function changedRows() {
    return Array.from({length:280},(_, y) => y+40).filter(y => {
      let changed=0;
      for(let x=32;x<352;x++)if(pixels[y*WIDTH+x]!==before[y*WIDTH+x])changed++;
      return changed>=70;
    });
  }
  const early = changedRows();
  for(let i=0;i<26;++i)c.th_step(0,0,0);
  c.th_render();
  const expanded = changedRows();
  assert.ok(early.length>0 && expanded.length>early.length);
  assert.ok(expanded[0]<early[0] && expanded.at(-1)>early.at(-1));
  c.th_continue();
  assert.equal(c.th_get(27,0),7);
  assert.ok(c.th_get(117,0)>0);
});

test('Elis boss results push adjacent scanlines in opposite directions before stage 16', async () => {
  const c = await native();
  c.th_init(1,1,1,0);
  c.th_stage_command(14,0,15,0,0,0);
  c.th_debug_invincible(1);
  for(let frame=0;frame<2400&&c.th_get(0,0)!==2;++frame){
    if(frame%15===0)c.th_stage_command(20,0,99999,0,0,0);
    c.th_step(frame===0?4:0,0,0);
  }
  assert.equal(c.th_get(0,0),2);
  const frame = age => {
    const rowAge = 2577784;
    new DataView(c.memory.buffer).setInt32(rowAge,age,true);
    c.th_render();
    return new Uint8Array(c.memory.buffer,INDEXED,WIDTH * HEIGHT).slice();
  };
  const before = frame(49), partial = frame(54), pushed = frame(190);
  const first = partial.subarray(0,WIDTH);
  const second = partial.subarray(WIDTH,2*WIDTH);
  const shifted = (line,y,delta) => line.subarray(Math.max(0,delta),WIDTH+Math.min(0,delta))
    .every((v,x) => v===before[y*WIDTH+Math.max(0,-delta)+x]);
  assert.ok(shifted(first,0,64)&&shifted(second,1,-64) ||
    shifted(first,0,-64)&&shifted(second,1,64));
  assert.deepEqual(partial.subarray(24*WIDTH,25*WIDTH),before.subarray(24*WIDTH,25*WIDTH));
  assert.notDeepEqual(pushed.subarray(0,WIDTH),before.subarray(0,WIDTH));
  c.th_continue(); // Skip remaining point tally.
  c.th_continue();
  assert.equal(c.th_get(27,0),16);
});
