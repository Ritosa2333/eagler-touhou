import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Both seats own independent catalogs. One has room for a single recording,
// the other cannot save automatically until a player frees a slot.
export function roomRecordingCheck(save,runtime,seat) {
    const folder = join(save,'replay');
    const name = slot => runtime + '_' + String(slot).padStart(2,'0') + '.rpy';
    const previous = new Map();
    const target = join(folder,name(74));
    let expected = seat === 0, warned = false;
    mkdirSync(folder);
    for (let n=1; n<=99; ++n) {
        if (expected && n===74) continue;
        let file = name(n);
        if (expected && n===1) file = file.toUpperCase();
        if (expected && n===2) file += 'x';
        // Another writer's in-progress snapshot must also be left alone.
        if (expected && n===3) file += '.tmp';
        previous.set(file,Buffer.from('previous recording '+n));
        writeFileSync(join(folder,file),previous.get(file));
    }

    function verify(frames) {
        assert.equal(warned,seat===1,'Expected a full-slot warning only on the affected seat');
        assert.equal(readdirSync(folder).length,previous.size+Number(expected));
        for (const [file,bytes] of previous)
            assert.deepEqual(readFileSync(join(folder,file)),bytes,file+' was overwritten');
        if (!expected) return;
        const bytes = readFileSync(target);
        assert.equal(bytes.toString('ascii',0,8),'EAGLRPY1');
        assert.equal(bytes[20],2);
        assert.equal(bytes[21],seat);
        assert.ok(bytes.readUInt32LE(32)>0);
        if (frames) assert.equal(bytes.readUInt32LE(32),frames);
    }

    return {
        observe(line) { if (line.includes('01-99')) warned=true; },
        async results(frames,tap,wait) {
            verify(frames);
            if (expected) return;
            unlinkSync(target);
            previous.delete(name(74));
            expected=true;
            await tap('F7');
            await wait(()=>existsSync(target),'recording after freeing a slot');
            verify(frames);
        },
        verify,
    };
}
