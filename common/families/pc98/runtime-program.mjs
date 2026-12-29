import {PC98_EXECUTABLES} from './runtime-execution.mjs';

// The same managed directory also starts solo games. Bind the multiplayer
// declaration to the gameplay module, independently of helper Wasm files.
export function multiplayerProgram(game,files) {
    const entry=game+'.html', path=PC98_EXECUTABLES[game];
    if (!Object.hasOwn(PC98_EXECUTABLES,game) || !Object.hasOwn(files,entry) || !Object.hasOwn(files,path))
        throw Error('Missing PC-98 multiplayer entry or gameplay module');
    for (const name of [entry,path]) {
        const {bytes,sha256}=files[name];
        if (!Number.isSafeInteger(bytes) || bytes<=0 || typeof sha256!=='string' || !/^[0-9a-f]{64}$/.test(sha256))
            throw Error('Invalid PC-98 Runtime identity for '+name);
    }
    const {bytes,sha256}=files[path];
    return {product:game+'mp',entry,execution:{path,bytes,sha256}};
}
