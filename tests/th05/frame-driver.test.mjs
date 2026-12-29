import {copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import test from 'node:test';
import {runFrameTests} from '../runtime/frame-driver.mjs';

test('TH05 publishes one corrected world across split callbacks', async t => {
  const title = resolve(import.meta.dirname, '../../ports/th05-mp');
  const host = mkdtempSync(join(tmpdir(), 'th05-stage-'));
  t.after(() => rmSync(host, {recursive: true, force: true}));
  // The original stage and game headers pull in the entire graphical host.
  // Use their narrow doubles from frame-driver.cpp with the real adapter.
  for (const file of ['portable/Netplay.cpp', 'Game/Coop/Coop.h',
    'Game/Coop/Rollback.h', 'Game/Original/OriginalFeatures.h']) {
    mkdirSync(dirname(join(host, file)), {recursive: true});
    copyFileSync(join(title, file), join(host, file));
  }
  mkdirSync(join(host, 'Game/Stage'));
  for (const file of ['Game/Game.h', 'Game/Stage/Stage.h', 'emscripten.h']) {
    writeFileSync(join(host, file), '');
  }
  await runFrameTests(t, {
    title: host,
    flags: ['-fexceptions', '-I' + join(title, 'portable')],
    sources: ['common/core/netplay/RollbackJournal.cpp'],
    scenarios: ['tests/th05/frame-driver.cpp'],
  });
});
