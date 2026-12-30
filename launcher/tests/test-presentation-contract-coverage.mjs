import {test} from 'vitest';
import {nativeNodeExecutable} from './support/node-runtime.mjs';
import {selectedPortGames} from '../../tools/ports/port-selection.mjs';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { workspacePath } from "../lib/workspace-layout.mjs";
import {presentationCases as verification} from '../../tests/runtime/presentation-cases.mjs';
import {checkGameWindow} from '../../tests/runtime/game-window.mjs';
import {ordinaryClockCase} from '../../tests/th09/web/ordinary-clock.mjs';
import { runNativeCpp } from "./support/native-cpp.mjs";
import {runPortTests} from '../../tools/ports/required-tests.mjs';
import { root, targets as sourceTargets } from "../../tools/ports/inputs.mjs";

const normalTargets = sourceTargets({variant: 'normal'});
const sourceGames = [...new Set(sourceTargets().filter(target => !["th01","th02","th03","th04"].includes(target.game)).map(target => target.game))].sort();
assert.deepEqual(Object.keys(verification).sort(), sourceGames,
  "required presentation verification must cover every checked-in source Runtime owner");

for (const game of selectedPortGames(Object.keys(verification), process.env, 'presentation')) {
  const lane = verification[game];
  if (lane.kind === 'game-window') {
    checkGameWindow(test, game);
    continue;
  }
  test(game + ' presentation contract', async () => {
    const target = normalTargets.find(target => target.game === game);
    assert.ok(target, game + ': missing normal source');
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
    if (lane.practiceClock) {
      const exercise = await readFile(new URL('../../tests/runtime/practice-clock.cpp', import.meta.url), 'utf8');
      await runNativeCpp(`#include "PracticeConfig.hpp"
using ${game}::PracticeCadence;
${exercise}`, {includes: [workspacePath(game, 'web/cpp/game'), workspacePath('launcher', '../common/include')]});
    }
    if (lane.kind === 'native-clock') {
      const host = await readFile(workspacePath(game, lane.source), 'utf8');
      if (game === 'th09') {
        await runNativeCpp(ordinaryClockCase(host), {
          includes: [workspacePath(game, 'web/cpp'), workspacePath('launcher', '../common/include')],
        });
        await runNativeCpp(await readFile(new URL('../../tests/th09/web/multiplayer/frame-schedule.cpp', import.meta.url),'utf8'),
          {includes:[workspacePath('launcher', '../tests/th09/web/multiplayer')]});
        return;
      }
      assert.match(host, /cadence\.advance\(/, `${game}: browser loop must consume its cadence owner`);
      assert.match(host, /cadence\.reset\(/, `${game}: lifecycle must retire wall-clock debt`);
      if (game === 'th13') {
        await runNativeCpp(await readFile(new URL('../../tests/th13/ui/frame_rate_meter_test.cpp', import.meta.url), 'utf8'),
          {includes: [workspacePath('launcher', '../tests/th13'), workspacePath('launcher', '../tests/th13/ui'),
            workspacePath(game, 'portable/sdl'), workspacePath('launcher', '../common/include')]});
      } else if (game === 'th075') {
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
      } else if (!lane.script) {
        assert.ok(lane.practiceClock, game + ': missing native clock exercise');
      }
      if (!lane.script) return;
    } else if (lane.source) {
      const host=await readFile(workspacePath(game,lane.source),'utf8');
      assert.match(host,/clock\.advance\(/,`${game}: the application consumes its native clock`);
      assert.match(host,/clock\.reset\(/,`${game}: lifecycle changes clear accumulated time`);
    }
    if (lane.tests) runPortTests(target, lane.tests);
    if (lane.script) {
      execFileSync(nativeNodeExecutable(), [lane.script, ...lane.args ?? []], {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
      });
    }
    assert.ok(lane.tests || lane.script, game + ': missing presentation exercise');
  });
}
