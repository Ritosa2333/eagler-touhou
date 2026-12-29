import {rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {describeCoreInputs} from '../../../../ports/th128/tools/build-runtime.mjs';
import {projectCoopCore} from '../../../../ports/th128-mp/tools/project-coop-core.mjs';
import {isolateGitFixture} from '../../../../tools/testing/git-fixture.mjs';

export const native = resolve(import.meta.dirname, '../../../../ports/th128-mp/native');

export function projectedCore(t) {
  t.after(isolateGitFixture());
  const {stage, patchedUnits} = projectCoopCore(describeCoreInputs(), tmpdir());
  t.after(() => rmSync(stage, {recursive: true, force: true}));
  return {cwd: stage, patchedUnits, includes: ['src', native]};
}
