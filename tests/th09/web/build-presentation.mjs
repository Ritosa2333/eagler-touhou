import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildSdl} from '../../../ports/th09/web/scripts/build-sdl.mjs';
import {root,fixtures} from './target.mjs';

// Add the scene and timing observers only to the translation unit being
// compiled for these checks. The production tree is read-only throughout.
// Match C++ tokens, including across lines, independently of indentation.
export function instrumentHost(source) {
  const insert = (tokens, code, before = false) => {
    const pattern = tokens.match(/\w+|[^\w\s]/g).map(RegExp.escape).join('\\s*');
    const matches = [...source.matchAll(new RegExp(pattern, 'g'))];
    if (matches.length !== 1) throw Error('Cannot locate a unique SDL instrumentation point at ' + tokens);
    const [{index,0:match}] = matches;
    const at = before ? index : index + match.length;
    source = source.slice(0,at) + '\n' + code + '\n' + source.slice(at);
  };
  insert('struct Application final:', '#include "presentation-scene.hpp"', true);
  insert('struct Application final:', 'StressScene,');
  insert('out.Text(error);','StressScene::checkpoint(out);',true);
  insert('TH09_PERF_SCOPE(start_cost,StartMatch);','if(c2_stress&&c2_stress_stage>=0)configuration.selection.selector=c2_stress_stage;');
  insert('TH09_PERF_SCOPE(tick_cost,TickInputs);','const double cost_begin=now_ms();');
  insert('TH09_PERF_SCOPE(update_cost,Update);','StressScene::prepare(*this,left,right,keys);',true);
  insert('if(session->phase==SessionPhase::finished)','if(!StressScene::observe(*this))return false;',true);
  insert('TH09_PERF_STOP(update_cost);','const double cost_draw=now_ms();probe_tick_cost[0]=cost_draw-cost_begin;');
  insert('presentation.renderer.omit_sprite_geometry=!render;','if(probe_full_sprite_geometry)presentation.renderer.omit_sprite_geometry=false;');
  insert('else if(render)draw();','probe_tick_cost[1]=now_ms()-cost_draw;');

  // A bounded trace must stop both input capture and simulation at the same
  // frontier, even when the browser wakes the rollback pump between displays.
  insert('bool deferOrdinaryInput=true;','deferOrdinaryInput=rollback.Frame()<rollback_test_limit;');
  insert('if(!rollback.NeedsCapture())','if(rollback.Frame()>=rollback_test_limit)return true;',true);
  insert('if(!recoveryOnly&&!capture())','if(rollback.Frame()>=rollback_test_limit)break;',true);
  insert('return pending?2:1;','if(rollback_budget_yield)++loop_budget_yields;',true);
  insert('emscripten_set_timeout_loop(', 'loop_fallback_callbacks=loop_budget_yields=0;',true);
  insert('return run_frame(now,epoch);','++loop_fallback_callbacks;',true);
  return source;
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const out = resolve(root,process.env.TH09_OUTPUT||'artifacts/sdl3');
  const host = resolve(root,'cpp/sdl/Application.cpp');
  const generated = resolve(out,'presentation-host.inc');
  mkdirSync(out,{recursive:true});
  writeFileSync(generated,instrumentHost(readFileSync(host,'utf8')));
  await buildSdl({
    application:resolve(fixtures,'presentation.cpp'),
    includes:[root,fixtures,out],
    dependencies:[host,generated,resolve(fixtures,'world-snapshot.hpp'),resolve(fixtures,'presentation-scene.hpp'),fileURLToPath(import.meta.url)],
  });
}
