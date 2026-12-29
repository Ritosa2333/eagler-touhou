import {compile, runtimeSources} from '../compile.mjs';
import {artifact, testFile} from '../port.mjs';

const exports = [
  '_malloc', '_free', '_finish_entry', '_th12_load_ecl', '_th12_load_anm', '_th12_load_sht',
  '_th12_start', '_th12_start_replay', '_th12_select_stage', '_th12_tick', '_th12_set_initial',
  '_th12_set_replay_economy', '_th12_state', '_th12_state_size', '_th12_unsupported',
  '_th12_boss_hud', '_th12_boss_hud_size', '_th12_hud', '_th12_hud_size',
  '_th12_draw', '_th12_draw_ptr', '_th12_draw_stride', '_th12_anm_draw', '_th12_anm_draw_ptr',
  '_th12_anm_draw_stride', '_th12_anm_schedule_stride', '_th12_spell', '_th12_spell_size',
  '_th12_ufo', '_th12_ufo_size',
];
const result = compile([testFile('fixtures/active-player.cpp'), ...runtimeSources(),
  '-DTH12_DIAGNOSTIC=1', '-std=c++20', '-O2', '-o', artifact('active-player/core.mjs'),
  '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=node',
  '-sALLOW_MEMORY_GROWTH=1', '-sINITIAL_MEMORY=33554432', '-sSTACK_SIZE=4194304',
  '-sEXPORTED_FUNCTIONS=' + JSON.stringify(exports),
  '-sEXPORTED_RUNTIME_METHODS=["HEAPU8","HEAPU16","HEAPU32","HEAPF32"]'], 'inherit');
if (result.status !== 0) process.exit(result.status || 1);
