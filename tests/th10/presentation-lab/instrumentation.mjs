import {basename, relative, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {instrumentSources} from '../../runtime/instrumentation.mjs';

export function instrumentation(workspace) {
  const folder = import.meta.dirname;
  const patches = ['draw', basename(workspace)].map(name => resolve(folder, name + '.patch'));
  const driver = instrumentSources(workspace, {
    inputs: [import.meta.filename],
    sources: [relative(resolve(workspace, 'web'), resolve(folder, 'PresentationAudit.cpp')).replaceAll('\\', '/')],
    flags: ['-DTH_PRESENTATION_AUDIT=1', '-I' + resolve(workspace, 'web/cpp/game')],
    headers: {'web/cpp/game/PresentationAudit.hpp': resolve(folder, 'PresentationAudit.hpp')},
    patches,
  });
  // Clang reports the original source paths in its dependency files. Include
  // the overlay identity in the flags so edited probes invalidate object reuse.
  const hash = createHash('sha256');
  for (const file of driver.inputs) hash.update(readFileSync(file));
  driver.flags.push('-DTH_AUDIT_INPUTS_' + hash.digest('hex'));
  return driver;
}
