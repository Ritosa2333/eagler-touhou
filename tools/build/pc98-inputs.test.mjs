import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {targets,inspectInputs,root} from '../ports/inputs.mjs';

for (const game of ['th01','th02','th03','th04','th05']) {
  const target = targets({game, variant:'normal'})[0];
  const owner = resolve(root, target.directory);
  test(game + ' reports its release inputs without private packages or a compiler',
    {skip:!existsSync(resolve(owner,'scripts/build-eagler.mjs'))}, () => {
      const report = inspectInputs(target);
      const includes = path => assert.ok(report.inputFiles.includes(resolve(owner,path)), path);
      assert.equal(report.schema,'eagler-touhou/runtime-inputs/1');
      for (const name of report.inputFiles) {
        assert.doesNotMatch(name.slice(root.length), /[\\/]tests[\\/]|\.test\.mjs$|[\\/]test-[^\\/]+\.py$/);
      }
      for (const unit of report.translationUnits) includes(unit);
      if (game === 'th04' || game === 'th05') {
        assert.ok(report.translationUnits.some(path => path.startsWith('Game/')));
        assert.ok(report.compilerFlags.includes('-ffp-contract=off'));
        if (game === 'th04') includes('../../common/browser/pc98-native/native-coop-peers.mjs');
        return;
      }
      for (const path of ['web/managed-shell.mjs','scripts/build-eagler.mjs','source-import.json']) includes(path);
      if (game === 'th03') {
        assert.ok(report.translationUnits.includes('../../tools/ports/th03-native-probe/visual.cpp'));
        assert.ok(report.translationUnits.includes('../../tools/ports/th03-native-probe/classic.cpp'));
        return;
      }
      assert.deepEqual(report.translationUnits,[]);
      includes('../../common/pc98/rollback-core.wasm');
      includes('../../common/browser/directory-keyboard.mjs');
      if (game === 'th01') {
        includes('web/game.wasm');
        includes('../../common/src/netplay/NetplayCore.cpp');
        assert.ok(!report.inputFiles.includes(resolve(root,'common/src/netplay/NetplayProtocol.cpp')));
      }
      assert.ok(report.compilerFlags.includes(game === 'th01' ? 'native-core=checked-in-precompiled' : 'native-core=external-precompiled'));
    });
}
