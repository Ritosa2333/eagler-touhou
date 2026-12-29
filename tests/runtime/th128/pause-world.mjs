import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {webAudio, ReceiptsDatabase} from './audio-fixture.mjs';

export const sha = (b) => createHash('sha256').update(b).digest('hex');

export class MenuLedger {
  async commit(receipt) {
    const payload = JSON.stringify(receipt);
    return {payload, digest: sha(payload), strictReadback: true, syntheticStorage: true};
  }
  close() {}
}

// Both cases start a real stage 1 world from the same offline request format.
export function pauseWorld(file) {
  if (!file) throw Error('Expected native pause request JSON');
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.mkdirSync(r.output, {recursive: false});
  const events = [],
    trace = [],
    counts = {Factories: 0, WorldStarts: 0};
  let strictAudioOwner,
    hostModule,
    strictReceiptDB,
    native,
    sound,
    queue,
    music,
    audio,
    lastClock,
    stage,
    lastMusicSerial;
  const priorFetch = globalThis.fetch;
  function durable(name, value) {
    const b = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value, null, 2) + '\n'),
      p = path.join(r.output, name);
    const fd = fs.openSync(p, 'wx');
    try {
      fs.writeFileSync(fd, b);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }
  function state() {
    return JSON.parse(native.UTF8ToString(native._th128_world_state()));
  }
  function error() {
    return native.UTF8ToString(native._th128_world_error());
  }
  function need(value, label) {
    if (value !== 1) throw Error(label + ': ' + error());
  }
  function memory(bytes, call) {
    const p = native._malloc(bytes.length);
    assert(p > 0);
    try {
      native.HEAPU8.set(bytes, p);
      return call(p, bytes.length);
    } finally {
      native._free(p);
    }
  }
  function raw(name) {
    const b = fs.readFileSync(path.join(r.assets, 'raw', name)),
      row = r.manifest.files.find((x) => x.name === name);
    assert(row && row.bytes === b.length && row.sha256 === sha(b), 'originalasset:' + name);
    return b;
  }
  function dataCall(name, bytes, ...prefix) {
    need(
      memory(bytes, (p, n) => native[name](...prefix, p, n)),
      name,
    );
  }
  function bankProfiles() {
    const output = new Map();
    for (const file of r.profileJSON) {
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const row of record.profiles ?? [record])
        if (Number.isInteger(row.type) && row.hex) {
          const b = Buffer.from(row.hex, 'hex');
          assert.equal(b.length, 288);
          assert.equal(sha(b), row.sha256);
          output.set(row.type, b);
        }
    }
    for (const type of [18, 20])
      output.set(type, fs.readFileSync(path.join(r.web, 'local/runtime/bullet-profile-' + type + '.bin')));
    const type9 = Buffer.from(r.type9.hex, 'hex');
    assert.equal(sha(type9), r.type9.sha256);
    output.set(9, type9);
    return output;
  }
  function pauseState() {
    return JSON.parse(native.UTF8ToString(native._th128_world_pause_state()));
  }

  async function open() {
    const factory = (await import(pathToFileURL(r.entry).href)).default;
    native = await factory({
      wasmBinary: fs.readFileSync(r.wasm),
      print: (s) => events.push({stdout: String(s)}),
      printErr: (s) => events.push({stderr: String(s)}),
    });
    ++counts.Factories;
    sound = await import(pathToFileURL(r.sound));
    hostModule = await import(pathToFileURL(r.browserHost));
    strictReceiptDB = new ReceiptsDatabase(events);
    audio = webAudio(events);
    queue = new sound.GameSoundQueue(audio, audio.createGain());
    globalThis.fetch = async (url) => {
      const p = path.resolve(r.assets, String(url));
      if (!p.startsWith(path.resolve(r.assets) + path.sep) || !r.resources.some((row) => row.path === p))
        throw Error('Scoped asset not pinned:' + p);
      const bytes = fs.readFileSync(p);
      return {
        ok: true,
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    };
    await queue.load(r.soundBindings, r.assets, (base, file) => file);
    return {native, sound, queue};
  }
  async function configure() {
    const stageId = 1;
    music?.dispose();
    music = new sound.StageMusic(audio, queue.gain);
    stage = r.stages.find((s) => s.id === stageId);
    assert(stage, 'actual native request outside admitted A1 route');
    native._th128_world_reset();
    const parsed = JSON.parse(
      fs.readFileSync(path.join(r.assets, 'ecl', stage.ecl.replace('.ecl', '.json')), 'utf8'),
    );
    for (const name of [stage.ecl, ...parsed.includes.ECLI]) {
      const label = Buffer.from(name),
        bytes = raw(name);
      memory(label, (np, nn) =>
        memory(bytes, (bp, bn) => need(native._th128_world_load(np, nn, bp, bn), 'world_load:' + name)),
      );
    }
    const label = Buffer.from(stage.ecl);
    memory(label, (p, n) => need(native._th128_world_start(p, n, r.rank, r.seed), 'world_start'));
    ++counts.WorldStarts;
    const logo = raw(stage.logo),
      logoLabel = Buffer.from(stage.logo);
    memory(logoLabel, (np, nn) =>
      memory(logo, (bp, bn) =>
        need(native._th128_world_load_stage_intro(stage.id, np, nn, bp, bn), 'original_stage_intro'),
      ),
    );
    for (let index = 0; index < parsed.includes.ANIM.length; ++index)
      dataCall('_th128_world_load_enemy_anm', raw(parsed.includes.ANIM[index]), index + 1);
    dataCall('_th128_world_enable_geometry526', raw('text.anm'));
    const p8 = fs.readFileSync(path.join(r.web, 'local/runtime/bullet-profile-8.bin')),
      bullet = raw('bullet.anm');
    memory(p8, (pp, pn) =>
      memory(bullet, (bp, bn) =>
        need(native._th128_world_enable_bullets(pp, pn, bp, bn, 0, 400), 'original_bullets'),
      ),
    );
    const shot = raw('pl00a.sht'),
      player = raw('pl00.anm'),
      front = raw('front.anm'),
      text = raw('text.anm');
    dataCall('_th128_world_enable_bullet_updates', shot);
    need(native._th128_world_enable_graze(0, 10000, 0x1234), 'graze');
    memory(player, (p, n) =>
      need(native._th128_world_enable_player_context(p, n, 1, 0, 120, 0, 0, 0, 0, 0, 0), 'original_player_context'),
    );
    need(native._th128_world_enable_player_motion(0, 51200), 'original_player_motion');
    const msg = raw(stage.message),
      boss = raw(parsed.includes.ANIM[2]);
    memory(msg, (mp, mn) =>
      memory(text, (tp, tn) =>
        memory(player, (pp, pn) =>
          memory(boss, (bp, bn) =>
            need(native._th128_world_enable_messages(mp, mn, tp, tn, pp, pn, bp, bn), 'original_messages'),
          ),
        ),
      ),
    );
    dataCall('_th128_world_enable_message_front', front);
    memory(front, (p, n) =>
      need(native._th128_world_enable_route_choice(p, n, stageId, 0, 0), 'original_routechoice'),
    );
    if (r.ordinaryTransitionStages.includes(stageId))
      memory(front, (p, n) =>
        need(native._th128_world_enable_stage_transition(p, n, stageId, 0, 0, 0, 1, 0), 'ordinary_transition'),
      );
    for (const [type, bytes] of bankProfiles()) dataCall('_th128_world_add_bullet_profile', bytes, type);
    memory(shot, (sp, sn) =>
      memory(player, (pp, pn) =>
        memory(Buffer.alloc(8000), (fp) =>
          need(
            native._th128_world_enable_player_shots(sp, sn, pp, pn, fp, 2000, 0, r.rank, 0, 0, 0, 0),
            'original_player_shots',
          ),
        ),
      ),
    );
    need(native._th128_world_enable_shot_hits(20000, 0, 0, 0, 0), 'original_shot_hits');
    need(native._th128_world_enable_rapid_shot(-1), 'original_rapid');
    need(native._th128_world_enable_player_death(-1), 'original_player_death');
    dataCall('_th128_world_enable_perfect_hud', front);
    dataCall('_th128_world_pause_load_manual', raw('help.anm'));
    memory(Buffer.alloc(32), (p) => need(native._th128_world_enable_player_respawn(1, 0, p, 8), 'original_respawn'));
    dataCall('_th128_world_load_score_font', raw('ascii.anm'));
    const inputs = [bullet, boss, text, raw('ascii.anm'), raw('card.anm'), player],
      allocated = [];
    try {
      for (const b of inputs) {
        const p = native._malloc(b.length);
        native.HEAPU8.set(b, p);
        allocated.push(p);
      }
      need(
        native._th128_world_enable_spells(...inputs.flatMap((b, i) => [allocated[i], b.length])),
        'original_spells',
      );
    } finally {
      allocated.forEach((p) => native._free(p));
    }
    need(native._th128_world_enable_head_power(), 'original_head_power');
    const masks = JSON.parse(fs.readFileSync(path.join(r.assets, 'animations/ice-masks.json'), 'utf8')),
      maskBytes = Buffer.concat(
        masks.profiles.map((row) => {
          const b = Buffer.from(row.hex, 'hex');
          assert.equal(sha(b), row.sha256);
          return b;
        }),
      );
    memory(raw('ice.anm'), (ip, in_) =>
      memory(maskBytes, (mp, mn) => need(native._th128_world_enable_z_fire(ip, in_, mp, mn), 'original_z_fire')),
    );
    need(native._th128_world_enable_focus_indicator(), 'original_focus');
    need(native._th128_world_records_restore(0, 0), 'fresh_isolated_native_record_without_user_store');
    const now = performance.now() / 1000;
    lastClock = now;
    need(native._th128_world_replay_begin(r.seed, now), 'real_run_replay_begin');
    const initial = state();
    assert.equal(initial.frame, 0);
    assert.equal(initial.debug.runTainted, false);
    assert.equal(initial.debugTerminal.configured, false);
    assert.equal(initial.normalRecord.started, true);
    assert.equal(initial.stageControl.current, 7);
    await music.load(r.manifest.music, r.assets, (base, file) => file, {tracks: stage.music});
    music.start();
    trace.push({
      kind: 'actualWorldConfigured',
      stage: stageId,
      generation: initial.flow.worldGeneration,
      normalRecord: initial.normalRecord,
      stageControl: initial.stageControl,
    });
  }

  async function drain() {
    const actual = state(),
      identity = hostModule.ordinaryWorldAudioIdentity(actual);
    if (identity) {
      if (!strictAudioOwner)
        strictAudioOwner = new hostModule.OrdinaryWorldAudioConsumer({
          module: native,
          audio,
          soundQueue: queue,
          legacyMusic: music,
          receipts: new hostModule.OwnedEndingReceipts(strictReceiptDB),
          isCurrent: () => true,
          presentAudio: true,
        });
      await strictAudioOwner.sound();
      await strictAudioOwner.music();
      return;
    }
    if (native._th128_world_sound_count()) {
      await sound.consumeMenuSoundWindow(native, queue, new MenuLedger(), {present: true});
    }
    const control = JSON.parse(native.UTF8ToString(native._th128_world_music_control_state()));
    if (control.serial && !control.acknowledged) {
      assert.equal(control.operation, 5);
      if (control.immediate) music.fadeOut(0);
      else music.fadeOutFrames(control.durationFrames);
      need(native._th128_world_acknowledge_music_control(control.serial), 'native_music_consumed_syntheticAudioACK');
    }
    const message = JSON.parse(native.UTF8ToString(native._th128_world_message_state()));
    if (message.musicSerial && message.musicSerial !== lastMusicSerial) {
      music.switchTo(stage.music[1]);
      lastMusicSerial = message.musicSerial;
    }
  }

  async function step(held = 0, pressed = 0, released = 0) {
    need(native._th128_world_input(held, pressed, released), 'actual input');
    const now = performance.now() / 1000,
      dt = now - lastClock;
    need(native._th128_world_replay_clock(now, dt > 0 ? 1 / dt : 0), 'actual replay clock');
    lastClock = now;
    const tick = native._th128_world_tick();
    await drain();
    need(native._th128_world_records_present(performance.now() / 1000), 'actual record presentation');
    return tick;
  }

  function reset() {
    strictAudioOwner?.close();
    strictAudioOwner = null;
    lastMusicSerial = undefined;
    native?._th128_world_reset();
  }

  async function close() {
    globalThis.fetch = priorFetch;
    reset();
    strictReceiptDB?.close();
    queue?.dispose();
    music?.dispose();
    await audio?.close();
  }

  return {
    r,
    counts,
    events,
    trace,
    durable,
    state,
    error,
    pauseState,
    need,
    open,
    configure,
    drain,
    step,
    reset,
    close,
  };
}
