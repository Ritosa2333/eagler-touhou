import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {commonInclude} from '../../../../ports/th15-mp/portable/common-root.mjs';
import {buildRoot, root, repo} from './paths.mjs';

export const netplay = resolve(process.env.EAGLER_COMMON_NETPLAY_ROOT || resolve(repo, 'common'));

export function productionObjects(select) {
    const build = JSON.parse(readFileSync(resolve(buildRoot, 'build.json'), 'utf8'));
    if (build.features?.multiplayer !== true) throw Error('TH15_OUTPUT must be a multiplayer build');
    const objects = Object.keys(build.sources).filter(select).map(source =>
        resolve(buildRoot, 'objects', source.replaceAll('/', '_') + '.o'));
    if (!objects.length) throw Error('No matching multiplayer objects in ' + buildRoot);
    return {build, objects};
}

export function compile(output, inputs) {
    const sdk = resolve(process.env.TH15_EMSDK || resolve(root, 'tools/emsdk'));
    const compiler = ['install','upstream'].map(p => resolve(sdk, p, 'emscripten/emcc.py')).find(existsSync);
    if (!compiler) throw Error('Set TH15_EMSDK');
    const temp = resolve(buildRoot, 'fixture-temp');
    mkdirSync(temp, {recursive:true});
    const args = [
        '-O2', '-g0', '-std=c++17', '-UNDEBUG', '-ffp-contract=off', '-fno-strict-aliasing',
        '-fno-exceptions', '-fno-rtti', '-DTH_NATIVE_PLATFORM=1', '-DTH15_MULTIPLAYER=1',
        '-DTH_ENABLE_THPRAC=0', '-DTH_ENABLE_THCRAP=1', '-sDEFAULT_TO_CXX=1',
        '-I' + resolve(netplay,'include'), '-I' + commonInclude,
        '-I' + resolve(root,'web/cpp'), '-I' + resolve(root,'web/cpp/multiplayer'),
        ...inputs, '-o', output,
    ];
    const response = output + '.rsp';
    writeFileSync(response, args.map(a => JSON.stringify(a)).join('\n') + '\n');
    const result = spawnSync(process.env.TH_PYTHON || process.env.PYTHON || 'python', [compiler,'@' + response], {
        cwd:root, env:{...process.env, EM_CONFIG:resolve(sdk,'.emscripten'), TEMP:temp, TMP:temp},
        windowsHide:true, stdio:'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error('TH15 fixture build failed: ' + output);
}
