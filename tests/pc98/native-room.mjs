// Usage: node tests/pc98/native-room.mjs <installed th0X-mp> <th0X.data>
import {basename} from 'node:path';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const game=basename(process.argv[2]).replace(/-mp$/,'');
const disk=game==='th04';
const diskRoot=process.env.PC98_TH04_DISKS;
// DOSBox boots the guest before its cooperative stage runs. Exercise a
// full stage prefix, including on the second run and late observer.
const observed=frame=>disk&&frame<360?undefined:frame;
const checksums=new Map();
await nativeRoom({
    game,runtime:game+'mp',
    challengeMode:disk?process.env.PC98_TEST_CHALLENGE==='1':undefined,
    loadouts:process.env.PC98_THREE_SEATS?[0,0,0]:[0,0],
    setup:()=>({env:{EAGLER_PC98_ROOM_TRACE:'1'}}),
    gameArgs:disk&&diskRoot?['--content',diskRoot,'--language','zh']:[],
    gameplayTimeout:disk?90000:30000,
    checkSave:disk?save=>{
        for (const name of ['MIKO.CFG','GENSOU.SCR']) assert.equal(existsSync(save+'/'+name),false);
    }:undefined,
    restartProgress(line) {
        const row=/PC98_ROOM_RESTARTED (\d+)/.exec(line);
        if (row) return Number(row[1]);
    },
    spectatorProgress(line) {
        const row=/PC98_ROOM_WATCHED (\d+)/.exec(line);
        if (row) return observed(Number(row[1]));
    },
    progress(line) {
        const row=/PC98_ROOM_COMMITTED (\d+) corrections=(\d+) hash=(\d+)/.exec(line);
        if (!row) return;
        const frame=Number(row[1]);
        if (disk && frame>=240) {
            assert.equal(Number(row[2]),0);
            const hash=Number(row[3]);
            assert.ok(hash,'TH04 has not reached its live stage at '+frame);
            if (checksums.has(frame)) assert.equal(hash,checksums.get(frame),'TH04 divergence at '+frame);
            checksums.set(frame,hash);
        }
        return observed(frame);
    },
});
if (disk) assert.ok(checksums.size>=5,'missing TH04 guest state checks');
