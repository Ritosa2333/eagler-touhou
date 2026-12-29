import {relative, resolve} from 'node:path';
import {instrumentSources} from '../runtime/instrumentation.mjs';

export function instrumentation(workspace, multiplayer) {
  const folder = resolve(import.meta.dirname, multiplayer ? 'multiplayer' : 'presentation-lab');
  const inputs = [import.meta.filename];
  const flags = ['-I' + folder];
  const sources = [];
  if (multiplayer) {
    flags.push('-DTH_MULTIPLAYER_FIXTURES=1');
  } else {
    const web = resolve(workspace, 'web');
    flags.push('-DTH_PRESENTATION_AUDIT=1', '-I' + resolve(web, 'cpp/game'));
    inputs.push(resolve(folder, 'PresentationProbe.hpp'), resolve(folder, 'PresentationHost.inc'));
    for (const name of ['PresentationAudit.cpp', 'PresentationSamples.cpp']) {
      sources.push(relative(web, resolve(folder, name)).replaceAll('\\', '/'));
    }
  }
  return instrumentSources(workspace, {
    inputs, sources, flags, headers: {},
    patches: [resolve(folder, multiplayer ? 'observe.patch' : 'draw.patch')],
  });
}
