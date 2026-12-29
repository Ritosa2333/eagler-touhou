// Linux, Xvfb, xdotool, local relay dependencies and the user's own archive.
// node tests/th19/native-room.mjs /path/to/installed/bin/th19-mp /path/to/th19.dat
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {decodeTh19Replay, TH19_FRAME_BYTES} from '../../common/contracts/th19-recording.mjs';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const displays = [];
const servers = [];
async function startDisplay() {
    const server = spawn('Xvfb',['-displayfd','1','-nolisten','tcp','-screen','0','1024x768x24'],
        {stdio:['ignore','pipe','inherit']});
    servers.push(server);
    const [data] = await Promise.race([
        once(server.stdout,'data',{signal:AbortSignal.timeout(10000)}),
        once(server,'error').then(([error])=>{throw error;}),
    ]);
    const number = data.toString().trim();
    assert.match(number,/^\d+$/);
    displays.push({name:':'+number, focused:false});
}
function confirm() {
    for (const display of displays) {
        const run = args=>spawnSync('xdotool',args,{encoding:'utf8',timeout:2500,
            env:{...process.env,DISPLAY:display.name}});
        const result = run(['search','--onlyvisible','--name','^Touhou 19$']);
        if (result.status!==0) continue;
        const window = result.stdout.trim().split('\n')[0];
        if (!display.focused) {
            display.focused = run(['windowfocus',window,'windowsize',window,'480','360']).status===0;
        }
        if (display.focused) run(['key','--delay','140','Return','z']);
    }
}

let timer;
try {
    assert.equal(spawnSync('xdotool',['version']).status,0,'xdotool is required');
    await startDisplay();
    await startDisplay();
    for (const exitSeat of [1, 0]) {
        let recording;
        for (const display of displays) display.focused = false;
        // Character selection starts after both processes finish loading. Use real
        // keyboard events on private displays until a confirmed battle frame arrives.
        timer = setInterval(confirm,1300);
        await nativeRoom({
            game:'th19',exitSeat,runtime:'th19mp',loadouts:[0,1],gameArgs:['--no-vsync'],gameplayTimeout:180000,
            setup(_save,seat,spectator) {
                const env = {SDL_LOGGING:'app=debug',LP_NUM_THREADS:'1'};
                if (!spectator) Object.assign(env,{SDL_VIDEODRIVER:'x11',DISPLAY:displays[seat].name});
                return {env};
            },
            checkSave(save) {
                const directory = join(save,'replay');
                assert.deepEqual(readdirSync(directory),['th19_ud0000.rpy']);
                const {meta,payload} = decodeTh19Replay(readFileSync(join(directory,'th19_ud0000.rpy')));
                assert.equal(meta.partial,true);
                assert.deepEqual(meta.names,['P1','P2']);
                assert.ok(meta.frames>=120);
                const prefix = payload.subarray(0,120*TH19_FRAME_BYTES);
                if (recording) assert.deepEqual(prefix,recording);
                recording = prefix;
            },
            progress(line) {
                const match = /\bTH19_ROOM_FRAME player (\d+)$/.exec(line);
                if (match) {
                    if (process.env.EAGLER_ROOM_VERBOSE) console.log(line);
                    clearInterval(timer);
                    return Number(match[1]);
                }
            },
            spectatorProgress(line) {
                const match = /\bTH19_ROOM_FRAME observer (\d+)$/.exec(line);
                // The first gameplay hash is checked at frame 120.
                if (match && process.env.EAGLER_ROOM_VERBOSE) console.log(line);
                if (match && Number(match[1])>=120) return Number(match[1]);
            },
        });
    }
} finally {
    clearInterval(timer);
    for (const server of servers) server.kill();
}
