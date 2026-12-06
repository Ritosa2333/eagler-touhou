import {createRetailPackage, retailArchiveLimits, type RetailInput, type RetailPackage, type RetailTrack} from '../../src/launcher/retail-package.mjs';
import {expandRetailInputs, releaseRetailInputs} from './retail-input-archive';
import wasmUrl from 'wasm-media-encoders/wasm/ogg.wasm?url';
import encoderWorkerUrl from './retail-ogg.worker?worker&url';
import type {GameId} from '../../src/contracts/product-catalog.mts';
import type {SiteGameData} from '../../src/contracts/site-manifest.mts';
import {splitTh075DataPackage} from '../../package/th075-resources.mjs';
import type {InstalledPackageGeneration} from '../../src/contracts/package-read-models.mts';
import type {readManagedRuntimeData} from '../../src/launcher/runtime-preparation.mts';
import {readCurrentPackageGeneration,readPackageObject,packageObjectMatches} from '../../package/package-store.mjs';
import {isTh075Resources} from '../../package/th075-resources.mjs';

export type {RetailInput} from '../../src/launcher/retail-package.mjs';

function retailEncoder() {
  let worker: Worker | undefined;
  let workerUrl: string | undefined;
  async function convert(input: Blob, request: {kind:'ogg';pcm:boolean} | {kind:'compress'}, signal?: AbortSignal): Promise<{blob:Blob;sha256:string}> {
    signal?.throwIfAborted();
    if (!worker) {
      if (import.meta.env?.DEV) {
        // Vite's development entry imports modules relative to its served URL.
        worker = new Worker(encoderWorkerUrl, {type: 'module'});
      } else {
        const response = await fetch(encoderWorkerUrl, {signal});
        if (!response.ok) throw Error('Unable to load the local audio encoder (' + response.status + ')');
        const source = await response.blob();
        signal?.throwIfAborted();
        // A blob Worker inherits the importing page's isolation policy, including
        // when an older cached script response has no embedder-policy header.
        workerUrl = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
        worker = new Worker(workerUrl, {type: 'module'});
      }
    }
    const encoder = worker;
    return new Promise((resolve, reject) => {
      function cleanup() {
        signal?.removeEventListener('abort', abort);
        encoder.onmessage = null;
        encoder.onerror = null;
        encoder.onmessageerror = null;
      }
      function abort() {cleanup(); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));}
      signal?.addEventListener('abort', abort, {once: true});
      encoder.onerror = event => {cleanup(); reject(Error(event.message || 'Unable to start the local audio encoder'));};
      encoder.onmessageerror = () => {cleanup(); reject(Error('Unable to read the local audio encoding result'));};
      encoder.onmessage = ({data}) => {
        cleanup();
        if (data.blob instanceof Blob) resolve({blob:data.blob,sha256:data.sha256});
        else reject(Error(data.error || 'Local audio conversion failed'));
      };
      encoder.postMessage({input, ...request, wasmUrl: new URL(wasmUrl, location.href).href});
    });
  }
  return {
    async encodeOgg(input: Blob, {pcm, signal}: {pcm: boolean; signal?: AbortSignal}) {
      return (await convert(input, {kind: 'ogg', pcm}, signal)).blob;
    },
    compressResource: (input: Blob, signal?: AbortSignal) => convert(input, {kind: 'compress'}, signal),
    dispose() {
      worker?.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
    },
  };
}

export async function splitTh075LocalData(generation:InstalledPackageGeneration,readData:typeof readManagedRuntimeData,signal?:AbortSignal,onProgress?:(progress:{completed:number;total:number})=>void) {
  const encoder=retailEncoder();
  try {return await splitTh075DataPackage(generation,{readData,signal,onProgress,compressResource:encoder.compressResource});}
  finally {encoder.dispose();}
}

export async function encodeRetailWavs(files: readonly File[], signal?: AbortSignal, onTrack?: (track: RetailTrack) => void) {
  const encoder = retailEncoder();
  const tracks: File[] = [];
  try {
    for (const file of files) {
      const name = file.name.toLowerCase().replace(/\.wav$/, '.ogg');
      onTrack?.({name, completed: tracks.length, total: files.length});
      const blob = await encoder.encodeOgg(file, {pcm: false, signal});
      tracks.push(new File([blob], name, {type: 'audio/ogg'}));
    }
    return tracks;
  } finally {
    encoder.dispose();
  }
}

