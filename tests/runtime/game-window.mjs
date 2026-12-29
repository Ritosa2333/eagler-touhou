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

// Compile the whole platform branch, including nested launch options.
function swapOptions(source, game) {
  const call = source.indexOf('SDL_GL_SetSwapInterval(');
  const start = source.lastIndexOf('#ifdef __EMSCRIPTEN__', call);
  assert.ok(call > start && start >= 0, game + ' swap options missing');
  const block = source.slice(start);
  let depth = 0;
  for (const line of block.matchAll(/^[ \t]*#\s*(if|ifdef|ifndef|endif)\b.*$/gm)) {
    depth += line[1] === 'endif' ? -1 : 1;
    if (depth === 0 && line.index > call - start) return block.slice(0, line.index + line[0].length);
  }
  assert.fail(game + ' incomplete swap options');
}

export function checkGameWindow(test, game) {
  test(game + ' web render cadence', () => verifyGameWindow(game, 'web'));
  test(game + ' native render cadence', () => verifyGameWindow(game, 'native'));
  test(game + ' callback render cadence and VSync selection', () => verifyGameWindow(game, 'callback'));
  test(game + ' capped room redraws during a stall and paces spectators', () => verifyGameWindow(game, 'room'));
}

async function verifyGameWindow(game, host) {
  const web = host === 'web', room = host === 'room', callback = room || host === 'callback';
  const [target] = targets({game, variant: room ? 'multiplayer' : 'normal'});
  const {translationUnits} = inspectInputs(target);
  function source(name) {
    assert.ok(translationUnits.includes(name), game + ' build lacks ' + name);
    return readFileSync(resolve(root, target.directory, name), 'utf8').replaceAll('\r\n', '\n');
  }

  const window = source('src/GameWindow.cpp');
  const graphics = source('src/graphics/Gles.cpp');
  const options = readFileSync(resolve(root, target.directory, 'src/EaglerOptions.hpp'), 'utf8').replaceAll('\r\n', '\n');
  const clock = readFileSync(resolve(root, 'common/include/eagler/presentation/SdlFrameClock.hpp'), 'utf8').replaceAll('\r\n', '\n');
  const entry = web ? definition(source('src/Supervisor.cpp'), 'i32 Supervisor::DrawStartupLogo()') : [
    'namespace eagler::presentation {',
    definition(clock, 'inline double DisplayRefreshHz('),
    definition(clock, 'inline void WaitForDisplayRefresh('),
    '}',
  ].join('\n');
  const cases = [];
  for (const hz of [60, 75, 90, 120, 144, 165, 180, 240]) {
    for (const limit of web || callback ? [false, true] : [false]) {
      for (const replay of [false, true]) {
        for (const gap of [0, 55, 100]) cases.push([hz, limit, replay, gap]);
      }
    }
  }
  const output = await runNativeCpp([
    web ? '#define TEST_WEB' : callback ? '#define EAGLER_CALLBACK_HOST' : '',
    room ? '#define TH_ENABLE_NETPLAY' : '',
    '#include "window-devices.hpp"',
    'namespace EaglerOptions {', definition(options, 'inline bool LimitPresentationTo60()'), '}',
    entry,
    'void configureSwap() {', swapOptions(graphics, game), '}',
    definition(window, 'RenderResult GameWindow::Render()'),
    '#include "window-cadence.hpp"',
    'void runCases() {',
    ...(room ? ['sampleRoom(false);', 'sampleRoom(true);'] : cases.map(args => 'sample(' + args.join(',') + ');')),
    '}',
  ].join('\n'), {includes: [resolve(root, 'common/include'), resolve(root, 'tests/runtime')]});

  const rows = output.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/).map(Number));
  assert.deepEqual(rows.shift(), web ? [-1, 1] : callback ? [1, 0, 1] : [1], 'requested swap intervals');
  assert.deepEqual(rows.pop(), web ? [1, 1] : [0, 0], 'first web frame acknowledged once after the swap');
  if (room) {
    // Each row contains cumulative attempted ticks, completed ticks and swaps.
    assert.deepEqual(rows.slice(0, 3), [[0, 0, 0], [1, 0, 1], [2, 1, 2]], 'wait, draw the stalled room, resume');
    assert.deepEqual(rows.slice(3), [[0, 0, 0], [1, 1, 1], [1, 1, 1]], 'spectators never burst after a gap');
    return;
  }
  assert.equal(rows.length, cases.length);
  for (const [i, [hz, limit, replay, gap]] of cases.entries()) {
    const [steps, swaps, draws, maxTicks, stallTicks, interpolated, audio, paced] = rows[i];
    const label = game + ' ' + host + ' ' + hz + ' Hz, limit ' + limit + ', replay ' + replay + ', gap ' + gap + ' ms';
    if (!gap) assert.ok(Math.abs(steps - 600) <= 1, label + ': ' + steps + ' steps in 10 s');
    assert.equal(swaps, draws, label);
    assert.equal(swaps, limit ? steps : 10 * hz, label);
    assert.equal(web ? audio : paced, 10 * hz, label);
    if (limit) assert.equal(interpolated, 0, label);
    if (limit || replay) {
      assert.equal(maxTicks, 1, label);
      if (gap) assert.equal(stallTicks, 1, label);
    }
  }
}
