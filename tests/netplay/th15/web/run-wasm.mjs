// node tests/netplay/th15/web/run-wasm.mjs economy-check
// The other scenarios consume the objects from build-sdl-application.mjs --multiplayer.
import {execFileSync} from 'node:child_process';
import {existsSync, writeFileSync} from 'node:fs';
import {resolve, sep} from 'node:path';
import {compile, netplay, productionObjects} from './compile.mjs';
import {buildRoot, root} from './paths.mjs';

const [scenario, ...options] = process.argv.slice(2);
const gameplay = resolve(import.meta.dirname, '../gameplay');
if (options.length && (scenario !== 'native-test' || options.length > 1 ||
    !['--items-only','--ghost-stage-only'].includes(options[0]))) {
    throw Error('Only native-test accepts --items-only or --ghost-stage-only');
}

function run(name, source, objects, args, result) {
    const loader = resolve(buildRoot, name + '.cjs');
    compile(loader, [
        '-sENVIRONMENT=node', '-sNODERAWFS=1', '-sEXIT_RUNTIME=1', '-sALLOW_MEMORY_GROWTH=1',
        '-sSTACK_SIZE=8388608', '-sINITIAL_MEMORY=134217728', '-sMAXIMUM_MEMORY=1073741824',
        ...(name === 'economy-check' ? [] : ['--use-port=sdl3']), ...objects, source,
    ]);
    const stdout = execFileSync(process.execPath, [loader, ...args], {cwd:root, windowsHide:true, encoding:'utf8'});
    process.stdout.write(stdout);
    if (result) writeFileSync(resolve(buildRoot, result), stdout);
}

if (scenario === 'economy-check') {
    run(scenario, resolve(gameplay,'economy-check.cpp'),
        ['ItemCollection','SpellPresentationClock'].map(file => resolve(root,'web/cpp/game',file + '.cpp')), []);
} else if (scenario === 'network-test') {
    const {objects} = productionObjects(p => /^web\/cpp\/multiplayer\/(InputLanes|SessionSetup|ReplayArchive|NetplayRuntime)\.cpp$/.test(p) ||
        resolve(root, p) === resolve(netplay, 'platform/web/netplay/BrowserPeerTransport.cpp') ||
        resolve(root, p).startsWith(resolve(netplay, 'core/netplay') + sep));
    run('network-protocol', resolve(import.meta.dirname,'../network-protocol.cpp'), objects, [], 'network-test-result.txt');
    run('common-startup', resolve(netplay,'tests/adonis-startup-test.cpp'), objects, [], 'common-startup-test-result.txt');
} else {
    const name = scenario === 'native-test' ? 'native-gameplay' :
        scenario === 'visual-test' ? 'visual-gameplay' : scenario;
    const source = resolve(gameplay, name + '.cpp');
    if (!/^[a-z-]+-(check|gameplay)$/.test(name) || !existsSync(source))
        throw Error('Expected network-test, native-test, visual-test or a gameplay *-check');
    if (!process.env.TH15_TEST_ARCHIVE) throw Error('Set TH15_TEST_ARCHIVE to the Japanese TH15 1.00b archive');
    const {objects} = productionObjects(p => p.startsWith('web/cpp/game/') ||
        (p.startsWith('web/cpp/multiplayer/') && p.endsWith('State.cpp')) ||
        resolve(root, p) === resolve(netplay, 'core/netplay/InputReplay.cpp'));
    run(name, source, objects, [resolve(process.env.TH15_TEST_ARCHIVE), ...options],
        scenario.endsWith('-test') ? scenario + '-result.json' : null);
}
