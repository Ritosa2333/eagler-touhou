// Pass the installed multiplayer entry and th12.dat, th12.data, or an SDL data directory.
import {nativeRoom} from '../runtime/native-coop-room.mjs';

await nativeRoom({
    game: 'th12', runtime: 'th12mp',
    setup: () => ({args: ['--render-scale', '1'], env: {TH12_TEST_ROOM_TRACE:'1'}}),
    progress(line) {
        const match = /^TH12_ROOM_COMMITTED (\d+)$/.exec(line);
        if (match) return Number(match[1]);
    },
    spectatorProgress(line) {
        const match = /^TH12_ROOM_FRAME (\d+) 1$/.exec(line);
        if (match) return Number(match[1]);
    },
});
