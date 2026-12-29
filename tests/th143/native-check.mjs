import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {decodeScenePreview} from '../../ports/th143/web/scene-preview-store.mjs';
import {decodeScore} from '../../ports/th143/web/score-codec.mjs';
import {decodeReplay} from '../../ports/th143/web/replay-codec.mjs';
import {readMotion} from '../../ports/th143/web/host-motion.mjs';

const [fixture, runtime] = process.argv.slice(2);
if (!fixture || !runtime) throw Error('Expected th143-native-test and installed runtime root');
const scratch = mkdtempSync(join(tmpdir(), 'th143-native-'));
const env = {...process.env, SDL_AUDIO_DRIVER:'dummy', LP_NUM_THREADS:'1'};
if (process.platform === 'linux') env.SDL_VIDEO_DRIVER = 'offscreen';
try {
    const bin = resolve(runtime, 'bin');
    if (process.platform === 'win32') {
        // The isolated check executable lives outside the installed DLL directory.
        env.PATH = bin + ';' + process.env.PATH;
        env.SDL_OPENGL_ES_DRIVER = '1';
    }
    const score = join(scratch, 'scoreth143.dat');
    execFileSync(resolve(fixture), [join(bin, 'fonts/codepages.bin'), score],
        {cwd:scratch, env, stdio:'inherit', timeout:30000});
    assert.deepEqual(decodeScore(readFileSync(score)).records['01-01'], [1,0,123,0]);
    const preview = readFileSync(join(score + '.previews', 'sc01_01.dat'));
    const {rgba} = decodeScenePreview(preview,0,0);
    assert.deepEqual([...rgba.subarray(4*32,4*33)], [255,0,0,255]);
    assert.deepEqual([...rgba.subarray(4*255,4*256)], [0,0,255,255]);
    assert.throws(() => decodeScenePreview(preview,0,1), /Mismatched/);
    const replay = decodeReplay(readFileSync(score + '.rpyx'));
    assert.deepEqual([...readMotion(replay)], [[0,[42,120]]]);
    const archive = join(scratch, 'invalid.dat'), save = join(scratch, 'save');
    writeFileSync(archive, new Uint8Array(32));
    const entry = join(bin, process.platform === 'win32' ? 'th143.exe' : 'th143');
    const result = spawnSync(entry, ['--archive', archive, '--save', save, '--content', bin, '--no-music'],
        {cwd:scratch, env, encoding:'utf8', timeout:30000});
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /THA1/);
    assert.equal(existsSync(save), false);
    console.log('TH143 Web readback and installed invalid-archive rejection passed');
} finally {
    rmSync(scratch, {recursive:true, force:true});
}
