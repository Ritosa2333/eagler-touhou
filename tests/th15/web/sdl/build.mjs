import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {web, multiplayer} from '../target.mjs';

const symbols = {
  graphics: [
    '_graphics_topology', '_graphics_dirty', '_graphics_world_quad', '_malloc',
    '_free', '_graphics_initialize', '_graphics_texture', '_graphics_quad',
    '_graphics_clear', '_graphics_pixels', '_graphics_stats', '_graphics_error',
    '_graphics_frame', '_graphics_capture', '_graphics_resize', '_graphics_text',
    '_graphics_texture_data', '_graphics_alpha', '_graphics_upload_png', '_graphics_clear_texture',
    '_graphics_clear_depth', '_graphics_depth_quad', '_graphics_screen_initialize', '_graphics_screen_pass',
    '_graphics_screen_error', '_graphics_screen_paint', '_graphics_screen_close', '_graphics_screen_capture',
    '_graphics_screen_capture_pending', '_graphics_screen_capture_finish', '_graphics_screen_capture_texture', '_graphics_read_texture',
    '_graphics_texture_format',
  ],
  application: [
    '_malloc', '_free', '_application_initialize', '_application_test_alpha_pixels',
    '_application_render_scale', '_application_pause_state', '_application_test_finish_name', '_application_test_game_over',
    '_application_test_death', '_application_step', '_application_error', '_application_state',
    '_application_checkpoint_state', '_application_manual_state', '_application_title_select', '_application_complete_stage',
    '_application_transition_state', '_application_music', '_application_pixels', '_application_graphics_stats',
    '_application_close', '_application_keyboard_key', '_application_test_protection',
  ],
  store: [
    '_malloc', '_free', '_store_initialize', '_store_close',
    '_store_error', '_store_save', '_store_state', '_store_mutate',
    '_store_catalog', '_store_replay_name', '_store_remove_checkpoint', '_store_record_blocks',
    '_store_record_size', '_store_save_recording',
  ],
  title: [
    '_malloc', '_free', '_title_initialize', '_title_step',
    '_title_error', '_title_state', '_title_select', '_title_unlock',
    '_title_pixels', '_title_music', '_title_audio_mix', '_title_audio_stats',
    '_title_font_writes', '_title_graphics_stats', '_title_close',
  ],
  ending: [
    '_malloc', '_free', '_ending_initialize', '_ending_step',
    '_ending_error', '_ending_state', '_ending_music', '_ending_pixels',
    '_ending_audio_mix', '_ending_close',
  ],
  audio: [
    '_malloc', '_free', '_audio_initialize', '_audio_error',
    '_audio_enqueue', '_audio_update', '_audio_pump', '_audio_queue_music',
    '_audio_finish_requests', '_audio_queue_state', '_audio_mix', '_audio_playing',
    '_audio_effects_stop', '_audio_effects_suspend', '_audio_effects_resume', '_audio_music_prepare',
    '_audio_music_file', '_audio_music_stop', '_audio_music_pause', '_audio_music_fade',
    '_audio_music_seek', '_audio_current_music', '_audio_current_seconds', '_audio_volume',
    '_audio_statistics', '_audio_device_suspend',
  ],
};
const kind = process.argv.slice(2).find(arg => !arg.startsWith('-')) || 'application';
if (!Object.hasOwn(symbols, kind)) throw Error('Unknown th15 SDL target ' + kind);
if (process.argv.includes('--release')) throw Error('Use the port build for a release');
const lab = process.argv.includes('--presentation-lab');
const room = multiplayer && kind === 'application';
if (process.argv.includes('--multiplayer') && !room) throw Error('Set TH15_TEST_PORT=th15-mp for --multiplayer');
if (kind !== 'application' && (lab || room)) throw Error('Use the application target with --presentation-lab or --multiplayer');
const {buildApplication} = await import(pathToFileURL(resolve(web, 'scripts/build-sdl-application.mjs')));
const here = import.meta.dirname;
const graphics = ['GraphicsDevice', 'FontDevice', 'GraphicsImages', 'PresentationFrame'];
const sources = {
  audio: ['AudioDevice'],
  store: ['FileStore'],
  graphics,
  ending: [...graphics, 'AudioDevice'],
  title: [...graphics, 'SceneDisplay', 'AudioDevice'],
};
await buildApplication({
  multiplayer: room,
  kind: 'th15-sdl3-' + kind + '-integration-development',
  output: 'artifacts/' + (lab ? 'presentation-lab' : 'sdl-' + kind),
  loader: 'th15-' + kind + '.mjs',
  exports: symbols[kind],
  methods: kind === 'audio' ? ',HEAPF32' : '',
  flags: ['-I' + web, '-DTH15_PROFILE_TIMINGS=1', '-DTH15_GPU_DIAGNOSTICS=1',
    '-DTH15_PRESENTATION_LAB=' + Number(lab)],
  // Allow the display observer to inspect the immutable private draw packets.
  flagsFor: file => file === resolve(here, 'browser-exports.cpp') ? ['-fno-access-control'] : [],
  configure(source, headers) {
    source.push(resolve(here, kind + '-exports.cpp'));
    if (kind === 'application') {
      const host = resolve(web, 'cpp/sdl/BrowserRuntime.cpp');
      const index = source.indexOf(host);
      if (index < 0) throw Error('Missing ' + host);
      source[index] = resolve(here, 'browser-exports.cpp');
      const frame = resolve(web, 'cpp/sdl/PresentationFrame.cpp');
      const frameIndex = source.indexOf(frame);
      if (frameIndex < 0) throw Error('Missing ' + frame);
      source.splice(frameIndex, 1);
      headers.push(host, frame, resolve(here, 'projection.hpp'), resolve(here, 'presentation.inc'));
      if (room) headers.push(resolve(here, './rollback-performance.inc'),
        resolve(here, '../../../netplay/th15/rollback/battle-fingerprint.hpp'));
      return;
    }
    const units = new Set(sources[kind].map(name => resolve(web, 'cpp/sdl', name + '.cpp')));
    const selected = source.filter(file => {
      if (file.startsWith(resolve(web, 'cpp/sdl'))) return units.has(file);
      if (file === resolve(web, '../portable/sdl/Renderer.cpp')) return kind !== 'audio' && kind !== 'store';
      if (kind === 'audio' && file.startsWith(resolve(web, 'cpp/game'))) {
        return ['SoundEffects', 'MusicLayout', 'MusicCommands'].some(name => file === resolve(web, 'cpp/game', name + '.cpp'));
      }
      return true;
    });
    source.splice(0, source.length, ...selected);
  },
});
