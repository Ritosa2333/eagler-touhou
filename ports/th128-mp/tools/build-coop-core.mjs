import {changedFiles, hashes, multiplayer, normal, project, readSources, sha, writeSources} from './coop-source.mjs';
import {readFile, writeFile, mkdir, stat, mkdtemp, copyFile, rm, rename} from 'node:fs/promises';
import {join, resolve, relative, isAbsolute, sep} from 'node:path';
import {spawn} from 'node:child_process';
import {describeCoreInputs} from '../../th128/tools/build-runtime.mjs';

const [outArg, choice] = process.argv.slice(2);
if (!outArg || (choice && choice !== '--base-objects')) {
  throw Error('usage: build-coop-core.mjs <private output directory> [--base-objects]');
}
const tree = resolve(multiplayer, '../..'), out = resolve(outArg), rel = relative(tree, out);
if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) {
  throw Error('MP build output must be outside source tree');
}
const emcc = process.env.TH128_EMCC, python = process.env.EMSDK_PYTHON;
if (!emcc || !python) throw Error('EMSDK_PYTHON and TH128_EMCC required');

function compile(args, capture = false) {
  return new Promise((accept, reject) => {
    const ch = spawn(python, [emcc, ...args], {cwd: normal, windowsHide: true,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit'});
    let text = '';
    if (capture) {
      ch.stdout.on('data', chunk => text += chunk);
      ch.stderr.on('data', chunk => text += chunk);
    }
    ch.on('error', reject);
    ch.on('close', code => code === 0 ? accept(text) : reject(Error('emcc failed (' + code + ') ' + text)));
  });
}

function nativeInputs() {
  const files = readSources(multiplayer, 'native');
  delete files['native/world-coop.patch.lock'];
  return files;
}

const version = await compile(['--version'], true);
if (!version.includes('4.0.22')) throw Error('requires Emscripten 4.0.22');
const base = describeCoreInputs();
const shared = ['-std=c++20','-O2','-fno-fast-math','-ffp-contract=off','-fexceptions'];
const objects = join(out, 'objects');
await mkdir(objects, {recursive: true});
const stage = await mkdtemp(join(out, 'compile-'));
try {
  const ordinary = readSources(normal);
  const native = nativeInputs();
  const original = hashes(native);
  project(stage, ordinary, native['native/world-coop.patch']);
  delete native['native/world-coop.patch'];
  writeSources(stage, native);
  const edited = readSources(stage);
  const changed = new Set(changedFiles(ordinary, edited));
  const compiled = hashes({...Object.fromEntries(Object.keys(base.sourceFiles).map(path => [path, edited[path]])), ...native});
  const headers = Object.entries(compiled).filter(([path]) => !path.endsWith('.cpp'));
  const salt = sha(JSON.stringify([version, shared, headers]));
  const all = base.translationUnits.filter(unit => !choice || !changed.has(unit));
  const links = [];
  let cursor = 0;
  async function worker() {
    while (cursor < all.length) {
      const index = cursor++, unit = all[index];
      const key = sha(JSON.stringify([salt, unit, compiled[unit]]));
      const object = join(objects, key + '.o');
      links[index] = object;
      if ((await stat(object).catch(() => null))?.isFile()) continue;
      const tmp = join(stage, key + '.o');
      await compile([join(stage, unit), '-I' + join(stage, 'src'), '-I' + join(stage, 'native'),
        ...shared, '-c', '-o', tmp]);
      await rename(tmp, object);
    }
  }
  const workers = await Promise.allSettled(Array.from({length: 4}, worker));
  const failure = workers.find(task => task.status === 'rejected');
  if (failure) throw failure.reason;
  if (choice) {
    console.log('Prepared ' + all.length + ' common translation units');
  } else {
    const exposed = [
      'malloc', 'free', 'th128_load_anm', 'th128_error', 'th128_world_reset', 'th128_world_load',
      'th128_world_start', 'th128_world_error', 'th128_world_load_enemy_anm',
      'th128_world_enable_geometry526', 'th128_world_enable_bullets', 'th128_world_enable_bullet_updates',
      'th128_world_enable_graze', 'th128_world_enable_player_context', 'th128_world_enable_player_motion',
      'th128_world_enable_player_shots', 'th128_world_enable_shot_hits', 'th128_world_enable_rapid_shot',
      'th128_world_enable_player_death', 'th128_world_enable_perfect_hud', 'th128_world_load_score_font',
      'th128_world_enable_spells', 'th128_world_enable_player_respawn', 'th128_world_enable_head_power',
      'th128_world_enable_focus_indicator', 'th128_world_enable_z_fire', 'th128_world_add_bullet_profile',
      'th128_world_enable_messages', 'th128_world_enable_message_front', 'th128_world_enable_route_choice',
      'th128_world_enable_stage_transition', 'th128_world_state', 'th128_world_presentation_state',
      'th128_world_bullet_draws', 'th128_world_bullet_draw_error', 'th128_world_draw_packet',
      'th128_world_load_stage_intro', 'th128_world_track_caption', 'th128_coop_enable_clear',
      'th128_coop_start_ending', 'th128_coop_tick_ending', 'th128_world_ending_state',
      'th128_world_ending_ack_media', 'th128_coop_take_music_fade', 'th128_coop_message_music',
      'th128_coop_sound_count', 'th128_coop_sound_data', 'th128_coop_bind', 'th128_coop_replay_save_open',
      'th128_coop_replay_save_tick', 'th128_coop_replay_save_state', 'th128_coop_replay_save_ack',
      'th128_coop_tick', 'th128_coop_touch_state', 'th128_coop_state', 'th128_coop_next_stage',
      'th128_coop_capture_stage', 'th128_coop_next_progress', 'th128_coop_finish_stage',
      'th128_world_bind_stage_carry_target', 'th128_world_restore_stage_carry_random',
      'th128_world_restore_stage_carry',
    ];
    const flags = ['-O2', '-fexceptions', '-sDISABLE_EXCEPTION_CATCHING=0', '--no-entry', '-sMODULARIZE=1',
      '-sEXPORT_ES6=1', process.env.TH128_BROWSER_ONLY === '1' ? '-sENVIRONMENT=web' : '-sENVIRONMENT=web,node',
      '-sALLOW_MEMORY_GROWTH=0', '-sINITIAL_MEMORY=67108864', '-sSTACK_SIZE=1048576', '-sASSERTIONS=1',
      '--js-library', join(normal, 'tools/sound-identity-library.js'),
      '-sEXPORTED_FUNCTIONS=' + JSON.stringify(exposed.map(name => '_' + name)),
      '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","UTF8ToString"]'];
    const rsp = join(stage, 'link.rsp');
    await writeFile(rsp, links.map(path => '"' + path.replaceAll('\\', '/') + '"').join('\n'));
    await compile(['@' + rsp, ...flags, '-o', join(stage, 'coop-core.mjs')]);
    if (JSON.stringify(base) !== JSON.stringify(describeCoreInputs()) ||
        JSON.stringify(original) !== JSON.stringify(hashes(nativeInputs()))) {
      throw Error('TH128 sources changed during compilation.');
    }
    const manifests = {
      schema: 'th128-coop-core/1',
      wasm: sha(await readFile(join(stage, 'coop-core.wasm'))),
      js: sha(await readFile(join(stage, 'coop-core.mjs'))),
      inputs: sha(JSON.stringify([base.sourceFiles, base.hostInputs, salt, compiled, flags]))
    };
    const dst = join(out, manifests.wasm);
    await mkdir(dst, {recursive: true});
    for (const name of ['coop-core.wasm', 'coop-core.mjs']) await copyFile(join(stage, name), join(dst, name));
    await writeFile(join(dst, 'receipt.json'), JSON.stringify(manifests, null, 2) + '\n');
    console.log(JSON.stringify({dst, ...manifests}));
  }
} finally {
  await rm(stage, {recursive: true, force: true});
}
