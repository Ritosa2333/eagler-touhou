import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { bootPlay } from '../../runtime/th128/play.mjs';

// Binary readers receive inert data. The page still validates every table before it
// calls the native API, so each fixture supplies the expected length and its digest.
const table = (size) => {
  const bytes = Buffer.alloc(size);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), hex: bytes.toString('hex') };
};
const sourceExeSha256 = 'ba515750ece845b56640fe440592fc39ebb7bdd1ed87c541b67a19b148e767d4';
const bullets = (group, ...types) => ({
  schema: 'th128-original-' + group + 'bullet-profiles/1',
  sourceExeSha256,
  profiles: types.map((type) => ({ type, ...table(288) })),
});
const defaultAssets = {
  'bullet-native-profiles.json': bullets('', 4),
  'bullet-boss-profiles.json': bullets('boss-', 10),
  'bullet-spell-profiles.json': bullets('spell-', 23, 29),
  'ice-masks.json': {
    schema: 'th128-original-ice-masks/1',
    sourceExeSha256,
    profiles: [21, 25, 33, 49, 65].map((rows, index) => {
      const words = index < 3 ? 1 : 2;
      return { selector: index + 1, rows, words, ...table(rows * words * 4) };
    }),
  },
};

export async function launchWorld({
  profile = null,
  carryToken = 0,
  playback = null,
  extra = false,
  thprac = null,
  assets = {},
  supportedBulletTypes = [],
  onBulletProfile,
  beforeLaunch,
} = {}) {
  const calls = [],
    freed = [],
    entered = Promise.withResolvers(),
    pending = Promise.withResolvers();
  const { state, checkWorld, advanceSerial, document, canvas } = await bootPlay({
    expose: ['checkWorld', 'advanceSerial'],
    modules: {
      './resource-fetch.mjs': {
        isImportedResourceMode: () => true,
        fetchResource: async () => new Response(new Uint8Array(12).fill(7)),
      },
      './runtime/renderer-owned-ending-v2.mjs': {
        parseStd: () => ({}),
        StageBackground: class {
          tick() {}
        },
      },
      './runtime/native-extra-run.mjs': {
        OriginalExtraRunController: class {
          prepare() {
            calls.push(['extra']);
          }
          close() {}
        },
      },
      './runtime/thprac128.mjs': {
        prepareThprac128Native() {
          calls.push(['practice']);
        },
      },
    },
    replace: {
      observeOriginalExtraQualification: () => ({
        qualification: { eligible: true, record: { sha256: 'profile' } },
      }),

      readJson(url) {
        return String(url).includes('/ecl/')
          ? {
              format: 'SCPT/1',
              includes: {
                ECLI: [],
                ANIM: extra
                  ? ['enemy.anm', 'enemy_ll.anm', 'boss04.anm', 'enemy_bf.anm']
                  : ['enemy.anm', 'enemy_bf.anm', 'boss01.anm'],
              },
            }
          : (assets[String(url).split('/').pop()] ?? defaultAssets[String(url).split('/').pop()] ?? {});
      },
      beginOriginalSceneLoading() {},
      ensureOriginalStageTextFont() {},
      prepareOriginalStageTextRasters() {},
      prepareGameSounds() {},
      installPreparedStageAudio() {},
      prepareOriginalEndingResources() {},
      runtimeFactory: () => () => state.module,
      prepareFreshWorldModule: () => state.module,
      transitionAnimationResource() {
        calls.push(['transition']);
        return { module: Promise.resolve({}) };
      },
      draw() {},
    },
  });
  const module = state.module;
  canvas.focus = () => {};
  let frame = 0,
    offset = 8,
    error = '',
    rendered = false;
  const ok = () => 1;
  Object.assign(module, {
    HEAPU8: new Uint8Array(128 * 1024),
    _malloc(length) {
      const pointer = offset;
      offset += length;
      return pointer;
    },
    _free(pointer) {
      freed.push(pointer);
    },
    _th128_load_anm: ok,
    _th128_world_reset() {},
    _th128_world_load: ok,
    _th128_world_start: ok,
    _th128_world_set_debug_infinite_respawn: ok,
    _th128_world_load_enemy_anm: ok,
    _th128_world_enable_bullets: ok,
    _th128_world_enable_bullet_updates: ok,
    _th128_world_enable_graze: ok,
    _th128_world_enable_player_context(pointer, length, ...args) {
      assert.ok(pointer > 0);
      assert.deepEqual(module.HEAPU8.slice(pointer, pointer + length), new Uint8Array(12).fill(7));
      calls.push(['context', ...args]);
      return 1;
    },
    _th128_world_enable_player_motion: ok,
    _th128_world_flow_capabilities: () => JSON.stringify({ supportedBulletTypes }),
    _th128_world_add_bullet_profile(type, pointer, size) {
      const status = onBulletProfile?.(type, module.HEAPU8.slice(pointer, pointer + size), pointer) ?? 1;
      if (!status) error = 'profile rejected';
      return status;
    },
    _th128_world_enable_player_shots: ok,
    _th128_world_enable_shot_hits: ok,
    _th128_world_enable_rapid_shot: ok,
    _th128_world_enable_player_death: ok,
    _th128_world_enable_perfect_hud: ok,
    _th128_world_pause_load_manual: ok,
    _th128_world_enable_player_respawn: ok,
    _th128_world_load_score_font: ok,
    _th128_world_enable_z_fire: ok,
    _th128_world_enable_focus_indicator: ok,
    _th128_world_records_restore(pointer, length) {
      if (profile) {
        assert.ok(pointer > 0);
        assert.deepEqual(module.HEAPU8.slice(pointer, pointer + length), profile);
      } else assert.equal(pointer, 0);
      calls.push(['restore', frame, length]);
      return 1;
    },
    _th128_world_replay_begin(seed) {
      calls.push(['begin', seed]);
      return 1;
    },
    _th128_world_replay_clock: ok,
    _th128_world_state: () => '{}',
    _th128_world_bullet_draws: () => '[]',
    _th128_world_bullet_draw_error: () => '',
    _th128_world_tick() {
      if (!shots) return 0;
      calls.push(['tick', ++frame]);
      return 1;
    },
    _th128_world_error: () => error,
  });
  if (carryToken)
    Object.assign(module, {
      _th128_world_flow_capabilities: () =>
        JSON.stringify({
          protocol: 1,
          opaqueCarry: true,
          tokenAck: true,
          ordinaryTransitions: true,
          terminalTransitions: false,
        }),
      _th128_world_capture_stage_carry: ok,
      _th128_world_bind_stage_carry_target: ok,
      _th128_world_restore_stage_carry_random: ok,
      _th128_world_enable_messages: ok,
      _th128_world_enable_message_front: ok,
      _th128_world_enable_stage_transition: ok,
      _th128_world_restore_stage_carry: ok,
      _th128_world_acknowledge_stage_transition: ok,
      _th128_world_discard_stage_carry: ok,
    });
  const stage = {
    id: extra ? 16 : carryToken ? 2 : 1,
    ecl: extra ? 'st_ex.ecl' : carryToken ? 'st_a1_2.ecl' : 'st_a1_1.ecl',
    message: extra ? 'st_ex.msg' : carryToken ? 'st_a1_2.msg' : 'st_a1.msg',
    background: extra ? 'stage_ex.std' : carryToken ? 'stage_b2.std' : 'stage_a1.std',
    music: [],
  };
  const shots = !extra && !thprac;
  const selection = {
    stage,
    difficulty: extra ? 4 : 1,
    seed: 34772,
    carryToken,
    thprac,
    ...(extra ? { debugExtra: true, ownedExtraProfileSHA256: 'profile' } : {}),
  };
  Object.assign(state, {
    active: false,
    paused: true,
    worldMode: false,
    controller: new AbortController(),
    base: 'https://game.example/assets/',
    manifest: { animations: [{ name: stage.background.replace('.std', '.anm') }] },
    renderer: {
      loadBank() {},
      render() {
        rendered = true;
      },
    },
    pendingCarryToken: carryToken,
    replayPlayback: playback,
    nativeScoreStore: {
      observe() {
        calls.push(['observe']);
        entered.resolve();
        return pending.promise;
      },
    },
  });
  beforeLaunch?.({module, selection, state});
  const launchAction = state.action + 1;
  const finished = checkWorld(true, true, shots, selection).then(() => {
    if (
      !rendered &&
      !state.active &&
      !state.worldMode &&
      !state.controller.signal.aborted &&
      state.action === launchAction
    ) {
      const error = document.querySelector(shots ? '#shots-result' : '#segment-result').textContent;
      throw new Error(error || 'World was not started');
    }
  });
  return {
    calls,
    freed,
    state,
    finished,
    waitForRead: () =>
      Promise.race([entered.promise, finished.then(() => assert.fail('profile read never started'))]),
    release: () => pending.resolve(profile && { profile, revision: 7 }),
    schedule: () => (state.active && !state.paused ? advanceSerial() : undefined),
  };
}
