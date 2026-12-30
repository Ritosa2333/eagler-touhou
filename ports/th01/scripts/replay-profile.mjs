import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {GAME,SOURCE_PATHS} from '../web/replay/profile.js';
import {AUDITED_CORE} from '../web/replay/native-state.js';
import {soloSources} from '../web/replay/replica.js';
import {VERSION,MAX_FRAMES,MAX_RAW,MAX_POINT_BYTES,digest,fingerprint} from '../web/replay/tape.js';

// Use the recorder's exact path order, byte digests and compatibility overrides.
// Standalone hosts either ship their source manifest or refresh its file digests.
const [, , output, depfile] = process.argv;
const dependencies = new Set();
function read(path) {
    const url = new URL('../web/replay/' + path, import.meta.url);
    dependencies.add(fileURLToPath(url));
    return readFileSync(url);
}
const hashes = {};
for (const name of SOURCE_PATHS) hashes[name] = await digest(read(name));
const manifestPath = '../netplay/runtime.json';
const manifest = JSON.parse(read(manifestPath));
for (const name of Object.keys(manifest.files)) {
    manifest.files[name] = await digest(read('../' + name));
}
if (manifest.files['game.wasm'] !== AUDITED_CORE) throw Error('TH01 replay core has changed');
const refreshed = await digest(new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n'));
const identities = new Set();
for (const hash of [hashes[manifestPath], refreshed]) {
    const files = {...hashes, [manifestPath]:hash};
    for (const source of soloSources) identities.add(await fingerprint(SOURCE_PATHS, {...files, ...source}));
}
const header = [
    '#pragma once',
    '#include <string_view>',
    'namespace th01::recording {',
    'constexpr unsigned maxFrames = ' + MAX_FRAMES + ', maxBytes = ' + MAX_RAW + ', maxPointBytes = ' + MAX_POINT_BYTES + ';',
    'constexpr std::string_view game = "' + GAME + '", version = "' + VERSION + '", core = "' + AUDITED_CORE + '";',
    'constexpr std::string_view identities[] = {',
    ...Array.from(identities, identity => '    "' + identity + '",'),
    '};',
    '}',
].join('\n') + '\n';
writeFileSync(output, header);
const escape = value => resolve(value).replaceAll('\\','/').replaceAll('$','$$$$').replaceAll('#','\\#').replaceAll(' ','\\ ');
writeFileSync(depfile, escape(output) + ': ' + Array.from(dependencies, escape).join(' ') + '\n');
