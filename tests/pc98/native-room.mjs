// Usage: node tests/pc98/native-room.mjs <installed th0X-mp> <th0X.data>
import {basename} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const game=basename(process.argv[2]).replace(/-mp$/,'');
await nativeRoom({
    game,runtime:game+'mp',
    loadouts:process.env.PC98_THREE_SEATS?[0,0,0]:[0,0],
    setup:()=>({env:{EAGLER_PC98_ROOM_TRACE:'1'}}),
    gameArgs:[],
    restartProgress(line) {
        const row=/PC98_ROOM_RESTARTED (\d+)/.exec(line);
        if (row) return Number(row[1]);
    },
    spectatorProgress(line) {
        const row=/PC98_ROOM_WATCHED (\d+)/.exec(line);
        if (row) return Number(row[1]);
    },
    progress(line) {
        const row=/PC98_ROOM_COMMITTED (\d+)/.exec(line);
        if (row) return Number(row[1]);
    },
});
