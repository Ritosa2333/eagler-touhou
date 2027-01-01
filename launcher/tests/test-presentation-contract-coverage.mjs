import {test} from 'vitest';
import {nativeNodeExecutable} from './support/node-runtime.mjs';
import {selectedPortGames} from '../../tools/ports/port-selection.mjs';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { workspacePath } from "../lib/workspace-layout.mjs";
import {presentationCases as verification} from '../../tests/runtime/presentation-cases.mjs';
import {checkGameWindow} from '../../tests/runtime/game-window.mjs';
import {ordinaryClockCase} from '../../tests/th09/web/ordinary-clock.mjs';
import { runNativeCpp } from "./support/native-cpp.mjs";
import {runPortTests} from '../../tools/ports/required-tests.mjs';
import { root, targets as sourceTargets } from "../../tools/ports/inputs.mjs";

const sourceGames = [...new Set(sourceTargets().filter(target => !["th01","th02","th03","th04"].includes(target.game)).map(target => target.game))].sort();
assert.deepEqual(Object.keys(verification).sort(), sourceGames,
  "required presentation verification must cover every checked-in source Runtime owner");

const applicable = sourceTargets({variant: process.env.EAGLER_PORT_CHECK_VARIANT})
  .filter(({game, variant}) => variant === 'multiplayer' ? verification[game]?.multiplayer : verification[game]);
const games = selectedPortGames([...new Set(applicable.map(target => target.game))], process.env, 'presentation');

for (const target of applicable) {
  const {game, variant} = target;
  if (!games.includes(game)) continue;
  const lane = variant === 'multiplayer' ? verification[game].multiplayer : verification[game];
  if (lane.kind === 'game-window') {
    checkGameWindow(test, game, variant);
    continue;
  }
  test(game + (variant === 'multiplayer' ? ' multiplayer' : '') + ' presentation contract', async () => {
    if (lane.kind === 'native-schedule') {
      const path = resolve(root, lane.source);
      await runNativeCpp(await readFile(path, 'utf8'), {includes: [dirname(path)]});
      return;
    }
    if (lane.kind === 'replay-timing') {
      runPortTests(target, lane.tests, 'ordinary-clock', 'recording-clock', 'recording-presentation');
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
        return;
      }
      assert.match(host, /cadence\.advance\(/, `${game}: browser loop must consume its cadence owner`);
      assert.match(host, /cadence\.reset\(/, `${game}: lifecycle must retire wall-clock debt`);
      if (game === 'th13') {
        await runNativeCpp(await readFile(new URL('../../tests/th13/ui/frame_rate_meter_test.cpp', import.meta.url), 'utf8'),
          {includes: [workspacePath('launcher', '../tests/th13'), workspacePath('launcher', '../tests/th13/ui'),
            workspacePath(game, 'portable/sdl'), workspacePath('launcher', '../common/include')]});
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
