// node tests/th10/native-room.mjs /path/to/installed/bin/th10-mp /path/to/th10.dat
import {join} from 'node:path';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

function confirmedFrame(line) {
    const match = /^TH10_ROOM_FRAME (\d+) (\d+)$/.exec(line);
    if (match && Number(match[2]) !== 0xffffffff)
        return Math.min(Number(match[1]),Number(match[2]));
}

await nativeRoom({
    game: 'th10', runtime: 'th10mp',
    setup: save => ({args: ['--frame-times',join(save,'gameplay.csv')]}),
    progress: confirmedFrame,
    spectatorProgress: confirmedFrame,
});
