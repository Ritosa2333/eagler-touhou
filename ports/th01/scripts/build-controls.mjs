import {execFileSync} from 'node:child_process';
import {copyFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

export async function buildControls(port,output) {
  const compiler=process.env.TH01_WASM_CXX ||
    (process.env.EMSDK ? resolve(process.env.EMSDK,'upstream/bin/clang++') : 'clang++');
  const sources=[['solo-controls.wasm','SoloWeb.cpp'],['room-controls.wasm','multiplayer/RoomWeb.cpp']];
  for (const [name,source] of sources) {
    const destination=resolve(output,name);
    if (process.env.TH01_CONTROLS_BUILD)
      await copyFile(resolve(process.env.TH01_CONTROLS_BUILD,name),destination);
    else execFileSync(compiler,['--target=wasm32-unknown-unknown','-std=c++20','-Oz','-nostdlib',
      '-ffreestanding','-fno-exceptions','-fno-rtti','-Wl,--no-entry','-Wl,--strip-all',
      resolve(port,'src',source),'-o',destination],{stdio:'inherit'});
    const module=await WebAssembly.compile(await readFile(destination));
    if (WebAssembly.Module.imports(module).some(({module})=>module!=='th01'))
      throw Error('Unexpected TH01 control module imports in '+name);
  }
  return sources.map(([name])=>name);
}
