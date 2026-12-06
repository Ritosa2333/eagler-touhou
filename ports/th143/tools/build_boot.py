"""Build the runtime with the Emscripten SDK selected by the shared builder."""
from pathlib import Path
import os
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[1]
sdk_setting = os.environ.get('TH143_EMSDK') or os.environ.get('EMSDK')
if not sdk_setting:
    raise SystemExit('Set EMSDK or TH143_EMSDK before building')
sdk = Path(sdk_setting).resolve()
compiler = next((sdk / name / 'emscripten/emcc.py' for name in ('install', 'upstream')
                 if (sdk / name / 'emscripten/emcc.py').is_file()), None)
if compiler is None:
    raise SystemExit(f'Missing Emscripten compiler in {sdk}')
build = root / 'work/build' / ('run-' + str(time.time_ns()))
build.mkdir(parents=True, exist_ok=True)
temp = root / 'work/tmp'
temp.mkdir(parents=True, exist_ok=True)
env = dict(os.environ, EM_CONFIG=str(sdk / '.emscripten'), TEMP=str(temp), TMP=str(temp),
           TMPDIR=str(temp), PYTHONDONTWRITEBYTECODE='1')
# Emscripten's port builders invoke emcc.exe, whose launcher needs python.exe.
env['PATH'] = str(Path(sys.executable).parent) + os.pathsep + env.get('PATH', '')
exports = ['stage_host_options', 'stage_host_motion', 'stage_host_applied', 'boot_host_config', 'boot_fps', 'boot_preview_revision', 'stage_preview_state', 'boot_preview_available', 'malloc', 'free', 'boot_declaration', 'boot_progress_state', 'boot_progress_size', 'boot_progress_revision', 'boot_progress_restore', 'boot_progress_migrate', 'boot_progress_clock', 'boot_sound_count', 'boot_sound_buffer', 'boot_sound_consume', 'boot_load', 'boot_start', 'boot_resources_ready', 'boot_step',
           'boot_state', 'boot_commands', 'boot_draw_buffer', 'boot_bind_button', 'boot_set_progress',
           'boot_test_unlocks', 'boot_key_button', 'stage_start', 'stage_input', 'stage_state',
           'stage_test_invulnerable', 'stage_bg_commands', 'stage_bg_buffer', 'stage_bg_fog',
           'stage_ui_state', 'stage_return_to_select', 'stage_load_data', 'stage_record', 'stage_save_stats', 'stage_restore_record',
           'boot_set_scene_record', 'stage_laser_count', 'stage_laser_state', 'stage_test_cancel_lasers',
           'stage_test_time_scale', 'stage_camera_state', 'stage_camera_ready', 'stage_skill_state', 'stage_shot_count', 'stage_shot_state', 'boot_story_mode', 'stage_load_story', 'stage_story_mode', 'stage_story_state', 'stage_test_story_request',
           'stage_replay_load', 'stage_replay_clear', 'stage_seed', 'stage_replay_finalize', 'stage_replay_mode', 'stage_replay_frame', 'stage_replay_fps', 'stage_replay_clock',
           'stage_replay_body_size', 'stage_replay_body_ptr', 'stage_replay_metadata',
           'boot_replay_ready', 'boot_replay_entry', 'boot_replay_save_state', 'boot_replay_name', 'boot_replay_timestamp', 'boot_replay_saved']
parity = os.environ.get('TH143_PARITY') == '1'
exports += ['thprac_set_font','thprac_enable','thprac_enabled','thprac_locale','thprac_flags','thprac_set_flags','thprac_capture','thprac_windows',
            'thprac_key','thprac_char','thprac_pointer','thprac_wheel','thprac_blur','thprac_font',
            'thprac_glyph_count','thprac_glyphs','thprac_speed','thprac_set_speed','thprac_frame',
            'thprac_draw_count','thprac_draw_data']
if parity:
    exports += ['stage_parity_vms', 'stage_parity_background', 'stage_parity_player_state', 'stage_parity_contacts', 'stage_parity_rng_calls', 'stage_parity_hud', 'stage_parity_entities', 'stage_parity_seed', 'stage_parity_bullets']
imgui = root / 'cpp/third_party/imgui'
command = [sys.executable, str(compiler), str(root / 'cpp/core/BootRuntime.cpp'), str(root / 'cpp/core/ThpracUi.cpp'),
           *[str(imgui / name) for name in ['imgui.cpp','imgui_draw.cpp','imgui_widgets.cpp','imgui_tables.cpp','imgui_freetype.cpp']], '-O2', '-sUSE_FREETYPE=1',
           '-std=c++17', '-sDEFAULT_TO_CXX=1', '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
           '-sENVIRONMENT=web', '-sALLOW_MEMORY_GROWTH=1', '-sFILESYSTEM=0',
           '-sSTACK_SIZE=1048576', '-sSTACK_OVERFLOW_CHECK=2',
           '-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,HEAPF32',
           '-sEXPORTED_FUNCTIONS=' + ','.join('_' + x for x in exports), '-o', str(build / 'runtime.mjs')]
if parity:
    command += ['-DTH143_PARITY=1']
subprocess.run(command, cwd=root, env=env, check=True)
destination = root / ('work/parity-build' if parity else 'web')
destination.mkdir(parents=True, exist_ok=True)
for name in ['runtime.wasm', 'runtime.mjs']:
    (destination / name).write_bytes((build / name).read_bytes())
print(f'Built {destination / "runtime.wasm"}', flush=True)
