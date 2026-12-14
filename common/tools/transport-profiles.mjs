import {globSync, readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PRODUCT_GAMES} from '../contracts/product-catalog.mjs';

export function transportHeader(id, game) {
    const mode = game.multiplayer;
    const native = mode.nativeTag ?? id;
    const prefix = mode.spectatorReplayPrefix ?? game.replay.prefix;
    if (mode.peerTransportGlobal !== '__' + id + 'PeerTransport' ||
        ![id, native, prefix].every(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(value)))
        throw new Error('Invalid peer transport profile for ' + id);
    for (const flag of [mode.nativeUdp, mode.manualRouteConfirmation]) {
        if (flag !== undefined && typeof flag !== 'boolean') throw new Error('Invalid transport flag for ' + id);
    }
    return `#pragma once

#include <eagler/netplay/TransportProfile.hpp>

namespace Netplay::TransportConfig {
inline constexpr char Tag[] = "${id}";
inline constexpr TransportProfile Profile{Tag, "${native}", "${prefix}",
    {${mode.nativeUdp === true}, ${mode.manualRouteConfirmation === true}}};
}
`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const root = new URL('../../', import.meta.url);
    const paths = globSync('ports/**/NetplayTransportConfig.hpp', {
        cwd: root, exclude: ['**/node_modules/**', '**/artifacts/**', '**/third_party/**', '**/.cache/**'],
    }).map(path => path.replaceAll('\\', '/')).sort();
    if (!paths.length) throw new Error('No transport adapters found');
    for (const path of paths) {
        const id = path.split('/')[1].replace(/-mp$/, '');
        const header = transportHeader(id, PRODUCT_GAMES[id]);
        const file = new URL(path, root);
        if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === header) continue;
        if (process.argv.includes('--check')) throw new Error('Stale transport profile in ' + path);
        writeFileSync(file, header);
    }
}
