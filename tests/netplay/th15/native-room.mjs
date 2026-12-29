// node tests/netplay/th15/native-room.mjs /path/to/installed/bin/th15-mp /path/to/th15.dat
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nativeRoom} from '../../runtime/native-coop-room.mjs';

assert.equal(process.argv.length,4,'Expected the installed game and th15.dat');
const entry = resolve(process.argv[2]);
const cwd = mkdtempSync(join(tmpdir(),'th15-launch-'));
try {
    const env = {PATH:process.env.PATH, HOME:cwd, SDL_VIDEODRIVER:'th15-fixture-disabled', SDL_AUDIODRIVER:'dummy'};
    const generation = execFileSync(entry,['--room-generation'],{cwd,env,encoding:'utf8'}).trim();
    const room = {runtimeGeneration:generation,seats:[{loadout:0},{loadout:3}],difficulty:1};
    function beforeVideo(overrides, expected) {
        const launch = {code:'8034',run:7,client:'fixture-player-1',seat:1,
            gameplay:'ws://127.0.0.1:1/?room=th15mp-8034&run=7&player=1',room,...overrides};
        const result = spawnSync(entry,['--launcher-room'],{
            cwd,env,encoding:'utf8',input:JSON.stringify(launch)+'\n',timeout:10000,
        });
        assert.ifError(result.error);
        assert.equal(result.status,1,result.stderr);
        assert.match(result.stderr,expected);
    }
    for (const threshold of [0,250000,1125000,5250000])
        beforeVideo({room:{...room,chapterThreshold:threshold}},/Invalid th15 room chapter threshold/);
    beforeVideo({room:{...room,adonisMode:2,predictionReserve:0}},/Invalid th15 room gameplay settings/);
    beforeVideo({room:{...room,adonisMode:2,inputDelayAuto:true,inputDelay:1}},/Invalid th15 room gameplay settings/);
    beforeVideo({room:{...room,seats:[{loadout:0},{loadout:4}]}},/Invalid th15 room gameplay settings/);
    beforeVideo({room:{...room,adonisMode:2,inputDelay:4,chapterThreshold:500000,predictionReserve:1}},
        /th15-fixture-disabled/);
    beforeVideo({spectator:true,seat:null,gameplay:'ws://127.0.0.1:1/?room=th15mp-8034&run=7&spectator=fixture-player-1',
        room:{...room,seats:[...room.seats,{loadout:2}],adonisMode:1,inputDelayAuto:true,
            chapterThreshold:5000000,spectatorCount:1,
            challengeMode:true,challengeKeepBullets:true}},/th15-fixture-disabled/);
} finally {
    rmSync(cwd,{recursive:true,force:true});
}

for (const loadouts of [[0,0],[0,1,2]]) await nativeRoom({
    game:'th15', runtime:'th15mp', loadouts,
    // NATIVE_ROOM_STALL=1 adds waiting, recovery and an explicit exit to the two-seat run.
    // The RTC stall check uses Xvfb, xdotool and ImageMagick import.
    inputStall:loadouts.length===2 && process.env.NATIVE_ROOM_STALL==='1', stallRoute:'rtc',
    setup:save=>({args:['--render-scale','1','--frame-times',join(save,'gameplay.csv')]}),
    progress(line) {
        const row = /^TH15_ROOM_FRAME (\d+) (\d+) /.exec(line);
        if (row && Number(row[2])!==0xffffffff) return Math.min(Number(row[1]),Number(row[2]));
    },
    // ROOM_RUNTIME_SETTLEMENT=1 exercises both local Game Over menus under Xvfb.
    settlement:loadouts.length===2 && process.env.ROOM_RUNTIME_SETTLEMENT==='1' ? {
        difficulty:1,
        async finish({seat,save,frames,tap,delay,returned}) {
            const replay = readFileSync(join(save,'replay','th15mp_01.rpy'));
            assert.equal(replay.toString('ascii',0,8),'EAGLRPY1');
            assert.equal(replay[20],2);
            assert.equal(replay[21],seat);
            assert.equal(replay.readUInt32LE(32),frames);
            // A qualifying score opens the eight-letter name editor before Return.
            for (let n=0; n<12 && !returned(); ++n) {
                await tap('z');
                await delay(350);
            }
        },
    } : undefined,
    checkSave(save) {
        assert.ok(statSync(join(save,'replay','th15mp_01.rpy')).size>0);
    },
});
