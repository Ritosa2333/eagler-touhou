import {resolve} from 'node:path';
import {buildApplication} from '../../../../ports/th11/portable/build.mjs';
import {instrumentSources} from '../../../runtime/instrumentation.mjs';

const folder = import.meta.dirname;
const workspace = resolve(folder, '../../../../ports/th11');
const application = resolve(folder, 'application.cpp');
export const diagnostic = instrumentSources(workspace, {
  inputs: [import.meta.filename],
  sources: [resolve(folder, 'PresentationAudit.cpp')],
  flags: ['-I' + resolve(workspace, 'web'), '-I' + resolve(workspace, 'web/cpp/game')],
  headers: {'web/cpp/game/PresentationAudit.hpp': resolve(folder, 'PresentationAudit.hpp')},
  patches: [resolve(folder, 'draw.patch')],
});

if (import.meta.main) await buildApplication({...diagnostic, application});
