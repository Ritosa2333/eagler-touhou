import {createEncoder} from 'wasm-media-encoders/esnext';
import {zlibSync} from 'fflate';
import {RESOURCE_COMPRESSION_OPTIONS} from '../../src/contracts/th075-content.mts';
import {sha256Hex} from '../../src/launcher/sha256.mts';

import {encodeRetailVorbis} from './retail-vorbis';

let core: ReturnType<typeof createEncoder<'audio/ogg'>> | undefined;

self.onmessageerror = () => self.postMessage({error: 'Unable to read the local audio encoding request'});

self.onmessage = async ({data}: MessageEvent<{input: Blob; kind?: 'ogg' | 'compress'; pcm?: boolean; wasmUrl: string}>) => {
  try {
    if (data.kind === 'compress') {
      const bytes = new Uint8Array(await data.input.arrayBuffer()), sha256 = await sha256Hex(bytes);
      const packed = zlibSync(bytes, RESOURCE_COMPRESSION_OPTIONS);
      self.postMessage({blob:new Blob([packed]), sha256});return;
    }
    core ??= createEncoder('audio/ogg', data.wasmUrl);
    self.postMessage({blob: await encodeRetailVorbis(data.input, data.pcm === true, await core)});
  } catch (error) {
    self.postMessage({error: error instanceof Error ? error.message : String(error)});
  }
};
