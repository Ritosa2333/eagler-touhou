// node tests/th17/native-room.mjs /path/to/installed/bin/th17-mp /path/to/th17.dat
// NATIVE_ROOM_STALL=1 exercises waiting, recovery and an explicit HUD exit.
// ROOM_RUNTIME_SETTLEMENT=1 plays until both local menus close independently.
// The RTC stall check uses Xvfb, xdotool and ImageMagick import.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

assert.equal(process.argv.length,4,'Expected the installed game and th17.dat');
const entry = resolve(process.argv[2]);
const cwd = mkdtempSync(join(tmpdir(),'th17-launch-'));
try {
    const env = {PATH:process.env.PATH, HOME:cwd, SDL_VIDEODRIVER:'th17-fixture-disabled', SDL_AUDIODRIVER:'dummy'};
    const generation = execFileSync(entry,['--room-generation'],{cwd,env,encoding:'utf8'}).trim();
    const room = {runtimeGeneration:generation,seats:[{loadout:0},{loadout:8}],difficulty:1};
    function beforeVideo(overrides, expected) {
        const launch = {code:'8034',run:7,client:'fixture-player-1',seat:1,
            gameplay:'ws://127.0.0.1:1/?room=th17mp-8034&run=7&player=1',room,...overrides};
        const result = spawnSync(entry,['--launcher-room'],{
            cwd,env,encoding:'utf8',input:JSON.stringify(launch)+'\n',timeout:10000,
        });
        assert.ifError(result.error);
        assert.equal(result.status,1,result.stderr);
        assert.match(result.stderr,expected);
    }
    beforeVideo({room:{...room,runtimeGeneration:'stale'}},/requires the prepared Runtime generation/);
    beforeVideo({seat:2},/Invalid cooperative room parameter/);
    beforeVideo({room:{...room,seats:[{loadout:0},{loadout:9}]}},/Invalid th17 room loadout/);
    beforeVideo({room:{...room,adonisMode:1,inputDelayAuto:true}},/Invalid th17 room timing/);
    beforeVideo({spectator:true,seat:null,gameplay:'ws://127.0.0.1:1/?room=th17mp-8034&run=7&spectator=fixture-player-1',
        room:{...room,seats:[...room.seats,{loadout:4}],adonisMode:1,inputDelay:3,
            challengeMode:true,challengeKeepBullets:true}},/th17-fixture-disabled/);
} finally {
    rmSync(cwd,{recursive:true,force:true});
}

await nativeRoom({
    game:'th17', runtime:'th17mp',
    inputStall:process.env.NATIVE_ROOM_STALL==='1', stallRoute:'rtc',
    settlement:process.env.ROOM_RUNTIME_SETTLEMENT==='1' ? {
        difficulty:3,
        async finish({seat,save,frames,tap,delay,returned}) {
            const directory = join(save,'replay');
            const replays = readdirSync(directory).filter(file=>/^th17mp_\d\d\.rpy$/.test(file))
                .map(file=>readFileSync(join(directory,file)));
            assert.ok(replays.some(data=>data.toString('ascii',0,8)==='EAGLRPY1' &&
                data[20]===2 && data[21]===seat && data.readUInt32LE(32)===frames),
                'Expected a complete replay for this seat');
            for (let n=0; n<12 && !returned(); ++n) {
                await tap('z');
                await delay(350);
            }
        },
    } : undefined,
    setup:()=>({args:['--render-scale','1'],env:{TH17_TEST_ROOM_TRACE:'1'}}),
    progress(line) {
        const row = /^TH17_ROOM_FRAME (\d+) (\d+) /.exec(line);
        if (row) return Math.min(Number(row[1]),Number(row[2]));
    },
});
