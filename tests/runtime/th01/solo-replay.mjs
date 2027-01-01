import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {ConfirmedTape, VERSION, digest, encodeTape, fingerprint} from '../../../ports/th01/web/replay/tape.js';
import {GAME, SOURCE_PATHS} from '../../../ports/th01/web/replay/profile.js';
import {NativeLocalSimulation, localExportFacade, nativeLocalOpening} from '../../../ports/th01/web/replay/native-local-core.js';
import {applyStage} from '../../../ports/th01/web/stage-select.js';

// Record browser commands and checksums from an isolated core with a new score
// table. Hold Z from the stage entrance through the first natural game over.
const web = new URL('../../../ports/th01/web/', import.meta.url);
const hashes = {};
for (const path of SOURCE_PATHS) hashes[path] = await digest(readFileSync(new URL('replay/' + path, web)));
const {instance} = await WebAssembly.instantiate(readFileSync(new URL('game.wasm', web)));
const raw = instance.exports;
const settings = {players:1, count:1, rank:3, lifeCompensation:true, startStage:'s1'};
const tape = new ConfirmedTape({
    version:VERSION, game:GAME, adapter:'native-local/1', settings, players:1, hostSlot:0,
    tickMs:440/24830*1000, identity:await fingerprint(SOURCE_PATHS, hashes), opening:nativeLocalOpening(raw)
});
const simulation = new NativeLocalSimulation(raw, settings, 0);
const core = localExportFacade(raw, command => {
    simulation.consumed();
    const checksum = simulation.checksum();
    tape.stage(simulation.frame-1, {inputs:[command], offlineMask:0,
        proof:JSON.stringify(checksum), hash:simulation.frame%120===0 ? checksum : null});
    tape.confirm(simulation.frame);
});
const scores = new Uint8Array(raw.memory.buffer, raw.th_score_data(), raw.th_score_size()).slice();
core.th_init(1, 1, 0x12345678, 1);
core.th_set_difficulty(settings.rank);
new Uint8Array(raw.memory.buffer, raw.th_score_data(), scores.length).set(scores);
core.th_score_load(scores.length);
applyStage(core, settings.startStage);
core.th_debug_invincible(0);
core.th_set_pause_overlay(0);
core.th_set_bomb_reduced_flash(1);
for (let i=0; i<3000 && raw.th_get(0,0)!==3; ++i) core.th_step(4,0,0);
assert.equal(raw.th_get(0,0), 3);
tape.finish('game-over');
const recorded = tape.snapshot();
const bytes = Buffer.from(await (await encodeTape(recorded)).arrayBuffer());
const folder = mkdtempSync(join(tmpdir(), 'th01-replay-'));
const run = data => {
    writeFileSync(join(folder, 'solo.th01r'), data);
    const child = spawnSync(process.argv[2], ['solo.th01r'], {cwd:folder, encoding:'utf8', windowsHide:true});
    assert.equal(child.error, undefined);
    assert.equal(child.signal, null);
    return child;
};
try {
    const valid = run(bytes);
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(valid.stdout.trim(), [tape.length, simulation.checksum().hash, 3, raw.th_get(2,0)].join(' '));

    // The pre-ordinaryFrame launcher recorded the same native commands.
    const legacy = structuredClone(recorded);
    legacy.header.identity = await fingerprint(SOURCE_PATHS, {...hashes,
        '../app.js':'6ab54af8ea21c2dc5bda9e6fc1608caef2dea21481ca12a7e88185c3a7364b37'});
    const restored = run(Buffer.from(await (await encodeTape(legacy)).arrayBuffer()));
    assert.equal(restored.status, 0, restored.stderr);
    assert.equal(restored.stdout, valid.stdout);

    assert.equal(run(bytes.subarray(0,71)).status, 1);
    const corrupt = Buffer.from(bytes);
    corrupt[corrupt.length-1] ^= 1;
    assert.equal(run(corrupt).status, 1);
    for (const [label, change] of Object.entries({
        identity: t => { t.header.identity = '0'.repeat(64); },
        core: t => { t.header.opening.core = '0'.repeat(64); },
        opening: t => { t.header.opening.scores = 'AAAA'; },
        multiplayer: t => { t.header.players = 2; },
        command: t => { t.rows[10].inputs[0].name = 'th_render'; },
        arity: t => { t.rows[11].inputs[0].args.pop(); },
        range: t => { t.rows[12].inputs[0].args[0] = 2**32; },
        touch: t => { t.rows[12].inputs[0].args[0] = -2147483648; },
        extra: t => { t.rows[12].inputs[0].args[0] = 64; },
        stock: t => { t.rows[0].inputs[0].args[0] = 2; },
        score: t => { t.rows[2].inputs[0].scores = '!!!!'; },
        checkpoint: t => { t.rows[119].hash.hash = '00000000'; },
        finalProof: t => { t.rows.at(-1).proof = t.rows[0].proof; },
        simulation: t => { t.rows.at(-1).proof = t.rows.at(-1).proof.replace(/"hash":"[a-f0-9]+"/, '"hash":"00000000"'); },
        reason: t => { t.end.reason = 'clear'; },
        length: t => { t.end.frame--; },
    })) {
        const invalid = structuredClone(recorded);
        change(invalid);
        // Recompute the outer digest so the test reaches the indicated check.
        const gzip = gzipSync(JSON.stringify(invalid));
        const file = Buffer.concat([Buffer.from('P98TAPE1' + await digest(gzip)), gzip]);
        assert.equal(run(file).status, 1, label);
    }
    assert.deepEqual(readdirSync(folder), ['solo.th01r']);
} finally {
    rmSync(folder, {recursive:true, force:true});
}
