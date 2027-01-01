import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const common=resolve(here,'../../..');
const source=resolve(common,'platform/web/netplay/BrowserPeerBridge.inc');
export const reactorInputs=[
    source,resolve(here,'build-web.mjs'),resolve(here,'../rollback-bridge.cpp'),
    resolve(common,'../tools/build/pc98-rollback.mjs'),resolve(common,'include/eagler/input/FrameInput.hpp'),
    ...['Web.cpp','Session.hpp','Frames.hpp','netplay/NetplayProtocolConfig.hpp'].map(name=>resolve(here,name)),
    ...['SessionChannel','NetplaySession','NetplayCore','NetplayProtocol'].map(name=>resolve(common,'core/netplay',name+'.cpp')),
    ...['PeerTransport','BrowserPeerTransport','SessionChannel','NetplaySession','NetplayCore',
        'NetplayProtocol','FrameDriver','AdonisTiming','SessionPacing','ConfirmedInputWatchdog',
        'TransportProfile','FrameAdvantageWindow','FramePacingPolicy','JournalTimeline'].map(name=>resolve(common,'include/eagler/netplay',name+'.hpp')),
    resolve(common,'include/eagler/io/Sha256.hpp'),resolve(common,'platform/web/netplay/BrowserPeerTransport.cpp'),
];
const roomWait=resolve(common,'browser/pc98-room-wait.mjs');
export const webRoomInputs=[...reactorInputs,resolve(here,'WebRoom.mjs'),roomWait];
export const webObserverInputs=[...webRoomInputs,resolve(here,'WebObserver.mjs')];

// Generate plain ES functions for exactly the imports linked into the reactor.
// The source of the transport stays in the shared Emscripten bridge. Do not
// evaluate strings at runtime, and reacquire the heap if Wasm memory grew.
export async function installWebRoom(output,runtime,{observer=false}={}) {
    const module=await WebAssembly.compile(await readFile(resolve(output,'rollback-core.wasm')));
    const code=(await readFile(source,'utf8')).replaceAll('\r\n','\n');
    const functions=[];
    for (const {name,module:ns} of WebAssembly.Module.imports(module)) {
        if (ns!=='browser_peer') continue;
        const match=code.match(new RegExp('^EM_JS\\(\\w+, '+name+', \\(([^)]*)\\), \\{','m'));
        if (!match) throw Error('Missing shared browser binding '+name);
        const start=match.index+match[0].length;
        const lineEnd=code.indexOf('\n',start);
        const end=code.slice(start,lineEnd).endsWith('});')?lineEnd-3:code.indexOf('\n});',start);
        if (end<start) throw Error('Invalid shared browser binding '+name);
        const params=match[1].trim()?match[1].split(',').map(type=>type.match(/\w+$/)[0]):[];
        functions.push(name+'('+params.join(',')+'){\nconst HEAPU8=new Uint8Array(memory().buffer);\n'+code.slice(start,end)+'\n}');
    }
    if (!functions.length) throw Error('PC-98 browser transport was not linked');
    await writeFile(resolve(output,'pc98-browser-bindings.mjs'),
        'export function browserBindings(Module,memory){return {\n'+functions.join(',\n')+'\n};}\n');
    await copyFile(resolve(here,'WebRoom.mjs'),resolve(output,'pc98-web-room.mjs'));
    await copyFile(roomWait,resolve(output,'pc98-room-wait.mjs'));
    runtime.push('pc98-browser-bindings.mjs','pc98-web-room.mjs','pc98-room-wait.mjs');
    if (observer) {
        await copyFile(resolve(here,'WebObserver.mjs'),resolve(output,'pc98-web-observer.mjs'));
        runtime.push('pc98-web-observer.mjs');
    }
}
