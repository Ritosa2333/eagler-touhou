// node tests/th10/native-room.mjs /path/to/installed/bin/th10-mp /path/to/th10.dat
// ROOM_RUNTIME_SETTLEMENT=1 plays to a natural Game Over and exits through both menus.
// NATIVE_ROOM_STALL=1 adds two real process pauses and an Xvfb + xdotool HUD exit.
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const exitMenus = new Map();
function confirmedFrame(line, seat) {
    const menu = /^TH10_ROOM_EXIT_MENU (\d+) (\d+)$/.exec(line);
    if (menu) exitMenus.set(seat, {frame:Number(menu[1]), selected:Number(menu[2])});
    const match = /^TH10_ROOM_FRAME (\d+) (\d+)$/.exec(line);
    if (match && Number(match[2]) !== 0xffffffff)
        return Math.min(Number(match[1]),Number(match[2]));
}

const started = new Map();
await nativeRoom({
    game: 'th10', runtime: 'th10mp', inputStall:process.env.NATIVE_ROOM_STALL==='1',
    // SDL offscreen can report a synchronized swap without ever waiting.
    // Use the desktop software pacer so idle callbacks cannot flood the trace.
    gameArgs: ['--limit-presentation-to-60','--no-vsync'],
    setup(save) {
        started.set(save,performance.now());
        return {args: ['--frame-times',join(save,'gameplay.csv')]};
    },
    checkSave(save) {
        const csv = join(save,'gameplay.csv');
        const maxRows = 1 + Math.ceil((performance.now()-started.get(save))*60/1000);
        // Bound the read first. A busy loop used to produce hundreds of MB.
        assert.ok(statSync(csv).size <= (maxRows+1)*64, 'Unpaced frame-time trace');
        const rows = readFileSync(csv,'utf8').trimEnd().split('\n').slice(1);
        assert.ok(rows.length <= maxRows, rows.length+' callbacks exceeded the 60 Hz limit of '+maxRows);
        assert.ok(rows.some(row=>row.split(',')[3]==='1'), 'Expected active gameplay');
    },
    settlement: process.env.ROOM_RUNTIME_SETTLEMENT==='1' ? {
        difficulty: 1,
        async finish({seat, tap, delay, returned}) {
            await tap('z');
            for (let i=0; i<100 && !exitMenus.has(seat) && !returned(); ++i) await delay(100);
            const menu = exitMenus.get(seat);
            assert.ok(menu && menu.frame > 0 && menu.frame < 0xffffffff && menu.selected === 2, 'Expected the local results menu');
            assert.ok(!returned(), 'Player left before confirming Exit');
            if (exitMenus.size === 2) assert.deepEqual(exitMenus.get(0),exitMenus.get(1));
            await tap('z');
        },
    } : undefined,
    progress: confirmedFrame,
    spectatorProgress: confirmedFrame,
});
