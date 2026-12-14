type AudioChannel = 'music' | 'effects';
type AudioLevels = Record<AudioChannel, number> & { muted: boolean };
type AudioFactory = 'createScriptProcessor' | 'createChannelMerger' | 'createBufferSource';
type AudioOutputs = Record<AudioChannel, GainNode> & { separated: boolean };

export interface RuntimeAudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  Module?: {
    SDL3?: { audioContext?: AudioContext; audio_playback?: { scriptProcessorNode?: AudioNode } };
    eaglerSfxOutput?: { context: AudioContext; voices: Map<unknown, { merge: AudioNode }> };
    eaglerAudio?: { action(command: number, value: number): void };
    eaglerSetGameVolumes?: (music: number, effects: number) => void;
    onGameVolume?: (music: number, effects: number) => void;
    eaglerSetAudioLevels?: (music: number, effects: number) => void;
  };
}

const clampGain = (value: number) => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;

/** A local output mix for the authenticated game document. Runtime track
 * timing, in-game fades and effect playback remain owned by the game. */
export function createRuntimeAudioMix() {
  let levels: AudioLevels = { music: 1, effects: 1, muted: false };
  let binding: ReturnType<typeof bind> | null = null;

  function bind(runtime: RuntimeAudioWindow, game: string) {
    const th05 = game === 'th05';
    // A title with an Options mixer receives percentages. Room music only
    // silences its output and must never persist as a zero in the game cfg.
    const musicGain = () => levels.muted ? 0 : runtime.Module?.eaglerSetGameVolumes ? 1 : levels.music;
    const effectsGain = () => runtime.Module?.eaglerSetGameVolumes ? 1 : levels.effects;
    const combinedGain = () => runtime.Module?.eaglerSetGameVolumes ? musicGain() :
      game === 'th14' && !runtime.Module?.eaglerSetAudioLevels && musicGain() === 0 && levels.effects === 0 ? 0 : 1;
    const outputs = new Map<AudioContext, AudioOutputs>();
    const routed = new WeakSet<AudioNode>();
    const cleanup: (() => void)[] = [];
    let active = true;
    let sfxPool: NonNullable<RuntimeAudioWindow['Module']>['eaglerSfxOutput'];
    let setTh05Music: ((volume: number) => void) | undefined;
    let appliedNativeLevels: AudioLevels | null = null;

    function route(node: AudioNode, output: GainNode, alreadyConnected = false) {
      if (routed.has(node)) return;
      routed.add(node);
      const { context, connect, disconnect } = node;
      // The Runtime may reconnect this same node after resuming Web Audio.
      node.connect = function (destination, ...args: number[]) {
        if (active && destination === context.destination) {
          Reflect.apply(connect, node, [output, ...args]);
          return destination;
        }
        return Reflect.apply(connect, node, [destination, ...args]);
      } as AudioNode['connect'];
      node.disconnect = function (...args: unknown[]) {
        if (active && args[0] === context.destination) args[0] = output;
        return Reflect.apply(disconnect, node, args);
      } as AudioNode['disconnect'];
      if (alreadyConnected) {
        try {
          Reflect.apply(disconnect, node, [context.destination]);
          Reflect.apply(connect, node, [output]);
        } catch { /* An output paused by its Runtime will reconnect later. */ }
      }
    }

    function contextOutputs(context: AudioContext) {
      const existing = outputs.get(context);
      if (existing) return existing;
      const gains = { music: context.createGain(), effects: context.createGain(), separated: false };
      gains.music.gain.value = combinedGain();
      gains.effects.gain.value = effectsGain();
      for (const channel of ['music', 'effects'] as const) {
        gains[channel].connect(context.destination);
      }
      outputs.set(context, gains);
      function wrap(factory: AudioFactory, channel: AudioChannel) {
        const original = context[factory];
        if (typeof original !== 'function') return;
        const descriptor = Object.getOwnPropertyDescriptor(context, factory);
        const create = (...args: unknown[]) => {
          const node = Reflect.apply(original, context, args) as AudioNode;
          route(node, gains[channel]);
          if (factory === 'createChannelMerger' && !gains.separated) queueMicrotask(refresh);
          return node;
        };
        Object.defineProperty(context, factory, { configurable: true, writable: true, value: create });
        cleanup.push(() => {
          if (context[factory] !== create) return;
          if (descriptor) Object.defineProperty(context, factory, descriptor);
          else Reflect.deleteProperty(context, factory);
        });
      }
      // SDL streams supply PCM music. WebSfx merges its own stereo voices
      // before output. th05 supplies its own BGM gain and connects SE directly.
      if (th05) wrap('createBufferSource', 'effects');
      else {
        wrap('createScriptProcessor', 'music');
        wrap('createChannelMerger', 'effects');
      }
      return gains;
    }

    for (const key of ['AudioContext', 'webkitAudioContext'] as const) {
      const Original = runtime[key];
      if (!Original) continue;
      const Wrapped = new Proxy(Original, {
        construct(target, args, newTarget) {
          const context = Reflect.construct(target, args, newTarget) as AudioContext;
          contextOutputs(context);
          return context;
        },
      });
      runtime[key] = Wrapped;
      cleanup.push(() => { if (runtime[key] === Wrapped) runtime[key] = Original; });
    }

    function refresh() {
      if (!active) return;
      if (th05) {
        const audio = runtime.Module?.eaglerAudio;
        if (!audio || setTh05Music) return;
        const action = audio.action;
        let gameVolume = 1;
        const wrapped = function (command: number, value: number) {
          if (command !== 5) return action.call(audio, command, value);
          gameVolume = clampGain(value);
          action.call(audio, 5, gameVolume * musicGain());
        };
        audio.action = wrapped;
        setTh05Music = (volume) => action.call(audio, 5, gameVolume * volume);
        cleanup.push(() => { if (audio.action === wrapped) audio.action = action; });
        if (musicGain() !== 1) setTh05Music(musicGain());
        return;
      }
      const module = runtime.Module;
      if (module?.eaglerSetGameVolumes && appliedNativeLevels !== levels) {
        const previous = appliedNativeLevels;
        appliedNativeLevels = levels;
        if (previous?.music !== levels.music || previous.effects !== levels.effects)
          module.eaglerSetGameVolumes(Math.round(levels.music * 100), Math.round(levels.effects * 100));
      } else if (module?.eaglerSetAudioLevels && appliedNativeLevels !== levels) {
        module.eaglerSetAudioLevels(musicGain(), levels.effects);
        appliedNativeLevels = levels;
        for (const gains of outputs.values()) gains.music.gain.value = 1;
      }
      const sdl = module?.SDL3;
      const context = sdl?.audioContext;
      if (!context || context.state === 'closed') return;
      const gains = contextOutputs(context);
      const music = sdl.audio_playback?.scriptProcessorNode;
      if (music) route(music, gains.music, true);
      const pool = module?.eaglerSfxOutput;
      // Older Runtime generations can mix music and effects into one stream.
      // Keep channel-specific changes behind confirmed separation.
      if (!gains.separated && pool?.context === context && pool.voices.size > 0) {
        gains.separated = true;
        gains.music.gain.value = musicGain();
      }
      if (sfxPool !== pool) {
        sfxPool = pool;
        for (const voice of pool?.voices.values() ?? []) route(voice.merge, gains.effects, true);
      }
    }
    return {
      refresh,
      apply(previous: AudioLevels) {
        for (const gains of outputs.values()) {
          if (previous.music !== levels.music || previous.effects !== levels.effects || previous.muted !== levels.muted) {
            gains.music.gain.value = gains.separated ? musicGain() : combinedGain();
          }
          if (previous.effects !== levels.effects) gains.effects.gain.value = effectsGain();
        }
        if (previous.music !== levels.music || previous.muted !== levels.muted) setTh05Music?.(musicGain());
        if (runtime.Module?.eaglerSetAudioLevels || runtime.Module?.eaglerSetGameVolumes) refresh();
      },
      dispose() {
        active = false;
        for (const undo of cleanup.reverse()) undo();
        for (const gains of outputs.values()) { gains.music.disconnect(); gains.effects.disconnect(); }
        outputs.clear();
      },
    };
  }

  return {
    attach(runtime: RuntimeAudioWindow, game: string) {
      binding?.dispose();
      binding = bind(runtime, game);
      binding.refresh();
    },
    refresh() { binding?.refresh(); },
    set(music: number, effects: number, muted = false) {
      const next = { music: clampGain(music), effects: clampGain(effects), muted };
      if (next.music === levels.music && next.effects === levels.effects && muted === levels.muted) return;
      const previous = levels;
      levels = next;
      binding?.apply(previous);
    },
    detach() { binding?.dispose(); binding = null; },
  };
}
