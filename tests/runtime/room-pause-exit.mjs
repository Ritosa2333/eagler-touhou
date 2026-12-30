// TH15 and TH17 finish the shared pause menu on a confirmed input. Slot
// selection after that frame is private and a spectator never enters it.
import assert from 'node:assert/strict';

export async function checkPauseExit(page, frames, game, viewerSerial) {
  const driver = game === 'th15' ? 1 : 0;
  const read = () => Promise.all(frames.map(frame => frame.evaluate(game => {
    const result = Module._th15_mp_result_status?.() >>> 2;
    const status = Module._th15_mp_status?.() >>> 2;
    const files = FS.readdir('/save/replay').filter(n => /\.rpyx?$/i.test(n));
    return {
      phase:Module['_'+game+'_phase'](), frame:globalThis.__eaglerNetplayLanFrame,
      confirmed:globalThis.__eaglerNetplayLanConfirmed, active:globalThis.__eaglerNetplayLanActive,
      menu:result && Module.HEAP32[result+1], retired:status && Module.HEAPU32[status+13],
      error:document.getElementById('error')?.textContent || globalThis.__eaglerNetplayFailed,
      files,
    };
  },game)));
  // Hold an edge in one browser task so a slow test driver cannot cause
  // menu auto-repeat. Use the local tick after the shared frame freezes.
  const tap = (actor,code,idle=8) => page.evaluate(async ({actor,code,idle,game}) => {
    const core = document.getElementById('p'+actor).contentWindow.Module;
    const tick = core['_'+game+'_frame'], phase = core['_'+game+'_phase'];
    const keyCode = {KeyZ:90,KeyX:88,Escape:27,ArrowUp:38,ArrowDown:40}[code];
    const edge = down => rpc(actor,'keyboard',{code,key:code.startsWith('Key')?code[3].toLowerCase():code,keyCode,location:0,down});
    const wait = async delta => {
      const start = tick(), end = performance.now()+30000;
      while(tick() < start+delta && phase() !== 0 && phase() !== 4){
        if(performance.now()>end)throw Error('Menu stopped on '+code);
        await new Promise(requestAnimationFrame);
      }
      return tick()-start;
    };
    await edge(true);
    try {
      if(await wait(3)>=26 && code.startsWith('Arrow'))throw Error('Menu key repeated');
    } finally { await edge(false); }
    await wait(idle);
  },{actor,code,idle,game});
  const back = async epoch => {
    // An exception inside a later animation-frame poll can leave Puppeteer
    // waiting until timeout. Return the event and report it in the test.
    const result = await page.waitForFunction(({epoch,serial}) => events.find(e=>
      e.epoch===epoch && (e.event==='error' || (e.event==='room-menu' && e.launchSerial===serial))),
      {timeout:90000},{epoch,serial:epoch===3?viewerSerial:1});
    try {
      const event = await result.jsonValue();
      assert.equal(event.event,'room-menu',JSON.stringify(event));
    } finally { await result.dispose(); }
  };
  const recording = async actor => Buffer.from(await frames[actor].evaluate(game => {
    const bytes = FS.readFile('/save/replay/'+game+'mp_01.rpy');
    const ptr = Module._malloc(bytes.length);
    if(!ptr)throw Error('Could not allocate replay');
    try {
      Module.HEAPU8.set(bytes,ptr);
      if(!Module['_'+game+'_mp_replay_validate'](ptr,bytes.length))throw Error('Invalid '+game+' recording');
    } finally { Module._free(ptr); }
    return Array.from(bytes);
  },game));
  const players = [0,1];
  const [start,guest] = await read();
  assert(start.phase===1 && guest.phase===1);
  await tap(0,'Escape',35);
  await tap(0,'ArrowDown');
  await tap(0,'ArrowDown');
  await tap(0,'KeyZ',42);
  await tap(driver,'KeyZ',35); // No
  const cancelled = await read();
  assert(players.every(i => {
    const p = cancelled[i];
    return p.phase===2 && p.active && !p.retired && p.frame>start.frame && (game!=='th15'||p.menu===6);
  }),JSON.stringify(cancelled));
  await tap(0,'KeyZ',42);
  await tap(driver,'ArrowUp');
  await tap(driver,'KeyZ',52); // Yes
  const settled = await read(), frame = settled[0].frame;
  const originals = await Promise.all(players.map(recording));
  for(const i of players){
    const p = settled[i];
    assert(!p.error && p.active && p.phase===2 && p.frame===frame,JSON.stringify(settled));
    if(game==='th15')assert(p.retired && p.menu===11 && p.confirmed!==0xffffffff && p.confirmed>=frame-1);
    else assert.equal(p.confirmed,frame);
    const bytes = originals[i];
    assert.equal(bytes[20],2);
    assert.equal(bytes[21],i);
    assert.equal(bytes.readUInt32LE(32),frame);
  }
  await tap(1,'KeyX',0);
  await Promise.all([back(2),back(3)]);
  const [host,departed,viewer] = await read();
  assert(host.phase===2 && host.active && host.frame===frame && !host.error);
  assert(!departed.error && departed.phase===0 && !departed.active);
  assert(!viewer.error && viewer.phase===0 && !viewer.active,JSON.stringify(viewer));
  assert.deepEqual(viewer.files,[]);
  await tap(0,'KeyX',0);
  await back(1);
  const returned = await read();
  assert(returned.every(p=>p.phase===0 && !p.active && !p.error),JSON.stringify(returned));
  assert.deepEqual(await Promise.all(players.map(recording)),originals);
  return {returnedToRoom:true,frame,driver,confirmed:settled.slice(0,2).map(p=>p.confirmed),spectatorFiles:0};
}
