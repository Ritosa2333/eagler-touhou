import {WASI} from 'node:wasi';

// A comparison needs a fresh memory, host and reactor for each independent run.
export async function instantiateCore(bytes, imports = {}) {
  const wasi = new WASI({version: 'preview1', args: [], env: {}, preopens: {}});
  const {instance} = await WebAssembly.instantiate(bytes, {
    ...imports, wasi_snapshot_preview1: wasi.wasiImport,
  });
  wasi.initialize(instance);
  return instance.exports;
}

export function memory(core, pointer, size) {
  return new Uint8Array(core.memory.buffer, pointer, size);
}
