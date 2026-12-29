import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createDatOggProvider } from '../../../../ports/th128/site/runtime/dat-ogg-provider.mjs';
import {
  installResourceFetchProvider,
  fetchResource,
  resetResourceFetchProvider,
} from '../../../../ports/th128/site/resource-fetch.mjs';
import { createThprac128Session } from '../../../../ports/th128/site/runtime/thprac128.mjs';
import { validateThprac128Speed } from '../../../../ports/th128/site/runtime/thprac128-tools.mjs';
import {
  readThprac128Replay,
  Thprac128ReplayPlayback,
} from '../../../../ports/th128/site/runtime/thprac128-replay.mjs';
import { StageMusic, nativeSpellMedalFlags } from '../../../../ports/th128/site/runtime/sound.mjs';
import { readWorldDrawRecords } from '../../../../ports/th128/site/runtime/world-presentation.mjs';
import { bootPlay } from '../../../runtime/th128/play.mjs';
import { graph } from '../../../audio/th128/music-output/graph-fixture.mjs';
import { resource, sha } from '../resources/source.mjs';

// Real page, immutable DAT/OGG package and production core. Audio graph timing
// and GPU uploads have no device behind them in this Node integration.
const [coreHome, output] = process.argv.slice(2);
assert(output, 'Supply the production core directory and output file');
const zip = readFileSync(resource('TH128_DAT_OGG_ZIP'));
assert.equal(sha(zip), 'f8eec6698f3ecdc94f6d64ce3413800a7558201d365e468e9c27ac61fc2504a5');
const origin = 'https://game.example';
const base = origin + '/assets/generations/8c71c316a4b24e68827f9fc560242050/zh/';
const provider = await createDatOggProvider(zip, { origin });
const core = await import(pathToFileURL(resolve(coreHome, 'core.mjs')));
const wasmBinary = readFileSync(resolve(coreHome, 'core.wasm'));
const digest = sha(wasmBinary);
const audios = [],
  trace = [];
class AuthoredAudio {
  constructor() {
    const g = graph();
    Object.assign(this, g.context);
    this.graph = g;
    this.resume = async () => {
      this.state = 'running';
    };
    this.close = async () => {
      this.state = 'closed';
    };
    this.suspend = async () => {
      this.state = 'suspended';
    };
    audios.push(this);
  }
  async decodeAudioData(buffer) {
    const v = new DataView(buffer),
      bytes = new Uint8Array(buffer);
    if (new TextDecoder().decode(bytes.subarray(0, 4)) === 'OggS') {
      let rate = 44100,
        channels = 2,
        granule = 0;
      for (let p = 0; p + 27 <= bytes.length; ) {
        if (new TextDecoder().decode(bytes.subarray(p, p + 4)) !== 'OggS') throw Error('actualOggpage');
        const n = bytes[p + 26];
        let size = 0;
        for (let i = 0; i < n; i++) size += bytes[p + 27 + i];
        if (p + 27 + n + size > bytes.length) throw Error('actualOggextent');
        const g = Number(v.getBigUint64(p + 6, true));
        if (g < Number.MAX_SAFE_INTEGER) granule = Math.max(granule, g);
        const payload = p + 27 + n;
        if (
          bytes[payload] === 1 &&
          new TextDecoder().decode(bytes.subarray(payload + 1, payload + 7)) === 'vorbis'
        ) {
          channels = bytes[payload + 11];
          rate = v.getUint32(payload + 12, true);
        }
        p += 27 + n + size;
      }
      return { duration: granule / rate, sampleRate: rate, numberOfChannels: channels, length: granule };
    }
    if (new TextDecoder().decode(bytes.subarray(0, 4)) !== 'RIFF') throw Error('original WAV/Ogg expected');
    let channels = 0,
      rate = 0,
      align = 0,
      length = 0;
    for (let at = 12; at + 8 <= bytes.length; ) {
      const name = new TextDecoder().decode(bytes.subarray(at, at + 4)),
        n = v.getUint32(at + 4, true);
      if (at + 8 + n > bytes.length) throw Error('WAV extent');
      if (name === 'fmt ') {
        channels = v.getUint16(at + 10, true);
        rate = v.getUint32(at + 12, true);
        align = v.getUint16(at + 20, true);
      }
      if (name === 'data') length = n;
      at += 8 + n + (n & 1);
    }
    if (!rate || !channels || !align) throw Error('WAV header');
    return {
      duration: length / align / rate,
      sampleRate: rate,
      numberOfChannels: channels,
      length: length / align,
    };
  }
}

