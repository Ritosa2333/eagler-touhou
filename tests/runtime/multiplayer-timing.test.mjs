import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {PRODUCT_GAMES} from '../../common/contracts/product-catalog.mjs';
import {resolveAuthoredSource} from '../../launcher/lib/authored-source-resolution.mjs';
import {validateMultiplayerOptions} from '../../ports/th08-mp/web/sdl-runtime/multiplayer-host.mjs';
import {multiplayerSetupWords} from '../../ports/th13-mp/web/sdl-runtime/multiplayer.mjs';

const launcher = fileURLToPath(new URL('../../launcher/', import.meta.url));
const sources = registerHooks({
  resolve(name, context, next) {
    const authored = resolveAuthoredSource(launcher, name, fileURLToPath(context.parentURL));
    return next(authored ? pathToFileURL(authored).href : name, context);
  },
});
const {buildMultiplayerRuntimeOptions} = await import('../../launcher/src/launcher/multiplayer-runtime-options.mts')
  .finally(() => sources.deregister());

function start(game, playerCount, timing) {
  const product = PRODUCT_GAMES[game].multiplayer;
  return buildMultiplayerRuntimeOptions({
    url: `wss://relay.test/?room=${game}mp-1234&run=1&player=0`,
    player: 0, playerCount, seed: 1234, difficulty: 1,
    spectator: false, spectatorId: '', spectatorCount: 0, iceServers: [],
    loadouts: product.loadouts.slice(0, playerCount),
    predictionLimit: product.inputTiming.sendPredictionLimit,
    ...timing,
  }, product);
}

for (const playerCount of [2, 3]) {
  for (const [name, timing, mode, delay, automatic] of [
    ['manual delay', {adonisMode: 1, inputDelay: 4}, 1, 4, 0],
    ['zero delay', {adonisMode: 1, inputDelay: 0, predictionLimit: 0}, 1, 0, 0],
    ['measured delay', {adonisMode: 1, inputDelay: 0, inputDelayAuto: true}, 1, 0, 1],
    ['rollback', {adonisMode: 0, inputDelay: 0}, 2, 0, 0],
    ['legacy rollback', {adonisMode: 2, inputDelay: 3}, 2, 0, 0],
  ]) {
    test(`th13 admits ${playerCount} players with ${name} from the launcher`, async () => {
      const options = start('th13', playerCount, timing);
      const {words} = await multiplayerSetupWords(options, [1, 2, 3, 4]);
      assert.equal(options.netplayPredictionLimit, mode === 1 ? 0 : 12);
      assert.deepEqual([words[1], words[7], words[14], words[15]], [playerCount, delay, mode, automatic]);
    });
  }
}

test('th08 still accepts its configured window even when delay mode disables prediction', () => {
  for (const adonisMode of [0, 1]) {
    const options = start('th08', 2, {adonisMode, inputDelay: 4, predictionLimit: 3});
    const room = validateMultiplayerOptions(options);
    assert.equal(room.adonisMode, adonisMode);
    assert.equal(room.predictionLimit, 3);
    assert.equal(room.inputDelay, adonisMode === 1 ? 4 : 0);
  }
});
