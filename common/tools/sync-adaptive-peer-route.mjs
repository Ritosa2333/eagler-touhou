import {readFileSync, writeFileSync} from 'node:fs';

const target = new URL('../platform/web/netplay/BrowserPeerBridge.inc', import.meta.url);
const read = url => readFileSync(url, 'utf8').replaceAll('\r\n', '\n');
const input = read(target);
let output = input;

// The bridge ships inside each Wasm runtime. Keep module imports at authoring
// time so the managed shell needs no extra downloads or DOM initialization.
function embed(name, body, spaces = 8) {
    const pad = ' '.repeat(spaces);
    const start = pad + '// BEGIN generated ' + name + '\n';
    const end = pad + '// END generated ' + name + '\n';
    const begin = output.indexOf(start), finish = output.indexOf(end, begin);
    if (begin < 0 || finish < 0) throw new Error('Missing bridge markers for ' + name);
    const source = body.trimEnd().replace(/^export /gm, '').split('\n').map(line => line ? pad + line : '').join('\n');
    output = output.slice(0, begin) + start + source + '\n' + output.slice(finish);
}

for (const name of ['adaptive-peer-route', 'route-switch-hud'])
    embed(name, read(new URL('../browser/' + name + '.mjs', import.meta.url)));
for (const name of ['peer-channels', 'peer-signaling'])
    embed(name, read(new URL('../platform/web/netplay/' + name + '.mjs', import.meta.url)));
const codec = read(new URL('../contracts/spectator-replay.mjs', import.meta.url));
const replay = read(new URL('../browser/spectator-replay.mjs', import.meta.url));
const [receive, send] = replay.split(/^export /m).slice(1);
embed('replay-receiver', codec + '\n' + receive);
embed('replay-sender', codec + '\n' + send, 4);
if (process.argv.includes('--check')) {
    if (output !== input) throw new Error('Run node common/tools/sync-adaptive-peer-route.mjs');
} else if (output !== input) writeFileSync(target, output);