async function page(mask) {
  const api = await bootPlay({
    worldMode: false,
    globals: {
      AudioContext: AuthoredAudio,
      globalThis: Object.assign(Object.create(globalThis), { AudioContext: AuthoredAudio }),
    },
    modules: {
      './runtime/sound.mjs': {
        OwnedPracticeSpellMedalStore: class {
          async observe() {
            return nativeSpellMedalFlags();
          }
        },
      },
    },
    expose: [
      'startThprac128Session',
      'startLaunch',
      'prepareStage',
      'advance',
      'stopAudio',
      'worldMovementInput',
      'practiceLogicRate',
      'thpracDraft',
      'thpracLogicClock',
      'inheritThpracTools',
      'checkpointModuleBuilds',
      'checkpointModuleGenerations',
    ],
    replace: {
      runtimeFactory: async () => factory,
      ensureOriginalStageTextFont() {},
      prepareOriginalStageTextRasters() {},
      beginOriginalSceneLoading() {},
      prepareOriginalEndingResources() {},
      draw() {},
      stageIntroCaption() {},
      async recordOwnedHeardTrack() {},
      showLaunchError(message) {
        throw new Error(message);
      },
      finishOwnedReplay() {
        state.replayFinished = true;
        state.paused = true;
      },
    },
  });
  const { state, menu, thpracDraft, document, canvas } = api;
  async function factory(options) {
    const m = await core.default({ ...options, wasmBinary });
    api.checkpointModuleGenerations.set(m, digest);
    api.checkpointModuleBuilds.set(m, { generation: digest, artifacts: { 'core.wasm': { sha256: digest } } });
    return m;
  }
  document.querySelector('#variant').value = 'zh';
  document.querySelector('#volume').value = '80';
  canvas.focus = () => {};
  const json = async (name) => (await fetchResource(base + name)).json();
  Object.assign(state, {
    base,
    manifest: await json('manifest.json'),
    stageCatalog: await json('animations/stage-catalog.json'),
    controller: new AbortController(),
    module: await factory({
      print() {},
      printErr(s) {
        throw Error(s);
      },
    }),
    renderer: {
      async loadBank(bank, metadata) {
        assert.ok(metadata && typeof metadata === 'object');
      },
    },
    nativeScoreStore: {
      async observe() {
        return null;
      },
    },
    paused: true,
    shotMode: false,
    thpracUIEnabled: true,
  });
  Object.assign(menu, { page: 'route', route: 0, difficulty: 1, launching: false });
  Object.assign(thpracDraft, {
    mask,
    speed: validateThprac128Speed({ fps: 120, slow: 15, fast: 2, free: false }),
  });
  return api;
}
const snapshot = (m) => JSON.parse(m.UTF8ToString(m._th128_world_state()));
async function start(api, session) {
  const owner = new AbortController();
  const receipt = await api.startThprac128Session(session, {
    signal: owner.signal,
    isCurrent: () => !owner.signal.aborted,
  });
  assert.ok(receipt.nativeTainted && api.state.worldMode && api.state.thpracRecorder && api.state.thpracTools);
}

