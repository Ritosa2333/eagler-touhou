import {resolve} from 'node:path';

const sourceSite = resolve(import.meta.dirname, '../site');
const common = resolve(process.env.EAGLER_COMMON_ROOT ?? resolve(import.meta.dirname, '../../../common'));

// Resolve the source-tree re-export at packaging time. A supplied standalone
// site already has its own clock and must retain those exact bytes.
export function siteSource(site, name) {
  if (name === 'runtime/ordinary-frame.mjs' && resolve(site) === sourceSite)
    return [common, 'browser/ordinary-frame.mjs'];
  return [site, name];
}
