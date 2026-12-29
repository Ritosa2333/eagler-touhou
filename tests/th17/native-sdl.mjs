// node tests/th17/native-sdl.mjs /path/to/installed/bin/th17 /path/to/th17.dat
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';

assert.equal(process.platform, 'linux');
assert.equal(process.argv.length, 4, 'Expected the installed game and th17.dat');
const [entry, archive] = process.argv.slice(2).map(file => resolve(file));
const cwd = mkdtempSync(join(tmpdir(), 'th17-sdl-'));
const env = {
  PATH:process.env.PATH, HOME:cwd, XDG_RUNTIME_DIR:cwd, LP_NUM_THREADS:'2',
  SDL_AUDIODRIVER:'dummy', SDL_VIDEODRIVER:'offscreen',
  EAGLER_BGM_VOLUME:'49', EAGLER_SFX_VOLUME:'31', EAGLER_VOLUME_GLOBAL:'1',
};
const config = join(cwd,'touch.json');
const save = join(cwd,'save');
const controls = Object.fromEntries(['focus','fire','bomb','joystick','escape','restart','function','thpracTab','thpracMenu'].map(name => [name,{}]));
const profile = {custom:false,viewport:{x:0},controls};
const args = ['--content',dirname(entry),'--save',save,'--no-music','--no-vsync','--always-hitbox'];

function rejected(extra, status, message) {
  const exit = spawnSync(entry,[...args,...extra],{cwd,env,encoding:'utf8',timeout:15000});
  assert.ifError(exit.error);
  assert.equal(exit.status,status,exit.stderr);
  assert.match(exit.stderr,message);
}

try {
  writeFileSync(config, 'invalid');
  // Only use the disposable fixture as the timing output, even if the check regresses.
  rejected(['--archive',config,'--replay',config+'.rpy','--frame-times',config],2,/output refers to an input/);
  assert.equal(readFileSync(config,'utf8'),'invalid');
  rejected(['--touch-config',config],1,/Touch configuration/);
  rejected(['--font-map',config],1,/CP932/);
  rejected(['--archive',config+'.missing'],1,/selected TH17 archive/);
  writeFileSync(config,JSON.stringify({
    schema:'eagler-touhou/native-touch/1',enabled:true,locale:1,
    fontPrefix:resolve(import.meta.dirname,'../../native/assets/fonts/touch-sc'),
    options:{touchMovementMode:'touch-unlimited'},profiles:{portrait:profile,landscape:profile},
  }));
  for (const scale of [1,2]) {
    const child = spawn(entry,[...args,'--archive',archive,'--touch-config',config,'--render-scale',String(scale)],
      {cwd,env,stdio:['ignore','ignore','pipe']});
    let log = '', visible = false;
    const timer = setTimeout(()=>child.kill('SIGKILL'),30000);
    child.stderr.on('data',data=>{
      log+=data;
      if (!visible && log.includes('Native touch viewport=')) {
        visible = true;
        child.kill('SIGTERM'); // SDL posts a quit request.
      }
    });
    try {
      const [code] = await once(child,'close');
      assert.equal(code,0,log);
      assert.ok(visible,log);
    } finally { clearTimeout(timer); }
    const cfg = readFileSync(join(save,'th17.cfg'));
    assert.deepEqual([...cfg.subarray(0x22,0x24)],[49,31]);
    assert.ok(readFileSync(join(save,'scoreth17.dat')).length);
    console.log('TH17 touch, volume and save passed at render scale',scale);
  }
} finally {
  rmSync(cwd,{recursive:true,force:true});
}
