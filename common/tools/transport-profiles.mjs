import {existsSync, globSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {basename, dirname, posix, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {PRODUCT_GAMES} from '../contracts/product-catalog.mjs';

export function transportHeader(id, game) {
    const mode = game.multiplayer;
    const native = mode.nativeTag ?? id;
    const prefix = mode.spectatorReplayPrefix ?? game.replay.prefix;
    if (mode.peerTransportGlobal !== '__' + id + 'PeerTransport' ||
        ![id, native, prefix].every(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(value)))
        throw new Error('Invalid peer transport profile for ' + id);
    for (const flag of [mode.nativeUdp, mode.manualRouteConfirmation, mode.waitOnInputLoss]) {
        if (flag !== undefined && typeof flag !== 'boolean') throw new Error('Invalid transport flag for ' + id);
    }
    const nativeTag = mode.nativeTag === id ? 'Tag' : JSON.stringify(native);
    const manual = mode.manualRouteConfirmation === true;
    let capabilities = `{${mode.nativeUdp === true}, ${manual}}`;
    if (mode.waitOnInputLoss) {
        if (manual && !mode.nativeUdp) throw new Error('Manual route confirmation requires native UDP for ' + id);
        capabilities = mode.nativeUdp
            ? `RoomCapabilities::InteractiveUdp(${manual})`
            : 'RoomCapabilities::InteractiveRtc()';
    }
    return `#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "${id}";
inline constexpr TransportProfile Profile{Tag, ${nativeTag}, "${prefix}",
    ${capabilities}};
}
`;
}

const exclude = ['**/{node_modules,artifacts,third_party,vendor,vendored,build,dist,.cache,tests,test,audit,docs}/**'];

export function syncTransportProfiles(targets, {root = resolve(import.meta.dirname, '../..'), check = false, allPorts = false} = {}) {
    const expected = new Map();
    const owners = new Map();
    for (const {game, directory, variant} of targets) {
        if (variant !== 'multiplayer') continue;
        if (owners.has(directory) && owners.get(directory) !== game)
            throw new Error('Conflicting multiplayer owners for ' + directory);
        owners.set(directory, game);
    }
    for (const [directory, game] of owners) {
        const cwd = resolve(root, directory);
        if (!existsSync(cwd)) throw new Error('Missing multiplayer source for ' + game + ' in ' + directory);
        for (const name of globSync('**/*.{cpp,hpp,cc,cxx,hxx,h,inc}', {cwd, exclude})) {
            if (basename(name) === 'NetplayTransportConfig.hpp') continue;
            const code = readFileSync(resolve(cwd, name), 'utf8');
            if (!code.includes('NetplayTransportConfig.hpp')) continue;
            const consumer = posix.join(directory, name.replaceAll('\\', '/'));
            const includes = code.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/^\s*#\s*include\s*"((?:[^"\r\n]*\/)?NetplayTransportConfig\.hpp)"/gm);
            for (const [, include] of includes) {
                const path = posix.join(posix.dirname(consumer), include);
                if (!path.startsWith(directory + '/')) throw new Error('Transport profile outside ' + directory + ' in ' + consumer);
                expected.set(path, {game, consumer});
            }
        }
    }
    const roots = allPorts ? ['ports'] : [...owners.keys()];
    const existing = globSync(roots.map(dir => dir + '/**/NetplayTransportConfig.hpp'), {cwd: root, exclude});
    const unused = existing.map(name => name.replaceAll('\\', '/')).filter(path => !expected.has(path));
    if (unused.length) throw new Error('Unused transport profiles: ' + unused.join(', '));
    if (allPorts && !expected.size) throw new Error('No transport profile consumers found');
    for (const [path, {game, consumer}] of expected) {
        const header = transportHeader(game, PRODUCT_GAMES[game]);
        const file = resolve(root, path);
        const current = existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : null;
        if (current === header) continue;
        if (check) throw new Error((current === null ? 'Missing' : 'Stale') + ' transport profile ' + path +
            ' for ' + game + '/multiplayer, included by ' + consumer);
        mkdirSync(dirname(file), {recursive: true});
        writeFileSync(file, header);
    }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const {runtimeGenerationScope} = await import('../../tools/ports/runtime-targets.mjs');
    const {targets, ...options} = await runtimeGenerationScope(process.argv.slice(2));
    syncTransportProfiles(targets, options);
}
