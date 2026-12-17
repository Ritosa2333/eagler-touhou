"""Build the runtime with the Emscripten SDK selected by the shared builder."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import time

root = Path(__file__).resolve().parents[1]
repo = root.parents[1]
common = Path(os.environ.get('EAGLER_COMMON_ROOT') or repo / 'common').resolve()
core = root / 'cpp/core'
hooks = repo / 'tools/cpp-hooks'
purple = common / 'third_party/thprac/thprac/src/thprac'
deps = purple.parent / '3rdParties'
imgui = common / 'third_party/imgui'
plugin = purple / 'thprac_th143.cpp'
sources = [core / 'BootRuntime.cpp', core / 'ThpracUi.cpp', plugin,
           *(imgui / (unit + '.cpp') for unit in
             ('imgui', 'imgui_draw', 'imgui_widgets', 'imgui_tables', 'imgui_freetype')),
           *(purple / ('thprac_' + unit + '.cpp') for unit in
             ('games', 'games_hooks', 'gui_components', 'gui_input', 'gui_impl_win32',
              'gui_locale', 'utils', 'igi_key_render', 'launcher_cfg', 'launcher_main',
              'launcher_tools', 'licence', 'locale_def', 'version'))]
includes = [core, hooks, imgui, purple, deps / 'rapidjson/include', deps / 'rapidcsv', common / 'include']
defines = ['-DTHPRAC_PORTABLE=1', '-DTHPRAC_DRAW_DATA=1', '-DIMGUI_DISABLE_WIN32_FUNCTIONS']
parity = os.environ.get('TH143_PARITY') == '1'
if parity:
    defines.append('-DTH143_PARITY=1')
flags = ['-O2', '-std=c++20', '-fexceptions', '--use-port=sdl3', '-sUSE_FREETYPE=1',
         '-sDEFAULT_TO_CXX=1', '--no-entry', '-sMODULARIZE=1', '-sEXPORT_ES6=1',
         '-sENVIRONMENT=web', '-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=1048576',
         '-sSTACK_OVERFLOW_CHECK=2', '-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,HEAPF32']
if '--print-inputs' in sys.argv:
    files = [Path(__file__), hooks / 'bind.py', hooks / 'main.cpp', hooks / 'xml_hooks.cpp',
             hooks / 'CMakeLists.txt', imgui / 'imgui_user.inl']
    print(json.dumps(dict(sources=sources, headers=files, directories=includes[:-1],
                          flags=defines + flags), default=str))
    sys.exit(0)

sdk_setting = os.environ.get('TH143_EMSDK') or os.environ.get('EMSDK')
if not sdk_setting:
    raise SystemExit('Set EMSDK or TH143_EMSDK before building')
sdk = Path(sdk_setting).resolve()
compiler = next((sdk / name / 'emscripten/emcc.py' for name in ('install', 'upstream')
                 if (sdk / name / 'emscripten/emcc.py').is_file()), None)
if compiler is None:
    raise SystemExit(f'Missing Emscripten compiler in {sdk}')
work = Path(os.environ.get('TH143_WORK') or root / 'work').resolve()
build = work / 'build' / ('run-' + str(time.time_ns()))
build.mkdir(parents=True, exist_ok=True)
temp = work / 'tmp'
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
exports += ['thprac_set_font','thprac_enable','thprac_enabled','thprac_locale','thprac_flags','thprac_set_flags','thprac_capture','thprac_windows',
            'thprac_key','thprac_char','thprac_pointer','thprac_wheel','thprac_blur','thprac_font',
            'thprac_glyph_count','thprac_glyphs','thprac_speed','thprac_set_speed','thprac_frame',
            'thprac_draw_count','thprac_draw_data']
if parity:
    exports += ['stage_parity_vms', 'stage_parity_background', 'stage_parity_player_state', 'stage_parity_contacts', 'stage_parity_rng_calls', 'stage_parity_hud', 'stage_parity_entities', 'stage_parity_seed', 'stage_parity_bullets']
binder = os.environ.get('TH143_HOOK_BINDER') or shutil.which('cpp-hooks')
if not binder:
    raise SystemExit('Build tools/cpp-hooks and set TH143_HOOK_BINDER to its executable')
cxx = compiler.with_name('em++.bat' if os.name == 'nt' else 'em++')
sysroot = compiler.parent / 'cache/sysroot'
options = [*defines, *('-I' + str(directory) for directory in includes)]
bind = [sys.executable, '-B', str(hooks / 'bind.py'), str(Path(binder).resolve())]
target = ['--cxx', str(cxx), '--target=wasm32-unknown-emscripten', '--sysroot=' + str(sysroot),
          '-DEMSCRIPTEN=1', '-include', 'emscripten/version.h', '-isystem',
          str(sysroot / 'include/freetype2'), *options]
# Let emcc install the port headers before Clang indexes the host and plugin.
subprocess.run([str(cxx), '--use-port=sdl3', '-sUSE_FREETYPE=1', '-fsyntax-only', '-x', 'c++', '-'],
               cwd=root, env=env, input=b'', check=True)
fragments = [arg for name in ('StageRuntime', 'StageSkills', 'SkillPrimary', 'SkillSecondary',
                              'PlayerDeath', 'StageSpell', 'StageEntities')
             for arg in ('--fragment', core / (name + '.hpp'))]
index = build / 'source_hooks.hpp'
bound = build / sources[0].name
subprocess.run([*bind, plugin, index, '--host', sources[0], *fragments, *target], cwd=root, env=env, check=True)
subprocess.run([*bind, sources[0], bound, '--header', core / 'Thprac.hpp', '--header', index,
                '--gate', '::THPrac::TH143::enabled', *fragments, *target], cwd=root, env=env, check=True)
command = [sys.executable, str(compiler), bound, *sources[1:], *options, *flags,
           '-sEXPORTED_FUNCTIONS=' + ','.join('_' + x for x in exports), '-o', build / 'runtime.mjs']
subprocess.run(command, cwd=root, env=env, check=True)
destination = work / 'parity-build' if parity else root / 'web'
destination.mkdir(parents=True, exist_ok=True)
for name in ['runtime.wasm', 'runtime.mjs']:
    (destination / name).write_bytes((build / name).read_bytes())
print(f'Built {destination / "runtime.wasm"}', flush=True)
