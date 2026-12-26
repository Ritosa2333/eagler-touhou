import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {targets, inspectInputs, root} from '../../tools/ports/inputs.mjs';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

export const gameWindowGames = ['th06', 'th07'];

function definition(source, signature) {
  const start = source.indexOf(signature);
  const end = source.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start, 'Missing definition of ' + signature);
  return source.slice(start, end + 2);
}

export function checkGameWindow(test, game) {
  test(game + ' web render cadence', () => verifyGameWindow(game, true));
  test(game + ' native render cadence', () => verifyGameWindow(game, false));
}

async function verifyGameWindow(game, web) {
  const [target] = targets({game, variant: 'normal'});
  const {translationUnits} = inspectInputs(target);
  function source(name) {
    assert.ok(translationUnits.includes(name), game + ' build lacks ' + name);
    return readFileSync(resolve(root, target.directory, name), 'utf8').replaceAll('\r\n', '\n');
  }

  const window = source('src/GameWindow.cpp');
  const graphics = source('src/graphics/Gles.cpp');
  const swap = graphics.indexOf('SDL_GL_SetSwapInterval(');
  const start = graphics.lastIndexOf('#ifdef __EMSCRIPTEN__', swap);
  const end = graphics.indexOf('#endif', swap);
  assert.ok(start >= 0 && end > swap, game + ' swap options missing');
  const entry = web ? definition(source('src/Supervisor.cpp'), 'i32 Supervisor::DrawStartupLogo()')
                    : definition(window, 'static f64 GetNativePresentationHz()');
  const cases = [];
  for (const hz of [60, 75, 90, 120, 144, 165, 180, 240]) {
    for (const limit of web ? [false, true] : [false]) {
      for (const replay of [false, true]) {
        for (const gap of [0, 55, 100]) cases.push([hz, limit, replay, gap]);
      }
    }
  }
  const output = await runNativeCpp([
    web ? '#define TEST_WEB' : '',
    '#include "window-devices.hpp"',
    entry,
    'void configureSwap() {', graphics.slice(start, end + '#endif'.length), '}',
    definition(window, 'RenderResult GameWindow::Render()'),
    '#include "window-cadence.hpp"',
    'void runCases() {', ...cases.map(args => 'sample(' + args.join(',') + ');'), '}',
  ].join('\n'), {includes: [resolve(root, 'common/include'), resolve(root, 'tests/runtime')]});

  const rows = output.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/).map(Number));
  assert.deepEqual(rows.shift(), web ? [-1, 1] : [1], 'swap intervals when adaptive VSync fails');
  assert.deepEqual(rows.pop(), web ? [1, 1] : [0, 0], 'first web frame acknowledged once after the swap');
  assert.equal(rows.length, cases.length);
  for (const [i, [hz, limit, replay, gap]] of cases.entries()) {
    const [steps, swaps, draws, maxTicks, stallTicks, interpolated, audio, paced] = rows[i];
    const label = game + ' ' + hz + ' Hz, limit ' + limit + ', replay ' + replay + ', gap ' + gap + ' ms';
    if (!gap) assert.ok(Math.abs(steps - 600) <= 1, label + ': ' + steps + ' steps in 10 s');
    assert.equal(swaps, draws, label);
    assert.equal(swaps, web && limit ? steps : 10 * hz, label);
    assert.equal(web ? audio : paced, 10 * hz, label);
    if (web && limit) assert.equal(interpolated, 0, label);
    if (web && (limit || replay)) {
      assert.equal(maxTicks, 1, label);
      if (gap) assert.equal(stallTicks, 1, label);
    }
  }
}
