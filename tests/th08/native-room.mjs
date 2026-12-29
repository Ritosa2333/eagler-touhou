// node tests/th08/native-room.mjs /path/to/installed/bin/th08-mp /path/to/th08.dat
import {nativeRoom} from '../runtime/native-coop-room.mjs';

await nativeRoom({
    game: 'th08', runtime: 'th08mp',
    setup: () => ({env: {TH08_TEST_ROOM_TRACE:'1'}}),
    progress(line) {
        const match = /TH08_ROOM_FRAME (\d+) 0/.exec(line);
        if (match) return Number(match[1]);
    },
    spectatorProgress(line) {
        const match = /TH08_ROOM_FRAME (\d+) 1/.exec(line);
        if (match) return Number(match[1]);
    },
});
