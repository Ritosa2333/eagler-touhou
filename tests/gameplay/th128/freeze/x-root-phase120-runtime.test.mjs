import {assets, compileWasm, coreSources, iceMasks, profileBytes, rawFiles, root, runWasm, ubsan, warnings} from '../wasm.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

const common=[...warnings,'-fexceptions',...ubsan,...rawFiles];

test('production X root phase120 runtime and failed-freeze ownership',()=>{
  const stage=assets('ja');
  const masks=iceMasks();
  const type13=profileBytes(13);
  const type25=profileBytes(25);

  const runtime = compileWasm([path.join(import.meta.dirname, 'x-root-phase120-runtime.cpp'), ...coreSources()], [...common]);
  const run = runWasm(runtime, [stage, path.join(root,'local/runtime/bullet-profile-8.bin'), masks, type13, type25, path.join(stage,'raw/enemy.anm')]);
  assert.match(run,/PASS phase120 root draw 2 visible nodes->0, sound 47\/69\/51, protection10, reset clean/);

  const failure = compileWasm([path.join(import.meta.dirname, 'x-root-phase120-host-failure.cpp'), 'src/game/PerfectFreezeHost.cpp', 'src/game/FreezeRules.cpp', 'src/animation/AnmLogic.cpp', 'src/animation/AnmScene.cpp'], ['-Isrc/game', ...warnings, '-fexceptions', ...ubsan, ...rawFiles]);

  const failureRun = runWasm(failure, [path.join(stage,'raw/ice.anm')]);

  assert.match(failureRun,/PASS phase120 failed freeze keeps 3 owner nodes, sticky, cleanup once/);
});
