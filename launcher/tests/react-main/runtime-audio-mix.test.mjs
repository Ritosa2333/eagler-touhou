import { expect, test, vi } from 'vitest';
import { createRuntimeAudioMix } from '../../app/services/runtime-audio-mix';

class Node {
  constructor(context) {
    this.context = context;
    this.outputs = new Set();
  }
  connect(node) { this.outputs.add(node); return node; }
  disconnect(node) {
    if (node === undefined) this.outputs.clear();
    else if (!this.outputs.delete(node)) throw new Error('unconnected');
  }
}
class Context {
  destination = new Node(this);
  state = 'running';
  createGain() { return Object.assign(new Node(this), { gain: { value: 1 } }); }
  createScriptProcessor() { return new Node(this); }
  createChannelMerger() { return new Node(this); }
  createBufferSource() { return new Node(this); }
}

test('zero music and effects mute a combined SDL stream before and after attachment', () => {
  const context = new Context();
  const processor = context.createScriptProcessor();
  processor.connect(context.destination);
  const runtime = {AudioContext: Context, Module: {SDL3: {
    audioContext: context, audio_playback: {scriptProcessorNode: processor},
  }}};
  const mix = createRuntimeAudioMix();
  mix.set(0, 0);
  mix.attach(runtime, 'th14');
  const [output] = processor.outputs;
  expect(output.gain.value).toBe(0);
  mix.set(1, 1);
  expect(output.gain.value).toBe(1);
  mix.set(0, 0);
  expect(output.gain.value).toBe(0);
  processor.disconnect();
  processor.connect(context.destination);
  mix.refresh();
  expect([...processor.outputs]).toEqual([output]);
  expect(output.gain.value).toBe(0);
  mix.detach();
});

test('a mixed Runtime stays audible until independent effect output is confirmed', () => {
  const context = new Context();
  const processor = context.createScriptProcessor();
  const merger = context.createChannelMerger();
  processor.connect(context.destination);
  merger.connect(context.destination);
  const runtime = { AudioContext: Context, Module: { SDL3: {
    audioContext: context, audio_playback: { scriptProcessorNode: processor },
  } } };
  const mix = createRuntimeAudioMix();
  mix.set(0, 0.7);
  mix.attach(runtime, 'th09');
  const [bgm] = processor.outputs;
  expect(bgm.gain.value).toBe(1);

  runtime.Module.eaglerSfxOutput = { context, voices: new Map([[0, { merge: merger }]]) };
  mix.refresh();
  const [sfx] = merger.outputs;
  expect(bgm.gain.value).toBe(0);
  expect(sfx.gain.value).toBe(0.7);
  const later = context.createChannelMerger();
  later.connect(context.destination);
  expect([...later.outputs]).toEqual([sfx]);

  processor.disconnect();
  processor.connect(context.destination);
  mix.set(0.35, 0.7);
  expect([...processor.outputs]).toEqual([bgm]);
  expect(bgm.gain.value).toBe(0.35);
  expect(sfx.gain.value).toBe(0.7);
  mix.detach();
  expect(runtime.AudioContext).toBe(Context);
});

test('th05 preserves the authored BGM gain and scales its independent sound output', () => {
  const action = vi.fn();
  const runtime = { AudioContext: Context, Module: { eaglerAudio: { action } } };
  const mix = createRuntimeAudioMix();
  mix.attach(runtime, 'th05');
  const context = new runtime.AudioContext();
  const effect = context.createBufferSource();
  effect.connect(context.destination);
  mix.set(0, 0.25);
  runtime.Module.eaglerAudio.action(5, 0.6);
  expect(action).toHaveBeenLastCalledWith(5, 0);
  mix.set(0.5, 0.25);
  expect(action).toHaveBeenLastCalledWith(5, 0.3);
  expect([...effect.outputs][0].gain.value).toBe(0.25);
  mix.detach();
  expect(runtime.Module.eaglerAudio.action).toBe(action);
});

test('TH14 native mixer gets independent gains without attenuating SDL PCM again', () => {
  const context = new Context();
  const processor = context.createScriptProcessor();
  processor.connect(context.destination);
  const levels = vi.fn();
  const runtime = { AudioContext: Context, Module: { SDL3: {
    audioContext: context, audio_playback: { scriptProcessorNode: processor },
  } } };
  const mix = createRuntimeAudioMix();
  mix.set(0, 0);
  mix.attach(runtime, 'th14');
  const [output] = processor.outputs;
  expect(output.gain.value).toBe(0);

  runtime.Module.eaglerSetAudioLevels = levels;
  mix.refresh();
  expect(levels).toHaveBeenLastCalledWith(0, 0);
  expect(output.gain.value).toBe(1);
  mix.set(0.25, 0.75);
  mix.refresh();
  expect(levels.mock.calls).toEqual([[0, 0], [0.25, 0.75]]);
  expect(output.gain.value).toBe(1);
  mix.detach();
});

test('Options owns both curves while temporary room mute affects only the music output', () => {
  const context = new Context();
  const processor = context.createScriptProcessor(), merge = context.createChannelMerger();
  processor.connect(context.destination);
  merge.connect(context.destination);
  const volumes = vi.fn();
  const runtime = {AudioContext: Context, Module: {eaglerSetGameVolumes: volumes,
    SDL3: {audioContext: context, audio_playback: {scriptProcessorNode: processor}},
    eaglerSfxOutput: {context, voices: new Map([[1, {merge}]])}}};
  const mix = createRuntimeAudioMix();
  mix.set(.42, .31);
  mix.attach(runtime, 'th11');
  const gains = () => [processor, merge].map(node => [...node.outputs][0].gain.value);
  expect(gains()).toEqual([1, 1]);
  mix.set(.42, .31, true);
  expect(gains()).toEqual([0, 1]);
  mix.set(.65, .27, true);
  expect(gains()).toEqual([0, 1]);
  mix.set(.65, .27);
  expect(gains()).toEqual([1, 1]);
  expect(volumes.mock.calls).toEqual([[42, 31], [65, 27]]);
  mix.detach();
});
