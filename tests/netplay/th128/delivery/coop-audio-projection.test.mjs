import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {projectCoopAudio} from '../../../../ports/th128-mp/tools/project-coop-audio.mjs';
import {runtimeScriptReferences} from '../../../../launcher/lib/runtime-generations.mjs';
import {importProjection} from './import-projection.mjs';

const parse = createRequire(new URL('../../../../launcher/package.json', import.meta.url))('acorn').parse;

test('co-op audio exposes only the game music and sound API and uses the same pan as solo', async () => {
  const sound = new URL('../../../../ports/th128/site/runtime/sound.mjs', import.meta.url);
  const source = await readFile(sound, 'utf8');
  const projected = projectCoopAudio(source, parse);
  const dependencies = runtimeScriptReferences(projected).filter(row => row.required);
  assert.deepEqual(dependencies.map(row => row.specifier).sort(), ['../resource-fetch.mjs', './music-output.mjs']);
  const coop = await importProjection(sound.href + '?coop', projected);
  const solo = await import(sound);
  assert.deepEqual(Object.keys(coop), ['GameSoundQueue', 'StageMusic', 'directSoundPanGains']);
  for (const pan of [-10000, -1000, 0, 1000, 10000])
    assert.deepEqual(coop.directSoundPanGains(pan), solo.directSoundPanGains(pan));
  for (const invalid of [-10001, 10001, 1.5]) assert.throws(() => coop.directSoundPanGains(invalid));
  assert.throws(() => projectCoopAudio('export class StageMusic {}', parse));
});
