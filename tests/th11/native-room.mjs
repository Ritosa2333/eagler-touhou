// node tests/th11/native-room.mjs /path/to/installed/bin/th11-mp /path/to/th11.dat
// ROOM_RUNTIME_SETTLEMENT=1 uses Xvfb and xdotool. NATIVE_ROOM_STALL=1
// also needs ImageMagick import to check the pressed RTC waiting button.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

assert.equal(process.argv.length,4,'Expected the installed game and th11.dat');
const entry = resolve(process.argv[2]);
const cwd = mkdtempSync(join(tmpdir(),'th11-launch-'));
try {
    const env = {PATH:process.env.PATH, HOME:cwd, SDL_VIDEODRIVER:'th11-fixture-disabled', SDL_AUDIODRIVER:'dummy'};
    const generation = execFileSync(entry,['--room-generation'],{cwd,env,encoding:'utf8'}).trim();
    const room = {runtimeGeneration:generation,seats:[{loadout:0},{loadout:5}],difficulty:1};
    function beforeVideo(overrides, expected) {
        const launch = {code:'8034',run:7,client:'fixture-player-1',seat:1,
            gameplay:'ws://127.0.0.1:1/?room=th11mp-8034&run=7&player=1',room,...overrides};
        const result = spawnSync(entry,['--content',dirname(entry),'--save',cwd,'--launcher-room'],{
            cwd,env,encoding:'utf8',input:JSON.stringify(launch)+'\n',timeout:10000,
        });
        assert.ifError(result.error);
        assert.equal(result.status,1,result.stderr);
        assert.match(result.stderr,expected);
    }
    beforeVideo({room:{...room,runtimeGeneration:'stale'}},/requires the prepared Runtime generation/);
    beforeVideo({room:{...room,seats:[{loadout:0},{loadout:6}]}},/Invalid th11 room gameplay settings/);
    beforeVideo({room:{...room,adonisMode:2,predictionReserve:0}},/Invalid th11 room gameplay settings/);
    beforeVideo({room:{...room,adonisMode:2,inputDelayAuto:true,inputDelay:1}},/Invalid th11 room gameplay settings/);
    beforeVideo({room:{...room,adonisMode:2,inputDelay:4,predictionReserve:1}},/th11-fixture-disabled/);
    beforeVideo({spectator:true,seat:null,gameplay:'ws://127.0.0.1:1/?room=th11mp-8034&run=7&spectator=fixture-player-1',
        room:{...room,seats:[...room.seats,{loadout:2}],adonisMode:1,inputDelayAuto:true,
            challengeMode:true,challengeKeepBullets:true}},/th11-fixture-disabled/);
} finally {
    rmSync(cwd,{recursive:true,force:true});
}

await nativeRoom({
    game:'th11', runtime:'th11mp',
    inputStall:process.env.NATIVE_ROOM_STALL==='1', stallRoute:'rtc',
    settlement:process.env.ROOM_RUNTIME_SETTLEMENT==='1' ? {
        difficulty:3,
        async finish({seat,save,frames,tap,delay,returned}) {
            const directory = join(save,'replay');
            const files = readdirSync(directory).filter(name=>/^th11_\d{2}\.rpy$/.test(name));
            assert.equal(files.length,1,'Expected one automatic replay');
            const replay = readFileSync(join(directory,files[0]));
            assert.equal(replay.toString('ascii',0,8),'EAGLRPY1');
            assert.equal(replay[20],2);
            assert.equal(replay[21],seat);
            assert.equal(replay.readUInt32LE(32),frames);
            // Allow eight characters and OK if the name entry screen opens.
            for (let n=0; n<12 && !returned(); ++n) {
                await tap('z');
                await delay(350);
            }
        },
    } : undefined,
    setup:save=>({args:['--frame-times',join(save,'gameplay.csv')]}),
    progress(line) {
        const match = /^TH11_ROOM_FRAME (\d+) (\d+)$/.exec(line);
        if (match && Number(match[2])!==0xffffffff)
            return Math.min(Number(match[1]),Number(match[2]));
    },
});
