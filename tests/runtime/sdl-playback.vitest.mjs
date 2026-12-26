import {test} from 'vitest';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {root} from '../../tools/ports/inputs.mjs';
import {selectedDirectories} from '../../tools/ports/shared-checks.mjs';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

async function playbackFormat(sound, audio, backend) {
  const open = sound.match(/SDL_AudioSpec\s+desiredAudio\b[\s\S]*?SDL_OpenAudioDevice(?:Stream)?\s*\([^;]*;/)?.[0];
  const defaults = audio.match(/int SDL_GetDefaultSampleFramesFromFreq\(const int freq\)\s*\{[\s\S]*?\n\}/)?.[0];
  const assignment = backend.match(/device->sample_frames\s*=\s*[^;]+;/)?.[0];
  assert.ok(open && defaults && assignment, 'missing game or SDL audio initialization');
  const format = await runNativeCpp(`#include <cstdio>
#include <cstdlib>
#include <initializer_list>
#define __EMSCRIPTEN__
enum {SDL_INIT_AUDIO,SDL_AUDIO_S16,SDL_AUDIO_F32,SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK,SDL_HINT_OVERRIDE};
#define SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES "frames"
static const char* hint=nullptr;
void SDL_SetHintWithPriority(const char*,const char* v,int){hint=v;}
const char* SDL_GetHint(const char*){return hint;}
int SDL_atoi(const char* v){return std::atoi(v);}
bool SDL_InitSubSystem(int){return true;}
namespace web_sfx { void suspend(bool){} }
struct SDL_AudioSpec{int format,channels,freq;};
${defaults}
int SDL_OpenAudioDevice(int,SDL_AudioSpec* spec){
  struct Device{SDL_AudioSpec spec;int sample_frames;};
  Device value{*spec}; auto* device=&value;
  for(int freq:{22050,44100,48000,96000}){
    device->spec.freq=freq;
    ${assignment}
    std::printf("%d %d\\n",spec->channels,device->sample_frames);
  }
  return 1;
}
int SDL_OpenAudioDeviceStream(int id,SDL_AudioSpec* spec,void*,void*){return SDL_OpenAudioDevice(id,spec);}
struct Player {
  int audioDev,webAudioStream; bool webAudioWindowActive=true;
  int start(){
    ${open}
    return 0;
    fail: return 1;
  }
};
int main(){return Player{}.start();}`);
  return format.trim().split(/\r?\n/).map(line => line.split(' ').map(Number));
}

test.each(selectedDirectories('sdl-web-audio'))('$game feeds both channels after browser audio resumes', async ({directory}) => {
  const read = name => readFile(resolve(root, directory, name), 'utf8');
  const sound = await read('src/SoundPlayer.cpp');
  const audio = await read('vendored/SDL/src/audio/SDL_audio.c');
  const backend = await read('vendored/SDL/src/audio/emscripten/SDL_emscriptenaudio.c');
  const formats = await playbackFormat(sound, audio, backend);
  for (const format of formats) assert.deepEqual(format, [2, 2048]);
  const [channels, frames] = formats[0];

  const blocks = [...backend.matchAll(/MAIN_THREAD_EM_ASM\(\{([\s\S]*?)\}\s*,\s*([^;]+)\);/g)];
  const setup = blocks.find(([, , args]) => args.includes('SDL_PlaybackAudioThreadIterate'));
  const transfer = blocks.find(([, , args]) => args.startsWith('buffer,'));
  assert.ok(setup && transfer, 'missing SDL playback callbacks');
  let timer, connected, calls = 0;
  const node = {connect(target) { connected = target; }};
  const buffer = () => {
    const data = [new Float32Array(frames), new Float32Array(frames)];
    return {numberOfChannels: channels, getChannelData: i => data[i]};
  };
  const audioContext = {
    state: 'suspended', sampleRate: 48000, destination: {}, createBuffer: buffer,
    createScriptProcessor(size, inputs, outputs) {
      assert.deepEqual([size, inputs, outputs], [frames, 0, channels]);
      return node;
    },
  };
  const Module = {SDL3: {audioContext, audio_playback: {}, CPtrToHeap32Index: pointer => pointer / 4}};
  const HEAPF32 = Float32Array.from({length: frames * channels}, (_, i) => (i % 9 - 4) / 4);
  runInNewContext(setup[1], {
    Module, navigator: {}, $0: channels, $1: frames, $2: 1, $3: 2,
    setInterval(callback) { timer = callback; return 1; },
    clearInterval() { timer = undefined; },
    dynCall() {
      calls++;
      runInNewContext(transfer[1], {Module, HEAPF32, $0: 0, $1: frames});
    },
  });
  assert.equal(connected, audioContext.destination);
  timer();
  assert.equal(calls, 1);
  audioContext.state = 'running';
  const outputBuffer = buffer();
  node.onaudioprocess({outputBuffer});
  assert.equal(timer, undefined);
  assert.equal(calls, 2);
  for (let c = 0; c < channels; c++) {
    assert.deepEqual(outputBuffer.getChannelData(c), HEAPF32.filter((_, i) => i % channels === c));
  }
});
