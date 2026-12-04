import {createRetailPackage, retailArchiveLimits, type RetailInput, type RetailPackage, type RetailTrack} from '../../src/launcher/retail-package.mjs';
import {expandRetailInputs, releaseRetailInputs} from './retail-input-archive';
import wasmUrl from 'wasm-media-encoders/wasm/ogg.wasm?url';
import encoderWorkerUrl from './retail-ogg.worker?worker&url';
import type {GameId} from '../../src/contracts/product-catalog.mts';
import type {SiteGameData} from '../../src/contracts/site-manifest.mts';

export type {RetailInput} from '../../src/launcher/retail-package.mjs';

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
  let inputs: RetailInput[] | undefined;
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
  try {
    inputs = await expandRetailInputs(options.inputs, retailArchiveLimits(options.game), options.archivePassword ?? '', options.signal);
    return await createRetailPackage({...options, inputs,
      encodeOgg:async(input,{pcm,signal})=>(await convert(input,{kind:'ogg',pcm},signal)).blob,
      compressResource:(input,signal)=>convert(input,{kind:'compress'},signal)});
  }
  finally {
    worker?.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    if (inputs) await releaseRetailInputs(inputs);
  }
}
