import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decodeTh19Replay, encodeTh19Replay, th19StreamBegin, th19StreamEnd,
    th19StreamFrame} from '../../common/contracts/th19-recording.mjs';

const directory = mkdtempSync(join(tmpdir(), 'th19-对战-'));
try {
    const occupied = join(directory, 'th19_ud0000.rpy');
    const damaged = join(directory, 'TH19_UD0001.RPY');
    const config = {rules:[0,1,1,4,4,1,1,0,0], protocol:1, build:'a'.repeat(64),
        seed:98765, difficulty:2, characters:[3,12], delay:2, rollback:true};
    const frames = Array.from({length:120}, (_,frame)=>th19StreamFrame(frame,
        {keys:frame & 3, direct:1, x:frame / 16, y:-12.25},
        {keys:frame % 3 ? 1025 : 0, direct:0, x:0, y:0},
        {played:frame>=2, hash:frame===119 ? 0xedcba987 : null}));
    const payload = Buffer.concat(frames);
    const meta = {kind:'versus', build:config.build, config, seed:config.seed,
        frames:frames.length, startedAt:10, partial:false, names:['P1','P2']};
    const existing = encodeTh19Replay(meta, payload);
    writeFileSync(occupied, existing);
    writeFileSync(damaged, existing.subarray(0,18));
    const input = [th19StreamBegin(config), ...frames, th19StreamEnd(frames.length)];
    const before = Date.now();
    execFileSync(process.argv[2], [directory, damaged], {input:JSON.stringify(input.map(b=>[...b]))});
    const after = Date.now();
    assert.equal(readdirSync(directory).length,4);
    assert.deepEqual(readFileSync(occupied), Buffer.from(existing));
    assert.deepEqual(readFileSync(damaged), Buffer.from(existing.subarray(0,18)));
    for (const [name,partial] of [['th19_ud0002.rpy',true],['th19_ud0003.rpy',false]]) {
        const bytes = readFileSync(join(directory,name));
        const decoded = decodeTh19Replay(bytes);
        const {startedAt} = decoded.meta;
        assert.ok(startedAt>=before && startedAt<=after);
        assert.deepEqual(Buffer.from(decoded.payload), payload);
        assert.deepEqual(bytes, Buffer.from(encodeTh19Replay({...meta,startedAt,partial},payload)));
    }
    console.log('TH19 complete and partial recordings match the web codec byte for byte');
} finally {
    rmSync(directory,{recursive:true,force:true});
}
