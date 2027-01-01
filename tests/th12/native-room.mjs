// Pass the installed multiplayer entry and th12.dat, th12.data, or an SDL data directory.
// NATIVE_ROOM_STALL=1 pauses the third seat twice, first to resume and then to
// confirm leaving from the second seat's local HUD.
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const inputStall=process.env.NATIVE_ROOM_STALL==='1';
await nativeRoom({
    game: 'th12', runtime: 'th12mp', inputStall, stallRoute:'rtc',
    loadouts:inputStall ? [0,1,2] : [0,0],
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