export async function convertRetailPackage(options: {
  game: GameId;
  expected?: SiteGameData;
  inputs: readonly RetailInput[];
  archivePassword?: string;
  fontTargets?: readonly string[];
  languageAtLaunch?: boolean;
  loadTh128Language?(dataHash: string): Promise<{id: string; title?: string; blob: Blob} | null>;
  optionalFontTargets?: readonly string[];
  loadResource?(target: string): Promise<Blob | null>;
  onDataProgress?(progress: {completed: number; total: number}): void;
  onTrack?(track: RetailTrack): void;
  onPackage?(value: RetailPackage, track: RetailTrack): Promise<void>;
  signal?: AbortSignal;
}): Promise<RetailPackage> {
  const encoder = retailEncoder();
  let inputs: readonly RetailInput[] | undefined;
  try {
    if (options.game === 'thkkd') {
      const thkkdInputs = options.inputs.length === 1 && /\.zip$/i.test(options.inputs[0]!.name)
        ? await (async () => {
            const head = new Uint8Array(await options.inputs[0]!.slice(0, 4).arrayBuffer());
            if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 3 || head[3] !== 4) throw Error('海惠堂资源包必须为 ZIP 格式');
            return await expandRetailInputs(options.inputs, retailArchiveLimits('thkkd'), options.archivePassword ?? '', options.signal);
          })()
        : options.inputs.length === 2 && options.inputs.every(file => /^(dat|bgm)\.dxa$/i.test(file.name))
        ? options.inputs
        : (() => { throw Error('请同时选择 dat.dxa 和 bgm.dxa，或选择包含这两份文件的 ZIP'); })();
      inputs = thkkdInputs === options.inputs ? undefined : thkkdInputs;
      const {importThkkdOriginal} = await import('./thkkd-original');
      return await importThkkdOriginal(thkkdInputs, {signal: options.signal, onTrack: options.onTrack});
    }
    const limits = retailArchiveLimits(options.game);
    const password = options.archivePassword ?? '';
    let damagedSoundtrack: Error | undefined;
    try {
      inputs = await expandRetailInputs(options.inputs, limits, password, options.signal);
    } catch (error) {
      if (options.game !== 'th07' || !options.onPackage || !(error instanceof Error) ||
          !error.message.split(/\r?\n/).every(line => /^(?:ERROR:\s*)?(?:Data Error|CRC Failed)\s*:\s*(?:.*[/\\])?thbgm\.dat$/i.test(line))) throw error;
      // Validate the original DATA independently before publishing it. The
      // progressive import can then report the soundtrack error on its own.
      damagedSoundtrack = error;
      delete limits['thbgm.dat'];
      inputs = await expandRetailInputs(options.inputs, limits, password, options.signal);
      if (!inputs.some(input => input.name.toLowerCase() === 'th07.dat')) throw error;
    }
    let reuseResource: Parameters<typeof createRetailPackage>[0]['reuseResource'];
    if(options.game==='th075'&&globalThis.indexedDB){
      const {generation}=await readCurrentPackageGeneration('th075');
      if(isTh075Resources(generation)){
        const resources=new Map(Object.entries(generation!.descriptor.files).filter(([,file])=>typeof file.rawSha256==='string').map(([id,file])=>[file.rawSha256,{id,file}]));
        reuseResource=async(_path,rawSha256,rawBytes)=>{
          const entry=resources.get(rawSha256);if(!entry||entry.file.rawBytes!==rawBytes)return null;
          const objectId=generation!.files[entry.id]?.objectId || 'obj-'+entry.file.sha256;
          const stored=await readPackageObject(objectId);
          return stored&&await packageObjectMatches(stored,entry.file.bytes??null,entry.file.sha256??null) ? stored.blob??new Blob([stored.data!]) : null;
        };
      }
    }
    const result = await createRetailPackage({...options, inputs, ...encoder,reuseResource});
    if (damagedSoundtrack) throw damagedSoundtrack;
    return result;
  } finally {
    encoder.dispose();
    if (inputs) await releaseRetailInputs(inputs);
  }
}
