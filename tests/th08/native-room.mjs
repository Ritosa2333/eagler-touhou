// node tests/th08/native-room.mjs /path/to/installed/bin/th08-mp /path/to/th08.dat
// NATIVE_ROOM_STALL=1 stops the third RTC seat and tests resume and a local waiting HUD exit.
// ROOM_RUNTIME_SETTLEMENT=1 additionally uses private Xvfb displays and xdotool.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const settlement=process.env.ROOM_RUNTIME_SETTLEMENT==='1' ? {
    difficulty:3,
    async finish({seat,save,tap,delay,returned}) {
        // The guest confirms with the launcher alias A → Z through the
        // ranking, statistics, replay prompt, slot and name. The host
        // keeps the default bindings and declines after the guest returns.
        for (let press=0;press<8 && !returned();++press) {
            await tap(seat===1 ? 'a' : press<2 ? 'z' : 'x');
            await delay(press===0 ? 4000 : 2000);
        }
        const replay=join(save,'replay','th8_01.rpyx');
        if (seat===1) assert.ok(statSync(replay).size>0,'guest replay was not saved');
        else assert.ok(!existsSync(replay),'host chose not to save');
    },
} : undefined;

const inputStall=process.env.NATIVE_ROOM_STALL==='1';
await nativeRoom({
    game: 'th08', runtime: 'th08mp', settlement,
    inputStall, stallRoute:'rtc',
    loadouts:inputStall ? [0,1,2] : settlement ? [0,1] : [0,0],
    setup(save,seat,spectator) {
        const env=settlement && seat===1 && !spectator ? {EAGLER_KEYBOARD:'0 1 4 29 0 0'} : {};
        return {args:['--frame-times',join(save,'gameplay.csv')],env};
    },
    checkSave(save) {
        const [header,...rows]=readFileSync(join(save,'gameplay.csv'),'utf8').trim().split(/\r?\n/);
        const columns=header.split(',');
        const frame=columns.indexOf('replay_frame'), work=columns.indexOf('work_ns');
        assert.ok(rows.some(row=>{
            const fields=row.split(',');
            return Number(fields[frame])>=120 && Number(fields[work])>0;
        }),'Missing room frame measurements during play');
    },
    progress(line) {
        const match = /TH08_ROOM_FRAME (\d+) 0/.exec(line);
        if (match) return Number(match[1]);
    },
    spectatorProgress(line) {
        const match = /TH08_ROOM_FRAME (\d+) 1/.exec(line);
        if (match) return Number(match[1]);
    },
});