async function checkRun(section, mask) {
  const api = await page(mask),
    { state, thpracLogicClock } = api;
  try {
    const session = createThprac128Session(
      {
        stage: 0,
        section,
        motivation: 54321,
        perfect_freeze: 12345,
        ice_power: 6789,
        ice_area: 800,
        score: 1234567890,
      },
      1,
    );
    await start(api, session);
    const music = state.stageMusic,
      source = music.source;
    assert.ok(music instanceof StageMusic && source && state.audio.state === 'running');
    for (let n = 0; n < 3; n++) await api.advance();
    assert.equal(state.thpracTools.snapshot().frame, 3);
    const first = snapshot(state.module);
    assert.ok(first.frame === 3 && first.debug.runTainted);
    const recorded = state.thpracRecorder.capture(1281268800n, new TextEncoder().encode('TEST    '));
    assert.equal(readThprac128Replay(recorded).tools.events[0][1], mask);
    const selection = api.inheritThpracTools(api.prepareStage(1, { difficulty: 1, thprac: session }));
    await api.startLaunch(selection, 'route');
    assert.equal(state.stageSelection, selection);
    assert.equal(state.stageMusic, music);
    assert.equal(music.source, source);
    assert.equal(state.thpracTools.speedFor(0).fps, 120);
    assert.equal(state.thpracTools.snapshot().mask, mask);
    if (section === 7) {
      const check = assert;
      let ticks = 0;
      state.pressed.add('KeyC');
      api.worldMovementInput(512, 0);
      let actualMusicACK = null;
      for (let host = 0; host < 550 && !actualMusicACK; host++) {
        const choice = JSON.parse(state.module.UTF8ToString(state.module._th128_world_state())).message
          ?.routeChoice;
        const choose = choice?.phase === 'select' && choice.message74 === 1;
        if (choose) state.pressed.add('ArrowDown');
        else state.pressed.delete('ArrowDown');
        if (host % 2 === 0) state.pressed.add('KeyZ');
        else state.pressed.delete('KeyZ');
        api.worldMovementInput(
          (host % 2 === 0 ? 1 : 0) | (choose ? 32 : 0),
          (host % 2 === 0 ? 0 : 1) | (choose ? 0 : 32),
        );
        const timing = thpracLogicClock.advance((host * 1000) / 60, true, api.practiceLogicRate());
        for (let n = 0; n < timing.steps; ++n) {
          check(ticks < 1200, 'tickbudgetbefore');
          await api.advance();
          ++ticks;
          const c = JSON.parse(state.module.UTF8ToString(state.module._th128_world_music_control_state()));
          if (c.serial && c.acknowledged) {
            actualMusicACK = c;
            break;
          }
        }
      }
      assert.ok(actualMusicACK?.acknowledged && !music.fade);
      assert.equal(music.source, source);
      state.pressed.clear();
    }
    api.stopAudio();
    assert.ok(music.disposed && music.source === null);
    const playback = new Thprac128ReplayPlayback(recorded, 4),
      p = playback.firstSelection();
    const selection2 = api.prepareStage(1, {
      difficulty: 1,
      thprac: p.thprac,
      thpracReplayIdentity: p.thpracReplayIdentity,
    });
    state.replayPlayback = playback;
    selection2.seed = p.seed;
    await api.startLaunch(selection2, 'route');
    assert.ok(state.worldMode && state.thpracTools.playback);
    for (let n = 0; n < 3; n++) await api.advance();
    assert.ok(playback.snapshot().complete);
    assert.equal(state.module._th128_world_thprac_tools_set(0, state.thpracTools.generation), 0);
    playback.cancel();
    state.replayPlayback = null;
    api.stopAudio();
    api.thpracDraft.mask = 0;
    const normal = api.prepareStage(1, { difficulty: 1 });
    await api.startLaunch(normal, 'route');
    assert.equal(state.stageSelection, normal);
    const restored = snapshot(state.module);
    assert.ok(!restored.debug.runTainted && !state.thpracRecorder && restored.normalRecord.started);
    assert.equal(state.thpracTools?.snapshot().mask ?? 0, 0);
    await api.advance();
    assert.equal(snapshot(state.module).frame, 1);
    trace.push({ section, mask, recordedBytes: recorded.length });
  } finally {
    api.stopAudio();
  }
}

async function checkGeometry() {
  const api = await page(0);
  try {
    await start(api, createThprac128Session({ stage: 2, section: 26 }, 1));
    const m = api.state.module;
    for (let n = 1; n <= 240; n++) {
      await api.advance();
      const world = snapshot(m),
        records = readWorldDrawRecords(m, { fastNumbers: true });
      assert.equal(m.UTF8ToString(m._th128_world_error()), '');
      assert.equal(m.UTF8ToString(m._th128_world_bullet_draw_error()), '');
      assert.equal(world.frame, n);
      if (n <= 2 || (n >= 59 && n <= 67))
        trace.push({ frame: n, geometry: world.geometry526Effects, draws: records.length });
    }
  } finally {
    api.stopAudio();
  }
}

installResourceFetchProvider(provider);
try {
  await checkRun(5, 64);
  await checkRun(7, 65);
  await checkGeometry();
  writeFileSync(output, JSON.stringify({ sha256: digest, trace }, null, 2) + '\n', { flag: 'wx' });
} finally {
  resetResourceFetchProvider();
  for (const audio of audios) if (audio.state !== 'closed') await audio.close();
}
