const assert = require('node:assert/strict');
const {runtimeShell, lan} = require('../input/runtime-shell.cjs');

async function run(game, options) {
  const {configure, Module} = runtimeShell(game);
  await configure({...lan, ...options});
  return Module.eaglerOptions;
}

module.exports = async function checkChallenge(game) {
  for (const enabled of [true, false]) {
    const options = await run(game, { netplayChallengeMode: enabled });
    assert.equal(options.netplayChallengeMode, enabled);
    assert.equal(options.netplayChallengeKeepBullets, false);
    const noClear = await run(game, { netplayChallengeMode: enabled, netplayChallengeKeepBullets: true });
    assert.equal(noClear.netplayChallengeKeepBullets, enabled);
  }
  assert.equal((await run(game, {})).netplayChallengeMode, false);
  await assert.rejects(run(game, { netplayChallengeMode: 'true' }), /invalid eagler-touhou option/);
  await assert.rejects(run(game, { netplayChallengeMode: true, netplayChallengeKeepBullets: 'true' }), /invalid eagler-touhou option/);
  console.log('Challenge configure -> Module options: PASS');
};
