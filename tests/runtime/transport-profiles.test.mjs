import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, resolve} from 'node:path';
import test from 'node:test';
import {runtimeGenerationScope} from '../../tools/ports/runtime-targets.mjs';
import {syncTransportProfiles} from '../../common/tools/transport-profiles.mjs';

function fixture(t) {
    const root = mkdtempSync(resolve(tmpdir(), 'transport-profiles-'));
    t.after(() => rmSync(root, {recursive: true, force: true}));
    const put = (name, text) => {
        const file = resolve(root, name);
        mkdirSync(dirname(file), {recursive: true});
        writeFileSync(file, text);
    };
    return {root, put};
}

test('transport profiles follow the multiplayer consumer even when its output directory is missing', t => {
    const {root, put} = fixture(t);
    const targets = [{game: 'th10', directory: 'ports/ordinary', variant: 'normal'},
        {game: 'th10', directory: 'ports/coop', variant: 'multiplayer'}];
    const file = resolve(root, 'ports/coop/netplay/NetplayTransportConfig.hpp');
    put('ports/coop/src/NetplayRuntime.hpp', '#include "../netplay/NetplayTransportConfig.hpp"\n');
    put('ports/coop/peer.cpp', '#include "netplay/NetplayTransportConfig.hpp"\n');
    const check = () => syncTransportProfiles(targets, {root, check: true});
    assert.throws(check, /th10\/multiplayer.*(peer\.cpp|NetplayRuntime\.hpp)/);
    assert.equal(existsSync(file), false);
    syncTransportProfiles(targets, {root});
    check();
    const generated = readFileSync(file, 'utf8');
    assert.match(generated, /Tag\[\] = "th10"/);
    assert.match(generated, /Profile\{Tag, Tag, "th10",\s*RoomCapabilities::InteractiveUdp\(false\)/);
    utimesSync(file, 1000, 1000);
    const modified = statSync(file).mtimeMs;
    syncTransportProfiles(targets, {root});
    assert.equal(statSync(file).mtimeMs, modified);
    writeFileSync(file, 'out of date');
    assert.throws(check, /Stale.*NetplayTransportConfig\.hpp/);
    assert.equal(readFileSync(file, 'utf8'), 'out of date');
    syncTransportProfiles(targets, {root});
    assert.equal(readFileSync(file, 'utf8'), generated);
});

test('a shared source directory keeps its multiplayer profile whichever mode is listed first', t => {
    const {root, put} = fixture(t);
    const targets = ['normal', 'multiplayer'].map(variant => ({game: 'th09', directory: 'ports/shared', variant}));
    put('ports/shared/transport/peer.cpp', '#include "include/netplay/NetplayTransportConfig.hpp"\n');
    syncTransportProfiles(targets, {root});
    syncTransportProfiles(targets.reverse(), {root, check: true});
    const generated = readFileSync(resolve(root, 'ports/shared/transport/include/netplay/NetplayTransportConfig.hpp'), 'utf8');
    assert.match(generated, /Tag\[\] = "th09"/);
    assert.match(generated, /Profile\{Tag, "th09", "th9",\s*RoomCapabilities::InteractiveUdp\(true\)/);
});

for (const [game, nativeTag, replayPrefix] of [
    ['th08', 'th08', 'th8'],
    ['th11', 'th11', 'th11'],
    ['th15', 'th15mp', 'th15mp'],
    ['th17', 'th17mp', 'th17mp'],
]) {
    test(game + ' keeps its RTC wait and exit controls after regeneration', t => {
        const {root, put} = fixture(t);
        const targets = [{game, directory: 'ports/rtc', variant: 'multiplayer'}];
        put('ports/rtc/peer.cpp', '#include "NetplayTransportConfig.hpp"\n');
        syncTransportProfiles(targets, {root});
        const generated = readFileSync(resolve(root, 'ports/rtc/NetplayTransportConfig.hpp'), 'utf8');
        const profile = 'Profile{Tag, "' + nativeTag + '", "' + replayPrefix + '", RoomCapabilities::InteractiveRtc()';
        assert.ok(generated.replace(/\s+/g, ' ').includes(profile), generated);
    });
}

test('script transports and test-only includes need no profile, retired headers are reported and preserved', t => {
    const {root, put} = fixture(t);
    const targets = [{game: 'th05', directory: 'ports/script', variant: 'multiplayer'}];
    put('ports/script/web/peer.mjs', 'export const peer = {};\n');
    put('ports/script/tests/peer.cpp', '#include "../NetplayTransportConfig.hpp"\n');
    put('ports/script/peer.cpp', '/*\n#include "NetplayTransportConfig.hpp"\n*/\n');
    syncTransportProfiles(targets, {root, check: true});
    syncTransportProfiles(targets, {root});
    const name = 'ports/script/NetplayTransportConfig.hpp';
    assert.equal(existsSync(resolve(root, name)), false);
    put(name, 'retired');
    for (const check of [true, false]) {
        assert.throws(() => syncTransportProfiles(targets, {root, check}), /Unused.*ports\/script\/NetplayTransportConfig\.hpp/);
        assert.equal(readFileSync(resolve(root, name), 'utf8'), 'retired');
    }
});

test('a partial checkout checks the selected mode and rejects ambiguous generation commands', async () => {
    const {targets, check, allPorts} = await runtimeGenerationScope(['--game=th10', '--variant=multiplayer', '--check']);
    assert.deepEqual(targets.map(target => target.directory), ['ports/th10-mp']);
    assert.equal(check, true);
    assert.equal(allPorts, false);
    for (const args of [['--game=th10', '--game=th11'], ['--variant=multi'], ['--chekc']]) {
        await assert.rejects(runtimeGenerationScope(args));
    }
});
