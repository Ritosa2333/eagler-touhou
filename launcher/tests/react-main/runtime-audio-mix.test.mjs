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

function openSuspendedDevice(runtime, resume) {
  const context = new runtime.AudioContext();
  context.state = 'suspended';
  const sdl = runtime.Module.SDL3 = {audioContext: context, audio_playback: {}};
  context.resume = resume;
  sdl.audio_playback.scriptProcessorNode = context.createScriptProcessor();
  sdl.audio_playback.silenceTimer = 0;
  return context;
}

test('SDL silence ticks share one pending resume and retiring the frame leaves the next device independent', async () => {
  const warn = vi.fn(), mix = createRuntimeAudioMix(warn);
  const runtime = {AudioContext: Context, Module: {}, document: {}, clearInterval: vi.fn()};
  mix.attach(runtime, 'th10');
  const pending = Promise.withResolvers();
  const resume = vi.fn(() => pending.promise);
  const old = openSuspendedDevice(runtime, resume);
  for (let tick = 0; tick < 73; tick++) old.resume();
  expect(resume).toHaveBeenCalledTimes(1);
  mix.retire();
  expect(runtime.clearInterval.mock.calls).toEqual([[0]]);
  expect(old.resume).toBe(resume);

  mix.attach(runtime, 'th10');
  const running = vi.fn(async () => {next.state = 'running';});
  const next = openSuspendedDevice(runtime, running);
  await next.resume();
  pending.reject(new DOMException('Navigated away from page', 'InvalidStateError'));
  await Promise.resolve();
  expect(warn).not.toHaveBeenCalled();
  expect(next.state).toBe('running');
  expect(running).toHaveBeenCalledTimes(1);
  mix.detach();
  expect(runtime.clearInterval).toHaveBeenCalledTimes(1);
});

test('a live SDL resume failure stays observable and a fresh input can retry a blocked request', async () => {
  const warn = vi.fn(), mix = createRuntimeAudioMix(warn);
  const userActivation = {isActive: false};
  const runtime = {AudioContext: Context, Module: {}, navigator: {userActivation}};
  const pending = Promise.withResolvers();
  const failure = new DOMException('Device disappeared', 'InvalidStateError');
  const resume = vi.fn().mockReturnValueOnce(pending.promise).mockRejectedValueOnce(failure).mockResolvedValue(undefined);
  const context = openSuspendedDevice(runtime, resume);
  mix.attach(runtime, 'th11');
  const waiting = context.resume();
  expect(context.resume()).toBe(waiting);
  userActivation.isActive = true;
  await expect(context.resume()).rejects.toBe(failure);
  expect(warn).toHaveBeenCalledWith(failure);
  await context.resume();
  pending.resolve();
  await waiting;
  expect(resume).toHaveBeenCalledTimes(3);
  mix.detach();
  expect(context.resume).toBe(resume);
});

test('only SDL startup retries are shared, preserving subsequent suspend/resume and unrelated contexts', async () => {
  const mix = createRuntimeAudioMix();
  const runtime = {AudioContext: Context, Module: {}};
  mix.attach(runtime, 'th17');
  const other = new runtime.AudioContext();
  other.resume = vi.fn(async () => {});
  const original = other.resume;
  other.createScriptProcessor();
  const resume = vi.fn(async () => {});
  const sdl = openSuspendedDevice(runtime, resume);
  runtime.Module.SDL3.audio_playback.silenceTimer = undefined;
  await Promise.all([sdl.resume(), sdl.resume()]);
  expect(resume).toHaveBeenCalledTimes(2);
  expect(other.resume).toBe(original);
  mix.detach();
});

test('a replacement SDL device in the same document owns its own resume and diagnostics', async () => {
  const warn = vi.fn(), mix = createRuntimeAudioMix(warn);
  const runtime = {AudioContext: Context, Module: {}};
  mix.attach(runtime, 'th10');
  const retired = Promise.withResolvers();
  const old = openSuspendedDevice(runtime, () => retired.promise);
  old.resume();
  const failure = new DOMException('Current device closed', 'InvalidStateError');
  const next = openSuspendedDevice(runtime, async () => {next.state = 'closed'; throw failure;});
  retired.reject(new DOMException('Previous device closed', 'InvalidStateError'));
  await expect(next.resume()).rejects.toBe(failure);
  expect(warn.mock.calls).toEqual([[failure]]);
  mix.detach();
});

test('a late non-navigation error remains diagnostic without warning the next game', async () => {
  const warn = vi.fn(), mix = createRuntimeAudioMix(warn);
  const runtime = {AudioContext: Context, Module: {}};
  const diagnostic = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    mix.attach(runtime, 'th10');
    const pending = Promise.withResolvers();
    openSuspendedDevice(runtime, () => pending.promise).resume();
    mix.retire();
    mix.attach(runtime, 'th11');
    const failure = new DOMException('Device unavailable', 'NotSupportedError');
    pending.reject(failure);
    await Promise.resolve();
    expect(warn).not.toHaveBeenCalled();
    expect(diagnostic).toHaveBeenCalledWith(failure);
  } finally {
    mix.detach();
    diagnostic.mockRestore();
  }
});
