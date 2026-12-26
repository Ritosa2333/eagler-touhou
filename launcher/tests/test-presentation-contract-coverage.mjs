import {test} from 'vitest';
import {nativeNodeExecutable} from './support/node-runtime.mjs';
import {selectedPortGames} from './support/port-selection.mjs';
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { workspacePath } from "../lib/workspace-layout.mjs";
import {gameWindowGames, checkGameWindow} from '../../tests/runtime/game-window.mjs';
import { runNativeCpp } from "./support/native-cpp.mjs";
import { targets as sourceTargets } from "../../tools/ports/inputs.mjs";

const verification = Object.freeze({
  th05: {kind: "runtime", scripts: ["tests/presentation.mjs"]},
  ...Object.fromEntries(gameWindowGames.map(game => [game, {kind: 'game-window'}])),
  th08: Object.freeze({ kind: "runtime", scripts: Object.freeze([
    "portable/check-high-refresh-contract.mjs",
    "portable/check-presentation-purity.mjs",
  ]) }),
  th10: Object.freeze({ kind: "runtime", scripts: Object.freeze([
    "portable/check-high-refresh-contract.mjs",
    "portable/check-presentation-purity.mjs",
  ]) }),
  th09: {kind:'native-clock', source:'web/cpp/sdl/Application.cpp'},
  th075: {kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th11: {kind:'native-clock', source:'web/cpp/sdl/Application.cpp'},
  th12: {kind:'runtime', source:'portable/sdl/Application.cpp', scripts:['tests/sdl-clock.test.mjs']},
  th128: {kind:'runtime', scripts:['tests/performance/timing.test.mjs','tests/performance/frame-presentation.test.mjs']},
  th13: {kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th143: {kind:'replay-timing', source:'web/main.js'},
  th15: {kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th16: {kind:'runtime', scripts:['portable/check-frame-cadence.mjs']},
  th17: {kind:'runtime', scripts:['portable/check-frame-cadence.mjs']},
  th19: {kind:'runtime', scripts:['portable/check-frame-cadence.mjs']},
  th20: {kind:'native-clock', source:'web/cpp/sdl/ApplicationHost.cpp'},
  thsss: {kind:'runtime', scripts:['THSSS.Browser/tests/presentation-cadence.mjs']},
});

const sourceGames = [...new Set(sourceTargets().filter(target => !["th01","th02","th03","th04"].includes(target.game)).map(target => target.game))].sort();
assert.deepEqual(Object.keys(verification).sort(), sourceGames,
  "required presentation verification must cover every checked-in source Runtime owner");

for (const game of selectedPortGames(Object.keys(verification))) {
  const lane = verification[game];
  if (lane.kind === 'game-window') {
    checkGameWindow(test, game);
    continue;
  }
  test(game + ' presentation contract', async () => {
    if (lane.kind === 'replay-timing') {
      const host = await readFile(workspacePath(game, lane.source), 'utf8');
      assert.match(host, /1000\s*\/\s*60\s*\/\s*speed\(\)/);
      assert.match(host, /replayTiming\.suspend\(/);
      assert.match(host, /if\(!first\)replayTiming\.present\(/);
      const {ReplayTiming, replaySpeed} = await import('../../ports/th143/web/replay-timing.mjs');
      const timing = new ReplayTiming();
      for (let frame = 0; frame < 60; frame++) timing.present(frame * 1000 / 60, true);
      timing.present(1000, true);
      assert.equal(timing.slowRate(), 0);
      timing.suspend(9000);
      for (let frame = 0; frame < 30; frame++) timing.present(9000 + frame * 1000 / 30, true);
      timing.present(10000, true);
      assert.equal(timing.slowRate(), 25);
      timing.observeFrame(100);
      timing.observeFrame(0);
      assert.equal(timing.slowRate(), 0);
      assert.equal(replaySpeed(2, 11, 0, 2048), 8);
      assert.equal(replaySpeed(2, 11, 0, 2048, true), 1);
      return;
    }
    if (lane.kind === 'native-clock') {
      const host = await readFile(workspacePath(game, lane.source), 'utf8');
      assert.match(host, /cadence\.advance\(/, `${game}: browser loop must consume its cadence owner`);
      assert.match(host, /cadence\.reset\(/, `${game}: lifecycle must retire wall-clock debt`);
      if (game === 'th09') {
        await runNativeCpp(await readFile(workspacePath(game,'web/tests/multiplayer/frame-schedule.cpp'),'utf8'),
          {includes:[workspacePath(game,'web/tests/multiplayer')]});
      } else if (game === 'th075' || game === 'th13') {
        await runNativeCpp(`#include "FrameCadence.hpp"
#include <cassert>
#include <initializer_list>
int main(){for(unsigned hz:{60u,75u,90u,120u,144u,165u,240u}){
 touhou::sdl::FrameCadence clock;unsigned ticks=0;
 for(unsigned i=0;i<hz*10;++i)ticks+=clock.advance(1./hz);
 assert(ticks==600);
 }
 touhou::sdl::FrameCadence clock;
 assert(clock.advance(.1)==4);assert(clock.advance(0)==2);
 clock.reset();assert(clock.advance(0)==0);assert(clock.advance(-1)==0);
}`, {includes:[workspacePath(game,'portable/sdl')]});
      } else if (game === 'th20') {
        await runNativeCpp(await readFile(workspacePath(game,'portable/check-frame-cadence.cpp'),'utf8'),
          {includes:[workspacePath(game,'portable')]});
      } else {
        await runNativeCpp(`#include "PracticeConfig.hpp"
#include <cassert>
#include <initializer_list>
int main(){for(unsigned hz:{60u,75u,90u,120u,144u,165u,240u}){
 ${game}::PracticeCadence clock;unsigned ticks=0;
 for(unsigned i=0;i<hz*10;++i)ticks+=clock.advance(1./hz);
 assert(ticks==600);
 }
 ${game}::PracticeCadence clock;
 assert(clock.advance(.1)==4);assert(clock.advance(0)==2);
 clock.reset();assert(clock.advance(0)==0);assert(clock.advance(-1)==0);
 clock.period=1./120.;assert(clock.advance(1./60.)==2);
 for(unsigned rate:{1u,5u,10u,15u}){
  clock.reset();clock.period=1./rate;
  unsigned ticks=0;
  for(unsigned i=0;i<600;++i)ticks+=clock.advance(1./60.);
  assert(ticks==10*rate);
 }
 clock.reset();assert(clock.advance(0)==0);
}`, {includes:[workspacePath(game,'web/cpp/game'), workspacePath('launcher','../common/include')]});
      }
      return;
    }
    if(lane.source){
      const host=await readFile(workspacePath(game,lane.source),'utf8');
      assert.match(host,/clock\.advance\(/,`${game}: the application consumes its native clock`);
      assert.match(host,/clock\.reset\(/,`${game}: lifecycle changes clear accumulated time`);
    }
    for (const script of lane.scripts) {
      const path = workspacePath(game, ...script.split("/"));
      await access(path);
      const result = spawnSync(nativeNodeExecutable(), [path], {
        cwd: workspacePath(game),
        encoding: "utf8",
        windowsHide: true,
      });
      assert.equal(result.status, 0,
        `${game}: presentation verification failed: ${script}\n${result.stdout || ""}\n${result.stderr || ""}`);
    }
  });
}
